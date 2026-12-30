/**
 * .skye3d 的缩略图回灌。
 *
 * 导出时 `sky.json` 的 thumbs 映射记录了「角色 id → .thumbs/ 文件」；
 * 这里在载入后把对应图片读回 `target.thumbnail`，角色列表不用等
 * 下一轮离屏渲染就能显示包内的图。读不到/坏图不让项目失败，交给
 * sky-3d-thumbnails 的常规队列按模型重建。
 */

import {FORMAT} from './detect';
import {is3dTarget} from '../sky-space';
import {markThumbnailCurrent} from '../sky-3d-thumbnails';

const THUMB_DIR = '.thumbs/';

const IMAGE_MIME = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    gif: 'image/gif',
    bmp: 'image/bmp'
};

/**
 * 按文件头判断图片类型，而不是盲信扩展名。
 * 缩略图是派生数据，外部工具改过扩展名/损坏时应当静默跳过。
 * @param {Uint8Array} bytes 图片字节
 * @returns {string|null} MIME
 */
const sniffImageMime = bytes => {
    if (!bytes || !bytes.length) return null;
    if (bytes.length >= 8 &&
        bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47 &&
        bytes[4] === 0x0D && bytes[5] === 0x0A && bytes[6] === 0x1A && bytes[7] === 0x0A) {
        return IMAGE_MIME.png;
    }
    if (bytes.length >= 3 && bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF) {
        return IMAGE_MIME.jpg;
    }
    if (bytes.length >= 6 &&
        bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
        return IMAGE_MIME.gif;
    }
    if (bytes.length >= 12 &&
        bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
        bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
        return IMAGE_MIME.webp;
    }
    if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4D) {
        return IMAGE_MIME.bmp;
    }
    return null;
};

/**
 * 图片字节 → dataURL。
 * @param {Uint8Array} bytes 图片字节
 * @returns {string|null} dataURL
 */
const bytesToDataUrl = bytes => {
    const mime = sniffImageMime(bytes);
    if (!mime) return null;
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return `data:${mime};base64,${btoa(binary)}`;
};

/**
 * 从 `.thumbs/01-立方体.png` 这样的路径反推角色名。
 * 老包里没有 thumbsByName 时靠它把图挂到重载后重新生成 id 的角色上。
 * @param {string} path 缩略图路径
 * @returns {string} 角色名
 */
const nameFromThumbPath = path => {
    const raw = path.substring(THUMB_DIR.length).replace(/\.(png|jpe?g|webp|gif|bmp)$/i, '');
    return raw.replace(/^\d+-/, '');
};

/**
 * 收集「id → 路径」和「名字 → 路径」两种索引。
 * @param {object} manifest sky.json
 * @returns {Array<{key: string, path: string}>} 索引
 */
const collectThumbSources = manifest => {
    const sources = [];
    const thumbs = manifest.thumbs && typeof manifest.thumbs === 'object' ? manifest.thumbs : {};
    Object.keys(thumbs).forEach(targetId => {
        const path = thumbs[targetId];
        if (typeof path === 'string' && path.indexOf(THUMB_DIR) === 0) {
            sources.push({key: `id:${targetId}`, path: path});
        }
    });

    if (manifest.thumbsByName && typeof manifest.thumbsByName === 'object') {
        Object.keys(manifest.thumbsByName).forEach(name => {
            const path = manifest.thumbsByName[name];
            if (typeof path === 'string' && path.indexOf(THUMB_DIR) === 0) {
                sources.push({key: `name:${name}`, path: path});
            }
        });
    } else {
        // 兼容旧包：没有名字表时从文件名反推。
        Object.keys(thumbs).forEach(targetId => {
            const path = thumbs[targetId];
            if (typeof path !== 'string' || path.indexOf(THUMB_DIR) !== 0) return;
            const name = nameFromThumbPath(path);
            if (name) sources.push({key: `name:${name}`, path: path});
        });
    }

    // 每个模型的缩略图：id 和名字两套索引，名字用来兜底重载后变化的 targetId。
    const collectModelThumbs = (bucket, keyPrefix) => {
        if (!bucket || typeof bucket !== 'object') return;
        Object.keys(bucket).forEach(owner => {
            const models = bucket[owner];
            if (!models || typeof models !== 'object') return;
            Object.keys(models).forEach(modelId => {
                const path = models[modelId];
                if (typeof path === 'string' && path.indexOf(THUMB_DIR) === 0) {
                    sources.push({key: `${keyPrefix}:${owner}:${modelId}`, path: path});
                }
            });
        });
    };
    collectModelThumbs(manifest.modelThumbs, 'model:id');
    collectModelThumbs(manifest.modelThumbsByName, 'model:name');
    return sources;
};

/**
 * 读 `sky.json` 的 thumbs 映射，把图片转成 dataURL。
 * @param {JSZip} zip 项目容器
 * @returns {Promise<Map<string, string>|null>} id/名字 → dataURL
 */
const readArchiveThumbnails = zip => {
    if (!zip || !zip.file('sky.json')) return Promise.resolve(null);
    return zip.file('sky.json')
        .async('string')
        .then(text => {
            let manifest = null;
            try {
                manifest = JSON.parse(text);
            } catch (e) {
                return null;
            }
            if (!manifest || manifest.format !== FORMAT.SKYE3D) return null;
            const sources = collectThumbSources(manifest);
            if (!sources.length) return null;

            const paths = Array.from(new Set(sources.map(source => source.path)));
            const reads = paths.map(path => {
                const file = zip.file(path);
                if (!file) return Promise.resolve({path: path, dataUrl: null});
                return file.async('uint8array')
                    .then(bytes => ({path: path, dataUrl: bytesToDataUrl(bytes)}))
                    .catch(() => ({path: path, dataUrl: null}));
            });

            return Promise.all(reads)
                .then(results => {
                    const byPath = new Map();
                    results.forEach(result => {
                        if (result.dataUrl) byPath.set(result.path, result.dataUrl);
                    });
                    const map = new Map();
                    sources.forEach(source => {
                        const dataUrl = byPath.get(source.path);
                        if (dataUrl) map.set(source.key, dataUrl);
                    });
                    return map.size ? map : null;
                });
        })
        .catch(() => null);
};

/**
 * 把回灌图挂到运行时角色上，并标记为当前签名，避免下一帧立刻重拍。
 * 只处理 3D 内容层；2D 角色和舞台不会被误改。
 * @param {VirtualMachine} vm 虚拟机
 * @param {Map<string, string>|null} thumbnails 角色 id → dataURL
 * @returns {number} 成功挂上的数量
 */
const applyArchiveThumbnails = (vm, thumbnails) => {
    if (!vm || !vm.runtime || !thumbnails || !thumbnails.size) return 0;
    let applied = 0;
    (vm.runtime.targets || []).forEach(target => {
        if (!target || target.isStage) return;
        if (!is3dTarget(target, vm.runtime)) return;
        const targetName = target.getName ? target.getName() : '';
        const models = (Array.isArray(target.models) ? target.models : []).filter(model => model && model.id);
        if (models.length) {
            const modelThumbs = target.modelThumbnails || {};
            models.forEach(model => {
                const dataUrl = thumbnails.get(`model:id:${target.id}:${model.id}`) ||
                    (targetName ? thumbnails.get(`model:name:${targetName}:${model.id}`) : null);
                if (dataUrl) modelThumbs[model.id] = dataUrl;
            });
            target.modelThumbnails = modelThumbs;
        }
        let dataUrl = thumbnails.get(`id:${target.id}`);
        if (!dataUrl && targetName) dataUrl = thumbnails.get(`name:${targetName}`);
        if (!dataUrl) return;
        target.thumbnail = dataUrl;
        target.thumbnailSource = 'archive';
        markThumbnailCurrent(target);
        applied++;
    });
    if (applied && vm.emitTargetsUpdate) vm.emitTargetsUpdate(false);
    return applied;
};

export {
    applyArchiveThumbnails,
    bytesToDataUrl,
    readArchiveThumbnails
};
