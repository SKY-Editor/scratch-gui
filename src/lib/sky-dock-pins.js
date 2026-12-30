/**
 * SKYEditor：Dock 栏窗口固定表
 *
 * Dock 里的窗口按钮可以右键「固定到 Dock 栏」。固定不是再复制一份窗口，
 * 而是让这个窗口在关闭时收进 Dock（最小化），而不是销毁：
 * - Dock 图标始终保留，点击即可恢复；
 * - 再次右键可以「取消固定」，之后的关闭恢复为真正关闭。
 *
 * 因此这里只保存窗口 id 与显示元数据，不依赖 React，也不保存窗口实例。
 * 固定状态按会话保存；刷新页面后固定表清空，避免留下无法重新启动的图标。
 */

const pins = new Map();
const listeners = new Set();

const clonePin = pin => ({
    id: pin.id,
    title: pin.title,
    icon: pin.icon,
    iconColor: !!pin.iconColor
});

const snapshot = () => Array.from(pins.values()).map(clonePin);

const emit = () => {
    const list = snapshot();
    listeners.forEach(listener => {
        try {
            listener(list);
        } catch (error) {
            // eslint-disable-next-line no-console
            console.error('[SKYEditor] Dock 固定表订阅回调失败', error);
        }
    });
};

export const isSkyWindowPinned = id => (
    !!id && pins.has(String(id))
);

export const pinSkyWindow = meta => {
    if (!meta || !meta.id) return;
    const id = String(meta.id);
    const existing = pins.get(id);
    pins.set(id, {
        id,
        title: meta.title || (existing && existing.title) || id,
        icon: meta.icon !== undefined ? meta.icon : (existing && existing.icon) || '',
        iconColor: meta.iconColor !== undefined ? !!meta.iconColor : !!(existing && existing.iconColor)
    });
    emit();
};

export const unpinSkyWindow = id => {
    if (!id) return;
    if (!pins.delete(String(id))) return;
    emit();
};

export const getPinnedSkyWindows = () => snapshot();

export const subscribePinnedSkyWindows = listener => {
    if (typeof listener !== 'function') return () => {};
    listeners.add(listener);
    listener(snapshot());
    return () => {
        listeners.delete(listener);
    };
};
