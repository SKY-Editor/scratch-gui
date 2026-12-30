// SKYEditor：Terminal 工作区适配层
// 职责：把编辑器当前作品（与文件管理器共用 buildProjectFileTree）映射成终端可用的
//       /workspace 虚拟工作区，并在终端修改文件后把改动同步回当前作品。
// 说明：这里的目录结构与文件管理器「工作区」保持一致：
//       workspace/<项目名>/<项目名>.js、背景板、角色.sprite3 ...
//       后续做全局资源管理器时可以直接复用本模块的路径 / 同步语义。

import {buildProjectFileTree} from '../../components/gui/project-fs/project-fs-tree.js';
import {getFileData} from '../../components/gui/project-fs/project-fs-download.js';
import {cacheRuntimeAssets} from '../../components/gui/project-fs/project-fs-assets.js';

const WORKSPACE_ROOT = '/workspace';

const TEXT_EXTENSIONS = new Set([
    'svg', 'js', 'json', 'txt', 'md', 'csv', 'xml', 'html', 'htm', 'css',
    'gltf', 'obj', 'stl', 'mtl', 'frag', 'vert', 'glsl', 'in', 'out'
]);

const FIXED_PATH_KINDS = {
    backdrops: 'costume',
    costumes: 'costume',
    sounds: 'sound',
    models: 'model',
    textures: 'texture'
};

const MODEL_MIME = {
    glb: 'model/gltf-binary',
    gltf: 'model/gltf+json',
    obj: 'text/plain',
    stl: 'model/stl',
    fbx: 'application/octet-stream'
};

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8');

const getExtFromPath = path => {
    const name = String(path || '');
    const slash = name.lastIndexOf('/');
    const base = slash === -1 ? name : name.slice(slash + 1);
    const dot = base.lastIndexOf('.');
    return dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
};

const getStemFromPath = path => {
    const name = String(path || '');
    const slash = name.lastIndexOf('/');
    const base = slash === -1 ? name : name.slice(slash + 1);
    const dot = base.lastIndexOf('.');
    return dot > 0 ? base.slice(0, dot) : base;
};

const safeSegment = name => {
    const value = String(name == null ? '' : name).replace(/[\\/]/g, '_');
    return value || '未命名';
};

const dirnameOf = path => {
    const index = String(path || '').lastIndexOf('/');
    if (index <= 0) return '/';
    return path.slice(0, index);
};

const decodeText = value => {
    if (typeof value === 'string') return value;
    const bytes = fileValueToBytes(value);
    try {
        return textDecoder.decode(bytes);
    } catch (e) {
        return '';
    }
};

const copyBytes = value => {
    if (value instanceof Uint8Array) return value.slice();
    if (value instanceof ArrayBuffer) return new Uint8Array(value.slice(0));
    if (ArrayBuffer.isView(value)) {
        return new Uint8Array(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength));
    }
    return textEncoder.encode(String(value == null ? '' : value));
};

const fileValueToBytes = value => {
    if (typeof value === 'string') return textEncoder.encode(value);
    if (value instanceof Uint8Array) return value;
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    if (ArrayBuffer.isView(value)) {
        return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    }
    return textEncoder.encode(String(value == null ? '' : value));
};

const bytesEqual = (left, right) => {
    const a = fileValueToBytes(left);
    const b = fileValueToBytes(right);
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
        if (a[i] !== b[i]) return false;
    }
    return true;
};

const fileValuesEqual = (left, right) => (
    typeof left === 'string' && typeof right === 'string' ?
        left === right :
        bytesEqual(left, right)
);

const bytesToBase64 = bytes => {
    let binary = '';
    const chunk = 8192;
    for (let i = 0; i < bytes.length; i += chunk) {
        const slice = bytes.subarray(i, Math.min(bytes.length, i + chunk));
        let part = '';
        for (let j = 0; j < slice.length; j += 1) {
            part += String.fromCharCode(slice[j]);
        }
        binary += part;
    }
    try {
        return typeof btoa === 'function' ? btoa(binary) : '';
    } catch (e) {
        return '';
    }
};

const errorMessage = error => (error && error.message ? error.message : String(error));

const makeSnapshot = (vm, projectTitle) => {
    const snapshot = {
        files: {},
        dirs: [WORKSPACE_ROOT],
        nodeByPath: new Map(),
        projectName: '',
        projectPath: null,
        projectJsonPath: null,
        rootNode: null
    };
    if (!vm || !vm.runtime) return snapshot;

    let tree = null;
    try {
        tree = buildProjectFileTree(vm, projectTitle);
    } catch (e) {
        tree = null;
    }
    if (!tree) return snapshot;

    const projectName = safeSegment(tree.name);
    const projectPath = `${WORKSPACE_ROOT}/${projectName}`;
    snapshot.projectName = projectName;
    snapshot.projectPath = projectPath;
    snapshot.rootNode = tree;
    snapshot.dirs.push(projectPath);
    snapshot.nodeByPath.set(projectPath, tree);

    const walkFolder = (node, folderPath) => {
        const children = Array.isArray(node.children) ? node.children : [];
        for (let i = 0; i < children.length; i += 1) {
            const child = children[i];
            if (!child || !child.name) continue;
            const childPath = `${folderPath}/${safeSegment(child.name)}`;
            if (child.kind === 'folder') {
                snapshot.dirs.push(childPath);
                snapshot.nodeByPath.set(childPath, child);
                walkFolder(child, childPath);
                continue;
            }
            if (child.kind !== 'file') continue;
            snapshot.nodeByPath.set(childPath, child);
            if (child.payload && child.payload.type === 'project') {
                snapshot.projectJsonPath = childPath;
            }
            let data = null;
            try {
                data = getFileData(vm, child);
            } catch (e) {
                data = null;
            }
            const ext = (child.ext || getExtFromPath(childPath) || '').toLowerCase();
            if (data == null) {
                snapshot.files[childPath] = TEXT_EXTENSIONS.has(ext) ? '' : new Uint8Array(0);
            } else if (typeof data === 'string') {
                snapshot.files[childPath] = data;
            } else if (TEXT_EXTENSIONS.has(ext)) {
                snapshot.files[childPath] = decodeText(data);
            } else {
                snapshot.files[childPath] = copyBytes(data);
            }
        }
    };
    walkFolder(tree, projectPath);
    return snapshot;
};

const readWorkspaceFromFs = async fs => {
    const files = {};
    const dirs = [];
    const paths = typeof fs.getAllPaths === 'function' ? fs.getAllPaths() : [];
    for (let i = 0; i < paths.length; i += 1) {
        const path = paths[i];
        if (path !== WORKSPACE_ROOT && !path.startsWith(`${WORKSPACE_ROOT}/`)) continue;
        let stat = null;
        try {
            stat = await fs.stat(path);
        } catch (e) {
            stat = null;
        }
        if (!stat) continue;
        if (stat.isDirectory) {
            dirs.push(path);
            continue;
        }
        if (!stat.isFile) continue;
        let buffer = new Uint8Array(0);
        try {
            buffer = await fs.readFileBuffer(path);
        } catch (e) {
            buffer = new Uint8Array(0);
        }
        const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
        const ext = getExtFromPath(path);
        files[path] = TEXT_EXTENSIONS.has(ext) ? decodeText(bytes) : bytes.slice();
    }
    return {files, dirs};
};

const diffWorkspaceFiles = (beforeFiles, afterFiles) => {
    const added = [];
    const modified = [];
    const deleted = [];
    Object.keys(afterFiles).forEach(path => {
        if (!Object.prototype.hasOwnProperty.call(beforeFiles, path)) {
            added.push(path);
        } else if (!fileValuesEqual(beforeFiles[path], afterFiles[path])) {
            modified.push(path);
        }
    });
    Object.keys(beforeFiles).forEach(path => {
        if (!Object.prototype.hasOwnProperty.call(afterFiles, path)) deleted.push(path);
    });
    added.sort();
    modified.sort();
    deleted.sort();
    return {
        added,
        modified,
        deleted,
        hasChanges: added.length + modified.length + deleted.length > 0
    };
};

const formatPromptPath = cwd => {
    const value = String(cwd || WORKSPACE_ROOT);
    if (value === WORKSPACE_ROOT || value === `${WORKSPACE_ROOT}/`) return 'workspace/';
    if (value.startsWith(`${WORKSPACE_ROOT}/`)) {
        const rest = value.slice(WORKSPACE_ROOT.length + 1).replace(/\/+$/, '');
        return rest ? `workspace/${rest}/` : 'workspace/';
    }
    return `${value.replace(/\/+$/, '')}/`;
};

const promptLabel = cwd => `${formatPromptPath(cwd)}>`;

// ---------------------------------------------------------------------------
// 终端改动 → 当前作品（与文件管理器共用同一份 VM 数据）
// ---------------------------------------------------------------------------

const findSerializedTarget = (project, runtime, targetId) => {
    const target = runtime && typeof runtime.getTargetById === 'function' ?
        runtime.getTargetById(targetId) :
        null;
    if (!target) return null;
    const targets = Array.isArray(project.targets) ? project.targets : [];
    if (target.isStage) return targets.find(item => item && item.isStage) || null;
    const ordered = (runtime.targets || []).filter(item => (
        item && !item.isStage && item.isOriginal !== false
    ));
    const index = ordered.findIndex(item => item.id === targetId);
    const sprites = targets.filter(item => item && !item.isStage);
    const candidate = index >= 0 ? sprites[index] : null;
    const name = (target.getName && target.getName()) ||
        (target.sprite && target.sprite.name) || '';
    if (candidate && candidate.name === name) return candidate;
    return sprites.find(item => item && item.name === name) || null;
};

// 从资源文件路径向上找所属固定资源目录（背景/造型/声音/模型/贴图）。
// 同时记录中间的用户文件夹名，供 mv 到子文件夹 / 新建资源时写回 skyFolder。
const getResourceContext = (path, nodeByPath) => {
    let dir = dirnameOf(path);
    const folderSegments = [];
    while (dir && dir.length >= WORKSPACE_ROOT.length) {
        const node = nodeByPath.get(dir);
        if (node && node.kind === 'folder' && node.pathName) {
            const kind = node.resourceKind || FIXED_PATH_KINDS[node.pathName] || null;
            if (!kind) return null;
            return {
                targetId: node.payload && node.payload.targetId,
                resourceKind: kind,
                baseDir: dir,
                folderName: folderSegments.slice().reverse().join('/'),
                fixedPathName: node.pathName
            };
        }
        folderSegments.push(dir.slice(dir.lastIndexOf('/') + 1));
        if (dir === WORKSPACE_ROOT) break;
        dir = dirnameOf(dir);
    }
    return null;
};

const getResourceKindOfNode = node => {
    const payload = node && node.payload;
    if (!payload) return null;
    if (payload.type === 'model') return 'model';
    if (payload.type === 'asset' && payload.assetType) return payload.assetType;
    return null;
};

const getResourceIndex = payload => (
    payload && payload.type === 'model' ? payload.modelIndex : payload && payload.assetIndex
);

const getResourceList = (targetJson, kind) => {
    if (!targetJson) return null;
    if (kind === 'costume') {
        if (!Array.isArray(targetJson.costumes)) targetJson.costumes = [];
        return targetJson.costumes;
    }
    if (kind === 'sound') {
        if (!Array.isArray(targetJson.sounds)) targetJson.sounds = [];
        return targetJson.sounds;
    }
    if (kind === 'model') {
        if (!Array.isArray(targetJson.models)) targetJson.models = [];
        return targetJson.models;
    }
    if (kind === 'texture') {
        if (!Array.isArray(targetJson.textures)) targetJson.textures = [];
        return targetJson.textures;
    }
    return null;
};

const makeResourceId = prefix => (
    `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
);

const storeAsset = (storage, assetType, dataFormat, bytes) => {
    const asset = storage.createAsset(assetType, dataFormat, bytes, null, true);
    const helper = storage.builtinHelper;
    if (helper && typeof helper._store === 'function') {
        helper._store(asset.assetType, asset.dataFormat, asset.data, asset.assetId);
    }
    return asset;
};

const buildAssetForFile = (runtime, kind, ext, bytes, warnings, label) => {
    const storage = runtime && runtime.storage;
    if (!storage || !storage.AssetType) {
        warnings.push('当前编辑器缺少资源存储，无法写入「{p0}」'.replace('{p0}', label));
        return null;
    }
    const format = (ext || '').toLowerCase();
    if (kind === 'costume') {
        if (format === 'svg') {
            return storeAsset(storage, storage.AssetType.ImageVector, format, bytes);
        }
        if (['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp'].indexOf(format) !== -1) {
            return storeAsset(storage, storage.AssetType.ImageBitmap, format, bytes);
        }
        warnings.push('「{p0}」不是支持的图片格式，未同步为造型'.replace('{p0}', label));
        return null;
    }
    if (kind === 'sound') {
        if (!format) {
            warnings.push('「{p0}」缺少音频扩展名，未同步为声音'.replace('{p0}', label));
            return null;
        }
        return storeAsset(storage, storage.AssetType.Sound, format, bytes);
    }
    if (kind === 'texture') {
        if (!format) {
            warnings.push('「{p0}」缺少图片扩展名，未同步为贴图'.replace('{p0}', label));
            return null;
        }
        return storeAsset(storage, storage.AssetType.ImageBitmap, format, bytes);
    }
    return null;
};

const applyFolderToEntry = (entry, folderName) => {
    if (!entry) return;
    if (folderName) {
        entry.skyFolder = folderName;
    } else if (Object.prototype.hasOwnProperty.call(entry, 'skyFolder')) {
        delete entry.skyFolder;
    }
};

const addResourceEntry = (runtime, targetJson, ctx, path, bytes, warnings) => {
    const kind = ctx.resourceKind;
    const ext = getExtFromPath(path);
    const name = getStemFromPath(path);
    const list = getResourceList(targetJson, kind);
    if (!list) return false;

    if (kind === 'model') {
        const mime = MODEL_MIME[ext] || 'application/octet-stream';
        const base64 = bytesToBase64(bytes);
        if (!base64) {
            warnings.push('模型「{p0}」编码失败，未同步'.replace('{p0}', name));
            return false;
        }
        const entry = {
            id: makeResourceId('model'),
            name,
            type: ext === 'glb' ? 'glb' : (ext === 'gltf' ? 'gltf' : (ext || 'gltf')),
            data: `data:${mime};base64,${base64}`
        };
        list.push(entry);
        return true;
    }

    const asset = buildAssetForFile(runtime, kind, ext, bytes, warnings, name);
    if (!asset) return false;
    const md5ext = `${asset.assetId}.${asset.dataFormat}`;

    if (kind === 'costume') {
        const template = list[0] || null;
        const entry = {
            name,
            bitmapResolution: template && template.bitmapResolution ? template.bitmapResolution : 1,
            dataFormat: asset.dataFormat,
            assetId: asset.assetId,
            md5ext,
            rotationCenterX: template ? template.rotationCenterX : 0,
            rotationCenterY: template ? template.rotationCenterY : 0
        };
        applyFolderToEntry(entry, ctx.folderName);
        list.push(entry);
        return true;
    }
    if (kind === 'sound') {
        const template = list[0] || null;
        const entry = {
            name,
            assetId: asset.assetId,
            dataFormat: asset.dataFormat,
            format: template && template.format ? template.format : '',
            rate: template && template.rate ? template.rate : 44100,
            sampleCount: template && template.sampleCount ? template.sampleCount : 0,
            md5ext
        };
        applyFolderToEntry(entry, ctx.folderName);
        list.push(entry);
        return true;
    }
    if (kind === 'texture') {
        const template = list[0] || {};
        const entry = Object.assign({}, template, {
            id: makeResourceId('texture'),
            name,
            assetId: asset.assetId,
            dataFormat: asset.dataFormat,
            md5ext
        });
        delete entry.data;
        list.push(entry);
        return true;
    }
    return false;
};

const modifyResourceEntry = (runtime, entry, kind, path, bytes, warnings) => {
    if (!entry) return false;
    const ext = getExtFromPath(path) || (entry.dataFormat || '');
    if (kind === 'model') {
        const base64 = bytesToBase64(bytes);
        if (!base64) {
            warnings.push('模型「{p0}」编码失败，未同步'.replace('{p0}', entry.name || ''));
            return false;
        }
        const oldMime = /^data:([^;,]+)/.exec(String(entry.data || ''));
        const mime = MODEL_MIME[ext] || (oldMime && oldMime[1]) || 'application/octet-stream';
        entry.data = `data:${mime};base64,${base64}`;
        if (ext) entry.type = ext === 'glb' ? 'glb' : (ext === 'gltf' ? 'gltf' : ext);
        return true;
    }
    const asset = buildAssetForFile(runtime, kind, ext, bytes, warnings, entry.name || path);
    if (!asset) return false;
    entry.assetId = asset.assetId;
    entry.dataFormat = asset.dataFormat;
    entry.md5ext = `${asset.assetId}.${asset.dataFormat}`;
    if (kind === 'costume' && asset.dataFormat === 'svg') {
        entry.bitmapResolution = 1;
    }
    if (kind === 'texture') delete entry.data;
    return true;
};

const applyWorkspaceChanges = async (vm, before, after) => {
    const changes = diffWorkspaceFiles(before.files, after.files);
    const warnings = [];
    if (!changes.hasChanges) return {changed: false, warnings};
    const isProjectJsonPath = path => before.projectJsonPath && path === before.projectJsonPath;
    const projectJsonTouched = changes.added.some(isProjectJsonPath) ||
        changes.modified.some(isProjectJsonPath) ||
        changes.deleted.some(isProjectJsonPath);

    if (!vm || !vm.runtime) {
        return {changed: true, warnings, noProject: true};
    }

    const runtime = vm.runtime;

    // 1) 直接编辑了工程 .js：和文件管理器「编辑代码」保持同一套行为。
    if (projectJsonTouched) {
        if (changes.deleted.some(isProjectJsonPath)) {
            throw new Error('不能删除当前作品的项目文件');
        }
        const text = decodeText(after.files[before.projectJsonPath]);
        let parsed = null;
        try {
            parsed = JSON.parse(text);
        } catch (e) {
            throw new Error(`项目 JSON 解析失败：${errorMessage(e)}`);
        }
        if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.targets)) {
            throw new Error('项目 JSON 缺少 targets 数组，无法加载');
        }
        try {
            cacheRuntimeAssets(runtime);
            await vm.loadProject(text);
        } catch (e) {
            throw new Error(`项目 JSON 加载失败：${errorMessage(e)}`);
        }
        const otherFiles = changes.added.concat(changes.modified, changes.deleted)
            .filter(path => !isProjectJsonPath(path));
        if (otherFiles.length > 0) {
            warnings.push('项目文件已重新加载；同一命令中的其他文件改动未同步。');
        }
        return {changed: true, warnings};
    }

    let project = null;
    try {
        project = JSON.parse(vm.toJSON());
    } catch (e) {
        throw new Error(`无法读取当前项目结构：${errorMessage(e)}`);
    }
    cacheRuntimeAssets(runtime);

    const oldNodes = before.nodeByPath;
    const serializedTargets = Array.isArray(project.targets) ? project.targets : [];
    const targetFor = targetId => findSerializedTarget(project, runtime, targetId);
    let changed = false;

    // 1) 修改已有资源文件：改写 md5ext / assetId 或模型 data URI。
    for (let i = 0; i < changes.modified.length; i += 1) {
        const path = changes.modified[i];
        const node = oldNodes.get(path);
        const payload = node && node.payload;
        if (!payload || !payload.targetId) continue;
        const kind = getResourceKindOfNode(node);
        if (!kind) continue;
        const targetJson = targetFor(payload.targetId);
        const list = getResourceList(targetJson, kind);
        const index = getResourceIndex(payload);
        if (!list || typeof index !== 'number' || !list[index]) continue;
        const bytes = fileValueToBytes(after.files[path]);
        if (modifyResourceEntry(runtime, list[index], kind, path, bytes, warnings)) {
            changed = true;
        }
    }

    // 2) 删除 / 新增配对：内容相同且同属一类资源时按重命名 / 移动处理。
    const deletedInfo = changes.deleted
        .filter(path => !isProjectJsonPath(path))
        .map(path => ({
            path,
            node: oldNodes.get(path),
            kind: getResourceKindOfNode(oldNodes.get(path)),
            bytes: before.files[path] ? fileValueToBytes(before.files[path]) : new Uint8Array(0),
            used: false
        }));
    const pendingAdds = [];

    for (let i = 0; i < changes.added.length; i += 1) {
        const path = changes.added[i];
        const afterBytes = fileValueToBytes(after.files[path]);
        const newCtx = getResourceContext(path, oldNodes);
        let renamed = false;
        if (newCtx && newCtx.targetId) {
            for (let j = 0; j < deletedInfo.length; j += 1) {
                const candidate = deletedInfo[j];
                if (candidate.used || !candidate.node || candidate.kind !== newCtx.resourceKind) continue;
                const payload = candidate.node.payload;
                if (!payload || payload.targetId !== newCtx.targetId) continue;
                if (!bytesEqual(candidate.bytes, afterBytes)) continue;
                const targetJson = targetFor(payload.targetId);
                const list = getResourceList(targetJson, candidate.kind);
                const index = getResourceIndex(payload);
                const entry = list && typeof index === 'number' ? list[index] : null;
                if (!entry) continue;
                entry.name = getStemFromPath(path);
                if (candidate.kind === 'costume' || candidate.kind === 'sound') {
                    applyFolderToEntry(entry, newCtx.folderName);
                }
                candidate.used = true;
                renamed = true;
                changed = true;
                break;
            }
        }
        if (!renamed) pendingAdds.push({path, bytes: afterBytes, ctx: newCtx});
    }

    // 3) 真正的删除：按列表索引从大到小 splice，避免前面的删除让后面的索引错位。
    const deleteGroups = new Map();
    deletedInfo.forEach(item => {
        if (item.used) return;
        const payload = item.node && item.node.payload;
        if (!payload || !payload.targetId || !item.kind) return;
        const index = getResourceIndex(payload);
        if (typeof index !== 'number') return;
        const key = `${payload.targetId}:${item.kind}`;
        if (!deleteGroups.has(key)) {
            deleteGroups.set(key, {targetId: payload.targetId, kind: item.kind, indices: [], names: []});
        }
        const group = deleteGroups.get(key);
        group.indices.push(index);
        group.names.push(item.node.name || item.path.slice(item.path.lastIndexOf('/') + 1));
    });
    deleteGroups.forEach(group => {
        const targetJson = targetFor(group.targetId);
        const list = getResourceList(targetJson, group.kind);
        if (!list) return;
        const unique = Array.from(new Set(group.indices)).sort((a, b) => b - a);
        unique.forEach(index => {
            if (index < 0 || index >= list.length) return;
            if (group.kind === 'costume' && list.length <= 1) {
                warnings.push('角色至少需要保留一个造型，未删除「{p0}」'.replace('{p0}', group.names[unique.indexOf(index)] || ''));
                return;
            }
            const removed = list.splice(index, 1)[0];
            changed = true;
            if (group.kind === 'model' && targetJson.sky3d && removed && targetJson.sky3d.modelId === removed.id) {
                targetJson.sky3d.modelId = list.length && list[0] ? list[0].id : null;
            }
            if (group.kind === 'texture' && targetJson.sky3d && removed &&
                targetJson.sky3d.textureId === removed.id) {
                targetJson.sky3d.textureId = list.length && list[0] ? list[0].id : null;
            }
        });
    });

    // 4) 新增资源文件（造型 / 声音 / 模型 / 贴图）。
    pendingAdds.forEach(item => {
        const ctx = item.ctx;
        if (!ctx || !ctx.targetId || !ctx.resourceKind) {
            warnings.push('「{p0}」不在作品资源树中，仅保留在终端工作区'.replace(
                '{p0}', item.path.slice(item.path.lastIndexOf('/') + 1)
            ));
            return;
        }
        const targetJson = targetFor(ctx.targetId);
        if (!targetJson) {
            warnings.push('找不到「{p0}」对应的角色，改动仅保留在终端工作区'.replace(
                '{p0}', item.path.slice(item.path.lastIndexOf('/') + 1)
            ));
            return;
        }
        if (addResourceEntry(runtime, targetJson, ctx, item.path, item.bytes, warnings)) {
            changed = true;
        }
    });

    if (!changed) {
        return {changed: false, warnings};
    }

    // currentCostume 越界时回退到第一个造型，避免 loadProject 时出现无效索引。
    serializedTargets.forEach(target => {
        if (!target || !Array.isArray(target.costumes) || target.costumes.length === 0) return;
        if (typeof target.currentCostume !== 'number' ||
            target.currentCostume < 0 ||
            target.currentCostume >= target.costumes.length) {
            target.currentCostume = 0;
        }
    });

    try {
        await vm.loadProject(JSON.stringify(project));
    } catch (e) {
        throw new Error(`同步到当前作品失败：${errorMessage(e)}`);
    }
    return {changed: true, warnings};
};

export {
    WORKSPACE_ROOT,
    applyWorkspaceChanges,
    makeSnapshot as buildWorkspaceSnapshot,
    diffWorkspaceFiles,
    readWorkspaceFromFs,
    formatPromptPath,
    promptLabel,
    safeSegment
};