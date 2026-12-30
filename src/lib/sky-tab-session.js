/**
 * 「标签页会话」暂存（IndexedDB + sessionStorage 标记）
 * ---------------------------------------------------------------------------
 * 编辑器 →「查看作品页面」→「转到源代码」会换文档（editor.html ⇄ index.html），
 * 标签页状态只存在内存里，一换就全没了。这里在离开编辑器前把整套标签页
 * （标题 / 脏标记 / 每个标签的 sb3 快照 / 当前激活项）写进 IndexedDB，
 * 并在 sessionStorage 打一个「下次进编辑器要恢复会话」的标记：
 *   - 标记里带一次性 token，记录也按 token 存，多个编辑器标签页互不覆盖
 *   - 标记按标签页（浏览器 tab）隔离，普通新开标签不会误恢复
 *   - 数据库复用 sky-editor-project-cache，表名 tab-session
 *
 * 所有方法都吞异常：存不下只影响会话恢复，不影响编辑器本身。
 */

const DB_NAME = 'sky-editor-project-cache';
const STORE_NAME = 'tab-session';
const DB_VERSION = 2;
const FLAG_KEY = 'sky:resume-tabs';
const REQUESTED_TAB_KEY = 'sky:open-tab';

const openDb = () => new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB 不可用'));
        return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('last-project')) {
            db.createObjectStore('last-project');
        }
        if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME);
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
 * 存下整套标签页会话，并标记「下一次进入编辑器时恢复它」。
 * @param {{tabs: Array, activeId: string, tabSeq: number}} session 会话
 * @param {string} token 本次会话的一次性 key（由调用方生成并持有）
 * @returns {Promise<void>}
 */
const saveTabSession = (session, token) => {
    try {
        window.sessionStorage.setItem(FLAG_KEY, token);
    } catch (e) {
        // 隐私模式 / 禁用存储：标记存不下就退化成不恢复
        return Promise.resolve();
    }
    if (!session || !session.tabs) return Promise.resolve();
    return runTransaction('readwrite', store => store.put({
        tabs: session.tabs,
        activeId: session.activeId,
        tabSeq: session.tabSeq || 0,
        savedAt: Date.now()
    }, token)).catch(() => {});
};

/**
 * 取出并清除「恢复会话」标记对应的记录。
 * @returns {Promise<{tabs: Array, activeId: string, tabSeq: number}|null>}
 */
const takeResumeTabSession = () => {
    let token = null;
    try {
        token = window.sessionStorage.getItem(FLAG_KEY);
        if (token) window.sessionStorage.removeItem(FLAG_KEY);
    } catch (e) {
        return Promise.resolve(null);
    }
    if (!token) return Promise.resolve(null);
    return runTransaction('readonly', store => store.get(token))
        .then(record => (record && record.tabs && record.tabs.length ? record : null))
        .catch(() => null);
};

/**
 * 只读查看当前暂存的标签页会话，不消耗恢复标记。
 * 作品页用它画出同一套标签栏；点标签回编辑器时仍由 takeResumeTabSession 恢复。
 * @returns {Promise<{tabs: Array, activeId: string, tabSeq: number}|null>}
 */
const peekTabSession = () => {
    let token = null;
    try {
        token = window.sessionStorage.getItem(FLAG_KEY);
    } catch (e) {
        return Promise.resolve(null);
    }
    if (!token) return Promise.resolve(null);
    return runTransaction('readonly', store => store.get(token))
        .then(record => (record && record.tabs && record.tabs.length ? record : null))
        .catch(() => null);
};

/** 记录「回到编辑器后要激活哪个标签」，只存一次 */
const requestOpenTab = tabId => {
    try {
        window.sessionStorage.setItem(REQUESTED_TAB_KEY, tabId);
    } catch (e) {
        // 存不下就回退到会话里的 activeId
    }
};

/** 取出并清除「要激活的标签」 */
const takeRequestedTab = () => {
    try {
        const tabId = window.sessionStorage.getItem(REQUESTED_TAB_KEY);
        if (tabId) window.sessionStorage.removeItem(REQUESTED_TAB_KEY);
        return tabId;
    } catch (e) {
        return null;
    }
};

/** 从标签页会话里挑出当前要展示 / 恢复的项目标签（优先 activeId） */
const selectActiveProjectTab = record => {
    if (!record || !Array.isArray(record.tabs)) return null;
    const projectTabs = record.tabs.filter(tab => tab && tab.kind !== 'home' && tab.id);
    if (!projectTabs.length) return null;
    return projectTabs.find(tab => tab.id === record.activeId) || projectTabs[0];
};

/**
 * 作品页启动时读取要播放的项目：
 * 只读会话记录，不消耗恢复标记，返回标签栏数据与当前项目快照。
 * @returns {Promise<{tabs: Array, activeId: string, activeProject: object}|null>}
 */
const peekSkyPlayerSession = () => peekTabSession().then(record => {
    if (!record || !Array.isArray(record.tabs) || !record.tabs.length) return null;
    const activeProject = selectActiveProjectTab(record);
    if (!activeProject || !activeProject.snapshot) return null;
    return {
        tabs: record.tabs,
        activeId: activeProject.id,
        activeProject
    };
});

export {
    saveTabSession,
    takeResumeTabSession,
    peekTabSession,
    peekSkyPlayerSession,
    selectActiveProjectTab,
    requestOpenTab,
    takeRequestedTab
};
