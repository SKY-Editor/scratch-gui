/**
 * SKYEditor 积木区壁纸与网格设置（blocks-wallpaper.js）
 * ---------------------------------------------------------------------------
 * 两条件独立设置，均保存在 localStorage 并立即作用到编辑器：
 *   sky:blocks-wallpaper-image  用户上传的图片 Data URL（缺省 = 默认背景）
 *   sky:blocks-wallpaper-grid   '1' 显示点状网格（默认） / '0' 关闭网格
 *
 * 生效方式（不重建 workspace，不影响积木与 Scratch 基本编程功能）：
 *   <html data-sky-blocks-wallpaper="on"> + CSS 变量 --sky-blocks-wallpaper-image
 *   <html data-sky-blocks-grid="on|off">
 * 由 components/blocks/blocks.css 的规则读取，应用到所有积木区 svg（含分屏第二窗格）。
 */

export const BLOCKS_WALLPAPER_IMAGE_KEY = 'sky:blocks-wallpaper-image';
export const BLOCKS_WALLPAPER_GRID_KEY = 'sky:blocks-wallpaper-grid';
export const BLOCKS_WALLPAPER_CHANGED_EVENT = 'sky-blocks-wallpaper-changed';
export const BLOCKS_WALLPAPER_MAX_SIDE = 1920;

// localStorage 在 Chromium 中按 UTF-16 计算体积，上限约 5MB；
// Data URL 控制在 2,000,000 字符以内留出其它设置项的余量。
const MAX_STORED_DATA_URL_LENGTH = 2000000;
const MAX_SOURCE_FILE_SIZE = 30 * 1024 * 1024;

const canUseDom = () => (
    typeof window !== 'undefined' &&
    typeof document !== 'undefined' &&
    !!document.documentElement
);

const readStoredWallpaper = () => {
    if (!canUseDom()) return '';
    try {
        const stored = window.localStorage.getItem(BLOCKS_WALLPAPER_IMAGE_KEY);
        if (typeof stored === 'string' && /^data:image\//i.test(stored)) return stored;
    } catch (e) {
        // ignore：隐私模式 / 存储不可用时回退默认背景
    }
    return '';
};

const readStoredGrid = () => {
    if (!canUseDom()) return true;
    try {
        return window.localStorage.getItem(BLOCKS_WALLPAPER_GRID_KEY) !== '0';
    } catch (e) {
        return true;
    }
};

const applyWallpaperToDom = image => {
    if (!canUseDom()) return;
    const root = document.documentElement;
    if (image) {
        root.setAttribute('data-sky-blocks-wallpaper', 'on');
        root.style.setProperty('--sky-blocks-wallpaper-image', `url("${image}")`);
    } else {
        root.removeAttribute('data-sky-blocks-wallpaper');
        root.style.removeProperty('--sky-blocks-wallpaper-image');
    }
};

const applyGridToDom = enabled => {
    if (!canUseDom()) return;
    document.documentElement.setAttribute('data-sky-blocks-grid', enabled ? 'on' : 'off');
};

const notifyWallpaperChanged = (key, value) => {
    if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
    try {
        window.dispatchEvent(new CustomEvent(BLOCKS_WALLPAPER_CHANGED_EVENT, {detail: {key, value}}));
    } catch (e) {
        // ignore
    }
    try {
        window.dispatchEvent(new CustomEvent('sky-settings-changed', {detail: {key, value}}));
    } catch (e) {
        // ignore
    }
};

/**
 * 读取已保存的壁纸并同步到 <html>；设置窗口与积木区启动时都会调用。
 * @returns {string} 壁纸 Data URL，未设置时为空字符串
 */
export const detectBlocksWallpaper = () => {
    const image = readStoredWallpaper();
    applyWallpaperToDom(image);
    return image;
};

/**
 * 读取已保存的网格开关并同步到 <html>；默认开启。
 * @returns {boolean} 是否显示网格
 */
export const detectBlocksGridEnabled = () => {
    const enabled = readStoredGrid();
    applyGridToDom(enabled);
    return enabled;
};

/**
 * 应用所有已保存的积木区壁纸设置（页面启动时调用一次）。
 * @returns {{image: string, gridEnabled: boolean}} 当前壁纸与网格状态
 */
export const applyBlocksWallpaperFromStorage = () => ({
    image: detectBlocksWallpaper(),
    gridEnabled: detectBlocksGridEnabled()
});

/**
 * 保存并立即应用壁纸；传空字符串表示恢复默认背景。
 * @param {string} image 壁纸 Data URL；空字符串表示重置
 * @returns {boolean} 是否成功写入本地存储
 */
export const persistBlocksWallpaper = image => {
    const value = typeof image === 'string' ? image : '';
    if (canUseDom()) {
        try {
            if (value) window.localStorage.setItem(BLOCKS_WALLPAPER_IMAGE_KEY, value);
            else window.localStorage.removeItem(BLOCKS_WALLPAPER_IMAGE_KEY);
        } catch (e) {
            return false;
        }
    }
    applyWallpaperToDom(value);
    notifyWallpaperChanged('blocksWallpaper', value);
    return true;
};

/**
 * 保存并立即应用网格开关。
 * @param {boolean} enabled 是否显示网格
 * @returns {boolean} 生效后的网格开关值
 */
export const persistBlocksGridEnabled = enabled => {
    const value = !!enabled;
    if (canUseDom()) {
        try {
            window.localStorage.setItem(BLOCKS_WALLPAPER_GRID_KEY, value ? '1' : '0');
        } catch (e) {
            // 写入失败仍保证当次生效
        }
    }
    applyGridToDom(value);
    notifyWallpaperChanged('blocksGrid', value);
    return value;
};

/* ==================== 图片读取与压缩 ==================== */

const readFileAsDataUrl = file => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('read-failed'));
    reader.readAsDataURL(file);
});

const loadImageElement = src => new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('decode-failed'));
    image.src = src;
});

/**
 * 把用户选择的图片处理为可持久化的壁纸 Data URL：
 * 等比缩放到最长边不超过 1920px，优先转成 WebP 保留透明度并控制体积，
 * 若仍超过本地存储预算则继续降低质量 / 尺寸。
 * @param {File} file 用户上传的图片文件
 * @returns {Promise<string>} 处理后的 Data URL
 */
export const prepareBlocksWallpaperFile = async file => {
    if (!file) throw new Error('empty-file');
    if (!file.type || !/^image\//i.test(file.type)) throw new Error('not-image');
    if (file.size > MAX_SOURCE_FILE_SIZE) throw new Error('too-large');

    const sourceUrl = await readFileAsDataUrl(file);
    const image = await loadImageElement(sourceUrl);
    const naturalWidth = image.naturalWidth || image.width;
    const naturalHeight = image.naturalHeight || image.height;
    if (!naturalWidth || !naturalHeight) throw new Error('decode-failed');

    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('canvas-unavailable');

    const encode = (maxSide, quality) => {
        const scale = Math.min(1, maxSide / Math.max(naturalWidth, naturalHeight));
        const width = Math.max(1, Math.round(naturalWidth * scale));
        const height = Math.max(1, Math.round(naturalHeight * scale));
        canvas.width = width;
        canvas.height = height;
        context.clearRect(0, 0, width, height);
        context.imageSmoothingEnabled = true;
        context.imageSmoothingQuality = 'high';
        context.drawImage(image, 0, 0, width, height);
        return canvas.toDataURL('image/webp', quality);
    };

    let maxSide = BLOCKS_WALLPAPER_MAX_SIDE;
    let quality = 0.88;
    let dataUrl = encode(maxSide, quality);
    for (let attempt = 0; attempt < 6 && dataUrl.length > MAX_STORED_DATA_URL_LENGTH; attempt++) {
        if (attempt % 2 === 0) {
            quality = Math.max(0.55, quality - 0.12);
        } else {
            maxSide = Math.max(640, Math.round(maxSide * 0.8));
        }
        dataUrl = encode(maxSide, quality);
    }
    if (dataUrl.length > MAX_STORED_DATA_URL_LENGTH) throw new Error('too-large');
    return dataUrl;
};
