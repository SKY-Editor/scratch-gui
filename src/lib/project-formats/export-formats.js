/**
 * 项目导出格式写回层：把 scratch-vm 产出的标准 sb3 容器转写成
 * .star（StartEditor / Bilup）或 .rj / .rj2 / .rj3（RemixWarp）容器。
 * ---------------------------------------------------------------------------
 * 读取侧（adapter-star / adapter-rj）是「把第三方容器还原成 sb3 语义」，
 * 本文件是它的逆运算。为保证「导出的文件自己也能读回来」，
 * 写回规则严格对齐读取侧的解析约定：
 *
 *   .star：star.json（magic + shards + keys 短键映射）
 *          project.base.json（sb3 骨架，targets 内不含 blocks）
 *          blocks/t{目标}/c{分片}.json（短键 + 省略默认值）
 *          素材平铺在 zip 根目录
 *
 *   .rj  ：manifest.json（magic/format/计数/monitors/project/files）
 *          targets/{i}.json（{index,name,isStage,target}）
 *          blocks/{i}.json（{index,...,blocks,comments}）
 *          tables/*.json（带 count 的完整索引表）
 *          assets/*（素材在 assets/ 子目录）
 *   .rj2 ：同 .rj，积木分片换成 blocks/{i}.xml，files.blocksXml 记录清单
 *   .rj3 ：RJ-Index/*（manifest 与各索引表）+ 角色目录
 *          <角色目录>/{造型,声音,积木/blocks.xml,代码/meta.json}
 * ---------------------------------------------------------------------------
 */
import JSZip from '@turbowarp/jszip';
import {FORMAT, RJ2_MAGIC, RJ3_MAGIC, RJ_MAGIC, SKY_MAGIC} from './detect';
import {sb3BlocksToXml} from './blocks-xml';
import {toOcbArchive} from './export-ocb';

// 自家格式（.skye / .skye3d）里缩略图放这个目录。点号前缀是为了让解压出来的
// 文件夹在 macOS / Linux 下默认不显示、在 Windows 下便于批量设置隐藏属性。
const THUMB_DIR = '.thumbs';
// ZIP 的 external attributes 低 6 位是 DOS 属性：0x12=目录+隐藏，0x02=隐藏。
// Windows 资源管理器/多数解压工具会按这个位把 .thumbs 目录和图片设成隐藏；
// 但 ZIP 本身没有 NTFS 属性，最终仍取决于解压器是否愿意写隐藏位。
const THUMB_DIR_DOS = 0x12;
const THUMB_FILE_DOS = 0x02;

// 与读取侧 STAR_MAGIC_PREFIX（'STAR-'）兼容的完整标识。
const STAR_MAGIC = 'STAR-1.0.5-SEA';

/**
 * 标准键 -> 短键。与 adapter-star 的 DEFAULT_KEY_MAP 互为逆映射，
 * 材料化写进 star.json.keys，读取方（含我们自己的读取侧）运行时读取，不硬编码。
 */
const STAR_KEY_MAP = {
    opcode: '$o',
    inputs: '$i',
    fields: '$f',
    next: '$n',
    parent: '$p',
    topLevel: '$t',
    shadow: '$s',
    x: '$x',
    y: '$y',
    mutation: '$m',
    comment: '$c'
};

// 分片里需要省掉的默认值：读取侧会按同一套规则补回。
const STAR_EMPTY_OBJECT_KEYS = ['inputs', 'fields'];
const STAR_NULL_KEYS = ['parent', 'next'];
const STAR_FALSE_KEYS = ['shadow', 'topLevel'];

/**
 * 取 zip 内路径的文件名部分。
 * @param {string} path zip 内路径
 * @returns {string} 文件名
 */
const baseName = path => {
    const slash = path.lastIndexOf('/');
    return slash === -1 ? path : path.substring(slash + 1);
};

/**
 * 把 Blob 转成可交给 JSZip 的输入。
 * @param {Blob} blob sb3 内容
 * @returns {Promise<ArrayBuffer|Blob>} JSZip 可接受的输入
 */
const toZipInput = blob => (
    typeof blob.arrayBuffer === 'function' ? blob.arrayBuffer() : Promise.resolve(blob)
);

/**
 * 读入 sb3 容器。
 * @param {Blob} blob sb3 内容
 * @returns {Promise<JSZip>} 已加载的 zip
 */
const loadSb3Archive = blob => toZipInput(blob).then(input => JSZip.loadAsync(input));

/**
 * 把 sb3 容器根目录下的素材全部读进内存（key 为 zip 内原路径）。
 * @param {JSZip} zip 已加载的 zip
 * @returns {Promise<Map<string, Uint8Array>>} 路径 -> 字节
 */
const collectRawAssets = zip => {
    const paths = [];
    zip.forEach((relativePath, entry) => {
        if (entry.dir) return;
        if (relativePath === 'project.json') return;
        paths.push(relativePath);
    });

    return Promise.all(paths.map(path => zip.file(path).async('uint8array')))
        .then(buffers => {
            const assets = new Map();
            paths.forEach((path, index) => {
                assets.set(path, buffers[index]);
            });
            return assets;
        });
};

/**
 * 单个积木压缩成 .star 短键形态，并省掉默认值。
 * @param {object} block 标准 sb3 积木
 * @param {object} keyMap 标准键 -> 短键
 * @returns {object} 短键积木
 */
const compressBlock = (block, keyMap) => {
    if (!block || typeof block !== 'object') return block;

    const packed = {};
    Object.keys(block).forEach(standardKey => {
        const value = block[standardKey];

        if (STAR_NULL_KEYS.indexOf(standardKey) !== -1 && value === null) return;
        if (STAR_FALSE_KEYS.indexOf(standardKey) !== -1 && value === false) return;
        if (STAR_EMPTY_OBJECT_KEYS.indexOf(standardKey) !== -1 &&
            value && typeof value === 'object' && Object.keys(value).length === 0) return;
        // 非顶层块不该带坐标，读取侧同样会删掉。
        if ((standardKey === 'x' || standardKey === 'y') && !block.topLevel) return;

        packed[keyMap[standardKey] || standardKey] = value;
    });

    return packed;
};

/**
 * 深拷贝并交给 JSON 往返一次，避免写回时污染 vm 内的项目对象。
 * @param {object} value 任意可序列化值
 * @returns {object} 副本
 */
const cloneJson = value => JSON.parse(JSON.stringify(value || {}));

/**
 * 组装 .star 容器。
 * @param {object} project 标准 sb3 项目对象
 * @param {Map<string, Uint8Array>} assets 素材
 * @returns {Promise<Blob>} 容器内容
 */
const toStarArchive = (project, assets) => {
    const zip = new JSZip();
    const clone = cloneJson(project);
    const targets = Array.isArray(clone.targets) ? clone.targets : [];
    const shards = [];

    clone.targets = targets.map((target, index) => {
        const skeleton = Object.assign({}, target);
        const blocks = skeleton.blocks && typeof skeleton.blocks === 'object' ? skeleton.blocks : {};
        delete skeleton.blocks;

        const packed = {};
        Object.keys(blocks).forEach(blockId => {
            packed[blockId] = compressBlock(blocks[blockId], STAR_KEY_MAP);
        });

        const shardPath = `blocks/t${index}/c0.json`;
        zip.file(shardPath, JSON.stringify({blocks: packed}));
        shards.push({
            name: shardPath,
            t: index,
            count: Object.keys(packed).length
        });

        return skeleton;
    });

    zip.file('project.base.json', JSON.stringify(clone));
    zip.file('star.json', JSON.stringify({
        magic: STAR_MAGIC,
        version: '1.0.5',
        generator: 'SKY Editor',
        shards: shards,
        keys: STAR_KEY_MAP
    }));

    // .star 的素材平铺在根目录，文件名即 md5ext。
    assets.forEach((bytes, path) => {
        zip.file(baseName(path), bytes);
    });

    return zip.generateAsync({
        type: 'blob',
        mimeType: 'application/octet-stream',
        compression: 'DEFLATE',
        compressionOptions: {level: 6}
    });
};

/**
 * 组装 RemixWarp 系列容器（.rj / .rj2 / .rj3）。
 *
 * 与 RemixWarp 官方 splitProjectJSON / buildRJZip / buildRJ2Zip / buildRJ3Zip 对齐：
 *   - .rj  ：JSON 积木分片 + assets/ 目录
 *   - .rj2 ：结构与 .rj 相同，积木改为 blocks/{i}.xml，注释内嵌 XML
 *   - .rj3 ：RJ-Index/ 索引表 + 按角色分目录（造型/积木/声音/代码）
 */

/**
 * 计算素材的 md5ext 文件名。
 * @param {object} asset 造型或声音描述符
 * @param {string} fallbackFormat 缺省扩展名
 * @returns {string} md5ext
 */
const md5extOf = (asset, fallbackFormat) => {
    if (!asset || typeof asset !== 'object') return '';
    if (asset.md5ext) return String(asset.md5ext);
    if (!asset.assetId) return '';
    const dataFormat = String(asset.dataFormat || fallbackFormat || 'bin').toLowerCase();
    return `${asset.assetId}.${dataFormat}`;
};

/**
 * 把 sb3 容器根目录素材整理成「文件名 -> 字节」，供 RemixWarp 容器写盘。
 * @param {Map<string, Uint8Array>} assets 原路径 -> 字节
 * @returns {Map<string, Uint8Array>} 文件名 -> 字节
 */
const normalizeExportAssets = assets => {
    const files = new Map();
    if (!assets) return files;
    assets.forEach((bytes, path) => {
        if (!bytes) return;
        if (path === 'project.json') return;
        if (path.indexOf('.thumbs/') === 0) return;
        const name = baseName(path);
        if (!name || name === 'project.json') return;
        files.set(name, bytes);
    });
    return files;
};

/**
 * 统计普通对象键数量。
 * @param {*} value 值
 * @returns {number} 键数量
 */
const countKeys = value => (
    value && typeof value === 'object' && !Array.isArray(value) ? Object.keys(value).length : 0
);

/**
 * 把标准 SB3 项目拆成 RemixWarp 的 manifest / tables / targetFiles / blockFiles。
 * @param {object} project 标准 sb3 项目对象（已深拷贝）
 * @returns {object} 分片结果
 */
const splitProjectJSON = project => {
    const targets = Array.isArray(project.targets) ? project.targets : [];
    const targetItems = [];
    const costumeItems = [];
    const soundItems = [];
    const variableItems = [];

    targets.forEach((target, index) => {
        const isStage = Boolean(target.isStage);
        const item = {
            index: index,
            name: target.name,
            isStage: isStage,
            currentCostume: target.currentCostume,
            volume: target.volume,
            layerOrder: target.layerOrder,
            costumeCount: Array.isArray(target.costumes) ? target.costumes.length : 0,
            soundCount: Array.isArray(target.sounds) ? target.sounds.length : 0,
            variableCount: countKeys(target.variables),
            listCount: countKeys(target.lists),
            broadcastCount: countKeys(target.broadcasts),
            blockCount: countKeys(target.blocks),
            commentCount: countKeys(target.comments),
            targetFile: `targets/${index}.json`,
            blocksFile: `blocks/${index}.json`
        };
        if (isStage) {
            item.tempo = target.tempo;
            item.videoTransparency = target.videoTransparency;
            item.videoState = target.videoState;
            item.textToSpeechLanguage = target.textToSpeechLanguage;
        } else {
            item.visible = target.visible;
            item.x = target.x;
            item.y = target.y;
            item.size = target.size;
            item.direction = target.direction;
            item.draggable = target.draggable;
            item.rotationStyle = target.rotationStyle;
        }
        targetItems.push(item);

        (Array.isArray(target.costumes) ? target.costumes : []).forEach((costume, costumeIndex) => {
            const md5ext = md5extOf(costume, 'png');
            costumeItems.push({
                index: costumeIndex,
                targetIndex: index,
                targetName: target.name,
                isBackdrop: isStage,
                name: costume.name,
                assetId: costume.assetId,
                md5ext: md5ext,
                dataFormat: costume.dataFormat,
                bitmapResolution: costume.bitmapResolution,
                rotationCenterX: costume.rotationCenterX,
                rotationCenterY: costume.rotationCenterY,
                file: `assets/${md5ext}`
            });
        });

        (Array.isArray(target.sounds) ? target.sounds : []).forEach((sound, soundIndex) => {
            const md5ext = md5extOf(sound, 'wav');
            soundItems.push({
                index: soundIndex,
                targetIndex: index,
                targetName: target.name,
                name: sound.name,
                assetId: sound.assetId,
                md5ext: md5ext,
                dataFormat: sound.dataFormat,
                format: sound.format,
                rate: sound.rate,
                sampleCount: sound.sampleCount,
                file: `assets/${md5ext}`
            });
        });

        const variables = target.variables && typeof target.variables === 'object' ?
            target.variables : {};
        Object.keys(variables).forEach(id => {
            const raw = variables[id];
            variableItems.push({
                id: id,
                kind: 'variable',
                targetIndex: index,
                targetName: target.name,
                name: Array.isArray(raw) ? raw[0] : raw,
                value: Array.isArray(raw) ? raw[1] : null,
                isCloud: Array.isArray(raw) && raw[2] === true,
                isLocal: !isStage
            });
        });

        const lists = target.lists && typeof target.lists === 'object' ? target.lists : {};
        Object.keys(lists).forEach(id => {
            const raw = lists[id];
            const values = Array.isArray(raw) && Array.isArray(raw[1]) ? raw[1] : [];
            variableItems.push({
                id: id,
                kind: 'list',
                targetIndex: index,
                targetName: target.name,
                name: Array.isArray(raw) ? raw[0] : raw,
                value: values,
                length: values.length,
                isCloud: false,
                isLocal: !isStage
            });
        });

        const broadcasts = target.broadcasts && typeof target.broadcasts === 'object' ?
            target.broadcasts : {};
        Object.keys(broadcasts).forEach(id => {
            const name = broadcasts[id];
            variableItems.push({
                id: id,
                kind: 'broadcast',
                targetIndex: index,
                targetName: target.name,
                name: name,
                value: name,
                isCloud: false,
                isLocal: !isStage
            });
        });
    });

    const backdropCount = costumeItems.filter(item => item.isBackdrop).length;
    const costumesTable = {
        count: costumeItems.length,
        backdropCount: backdropCount,
        costumeCount: costumeItems.length - backdropCount,
        items: costumeItems
    };
    const soundsTable = {count: soundItems.length, items: soundItems};
    const variableCount = variableItems.filter(item => item.kind === 'variable').length;
    const listCount = variableItems.filter(item => item.kind === 'list').length;
    const broadcastCount = variableItems.filter(item => item.kind === 'broadcast').length;
    const variablesTable = {
        count: variableItems.length,
        variableCount: variableCount,
        listCount: listCount,
        broadcastCount: broadcastCount,
        items: variableItems
    };
    const monitors = Array.isArray(project.monitors) ? project.monitors : [];

    const targetMeta = {};
    Object.keys(project).forEach(key => {
        if (key !== 'targets' && key !== 'monitors') targetMeta[key] = project[key];
    });

    const targetFiles = targets.map((target, index) => {
        const entity = Object.assign({}, target);
        delete entity.blocks;
        delete entity.comments;
        return {
            path: `targets/${index}.json`,
            content: {
                index: index,
                name: target.name,
                isStage: Boolean(target.isStage),
                target: entity
            }
        };
    });

    const blockFiles = targets.map((target, index) => ({
        path: `blocks/${index}.json`,
        content: {
            index: index,
            name: target.name,
            isStage: Boolean(target.isStage),
            blockCount: countKeys(target.blocks),
            commentCount: countKeys(target.comments),
            blocks: target.blocks && typeof target.blocks === 'object' ? target.blocks : {},
            comments: target.comments && typeof target.comments === 'object' ? target.comments : {}
        }
    }));

    const manifest = {
        magic: RJ_MAGIC,
        format: FORMAT.RJ,
        formatVersion: 1,
        sb3Version: 3,
        app: 'RemixWarp',
        createdAt: new Date().toISOString(),
        title: null,
        targetCount: targets.length,
        costumeCount: costumesTable.count,
        backdropCount: costumesTable.backdropCount,
        soundCount: soundsTable.count,
        variableCount: variableCount,
        listCount: listCount,
        broadcastCount: broadcastCount,
        blockCount: targets.reduce((sum, target) => sum + countKeys(target.blocks), 0),
        monitorCount: monitors.length,
        assetCount: costumesTable.count + soundsTable.count,
        monitors: monitors,
        project: targetMeta,
        files: {
            targets: targetFiles.map(file => file.path),
            blocks: blockFiles.map(file => file.path),
            assets: []
        }
    };

    return {
        manifest: manifest,
        tables: {
            'tables/targets.json': {
                count: targets.length,
                stageCount: targets.filter(target => target.isStage).length,
                spriteCount: targets.filter(target => !target.isStage).length,
                items: targetItems
            },
            'tables/costumes.json': costumesTable,
            'tables/sounds.json': soundsTable,
            'tables/variables.json': variablesTable,
            'tables/monitors.json': {count: monitors.length, items: monitors}
        },
        targetFiles: targetFiles,
        blockFiles: blockFiles,
        targets: targets
    };
};

/**
 * 生成 .rj / .rj2 容器。
 * @param {object} project 标准 sb3 项目对象
 * @param {Map<string, Uint8Array>} assets 素材
 * @param {string} title 标题
 * @param {'rj'|'rj2'} mode 格式
 * @returns {Promise<Blob>} 容器内容
 */
const buildRemixFlatArchive = (project, assets, title, mode) => {
    const zip = new JSZip();
    const clone = cloneJson(project);
    if (typeof title === 'string' && title) {
        clone.meta = clone.meta && typeof clone.meta === 'object' ? clone.meta : {};
        if (!clone.meta.name) clone.meta.name = title;
    }
    const split = splitProjectJSON(clone);
    const assetFiles = normalizeExportAssets(assets);
    const assetPaths = Array.from(assetFiles.keys()).map(name => `assets/${name}`);
    const isRj2 = mode === FORMAT.RJ2;

    const manifest = Object.assign({}, split.manifest, {
        magic: isRj2 ? RJ2_MAGIC : RJ_MAGIC,
        format: mode,
        formatVersion: 1,
        sb3Version: 3
    });
    if (typeof title === 'string' && title) manifest.title = title;
    manifest.files = Object.assign({}, manifest.files, {assets: assetPaths});
    if (isRj2) {
        manifest.files.blocks = [];
        manifest.files.blocksXml = split.blockFiles.map((file, index) => `blocks/${index}.xml`);
        delete manifest.files.prebuilt;
        delete manifest.fastloadVersion;
    }

    zip.file('manifest.json', JSON.stringify(manifest));
    Object.keys(split.tables).forEach(path => {
        zip.file(path, JSON.stringify(split.tables[path]));
    });
    split.targetFiles.forEach(file => {
        zip.file(file.path, JSON.stringify(file.content));
    });
    if (isRj2) {
        split.blockFiles.forEach((file, index) => {
            const xml = sb3BlocksToXml(file.content.blocks, file.content.comments);
            zip.file(`blocks/${index}.xml`, xml);
        });
    } else {
        split.blockFiles.forEach(file => {
            zip.file(file.path, JSON.stringify(file.content));
        });
    }
    assetFiles.forEach((bytes, name) => {
        zip.file(`assets/${name}`, bytes);
    });

    return zip.generateAsync({
        type: 'blob',
        mimeType: 'application/octet-stream',
        compression: 'DEFLATE',
        compressionOptions: {level: 6}
    });
};

/**
 * 计算 .rj3 角色目录名（与 RemixWarp 的 dirForTarget 对齐）。
 * @param {string} name 角色名
 * @param {boolean} isStage 是否舞台
 * @returns {string} 目录名
 */
const rj3TargetDir = (name, isStage) => {
    if (isStage) return '背景';
    const sanitized = String(name || 'target').replace(/[\\/:*?"<>|]/g, '_')
        .trim();
    if (!sanitized || sanitized === '.' || sanitized === '..') return 'target';
    return sanitized;
};

/**
 * 组装 .rj3（AI 友好作品）容器。
 * @param {object} project 标准 sb3 项目对象
 * @param {Map<string, Uint8Array>} assets 素材
 * @param {string} [title] 标题
 * @returns {Promise<Blob>} 容器内容
 */
const toRj3Archive = (project, assets, title) => {
    const zip = new JSZip();
    const clone = cloneJson(project);
    if (typeof title === 'string' && title) {
        clone.meta = clone.meta && typeof clone.meta === 'object' ? clone.meta : {};
        if (!clone.meta.name) clone.meta.name = title;
    }
    const targets = Array.isArray(clone.targets) ? clone.targets : [];
    const split = splitProjectJSON(clone);
    const assetFiles = normalizeExportAssets(assets);
    const stage = targets.find(target => target && target.isStage) || null;
    const stageCostumes = stage && Array.isArray(stage.costumes) ? stage.costumes : [];
    const backdrops = {
        count: stageCostumes.length,
        items: stageCostumes.map((costume, index) => ({
            index: index,
            name: costume.name,
            assetId: costume.assetId,
            md5ext: md5extOf(costume, 'png'),
            dataFormat: costume.dataFormat,
            bitmapResolution: costume.bitmapResolution,
            rotationCenterX: costume.rotationCenterX,
            rotationCenterY: costume.rotationCenterY
        }))
    };

    const listItems = [];
    targets.forEach(target => {
        const lists = target && target.lists && typeof target.lists === 'object' ? target.lists : {};
        Object.keys(lists).forEach(id => {
            const raw = lists[id];
            const values = Array.isArray(raw) && Array.isArray(raw[1]) ? raw[1] : [];
            listItems.push({
                id: id,
                name: Array.isArray(raw) ? raw[0] : raw,
                targetName: target.name,
                values: values,
                length: values.length
            });
        });
    });
    const listsTable = {count: listItems.length, items: listItems};

    const usedDirs = new Set();
    const dirs = targets.map(target => {
        const base = rj3TargetDir(target.name, Boolean(target.isStage));
        let dir = base;
        let suffix = 2;
        while (usedDirs.has(dir)) {
            dir = `${base}_${suffix++}`;
            if (dir === '背景') dir = `${base}_${suffix++}`;
        }
        usedDirs.add(dir);
        return dir;
    });

    const manifest = Object.assign({}, split.manifest, {
        magic: RJ3_MAGIC,
        format: FORMAT.RJ3,
        formatVersion: 1,
        sb3Version: 3,
        app: 'TurboWarp',
        createdAt: new Date().toISOString(),
        targetCount: targets.length,
        backdropCount: backdrops.count,
        listCount: listsTable.count
    });
    if (typeof title === 'string' && title) manifest.title = title;
    manifest.project = manifest.project || {};
    manifest.directories = targets.map((target, index) => ({
        index: index,
        name: target.name,
        isStage: Boolean(target.isStage),
        dir: dirs[index],
        costumeDir: '造型',
        blocksFile: '积木/blocks.xml',
        soundDir: '声音',
        codeDir: '代码'
    }));

    const baseTargetsTable = split.tables['tables/targets.json'];
    const rj3TargetsTable = Object.assign({}, baseTargetsTable, {
        items: baseTargetsTable.items.map((item, index) => {
            const target = targets[index] || {};
            const entity = Object.assign({}, target);
            delete entity.blocks;
            delete entity.comments;
            return Object.assign({}, item, {target: entity});
        })
    });

    const indexPath = name => `RJ-Index/${name}`;
    zip.file(indexPath('manifest.json'), JSON.stringify(manifest));
    zip.file(indexPath('targets.json'), JSON.stringify(rj3TargetsTable));
    zip.file(indexPath('backdrops.json'), JSON.stringify(backdrops));
    zip.file(indexPath('costumes.json'), JSON.stringify(split.tables['tables/costumes.json']));
    zip.file(indexPath('sounds.json'), JSON.stringify(split.tables['tables/sounds.json']));
    zip.file(indexPath('variables.json'), JSON.stringify(split.tables['tables/variables.json']));
    zip.file(indexPath('lists.json'), JSON.stringify(listsTable));
    zip.file(indexPath('monitors.json'), JSON.stringify(split.tables['tables/monitors.json']));

    targets.forEach((target, index) => {
        const dir = dirs[index];
        (Array.isArray(target.costumes) ? target.costumes : []).forEach(costume => {
            const name = md5extOf(costume, 'png');
            if (name && assetFiles.has(name)) {
                zip.file(`${dir}/造型/${name}`, assetFiles.get(name));
            }
        });
        (Array.isArray(target.sounds) ? target.sounds : []).forEach(sound => {
            const name = md5extOf(sound, 'wav');
            if (name && assetFiles.has(name)) {
                zip.file(`${dir}/声音/${name}`, assetFiles.get(name));
            }
        });
        zip.file(`${dir}/积木/blocks.xml`, sb3BlocksToXml(target.blocks || {}, target.comments || {}));
        zip.file(`${dir}/代码/meta.json`, JSON.stringify({
            ext: 'sb3',
            targetIndex: index,
            name: target.name,
            isStage: Boolean(target.isStage),
            note: '超级重构预留目录；可在该目录添加代码文件'
        }, null, 2));
    });

    return zip.generateAsync({
        type: 'blob',
        mimeType: 'application/octet-stream',
        compression: 'DEFLATE',
        compressionOptions: {level: 6}
    });
};

/**
 * 组装 .rj 容器。
 * @param {object} project 标准 sb3 项目对象
 * @param {Map<string, Uint8Array>} assets 素材
 * @param {string} [title] 项目标题
 * @returns {Promise<Blob>} 容器内容
 */
const toRjArchive = (project, assets, title) => (
    buildRemixFlatArchive(project, assets, title, FORMAT.RJ)
);

/**
 * 组装 .rj2（XML 积木）容器。
 * @param {object} project 标准 sb3 项目对象
 * @param {Map<string, Uint8Array>} assets 素材
 * @param {string} [title] 项目标题
 * @returns {Promise<Blob>} 容器内容
 */
const toRj2Archive = (project, assets, title) => (
    buildRemixFlatArchive(project, assets, title, FORMAT.RJ2)
);

/**
 * dataURL 转字节。缩略图是引擎截图，统一 PNG，但保留 jpg 的兼容分支。
 * @param {string} dataUrl 图片 dataURL
 * @returns {{bytes: Uint8Array, ext: string}|null} 结果
 */
const decodeDataUrl = dataUrl => {
    if (typeof dataUrl !== 'string') return null;
    const head = dataUrl.substring(0, dataUrl.indexOf(','));
    if (dataUrl.indexOf('data:image/') !== 0 || head.indexOf(';base64') === -1) return null;
    const ext = head.indexOf('image/jpeg') === -1 ? 'png' : 'jpg';
    try {
        const binary = atob(dataUrl.substring(dataUrl.indexOf(',') + 1));
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        return {bytes: bytes, ext: ext};
    } catch (e) {
        return null;
    }
};

const ILLEGAL_NAME_CHARS = '\\/:*?"<>|';

/**
 * 缩略图文件名：只去掉文件系统确实不接受的字符，中文名保留（用户解压后能认出来）。
 * @param {string} name 角色名
 * @param {string} fallback 兜底名
 * @returns {string} 文件名主体
 */
const thumbFileName = (name, fallback) => {
    const raw = String(name || '');
    let cleaned = '';
    for (let i = 0; i < raw.length; i++) {
        const ch = raw.charAt(i);
        if (raw.charCodeAt(i) < 32) continue;
        if (ILLEGAL_NAME_CHARS.indexOf(ch) !== -1) continue;
        cleaned += ch;
    }
    cleaned = cleaned.trim().slice(0, 48);
    return cleaned || fallback;
};

/**
 * 组装 .skye / .skye3d 容器。
 *
 * 结构与 sb3 完全一致（project.json + 素材平铺根目录），只多两样东西：
 *   sky.json          清单：magic / format / version / mode / thumbs 映射
 *   .thumbs/<名字>.png 每个 3D 角色一张缩略图
 *
 * 为什么不另起一套序列化：加载链、拖拽、背包、存档点全部复用 sb3，
 * 多出来的条目对读盘方是未知条目，scratch 解析器会忽略。
 * @param {object} project 标准 sb3 项目对象
 * @param {Map<string, Uint8Array>} assets 素材（key 为 zip 内原路径）
 * @param {object} options 选项
 * @param {string} options.format FORMAT.SKYE 或 FORMAT.SKYE3D
 * @param {string} [options.mode] 3D 项目的模式（pure / hybrid）
 * @param {Array<{targetId: string, name: string, dataUrl: string}>} [options.thumbnails] 缩略图
 * @returns {Promise<Blob>} 容器内容
 */
const toSkyeArchive = (project, assets, options) => {
    const opts = options || {};
    const format = opts.format;
    const zip = new JSZip();
    const clone = cloneJson(project);

    zip.file('project.json', JSON.stringify(clone));
    assets.forEach((bytes, path) => {
        if (baseName(path) === 'project.json') return;
        zip.file(baseName(path), bytes);
    });

    const thumbs = {};
    const thumbsByName = {};
    const thumbFiles = [];
    const modelThumbs = {};
    const modelThumbsByName = {};
    (opts.thumbnails || []).forEach((item, index) => {
        if (!item || !item.targetId) return;
        const decoded = decodeDataUrl(item.dataUrl);
        if (decoded) {
            const serial = String(index + 1).padStart(2, '0');
            const name = `${serial}-${thumbFileName(item.name, 'sprite')}.${decoded.ext}`;
            const path = `${THUMB_DIR}/${name}`;
            thumbFiles.push({path: path, bytes: decoded.bytes});
            thumbs[item.targetId] = path;
            // 角色 id 会在重新载入时重新生成，单靠 thumbs 的 id 键回灌不到新目标；
            // 名字在普通项目里足够稳定，另写一份按名字的映射给读盘兜底。
            if (item.name) thumbsByName[item.name] = path;
        }
        // 每个模型的缩略图单独放 .thumbs/models/，模型 id 存在 models[] 里、
        // 重载后不会变，所以用 targetId + modelId 就能精确回灌。
        const modelEntries = Array.isArray(item.models) ? item.models : [];
        modelEntries.forEach(modelEntry => {
            if (!modelEntry || !modelEntry.modelId) return;
            const modelImage = decodeDataUrl(modelEntry.dataUrl);
            if (!modelImage) return;
            const modelSerial = String(thumbFiles.length + 1).padStart(2, '0');
            const modelLabel = thumbFileName(modelEntry.modelName || 'model', 'model');
            const modelPath = `${THUMB_DIR}/models/${modelSerial}-${modelLabel}.${modelImage.ext}`;
            thumbFiles.push({path: modelPath, bytes: modelImage.bytes});
            if (!modelThumbs[item.targetId]) modelThumbs[item.targetId] = {};
            modelThumbs[item.targetId][modelEntry.modelId] = modelPath;
            if (item.name) {
                if (!modelThumbsByName[item.name]) modelThumbsByName[item.name] = {};
                modelThumbsByName[item.name][modelEntry.modelId] = modelPath;
            }
        });
    });

    if (thumbFiles.length) {
        // 显式写目录项，才能把“目录隐藏”位带进 ZIP；否则解压后只靠点号前缀。
        zip.file(`${THUMB_DIR}/`, null, {
            dir: true,
            dosPermissions: THUMB_DIR_DOS
        });
        thumbFiles.forEach(file => {
            zip.file(file.path, file.bytes, {
                dosPermissions: THUMB_FILE_DOS
            });
        });
    }

    const mode = opts.mode || (format === FORMAT.SKYE3D ?
        ((clone.sky3d && clone.sky3d.mode) || 'pure') : '');
    zip.file('sky.json', JSON.stringify({
        magic: SKY_MAGIC,
        format: format,
        version: 1,
        generator: 'SKYEditor',
        mode: mode,
        createdAt: new Date().toISOString(),
        // 目标 id -> 缩略图路径。读盘方不依赖它，纯给外部工具/日后自己用。
        thumbs: thumbs,
        // 名字 -> 缩略图路径；id 在重新载入后会变，名字用于回灌兜底。
        thumbsByName: thumbsByName,
        // 逐模型缩略图：targetId -> {modelId: 路径}；模型 id 在项目里持久化。
        modelThumbs: modelThumbs,
        modelThumbsByName: modelThumbsByName
    }));

    return zip.generateAsync({
        type: 'blob',
        mimeType: 'application/octet-stream',
        compression: 'DEFLATE',
        compressionOptions: {level: 6}
    });
};

/**
 * 把标准 sb3 容器转写成指定格式。
 * @param {Blob} sb3Blob scratch-vm 产出的标准 sb3 内容
 * @param {string} format FORMAT 中的取值（sb3 / star / rj / rj2 / rj3 / ocb / skye / skye3d）
 * @param {object} [options] 选项
 * @param {string} [options.title] 项目标题（RemixWarp 容器会写进清单）
 * @returns {Promise<Blob>} 目标格式内容；format 为 sb3 时原样返回
 */
const exportProjectArchive = (sb3Blob, format, options) => {
    if (!format || format === FORMAT.SB3) return Promise.resolve(sb3Blob);
    const isSky = format === FORMAT.SKYE || format === FORMAT.SKYE3D;
    const isRemix = format === FORMAT.RJ || format === FORMAT.RJ2 || format === FORMAT.RJ3;
    const supported = isSky || isRemix || format === FORMAT.STAR || format === FORMAT.OCB;
    if (!supported) {
        return Promise.reject(new Error(`Unsupported export format: ${format}`));
    }

    return loadSb3Archive(sb3Blob).then(zip => {
        const projectFile = zip.file('project.json');
        if (!projectFile) {
            return Promise.reject(new Error('project.json is missing in the sb3 archive.'));
        }

        return Promise.all([
            projectFile.async('string'),
            collectRawAssets(zip)
        ]).then(([text, assets]) => {
            const project = JSON.parse(text);
            const title = options && options.title;
            if (format === FORMAT.STAR) return toStarArchive(project, assets);
            if (format === FORMAT.OCB) {
                return toOcbArchive(project, assets, {
                    title: title,
                    mode: options && options.mode
                });
            }
            if (isSky) {
                return toSkyeArchive(project, assets, {
                    format: format,
                    mode: options && options.mode,
                    thumbnails: options && options.thumbnails
                });
            }
            if (format === FORMAT.RJ2) return toRj2Archive(project, assets, title);
            if (format === FORMAT.RJ3) return toRj3Archive(project, assets, title);
            return toRjArchive(project, assets, title);
        });
    });
};

export {
    STAR_MAGIC,
    STAR_KEY_MAP,
    THUMB_DIR,
    compressBlock,
    exportProjectArchive,
    splitProjectJSON,
    toRj2Archive,
    toRj3Archive,
    toRjArchive,
    toSkyeArchive,
    toStarArchive
};
