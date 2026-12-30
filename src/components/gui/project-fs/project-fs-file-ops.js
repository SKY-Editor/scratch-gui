
import {t as skyT} from '../../../Theme/sky-editor/lib/i18n.js';// SKYEditor：项目资源虚拟文件系统 —— 复制 / 剪切 / 粘贴 / 删除
//
// 这套文件管理器展示的是工程内部的真实资源（造型、声音、3D 模型、贴图），
// 所以「文件操作」不是改硬盘，而是对 scratch-vm 里的资源做等价动作：
//   - 复制 + 粘贴 = 在目标目录里生成一份同名副本（由 VM 自动改成不重名）
//   - 剪切 + 粘贴 = 先复制到目标目录，成功后再删除原资源
//   - 删除       = 从角色/舞台身上移除该资源
// 只处理「文件」级别的资源；工程 .js、舞台/角色目录不参与复制删除，
// 避免一条误操作把整个工程结构改掉。

const FOLDER_KINDS = {
    costume: 'costume',
    sound: 'sound',
    model: 'model',
    texture: 'texture',
    // 兼容旧版本树节点 / 外部调用方传入的显示名
    背景: 'costume',
    背景板: 'costume',
    造型: 'costume',
    声音: 'sound',
    模型: 'model',
    贴图: 'texture'
};

const KIND_LABELS = {
    costume: '图片造型',
    sound: '声音',
    model: '3D 模型',
    texture: '贴图'
};

// 从根节点找目标节点的完整路径（不依赖 explorer 的实现，避免循环引用）
const findPath = (node, targetId, trail = []) => {
    if (!node) return [];
    const nextTrail = trail.concat(node);
    if (node.id === targetId) return nextTrail;
    if (!node.children) return [];
    for (let i = 0; i < node.children.length; i += 1) {
        const result = findPath(node.children[i], targetId, nextTrail);
        if (result.length > 0) return result;
    }
    return [];
};

// 目录 → 资源类型。优先读节点上的稳定英文类型，旧树/外部节点回退到路径名。
// 只有这四类目录能接收粘贴。
const getFolderResourceKind = folder => {
    if (!folder || folder.kind !== 'folder') return null;
    if (folder.resourceKind) return folder.resourceKind;
    return FOLDER_KINDS[folder.pathName] || FOLDER_KINDS[folder.name] || null;
};

// 节点 → 资源类型
const getNodeResourceKind = node => {
    if (!node || node.kind !== 'file' || !node.payload) return null;
    if (node.payload.type === 'model') return 'model';
    if (node.payload.type === 'asset' && node.payload.assetType) {
        return node.payload.assetType;
    }
    return null;
};

// 只有可复制的资源文件才显示复制 / 剪切 / 删除
const isResourceFile = node => !!getNodeResourceKind(node);

// 定位目录所属的 target：资源目录的上一级就是舞台或角色节点。
const resolveFolderTarget = (vm, root, folder) => {
    if (!vm || !vm.runtime || !root || !folder) return null;
    const path = findPath(root, folder.id);
    if (path.length < 2) return null;
    const parent = path[path.length - 2];
    if (parent.payload && parent.payload.targetId) {
        return vm.runtime.getTargetById(parent.payload.targetId);
    }
    // 兼容旧版中文节点 id：舞台节点没有 targetId 时从 runtime 里找舞台。
    if (parent.id === '/stage' || parent.id === skyT("/舞台")) {
        return (vm.runtime.targets || []).find(target => target && target.isStage) || null;
    }
    return null;
};

// 在目标对象的资源列表里生成不重名的名字
const unusedName = (baseName, usedNames) => {
    const name = String(baseName || skyT("未命名"));
    if (usedNames.indexOf(name) === -1) return name;
    let suffix = 2;
    while (usedNames.indexOf(`${name} ${suffix}`) !== -1) suffix += 1;
    return `${name} ${suffix}`;
};

// 模型/贴图带扩展名，副本名和去重序号都要放在扩展名之前。
const unusedFileName = (baseName, usedNames) => {
    const name = String(baseName || skyT("未命名"));
    const dot = name.lastIndexOf('.');
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : '';
    const usedStems = usedNames.map(item => {
        const used = String(item || '');
        const usedDot = used.lastIndexOf('.');
        return usedDot > 0 ? used.slice(0, usedDot) : used;
    });
    return `${unusedName(stem, usedStems)}${ext}`;
};

const withCopySuffix = name => {
    const base = String(name || skyT("未命名"));
    const dot = base.lastIndexOf('.');
    return dot > 0 ?
        skyT("{p0} 副本{p1}", {p0: base.slice(0, dot), p1: base.slice(dot)}) :
        skyT("{p0} 副本", {p0: base});
};

const makeResourceId = prefix => (
    `${prefix}-${Date.now().toString(36)}-${
        Math.random().toString(36)
            .slice(2, 8)
    }`
);

const emitMutation = (vm, target) => {
    if (vm && typeof vm.emitTargetsUpdate === 'function') vm.emitTargetsUpdate();
    if (target && vm && vm.runtime && typeof vm.runtime.emitProjectChanged === 'function') {
        vm.runtime.emitProjectChanged();
    }
};

const getResource = (target, payload) => {
    if (!target || !payload) return null;
    const sprite = target.sprite || {};
    if (payload.assetType === 'costume') return (sprite.costumes || [])[payload.assetIndex] || null;
    if (payload.assetType === 'sound') return (sprite.sounds || [])[payload.assetIndex] || null;
    if (payload.assetType === 'texture') return (target.textures || [])[payload.assetIndex] || null;
    return null;
};

/**
 * 复制 / 剪切：只记录节点与模式，不立刻改动工程。
 * @param {'copy'|'cut'} mode 复制或剪切
 * @param {object} node 文件节点
 * @returns {object|null} 剪贴板条目
 */
const createClipboard = (mode, node) => {
    if (!isResourceFile(node)) return null;
    return {
        mode,
        node: {
            name: node.name,
            kind: node.kind,
            ext: node.ext,
            payload: Object.assign({}, node.payload)
        }
    };
};

// 粘贴前预判：目录类型和剪贴板内容必须匹配
const canPasteInto = (folder, clipboard) => (
    !!clipboard &&
    !!clipboard.node &&
    !!getFolderResourceKind(folder) &&
    getFolderResourceKind(folder) === getNodeResourceKind(clipboard.node)
);

const pasteCostume = async (vm, root, folder, clipboard) => {
    const target = resolveFolderTarget(vm, root, folder);
    if (!target) return {ok: false, message: skyT("找不到这个目录对应的角色")};
    const payload = clipboard.node.payload;
    const sourceTarget = vm.runtime.getTargetById(payload.targetId);
    const costume = getResource(sourceTarget, payload);
    if (!costume) return {ok: false, message: skyT("原造型已被删除，无法粘贴")};

    const clone = Object.assign({}, costume);
    const usedNames = (target.sprite && target.sprite.costumes ? target.sprite.costumes : [])
        .map(item => item.name);
    clone.name = unusedName(
        clipboard.mode === 'copy' ? skyT("{p0} 副本", {p0: costume.name}) : costume.name,
        usedNames
    );
    const md5ext = `${clone.assetId}.${clone.dataFormat}`;
    await vm.addCostume(md5ext, clone, target.id);
    emitMutation(vm, target);
    return {ok: true, name: clone.name};
};

const pasteSound = async (vm, root, folder, clipboard) => {
    const target = resolveFolderTarget(vm, root, folder);
    if (!target) return {ok: false, message: skyT("找不到这个目录对应的角色")};
    const payload = clipboard.node.payload;
    const sourceTarget = vm.runtime.getTargetById(payload.targetId);
    const sound = getResource(sourceTarget, payload);
    if (!sound) return {ok: false, message: skyT("原声音已被删除，无法粘贴")};

    const clone = Object.assign({}, sound);
    const usedNames = (target.sprite && target.sprite.sounds ? target.sprite.sounds : [])
        .map(item => item.name);
    clone.name = unusedName(
        clipboard.mode === 'copy' ? skyT("{p0} 副本", {p0: sound.name}) : sound.name,
        usedNames
    );
    await vm.addSound(clone, target.id);
    emitMutation(vm, target);
    return {ok: true, name: clone.name};
};

const pasteModel = (vm, root, folder, clipboard) => {
    const target = resolveFolderTarget(vm, root, folder);
    if (!target) return {ok: false, message: skyT("找不到这个目录对应的角色")};
    const payload = clipboard.node.payload;
    const sourceTarget = vm.runtime.getTargetById(payload.targetId);
    const model = ((sourceTarget && sourceTarget.models) || [])[payload.modelIndex];
    if (!model) return {ok: false, message: skyT("原模型已被删除，无法粘贴")};
    if (!Array.isArray(target.models)) target.models = [];

    const clone = JSON.parse(JSON.stringify(model));
    clone.id = makeResourceId('model');
    clone.name = clipboard.mode === 'copy' ?
        unusedFileName(withCopySuffix(model.name), target.models.map(item => item.name)) :
        unusedFileName(model.name, target.models.map(item => item.name));
    target.models.push(clone);
    emitMutation(vm, target);
    return {ok: true, name: clone.name};
};

const pasteTexture = (vm, root, folder, clipboard) => {
    const target = resolveFolderTarget(vm, root, folder);
    if (!target) return {ok: false, message: skyT("找不到这个目录对应的角色")};
    const payload = clipboard.node.payload;
    const sourceTarget = vm.runtime.getTargetById(payload.targetId);
    const texture = ((sourceTarget && sourceTarget.textures) || [])[payload.assetIndex];
    if (!texture) return {ok: false, message: skyT("原贴图已被删除，无法粘贴")};
    if (!Array.isArray(target.textures)) target.textures = [];

    const clone = Object.assign({}, texture);
    clone.id = makeResourceId('texture');
    clone.name = clipboard.mode === 'copy' ?
        unusedFileName(withCopySuffix(texture.name), target.textures.map(item => item.name)) :
        unusedFileName(texture.name, target.textures.map(item => item.name));
    target.textures.push(clone);
    emitMutation(vm, target);
    return {ok: true, name: clone.name};
};

/**
 * 删除一个资源文件
 * @param {object} vm 虚拟机
 * @param {object} node 文件节点
 * @returns {object} {ok, message}
 */
const deleteResource = (vm, node) => {
    if (!vm || !vm.runtime) return {ok: false, message: skyT("编辑器尚未就绪")};
    const kind = getNodeResourceKind(node);
    if (!kind) return {ok: false, message: skyT("该类型不支持删除")};
    const payload = node.payload;
    const target = vm.runtime.getTargetById(payload.targetId);
    if (!target) return {ok: false, message: skyT("原角色已不存在")};

    if (kind === 'costume') {
        const costumes = (target.sprite && target.sprite.costumes) || [];
        if (costumes.length <= 1) return {ok: false, message: skyT("角色至少要保留一个造型")};
        const deleted = target.deleteCostume(payload.assetIndex);
        if (!deleted) return {ok: false, message: skyT("删除失败：造型不存在")};
        emitMutation(vm, target);
        return {ok: true, message: skyT("已删除「{p0}」", {p0: node.name})};
    }

    if (kind === 'sound') {
        const deleted = target.deleteSound(payload.assetIndex);
        if (!deleted) return {ok: false, message: skyT("删除失败：声音不存在")};
        emitMutation(vm, target);
        return {ok: true, message: skyT("已删除「{p0}」", {p0: node.name})};
    }

    if (kind === 'model') {
        const models = target.models || [];
        if (payload.modelIndex < 0 || payload.modelIndex >= models.length) {
            return {ok: false, message: skyT("删除失败：模型不存在")};
        }
        const removed = models.splice(payload.modelIndex, 1)[0];
        const state = target.sky3d || {};
        if (state.modelId === removed.id || !models.some(model => model && model.id === state.modelId)) {
            state.modelId = models.length ?
                models[Math.min(payload.modelIndex, models.length - 1)].id :
                null;
            state.model = null;
        }
        if (target.modelThumbnails && removed.id) delete target.modelThumbnails[removed.id];
        emitMutation(vm, target);
        return {ok: true, message: skyT("已删除「{p0}」", {p0: node.name})};
    }

    if (kind === 'texture') {
        const textures = target.textures || [];
        if (payload.assetIndex < 0 || payload.assetIndex >= textures.length) {
            return {ok: false, message: skyT("删除失败：贴图不存在")};
        }
        const removed = textures.splice(payload.assetIndex, 1)[0];
        const state = target.sky3d || {};
        if (state.textureId === removed.id ||
            !textures.some(texture => texture && texture.id === state.textureId)) {
            state.textureId = textures.length ?
                textures[Math.min(payload.assetIndex, textures.length - 1)].id :
                null;
        }
        if (!textures.length && state.texture === 'texture') state.texture = 'none';
        emitMutation(vm, target);
        return {ok: true, message: skyT("已删除「{p0}」", {p0: node.name})};
    }

    return {ok: false, message: skyT("该类型不支持删除")};
};

/**
 * 粘贴剪贴板内容到当前目录
 * @param {object} vm 虚拟机
 * @param {object} root 文件树根节点
 * @param {object} folder 当前目录节点
 * @param {object} clipboard 剪贴板
 * @returns {Promise<object>} {ok, message}
 */
const pasteIntoFolder = async (vm, root, folder, clipboard) => {
    if (!canPasteInto(folder, clipboard)) {
        return {ok: false, message: skyT("当前目录不能粘贴这个类型的文件")};
    }
    const kind = getFolderResourceKind(folder);
    let result = null;
    try {
        if (kind === 'costume') result = await pasteCostume(vm, root, folder, clipboard);
        else if (kind === 'sound') result = await pasteSound(vm, root, folder, clipboard);
        else if (kind === 'model') result = pasteModel(vm, root, folder, clipboard);
        else if (kind === 'texture') result = pasteTexture(vm, root, folder, clipboard);
        else result = {ok: false, message: skyT("该目录不支持粘贴")};
    } catch (error) {
        return {ok: false, message: skyT("粘贴失败：{p0}", {p0: (error && error.message) || skyT("未知错误")})};
    }
    if (!result) return {ok: false, message: skyT("粘贴失败")};
    if (!result.ok) return result;

    let message = skyT("已粘贴「{p0}」", {p0: result.name});
    if (clipboard.mode === 'cut') {
        const removed = deleteResource(vm, clipboard.node);
        if (removed.ok) {
            message = skyT("已移动「{p0}」", {p0: result.name});
        } else {
            message = skyT("已粘贴副本，但原文件删除失败：{p0}", {p0: removed.message});
        }
    }
    return {ok: true, message};
};

export {
    KIND_LABELS,
    canPasteInto,
    createClipboard,
    deleteResource,
    getFolderResourceKind,
    getNodeResourceKind,
    isResourceFile,
    pasteIntoFolder,
    resolveFolderTarget
};
