import {
    collectAssets,
    indexByFileName,
    normalizeProjectAssets
} from './asset-source';
import {parseBlocksXml} from './blocks-xml';
import {FORMAT, RJ2_MAGIC, RJ3_MAGIC, RJ_MAGIC, readZipJson} from './detect';

/**
 * RemixWarp 三种容器的读取适配：
 *
 *   .rj  / .rj2（JSON 分片 / XML 分片）
 *     manifest.json
 *     tables/{targets,costumes,sounds,variables,monitors}.json
 *     targets/{i}.json       -> {index, name, isStage, target}
 *     blocks/{i}.json|xml    -> 积木分片（.rj2 固定读 blocks/{i}.xml）
 *     assets/*               -> 素材
 *
 *   .rj3（AI 友好，按角色分目录）
 *     RJ-Index/manifest.json + 各索引表
 *     <dir>/积木/blocks.xml
 *     <dir>/造型/*、<dir>/声音/*、<dir>/代码/meta.json
 *
 * 还原出的 project 统一是标准 SB3 语义，交给 index.js 再打包成 sb3 载入 VM。
 */

const TARGET_PATH_PATTERN = /^targets\/([^/]+)\.json$/;
const RJ3_INDEX_DIR = 'RJ-Index';
const RJ3_DEFAULT_BLOCKS_FILE = '积木/blocks.xml';
const RJ3_COSTUME_DIR = '造型';
const RJ3_SOUND_DIR = '声音';

/**
 * 从 zip 路径表里挑出匹配的条目。
 * @param {JSZip} zip 已加载的 zip
 * @param {RegExp} pattern 路径匹配
 * @returns {Array<{key: string, path: string}>} key 为文件名主干（通常是序号）
 */
const listEntries = (zip, pattern) => {
    const entries = [];
    zip.forEach((relativePath, entry) => {
        if (entry.dir) return;
        const matched = relativePath.match(pattern);
        if (!matched) return;
        entries.push({key: matched[1], path: relativePath});
    });
    return entries;
};

/**
 * 按序号的数值大小排序，保证 target 顺序与导出时一致。
 * @param {Array<{key: string}>} entries 条目列表
 * @returns {Array<{key: string}>} 排序后的列表
 */
const sortByIndex = entries => entries.sort((a, b) => {
    const indexA = parseInt(a.key, 10);
    const indexB = parseInt(b.key, 10);
    if (isNaN(indexA) || isNaN(indexB)) return a.key < b.key ? -1 : 1;
    return indexA - indexB;
});

/**
 * 去掉积木对象上不属于 sb3 规范的字段。
 * @param {object} blocks 积木表
 * @returns {object} 同一个积木表
 */
const sanitizeBlocks = blocks => {
    if (!blocks || typeof blocks !== 'object' || Array.isArray(blocks)) return {};
    Object.keys(blocks).forEach(blockId => {
        const block = blocks[blockId];
        if (block && typeof block === 'object' && !Array.isArray(block)) delete block.id;
    });
    return blocks;
};

/**
 * 读取 zip 内文本文件，失败返回空串。
 * @param {JSZip} zip 已加载的 zip
 * @param {string} path 路径
 * @returns {Promise<string>} 文本内容
 */
const readZipText = (zip, path) => {
    if (!path) return Promise.resolve('');
    const file = zip.file(path);
    if (!file) return Promise.resolve('');
    return file.async('string').catch(() => '');
};

/**
 * 校验 RemixWarp 版本号：目前只认识 formatVersion=1 或缺省。
 * @param {object} manifest 清单
 * @param {string} label 格式标识
 * @returns {void}
 */
const assertVersion = (manifest, label) => {
    if (!manifest || typeof manifest !== 'object') return;
    const version = manifest.formatVersion;
    if (typeof version === 'undefined' || version === null || version === 1) return;
    throw new Error(`Unsupported .${label} formatVersion: ${version}`);
};

/**
 * targets 索引表兼容对象式 {count, items} 与旧版数组式。
 * @param {object|Array|null} table 读取到的索引表
 * @returns {{count: number, items: Array}|null} 规范化后的表
 */
const normalizeTargetsTable = table => {
    if (Array.isArray(table)) return {count: table.length, items: table};
    if (table && typeof table === 'object') {
        const items = Array.isArray(table.items) ? table.items : [];
        const count = typeof table.count === 'number' ? table.count : items.length;
        return Object.assign({}, table, {count: count, items: items});
    }
    return null;
};

/**
 * 读取 target 索引里的某项（优先按 index 匹配）。
 * @param {Array} items 表项
 * @param {number} index 序号
 * @returns {object|null} 表项
 */
const findTableItem = (items, index) => {
    if (!Array.isArray(items)) return null;
    for (let i = 0; i < items.length; i++) {
        if (items[i] && items[i].index === index) return items[i];
    }
    return items[index] || null;
};

/**
 * 生成 .rj3 角色目录名（与 RemixWarp 的 dirForTarget 对齐）。
 * @param {string} name 角色名
 * @param {boolean} isStage 是否舞台
 * @returns {string} 目录名
 */
const rj3DirForTarget = (name, isStage) => {
    if (isStage) return '背景';
    const sanitized = String(name || 'target').replace(/[\\/:*?"<>|]/g, '_')
        .trim();
    if (!sanitized || sanitized === '.' || sanitized === '..') return 'target';
    return sanitized;
};

/**
 * 计算 .rj / .rj2 的 targets 文件路径与数量。
 * @param {JSZip} zip 已加载的 zip
 * @param {object} manifest 清单
 * @param {object|null} targetsTable 规范化后的 targets 检索表
 * @returns {{count: number, paths: Array<string>}} 路径信息
 */
const resolveTargetPaths = (zip, manifest, targetsTable) => {
    const filesTargets = manifest.files && Array.isArray(manifest.files.targets) ?
        manifest.files.targets.filter(item => typeof item === 'string') : [];
    const entries = sortByIndex(listEntries(zip, TARGET_PATH_PATTERN));
    let count = entries.length;
    if (targetsTable && typeof targetsTable.count === 'number') count = targetsTable.count;
    else if (typeof manifest.targetCount === 'number') count = manifest.targetCount;
    else if (filesTargets.length) count = filesTargets.length;

    const paths = [];
    for (let i = 0; i < count; i++) {
        if (filesTargets[i]) {
            paths.push(filesTargets[i]);
        } else if (entries[i]) {
            paths.push(entries[i].path);
        } else {
            paths.push(`targets/${i}.json`);
        }
    }
    return {count: count, paths: paths};
};

/**
 * 把 manifest.project 与 targets / monitors 拼回完整 sb3 项目对象。
 * @param {object} manifest 清单
 * @param {Array} targets targets
 * @param {Array} monitors monitors
 * @returns {object} 项目对象
 */
const buildProject = (manifest, targets, monitors) => {
    const meta = manifest && manifest.project && typeof manifest.project === 'object' ?
        manifest.project : {};
    const project = Object.assign({}, meta, {
        targets: targets,
        monitors: Array.isArray(monitors) ? monitors : []
    });
    project.projectVersion = 3;
    normalizeProjectAssets(project);
    return project;
};

/**
 * .rj（JSON 分片）与 .rj2（XML 分片）共用的装配流程。
 * @param {JSZip} zip 已加载的 zip
 * @param {object} manifest 清单
 * @param {'rj'|'rj2'} mode 容器类型
 * @returns {Promise<{project: object, assets: Map<string, Uint8Array>}>} 项目与素材索引
 */
const deserializeFlatFormat = (zip, manifest, mode) => {
    const isRj2 = mode === FORMAT.RJ2;
    if (!manifest || typeof manifest !== 'object') {
        return Promise.reject(new Error(`Not a RemixWarp (.${mode}) project.`));
    }
    const hasMagic = manifest.magic === (isRj2 ? RJ2_MAGIC : RJ_MAGIC);
    const hasFormat = manifest.format === mode;
    if (!hasMagic && !hasFormat) {
        return Promise.reject(new Error(`Not a RemixWarp (.${mode}) project.`));
    }
    if (manifest.format && manifest.format !== mode) {
        return Promise.reject(new Error(`Not a RemixWarp (.${mode}) project.`));
    }
    if (manifest.magic && manifest.magic !== (isRj2 ? RJ2_MAGIC : RJ_MAGIC)) {
        // 旧版 SKYEditor 导出的 .rj 也写的是 RJ_MAGIC；magic 不匹配却带对应 format 时仍以 format 为准。
        if (!hasFormat) return Promise.reject(new Error(`Not a RemixWarp (.${mode}) project.`));
    }

    try {
        assertVersion(manifest, mode);
    } catch (error) {
        return Promise.reject(error);
    }

    return Promise.all([
        readZipJson(zip, 'tables/targets.json'),
        readZipJson(zip, 'tables/monitors.json'),
        collectAssets(zip, {prefix: 'assets/'})
    ]).then(([rawTargetsTable, monitorsTable, assets]) => {
        const targetsTable = normalizeTargetsTable(rawTargetsTable);
        const tableItems = targetsTable ? targetsTable.items : [];
        const {count, paths} = resolveTargetPaths(zip, manifest, targetsTable);
        if (!count && !tableItems.length) {
            throw new Error(`No targets/{i}.json found in .${mode} container.`);
        }

        const filesBlocks = manifest.files && Array.isArray(manifest.files.blocks) ?
            manifest.files.blocks.filter(item => typeof item === 'string') : [];
        const filesBlocksXml = manifest.files && Array.isArray(manifest.files.blocksXml) ?
            manifest.files.blocksXml.filter(item => typeof item === 'string') : [];

        const reads = [];
        for (let i = 0; i < count; i++) {
            const targetPath = paths[i] || `targets/${i}.json`;
            let blockPath;
            if (isRj2) {
                blockPath = filesBlocksXml[i] || `blocks/${i}.xml`;
            } else {
                const listed = filesBlocks[i];
                blockPath = listed && /\.json$/i.test(listed) && listed.indexOf('prebuilt') === -1 ?
                    listed : `blocks/${i}.json`;
            }
            reads.push(Promise.all([
                readZipJson(zip, targetPath),
                isRj2 ? readZipText(zip, blockPath) : readZipJson(zip, blockPath)
            ]));
        }

        return Promise.all(reads).then(loaded => {
            const targets = [];
            for (let i = 0; i < count; i++) {
                const payload = loaded[i] && loaded[i][0];
                const blockPayload = loaded[i] && loaded[i][1];
                const tableItem = findTableItem(tableItems, i);

                let target = null;
                if (payload && typeof payload === 'object') {
                    if (payload.target && typeof payload.target === 'object') {
                        target = JSON.parse(JSON.stringify(payload.target));
                    } else if (typeof payload.isStage !== 'undefined' || payload.name) {
                        // 兼容旧版 SKYEditor 导出的无 .target 包装的 .rj。
                        target = JSON.parse(JSON.stringify(payload));
                    }
                }
                if (!target && tableItem && tableItem.target && typeof tableItem.target === 'object') {
                    target = JSON.parse(JSON.stringify(tableItem.target));
                }
                if (!target) {
                    target = {
                        name: (tableItem && tableItem.name) || (i === 0 ? 'Stage' : `Sprite${i}`),
                        isStage: Boolean((tableItem && tableItem.isStage) || i === 0)
                    };
                }
                if (!target.name && tableItem && tableItem.name) target.name = tableItem.name;
                if (typeof target.isStage === 'undefined' && tableItem) {
                    target.isStage = Boolean(tableItem.isStage);
                }

                if (isRj2) {
                    const parsed = parseBlocksXml(typeof blockPayload === 'string' ? blockPayload : '');
                    target.blocks = parsed.blocks || {};
                    target.comments = Object.assign({}, target.comments || {}, parsed.comments || {});
                } else {
                    let blocks = {};
                    let comments = target.comments && typeof target.comments === 'object' ?
                        target.comments : {};
                    if (blockPayload && typeof blockPayload === 'object') {
                        if (blockPayload.blocks && typeof blockPayload.blocks === 'object' &&
                            !Array.isArray(blockPayload.blocks)) {
                            blocks = sanitizeBlocks(blockPayload.blocks);
                        } else if (!blockPayload.index && !blockPayload.target) {
                            blocks = sanitizeBlocks(blockPayload);
                        }
                        if (blockPayload.comments && typeof blockPayload.comments === 'object') {
                            comments = blockPayload.comments;
                        }
                    }
                    target.blocks = blocks;
                    target.comments = comments;
                }
                targets.push(target);
            }

            const monitors = Array.isArray(manifest.monitors) ? manifest.monitors :
                (monitorsTable && Array.isArray(monitorsTable.items) ? monitorsTable.items : []);
            return {
                project: buildProject(manifest, targets, monitors),
                assets: indexByFileName(assets)
            };
        });
    });
};

/**
 * 读取 .rj（RemixWarp JSON 分片作品）。
 * @param {JSZip} zip 已加载的 zip
 * @param {object} manifest manifest.json 内容
 * @returns {Promise<{project: object, assets: Map<string, Uint8Array>}>} 项目与素材索引
 */
const deserializeRj = (zip, manifest) => deserializeFlatFormat(zip, manifest, FORMAT.RJ);

/**
 * 读取 .rj2（RemixWarp XML 积木分片作品）。
 * @param {JSZip} zip 已加载的 zip
 * @param {object} manifest manifest.json 内容
 * @returns {Promise<{project: object, assets: Map<string, Uint8Array>}>} 项目与素材索引
 */
const deserializeRj2 = (zip, manifest) => deserializeFlatFormat(zip, manifest, FORMAT.RJ2);

/**
 * 读取 .rj3（RemixWarp AI 友好作品：RJ-Index + 角色目录 + XML 积木）。
 * @param {JSZip} zip 已加载的 zip
 * @param {object} manifest RJ-Index/manifest.json 内容
 * @returns {Promise<{project: object, assets: Map<string, Uint8Array>}>} 项目与素材索引
 */
const deserializeRj3 = (zip, manifest) => {
    if (!manifest || typeof manifest !== 'object' ||
        (manifest.format !== FORMAT.RJ3 && manifest.magic !== RJ3_MAGIC)) {
        return Promise.reject(new Error('这不是一个有效的 .rj3 作品文件'));
    }
    if (manifest.format && manifest.format !== FORMAT.RJ3) {
        return Promise.reject(new Error('这不是一个有效的 .rj3 作品文件'));
    }

    return Promise.all([
        readZipJson(zip, `${RJ3_INDEX_DIR}/targets.json`),
        readZipJson(zip, `${RJ3_INDEX_DIR}/monitors.json`),
        collectAssets(zip)
    ]).then(([targetsTableRaw, monitorsTable, rawAssets]) => {
        const targetsTable = normalizeTargetsTable(targetsTableRaw);
        const items = targetsTable ? targetsTable.items : [];
        const count = targetsTable && typeof targetsTable.count === 'number' ?
            targetsTable.count : (typeof manifest.targetCount === 'number' ?
                manifest.targetCount : items.length);

        let dirs = [];
        if (Array.isArray(manifest.directories) && manifest.directories.length) {
            dirs = manifest.directories.map((entry, position) => ({
                index: typeof entry.index === 'number' ? entry.index : position,
                name: entry.name || `target${position}`,
                isStage: Boolean(entry.isStage),
                dir: entry.dir || rj3DirForTarget(entry.name, entry.isStage),
                blocksFile: entry.blocksFile || RJ3_DEFAULT_BLOCKS_FILE,
                costumeDir: entry.costumeDir || RJ3_COSTUME_DIR,
                soundDir: entry.soundDir || RJ3_SOUND_DIR
            }));
        } else {
            dirs = items.map((item, position) => ({
                index: typeof item.index === 'number' ? item.index : position,
                name: item.name || `target${position}`,
                isStage: Boolean(item.isStage),
                dir: item.dir || rj3DirForTarget(item.name, item.isStage),
                blocksFile: RJ3_DEFAULT_BLOCKS_FILE,
                costumeDir: RJ3_COSTUME_DIR,
                soundDir: RJ3_SOUND_DIR
            }));
        }
        if (!dirs.length && count) {
            for (let i = 0; i < count; i++) {
                const item = findTableItem(items, i);
                dirs.push({
                    index: i,
                    name: (item && item.name) || (i === 0 ? 'Stage' : `target${i}`),
                    isStage: Boolean((item && item.isStage) || i === 0),
                    dir: rj3DirForTarget(item && item.name, Boolean((item && item.isStage) || i === 0)),
                    blocksFile: RJ3_DEFAULT_BLOCKS_FILE
                });
            }
        }

        const readTarget = i => {
            const dirInfo = dirs.find(entry => entry.index === i) || dirs[i] || {};
            const tableItem = findTableItem(items, i);
            const dir = dirInfo.dir || rj3DirForTarget(
                (tableItem && tableItem.name) || dirInfo.name,
                Boolean((tableItem && tableItem.isStage) || dirInfo.isStage || i === 0)
            );
            const blocksFile = dirInfo.blocksFile || RJ3_DEFAULT_BLOCKS_FILE;
            const blocksPath = `${dir}/${String(blocksFile).replace(/^\/+/, '')}`;

            return Promise.all([
                readZipJson(zip, `${dir}/target.json`),
                readZipText(zip, blocksPath)
            ]).then(([targetOverride, xmlText]) => {
                let target = null;
                if (targetOverride && targetOverride.target && typeof targetOverride.target === 'object') {
                    target = JSON.parse(JSON.stringify(targetOverride.target));
                } else if (tableItem && tableItem.target && typeof tableItem.target === 'object') {
                    target = JSON.parse(JSON.stringify(tableItem.target));
                } else if (tableItem && typeof tableItem === 'object') {
                    target = JSON.parse(JSON.stringify(tableItem));
                    delete target.target;
                } else if (targetOverride && typeof targetOverride === 'object') {
                    target = JSON.parse(JSON.stringify(targetOverride));
                }
                if (!target) {
                    target = {
                        name: (tableItem && tableItem.name) || dirInfo.name || (i === 0 ? 'Stage' : `target${i}`),
                        isStage: Boolean((tableItem && tableItem.isStage) || dirInfo.isStage || i === 0)
                    };
                }
                if (!target.name && tableItem && tableItem.name) target.name = tableItem.name;
                if (typeof target.isStage === 'undefined') {
                    target.isStage = Boolean((tableItem && tableItem.isStage) || dirInfo.isStage || i === 0);
                }

                const parsed = parseBlocksXml(xmlText || '');
                target.blocks = parsed.blocks || {};
                target.comments = Object.assign({}, target.comments || {}, parsed.comments || {});
                return target;
            });
        };

        const jobs = [];
        for (let i = 0; i < count; i++) jobs.push(readTarget(i));
        return Promise.all(jobs).then(targets => {
            const monitors = monitorsTable && Array.isArray(monitorsTable.items) ?
                monitorsTable.items :
                (Array.isArray(manifest.monitors) ? manifest.monitors : []);
            return {
                project: buildProject(manifest, targets, monitors),
                assets: indexByFileName(rawAssets)
            };
        });
    });
};

export {
    deserializeRj,
    deserializeRj2,
    deserializeRj3,
    rj3DirForTarget,
    sortByIndex
};
