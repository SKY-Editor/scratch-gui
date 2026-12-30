/**
 * 「新建作品」的轻量事件桥。
 *
 * 菜单栏（文件 → 新建 → 当前标签页 / 新标签页）不直接持有标签页状态，标签栏也不该
 * 反向依赖菜单栏，于是用一个极小的订阅表把意图转给 ProjectTabsContainer 执行。
 * 只承载两个动作，不做状态存储。
 */

const newTabListeners = new Set();
const currentTabListeners = new Set();
const new3dTabListeners = new Set();
const newProjectDialogListeners = new Set();
const openHomeListeners = new Set();
const openPlayerListeners = new Set();
const openProjectFileListeners = new Set();

const emit = listeners => {
    listeners.forEach(listener => {
        try {
            listener();
        } catch (e) {
            // 单个监听器异常不影响其它监听器
        }
    });
};

/**
 * 请求把本地项目文件导入为新标签页。
 * 返回是否已被标签栏容器接管；没有标签栏的页面（玩家页等）返回 false，
 * 由上传 HOC 继续走原来的当前 VM 加载流程。
 * @param {File} file 用户选择的项目文件
 * @param {FileSystemFileHandle|null} fileHandle 可选的本地文件句柄
 * @returns {boolean} 是否已交给标签栏处理
 */
export const requestOpenProjectFile = (file, fileHandle) => {
    let handled = false;
    openProjectFileListeners.forEach(listener => {
        try {
            listener(file, fileHandle);
            handled = true;
        } catch (e) {
            // 单个监听器异常不影响其它监听器
        }
    });
    return handled;
};

/**
 * 订阅「导入本地项目文件」。
 * @param {Function} listener 文件导入监听器
 * @returns {Function} 取消订阅函数
 */
export const subscribeOpenProjectFile = listener => {
    openProjectFileListeners.add(listener);
    return () => openProjectFileListeners.delete(listener);
};

/** 请求新建一个标签页（由标签栏容器执行） */
export const requestNewProjectInNewTab = () => emit(newTabListeners);

/** 请求打开「新建项目」格式选择对话框（由标签栏容器执行） */
export const requestNewProjectDialog = () => emit(newProjectDialogListeners);

/** 订阅「新建项目」对话框，返回取消订阅函数 */
export const subscribeNewProjectDialog = listener => {
    newProjectDialogListeners.add(listener);
    return () => newProjectDialogListeners.delete(listener);
};

/** 请求新建一个 3D 项目标签页（测试阶段，由标签栏容器执行） */
export const requestNew3dProjectInNewTab = () => emit(new3dTabListeners);

/** 请求在当前标签页里新建空作品（由标签栏容器执行） */
export const requestNewProjectInCurrentTab = () => emit(currentTabListeners);

/** 订阅「新建到新标签页」，返回取消订阅函数 */
export const subscribeNewProjectInNewTab = listener => {
    newTabListeners.add(listener);
    return () => newTabListeners.delete(listener);
};

/** 订阅「新建到当前标签页」，返回取消订阅函数 */
export const subscribeNewProjectInCurrentTab = listener => {
    currentTabListeners.add(listener);
    return () => currentTabListeners.delete(listener);
};

/** 订阅「新建 3D 项目」，返回取消订阅函数 */
export const subscribeNew3dProjectInNewTab = listener => {
    new3dTabListeners.add(listener);
    return () => new3dTabListeners.delete(listener);
};

/** 请求回到首页（由菜单栏「文件 → 打开首页」触发） */
export const requestOpenHomeTab = () => emit(openHomeListeners);

/** 订阅「打开首页」，返回取消订阅函数 */
export const subscribeOpenHomeTab = listener => {
    openHomeListeners.add(listener);
    return () => openHomeListeners.delete(listener);
};

/**
 * 请求打开「作品页面」（player）。
 * 标签栏容器先把整套标签页会话存进 IndexedDB 再跳转，
 * 这样从作品页面「转到源代码」回来时能原样恢复标签页。
 */
export const requestOpenPlayerPage = () => emit(openPlayerListeners);

/** 订阅「打开作品页面」，返回取消订阅函数 */
export const subscribeOpenPlayerPage = listener => {
    openPlayerListeners.add(listener);
    return () => openPlayerListeners.delete(listener);
};
