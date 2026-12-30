// SKYEditor：项目资源虚拟文件系统（测试版）—— 数据映射层
// 职责：把当前 VM 中真实的 target / 造型 / 声音资源，映射为文件树节点。
// 说明：本模块不写死任何资源名，全部从 vm.runtime.targets 实时读取，
//       以保证树内容与项目内实际资源一致。
//       图片类节点与角色节点会附带 thumbnail（dataURI），供视图层渲染缩略图；
//       缩略图按 assetId 缓存，重建树时不会重复编码。

// 节点附加字段说明：
//   size    —— 真实数据字节数，来自资源二进制或工程 JSON 文本，未知为 null
//   payload —— 该节点可下载内容的描述（type 决定下载方式），不可下载为 null
import {
    getActiveCostumeThumbnail,
    getAssetByteSize,
    getCostumeThumbnail,
    getResourceAssetId,
    getTextureThumbnail
} from './project-fs-assets.js';
import {is3dTarget} from '../../../lib/sky-space.js';
import {t as skyT} from '../../../Theme/sky-editor/lib/i18n.js';

const UNTITLED = '未命名项目';

// 固定目录的「真实路径」始终是英文；显示名由调用方按当前编辑器语言传入。
// 这样文件管理器可以显示「背景板 / 舞台 / 造型」，内部 id、地址栏英文输入、
// 导出 zip 目录和排序状态 key 都保持稳定英文。
const FOLDER_PATH_NAMES = Object.freeze({
    stage: 'stage',
    backdrops: 'backdrops',
    costumes: 'costumes',
    sounds: 'sounds',
    models: 'models',
    textures: 'textures'
});

const DEFAULT_TREE_LABELS = Object.freeze({
    stageBoard: '背景板',
    backdrops: '背景',
    costumes: '造型',
    sounds: '声音',
    models: '模型',
    textures: '贴图'
});

// 项目名清洗：去掉 .sb3 后缀，空值回退
const normalizeProjectName = projectTitle => {
    const raw = (projectTitle || '').trim();
    if (!raw) return UNTITLED;
    return raw.replace(/\.sb3$/i, '');
};

// 资源文件名 = 资源名 + 真实数据格式（若资源名已含同名后缀则不重复拼接）
const buildFileName = (resourceName, dataFormat) => {
    const name = (resourceName || '').trim() || skyT("未命名");
    const ext = (dataFormat || '').toLowerCase();
    if (!ext) return name;
    const lower = name.toLowerCase();
    if (lower.endsWith(`.${ext}`)) return name;
    return `${name}.${ext}`;
};

// 文件夹体系同时兼容两种存储：
// - 旧版 / 关闭「SKYEditor文件夹」：名称里带「文件夹名//资源名」；
// - 新版 / 打开：target.skyFolder / costume.skyFolder / sound.skyFolder。
const FOLDER_DIVIDER = '//';
const getFolderFromName = name => {
    if (typeof name !== 'string') return null;
    const index = name.indexOf(FOLDER_DIVIDER);
    if (index <= 0) return null;
    return name.substring(0, index);
};
const getNameWithoutFolder = name => {
    if (typeof name !== 'string') return '';
    const index = name.indexOf(FOLDER_DIVIDER);
    if (index <= 0) return name;
    return name.substring(index + FOLDER_DIVIDER.length);
};
const getFolderOfTarget = target => {
    if (!target) return null;
    if (typeof target.skyFolder === 'string' && target.skyFolder) return target.skyFolder;
    const name = (target.getName && target.getName()) ||
        (target.sprite && target.sprite.name) || '';
    return getFolderFromName(name);
};
const getFolderOfAsset = asset => {
    if (!asset) return null;
    if (typeof asset.skyFolder === 'string' && asset.skyFolder) return asset.skyFolder;
    return getFolderFromName(asset.name);
};
const getDisplayAssetName = asset => getNameWithoutFolder(asset && asset.name);
const getDisplayTargetName = (target, fallback) => {
    const name = (target && target.getName && target.getName()) ||
        (target && target.sprite && target.sprite.name) || fallback;
    return getNameWithoutFolder(name);
};
const getFolderPathSegment = folder => `__skyfolder__${encodeURIComponent(folder)}`;
const getFolderNodePath = (basePath, folder) => {
    const base = basePath.endsWith('/') ? basePath.slice(0, -1) : basePath;
    return `${base}/${getFolderPathSegment(folder)}`;
};
const getRegisteredFolders = (owner, key) => {
    if (!owner || !owner.skyFolders || !Array.isArray(owner.skyFolders[key])) return [];
    return owner.skyFolders[key].filter(folder => (
        typeof folder === 'string' && folder && folder.indexOf(FOLDER_DIVIDER) === -1
    ));
};

// 目录大小 = 其下所有资源的真实字节数合计（未载入的资源按 0 计入，
// 保证已可用部分的大小仍然可见，且数字始终为确定值、不会闪烁变化）
const sumChildSize = children => children.reduce((total, child) => (
    total + (typeof child.size === 'number' ? child.size : 0)
), 0);

const makeFolder = (path, name, children, options) => {
    const opts = options || {};
    return {
        id: path,
        name,
        kind: 'folder',
        // 固定目录的英文路径段；用户命名的角色目录不填，地址栏仍按显示名匹配。
        pathName: opts.pathName || null,
        // 资源目录类型：复制/粘贴和搜索统计依赖它，不依赖会被本地化的显示名。
        resourceKind: opts.resourceKind || null,
        thumbnail: opts.thumbnail || null,
        children,
        size: sumChildSize(children),
        payload: opts.payload || null
    };
};

const makeFile = (path, name, ext, options) => {
    const opts = options || {};
    return {
        id: path,
        name,
        kind: 'file',
        ext: (ext || '').toLowerCase(),
        thumbnail: opts.thumbnail || null,
        children: null,
        size: typeof opts.size === 'number' ? opts.size : null,
        payload: opts.payload || null
    };
};

// 资源文件节点的下载 / 编辑描述：assetId 用于运行时取回原始二进制，
// fileName 已是「资源名 + 真实 dataFormat」，下载时原样使用；
// targetId / assetIndex / assetType 让文件管理器能定位到 Paint 中的具体资源。
const buildAssetPayload = (runtime, resource, fileName, extra) => {
    const assetId = getResourceAssetId(runtime, resource);
    const inlineData = resource && typeof resource.data === 'string' && resource.data.indexOf('data:') === 0;
    // 默认贴图没有 assetId，但本身带 data URI；文件操作照样要能识别它。
    if (!assetId && !inlineData) return null;
    return Object.assign({
        type: 'asset',
        assetId: assetId || null,
        fileName,
        dataFormat: (resource.dataFormat || '').toLowerCase()
    }, extra || {});
};

const buildCostumeFile = (costume, index, basePath, runtime, target) => {
    const fileName = buildFileName(getDisplayAssetName(costume), costume.dataFormat);
    return makeFile(`${basePath}/${index}`, fileName, costume.dataFormat, {
        thumbnail: getCostumeThumbnail(runtime, costume),
        size: getAssetByteSize(runtime, costume),
        payload: buildAssetPayload(runtime, costume, fileName, {
            targetId: target ? target.id : null,
            assetIndex: index,
            assetType: 'costume',
            targetIsStage: !!(target && target.isStage)
        })
    });
};

// 造型列表 → 文件节点（背景 / 造型共用）：图片类带缩略图，音频类不带
const buildCostumeFiles = (costumes, basePath, runtime, target) => (
    (costumes || []).map((costume, index) => buildCostumeFile(costume, index, basePath, runtime, target))
);

// 声音列表 → 文件节点
const buildSoundFile = (sound, index, basePath, runtime, target) => {
    const fileName = buildFileName(getDisplayAssetName(sound), sound.dataFormat);
    return makeFile(`${basePath}/${index}`, fileName, sound.dataFormat, {
        size: getAssetByteSize(runtime, sound),
        payload: buildAssetPayload(runtime, sound, fileName, {
            targetId: target ? target.id : null,
            assetIndex: index,
            assetType: 'sound',
            targetIsStage: !!(target && target.isStage)
        })
    });
};
const buildSoundFiles = (sounds, basePath, runtime, target) => (
    (sounds || []).map((sound, index) => buildSoundFile(sound, index, basePath, runtime, target))
);

// 把资源按文件夹分组为文件树节点。空文件夹来自 skyFolders 清单，
// 因此没有子资源的文件夹也能在文件管理器里显示。
const buildGroupedAssetNodes = (assets, basePath, runtime, target, options) => {
    const opts = options || {};
    const getFolder = opts.getFolder || getFolderOfAsset;
    const buildFile = opts.buildFile;
    const registered = opts.registeredFolders || [];
    const resourceKind = opts.resourceKind || null;
    const nodes = [];
    const groups = new Map();

    (assets || []).forEach((asset, index) => {
        const folder = getFolder(asset);
        if (!folder) {
            nodes.push(buildFile(asset, index, basePath));
            return;
        }
        let group = groups.get(folder);
        if (!group) {
            group = {folder, items: []};
            groups.set(folder, group);
            nodes.push(group);
        }
        group.items.push({asset, index});
    });

    for (const folder of registered) {
        if (!groups.has(folder)) {
            const group = {folder, items: []};
            groups.set(folder, group);
            nodes.push(group);
        }
    }

    return nodes.map(node => {
        if (!node || !Array.isArray(node.items)) return node;
        const folderPath = getFolderNodePath(basePath, node.folder);
        const children = node.items.map(item => buildFile(item.asset, item.index, folderPath));
        return makeFolder(folderPath, node.folder, children, {
            resourceKind,
            payload: {
                type: 'assetFolder',
                folder: node.folder,
                targetId: target ? target.id : null
            }
        });
    });
};

// 3D 模型清单 → 文件节点。模型本体是内嵌的 data URI（不占 storage 资源），
// 文件树显示名字与大小，节点自己带 payload，可以直接单独下载。
const modelByteSize = model => {
    if (!model || typeof model.data !== 'string' || !model.data) return null;
    const comma = model.data.indexOf(',');
    if (model.data.indexOf('data:') === 0 && comma !== -1) {
        // base64 载荷：4 个字符约等于 3 字节
        return Math.floor((model.data.length - comma - 1) * 3 / 4);
    }
    return model.data.length;
};

const buildModelFiles = (models, basePath, target) => (models || []).map((model, index) => {
    const type = (model.type || 'gltf').toLowerCase();
    const data = model.data || '';
    // GLB 与 glTF 都存成 type=gltf，靠 data URI 的 MIME 区分文件后缀
    const isGlb = type === 'glb' || data.indexOf('data:application/octet-stream') === 0 ||
        data.indexOf('gltf-binary') !== -1;
    const ext = isGlb ? 'glb' : (type === 'gltf' ? 'gltf' : type);
    const fileName = buildFileName(model.name || skyT("模型{p0}", {p0: index + 1}), ext);
    const currentId = target && target.sky3d && target.sky3d.modelId;
    const isCurrent = currentId ? model.id === currentId : index === 0;
    const thumbnail = (target && target.modelThumbnails && model.id && target.modelThumbnails[model.id]) ||
        (isCurrent ? target && target.thumbnail : null) || null;
    return makeFile(`${basePath}/${index}`, fileName, ext, {
        thumbnail,
        size: modelByteSize(model),
        payload: {
            type: 'model',
            targetId: target ? target.id : null,
            modelIndex: index,
            fileName
        }
    });
});

// 3D 贴图清单 → 文件节点。贴图条目只记 assetId，二进制还在 storage 里，
// 所以可以直接复用造型那套 asset 下载描述。
const buildTextureFiles = (textures, basePath, runtime, target) => (textures || []).map((texture, index) => {
    const dataFormat = texture.dataFormat || (texture.md5ext ? texture.md5ext.split('.').pop() : 'png');
    const fileName = buildFileName(texture.name || skyT("贴图{p0}", {p0: index + 1}), dataFormat);
    return makeFile(`${basePath}/${index}`, fileName, dataFormat, {
        thumbnail: getTextureThumbnail(runtime, texture),
        size: getAssetByteSize(runtime, texture),
        payload: buildAssetPayload(runtime, texture, fileName, {
            targetId: target ? target.id : null,
            assetIndex: index,
            assetType: 'texture',
            targetIsStage: false
        })
    });
});

// 工程 JSON 文本的真实字节数：项目 .js 节点的大小即序列化后的工程 JSON 大小
// （仅结构，不含资源二进制；资源二进制大小由造型/声音节点各自承担）
const measureProjectJson = vm => {
    try {
        if (!vm || typeof vm.toJSON !== 'function') return null;
        const projectJson = vm.toJSON();
        if (typeof projectJson !== 'string') return null;
        if (typeof TextEncoder !== 'undefined') {
            return new TextEncoder().encode(projectJson).length;
        }
        return projectJson.length;
    } catch (e) {
        return null;
    }
};

// 单个角色节点：角色本身在文件树里是 .sprite3 文件，下面挂造型/声音目录。
const buildSpriteNode = (target, spriteIndex, basePath, runtime, treeLabels) => {
    const sprite = target.sprite || {};
    const spriteName = getDisplayTargetName(target, skyT("角色{p0}", {p0: spriteIndex + 1}));
    const parentPath = basePath === '/' ? '' : basePath;
    const spritePath = `${parentPath}/${spriteIndex}`;
    const spriteFileName = `${spriteName}.sprite3`;
    const is3d = is3dTarget(target, runtime);
    const assetFolders = is3d ? [
        makeFolder(`${spritePath}/${FOLDER_PATH_NAMES.models}`, treeLabels.models,
            buildModelFiles(target.models, `${spritePath}/${FOLDER_PATH_NAMES.models}`, target), {
                pathName: FOLDER_PATH_NAMES.models,
                resourceKind: 'model',
                payload: {type: 'folder', targetId: target.id}
            }),
        makeFolder(`${spritePath}/${FOLDER_PATH_NAMES.textures}`, treeLabels.textures,
            buildTextureFiles(target.textures, `${spritePath}/${FOLDER_PATH_NAMES.textures}`, runtime, target), {
                pathName: FOLDER_PATH_NAMES.textures,
                resourceKind: 'texture',
                payload: {type: 'folder', targetId: target.id}
            })
    ] : [
        makeFolder(`${spritePath}/${FOLDER_PATH_NAMES.costumes}`, treeLabels.costumes,
            buildGroupedAssetNodes(
                sprite.costumes,
                `${spritePath}/${FOLDER_PATH_NAMES.costumes}`,
                runtime,
                target,
                {
                    registeredFolders: getRegisteredFolders(target, 'costumes'),
                    resourceKind: 'costume',
                    buildFile: (asset, index, path) => buildCostumeFile(asset, index, path, runtime, target)
                }
            ), {
                pathName: FOLDER_PATH_NAMES.costumes,
                resourceKind: 'costume',
                payload: {type: 'folder', targetId: target.id}
            })
    ];
    return makeFolder(spritePath, spriteFileName, [
        ...assetFolders,
        makeFolder(`${spritePath}/${FOLDER_PATH_NAMES.sounds}`, treeLabels.sounds,
            buildGroupedAssetNodes(
                sprite.sounds,
                `${spritePath}/${FOLDER_PATH_NAMES.sounds}`,
                runtime,
                target,
                {
                    registeredFolders: getRegisteredFolders(target, 'sounds'),
                    resourceKind: 'sound',
                    buildFile: (asset, index, path) => buildSoundFile(asset, index, path, runtime, target)
                }
            ), {
                pathName: FOLDER_PATH_NAMES.sounds,
                resourceKind: 'sound',
                payload: {type: 'folder', targetId: target.id}
            })
    ], {
        thumbnail: is3d ? (target.thumbnail || null) : getActiveCostumeThumbnail(runtime, target),
        payload: {
            type: 'sprite3',
            targetId: target.id,
            fileName: spriteFileName
        }
    });
};

// 角色区文件夹树：先按角色区顺序放顶层角色，再放文件夹；
// 文件夹下的角色保留各自 runtime 顺序。空文件夹在最后补出。
const buildSpriteNodes = (sprites, runtime, treeLabels) => {
    const nodes = [];
    const groups = new Map();
    const registered = getRegisteredFolders(
        runtime.getTargetForStage && runtime.getTargetForStage(),
        'sprites'
    );
    sprites.forEach((target, spriteIndex) => {
        const folder = getFolderOfTarget(target);
        if (!folder) {
            nodes.push(buildSpriteNode(target, spriteIndex, '/', runtime, treeLabels));
            return;
        }
        let group = groups.get(folder);
        if (!group) {
            group = {folder, items: []};
            groups.set(folder, group);
            nodes.push(group);
        }
        group.items.push({target, spriteIndex});
    });
    for (const folder of registered) {
        if (!groups.has(folder)) {
            const group = {folder, items: []};
            groups.set(folder, group);
            nodes.push(group);
        }
    }
    return nodes.map(node => {
        if (!node || !Array.isArray(node.items)) return node;
        const folderPath = getFolderNodePath('/', node.folder);
        const children = node.items.map(item => (
            buildSpriteNode(item.target, item.spriteIndex, folderPath, runtime, treeLabels)
        ));
        return makeFolder(folderPath, node.folder, children, {
            payload: {type: 'spriteFolder', folder: node.folder}
        });
    });
};

/**
 * 构建项目资源文件树
 * 结构（与需求图一致）：
 *   项目名/
 *     项目名.js
 *     背景板/
 *       背景/*.svg
 *       声音/*.wav
 *     角色名.sprite3/
 *       造型/*.svg
 *       声音/*.wav
 * @param {object} vm - scratch-vm 实例
 * @param {string} projectTitle - redux 中的项目标题
 * @param {object} [labels] - 当前编辑器语言下的固定目录显示名
 * @returns {object|null} 根节点（vm 不可用时返回 null）
 */
const buildProjectFileTree = (vm, projectTitle, labels) => {
    if (!vm || !vm.runtime) return null;
    const treeLabels = Object.assign({}, DEFAULT_TREE_LABELS, labels || {});
    const runtime = vm.runtime;
    const targets = Array.isArray(runtime.targets) ? runtime.targets : [];
    const stage = targets.find(target => target && target.isStage) || null;
    const sprites = targets.filter(target => target && !target.isStage && target.isOriginal);

    const projectName = normalizeProjectName(projectTitle);
    const rootId = '/';

    // 工程 JSON 只测量一次，供项目 .js 节点使用
    const projectJsonSize = measureProjectJson(vm);
    const projectFileName = `${projectName}.js`;

    const children = [
        makeFile(`${rootId}${projectFileName}`, projectFileName, 'js', {
            size: projectJsonSize,
            payload: {type: 'project', fileName: projectFileName}
        })
    ];

    // 舞台节点：始终存在（编辑器中舞台恒存在），资源为空时给出空目录提示
    if (stage) {
        const stageSprite = stage.sprite || {};
        const stagePath = `${rootId}${FOLDER_PATH_NAMES.stage}`;
        children.push(makeFolder(stagePath, treeLabels.stageBoard, [
            makeFolder(`${stagePath}/${FOLDER_PATH_NAMES.backdrops}`, treeLabels.backdrops,
                buildGroupedAssetNodes(
                    stageSprite.costumes,
                    `${stagePath}/${FOLDER_PATH_NAMES.backdrops}`,
                    runtime,
                    stage,
                    {
                        registeredFolders: getRegisteredFolders(stage, 'costumes'),
                        resourceKind: 'costume',
                        buildFile: (asset, index, path) => buildCostumeFile(asset, index, path, runtime, stage)
                    }
                ), {
                    pathName: FOLDER_PATH_NAMES.backdrops,
                    resourceKind: 'costume',
                    payload: {type: 'folder', targetId: stage.id}
                }),
            makeFolder(`${stagePath}/${FOLDER_PATH_NAMES.sounds}`, treeLabels.sounds,
                buildGroupedAssetNodes(
                    stageSprite.sounds,
                    `${stagePath}/${FOLDER_PATH_NAMES.sounds}`,
                    runtime,
                    stage,
                    {
                        registeredFolders: getRegisteredFolders(stage, 'sounds'),
                        resourceKind: 'sound',
                        buildFile: (asset, index, path) => buildSoundFile(asset, index, path, runtime, stage)
                    }
                ), {
                    pathName: FOLDER_PATH_NAMES.sounds,
                    resourceKind: 'sound',
                    payload: {type: 'folder', targetId: stage.id}
                })
        ], {
            pathName: FOLDER_PATH_NAMES.stage,
            payload: {type: 'stage', targetId: stage.id}
        }));
    }

    // 角色节点：按角色区顺序（runtime.targets 中非舞台项的顺序）展开；
    // 角色区文件夹也在根目录下显示，文件管理器与角色区保持同一套层级。
    children.push(...buildSpriteNodes(sprites, runtime, treeLabels));

    return makeFolder(rootId, projectName, children);
};

// 从 target id 反推文件树目录 id。舞台是 /stage；普通角色按角色区文件夹
// 与 runtime.targets 顺序生成 /__skyfolder__<name>/<index> 或 /<index>。
const getTargetNodeId = (vm, targetId) => {
    if (!vm || !vm.runtime || !targetId) return null;
    const targets = Array.isArray(vm.runtime.targets) ? vm.runtime.targets : [];
    const stage = targets.find(target => target && target.isStage);
    if (stage && stage.id === targetId) return `/${FOLDER_PATH_NAMES.stage}`;
    const sprites = targets.filter(target => target && !target.isStage && target.isOriginal);
    const index = sprites.findIndex(target => target.id === targetId);
    if (index === -1) return null;
    const target = sprites[index];
    const folder = getFolderOfTarget(target);
    return folder ? `/${getFolderPathSegment(folder)}/${index}` : `/${index}`;
};

// 资源文件的节点 id；assetType 为 costume / sound，stage 的造型目录使用
// backdrops，普通角色使用 costumes。右键「在文件管理器中打开」用它定位。
const getProjectFsNodeId = (vm, targetId, assetType, assetIndex) => {
    const targetNodeId = getTargetNodeId(vm, targetId);
    if (!targetNodeId) return null;
    if (!assetType) return targetNodeId;
    if (!Number.isInteger(assetIndex) || assetIndex < 0) return null;
    const target = vm.runtime && typeof vm.runtime.getTargetById === 'function' ?
        vm.runtime.getTargetById(targetId) :
        null;
    if (!target) return null;
    let folder = null;
    let asset = null;
    if (assetType === 'costume') {
        folder = target.isStage ? FOLDER_PATH_NAMES.backdrops : FOLDER_PATH_NAMES.costumes;
        asset = target.sprite && target.sprite.costumes && target.sprite.costumes[assetIndex];
    } else if (assetType === 'sound') {
        folder = FOLDER_PATH_NAMES.sounds;
        asset = target.sprite && target.sprite.sounds && target.sprite.sounds[assetIndex];
    } else if (assetType === 'model') {
        folder = FOLDER_PATH_NAMES.models;
    } else if (assetType === 'texture') {
        folder = FOLDER_PATH_NAMES.textures;
    }
    if (!folder) return targetNodeId;
    const assetFolder = getFolderOfAsset(asset);
    if (assetFolder) {
        return `${targetNodeId}/${folder}/${getFolderPathSegment(assetFolder)}/${assetIndex}`;
    }
    return `${targetNodeId}/${folder}/${assetIndex}`;
};

export {
    buildProjectFileTree,
    FOLDER_PATH_NAMES,
    getProjectFsNodeId,
    getTargetNodeId,
    normalizeProjectName
};
