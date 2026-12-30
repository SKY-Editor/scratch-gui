// 书包内容分类 / 搜索 / 显示名称的统一规则。
// 底部书包栏与「在窗口中打开」的窗口共用这些函数，保证筛选结果一致。
export const BACKPACK_CATEGORY_ALL = 'all';

export const BACKPACK_CATEGORIES = [
    {
        key: BACKPACK_CATEGORY_ALL,
        label: '全部内容',
        shortLabel: '全部',
        keywords: ['全部内容', '全部', 'all']
    },
    {
        key: 'script',
        label: '积木',
        shortLabel: '积木',
        keywords: ['积木', '脚本', 'script', 'code', 'block']
    },
    {
        key: 'costume',
        label: '造型',
        shortLabel: '造型',
        keywords: ['造型', 'costume', 'image']
    },
    {
        key: 'sound',
        label: '声音',
        shortLabel: '声音',
        keywords: ['声音', '音频', 'sound', 'audio']
    },
    {
        key: 'sprite',
        label: '角色',
        shortLabel: '角色',
        keywords: ['角色', '角色素材', 'sprite']
    }
];

const CATEGORY_MAP = BACKPACK_CATEGORIES.reduce((map, category) => {
    map[category.key] = category;
    return map;
}, {});

export const getBackpackCategory = key => CATEGORY_MAP[key] || CATEGORY_MAP[BACKPACK_CATEGORY_ALL];

export const getItemCategory = item => {
    const type = item && item.type;
    if (type === 'script' || type === 'costume' || type === 'sound' || type === 'sprite') {
        return type;
    }
    return '';
};

export const getItemTypeLabel = item => {
    const category = getItemCategory(item);
    if (category) return getBackpackCategory(category).label;
    return '文件';
};

// 积木类内容默认 name 固定为 code；在界面里展示成更有意义的「积木脚本」，
// 用户手动重命名后则始终使用自定义名称。
export const getItemDisplayName = item => {
    if (!item) return '未命名';
    const rawName = typeof item.name === 'string' ? item.name.trim() : '';
    if (item.type === 'script' && (!rawName || rawName.toLowerCase() === 'code')) {
        return '积木脚本';
    }
    return rawName || getItemTypeLabel(item) || '未命名';
};

export const filterBackpackItems = (items, category = BACKPACK_CATEGORY_ALL, query = '') => {
    const list = Array.isArray(items) ? items : [];
    const categoryKey = getBackpackCategory(category).key;
    const byCategory = categoryKey === BACKPACK_CATEGORY_ALL ?
        list :
        list.filter(item => getItemCategory(item) === categoryKey);

    const needle = String(query == null ? '' : query).trim().toLowerCase();
    if (!needle) return byCategory;

    const tokens = needle.split(/\s+/).filter(Boolean);
    return byCategory.filter(item => {
        const itemCategory = getBackpackCategory(getItemCategory(item));
        const haystack = [
            item && item.name,
            getItemDisplayName(item),
            getItemTypeLabel(item),
            itemCategory.label,
            itemCategory.shortLabel,
            ...(itemCategory.keywords || []),
            item && item.id
        ].join(' ').toLowerCase();
        return tokens.every(token => haystack.indexOf(token) !== -1);
    });
};

export const formatBackpackSize = bytes => {
    const value = typeof bytes === 'number' ? bytes : Number(bytes);
    if (!isFinite(value) || value < 0) return '';
    if (value < 1024) return `${Math.round(value)} B`;
    const kb = value / 1024;
    if (kb < 1024) return `${kb < 10 ? Math.round(kb * 10) / 10 : Math.round(kb)} KB`;
    const mb = kb / 1024;
    if (mb < 1024) return `${mb < 10 ? Math.round(mb * 10) / 10 : Math.round(mb)} MB`;
    const gb = mb / 1024;
    return `${Math.round(gb * 10) / 10} GB`;
};

export const getBackpackCounts = items => {
    const list = Array.isArray(items) ? items : [];
    const counts = {[BACKPACK_CATEGORY_ALL]: list.length};
    BACKPACK_CATEGORIES.forEach(category => {
        if (category.key !== BACKPACK_CATEGORY_ALL) counts[category.key] = 0;
    });
    list.forEach(item => {
        const category = getItemCategory(item);
        if (category && Object.prototype.hasOwnProperty.call(counts, category)) {
            counts[category] += 1;
        }
    });
    return counts;
};