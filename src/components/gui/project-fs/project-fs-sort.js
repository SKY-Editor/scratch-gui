// SKYEditor：文件管理器的排序规则与「每个文件夹各自记住排序状态」。
//
// 默认排序（也是 Windows 资源管理器里「名称」的语义）：
//   英文 → 中文 → 其他语言（按语言分组）→ 数字 → 标点符号 → Emoji
// 同一组内使用对应语言的 Intl.Collator 做字母/拼音排序，并开启 numeric，
// 让「第2章」排在「第10章」前面。
//
// 排序状态按文件夹 id 保存；编辑器里存 localStorage，导出文件夹时写入
// 该文件夹内的 .sky-folder.json，单个文件导出不写任何元数据。

const SORT_STORAGE_PREFIX = 'sky-editor:folder-sort:v1:';
const SORT_META_FILENAME = '.sky-folder.json';
const SORT_KEYS = ['name', 'type', 'size'];
const SORT_DIRECTIONS = ['asc', 'desc'];

// 旧版文件树用中文目录 id；现在固定目录改为英文真实路径。读取本地排序状态
// 时做一次映射，避免升级后每个文件夹的排序都回到默认值。
const LEGACY_FOLDER_ID_MAP = Object.freeze({
    '/舞台': '/stage',
    '/舞台/背景': '/stage/backdrops',
    '/舞台/声音': '/stage/sounds'
});

const migrateFolderId = folderId => {
    if (!folderId) return folderId;
    if (LEGACY_FOLDER_ID_MAP[folderId]) return LEGACY_FOLDER_ID_MAP[folderId];
    return String(folderId)
        .replace(/^\/(\d+)\/造型(?=\/|$)/, '/$1/costumes')
        .replace(/^\/(\d+)\/声音(?=\/|$)/, '/$1/sounds')
        .replace(/^\/(\d+)\/模型(?=\/|$)/, '/$1/models')
        .replace(/^\/(\d+)\/贴图(?=\/|$)/, '/$1/textures');
};

const DEFAULT_SORT_STATE = Object.freeze({
    key: 'name',
    direction: 'asc'
});

// 其他语言的先后顺序。这里只做「能稳定区分」的粗分组：
// 日文假名、韩文、西里尔、希腊、阿拉伯、希伯来、泰文、天城文、拉丁扩展，
// 最后是未识别的其它文字。汉字归中文组，不在这里重复。
const OTHER_SCRIPT_GROUPS = [
    {rank: 0, locale: 'ja', pattern: /[\u3040-\u30ff\u31f0-\u31ff]/u},
    {rank: 1, locale: 'ko', pattern: /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]/u},
    {rank: 2, locale: 'ru', pattern: /[\u0400-\u04ff]/u},
    {rank: 3, locale: 'el', pattern: /[\u0370-\u03ff]/u},
    {rank: 4, locale: 'ar', pattern: /[\u0600-\u06ff\u0750-\u077f]/u},
    {rank: 5, locale: 'he', pattern: /[\u0590-\u05ff]/u},
    {rank: 6, locale: 'th', pattern: /[\u0e00-\u0e7f]/u},
    {rank: 7, locale: 'hi', pattern: /[\u0900-\u097f]/u},
    {rank: 8, locale: 'fr', pattern: /[\u00c0-\u024f\u1e00-\u1eff]/u}
];

const collatorCache = new Map();
const getCollator = locale => {
    if (!collatorCache.has(locale)) {
        try {
            collatorCache.set(locale, new Intl.Collator(locale, {
                numeric: true,
                sensitivity: 'base',
                usage: 'sort'
            }));
        } catch (error) {
            collatorCache.set(locale, new Intl.Collator('en', {
                numeric: true,
                sensitivity: 'base',
                usage: 'sort'
            }));
        }
    }
    return collatorCache.get(locale);
};

const firstCharacter = name => {
    const text = String(name === null || typeof name === 'undefined' ? '' : name).trim();
    if (!text) return '';
    return Array.from(text)[0] || '';
};

// 返回 { category, scriptRank, locale }。
// category：0 英文、1 中文、2 其他语言、3 数字、4 标点、5 Emoji、6 其它。
const classifyName = name => {
    const ch = firstCharacter(name);
    if (!ch) return {category: 4, scriptRank: 0, locale: 'en'};

    if (/^[A-Za-z]$/.test(ch)) {
        return {category: 0, scriptRank: 0, locale: 'en'};
    }
    if (/^\p{Script=Han}$/u.test(ch)) {
        return {category: 1, scriptRank: 0, locale: 'zh-Hans'};
    }
    for (let index = 0; index < OTHER_SCRIPT_GROUPS.length; index += 1) {
        const group = OTHER_SCRIPT_GROUPS[index];
        if (group.pattern.test(ch)) {
            return {category: 2, scriptRank: group.rank, locale: group.locale};
        }
    }
    if (/^\p{L}$/u.test(ch)) {
        return {category: 2, scriptRank: 99, locale: 'en'};
    }
    if (/^\p{Nd}$/u.test(ch)) {
        return {category: 3, scriptRank: 0, locale: 'en'};
    }
    if (/^\p{Extended_Pictographic}$/u.test(ch)) {
        return {category: 5, scriptRank: 0, locale: 'en'};
    }
    if (/^[\p{P}\p{S}]$/u.test(ch)) {
        return {category: 4, scriptRank: 0, locale: 'en'};
    }
    return {category: 6, scriptRank: 0, locale: 'en'};
};

const compareCodePoints = (left, right) => {
    if (left === right) return 0;
    return left < right ? -1 : 1;
};

const compareNames = (leftName, rightName) => {
    const left = String(leftName === null || typeof leftName === 'undefined' ? '' : leftName).trim();
    const right = String(rightName === null || typeof rightName === 'undefined' ? '' : rightName).trim();
    if (left === right) return 0;

    const leftInfo = classifyName(left);
    const rightInfo = classifyName(right);
    if (leftInfo.category !== rightInfo.category) {
        return leftInfo.category - rightInfo.category;
    }
    if (leftInfo.scriptRank !== rightInfo.scriptRank) {
        return leftInfo.scriptRank - rightInfo.scriptRank;
    }

    // 标点、Emoji 与兜底分组按码点稳定排序；文字与数字按语言排序。
    if (leftInfo.category >= 4) {
        return compareCodePoints(left, right);
    }
    const result = getCollator(leftInfo.locale).compare(left, right);
    if (result === 0) return compareCodePoints(left, right);
    return result;
};

const normalizeSortState = state => {
    const source = state && typeof state === 'object' ? state : {};
    const key = SORT_KEYS.indexOf(source.key) === -1 ? DEFAULT_SORT_STATE.key : source.key;
    const direction = SORT_DIRECTIONS.indexOf(source.direction) === -1 ?
        DEFAULT_SORT_STATE.direction :
        source.direction;
    return {key, direction};
};

const getExtension = name => {
    const text = String(name || '');
    const dot = text.lastIndexOf('.');
    return dot > 0 ? text.slice(dot + 1).toLowerCase() : '';
};

const getTypeSortKey = node => {
    if (!node) return '';
    if (node.kind === 'folder') {
        return node.payload && node.payload.type === 'sprite3' ? 'sprite3' : 'folder';
    }
    if (node.payload && node.payload.type) return String(node.payload.type).toLowerCase();
    return getExtension(node.name);
};

const compareSameKind = (left, right, state) => {
    if (state.key === 'type') {
        const typeResult = compareNames(getTypeSortKey(left), getTypeSortKey(right));
        if (typeResult !== 0) return typeResult;
        return compareNames(left.name, right.name);
    }
    if (state.key === 'size') {
        const leftSize = Number(left && left.size) || 0;
        const rightSize = Number(right && right.size) || 0;
        if (leftSize !== rightSize) return leftSize - rightSize;
        return compareNames(left.name, right.name);
    }
    return compareNames(left && left.name, right && right.name);
};

/**
 * 按某个文件夹自己的排序状态排它的直接子项。
 * 文件夹永远排在文件前面（与资源管理器一致），方向只影响同一类内部。
 * @param {Array<object>} children 直接子节点
 * @param {object} state 排序状态 {key, direction}
 * @returns {Array<object>} 排序后的新数组
 */
const sortNodes = (children, state) => {
    const safeState = normalizeSortState(state);
    return (Array.isArray(children) ? children.slice() : []).sort((left, right) => {
        const leftFolder = left && left.kind === 'folder';
        const rightFolder = right && right.kind === 'folder';
        if (leftFolder !== rightFolder) return leftFolder ? -1 : 1;
        const result = compareSameKind(left, right, safeState);
        return safeState.direction === 'desc' ? -result : result;
    });
};

const getFolderSortState = (sortMap, folderId) => {
    if (!sortMap || !folderId) return DEFAULT_SORT_STATE;
    return normalizeSortState(sortMap[folderId]);
};

const isValidStoredMap = value => (
    value &&
    typeof value === 'object' &&
    !Array.isArray(value)
);

const loadFolderSortMap = projectKey => {
    if (!projectKey || typeof localStorage === 'undefined') return {};
    try {
        const raw = localStorage.getItem(`${SORT_STORAGE_PREFIX}${projectKey}`);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        if (!isValidStoredMap(parsed)) return {};
        // 只保留合法 folderId -> sortState，避免损坏的本地数据把排序打乱。
        let migrated = false;
        const result = Object.keys(parsed).reduce((next, folderId) => {
            if (!folderId) return next;
            const nextId = migrateFolderId(folderId);
            if (nextId !== folderId) migrated = true;
            // 新英文 key 优先；同一份旧数据同时存在新旧 key 时不要被旧值覆盖。
            if (nextId !== folderId && Object.prototype.hasOwnProperty.call(next, nextId)) {
                return next;
            }
            next[nextId] = normalizeSortState(parsed[folderId]);
            return next;
        }, {});
        // 迁移后立即写回，避免旧中文 id 一直留在 localStorage 里。
        if (migrated) {
            try {
                localStorage.setItem(`${SORT_STORAGE_PREFIX}${projectKey}`, JSON.stringify(result));
            } catch (error) {
                // 写回失败不影响本次排序，下一次用户调整排序时还会重新保存。
            }
        }
        return result;
    } catch (error) {
        return {};
    }
};

const saveFolderSortMap = (projectKey, sortMap) => {
    if (!projectKey || typeof localStorage === 'undefined') return;
    try {
        const safeMap = Object.keys(sortMap || {}).reduce((result, folderId) => {
            result[folderId] = normalizeSortState(sortMap[folderId]);
            return result;
        }, {});
        localStorage.setItem(`${SORT_STORAGE_PREFIX}${projectKey}`, JSON.stringify(safeMap));
    } catch (error) {
        // localStorage 被禁用时静默降级：本次打开期间仍然生效。
    }
};

const getFolderSortMetadata = (sortMap, folderId) => ({
    schema: 'sky-folder',
    version: 1,
    sort: getFolderSortState(sortMap, folderId)
});

export {
    DEFAULT_SORT_STATE,
    SORT_META_FILENAME,
    SORT_KEYS,
    SORT_DIRECTIONS,
    classifyName,
    compareNames,
    getFolderSortMetadata,
    getFolderSortState,
    loadFolderSortMap,
    normalizeSortState,
    saveFolderSortMap,
    sortNodes
};
