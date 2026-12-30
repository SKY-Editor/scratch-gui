// SKYEditor：项目资源虚拟文件系统（测试版）—— 下载能力
// 职责：把树节点 payload 描述的资源，按「原始字节」保存为本地文件。
// 说明：
//   1) 造型/声音 —— 直接取运行时资源库中的 asset 二进制原样写出，
//      扩展名取资源真实 dataFormat（已在数据层拼进 fileName），不做任何转码。
//   2) 项目 .js —— 写出 vm.toJSON() 的工程 JSON 文本（结构完整、不含资源二进制）。
//   3) 角色 .sprite3 —— 用项目已有的 @turbowarp/jszip 打包：zip 内放
//      「角色名.json（sb3 规范的角色序列化结果）」+ 该角色全部造型/声音资源
//      （文件名沿用 md5ext），与 Scratch 官方 sprite3 结构一致，可直接导入。
//      若自行打包异常，回退到 scratch-vm 的 exportSprite（其内部同样使用
//      @turbowarp/jszip，与背包导出走同一条序列化路径）。
//   4) 文件夹 —— 按树中的目录结构递归打包为 zip，保留子目录层级和原始文件名。
import JSZip from '@turbowarp/jszip';
import {
    SORT_META_FILENAME,
    getFolderSortMetadata,
    getFolderSortState,
    sortNodes
} from './project-fs-sort.js';

import {getAssetById} from './project-fs-assets.js';
import {t as skyT} from '../../../Theme/sky-editor/lib/i18n.js';

// 资源下载 MIME：仅影响浏览器保存时的行为，扩展名始终以 fileName 为准
const MIME_BY_EXT = {
    svg: 'image/svg+xml',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    bmp: 'image/bmp',
    webp: 'image/webp',
    wav: 'audio/wav',
    mp3: 'audio/mpeg',
    ogg: 'audio/ogg',
    oga: 'audio/ogg',
    m4a: 'audio/mp4',
    flac: 'audio/flac',
    webm: 'audio/webm',
    glb: 'model/gltf-binary',
    gltf: 'model/gltf+json',
    obj: 'text/plain;charset=utf-8',
    stl: 'model/stl',
    fbx: 'application/octet-stream',
    js: 'text/plain;charset=utf-8',
    json: 'application/json;charset=utf-8',
    zip: 'application/zip'
};

const SPRITE3_MIME = 'application/x.scratch.sprite3';
const ZIP_MIME = 'application/zip';
// 释放临时 URL 前的等待时间，避免下载尚未开始就被回收
const REVOKE_DELAY = 4000;

const getExt = fileName => {
    const match = /\.([^.]+)$/.exec(fileName || '');
    return match ? match[1].toLowerCase() : '';
};

const getMimeType = fileName => MIME_BY_EXT[getExt(fileName)] || 'application/octet-stream';

// 触发浏览器保存：a[download] + 临时 objectURL
const saveBlob = (blob, fileName) => {
    if (typeof document === 'undefined' || !blob) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY);
};

// 取运行时资源二进制（asset.data 为 Uint8Array 或 ArrayBuffer，可直接交给 Blob）
const getAssetData = (runtime, assetId) => {
    const asset = getAssetById(runtime, assetId);
    return asset && asset.data ? asset.data : null;
};

// data URI → 原始字节。3D 模型以 data URI 内嵌在角色 JSON 里，
// base64 的 glb 要还原成二进制，百分号编码的 glTF/OBJ 要还原成文本后编码成字节。
const decodeDataUri = dataUri => {
    if (typeof dataUri !== 'string' || dataUri.indexOf('data:') !== 0) return null;
    const comma = dataUri.indexOf(',');
    if (comma === -1) return null;
    const meta = dataUri.slice(5, comma);
    const body = dataUri.slice(comma + 1);
    if (/;base64/i.test(meta)) {
        try {
            const binary = atob(body);
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
            return bytes;
        } catch (e) {
            return null;
        }
    }
    try {
        return new TextEncoder().encode(decodeURIComponent(body));
    } catch (e) {
        return null;
    }
};

// 从节点 payload 定位运行时里的真实资源，优先读 costume.asset / sound.asset。
// 这样刚通过 updateSvg 生成、尚未进入 storage 缓存的新资源也能被下载/打包。
const getFileData = (vm, node) => {
    if (!vm || !node || !node.payload) return null;
    const payload = node.payload;
    const runtime = vm.runtime;
    if (payload.type === 'project') {
        if (typeof vm.toJSON !== 'function') return null;
        const projectJson = vm.toJSON();
        return typeof projectJson === 'string' ? projectJson : null;
    }
    if (!runtime) return null;
    if (payload.type === 'model') {
        const target = typeof runtime.getTargetById === 'function' ?
            runtime.getTargetById(payload.targetId) :
            null;
        const model = target && Array.isArray(target.models) ?
            target.models[payload.modelIndex] :
            null;
        return model ? decodeDataUri(model.data) : null;
    }
    if (payload.type !== 'asset') return null;
    const target = typeof runtime.getTargetById === 'function' ?
        runtime.getTargetById(payload.targetId) :
        null;
    if (payload.assetType === 'texture') {
        const texture = target && Array.isArray(target.textures) ?
            target.textures[payload.assetIndex] :
            null;
        if (texture && texture.data) return decodeDataUri(texture.data);
        if (texture && texture.asset && texture.asset.data) return texture.asset.data;
        return getAssetData(runtime, payload.assetId);
    }
    const sprite = target && target.sprite;
    const resources = payload.assetType === 'sound' ?
        (sprite && sprite.sounds) :
        (sprite && sprite.costumes);
    const resource = resources && resources[payload.assetIndex];
    if (resource && resource.asset && resource.asset.data) return resource.asset.data;
    return getAssetData(runtime, payload.assetId);
};

// 文件夹下载：递归收集目录下的文件，保留层级；文件名做最小限度的跨平台清洗。
const sanitizeSegment = name => {
    const raw = typeof name === 'undefined' || name === null ? '' : name;
    const cleaned = String(raw)
        .replace(/[\\/:*?"<>|]/g, '_')
        .replace(/^\.+$/, '_')
        .replace(/[. ]+$/, '')
        .trim();
    return cleaned || skyT("未命名");
};

const uniqueSegment = (name, used) => {
    let candidate = name;
    let index = 2;
    while (used.has(candidate.toLowerCase())) {
        candidate = `${name} (${index})`;
        index += 1;
    }
    used.add(candidate.toLowerCase());
    return candidate;
};

const collectFolderEntries = (vm, folder, folderSort) => {
    const files = [];
    const dirs = [];
    const walk = (current, prefix) => {
        // 每个目录都写入自己的排序状态；用隐藏的 .sky-folder.json 保存，
        // 重新拿到这个文件夹时能知道它原来按什么顺序排。
        files.push({
            path: `${prefix}${SORT_META_FILENAME}`,
            data: JSON.stringify(getFolderSortMetadata(folderSort, current.id), null, 2)
        });
        const children = sortNodes(
            Array.isArray(current && current.children) ? current.children : [],
            getFolderSortState(folderSort, current.id)
        );
        const used = new Set([SORT_META_FILENAME.toLowerCase()]);
        children.forEach(child => {
            if (!child) return;
            if (child.kind === 'folder') {
                // 固定目录在界面里显示当前语言，但导出到 zip 时保留英文真实路径段；
                // 用户命名的角色目录没有 pathName，继续使用角色名。
                const name = uniqueSegment(sanitizeSegment(child.pathName || child.name), used);
                const dirPath = `${prefix}${name}`;
                dirs.push(dirPath);
                walk(child, `${dirPath}/`);
                return;
            }
            if (child.kind !== 'file') return;
            const data = getFileData(vm, child);
            if (!data) return;
            const name = uniqueSegment(sanitizeSegment(child.name), used);
            files.push({path: `${prefix}${name}`, data});
        });
    };
    walk(folder, '');
    return {files, dirs};
};

const downloadFolder = (vm, folder, folderSort) => {
    if (!folder || folder.kind !== 'folder') return Promise.resolve(false);
    const {files, dirs} = collectFolderEntries(vm, folder, folderSort);
    if (files.length === 0 && dirs.length === 0) return Promise.resolve(false);

    const zip = new JSZip();
    dirs.forEach(dir => zip.folder(dir));
    files.forEach(file => zip.file(file.path, file.data));

    const zipName = `${sanitizeSegment(folder.name)}.zip`;
    return zip.generateAsync({
        type: 'uint8array',
        mimeType: ZIP_MIME,
        compression: 'DEFLATE',
        compressionOptions: {level: 6}
    })
        .then(bytes => {
            if (!bytes) return false;
            saveBlob(new Blob([bytes], {type: ZIP_MIME}), zipName);
            return true;
        })
        .catch(() => false);
};

// 造型/声音：原始资源文件下载
const downloadAsset = (vm, payload) => {
    const runtime = vm && vm.runtime;
    // 3D 贴图可能是内嵌 data URI，没有 assetId；先走统一的资源定位。
    const data = getFileData(vm, {payload}) || getAssetData(runtime, payload.assetId);
    if (!data) return false;
    saveBlob(new Blob([data], {type: getMimeType(payload.fileName)}), payload.fileName);
    return true;
};

// 项目 .js：工程 JSON 文本下载
const downloadProjectJson = (vm, payload) => {
    if (!vm || typeof vm.toJSON !== 'function') return false;
    const projectJson = vm.toJSON();
    if (typeof projectJson !== 'string') return false;
    saveBlob(
        new Blob([projectJson], {type: getMimeType(payload.fileName)}),
        payload.fileName
    );
    return true;
};

// 3D 模型：把角色 models[] 里的 data URI 还原成原始文件下载
const downloadModel = (vm, payload) => {
    const data = getFileData(vm, {payload});
    if (!data) return false;
    saveBlob(new Blob([data], {type: getMimeType(payload.fileName)}), payload.fileName);
    return true;
};

// 收集角色自有资源的二进制（文件名沿用 md5ext，与 sb3 内部引用一致）
const collectSpriteAssets = (runtime, sprite) => {
    const resources = [].concat(sprite.costumes || [], sprite.sounds || []);
    return resources.reduce((files, resource) => {
        const dataFormat = (resource.dataFormat || '').toLowerCase();
        const assetId = resource.assetId || null;
        const md5ext = resource.md5ext || (assetId ? `${assetId}.${dataFormat}` : null);
        const data = assetId ? getAssetData(runtime, assetId) : null;
        if (!md5ext || !data) return files;
        return files.concat([{name: md5ext, data}]);
    }, []);
};

// 3D 贴图资源与造型/声音同属角色资产：.sprite3 里必须带 `${assetId}.${dataFormat}`，
// 否则导出后重新导入会只剩贴图条目、没有贴图二进制。
const collectSpriteTextures = (runtime, target) => {
    const textures = target && Array.isArray(target.textures) ? target.textures : [];
    return textures.reduce((files, texture) => {
        if (!texture) return files;
        const dataFormat = (texture.dataFormat || (texture.md5ext ? texture.md5ext.split('.').pop() : '') || '')
            .toLowerCase();
        if (texture.data) {
            const inlineData = decodeDataUri(texture.data);
            if (inlineData && dataFormat) {
                const inlineName = `${texture.id || 'texture'}.${dataFormat}`;
                return files.concat([{name: inlineName, data: inlineData}]);
            }
        }
        const assetId = texture.assetId || null;
        const md5ext = texture.md5ext || (assetId && dataFormat ? `${assetId}.${dataFormat}` : null);
        const data = assetId ? getAssetData(runtime, assetId) : null;
        if (!md5ext || !data) return files;
        return files.concat([{name: md5ext, data}]);
    }, []);
};

// 从工程序列化结果中取出「与 target 对应的角色 json」
// 说明：sb3 的角色对象按 runtime 中原始 target 顺序排列，故先用索引定位，
//       再用名称做一次校验，避免角色重名时取错。
const resolveSerializedSprite = (vm, target) => {
    const runtime = vm.runtime;
    const orderedTargets = (runtime.targets || [])
        .filter(item => item && !item.isStage && item.isOriginal !== false);
    const index = orderedTargets.findIndex(item => item.id === target.id);
    if (index === -1) return null;
    if (typeof vm.toJSON !== 'function') return null;

    const project = JSON.parse(vm.toJSON());
    const serializedSprites = (project.targets || []).filter(item => !item.isStage);
    const candidate = serializedSprites[index];
    const targetName = (target.getName && target.getName()) || (target.sprite && target.sprite.name);
    if (candidate && candidate.name === targetName) return candidate;
    return serializedSprites.find(item => item.name === targetName) || null;
};

// 角色 .sprite3：@turbowarp/jszip 打包（角色 json + 全部资源）
const buildSprite3Bytes = (vm, targetId) => {
    const runtime = vm && vm.runtime;
    const target = runtime && typeof runtime.getTargetById === 'function' ?
        runtime.getTargetById(targetId) :
        null;
    if (!target || !target.sprite) return Promise.reject(new Error('角色资源不存在'));

    const sprite = target.sprite;
    const serialized = resolveSerializedSprite(vm, target);
    if (!serialized) return Promise.reject(new Error('角色序列化结果不可用'));

    const zip = new JSZip();
    // scratch-parser 只认 sprite.json（允许一层子目录）；用角色名当 json 名
    // 会导致 .sprite3 能下载却不能重新导入。
    zip.file('sprite.json', JSON.stringify(serialized));
    collectSpriteAssets(runtime, sprite).forEach(file => {
        zip.file(file.name, file.data);
    });
    collectSpriteTextures(runtime, target).forEach(file => {
        zip.file(file.name, file.data);
    });

    return zip.generateAsync({
        type: 'uint8array',
        mimeType: SPRITE3_MIME,
        compression: 'DEFLATE',
        compressionOptions: {level: 6}
    });
};

// 兜底：scratch-vm 自带导出（内部同样使用 @turbowarp/jszip）
const buildSprite3BytesViaVm = (vm, targetId) => {
    if (!vm || typeof vm.exportSprite !== 'function') {
        return Promise.reject(new Error('导出能力不可用'));
    }
    return Promise.resolve(vm.exportSprite(targetId, 'uint8array'));
};

// 角色 .sprite3：打包后按 zip 保存
const downloadSprite3 = (vm, payload) => {
    const ensureBytes = bytes => {
        if (!bytes) throw new Error('打包结果为空');
        saveBlob(new Blob([bytes], {type: SPRITE3_MIME}), payload.fileName);
        return true;
    };
    return buildSprite3Bytes(vm, payload.targetId)
        .catch(() => buildSprite3BytesViaVm(vm, payload.targetId))
        .then(ensureBytes)
        .catch(() => false);
};

/**
 * 按节点下载（唯一入口）
 * @param {object} vm - scratch-vm 实例
 * @param {object} node - 树节点（需含 payload）
 * @param {object} [options] - 下载选项；{folder: true} 强制按目录打包
 * @returns {Promise<boolean>} 是否成功触发下载
 */
const downloadNode = (vm, node, options) => {
    const payload = node && node.payload;
    const forceFolder = !!(options && options.folder);
    const folderSort = options && options.folderSort;
    // .sprite3 同时是角色目录和打包文件：显式「下载文件夹」必须走目录打包，
    // 只有普通「下载 .sprite3」才生成可直接导入的 sprite3。
    if (node && node.kind === 'folder' && forceFolder) return downloadFolder(vm, node, folderSort);
    if (payload && payload.type === 'sprite3') return downloadSprite3(vm, payload);
    if (node && node.kind === 'folder') return downloadFolder(vm, node, folderSort);
    if (!payload) return Promise.resolve(false);
    if (payload.type === 'asset') return Promise.resolve(downloadAsset(vm, payload));
    if (payload.type === 'project') return Promise.resolve(downloadProjectJson(vm, payload));
    if (payload.type === 'model') return Promise.resolve(downloadModel(vm, payload));
    return Promise.resolve(false);
};

export {
    downloadNode,
    downloadAsset,
    downloadProjectJson,
    downloadSprite3,
    downloadFolder,
    getFileData
};
