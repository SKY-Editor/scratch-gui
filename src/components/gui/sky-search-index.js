// SKYEditor：统一搜索索引。
// 数据来源：
//   1) scratch-blocks 主工作区里的积木（当前角色）；
//   2) 项目虚拟文件树（与文件管理器共用 buildProjectFileTree，角色 / 造型 / 背景 / 声音 / 工程 .js 全部覆盖）；
//   3) 所有已打开项目的工程 .js（活动项目取当前 VM，后台项目取打开项目列表）；
//   4) 设置项静态索引（settings-window/settings-search-index.js）。
//
// 搜索范围：
//   全部 / 代码 / 角色 / 图片 / 音频 / 积木 / 设置 / 自定义
// 每个结果带 types，允许同时属于多个范围：
//   积木 → block
//   角色 → sprite + file
//   图片 → image + file
//   音频 → audio + file
//   工程代码 / 其他文件 → code/file + file
//   设置 → setting

import {buildProjectFileTree, normalizeProjectName} from './project-fs/project-fs-tree.js';
import {buildSettingsSearchIndex} from '../../Theme/sky-editor/components/settings-window/settings-search-index.js';
import {getOpenProjects} from '../../lib/sky-open-projects.js';
import LazyScratchBlocks from '../../lib/tw-lazy-scratch-blocks';

const MAX_RESULTS = 240;
const FALLBACK_COLOUR = '#4c97ff';

const IMAGE_EXTENSIONS = ['svg', 'png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp'];
const AUDIO_EXTENSIONS = ['wav', 'mp3', 'ogg', 'm4a', 'aac', 'flac'];

const KIND_ORDER = {
    sprite: 0,
    image: 1,
    audio: 2,
    code: 3,
    file: 4,
    setting: 5,
    block: 6
};

const KIND_LABELS = {
    sprite: '角色',
    image: '图片',
    audio: '音频',
    code: '代码',
    file: '文件',
    setting: '设置',
    block: '积木'
};

const SCOPES = [
    {id: 'all', label: '全部'},
    {id: 'code', label: '代码'},
    {id: 'sprites', label: '角色'},
    {id: 'images', label: '图片'},
    {id: 'audio', label: '音频'},
    {id: 'blocks', label: '积木'},
    {id: 'settings', label: '设置'},
    {id: 'custom', label: '自定义'}
];

const CUSTOM_TYPES = [
    {id: 'block', label: '积木'},
    {id: 'code', label: '代码'},
    {id: 'sprite', label: '角色'},
    {id: 'image', label: '图片'},
    {id: 'audio', label: '音频'},
    {id: 'setting', label: '设置'}
];

const SCOPE_TYPES = {
    code: ['code'],
    sprites: ['sprite'],
    images: ['image'],
    audio: ['audio'],
    blocks: ['block'],
    settings: ['setting']
};

const normalizeText = value => String(value || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

const makeItem = item => {
    const title = item.title || '';
    const path = item.path || '';
    const keywords = item.keywords || '';
    return Object.assign({}, item, {
        title,
        path,
        subtitle: item.subtitle || path,
        keywords,
        searchTitle: normalizeText(title),
        searchPath: normalizeText(path),
        haystack: normalizeText(`${title} ${path} ${keywords} ${item.extraSearch || ''}`)
    });
};

// ---------- 积木 ----------

const getBlockly = () => {
    try {
        return LazyScratchBlocks.isLoaded() ? LazyScratchBlocks.get() : null;
    } catch (e) {
        return null;
    }
};

const getWorkspace = () => {
    const Blockly = getBlockly();
    if (!Blockly || typeof Blockly.getMainWorkspace !== 'function') return null;
    try {
        return Blockly.getMainWorkspace() || null;
    } catch (e) {
        return null;
    }
};

const getBlockSvg = block => {
    if (!block) return null;
    if (typeof block.getSvgRoot === 'function') {
        const root = block.getSvgRoot();
        if (root) return root;
    }
    return block.svgGroup_ || null;
};

// 读取积木在画布上真实显示的文字：包含默认文案、下拉值、变量名、输入内容。
const readBlockText = block => {
    const svg = getBlockSvg(block);
    if (svg && typeof svg.querySelectorAll === 'function') {
        const nodes = svg.querySelectorAll('.blocklyText');
        const parts = [];
        for (let i = 0; i < nodes.length; i++) {
            const value = (nodes[i].textContent || '').replace(/\s+/g, ' ').trim();
            if (value) parts.push(value);
        }
        if (parts.length) return parts.join(' ');
    }
    try {
        if (typeof block.toString === 'function') {
            return String(block.toString()).replace(/\s+/g, ' ').trim();
        }
    } catch (e) {
        // 忽略未渲染积木的字符串化失败
    }
    return '';
};

const buildBlockItems = () => {
    const workspace = getWorkspace();
    if (!workspace || typeof workspace.getAllBlocks !== 'function') {
        return {items: [], ready: false};
    }
    let blocks = [];
    try {
        blocks = workspace.getAllBlocks(false) || [];
    } catch (e) {
        return {items: [], ready: false};
    }
    const items = [];
    for (let i = 0; i < blocks.length; i++) {
        const block = blocks[i];
        if (!block) continue;
        try {
            // shadow 积木只是输入框的占位，不单独出现在搜索结果里
            if (typeof block.isShadow === 'function' && block.isShadow()) continue;
        } catch (e) {
            // 忽略
        }
        const text = readBlockText(block);
        const type = block.type || '';
        if (!text && !type) continue;
        let colour = FALLBACK_COLOUR;
        try {
            if (typeof block.getColour === 'function') colour = block.getColour() || colour;
        } catch (e) {
            colour = FALLBACK_COLOUR;
        }
        items.push(makeItem({
            id: `block:${block.id}`,
            kind: 'block',
            types: ['block'],
            title: text || type,
            subtitle: '当前角色 · 积木',
            path: '当前角色的积木',
            keywords: `积木 代码 block ${type}`,
            extraSearch: type,
            colour,
            blockId: block.id,
            blockType: type
        }));
    }
    return {items, ready: true};
};

const revealBlock = blockId => {
    const workspace = getWorkspace();
    if (!workspace || typeof workspace.getBlockById !== 'function') return false;
    let block = null;
    try {
        block = workspace.getBlockById(blockId);
    } catch (e) {
        block = null;
    }
    if (!block) return false;
    try {
        if (typeof workspace.centerOnBlock === 'function') workspace.centerOnBlock(blockId, true);
    } catch (e) {
        // 居中失败不影响后续闪烁
    }
    const svg = getBlockSvg(block);
    if (svg && svg.classList) {
        svg.classList.remove('sky-spotlight-block-flash');
        if (typeof svg.getBoundingClientRect === 'function') svg.getBoundingClientRect();
        svg.classList.add('sky-spotlight-block-flash');
        window.setTimeout(() => svg.classList.remove('sky-spotlight-block-flash'), 2400);
    }
    return true;
};

// ---------- 项目文件 / 角色 ----------

const countFolderChildren = (node, resourceKind) => {
    const children = (node && node.children) || [];
    const folder = children.find(child => (
        child && (child.resourceKind === resourceKind || child.pathName === resourceKind)
    ));
    return folder && Array.isArray(folder.children) ? folder.children.length : 0;
};

const fileKind = node => {
    const ext = String(node.ext || '').toLowerCase();
    if (node.payload && node.payload.type === 'project') return {kind: 'code', types: ['code']};
    if (IMAGE_EXTENSIONS.indexOf(ext) !== -1) return {kind: 'image', types: ['image', 'file']};
    if (AUDIO_EXTENSIONS.indexOf(ext) !== -1) return {kind: 'audio', types: ['audio', 'file']};
    if (ext === 'js') return {kind: 'code', types: ['code']};
    return {kind: 'file', types: ['file']};
};

const buildProjectItems = (vm, projectTitle, projectId, labels) => {
    let root = null;
    try {
        root = buildProjectFileTree(vm, projectTitle, labels);
    } catch (e) {
        return [];
    }
    if (!root) return [];

    const items = [];
    const walk = (node, trail) => {
        if (!node) return;
        const nextTrail = trail.concat(node.name || '');
        const displayPath = nextTrail.slice(1).join(' / ') || node.name || '';

        if (node.kind === 'folder' && node.payload && node.payload.type === 'sprite3') {
            const costumeCount = countFolderChildren(node, 'costume');
            const soundCount = countFolderChildren(node, 'sound');
            const spriteName = String(node.name || '').replace(/\.sprite3$/i, '');
            items.push(makeItem({
                id: `sprite:${node.payload.targetId || displayPath}`,
                kind: 'sprite',
                types: ['sprite', 'file'],
                title: spriteName,
                subtitle: `角色 · ${costumeCount} 个造型 · ${soundCount} 个声音`,
                path: displayPath,
                keywords: '角色 sprite 角色文件夹',
                thumbnail: node.thumbnail,
                targetId: node.payload.targetId,
                nodeId: node.id
            }));
        }

        if (node.kind === 'file') {
            const info = fileKind(node);
            const isProjectCode = !!(node.payload && node.payload.type === 'project');
            const projectName = normalizeProjectName(projectTitle);
            items.push(makeItem({
                id: `file:${node.id}`,
                kind: info.kind,
                types: info.types,
                title: node.name,
                subtitle: isProjectCode ? `${projectName} · 项目代码` : displayPath,
                path: isProjectCode ? `${projectName} / ${node.name}` : displayPath,
                keywords: `${node.ext || ''} 文件 项目文件 ${isProjectCode ? '代码 js javascript' : ''}`,
                thumbnail: node.thumbnail,
                nodeId: node.id,
                projectId: isProjectCode ? projectId : undefined,
                projectTitle: isProjectCode ? projectName : undefined,
                targetId: node.payload && node.payload.targetId,
                assetIndex: node.payload && node.payload.assetIndex,
                assetType: node.payload && node.payload.assetType,
                fileName: node.name,
                ext: node.ext
            }));
        }

        const children = node.children || [];
        for (let i = 0; i < children.length; i++) walk(children[i], nextTrail);
    };
    walk(root, []);
    return items;
};

// 后台项目不会被装进当前 VM，不能走 buildProjectFileTree；但每个打开的项目标签
// 都有一份工程快照，其工程代码在文件树里的稳定路径就是 /<项目名>.js。
// 这里按打开项目列表补出这些代码项，确保「代码」范围覆盖所有项目标签。
const buildOpenProjectCodeItems = openProjects => {
    const projects = openProjects && Array.isArray(openProjects.projects) ?
        openProjects.projects : [];
    const activeId = openProjects && openProjects.activeProjectId;
    return projects
        .filter(project => project && project.id && project.id !== activeId)
        .map(project => {
            const projectName = normalizeProjectName(project.title);
            const fileName = `${projectName}.js`;
            return makeItem({
                id: `project-code:${project.id}`,
                kind: 'code',
                types: ['code'],
                title: fileName,
                subtitle: `${projectName} · 项目代码`,
                path: `${projectName} / ${fileName}`,
                keywords: `代码 项目代码 js javascript ${projectName}`,
                projectId: project.id,
                projectTitle: projectName,
                nodeId: `/${fileName}`,
                fileName,
                ext: 'js'
            });
        });
};

// ---------- 范围过滤与检索 ----------

const matchesScope = (item, scope, customTypes) => {
    if (scope === 'all') return true;
    if (scope === 'custom') {
        const selected = customTypes || [];
        for (let i = 0; i < item.types.length; i++) {
            if (selected.indexOf(item.types[i]) !== -1) return true;
        }
        return false;
    }
    const types = SCOPE_TYPES[scope];
    if (!types) return true;
    for (let i = 0; i < types.length; i++) {
        if (item.types.indexOf(types[i]) !== -1) return true;
    }
    return false;
};

const filterItemsByScope = (items, scope, customTypes) => (
    items.filter(item => matchesScope(item, scope, customTypes))
);

const countItemsByScope = (items, customTypes) => {
    const counts = {};
    SCOPES.forEach(scope => {
        counts[scope.id] = filterItemsByScope(items, scope.id, customTypes).length;
    });
    return counts;
};

const scoreItem = (item, tokens, needle) => {
    const haystack = item.haystack || normalizeText(`${item.title} ${item.path} ${item.keywords}`);
    const searchTitle = item.searchTitle || normalizeText(item.title);
    const searchPath = item.searchPath || normalizeText(item.path);
    for (let i = 0; i < tokens.length; i++) {
        if (haystack.indexOf(tokens[i]) === -1) return 0;
    }
    let score = 1;
    if (searchTitle === needle) {
        score = 12;
    } else if (searchTitle.indexOf(needle) === 0) {
        score = 10;
    } else if (searchTitle.indexOf(needle) !== -1) {
        score = 8;
    } else if (searchPath.indexOf(needle) !== -1) {
        score = 5;
    } else {
        score = 3;
    }
    // 短标题通常更接近用户想找的具体对象
    if (searchTitle.length <= 12) score += 1;
    return score;
};

const buildDefaultResults = items => {
    const perKind = {
        sprite: 4,
        image: 5,
        audio: 4,
        code: 4,
        file: 4,
        setting: 5,
        block: 6
    };
    const counts = {};
    const ordered = items.slice().sort((a, b) => {
        const kindDiff = KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
        if (kindDiff) return kindDiff;
        // 设置项保留索引里的策展顺序（账号 / 关于 / 通用 / 语言…），
        // 不按标题字母排序，避免默认结果看起来是随机挑的。
        if (a.kind === 'setting') return (a.sortOrder || 0) - (b.sortOrder || 0);
        return a.title.localeCompare(b.title, 'zh-Hans-CN');
    });
    const results = [];
    for (let i = 0; i < ordered.length; i++) {
        const item = ordered[i];
        const limit = perKind[item.kind] || 4;
        counts[item.kind] = counts[item.kind] || 0;
        if (counts[item.kind] >= limit) continue;
        counts[item.kind] += 1;
        results.push(item);
        if (results.length >= MAX_RESULTS) break;
    }
    return results;
};

const searchItems = (items, query) => {
    const needle = normalizeText(query);
    if (!needle) return buildDefaultResults(items);
    const tokens = needle.split(' ').filter(Boolean);
    const scored = [];
    for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const score = scoreItem(item, tokens, needle);
        if (!score) continue;
        scored.push({score, item});
    }
    scored.sort((a, b) => (
        (b.score - a.score) ||
        (a.item.searchTitle.length - b.item.searchTitle.length) ||
        a.item.title.localeCompare(b.item.title, 'zh-Hans-CN')
    ));
    return scored.slice(0, MAX_RESULTS).map(entry => Object.assign({}, entry.item, {
        score: entry.score
    }));
};

const groupResults = results => {
    const groups = [];
    const index = new Map();
    results.forEach((item, itemIndex) => {
        let group = index.get(item.kind);
        if (!group) {
            group = {
                kind: item.kind,
                label: KIND_LABELS[item.kind] || '结果',
                bestScore: item.score || 0,
                items: []
            };
            index.set(item.kind, group);
            groups.push(group);
        }
        group.items.push({item, index: itemIndex});
        if ((item.score || 0) > group.bestScore) group.bestScore = item.score || 0;
    });
    groups.sort((a, b) => (
        (b.bestScore - a.bestScore) ||
        (KIND_ORDER[a.kind] - KIND_ORDER[b.kind])
    ));
    return groups;
};

const buildSkySearchIndex = ({vm, projectTitle, projectLabels, includeVmProject = true}) => {
    const settings = buildSettingsSearchIndex().map(makeItem);
    const openProjects = getOpenProjects();
    const activeProjectId = openProjects && openProjects.activeProjectId;
    // 首页不是项目上下文：隐藏的编辑器 VM 里仍有 Scratch 默认项目（未命名项目 /
    // 默认角色 / 空积木区），不能把它当成用户当前项目来索引。首页只保留设置项和
    // 已打开项目标签的工程代码，避免出现「未命名项目.js」这种幽灵结果。
    const projectItems = includeVmProject ?
        buildProjectItems(vm, projectTitle, activeProjectId, projectLabels) : [];
    const openProjectCodeItems = buildOpenProjectCodeItems(openProjects);
    // 首页激活时 activeProjectId 为空，VM 里仍可能留着被首页盖住的项目树；
    // 这时若同名项目的后台代码项已存在，优先保留带 projectId、可切换标签的那一项。
    const openCodeTitles = new Set(openProjectCodeItems.map(item => item.projectTitle));
    const visibleProjectItems = projectItems.filter(item => (
        !(item.kind === 'code' && !item.projectId && openCodeTitles.has(item.projectTitle))
    ));
    const blocks = includeVmProject ? buildBlockItems() : {items: [], ready: true};
    return {
        items: settings.concat(visibleProjectItems, openProjectCodeItems, blocks.items),
        blocksReady: blocks.ready
    };
};

export {
    MAX_RESULTS,
    SCOPES,
    CUSTOM_TYPES,
    KIND_LABELS,
    buildSkySearchIndex,
    filterItemsByScope,
    countItemsByScope,
    searchItems,
    groupResults,
    revealBlock
};
