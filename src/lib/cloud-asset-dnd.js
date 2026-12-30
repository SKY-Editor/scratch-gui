/**
 * 云盘文件 → 当前项目 / 新角色 / 新项目。
 *
 * 云盘窗口里的卡片可以像本地文件一样拖出来。这里集中处理三件事：
 *   1. 把云盘文件信息写进 DataTransfer（只传 id，不传二进制）；
 *   2. 根据落点（角色卡、背景板、角色区空白处）下载并写入项目；
 *   3. 给「导入当前项目」弹窗生成可选目标列表。
 *
 * 真正的资产写入仍复用 cloud-asset-import.js，避免和点按导入出现两套行为。
 */

import JSZip from '@turbowarp/jszip';
import {fetchDriveDownloadUrl, guessDriveMime} from './sky-pointerdrive-api.js';
import {
    importCloudAsset,
    isCloudImportCandidate,
    planCloudAssetImport
} from './cloud-asset-import.js';
import {empty3dSprite} from './empty-assets';
import {spriteUpload} from './file-uploader';
import {requestOpenProjectFile} from './project-tabs-events.js';

const CLOUD_ASSET_MIME = 'application/x-sky-cloud-asset';

const MODEL_EXT = /\.(glb|gltf|obj|stl|fbx)$/i;
const IMAGE_EXT = /\.(png|jpe?g|webp|gif|bmp|svg)$/i;
const AUDIO_EXT = /\.(mp3|wav)$/i;
const ROLE_EXT = /\.(sprite2|sprite3)$/i;
const PROJECT_EXT = /\.(sb3|skye|skye3d|ocb|star|rj[23]?)$/i;

const fileNameOf = file => (file && (file.filename || file.name)) || '未命名文件';
const fileIdOf = file => {
    const value = file && (typeof file.id !== 'undefined' && file.id !== null ? file.id : file.shareId);
    return String(value || '');
};
const fileMimeOf = file => (
    (file && (file.mime || file.type)) ||
    guessDriveMime(fileNameOf(file)) ||
    'application/octet-stream'
);

const baseNameOf = name => String(name || '未命名').replace(/\.[^.]+$/, '') || '未命名';

/**
 * 是否是作品包（.sb3 / .skye / .skye3d / .ocb 等）。
 * @param {string} fileName 文件名
 * @returns {boolean} 是否作品包
 */
const isCloudProjectFile = fileName => PROJECT_EXT.test(String(fileName || ''));
/**
 * 是否是单个角色包（.sprite3 / .sprite2）。
 * @param {string} fileName 文件名
 * @returns {boolean} 是否角色包
 */
const isCloudRoleFile = fileName => ROLE_EXT.test(String(fileName || ''));

/**
 * 云盘卡片上是否显示「导入当前项目」入口。
 * 资产走角色/舞台，角色文件走新角色，作品包走新项目。
 * @param {string} fileName 文件名
 * @returns {boolean} 是否显示导入入口
 */
const isCloudSendCandidate = fileName => (
    isCloudImportCandidate(fileName) ||
    isCloudRoleFile(fileName) ||
    isCloudProjectFile(fileName)
);

const hasCloudTransferType = dataTransfer => {
    if (!dataTransfer || !dataTransfer.types) return false;
    if (typeof dataTransfer.types.includes === 'function') {
        return dataTransfer.types.includes(CLOUD_ASSET_MIME);
    }
    return Array.prototype.indexOf.call(dataTransfer.types, CLOUD_ASSET_MIME) !== -1;
};

const writeCloudDragData = (dataTransfer, file) => {
    if (!dataTransfer || !file) return false;
    const id = fileIdOf(file);
    if (!id) return false;
    const payload = {
        id,
        name: fileNameOf(file),
        mime: fileMimeOf(file),
        size: Number(file.size || 0)
    };
    try {
        dataTransfer.setData(CLOUD_ASSET_MIME, JSON.stringify(payload));
        // 普通文本回退值，方便调试；也避免部分平台把自定义类型当成空拖动。
        dataTransfer.setData('text/plain', payload.name);
        dataTransfer.effectAllowed = 'copy';
        return true;
    } catch (error) {
        return false;
    }
};

const readCloudDragData = dataTransfer => {
    if (!dataTransfer || !hasCloudTransferType(dataTransfer)) return null;
    try {
        const raw = dataTransfer.getData(CLOUD_ASSET_MIME);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || !parsed.id || !parsed.name) return null;
        return {
            id: String(parsed.id),
            name: String(parsed.name),
            mime: parsed.mime || guessDriveMime(parsed.name) || 'application/octet-stream',
            size: Number(parsed.size) || 0
        };
    } catch (error) {
        return null;
    }
};

/**
 * 下载云盘文件到浏览器内存。拖放和点按弹窗都走这里，错误文案保持一致。
 * @param {object} file 云盘文件或拖放载荷
 * @returns {Promise<File>} 浏览器 File
 */
const downloadCloudFile = async file => {
    const id = fileIdOf(file);
    const fileName = fileNameOf(file);
    if (!id) throw new Error('云盘文件缺少 id，无法下载');
    const url = await fetchDriveDownloadUrl(id, false);
    if (!url) throw new Error('服务器没有返回下载地址');
    let response;
    try {
        response = await fetch(url);
    } catch (error) {
        throw new Error('下载地址读取失败，云盘对象存储可能没有开放跨域访问');
    }
    if (!response.ok) throw new Error(`下载失败（HTTP ${response.status}）`);
    const blob = await response.blob();
    return new File(
        [blob],
        fileName,
        {type: blob.type || guessDriveMime(fileName) || fileMimeOf(file) || 'application/octet-stream'}
    );
};

const canCreateRoleInProject = (runtime, space) => {
    const scene = runtime && runtime.sky3d;
    const is3D = Boolean(scene && scene.enabled);
    const isHybrid = Boolean(is3D && scene.mode === 'hybrid');
    if (space === 'content') {
        if (!is3D) {
            return {ok: false, reason: '当前是 2D 项目，不能新建 3D 角色。'};
        }
        return {ok: true};
    }
    if (is3D && !isHybrid) {
        return {ok: false, reason: '当前是纯 3D 项目，不能新建 2D 角色。请新建 3D 角色。'};
    }
    return {ok: true};
};

const readSpriteSpace = async buffer => {
    try {
        const zip = await JSZip.loadAsync(buffer);
        // vm.exportSprite 生成的角色包用 sprite.json；
        // 有些旧包 / 第三方包沿用 project.json。两种都读。
        const manifest = zip.file('sprite.json') || zip.file('project.json');
        if (!manifest) return {space: 'ui', name: ''};
        const text = await manifest.async('string');
        const json = JSON.parse(text);
        const sprite = (json.targets && json.targets[0]) || json;
        let space = sprite.space;
        if (!space) space = (sprite.kind === '3d' || Array.isArray(sprite.models)) ? 'content' : 'ui';
        return {space, name: sprite.name || ''};
    } catch (error) {
        // 让 vm.addSprite 自己给出更准确的校验错误，不在这里吞掉。
        return {space: null, name: ''};
    }
};

const uniqueName = (baseName, usedNames) => {
    const base = String(baseName || '未命名').trim() || '未命名';
    if (usedNames.indexOf(base) === -1) return base;
    let index = 2;
    while (usedNames.indexOf(`${base} ${index}`) !== -1) index += 1;
    return `${base} ${index}`;
};

const targetIds = vm => new Set(
    ((vm && vm.runtime && vm.runtime.targets) || []).map(target => target.id)
);

const findNewTarget = (vm, beforeIds) => (
    ((vm && vm.runtime && vm.runtime.targets) || [])
        .filter(target => target && !target.isStage && !beforeIds.has(target.id))[0] || null
);

const usedRoleNames = vm => (
    ((vm && vm.runtime && vm.runtime.targets) || [])
        .filter(target => target && !target.isStage)
        .map(target => (target.getName ? target.getName() : target.sprite && target.sprite.name))
        .filter(Boolean)
);

const notifyProjectChanged = vm => {
    if (vm && vm.runtime && typeof vm.runtime.emitProjectChanged === 'function') {
        vm.runtime.emitProjectChanged();
    }
    if (vm && typeof vm.emitTargetsUpdate === 'function') vm.emitTargetsUpdate(false);
};

const addRoleFromRoleBuffer = async ({vm, buffer, name}) => {
    const beforeIds = targetIds(vm);
    await vm.addSprite(new Uint8Array(buffer));
    const target = findNewTarget(vm, beforeIds);
    if (target && typeof vm.setEditingTarget === 'function') {
        vm.setEditingTarget(target.id);
    }
    notifyProjectChanged(vm);
    return `已导入角色「${(target && target.getName && target.getName()) || name}」。`;
};

const createRoleFromRoleFile = async ({vm, file}) => {
    const buffer = await file.arrayBuffer();
    const info = await readSpriteSpace(buffer);
    if (info.space) {
        const verdict = canCreateRoleInProject(vm.runtime, info.space);
        if (!verdict.ok) throw new Error(verdict.reason);
    }
    return addRoleFromRoleBuffer({vm, buffer, name: info.name || baseNameOf(file.name)});
};

const createRoleFromImage = async ({vm, file}) => {
    const verdict = canCreateRoleInProject(vm.runtime, 'ui');
    if (!verdict.ok) throw new Error(verdict.reason);
    const buffer = await file.arrayBuffer();
    const mime = file.type || guessDriveMime(file.name) || 'image/png';
    const baseName = baseNameOf(file.name);
    const beforeIds = targetIds(vm);
    await new Promise((resolve, reject) => {
        try {
            spriteUpload(buffer, mime, baseName, vm, spriteJSON => {
                Promise.resolve(vm.addSprite(spriteJSON)).then(resolve, reject);
            }, reject);
        } catch (error) {
            reject(error);
        }
    });
    const target = findNewTarget(vm, beforeIds);
    if (target && typeof vm.setEditingTarget === 'function') {
        vm.setEditingTarget(target.id);
    }
    notifyProjectChanged(vm);
    return `已用图片「${file.name}」创建角色「${
        (target && target.getName && target.getName()) || baseName
    }」。`;
};

const createRoleFromModel = async ({vm, file}) => {
    const verdict = canCreateRoleInProject(vm.runtime, 'content');
    if (!verdict.ok) throw new Error(verdict.reason);
    const name = uniqueName(baseNameOf(file.name), usedRoleNames(vm));
    const beforeIds = targetIds(vm);
    await vm.addSprite(JSON.stringify(empty3dSprite(name)));
    const target = findNewTarget(vm, beforeIds);
    if (!target) throw new Error('3D 角色已经创建，但没有找到新角色');
    const plan = planCloudAssetImport({
        vm,
        target,
        fileName: file.name,
        mime: fileMimeOf(file)
    });
    if (!plan.ok) throw new Error(plan.reason || '这个模型不能放入新建的 3D 角色。');
    await importCloudAsset({vm, target, file, plan});
    if (typeof vm.setEditingTarget === 'function') vm.setEditingTarget(target.id);
    notifyProjectChanged(vm);
    return `已用模型「${file.name}」创建角色「${target.getName()}」。`;
};

/**
 * 根据文件类型创建新角色。图片 → 2D 角色，模型 → 3D 角色，.sprite3 → 原角色。
 * @param {object} options 参数
 * @param {object} options.vm 虚拟机
 * @param {File} options.file 已下载的文件
 * @returns {Promise<string>} 用户可读结果
 */
const createRoleFromCloudFile = ({vm, file}) => {
    if (!vm || !file) throw new Error('缺少文件，无法创建角色');
    const name = fileNameOf(file);
    if (isCloudProjectFile(name)) {
        throw new Error('作品文件不能创建为角色，请用「导入为新项目」。');
    }
    if (isCloudRoleFile(name)) return createRoleFromRoleFile({vm, file});
    if (MODEL_EXT.test(name)) return createRoleFromModel({vm, file});
    if (IMAGE_EXT.test(name)) return createRoleFromImage({vm, file});
    if (AUDIO_EXT.test(name)) {
        throw new Error('音频不能创建角色，请拖到某个角色或舞台上添加为声音。');
    }
    throw new Error('这个文件不能创建角色。');
};

/**
 * 打开云盘作品为新项目标签页。
 * @param {File} file 已下载的作品文件
 * @returns {Promise<string>} 用户可读结果
 */
const openCloudProjectFile = file => {
    const handled = requestOpenProjectFile(file);
    if (!handled) throw new Error('当前页面没有项目标签栏，无法导入为新项目。');
    return `已在新标签页打开「${file.name}」。`;
};

/**
 * 把带目标 id 的云盘文件真正写入项目。
 * @param {object} options 参数
 * @param {object} options.vm 虚拟机
 * @param {string} options.targetId 目标角色 / 舞台 id
 * @param {File} options.file 已下载的文件
 * @returns {Promise<string>} 用户可读结果
 */
const importCloudFileToTarget = ({vm, targetId, file}) => {
    const runtime = vm && vm.runtime;
    const target = runtime && typeof runtime.getTargetById === 'function' ?
        runtime.getTargetById(targetId) :
        null;
    if (!target) throw new Error('目标角色或舞台已不存在');
    const plan = planCloudAssetImport({
        vm,
        target,
        fileName: file.name,
        mime: fileMimeOf(file)
    });
    if (!plan.ok) throw new Error(plan.reason || '目标角色不能接收这个文件。');
    return importCloudAsset({vm, target, file, plan});
};

/**
 * 处理拖放落到项目里的云盘文件。
 * @param {object} options 参数
 * @param {object} options.vm 虚拟机
 * @param {object} options.payload 云盘拖放载荷
 * @param {string} [options.targetId] 落点角色 / 舞台 id
 * @param {boolean} [options.createSprite] 是否落在角色区空白处
 * @returns {Promise<object>} {ok, message}
 */
const applyCloudAssetDrop = async ({vm, payload, targetId, createSprite}) => {
    if (!vm || !payload) {
        return {ok: false, message: '拖放信息不完整，无法导入云盘文件'};
    }
    try {
        const file = await downloadCloudFile(payload);
        if (isCloudProjectFile(file.name)) {
            return {ok: true, message: await openCloudProjectFile(file)};
        }
        if (isCloudRoleFile(file.name)) {
            return {ok: true, message: await createRoleFromCloudFile({vm, file})};
        }

        const runtime = vm.runtime;
        const target = targetId && typeof runtime.getTargetById === 'function' ?
            runtime.getTargetById(targetId) :
            null;

        // 拖到角色区空白处：图片 / 模型创建新角色。
        if (createSprite && !target) {
            return {ok: true, message: await createRoleFromCloudFile({vm, file})};
        }
        // 模型拖到舞台：没有可挂载的 3D 角色，按“新建 3D 角色”处理。
        if (target && target.isStage && MODEL_EXT.test(file.name)) {
            return {ok: true, message: await createRoleFromCloudFile({vm, file})};
        }
        if (!target) {
            return {ok: false, message: '请把云盘文件拖到角色、背景板或角色区空白处'};
        }
        const message = await importCloudFileToTarget({vm, targetId: target.id, file});
        return {ok: true, message};
    } catch (error) {
        return {ok: false, message: (error && error.message) || '导入云盘文件失败'};
    }
};

const targetLabel = target => {
    if (!target) return '角色';
    if (target.isStage) return '舞台（背景）';
    const name = target.getName ? target.getName() : (target.sprite && target.sprite.name) || '角色';
    return name;
};

const targetKindLabel = target => {
    if (!target) return '';
    if (target.isStage) return '2D 舞台';
    return target.kind === '3d' || Array.isArray(target.models) ? '3D 角色' : '2D 角色';
};

const actionHint = plan => {
    if (plan.kind === 'model') return '替换为这个模型';
    if (plan.kind === 'texture') return '设为该角色的贴图';
    if (plan.kind === 'costume') return plan.targetSpace === 'stage' ? '设为舞台背景' : '添加为造型';
    if (plan.kind === 'audio') return plan.targetSpace === 'stage' ? '添加到舞台声音' : '添加为声音';
    return '导入到这个目标';
};

/**
 * 生成「导入当前项目」弹窗的目标列表。
 * 不兼容的目标也会列出来，但置灰并写明原因，避免用户误以为角色丢了。
 * @param {object} vm 虚拟机
 * @param {object} file 云盘文件
 * @returns {Array<object>} 选项列表
 */
const buildCloudImportOptions = (vm, file) => {
    if (!vm || !file) return [];
    const fileName = fileNameOf(file);
    const mime = fileMimeOf(file);
    if (isCloudProjectFile(fileName)) {
        return [{
            key: 'project',
            kind: 'project',
            label: '导入为新项目',
            hint: '在新标签页打开，不覆盖当前项目',
            icon: 'project',
            disabled: false
        }];
    }
    if (isCloudRoleFile(fileName)) {
        return [{
            key: 'new-role',
            kind: 'new-role',
            label: '导入为新角色',
            hint: '沿用角色文件里的 2D / 3D 类型',
            icon: 'user',
            disabled: false
        }];
    }

    const options = [];
    const runtime = vm.runtime;
    // Scratch runtime 不一定暴露 runtime.stage，舞台仍可从 targets 里找。
    const stage = (runtime.targets || []).find(target => target && target.isStage) || runtime.stage;
    const targets = [stage].concat(
        (runtime.targets || []).filter(target => target && !target.isStage)
    ).filter(Boolean);

    targets.forEach(target => {
        const plan = planCloudAssetImport({
            vm,
            target,
            fileName,
            mime
        });
        options.push({
            key: `target:${target.id}`,
            kind: 'target',
            targetId: target.id,
            label: targetLabel(target),
            hint: plan.ok ? actionHint(plan) : plan.reason,
            icon: target.isStage ? 'image' : (targetKindLabel(target) === '3D 角色' ? 'cube' : 'user'),
            meta: targetKindLabel(target),
            disabled: !plan.ok
        });
    });

    if (IMAGE_EXT.test(fileName) || MODEL_EXT.test(fileName)) {
        const space = MODEL_EXT.test(fileName) ? 'content' : 'ui';
        const verdict = canCreateRoleInProject(runtime, space);
        options.push({
            key: 'new-role',
            kind: 'new-role',
            label: MODEL_EXT.test(fileName) ? '新建 3D 角色' : '新建 2D 角色',
            hint: verdict.ok ?
                (MODEL_EXT.test(fileName) ? '创建角色并放入这个模型' : '创建角色并放入这张图片') :
                verdict.reason,
            icon: MODEL_EXT.test(fileName) ? 'cube' : 'user',
            meta: '新角色',
            disabled: !verdict.ok
        });
    }

    return options;
};

/**
 * 执行弹窗里选中的导入目标。
 * @param {object} options 参数
 * @param {object} options.vm 虚拟机
 * @param {object} options.file 云盘文件
 * @param {string} options.optionKey buildCloudImportOptions 返回的 key
 * @returns {Promise<string>} 用户可读结果
 */
const runCloudImportOption = async ({vm, file, optionKey}) => {
    const localFile = await downloadCloudFile(file);
    if (optionKey === 'project') return openCloudProjectFile(localFile);
    if (optionKey === 'new-role') return createRoleFromCloudFile({vm, file: localFile});
    if (String(optionKey).indexOf('target:') === 0) {
        return importCloudFileToTarget({
            vm,
            targetId: String(optionKey).slice('target:'.length),
            file: localFile
        });
    }
    throw new Error('没有选择有效的导入目标');
};

export {
    CLOUD_ASSET_MIME,
    applyCloudAssetDrop,
    buildCloudImportOptions,
    canCreateRoleInProject,
    createRoleFromCloudFile,
    downloadCloudFile,
    hasCloudTransferType,
    isCloudProjectFile,
    isCloudRoleFile,
    isCloudSendCandidate,
    openCloudProjectFile,
    readCloudDragData,
    runCloudImportOption,
    writeCloudDragData
};

// 自动化验证入口：拖放和弹窗最终都会落到这些函数。
/* eslint-disable no-undef */
if (typeof window !== 'undefined') {
    window.__skyCloudAssetDnd = {
        applyCloudAssetDrop,
        buildCloudImportOptions,
        createRoleFromCloudFile,
        downloadCloudFile,
        isCloudProjectFile,
        isCloudRoleFile,
        isCloudSendCandidate,
        runCloudImportOption
    };
}
/* eslint-enable no-undef */
