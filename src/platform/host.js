// 平台差异的唯一入口。
//
// 共享界面代码（scratch-gui/src 里的所有组件）需要知道"我现在跑在哪个壳里"时，
// 只能从这里问，不要直接摸 window.EditorPreload / window.PromptsPreload。
// 这样 Web 端和桌面端的差异只堆在 desktop/ 目录和这个文件里，界面本身保持一份。

/**
 * 桌面壳注入的桥。Web 端没有这个对象，所以返回 null。
 * @returns {object | null}
 */
const getDesktopBridge = () => {
    if (typeof window === 'undefined') {
        return null;
    }
    const bridge = window.EditorPreload;
    if (!bridge || typeof bridge !== 'object') {
        return null;
    }
    return bridge;
};

/**
 * 'desktop' | 'web'
 * @returns {string}
 */
const getPlatform = () => (getDesktopBridge() ? 'desktop' : 'web');

/**
 * 是否跑在 Electron 桌面壳里。
 * @returns {boolean}
 */
const isDesktop = () => getPlatform() === 'desktop';

/**
 * 桌面的无边框窗口控制桥（最小化 / 最大化 / 关闭）。
 * 只有真正的桌面壳才有；Web 端返回 null。
 * @returns {object | null}
 */
const getWindowControls = () => {
    if (typeof window === 'undefined') {
        return null;
    }
    const controls = window.SkyWindowControls;
    if (!controls || typeof controls !== 'object') {
        return null;
    }
    return controls;
};

/**
 * 是否是无边框桌面窗口（菜单栏即标题栏）。
 * @returns {boolean}
 */
const isFramelessDesktop = () => isDesktop() && !!getWindowControls();

export {
    getDesktopBridge,
    getWindowControls,
    isFramelessDesktop,
    getPlatform,
    isDesktop
};
