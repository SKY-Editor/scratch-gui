/**
 * 云盘资产 → 当前项目角色。
 *
 * 云盘窗口只负责取文件；"这个文件能不能进当前角色"统一由空间闸门判定，
 * 真正的写入逻辑集中在这里，避免云盘、3D 画室、造型页各写一份。
 *
 * 支持的载荷：
 *   · 3D 模型（.glb/.gltf/.obj/.stl/.fbx）→ content 角色的 models
 *   · 贴图（png/jpg/jpeg/webp/gif/bmp）→ content 角色的 textures
 *   · 图片（含 svg）→ ui / 舞台角色的造型（舞台按背景处理）
 *   · 音频（mp3/wav）→ 任意角色的声音
 */

import {canAccept, PAYLOAD} from './space-gate';
import {spaceKeyOf} from './space-capabilities';
import {captureCurrentModelThumbnail, markThumbnailDirty} from './sky-3d-thumbnails';
import {costumeUpload, soundUpload} from './file-uploader';

const MODEL_FORMATS = {
    glb: 'gltf',
    gltf: 'gltf',
    obj: 'obj',
    stl: 'stl',
    fbx: 'fbx'
};

// 3D 引擎的贴图加载器按位图处理，不接受 svg。
const TEXTURE_FORMATS = {
    png: 'png',
    jpg: 'jpg',
    jpeg: 'jpg',
    webp: 'webp',
    gif: 'gif',
    bmp: 'bmp'
};

const COSTUME_FORMATS = Object.assign({}, TEXTURE_FORMATS, {svg: 'svg'});
const AUDIO_FORMATS = {mp3: 'mp3', wav: 'wav'};

const MIME_BY_FORMAT = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    gif: 'image/gif',
    bmp: 'image/bmp',
    svg: 'image/svg+xml',
    mp3: 'audio/mpeg',
    wav: 'audio/wav'
};

const extOf = name => {
    const match = /\.([a-z0-9]+)$/i.exec(String(name || ''));
    return match ? match[1].toLowerCase() : '';
};

const baseNameOf = name => String(name || '未命名').replace(/\.[^.]+$/, '') || '未命名';

const normalizeMime = (mime, format) => {
    const value = String(mime || '')
        .toLowerCase()
        .split(';')[0]
        .trim();
    // 云盘 / 浏览器经常把图片和模型标成通用二进制，不能拿它去喂图片解码器。
    if (!value || value === 'application/octet-stream' || value === 'binary/octet-stream') {
        return MIME_BY_FORMAT[format] || '';
    }
    if (value === 'image/jpg') return 'image/jpeg';
    if (value === 'audio/mp3') return 'audio/mpeg';
    if (value === 'audio/x-wav' || value === 'audio/wave' || value === 'audio/x-pn-wav') {
        return 'audio/wav';
    }
    return value;
};

const targetNameOf = target => (
    target && typeof target.getName === 'function' ? target.getName() : '当前角色'
);

const readAsDataUri = file => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('读取模型文件失败'));
    reader.readAsDataURL(file);
});

const entryId = prefix => `${prefix}-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 6)}`;

const emitChanged = vm => {
    const runtime = vm && vm.runtime;
    if (runtime && typeof runtime.emitProjectChanged === 'function') {
        runtime.emitProjectChanged();
    }
    if (vm && typeof vm.emitTargetsUpdate === 'function') {
        vm.emitTargetsUpdate(false);
    }
};

/**
 * 判断云盘文件是否属于可以“送入项目”的资产类型。
 * 只按扩展名，不依赖浏览器给的 MIME（.glb 常被识别成空 / octet-stream）。
 * @param {string} fileName 文件名
 * @returns {boolean} 是否显示“送入项目”入口
 */
const isCloudImportCandidate = fileName => {
    const ext = extOf(fileName);
    return Boolean(MODEL_FORMATS[ext] || TEXTURE_FORMATS[ext] || ext === 'svg' || AUDIO_FORMATS[ext]);
};

/**
 * 在下载之前先算清楚：这个文件会变成什么、当前角色收不收。
 * @param {object} options 参数
 * @param {object} options.vm 虚拟机
 * @param {object} options.target 目标角色（vm.editingTarget）
 * @param {string} options.fileName 文件名
 * @param {string} [options.mime] 文件 MIME
 * @returns {object} {ok, reason, kind, payloadType, format, mime, targetSpace}
 */
const planCloudAssetImport = ({vm, target, fileName, mime}) => {
    if (!vm || !vm.runtime) {
        return {ok: false, reason: '编辑器还没有准备好，稍后再试。'};
    }
    if (!target) {
        return {ok: false, reason: '请先在角色列表里选中一个角色，再送入云盘文件。'};
    }

    const ext = extOf(fileName);
    if (!isCloudImportCandidate(fileName)) {
        return {ok: false, reason: '这个文件不能直接送入角色。作品文件请用“打开作品”。'};
    }

    const targetSpace = spaceKeyOf(target, vm.runtime);
    let kind = '';
    let payloadType = '';
    let format = '';
    let action = '';

    if (MODEL_FORMATS[ext]) {
        kind = 'model';
        payloadType = PAYLOAD.MODEL;
        format = MODEL_FORMATS[ext];
        action = 'model';
    } else if (AUDIO_FORMATS[ext]) {
        kind = 'audio';
        payloadType = PAYLOAD.SOUND;
        format = AUDIO_FORMATS[ext];
        action = 'sound';
    } else if (TEXTURE_FORMATS[ext] || ext === 'svg') {
        if (targetSpace === 'content') {
            if (!TEXTURE_FORMATS[ext]) {
                return {
                    ok: false,
                    reason: '3D 贴图暂不支持 SVG，请先导出成 PNG 或 JPG 再送入项目。'
                };
            }
            kind = 'texture';
            payloadType = PAYLOAD.TEXTURE;
            format = TEXTURE_FORMATS[ext];
            action = 'texture';
        } else {
            kind = 'costume';
            payloadType = PAYLOAD.COSTUME;
            format = COSTUME_FORMATS[ext];
            action = 'costume';
        }
    } else {
        return {ok: false, reason: '这个文件不能直接送入角色。'};
    }

    const verdict = canAccept({
        target: target,
        runtime: vm.runtime,
        payloadType: payloadType
    });
    if (!verdict.ok) {
        return {
            ok: false,
            code: verdict.code,
            reason: verdict.reason || '当前角色不能接收这个文件。',
            kind: kind,
            payloadType: payloadType,
            targetSpace: targetSpace
        };
    }

    return {
        ok: true,
        kind: kind,
        payloadType: payloadType,
        format: format,
        mime: normalizeMime(mime, format),
        action: action,
        targetSpace: targetSpace
    };
};

const importModel = async ({vm, target, file, plan}) => {
    const state = target.sky3d || (target.sky3d = {});
    const list = Array.isArray(target.models) ? target.models.slice() : [];
    // 切走之前给当前模型补一张图；没有 3D 引擎时这个调用是空操作。
    if (list.length) captureCurrentModelThumbnail(target);
    const data = await readAsDataUri(file);
    const id = entryId('model');
    const entry = {
        id: id,
        type: plan.format,
        name: file.name,
        data: data
    };
    // eslint-disable-next-line require-atomic-updates
    target.models = list.concat(entry);
    state.modelId = id;
    // 老字段不再写入；存档里只保留 models / modelId。
    delete state.model;
    markThumbnailDirty(target);
    emitChanged(vm);
    return `已把模型「${file.name}」送到「${targetNameOf(target)}」，共 ${target.models.length} 个模型。`;
};

const importTexture = async ({vm, target, file, plan}) => {
    const storage = vm.runtime.storage;
    if (!storage) throw new Error('编辑器存储还没有准备好。');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const asset = storage.createAsset(
        storage.AssetType.ImageBitmap,
        plan.format,
        bytes,
        null,
        true // generate md5
    );
    // 缓存到 storage，引擎和文件树才能用 assetId 取回同一份二进制。
    if (storage.builtinHelper && typeof storage.builtinHelper._store === 'function') {
        storage.builtinHelper._store(asset.assetType, asset.dataFormat, asset.data, asset.assetId);
    }
    const state = target.sky3d || (target.sky3d = {});
    const entry = {
        id: entryId('texture'),
        name: file.name,
        assetId: asset.assetId,
        md5ext: `${asset.assetId}.${plan.format}`,
        dataFormat: plan.format,
        contentType: plan.mime || MIME_BY_FORMAT[plan.format] || 'image/png',
        source: 'cloud'
    };
    target.textures = (Array.isArray(target.textures) ? target.textures.slice() : []).concat(entry);
    state.textureId = entry.id;
    state.texture = 'texture';
    delete state.textureImage;
    if (!state.uvRepeat) state.uvRepeat = 1;
    emitChanged(vm);
    return `已把贴图「${file.name}」应用到「${targetNameOf(target)}」。`;
};

const importCostume = async ({vm, target, file, plan}) => {
    const buffer = await file.arrayBuffer();
    const mime = plan.mime || MIME_BY_FORMAT[plan.format] || '';
    const baseName = baseNameOf(file.name);
    await new Promise((resolve, reject) => {
        try {
            costumeUpload(buffer, mime, vm, costumes => {
                const list = Array.isArray(costumes) ? costumes : [costumes];
                list.forEach((costume, index) => {
                    costume.name = `${baseName}${index ? index + 1 : ''}`;
                });
                Promise.all(list.map(costume => vm.addCostume(costume.md5, costume, target.id)))
                    .then(resolve, reject);
            }, reject);
        } catch (error) {
            reject(error);
        }
    });
    emitChanged(vm);
    return `已把图片「${file.name}」添加为「${targetNameOf(target)}」的造型。`;
};

const importSound = async ({vm, target, file, plan}) => {
    const storage = vm.runtime.storage;
    if (!storage) throw new Error('编辑器存储还没有准备好。');
    const buffer = await file.arrayBuffer();
    const mime = plan.mime || MIME_BY_FORMAT[plan.format] || '';
    const baseName = baseNameOf(file.name);
    await new Promise((resolve, reject) => {
        try {
            soundUpload(buffer, mime, storage, newSound => {
                newSound.name = baseName;
                vm.addSound(newSound, target.id).then(resolve, reject);
            }, reject);
        } catch (error) {
            reject(error);
        }
    });
    emitChanged(vm);
    return `已把音频「${file.name}」添加到「${targetNameOf(target)}」。`;
};

/**
 * 真正把文件写进角色。调用前应先跑 planCloudAssetImport。
 * @param {object} options 参数
 * @param {object} options.vm 虚拟机
 * @param {object} options.target 目标角色
 * @param {File} options.file 已下载到本地的文件
 * @param {object} [options.plan] 预先算好的导入计划
 * @returns {Promise<string>} 给用户看的结果文案
 */
const importCloudAsset = async ({vm, target, file, plan}) => {
    const nextPlan = plan || planCloudAssetImport({
        vm: vm,
        target: target,
        fileName: file && file.name,
        mime: file && file.type
    });
    if (!nextPlan.ok) throw new Error(nextPlan.reason || '这个文件不能送入项目。');
    if (!file) throw new Error('云盘文件还没有下载完成。');

    if (nextPlan.kind === 'model') {
        const message = await importModel({vm, target, file, plan: nextPlan});
        return message;
    }
    if (nextPlan.kind === 'texture') {
        const message = await importTexture({vm, target, file, plan: nextPlan});
        return message;
    }
    if (nextPlan.kind === 'costume') {
        const message = await importCostume({vm, target, file, plan: nextPlan});
        return message;
    }
    if (nextPlan.kind === 'audio') {
        const message = await importSound({vm, target, file, plan: nextPlan});
        return message;
    }
    throw new Error('不支持的云盘文件类型。');
};

// 自动化验证入口：脚本可以直接用真实 VM + File 走同一条导入链路。
/* eslint-disable no-undef */
if (typeof window !== 'undefined') {
    window.__skyCloudAssetImport = {
        isCloudImportCandidate,
        planCloudAssetImport,
        importCloudAsset
    };
}
/* eslint-enable no-undef */

export {
    AUDIO_FORMATS,
    COSTUME_FORMATS,
    MODEL_FORMATS,
    TEXTURE_FORMATS,
    importCloudAsset,
    isCloudImportCandidate,
    planCloudAssetImport
};
