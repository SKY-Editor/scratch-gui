import JSZip from '@turbowarp/jszip';
import log from '../log';
import {deserializeOcb} from './adapter-ocb';
import {deserializeRj, deserializeRj2, deserializeRj3} from './adapter-rj';
import {deserializeStar} from './adapter-star';
import {packProjectZip} from './asset-source';
import {FORMAT, detectFormat, readZipJson} from './detect';
import {applyArchiveThumbnails, readArchiveThumbnails} from './archive-thumbnails';
import {normalizeProject} from './normalize-project';
import {trimProjectTo2d} from './space-trim';

/**
 * 第三方项目格式读取层（读取第三方格式；导出由 export-formats.js 负责）。
 *
 * 流水线：
 *   1. 只读容器中央目录，按清单文件名 + magic 判定格式（不解压内容）；
 *   2. 交给对应 adapter 还原出标准 sb3 语义的项目对象与素材索引；
 *   3. 把还原结果合成一个标准 sb3 容器（project.json + 素材平铺根目录）；
 *   4. 仍然调用 vm.loadProject 载入合成后的容器。
 *
 * 为什么第 4 步不直接调 vm.deserializeProject：
 * GUI 侧有大量逻辑挂在 vm.loadProject 上（协作同步会 patch 这个方法、
 * 存档点、失败提示、项目标题等），绕过它会静默丢功能。合成容器全程在内存里完成，
 * 素材用 STORE 方式打包不做二次压缩，代价远小于丢失这些链路。
 */

const ADAPTERS = {
    [FORMAT.STAR]: {
        manifest: 'star.json',
        deserialize: deserializeStar
    },
    [FORMAT.RJ]: {
        manifest: 'manifest.json',
        deserialize: deserializeRj
    },
    [FORMAT.RJ2]: {
        manifest: 'manifest.json',
        deserialize: deserializeRj2
    },
    [FORMAT.RJ3]: {
        manifest: 'RJ-Index/manifest.json',
        deserialize: deserializeRj3
    },
    [FORMAT.OCB]: {
        manifest: 'project.json',
        deserialize: deserializeOcb
    }
};

/**
 * @param {*} input 任意输入
 * @returns {boolean} 是否为二进制容器
 */
const isBinaryInput = input => Boolean(input) && (
    input instanceof ArrayBuffer || ArrayBuffer.isView(input)
);

/**
 * @param {ArrayBuffer|ArrayBufferView} input 二进制输入
 * @returns {Uint8Array|null} 字节视图
 */
const toBytes = input => {
    if (input instanceof ArrayBuffer) return new Uint8Array(input);
    if (ArrayBuffer.isView(input)) {
        return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    }
    return null;
};

/**
 * 把第三方容器还原并重新打包成标准 sb3 容器。
 * @param {JSZip} zip 已加载的容器
 * @param {string} format detectFormat 的结果
 * @param {object} [options] 选项
 * @param {string} [options.targetKind] 导入目标项目的空间类型；为 '2d' 时裁掉 3D 内容
 * @returns {Promise<object>} {bytes, report}：标准 sb3 容器字节与裁剪报告
 */
const adaptToSb3 = (zip, format, options) => {
    const adapter = ADAPTERS[format];
    if (!adapter) return Promise.reject(new Error(`No adapter for format: ${format}`));
    const opts = options || {};

    return readZipJson(zip, adapter.manifest).then(manifest =>
        adapter.deserialize(zip, manifest, opts).then(adapted => {
            const report = opts.targetKind === '2d' ? trimProjectTo2d(adapted.project) : null;
            normalizeProject(adapted.project);
            if (adapted.stats) {
                log.info('[project-formats] 适配完成', Object.assign({format: format}, adapted.stats));
            }
            if (adapted.missing && adapted.missing.length) {
                log.warn('[project-formats] 源素材缺失', {
                    format: format,
                    count: adapted.missing.length,
                    sample: adapted.missing.slice(0, 10)
                });
            }
            return packProjectZip(adapted.project, adapted.assets).then(packed => {
                if (packed.missing.length) {
                    // 素材缺失不应阻断加载：scratch-vm 会把对应造型/声音标记为空，
                    // 项目其余部分照常可用。
                    log.warn('[project-formats] 素材缺失', {
                        format: format,
                        count: packed.missing.length,
                        sample: packed.missing.slice(0, 10)
                    });
                }
                return {
                    bytes: packed.bytes,
                    report: report && report.changed ? report : null
                };
            });
        })
    );
};

const removeZipEntries = (zip, paths) => {
    paths.forEach(path => {
        if (zip.file(path)) zip.remove(path);
    });
};

/**
 * 标准 sb3 / .skye3d 的载入路径。
 * `.skye3d` 在读盘完成后把 `.thumbs/` 回灌到 target.thumbnail；
 * 图片缺失或损坏时静默跳过，后续由 3D 缩略图队列重建。
 * @param {VirtualMachine} vm 虚拟机
 * @param {ArrayBuffer|Uint8Array} bytes 容器字节
 * @param {JSZip|null} zip 已打开的容器
 * @param {string|undefined} format 格式
 * @param {object} [vmOptions] 透传选项
 * @returns {Promise<null>} 无裁剪报告
 */
const loadStandardProject = (vm, bytes, zip, format, vmOptions) => {
    const thumbsPromise = zip && format === FORMAT.SKYE3D ?
        readArchiveThumbnails(zip) :
        Promise.resolve(null);
    return thumbsPromise.then(thumbnails => vm.loadProject(bytes, vmOptions).then(() => {
        if (thumbnails) applyArchiveThumbnails(vm, thumbnails);
        return null;
    }));
};

/**
 * 标准 sb3 / .skye3d / .skye 容器裁剪：读 project.json，裁掉 3D 内容后重新打包。
 * @param {JSZip} zip 已加载的容器
 * @param {string} format detectFormat 的结果
 * @returns {Promise<{bytes: Uint8Array, report: object}|null>} 无 3D 内容时为 null
 */
const trimStandardProject = (zip, format) => readZipJson(zip, 'project.json').then(project => {
    if (!project) return null;
    const report = trimProjectTo2d(project);
    if (!report.changed) return null;

    // .skye3d 的 sky.json 是 3D 格式清单；裁成 2D 后必须去掉，否则下次打开仍会被当成 3D。
    if (format === FORMAT.SKYE3D) {
        removeZipEntries(zip, ['sky.json']);
        const thumbEntries = [];
        zip.forEach(path => {
            if (path.indexOf('.thumbs/') === 0) thumbEntries.push(path);
        });
        removeZipEntries(zip, thumbEntries);
    }

    // 3D 角色/贴图使用的素材如果不再被任何保留角色引用，就从容器里一起删掉。
    const keptAssets = new Set(report.keptAssetNames);
    const removedAssets = new Set(report.removedAssetNames);
    const assetEntries = [];
    if (removedAssets.size) {
        zip.forEach(path => {
            const lower = path.toLowerCase();
            if (removedAssets.has(lower) && !keptAssets.has(lower)) assetEntries.push(path);
        });
    }
    removeZipEntries(zip, assetEntries);

    zip.file('project.json', JSON.stringify(project));
    return zip.generateAsync({
        type: 'uint8array',
        compression: 'STORE'
    }).then(bytes => ({bytes: bytes, report: report}));
});

/**
 * 统一的项目加载入口：标准格式与第三方格式都从这里进。
 * @param {VirtualMachine} vm scratch-vm 实例
 * @param {ArrayBuffer|ArrayBufferView|object|string} input 项目数据
 * @param {object} [options] 选项
 * @param {string} [options.filename] 文件名，用于日志
 * @param {object} [options.vmOptions] 透传给 vm.loadProject 的选项
 * @param {'2d'|'3d'|'sky3d'} [options.targetKind] 当前标签页的空间类型；
 *        仅 '2d' 会触发导入裁剪，避免把 2D 项目静默升级成 3D。
 * @returns {Promise<object|null>} 加载完成后的裁剪报告；没有裁剪时为 null
 */
const loadAnyProject = (vm, input, options) => {
    if (!vm || typeof vm.loadProject !== 'function') {
        return Promise.reject(new Error('loadAnyProject requires a scratch-vm instance.'));
    }
    const opts = options || {};

    // 已解析好的项目对象 / JSON 字符串：原生路径本来就支持，不必过适配层。
    if (!isBinaryInput(input)) return vm.loadProject(input, opts.vmOptions).then(() => null);

    const bytes = toBytes(input);
    if (!bytes || !bytes.length) return vm.loadProject(input, opts.vmOptions).then(() => null);

    return JSZip.loadAsync(bytes)
        .then(
            zip => detectFormat(zip).then(format => ({zip: zip, format: format})),
            // 不是 zip 容器（例如 sb1）：交还原生链路去识别并给出标准错误。
            () => null
        )
        .then(result => {
            if (!result || !ADAPTERS[result.format]) {
                if (!result || opts.targetKind !== '2d') {
                    // 标准 sb3 或无法识别的容器：完整交还原生链路，
                    // 保持 scratch-parser 校验与所有既有钩子不变。
                    return loadStandardProject(
                        vm, bytes, result && result.zip, result && result.format, opts.vmOptions
                    );
                }
                // 标准 sb3 / .skye3d / .skye 也含 project.json，可以就地裁剪后重打包。
                return trimStandardProject(result.zip, result.format).then(trimmed => {
                    if (!trimmed) {
                        return loadStandardProject(vm, bytes, result.zip, result.format, opts.vmOptions);
                    }
                    return vm.loadProject(trimmed.bytes, opts.vmOptions).then(() => trimmed.report);
                });
            }
            log.info('[project-formats] 识别到第三方格式，走适配层', {
                format: result.format,
                filename: opts.filename || '',
                targetKind: opts.targetKind || 'auto'
            });
            return adaptToSb3(result.zip, result.format, opts)
                .then(rebuilt => vm.loadProject(rebuilt.bytes, opts.vmOptions)
                    .then(() => rebuilt.report));
        });
};

export {
    FORMAT,
    adaptToSb3,
    detectFormat,
    isBinaryInput,
    loadAnyProject,
    toBytes
};
