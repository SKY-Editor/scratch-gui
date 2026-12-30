/**
 * SKYEditor 窗口状态事件
 * ---------------------------------------------------------------------------
 * 左侧竖向标签栏里的「窗口型」入口（文件管理 / SKY Agent / SKY Mods /
 * 创客次元云盘 / 回收站）需要在窗口打开、最小化、关闭时显示不同的竖条状态。
 *
 * 窗口状态由 Win11Window 自身维护（最小化是组件内部状态），标签栏不应该
 * 反向查询窗口实例，因此用三个轻量 DOM 事件通信：
 *   - SKY_WINDOW_STATE_EVENT    ：Win11Window → 标签栏，广播 open/minimized/closed
 *   - SKY_WINDOW_MINIMIZE_EVENT ：标签栏 → Win11Window，点击已打开的入口时最小化
 *   - SKY_WINDOW_RESTORE_EVENT  ：标签栏 → Win11Window，点击已最小化的入口时恢复
 *
 * 事件用 windowId 关联；windowId 来自 ThemedWindow 的 id/windowId，
 * 与左侧入口使用同一份映射（见 gui.jsx 的 SKY_WINDOW_TAB_IDS）。
 */

export const SKY_WINDOW_STATE_OPEN = 'open';
export const SKY_WINDOW_STATE_MINIMIZED = 'minimized';
export const SKY_WINDOW_STATE_CLOSED = 'closed';

export const SKY_WINDOW_STATE_EVENT = 'sky-window-state';
export const SKY_WINDOW_MINIMIZE_EVENT = 'sky-window-minimize';
export const SKY_WINDOW_RESTORE_EVENT = 'sky-window-restore';

const VALID_STATES = [
    SKY_WINDOW_STATE_OPEN,
    SKY_WINDOW_STATE_MINIMIZED,
    SKY_WINDOW_STATE_CLOSED
];

/**
 * 广播窗口状态。windowId 为空时静默忽略（非侧边栏窗口不需要参与）。
 * @param {string} windowId
 * @param {'open'|'minimized'|'closed'} state
 */
export const emitSkyWindowState = (windowId, state) => {
    if (!windowId || typeof window === 'undefined' || VALID_STATES.indexOf(state) === -1) return;
    window.dispatchEvent(new CustomEvent(SKY_WINDOW_STATE_EVENT, {
        detail: {windowId, state}
    }));
};

/**
 * 请求某个已打开窗口最小化。窗口会先把自身缩小并移动到左侧入口按钮，
 * 动画结束后保持 minimized 状态（不卸载、不隐藏 body）。
 * @param {string} windowId
 */
export const requestSkyWindowMinimize = windowId => {
    if (!windowId || typeof window === 'undefined') return;
    window.dispatchEvent(new CustomEvent(SKY_WINDOW_MINIMIZE_EVENT, {
        detail: {windowId}
    }));
};

/**
 * 请求某个已最小化窗口恢复显示。窗口内部监听该事件并执行
 * setMinimized(false) + 置顶。
 * @param {string} windowId
 */
export const requestSkyWindowRestore = windowId => {
    if (!windowId || typeof window === 'undefined') return;
    window.dispatchEvent(new CustomEvent(SKY_WINDOW_RESTORE_EVENT, {
        detail: {windowId}
    }));
};
