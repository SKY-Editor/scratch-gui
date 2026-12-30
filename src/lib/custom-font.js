/**
 * SKYEditor 自定义字体（custom-font.js）
 * ---------------------------------------------------------------------------
 * 用户在「设置 → 外观 → 字体」上传字体文件（TTF / OTF / WOFF / WOFF2）后：
 *   1. 通过 FontFace API 注册为 "SKYEditor User Font" 并加入 document.fonts；
 *   2. 在 <html> 上设置 data-sky-custom-font="on" 与 --sky-editor-font-family；
 *   3. 通过本模块注入的样式表把编辑器界面文字切换为该字体（保留回退字体栈）。
 * 字体文件以 ArrayBuffer 形式存入 IndexedDB（可承载数 MB~数十 MB 的中文字体），
 * 页面启动时异步读取并恢复，不占用 localStorage 的 5MB 配额。
 * 积木 SVG 文字、代码编辑区、终端等使用专用字体的区域不套用该字体，保证布局与功能稳定。
 */

const FONT_FAMILY = 'SKYEditor User Font';
const FONT_STACK = `"${FONT_FAMILY}", "Helvetica Neue", Helvetica, Arial, "Microsoft YaHei", "PingFang SC", sans-serif`;
const STYLE_ELEMENT_ID = 'sky-editor-custom-font-style';
const DB_NAME = 'skyeditor-custom-font';
const DB_VERSION = 1;
const STORE_NAME = 'fonts';
const STORE_KEY = 'current';
const MAX_FONT_FILE_SIZE = 64 * 1024 * 1024;

export const CUSTOM_FONT_CHANGED_EVENT = 'sky-custom-font-changed';
export const CUSTOM_FONT_FAMILY = FONT_FAMILY;

let activeFontFace = null;
let activeFontInfo = null;
let stateVersion = 0;
let bootstrapPromise = null;

const canUseDom = () => (
    typeof window !== 'undefined' &&
    typeof document !== 'undefined' &&
    !!document.documentElement
);

const getFontOverrideCss = () => {
    const selector = [
        "html[data-sky-custom-font='on'] body",
        "html[data-sky-custom-font='on'] body *:not(svg):not(svg *)" +
            ':not(code):not(pre):not(kbd):not(samp)' +
            ':not(.xterm):not(.xterm *)' +
            ':not(.monaco-editor):not(.monaco-editor *)' +
            ':not(.CodeMirror):not(.CodeMirror *)' +
            ':not(.cm-editor):not(.cm-editor *)' +
            ":not([class*='project-code-view'])" +
            ":not([class*='sourceCode']):not([class*='sourceEditor'])"
    ].join(',\n');
    return `${selector} { font-family: var(--sky-editor-font-family) !important; }`;
};

const ensureOverrideStyle = () => {
    if (!canUseDom()) return;
    if (document.getElementById(STYLE_ELEMENT_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ELEMENT_ID;
    style.textContent = getFontOverrideCss();
    (document.head || document.documentElement).appendChild(style);
};

const applyBodyFont = enabled => {
    if (!document.body) return;
    if (enabled) {
        // 全站主题字体（#theme-fonts）用 `*:not(...) !important` 给 body 设置了默认栈，
        // 仅靠样式表选择器权重压不过它；在 body 上写内联 !important 才能让 body 本体也切换。
        document.body.style.setProperty('font-family', FONT_STACK, 'important');
    } else {
        document.body.style.removeProperty('font-family');
    }
};

const applyFontToDom = info => {
    if (!canUseDom()) return;
    const root = document.documentElement;
    if (info) {
        ensureOverrideStyle();
        root.style.setProperty('--sky-editor-font-family', FONT_STACK);
        root.setAttribute('data-sky-custom-font', 'on');
        applyBodyFont(true);
        if (!document.body) {
            document.addEventListener('DOMContentLoaded', () => {
                applyFontToDom(activeFontInfo);
            }, {once: true});
        }
    } else {
        root.removeAttribute('data-sky-custom-font');
        root.style.removeProperty('--sky-editor-font-family');
        applyBodyFont(false);
    }
};

const notifyChanged = () => {
    if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
    try {
        window.dispatchEvent(new CustomEvent(CUSTOM_FONT_CHANGED_EVENT, {detail: activeFontInfo}));
    } catch (e) {
        // ignore
    }
};

const openDatabase = () => new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
        reject(new Error('indexeddb-unavailable'));
        return;
    }
    let request;
    try {
        request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (e) {
        reject(e);
        return;
    }
    request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('indexeddb-open-failed'));
});

const readStoredFont = async () => {
    const db = await openDatabase();
    try {
        return await new Promise((resolve, reject) => {
            const transaction = db.transaction(STORE_NAME, 'readonly');
            const request = transaction.objectStore(STORE_NAME).get(STORE_KEY);
            request.onsuccess = () => resolve(request.result || null);
            request.onerror = () => reject(request.error || new Error('indexeddb-read-failed'));
        });
    } finally {
        db.close();
    }
};

const writeStoredFont = async entry => {
    const db = await openDatabase();
    try {
        await new Promise((resolve, reject) => {
            const transaction = db.transaction(STORE_NAME, 'readwrite');
            transaction.objectStore(STORE_NAME).put(entry, STORE_KEY);
            transaction.oncomplete = () => resolve();
            transaction.onerror = () => reject(transaction.error || new Error('indexeddb-write-failed'));
            transaction.onabort = () => reject(transaction.error || new Error('indexeddb-write-failed'));
        });
    } finally {
        db.close();
    }
};

const deleteStoredFont = async () => {
    const db = await openDatabase();
    try {
        await new Promise((resolve, reject) => {
            const transaction = db.transaction(STORE_NAME, 'readwrite');
            transaction.objectStore(STORE_NAME).delete(STORE_KEY);
            transaction.oncomplete = () => resolve();
            transaction.onerror = () => reject(transaction.error || new Error('indexeddb-delete-failed'));
            transaction.onabort = () => reject(transaction.error || new Error('indexeddb-delete-failed'));
        });
    } finally {
        db.close();
    }
};

const toPublicInfo = entry => (
    entry ? {
        name: entry.name || '',
        size: typeof entry.size === 'number' ? entry.size : 0,
        type: entry.type || '',
        uploadedAt: entry.uploadedAt || 0
    } : null
);

const loadFontFace = async buffer => {
    const face = new FontFace(FONT_FAMILY, buffer.slice(0));
    await face.load();
    return face;
};

/**
 * 当前生效的自定义字体信息。
 * @returns {object|null} 字体信息，未启用时为 null
 */
export const getCustomFontInfo = () => activeFontInfo;

/**
 * 从 IndexedDB 读取已保存字体并应用到编辑器；页面启动时调用一次。
 * 多次调用共享同一个加载任务；上传 / 重置会通过 stateVersion 使旧任务失效。
 * @returns {Promise<object|null>} 已应用字体的公开信息
 */
export const applyCustomFontFromStorage = () => {
    if (!canUseDom()) return Promise.resolve(null);
    if (bootstrapPromise) return bootstrapPromise;
    const versionAtStart = stateVersion;
    bootstrapPromise = (async () => {
        try {
            const entry = await readStoredFont();
            if (!entry || !entry.data) return null;
            if (versionAtStart !== stateVersion) return activeFontInfo;
            // 在加载前先占位创建 FontFace，再校验版本，避免与上传 / 重置竞态
            const face = await loadFontFace(entry.data);
            if (versionAtStart !== stateVersion) {
                try {
                    document.fonts.delete(face);
                } catch (e) {
                    // ignore
                }
                return activeFontInfo;
            }
            if (activeFontFace) {
                try {
                    document.fonts.delete(activeFontFace);
                } catch (e) {
                    // ignore
                }
            }
            document.fonts.add(face);
            activeFontFace = face;
            activeFontInfo = toPublicInfo(entry);
            applyFontToDom(activeFontInfo);
            notifyChanged();
            return activeFontInfo;
        } catch (e) {
            return activeFontInfo;
        }
    })();
    return bootstrapPromise;
};

const isAcceptedFontFile = file => {
    const name = String((file && file.name) || '');
    const type = String((file && file.type) || '').toLowerCase();
    if (/\.(ttf|otf|woff2?)$/i.test(name)) return true;
    return type.startsWith('font/') || type === 'application/font-woff' || type === 'application/x-font-ttf' ||
        type === 'application/x-font-otf';
};

/**
 * 校验、加载并保存用户上传的字体文件，成功后立即切换编辑器字体。
 * @param {File} file 用户选择的字体文件
 * @returns {Promise<object>} 应用到编辑器的字体公开信息
 */
export const persistCustomFontFile = async file => {
    if (!file) throw new Error('empty-file');
    if (!isAcceptedFontFile(file)) throw new Error('not-font');
    if (file.size > MAX_FONT_FILE_SIZE) throw new Error('too-large');

    let buffer;
    try {
        buffer = await file.arrayBuffer();
    } catch (e) {
        throw new Error('read-failed');
    }

    let face;
    try {
        face = await loadFontFace(buffer);
    } catch (e) {
        throw new Error('decode-failed');
    }

    const entry = {
        data: buffer,
        name: file.name || '',
        size: file.size || buffer.byteLength || 0,
        type: file.type || '',
        uploadedAt: Date.now()
    };
    const info = toPublicInfo(entry);

    stateVersion++;
    if (activeFontFace) {
        try {
            document.fonts.delete(activeFontFace);
        } catch (e) {
            // ignore
        }
    }
    document.fonts.add(face);
    activeFontFace = face;
    activeFontInfo = info;
    applyFontToDom(info);

    let persisted = true;
    try {
        await writeStoredFont(entry);
    } catch (e) {
        persisted = false;
    }
    notifyChanged();
    if (!persisted) throw new Error('save-failed');
    return info;
};

/**
 * 重置自定义字体：删除已保存字体、卸载 FontFace 并恢复编辑器默认字体。
 * @returns {Promise<boolean>} 是否完成重置
 */
export const resetCustomFont = async () => {
    stateVersion++;
    if (activeFontFace) {
        try {
            document.fonts.delete(activeFontFace);
        } catch (e) {
            // ignore
        }
        activeFontFace = null;
    }
    activeFontInfo = null;
    applyFontToDom(null);
    try {
        await deleteStoredFont();
    } catch (e) {
        // 存储不可用时也保证当次界面已恢复默认字体
    }
    notifyChanged();
    return true;
};
