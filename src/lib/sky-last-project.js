/**
 * 「上次打开的项目」快照存储（IndexedDB）
 * ---------------------------------------------------------------------------
 * 设置 → 布局 → 默认启动页 选「上次打开的项目」时，编辑器启动要能把上次的作品
 * 恢复回来。sb3 动辄几 MB，localStorage 只有 ~5MB 且只能存字符串，于是这里用
 * IndexedDB 存整个 ArrayBuffer：
 *   - 数据库：sky-editor-project-cache
 *   - 表    ：last-project（key 固定为 'last'，只保留最近一份）
 *   - 记录  ：{title, data, savedAt}
 *
 * 所有方法都吞掉异常（隐私模式 / 容量不足 / 老浏览器），失败只影响「上次项目」
 * 这一项能力，绝不阻断编辑器本身。
 */

const DB_NAME = 'sky-editor-project-cache';
const STORE_NAME = 'last-project';
const RECORD_KEY = 'last';
const DB_VERSION = 2;

const openDb = () => new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB 不可用'));
        return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME);
        }
        // 标签页会话表（sky-tab-session.js 共用同一个库）
        if (!db.objectStoreNames.contains('tab-session')) {
            db.createObjectStore('tab-session');
        }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
});

const runTransaction = (mode, run) => openDb().then(db => new Promise((resolve, reject) => {
    let request;
    try {
        const tx = db.transaction(STORE_NAME, mode);
        request = run(tx.objectStore(STORE_NAME));
        tx.oncomplete = () => {
            db.close();
            resolve(request ? request.result : undefined);
        };
        tx.onerror = () => {
            db.close();
            reject(tx.error);
        };
        tx.onabort = () => {
            db.close();
            reject(tx.error);
        };
    } catch (e) {
        db.close();
        reject(e);
    }
}));

/**
 * 保存一份项目快照（覆盖上一份）。
 * @param {{title: string, data: ArrayBuffer}} project 项目标题 + sb3 二进制
 * @returns {Promise<void>}
 */
const saveLastProject = project => {
    if (!project || !project.data) return Promise.resolve();
    return runTransaction('readwrite', store => store.put({
        title: project.title || '',
        data: project.data,
        savedAt: Date.now()
    }, RECORD_KEY)).catch(() => {});
};

/**
 * 读取上次保存的项目快照。
 * @returns {Promise<{title: string, data: ArrayBuffer, savedAt: number}|null>}
 */
const readLastProject = () => runTransaction('readonly', store => store.get(RECORD_KEY))
    .then(record => (record && record.data ? record : null))
    .catch(() => null);

/** 清空快照（关闭「上次打开的项目」时可选调用，目前保留入口） */
const clearLastProject = () => runTransaction('readwrite', store => store.delete(RECORD_KEY))
    .catch(() => {});

export {saveLastProject, readLastProject, clearLastProject};
