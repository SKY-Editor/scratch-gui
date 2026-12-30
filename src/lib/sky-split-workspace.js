/**
 * SKYEditor「分割积木区」跨组件桥：
 * 角色区右键菜单、文件管理器右键菜单只需要发出「把某个 target 打开在左/右积木区」
 * 的请求，由 Blocks 容器统一消费；不通过 props 逐层穿透。
 */
const OPEN_TARGET_IN_PANE_EVENT = 'sky-open-target-in-pane';

let pendingRequest = null;

const requestOpenTargetInPane = (targetId, pane) => {
    if (!targetId) return;
    const normalizedPane = (pane === 'right' || pane === 'secondary') ? 'right' : 'left';
    const detail = {targetId, pane: normalizedPane};
    pendingRequest = detail;
    window.dispatchEvent(new CustomEvent(OPEN_TARGET_IN_PANE_EVENT, {detail}));
};

const peekPendingOpenRequest = () => pendingRequest;

const consumePendingOpenRequest = () => {
    const request = pendingRequest;
    pendingRequest = null;
    return request;
};

export {
    OPEN_TARGET_IN_PANE_EVENT,
    requestOpenTargetInPane,
    peekPendingOpenRequest,
    consumePendingOpenRequest
};