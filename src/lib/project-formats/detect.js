/**
 * 第三方项目格式标识。
 * @enum {string}
 */
const FORMAT = {
    SB3: 'sb3',
    STAR: 'star',
    RJ: 'rj',
    RJ2: 'rj2',
    RJ3: 'rj3',
    OCB: 'ocb',
    SKYE: 'skye',
    SKYE3D: 'skye3d',
    UNKNOWN: 'unknown'
};

// SKYEditor 自家格式（.skye / .skye3d）的清单文件名与 magic。
// 两种格式共用同一套 ZIP + sb3 结构，只靠 sky.json 里的 format 字段区分。
const SKY_MANIFEST = 'sky.json';
const SKY_MAGIC = 'SKYEditor-Archive';

// StartEditor (.star) 的清单 magic 形如 "STAR-1.0.5-SEA"，版本号在中间，
// 因此只比对前缀；具体版本交由 adapter 内部识别，不认识的版本明确拒绝。
const STAR_MAGIC_PREFIX = 'STAR-';

// RemixWarp 三种格式（.rj / .rj2 / .rj3）的清单 magic。
const RJ_MAGIC = 'RemixWarp-RJ-Project';
const RJ2_MAGIC = 'RemixWarp-RJ2-Project';
const RJ3_MAGIC = 'RemixWarp-RJ3-Project';
const RJ3_MANIFEST = 'RJ-Index/manifest.json';

/**
 * 读取 zip 内某个 JSON 条目。
 * @param {JSZip} zip 已加载的 zip
 * @param {string} path zip 内路径
 * @returns {Promise<object|null>} 解析结果，条目不存在或解析失败时为 null
 */
const readZipJson = (zip, path) => {
    if (!path) return Promise.resolve(null);
    const file = zip.file(path);
    if (!file) return Promise.resolve(null);
    return file.async('string').then(text => {
        try {
            return JSON.parse(text);
        } catch (e) {
            return null;
        }
    });
};

/**
 * 判断容器里是否存在某个目录前缀的条目。
 * 只读中央目录，不解压内容，因此对超大工程也没有额外开销。
 * @param {JSZip} zip 已加载的 zip
 * @param {string} prefix 路径前缀
 * @returns {boolean} 是否存在
 */
const hasEntryPrefix = (zip, prefix) => {
    let found = false;
    zip.forEach(relativePath => {
        if (!found && relativePath.indexOf(prefix) === 0) found = true;
    });
    return found;
};

/**
 * 依据清单文件名 + magic 判定容器属于哪种编辑器格式。
 * 只读取极小的清单文件，不触碰 targets / blocks / 素材。
 * @param {JSZip} zip 已加载的 zip
 * @returns {Promise<string>} FORMAT 中的取值
 */
const detectFormat = zip => {
    // 自家格式先认：它是 sb3 的超集（同样的 project.json + 素材），
    // 只看 project.json 会把它误判成普通 sb3，从而丢掉 3D 语义之外的清单信息。
    if (zip.file(SKY_MANIFEST)) {
        return readZipJson(zip, SKY_MANIFEST).then(manifest => {
            if (!manifest || manifest.magic !== SKY_MAGIC) return FORMAT.SB3;
            if (manifest.format === FORMAT.SKYE3D) return FORMAT.SKYE3D;
            if (manifest.format === FORMAT.SKYE) return FORMAT.SKYE;
            return FORMAT.SB3;
        });
    }

    if (zip.file('project.json')) {
        // .sb3 与 .ocb 都用 project.json 当清单，靠 OCB 特有的
        // Sprite/ 与 Images/ 目录先做一次廉价筛选，避免每个 sb3 都解析整份清单。
        const looksLikeOcb = hasEntryPrefix(zip, 'Sprite/') || hasEntryPrefix(zip, 'Images/');
        if (!looksLikeOcb) return Promise.resolve(FORMAT.SB3);
        return readZipJson(zip, 'project.json').then(manifest => {
            if (manifest && typeof manifest.ocbFormatVersion !== 'undefined') return FORMAT.OCB;
            return FORMAT.SB3;
        });
    }

    if (zip.file('star.json')) {
        return readZipJson(zip, 'star.json').then(manifest => {
            if (manifest && typeof manifest.magic === 'string' &&
                manifest.magic.indexOf(STAR_MAGIC_PREFIX) === 0) {
                return FORMAT.STAR;
            }
            return FORMAT.UNKNOWN;
        });
    }

    if (zip.file(RJ3_MANIFEST)) {
        return readZipJson(zip, RJ3_MANIFEST).then(manifest => {
            if (manifest && (manifest.format === FORMAT.RJ3 || manifest.magic === RJ3_MAGIC)) {
                return FORMAT.RJ3;
            }
            return FORMAT.UNKNOWN;
        });
    }

    if (zip.file('manifest.json')) {
        return readZipJson(zip, 'manifest.json').then(manifest => {
            if (!manifest || typeof manifest !== 'object') return FORMAT.UNKNOWN;
            // .rj2：format 或 magic 任一命中即可（兼容只写其中一个字段的实现）。
            if (manifest.format === FORMAT.RJ2 || manifest.magic === RJ2_MAGIC) {
                return FORMAT.RJ2;
            }
            // .rj：新版同时写 format/magic；旧版 SKYEditor 导出只写了 RJ_MAGIC。
            if (manifest.format === FORMAT.RJ || manifest.magic === RJ_MAGIC) {
                return FORMAT.RJ;
            }
            return FORMAT.UNKNOWN;
        });
    }

    return Promise.resolve(FORMAT.UNKNOWN);
};

export {
    FORMAT,
    RJ2_MAGIC,
    RJ3_MAGIC,
    RJ3_MANIFEST,
    RJ_MAGIC,
    SKY_MAGIC,
    SKY_MANIFEST,
    STAR_MAGIC_PREFIX,
    detectFormat,
    hasEntryPrefix,
    readZipJson
};
