/**
 * SKYEditor 文件夹保存方式（临时设置项）。
 *
 * - 'name'  ：TurboWarp folders 插件默认行为，把「文件夹名//资源名」写进资源名；
 * - 'native'：文件夹归属写进 target.skyFolder / costume.skyFolder / sound.skyFolder，
 *             资源名保持原样，随 .sb3 / .sprite3 的扩展字段保存。
 *
 * 该模块必须保持零依赖，folders 插件和设置窗口共用同一份键与事件名。
 */
export const SKY_FOLDER_MODE_KEY = 'sky:skyeditor-folders';
export const SKY_FOLDER_MODE_NAME = 'name';
export const SKY_FOLDER_MODE_NATIVE = 'native';
export const SKY_FOLDER_MODE_EVENT = 'sky-folder-mode-changed';

export const normalizeSkyFolderMode = mode => (
    mode === SKY_FOLDER_MODE_NATIVE ? SKY_FOLDER_MODE_NATIVE : SKY_FOLDER_MODE_NAME
);

export const detectSkyFolderMode = () => {
    try {
        if (typeof window === 'undefined') return SKY_FOLDER_MODE_NAME;
        const stored = window.localStorage.getItem(SKY_FOLDER_MODE_KEY);
        if (stored === SKY_FOLDER_MODE_NAME || stored === SKY_FOLDER_MODE_NATIVE) {
            return stored;
        }
    } catch (e) {
        // localStorage 不可用时按默认的重命名形式处理
    }
    return SKY_FOLDER_MODE_NAME;
};

export const persistSkyFolderMode = mode => {
    const normalized = normalizeSkyFolderMode(mode);
    try {
        if (typeof window !== 'undefined') {
            window.localStorage.setItem(SKY_FOLDER_MODE_KEY, normalized);
        }
    } catch (e) {
        // 写入失败不影响当前内存态
    }
    return normalized;
};

/**
 * 保存并通知已经加载的 folders 插件立即转换当前项目。
 * 插件未加载时只持久化，下一次打开项目会按新方式处理。
 */
export const applySkyFolderMode = mode => {
    const normalized = persistSkyFolderMode(mode);
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new CustomEvent(SKY_FOLDER_MODE_EVENT, {
            detail: {mode: normalized}
        }));
    }
    return normalized;
};
