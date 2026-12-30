// SKYEditor：文件管理器 → 角色 / 预览区的资源拖放
//
// 文件管理器里的造型、背景、声音不是宿主磁盘上的普通文件，而是 scratch-vm
// 运行时里的资源对象，所以这里不经过隐藏 <input type=file>，而是把「来源
// target + 资源下标」写进 DataTransfer，落到目标角色/舞台时直接调用 VM 的
// addCostume / addSound。这样拖动的是真实项目资源，也不会切换当前编辑角色。
import {cacheRuntimeAssets} from './project-fs-assets.js';
import {t as skyT} from '../../../Theme/sky-editor/lib/i18n.js';

const PROJECT_FS_ASSET_MIME = 'application/x-sky-project-asset';

const hasTransferType = dataTransfer => {
    if (!dataTransfer || !dataTransfer.types) return false;
    if (typeof dataTransfer.types.includes === 'function') {
        return dataTransfer.types.includes(PROJECT_FS_ASSET_MIME);
    }
    return Array.prototype.indexOf.call(dataTransfer.types, PROJECT_FS_ASSET_MIME) !== -1;
};

// 只允许拖动真正的二进制资源；工程 .js、.sprite3 目录不参与资源拖放。
// 3D 模型不是 asset（数据内嵌在 model.data 里），单独用 model 类型承载。
const buildAssetDragPayload = node => {
    if (!node || node.kind !== 'file' || !node.payload) return null;
    if (node.payload.type === 'model') {
        const {modelIndex, targetId} = node.payload;
        if (!targetId || !Number.isInteger(modelIndex)) return null;
        return {
            targetId,
            assetType: 'model',
            assetIndex: modelIndex,
            name: node.name || ''
        };
    }
    if (node.payload.type !== 'asset') return null;
    const {assetType, assetIndex, targetId, assetId, dataFormat} = node.payload;
    if (assetType !== 'costume' && assetType !== 'sound' && assetType !== 'texture') return null;
    if (!targetId || !Number.isInteger(assetIndex)) return null;
    return {
        targetId,
        assetType,
        assetIndex,
        assetId: assetId || '',
        dataFormat: dataFormat || '',
        name: node.name || ''
    };
};

const writeAssetDragData = (dataTransfer, payload) => {
    if (!dataTransfer || !payload) return false;
    const serialized = JSON.stringify(payload);
    try {
        dataTransfer.setData(PROJECT_FS_ASSET_MIME, serialized);
        // 给浏览器一个普通文本回退值，方便调试，也避免某些平台把拖动当成空载荷。
        dataTransfer.setData('text/plain', payload.name || '');
        dataTransfer.effectAllowed = 'copy';
        return true;
    } catch (error) {
        return false;
    }
};

const readAssetDragData = dataTransfer => {
    if (!dataTransfer || !hasTransferType(dataTransfer)) return null;
    try {
        const raw = dataTransfer.getData(PROJECT_FS_ASSET_MIME);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || !parsed.targetId) return null;
        if (parsed.assetType !== 'costume' && parsed.assetType !== 'sound' &&
            parsed.assetType !== 'texture' && parsed.assetType !== 'model') return null;
        if (!Number.isInteger(parsed.assetIndex)) return null;
        return parsed;
    } catch (error) {
        return null;
    }
};

const uniqueName = (baseName, usedNames) => {
    const base = String(baseName || skyT("未命名")).trim() || skyT("未命名");
    if (usedNames.indexOf(base) === -1) return base;
    let index = 2;
    while (usedNames.indexOf(`${base} ${index}`) !== -1) index += 1;
    return `${base} ${index}`;
};

// 模型/贴图带扩展名，重名时把序号插在扩展名前：立方体 2.glb，而不是 立方体.glb 2。
const uniqueFileName = (baseName, usedNames) => {
    const base = String(baseName || skyT("未命名")).trim() || skyT("未命名");
    const dot = base.lastIndexOf('.');
    const stem = dot > 0 ? base.slice(0, dot) : base;
    const ext = dot > 0 ? base.slice(dot) : '';
    const usedStems = usedNames.map(item => {
        const name = String(item || '');
        const itemDot = name.lastIndexOf('.');
        return itemDot > 0 ? name.slice(0, itemDot) : name;
    });
    return `${uniqueName(stem, usedStems)}${ext}`;
};

const is3DTarget = target => Boolean(
    target && (
        target.kind === '3d' ||
        (!target.kind && Array.isArray(target.models))
    )
);

const makeAssetId = prefix => (
    `${prefix}-${Date.now().toString(36)}-${
        Math.random().toString(36)
            .slice(2, 8)
    }`
);

// 3D 模型/贴图直接挂在 target 上，不走 vm.addCostume / addSound，
// 所以需要主动通知角色卡和工程脏状态刷新。
const notify3DChange = (vm, target) => {
    if (typeof vm.emitTargetsUpdate === 'function') vm.emitTargetsUpdate();
    if (target && vm.runtime && typeof vm.runtime.emitProjectChanged === 'function') {
        vm.runtime.emitProjectChanged();
    }
};

const getTargetName = target => (
    target && typeof target.getName === 'function' ? target.getName() : ''
);

const applyProjectFsAssetDrop = (vm, payload, targetId) => {
    if (!vm || !vm.runtime || !payload || !targetId) {
        return Promise.resolve({ok: false, message: skyT("拖放信息不完整，无法添加资源")});
    }
    const runtime = vm.runtime;
    const target = typeof runtime.getTargetById === 'function' ?
        runtime.getTargetById(targetId) :
        null;
    if (!target) return Promise.resolve({ok: false, message: skyT("目标角色或预览区已不存在")});

    const sourceTarget = typeof runtime.getTargetById === 'function' ?
        runtime.getTargetById(payload.targetId) :
        null;
    if (!sourceTarget) return Promise.resolve({ok: false, message: skyT("来源角色已不存在")});

    const sprite = sourceTarget.sprite || {};

    // 3D 模型 / 贴图：只能落在 3D 角色上，复制的是 target.models / textures 条目。
    if (payload.assetType === 'model' || payload.assetType === 'texture') {
        if (!is3DTarget(target)) {
            return Promise.resolve({ok: false, message: skyT("3D 模型 / 贴图只能拖到 3D 角色")});
        }
        if (!Array.isArray(target.models)) target.models = [];
        if (!Array.isArray(target.textures)) target.textures = [];
        if (!target.sky3d || typeof target.sky3d !== 'object') target.sky3d = {};

        if (payload.assetType === 'model') {
            const model = (Array.isArray(sourceTarget.models) ? sourceTarget.models : [])[payload.assetIndex];
            if (!model) return Promise.resolve({ok: false, message: skyT("来源模型已不存在")});
            const clone = Object.assign({}, model);
            clone.name = uniqueFileName(model.name || payload.name, target.models.map(item => item && item.name));
            clone.id = makeAssetId('model');
            target.models.push(clone);
            target.sky3d.modelId = clone.id;
            target.sky3d.model = null;
            notify3DChange(vm, target);
            return Promise.resolve({
                ok: true,
                message: skyT("已将「{p0}」添加到「{p1}」", {p0: payload.name || model.name, p1: getTargetName(target)})
            });
        }

        const texture = (Array.isArray(sourceTarget.textures) ? sourceTarget.textures : [])[payload.assetIndex];
        if (!texture) return Promise.resolve({ok: false, message: skyT("来源贴图已不存在")});
        const clone = Object.assign({}, texture);
        clone.name = uniqueFileName(texture.name || payload.name, target.textures.map(item => item && item.name));
        clone.id = makeAssetId('texture');
        target.textures.push(clone);
        target.sky3d.textureId = clone.id;
        target.sky3d.texture = 'texture';
        target.sky3d.textureImage = '';
        notify3DChange(vm, target);
        return Promise.resolve({
            ok: true,
            message: skyT("已将「{p0}」添加到「{p1}」", {p0: payload.name || texture.name, p1: getTargetName(target)})
        });
    }

    if (payload.assetType === 'costume') {
        const costume = (sprite.costumes || [])[payload.assetIndex];
        if (!costume) return Promise.resolve({ok: false, message: skyT("来源造型已不存在")});
        const clone = Object.assign({}, costume);
        const existing = ((target.sprite && target.sprite.costumes) || []).map(item => item.name);
        clone.name = uniqueName(costume.name, existing);
        const md5ext = `${clone.assetId}.${clone.dataFormat}`;
        if (!clone.assetId || !clone.dataFormat) {
            return Promise.resolve({ok: false, message: skyT("这个造型缺少资源数据，无法添加")});
        }
        // 刚通过 updateSvg 创建、尚未进入 storage 的资源也补进缓存，避免 loadCostume 失败。
        cacheRuntimeAssets(runtime);
        return Promise.resolve(vm.addCostume(md5ext, clone, targetId))
            .then(() => ({
                ok: true,
                message: skyT("已将「{p0}」添加到「{p1}」", {p0: payload.name || costume.name, p1: getTargetName(target)})
            }))
            .catch(error => ({
                ok: false,
                message: skyT("添加造型失败：{p0}", {p0: (error && error.message) || skyT("资源载入失败")})
            }));
    }

    const sound = (sprite.sounds || [])[payload.assetIndex];
    if (!sound) return Promise.resolve({ok: false, message: skyT("来源声音已不存在")});
    const clone = Object.assign({}, sound);
    const existing = ((target.sprite && target.sprite.sounds) || []).map(item => item.name);
    clone.name = uniqueName(sound.name, existing);
    cacheRuntimeAssets(runtime);
    return Promise.resolve(vm.addSound(clone, targetId))
        .then(() => ({
            ok: true,
            message: skyT("已将「{p0}」添加到「{p1}」", {p0: payload.name || sound.name, p1: getTargetName(target)})
        }))
        .catch(error => ({
            ok: false,
            message: skyT("添加声音失败：{p0}", {p0: (error && error.message) || skyT("资源载入失败")})
        }));
};

export {
    PROJECT_FS_ASSET_MIME,
    applyProjectFsAssetDrop,
    buildAssetDragPayload,
    hasTransferType,
    readAssetDragData,
    writeAssetDragData
};
