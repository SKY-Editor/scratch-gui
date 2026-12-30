// SKYEditor：项目回收站数据层
// ---------------------------------------------------------------------------
// 目标：
//   1）拦截 scratch-vm 的三个统一删除入口（deleteSprite / deleteCostume /
//      deleteSound），不改变原有删除行为，也不影响菜单栏原有的「撤销删除」；
//   2）在删除前保存一份可独立恢复的快照（角色是 .sprite3，造型/声音是
//      元数据 + 原始二进制），使恢复不依赖被删除对象是否还在内存里；
//   3）按项目标签页隔离，并支持随标签页会话写入 IndexedDB。
//
// 说明：
//   - 所有删除入口（角色列表、批量删除、造型页、声音页、快捷键、插件）最终
//     都会调用 VM 的这三个方法，因此在这里统一拦截可以覆盖「所有删除」。
//   - 角色恢复使用 vm.addSprite(.sprite3)；造型/声音恢复使用 storage 重新
//     创建 Asset 后再交给 vm.addCostume / vm.addSound。
//   - 快照中的二进制统一保存为 Uint8Array，IndexedDB 可直接结构化克隆。
// ---------------------------------------------------------------------------
import {getCostumeThumbnail, getActiveCostumeThumbnail} from '../components/gui/project-fs/project-fs-assets';

const DEFAULT_PROJECT_KEY = 'sky-editor-default';
const TRASH_LIMIT = 80;

const itemsByProject = new Map();
const listeners = new Set();
const installedVms = new WeakMap();

let activeProjectKey = DEFAULT_PROJECT_KEY;
let idSequence = 0;

const notify = () => {
    listeners.forEach(listener => {
        try {
            listener();
        } catch (e) {
            // 监听器异常不能影响删除主流程
            // eslint-disable-next-line no-console
            console.warn('[SKYEditor] 回收站监听器异常', e);
        }
    });
};

const normalizeProjectKey = projectKey => (
    projectKey ? String(projectKey) : DEFAULT_PROJECT_KEY
);

const getItemsForKey = projectKey => (
    itemsByProject.get(normalizeProjectKey(projectKey)) || []
);

const getProjectTrashItems = () => getItemsForKey(activeProjectKey);

const getProjectTrashCount = () => getProjectTrashItems().length;

const addItemForKey = (projectKey, item) => {
    const key = normalizeProjectKey(projectKey);
    const existing = itemsByProject.get(key) || [];
    itemsByProject.set(key, [item].concat(existing).slice(0, TRASH_LIMIT));
    notify();
};

const removeItem = itemId => {
    const current = getProjectTrashItems();
    const next = current.filter(item => item.id !== itemId);
    if (next.length === current.length) return false;
    itemsByProject.set(activeProjectKey, next);
    notify();
    return true;
};

const clearProjectTrash = projectKey => {
    const key = normalizeProjectKey(projectKey || activeProjectKey);
    const current = itemsByProject.get(key) || [];
    if (current.length === 0) return;
    itemsByProject.set(key, []);
    notify();
};

const dropProjectTrash = projectKey => {
    const key = normalizeProjectKey(projectKey || activeProjectKey);
    if (!itemsByProject.has(key)) return;
    itemsByProject.delete(key);
    notify();
};

const setActiveProjectKey = projectKey => {
    const nextKey = normalizeProjectKey(projectKey);
    if (nextKey === activeProjectKey) return;
    activeProjectKey = nextKey;
    notify();
};

const subscribeProjectTrash = listener => {
    listeners.add(listener);
    return () => listeners.delete(listener);
};

const nextItemId = () => {
    idSequence += 1;
    return `trash-${Date.now()}-${idSequence}`;
};

const copyBytes = data => {
    if (!data) return null;
    try {
        if (data instanceof ArrayBuffer) return new Uint8Array(data.slice(0));
        if (ArrayBuffer.isView(data)) {
            return new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
        }
    } catch (e) {
        return null;
    }
    return null;
};

const normalizeBytes = bytes => {
    if (!bytes) return null;
    if (bytes instanceof Uint8Array) return bytes;
    if (bytes instanceof ArrayBuffer) return new Uint8Array(bytes);
    if (ArrayBuffer.isView(bytes)) {
        return new Uint8Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    }
    if (Array.isArray(bytes)) return new Uint8Array(bytes);
    return null;
};

const getAssetForResource = (runtime, resource) => {
    if (!resource) return null;
    if (resource.asset) return resource.asset;
    if (!resource.assetId || !runtime || !runtime.storage) return null;
    if (typeof runtime.storage.get !== 'function') return null;
    return runtime.storage.get(resource.assetId) || null;
};

// 只复制可结构化克隆的普通字段；asset / skinId / soundId 等运行时句柄
// 恢复时会重新生成，不能直接存进回收站。
const copyResourceMetadata = (resource, ignoredKeys) => {
    const metadata = {};
    if (!resource) return metadata;
    Object.keys(resource).forEach(key => {
        if (ignoredKeys.indexOf(key) !== -1) return;
        const value = resource[key];
        if (typeof value === 'function') return;
        if (value && typeof value === 'object') {
            // textLayerAsset / asset 这类对象单独处理，不写入元数据
            if (key === 'textLayerAsset' || key === 'asset') return;
        }
        metadata[key] = value;
    });
    return metadata;
};

const getTargetInfo = target => ({
    targetId: target ? target.id : null,
    targetName: target ? target.getName() : '',
    isStage: !!(target && target.isStage)
});

const snapshotCostume = (runtime, costume, target) => {
    const asset = getAssetForResource(runtime, costume);
    const bytes = copyBytes(asset && asset.data);
    if (!bytes) return null;
    return Object.assign({
        type: 'costume',
        name: costume.name || '未命名图片',
        dataFormat: (asset && asset.dataFormat) || costume.dataFormat || 'png',
        assetTypeName: asset && asset.assetType ? asset.assetType.name : null,
        bytes,
        size: bytes.byteLength,
        metadata: copyResourceMetadata(costume, ['asset', 'skinId', 'textLayerAsset']),
        thumbnail: getCostumeThumbnail(runtime, costume) || null
    }, getTargetInfo(target));
};

const snapshotSound = (runtime, sound, target) => {
    const asset = getAssetForResource(runtime, sound);
    const bytes = copyBytes(asset && asset.data);
    if (!bytes) return null;
    return Object.assign({
        type: 'sound',
        name: sound.name || '未命名音乐',
        dataFormat: (asset && asset.dataFormat) || sound.dataFormat || 'wav',
        assetTypeName: asset && asset.assetType ? asset.assetType.name : 'Sound',
        bytes,
        size: bytes.byteLength,
        metadata: copyResourceMetadata(sound, ['asset', 'soundId', 'broken']),
        thumbnail: null
    }, getTargetInfo(target));
};

const makeItem = (projectKey, fields) => {
    const item = Object.assign({
        id: nextItemId(),
        createdAt: Date.now(),
        projectKey: normalizeProjectKey(projectKey)
    }, fields);
    addItemForKey(projectKey, item);
    return item;
};

const getAssetType = (storage, item) => {
    const types = storage && storage.AssetType;
    if (!types) return null;
    if (item.assetTypeName && types[item.assetTypeName]) return types[item.assetTypeName];
    if (item.type === 'sound') return types.Sound;
    return String(item.dataFormat).toLowerCase() === 'svg' ? types.ImageVector : types.ImageBitmap;
};

const createAssetFromItem = (storage, item) => {
    if (!storage || typeof storage.createAsset !== 'function') {
        throw new Error('当前项目资源库不可用');
    }
    const assetType = getAssetType(storage, item);
    if (!assetType) throw new Error('无法识别资源类型');
    if (!item.bytes) throw new Error('回收站里没有保存该资源的原始数据');
    return storage.createAsset(
        assetType,
        item.dataFormat,
        new Uint8Array(item.bytes),
        null,
        true
    );
};

const getTargetForItem = (vm, item) => {
    if (!vm || !vm.runtime || typeof vm.runtime.getTargetById !== 'function') return null;
    return item.targetId ? vm.runtime.getTargetById(item.targetId) : null;
};

const restoreCostume = (vm, item) => {
    const target = getTargetForItem(vm, item);
    if (!target) return Promise.reject(new Error('原角色已被删除，无法恢复这张图片'));
    const asset = createAssetFromItem(vm.runtime.storage, item);
    const costume = Object.assign({}, item.metadata, {
        name: item.name,
        asset,
        assetId: asset.assetId,
        dataFormat: item.dataFormat,
        md5: `${asset.assetId}.${item.dataFormat}`,
        skinId: null
    });
    return Promise.resolve(vm.addCostume(costume.md5, costume, target.id));
};

const restoreSound = (vm, item) => {
    const target = getTargetForItem(vm, item);
    if (!target) return Promise.reject(new Error('原角色已被删除，无法恢复这段音乐'));
    const asset = createAssetFromItem(vm.runtime.storage, item);
    const sound = Object.assign({}, item.metadata, {
        name: item.name,
        asset,
        assetId: asset.assetId,
        dataFormat: item.dataFormat,
        md5: `${asset.assetId}.${item.dataFormat}`
    });
    delete sound.soundId;
    delete sound.broken;
    return Promise.resolve(vm.addSound(sound, target.id));
};

const restoreSprite = (vm, item) => {
    if (!item.bytes) return Promise.reject(new Error('回收站里没有保存该角色的完整数据'));
    const before = new Set();
    (vm.runtime.targets || []).forEach(target => before.add(target.id));
    return Promise.resolve(vm.addSprite(new Uint8Array(item.bytes)))
        .then(() => {
            const added = (vm.runtime.targets || []).find(target => (
                !target.isStage && !before.has(target.id)
            ));
            if (added && typeof vm.setEditingTarget === 'function') {
                vm.setEditingTarget(added.id);
            }
        });
};

const restoreTrashItem = (vm, item) => {
    if (!vm || !item) return Promise.reject(new Error('回收站条目不可用'));
    if (item.type === 'sprite') return restoreSprite(vm, item);
    if (item.type === 'costume') return restoreCostume(vm, item);
    if (item.type === 'sound') return restoreSound(vm, item);
    return Promise.reject(new Error('未知的回收站资源类型'));
};

/**
 * 给一个 VM 安装删除拦截。重复调用不会重复包裹。
 * @param {object} vm scratch-vm 实例
 * @returns {Function} 卸载函数
 */
const installProjectTrash = vm => {
    if (!vm || installedVms.has(vm)) return () => {};
    if (typeof vm.deleteSprite !== 'function' ||
        typeof vm.deleteCostume !== 'function' ||
        typeof vm.deleteSound !== 'function') {
        return () => {};
    }

    const originals = {
        deleteSprite: vm.deleteSprite,
        deleteCostume: vm.deleteCostume,
        deleteSound: vm.deleteSound
    };

    vm.deleteSprite = function (targetId) {
        const projectKey = activeProjectKey;
        const target = this.runtime && typeof this.runtime.getTargetById === 'function' ?
            this.runtime.getTargetById(targetId) : null;
        const targetName = target ? target.getName() : '';
        let thumbnail = null;
        try {
            thumbnail = target ? getActiveCostumeThumbnail(this.runtime, target) : null;
        } catch (e) {
            thumbnail = null;
        }

        // 原 deleteSprite 内部已经会导出一次 .sprite3 用于菜单栏撤销。
        // 这里临时接管 exportSprite，直接复用这一次导出结果，避免为了回收站
        // 再打包一遍（大角色会出现明显卡顿）。导出在 deleteSprite 内同步发起，
        // 因此调用返回时 spritePromise 已经拿到。
        let spritePromise = null;
        const originalExport = this.exportSprite;
        this.exportSprite = function (id, type) {
            const promise = originalExport.call(this, id, type);
            if (id === targetId) spritePromise = promise;
            return promise;
        };

        let restore;
        try {
            restore = originals.deleteSprite.call(this, targetId);
        } catch (error) {
            // 删除失败时不要留下一个「已进回收站」的假条目
            throw error;
        } finally {
            this.exportSprite = originalExport;
        }

        if (spritePromise) {
            Promise.resolve(spritePromise)
                .then(buffer => {
                    const bytes = copyBytes(buffer);
                    if (!bytes) return;
                    makeItem(projectKey, {
                        type: 'sprite',
                        name: targetName || '未命名角色',
                        targetId,
                        targetName,
                        isStage: false,
                        bytes,
                        size: bytes.byteLength,
                        metadata: {},
                        thumbnail: thumbnail || null
                    });
                })
                .catch(() => {
                    // 导出失败不阻塞删除；该次删除不会出现在回收站里
                });
        }
        return restore;
    };

    vm.deleteCostume = function (costumeIndex) {
        const projectKey = activeProjectKey;
        const target = this.editingTarget;
        const costume = target && target.getCostumes ? target.getCostumes()[costumeIndex] : null;
        const snapshot = costume ? snapshotCostume(this.runtime, costume, target) : null;
        const restore = originals.deleteCostume.call(this, costumeIndex);
        if (restore && snapshot) makeItem(projectKey, snapshot);
        return restore;
    };

    vm.deleteSound = function (soundIndex) {
        const projectKey = activeProjectKey;
        const target = this.editingTarget;
        const sound = target && target.getSounds ? target.getSounds()[soundIndex] : null;
        const snapshot = sound ? snapshotSound(this.runtime, sound, target) : null;
        const restore = originals.deleteSound.call(this, soundIndex);
        if (restore && snapshot) makeItem(projectKey, snapshot);
        return restore;
    };

    installedVms.set(vm, originals);

    return () => {
        if (!installedVms.has(vm)) return;
        vm.deleteSprite = originals.deleteSprite;
        vm.deleteCostume = originals.deleteCostume;
        vm.deleteSound = originals.deleteSound;
        installedVms.delete(vm);
    };
};

// 导出可写入 IndexedDB 的纯数据（二进制做一次拷贝，避免调用方修改原快照）
const exportProjectTrash = projectKey => getItemsForKey(projectKey).map(item => (
    Object.assign({}, item, {
        bytes: item.bytes ? new Uint8Array(item.bytes) : null,
        metadata: Object.assign({}, item.metadata)
    })
));

const importProjectTrash = (projectKey, items) => {
    if (!Array.isArray(items) || items.length === 0) {
        itemsByProject.set(normalizeProjectKey(projectKey), []);
    } else {
        const normalized = items
            .filter(item => item && item.type)
            .map(item => Object.assign({}, item, {
                bytes: normalizeBytes(item.bytes),
                metadata: item.metadata || {}
            }))
            .slice(0, TRASH_LIMIT);
        itemsByProject.set(normalizeProjectKey(projectKey), normalized);
    }
    notify();
};

export {
    DEFAULT_PROJECT_KEY,
    setActiveProjectKey,
    subscribeProjectTrash,
    getProjectTrashItems,
    getProjectTrashCount,
    removeItem as removeProjectTrashItem,
    clearProjectTrash,
    dropProjectTrash,
    exportProjectTrash,
    importProjectTrash,
    restoreTrashItem,
    installProjectTrash
};
