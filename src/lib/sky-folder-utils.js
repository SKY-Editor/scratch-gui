/**
 * SKYEditor 角色/造型文件夹 UI 共用的命名工具。
 *
 * TurboWarp 的 folders 插件用「文件夹名//资源名」保存文件夹归属，
 * 这里只解析/生成名称，不持有 VM 状态，也不替代插件自身的排序逻辑。
 */
export const FOLDER_DIVIDER = '//';

export const getFolderFromName = name => {
    if (typeof name !== 'string') return null;
    const index = name.indexOf(FOLDER_DIVIDER);
    if (index <= 0) return null;
    return name.substring(0, index);
};

export const getNameWithoutFolder = name => {
    if (typeof name !== 'string') return '';
    const index = name.indexOf(FOLDER_DIVIDER);
    if (index <= 0) return name;
    return name.substring(index + FOLDER_DIVIDER.length);
};

const getRawName = item => {
    if (!item) return '';
    if (typeof item.name === 'string') return item.name;
    if (item.name && typeof item.name === 'object') {
        if (typeof item.name.folder === 'string') return item.name.folder;
        if (typeof item.name.realName === 'string') return item.name.realName;
    }
    return '';
};

/**
 * 从角色对象 / 造型数组中收集已经存在的文件夹名。
 * 同时兼容 folders 插件处理后的 name 对象。
 */
export const getFolderNames = items => {
    const result = new Set();
    const list = Array.isArray(items) ? items : Object.values(items || {});
    for (const item of list) {
        if (!item) continue;
        if (item.name && typeof item.name === 'object' && typeof item.name.folder === 'string') {
            result.add(item.name.folder);
            continue;
        }
        const folder = getFolderFromName(getRawName(item));
        if (folder) result.add(folder);
    }
    return result;
};

/**
 * 生成不会与现有文件夹重名的新文件夹名。
 */
export const makeUniqueFolderName = (base, existingNames) => {
    const existing = existingNames instanceof Set ? existingNames : new Set(existingNames || []);
    if (!existing.has(base)) return base;
    let index = 2;
    while (existing.has(`${base} ${index}`)) index++;
    return `${base} ${index}`;
};
