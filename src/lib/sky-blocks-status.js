/**
 * 积木区调试信息桥：Blocks 容器把当前选中积木区的缩放、积木数量、
 * 角色名称发布到这里，底部状态栏订阅显示，避免跨组件树逐层透传。
 */
const DEFAULT_STATUS = {
    zoom: 1,
    blockCount: 0,
    targetName: '',
    splitMode: 'none',
    activePane: 'primary'
};

let status = DEFAULT_STATUS;
const listeners = new Set();

const isSameStatus = (a, b) => (
    a.zoom === b.zoom &&
    a.blockCount === b.blockCount &&
    a.targetName === b.targetName &&
    a.splitMode === b.splitMode &&
    a.activePane === b.activePane
);

const notify = () => {
    listeners.forEach(listener => {
        try {
            listener(status);
        } catch (err) {
            // 单个订阅者出错不能影响积木区发布状态。
        }
    });
};

export const getBlocksDebugStatus = () => status;

export const setBlocksDebugStatus = next => {
    const merged = Object.assign({}, status, next);
    if (isSameStatus(status, merged)) return;
    status = merged;
    notify();
};

export const resetBlocksDebugStatus = () => {
    if (isSameStatus(status, DEFAULT_STATUS)) return;
    status = DEFAULT_STATUS;
    notify();
};

export const subscribeBlocksDebugStatus = listener => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};
