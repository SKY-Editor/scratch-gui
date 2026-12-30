// SKYEditor：项目资源虚拟文件系统（测试版）—— 资源缩略图解析与缓存
// 职责：把造型资源转换为可直接交给 <img> 的 dataURI，并按 assetId 缓存。
// 说明：造型编码（encodeDataURI）对大体积 SVG 有明显开销，而文件树在
//       PROJECT_CHANGED / targetsUpdate / 标题变化时都会重建，若每次重建都重新编码
//       会造成明显卡顿。assetId 是资源内容的 MD5，天然适合作为缓存键。

const IMAGE_DATA_FORMATS = ['svg', 'png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp'];

// assetId -> dataURI
const thumbnailCache = new Map();

const normalizeDataFormat = dataFormat => (
    dataFormat ?
        String(dataFormat)
            .toLowerCase()
            .replace(/^\./, '') :
        ''
);

// 是否为可直接作为缩略图渲染的图片类数据格式
const isImageDataFormat = dataFormat => (
    IMAGE_DATA_FORMATS.indexOf(normalizeDataFormat(dataFormat)) !== -1
);

// 从运行时资源库按 assetId 取回 asset（costume.asset 在部分场景会被置空）
const getAssetById = (runtime, assetId) => {
    if (!assetId || !runtime || !runtime.storage) return null;
    if (typeof runtime.storage.get !== 'function') return null;
    return runtime.storage.get(assetId) || null;
};

// 把当前运行时里已加载的造型/声音资源补进 storage 缓存。
// 重新加载工程 JSON 时，scratch-vm 会按 assetId 从 storage 取资源；
// updateSvg 等方式刚创建的资源可能只在 costume.asset 上，缓存后才能被二次加载。
const cacheRuntimeAssets = runtime => {
    if (!runtime || !runtime.storage) return;
    const storage = runtime.storage;
    const helper = storage.builtinHelper;
    if (!helper || typeof helper._store !== 'function') return;
    const targets = Array.isArray(runtime.targets) ? runtime.targets : [];
    targets.forEach(target => {
        const sprite = target && target.sprite;
        if (!sprite) return;
        const resources = [].concat(sprite.costumes || [], sprite.sounds || []);
        resources.forEach(resource => {
            const asset = resource && (resource.asset || getAssetById(runtime, resource.assetId));
            if (!asset || !asset.assetType || !asset.dataFormat || !asset.data) return;
            try {
                helper._store(asset.assetType, asset.dataFormat, asset.data, asset.assetId);
            } catch (e) {
                // 单个资源缓存失败不应阻断工程重载；加载时仍会尝试其它来源。
            }
        });
        // 3D 贴图只记 assetId，二进制在 storage 里；这里补一次缓存，文件树和引擎共用。
        (target.textures || []).forEach(texture => {
            const asset = texture && getAssetById(runtime, texture.assetId);
            if (!asset || !asset.assetType || !asset.dataFormat || !asset.data) return;
            try {
                helper._store(asset.assetType, asset.dataFormat, asset.data, asset.assetId);
            } catch (e) {
                // 忽略单个贴图缓存失败
            }
        });
    });
};

/**
 * 取造型缩略图（dataURI），带 assetId 缓存
 * @param {object} runtime - vm.runtime
 * @param {object} costume - 造型对象（含 assetId / asset / dataFormat）
 * @returns {string|null} dataURI，非图片资源或不可用时返回 null
 */
const getCostumeThumbnail = (runtime, costume) => {
    if (!costume) return null;
    if (!isImageDataFormat(costume.dataFormat)) return null;

    const asset = costume.asset || getAssetById(runtime, costume.assetId);
    const assetId = (asset && asset.assetId) || costume.assetId;
    if (!assetId) return null;

    if (thumbnailCache.has(assetId)) return thumbnailCache.get(assetId);

    let dataUri = null;
    try {
        if (asset && typeof asset.encodeDataURI === 'function') {
            dataUri = asset.encodeDataURI() || null;
        }
    } catch (e) {
        dataUri = null;
    }

    // 只缓存成功结果：资源尚未就绪时允许下次重建重试
    if (dataUri) thumbnailCache.set(assetId, dataUri);
    return dataUri;
};

/**
 * 取角色「当前正在使用」的造型缩略图（角色 .sprite3 节点图标）
 * 说明：scratch-vm 切换造型时只改写 target.currentCostume 并重绘，不会派发
 *       PROJECT_CHANGED / targetsUpdate，因此视图侧需自行感知该索引变化。
 *       注意：currentCostume 挂在 RenderedTarget 上（不在 target.sprite 上），
 *       此函数同时兼容两种挂载位置，并对索引越界 / 非法值回退首个造型。
 * @param {object} runtime - vm.runtime
 * @param {object} target - 角色 target（也接受 target.sprite）
 * @returns {string|null} dataURI
 */
const getActiveCostumeThumbnail = (runtime, target) => {
    if (!target) return null;
    const sprite = target.sprite || target;
    const costumes = Array.isArray(sprite.costumes) ? sprite.costumes : [];
    if (costumes.length === 0) return null;

    const isValidIndex = index => (
        Number.isInteger(index) && index >= 0 && index < costumes.length
    );
    // 优先 target.currentCostume，其次 sprite.currentCostume
    const activeIndex = [target.currentCostume, sprite.currentCostume].find(isValidIndex);
    const activeCostume = isValidIndex(activeIndex) ? costumes[activeIndex] : costumes[0];
    return getCostumeThumbnail(runtime, activeCostume);
};

/**
 * 取 3D 贴图缩略图（dataURI）。
 * 贴图既可能是 storage 资源（assetId），也可能是默认资产那种内嵌 data URI。
 * @param {object} runtime - vm.runtime
 * @param {object} texture - 贴图条目（含 data / assetId / dataFormat）
 * @returns {string|null} dataURI
 */
const getTextureThumbnail = (runtime, texture) => {
    if (!texture) return null;
    if (typeof texture.data === 'string' && texture.data.indexOf('data:image/') === 0) {
        return texture.data;
    }
    const dataFormat = normalizeDataFormat(
        texture.dataFormat || (texture.md5ext ? texture.md5ext.split('.').pop() : '')
    );
    if (!isImageDataFormat(dataFormat)) return null;

    const asset = texture.asset || getAssetById(runtime, texture.assetId);
    const assetId = (asset && asset.assetId) || texture.assetId || texture.id;
    if (!assetId) return typeof texture.data === 'string' ? texture.data : null;
    if (thumbnailCache.has(assetId)) return thumbnailCache.get(assetId);

    let dataUri = null;
    try {
        if (asset && typeof asset.encodeDataURI === 'function') {
            dataUri = asset.encodeDataURI() || null;
        }
    } catch (e) {
        dataUri = null;
    }
    if (!dataUri && typeof texture.data === 'string') dataUri = texture.data;
    if (dataUri) thumbnailCache.set(assetId, dataUri);
    return dataUri;
};

/**
 * 取资源真实字节数（造型 / 声音共用）
 * 说明：大小必须来自资源本身的二进制数据（asset.data 为 Uint8Array 或 ArrayBuffer，
 *       两者都有 byteLength），不能按文件名或 dataFormat 估算。
 *       资源尚未载入时返回 null，由调用方决定回退展示。
 * @param {object} runtime - vm.runtime
 * @param {object} resource - 造型或声音对象（含 asset / assetId）
 * @returns {number|null} 字节数
 */
// data URI 的真实字节数：base64 按 3/4 估算，再减掉结尾的 '='。
// 默认贴图没有 assetId，只能从这里量大小。
const dataUriByteSize = dataUri => {
    if (typeof dataUri !== 'string' || dataUri.indexOf('data:') !== 0) return null;
    const comma = dataUri.indexOf(',');
    if (comma === -1) return null;
    const meta = dataUri.slice(5, comma);
    const body = dataUri.slice(comma + 1);
    if (!/;base64/i.test(meta)) return new TextEncoder().encode(decodeURIComponent(body)).byteLength;
    const padding = body.endsWith('==') ? 2 : (body.endsWith('=') ? 1 : 0);
    return Math.max(0, Math.floor(body.length * 3 / 4) - padding);
};

const getAssetByteSize = (runtime, resource) => {
    if (!resource) return null;
    if (resource.data) {
        const inlineSize = dataUriByteSize(resource.data);
        if (inlineSize !== null) return inlineSize;
    }
    const asset = resource.asset || getAssetById(runtime, resource.assetId);
    const data = asset && asset.data;
    if (!data || typeof data.byteLength !== 'number') return null;
    return data.byteLength;
};

// 取资源的 assetId（asset 对象上的 assetId 更权威，回退资源自身字段）
const getResourceAssetId = (runtime, resource) => {
    if (!resource) return null;
    const asset = resource.asset || getAssetById(runtime, resource.assetId);
    return (asset && asset.assetId) || resource.assetId || null;
};

// 清空缓存（项目整体切换时可按需调用）
const clearThumbnailCache = () => {
    thumbnailCache.clear();
};

export {
    getCostumeThumbnail,
    getActiveCostumeThumbnail,
    getTextureThumbnail,
    getAssetByteSize,
    getResourceAssetId,
    getAssetById,
    cacheRuntimeAssets,
    isImageDataFormat,
    clearThumbnailCache
};
