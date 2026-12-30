/**
 * SKY Agent 功能卡片 · 真实编辑器控件挂载总线
 * ---------------------------------------------------------------------------
 * Agent 卡片只负责声明「要显示哪些功能（feature id）」并提供一个空 DOM 宿主；
 * 真正的编辑器控件由 scratch-gui 的 SkyAgentControlBridge 通过 React Portal
 * 渲染到宿主里，因此继承编辑器 Redux / Intl 上下文，与设置窗口使用同一套
 * 组件、样式、状态和动作（不是仿制的假按钮）。
 */

/** 当前已接入「真实控件挂载」的编辑器动作 id（与设置窗口 controls 一一对应） */
export const DIRECT_CONTROL_IDS = Object.freeze([
    'settings.theme.accent',
    'settings.theme.guiMode',
    'settings.theme.preset',
    'settings.theme.blocks',
    'settings.theme.menuBar',
    'settings.theme.windowTabBar',
    'settings.layout.menuBarPosition',
    'settings.layout.tabLayout',
    'settings.layout.spritePaneStyle',
    'settings.layout.costumePaneStyle',
    'settings.layout.contextMenuStyle',
    'settings.advancedFeatures.audioEditorStyle',
    'settings.advancedFeatures.paintEngine',
    'settings.language.locale',
    'editor.openSettings'
]);

let slots = new Map();
let snapshot = [];
const listeners = new Set();
let seq = 0;

const emit = () => {
    snapshot = Array.from(slots.values());
    listeners.forEach(listener => {
        try {
            listener();
        } catch (e) {
            // 单个订阅者异常不影响其它挂载点
        }
    });
};

export const subscribeEditorControls = listener => {
    listeners.add(listener);
    return () => listeners.delete(listener);
};

export const getEditorControlsSnapshot = () => snapshot;

/**
 * 挂载一个真实编辑器控件到 Agent 卡片的宿主节点。
 * @param {{slotId?: string, controlId: string, host: HTMLElement}} options
 * @returns {() => void} 卸载函数（幂等）
 */
export const mountEditorControl = ({slotId, controlId, host} = {}) => {
    if (!controlId || typeof controlId !== 'string') throw new Error('mountEditorControl 需要 controlId');
    if (!host || typeof host !== 'object') throw new Error('mountEditorControl 需要宿主 DOM 节点');
    const id = slotId || `sky-embed-${Date.now().toString(36)}-${(seq += 1).toString(36)}`;
    slots = new Map(slots);
    slots.set(id, {slotId: id, controlId, host});
    emit();
    let disposed = false;
    return () => {
        if (disposed) return;
        disposed = true;
        unmountEditorControl(id, host);
    };
};

export const unmountEditorControl = (slotId, host) => {
    const current = slots.get(slotId);
    if (!current) return;
    // 如果同一 slotId 已被新宿主替换，不要误删新宿主
    if (host && current.host !== host) return;
    slots = new Map(slots);
    slots.delete(slotId);
    emit();
};

export const getEditorControlClient = () => ({
    version: 2,
    mount: mountEditorControl,
    unmount: unmountEditorControl,
    supported: () => DIRECT_CONTROL_IDS.slice()
});

if (typeof window !== 'undefined') {
    window.__SKY_EDITOR_CONTROLS__ = getEditorControlClient();
}