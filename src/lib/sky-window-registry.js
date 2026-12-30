/**
 * SKYEditor 窗口登记表
 *
 * 汇总「目前真正打开的窗口」，供左侧栏动态图标和 Shift+Tab 窗口切换器共用。
 * React 侧由 Win11Window 登记；DOM addon 窗口由 window-manager 的 AddonWindow
 * 登记。两边只共享窗口元数据与操作入口，不复制各窗口自己的状态。
 *
 * 注意：这里不依赖 React，也不直接操作 DOM，插件窗口在非 SKY 主题下也可以
 * 安全调用；左侧栏只在 sky-editor 竖向布局下订阅并显示。
 */

// 没有自带图标的窗口使用这个通用窗口图标；mask 渲染时按当前文字色上色。
export const SKY_DEFAULT_WINDOW_ICON = 'data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 24 24\'%3E%3Crect x=\'3.5\' y=\'4.5\' width=\'17\' height=\'15\' rx=\'2\' fill=\'none\' stroke=\'%23000\' stroke-width=\'1.6\'/%3E%3Cpath d=\'M3.5 9h17\' stroke=\'%23000\' stroke-width=\'1.6\'/%3E%3C/svg%3E';

const windows = new Map();
const listeners = new Set();

let sequence = 0;
let activeId = null;
let activeTick = 0;

const cloneEntry = entry => ({
    id: entry.id,
    // appId：同一应用（Dock 上同一个图标）下的多个窗口共享同一个 appId。
    // 普通窗口不传时保持 null，调用方按 id 视为各自独立的应用。
    appId: entry.appId,
    title: entry.title,
    icon: entry.icon,
    iconColor: entry.iconColor,
    state: entry.state,
    source: entry.source,
    order: entry.order,
    lastActiveAt: entry.lastActiveAt,
    getPreviewNode: entry.getPreviewNode,
    previewWidth: entry.previewWidth,
    previewHeight: entry.previewHeight,
    activate: entry.activate,
    minimize: entry.minimize,
    restore: entry.restore,
    close: entry.close
});

const snapshot = () => Array.from(windows.values())
    .sort((a, b) => a.order - b.order)
    .map(cloneEntry);

const emit = () => {
    const list = snapshot();
    listeners.forEach(listener => {
        try {
            listener(list);
        } catch (error) {
            // 某个订阅者渲染失败不能影响其它订阅者（例如窗口卸载期间）。
            // eslint-disable-next-line no-console
            console.error('[SKYEditor] 窗口登记表订阅回调失败', error);
        }
    });
};

const pickFallbackActive = () => {
    let next = null;
    windows.forEach(entry => {
        if (entry.state === 'closed') return;
        if (!next || entry.lastActiveAt > next.lastActiveAt) next = entry;
    });
    return next ? next.id : null;
};

export const registerSkyWindow = meta => {
    if (!meta || !meta.id) return () => {};
    const id = String(meta.id);
    const existing = windows.get(id);

    if (!existing) {
        const entry = {
            id,
            appId: meta.appId ? String(meta.appId) : null,
            title: meta.title || id,
            icon: meta.icon || '',
            iconColor: !!meta.iconColor,
            state: meta.state || 'open',
            source: meta.source || 'window',
            order: ++sequence,
            lastActiveAt: ++activeTick,
            getPreviewNode: meta.getPreviewNode || null,
            previewWidth: meta.previewWidth || 0,
            previewHeight: meta.previewHeight || 0,
            activate: meta.activate || null,
            minimize: meta.minimize || null,
            restore: meta.restore || null,
            close: meta.close || null
        };
        windows.set(id, entry);
        // 新窗口默认是刚打开的活动窗口；窗口实际聚焦时会再校正一次。
        activeId = id;
        emit();
        return () => {
            if (windows.get(id) !== entry) return;
            windows.delete(id);
            if (activeId === id) activeId = pickFallbackActive();
            emit();
        };
    }

    // 已登记窗口只更新元数据，保留原来的顺序与 MRU 时间。
    let changed = false;
    const nextTitle = meta.title || existing.title;
    if (existing.title !== nextTitle) {
        existing.title = nextTitle;
        changed = true;
    }
    if (meta.appId !== undefined) {
        const nextAppId = meta.appId ? String(meta.appId) : null;
        if (existing.appId !== nextAppId) {
            existing.appId = nextAppId;
            changed = true;
        }
    }
    if (meta.icon !== undefined && existing.icon !== meta.icon) {
        existing.icon = meta.icon;
        changed = true;
    }
    if (meta.iconColor !== undefined && existing.iconColor !== !!meta.iconColor) {
        existing.iconColor = !!meta.iconColor;
        changed = true;
    }
    if (meta.state && existing.state !== meta.state) {
        existing.state = meta.state;
        changed = true;
    }
    if (meta.activate) existing.activate = meta.activate;
    if (meta.minimize) existing.minimize = meta.minimize;
    if (meta.restore) existing.restore = meta.restore;
    if (meta.close) existing.close = meta.close;
    if (meta.getPreviewNode) existing.getPreviewNode = meta.getPreviewNode;
    if (meta.previewWidth) existing.previewWidth = meta.previewWidth;
    if (meta.previewHeight) existing.previewHeight = meta.previewHeight;
    if (changed) emit();

    return () => {
        if (windows.get(id) !== existing) return;
        windows.delete(id);
        if (activeId === id) activeId = pickFallbackActive();
        emit();
    };
};

export const updateSkyWindow = (id, patch) => {
    if (!id) return;
    const entry = windows.get(String(id));
    if (!entry || !patch) return;

    let changed = false;
    ['title', 'icon', 'state'].forEach(key => {
        if (patch[key] !== undefined && entry[key] !== patch[key]) {
            entry[key] = patch[key];
            changed = true;
        }
    });
    if (patch.iconColor !== undefined && entry.iconColor !== !!patch.iconColor) {
        entry.iconColor = !!patch.iconColor;
        changed = true;
    }
    if (changed) emit();
};

export const unregisterSkyWindow = id => {
    if (!id) return;
    const key = String(id);
    const entry = windows.get(key);
    if (!entry) return;
    windows.delete(key);
    if (activeId === key) activeId = pickFallbackActive();
    emit();
};

export const setSkyWindowActive = id => {
    if (!id) return;
    const key = String(id);
    const entry = windows.get(key);
    if (!entry || activeId === key) return;
    activeId = key;
    entry.lastActiveAt = ++activeTick;
    emit();
};

export const clearSkyWindowActive = id => {
    if (!id || activeId !== String(id)) return;
    activeId = pickFallbackActive();
    emit();
};

export const subscribeSkyWindows = listener => {
    if (typeof listener !== 'function') return () => {};
    listeners.add(listener);
    listener(snapshot());
    return () => {
        listeners.delete(listener);
    };
};

/**
 * 等待某个窗口完成挂载后再置顶。
 *
 * React 的 setOpen(true) 到 Win11Window 真正 registerSkyWindow 之间隔着一次
 * 提交/副作用，不能在 setState 的同一帧直接取登记表。这里在登记表上等目标
 * 窗口出现；窗口已经存在时立即激活，返回一个可取消的清理函数。
 *
 * @param {string} id 窗口 id
 * @param {number} [timeout] 等待新窗口登记的最长时间（毫秒）
 * @returns {Function} 取消等待的清理函数
 */
export const activateSkyWindowWhenReady = (id, timeout = 1500) => {
    if (!id || typeof window === 'undefined') return () => {};
    const key = String(id);
    let timer = 0;
    let unsubscribe = null;
    let settled = false;

    const tryActivate = () => {
        const entry = windows.get(key);
        // 正在关闭的窗口还留在登记表里，但 state 已经是 closed；必须等新的
        // 实例登记完成，不能把正在退场的窗口重新拉回前台。
        if (!entry || entry.state === 'closed' || typeof entry.activate !== 'function') {
            return false;
        }
        entry.activate();
        return true;
    };

    const stop = () => {
        if (settled) return;
        settled = true;
        if (timer) window.clearTimeout(timer);
        if (unsubscribe) unsubscribe();
    };

    const check = () => {
        if (settled) return;
        if (tryActivate()) stop();
    };

    check();
    if (settled) return stop;

    unsubscribe = subscribeSkyWindows(check);
    if (settled) {
        // subscribeSkyWindows 会同步回调一次，可能在上面的 unsubscribe
        // 赋值前就已经完成激活；这里补一次取消订阅。
        unsubscribe();
        return stop;
    }
    timer = window.setTimeout(stop, timeout);
    return stop;
};

/**
 * 统一的“打开 / 唤起窗口”入口。
 *
 * - 窗口已存在且未关闭：恢复最小化并置顶，不再重复创建；
 * - 窗口不存在或正在关闭：执行 open() 打开，并等到新实例登记后置顶；
 * - 调用方传 open() 只负责把 React 的 open state 设为 true，不负责聚焦。
 *
 * 返回 true 表示命中了已有窗口，false 表示走了新打开流程。
 *
 * @param {string} id 窗口 id
 * @param {Function} [open] 新打开窗口时设置 React open state 的回调
 * @returns {boolean} 是否命中了已有窗口
 */
export const openSkyWindow = (id, open) => {
    if (!id) return false;
    const key = String(id);
    const entry = windows.get(key);
    if (entry && entry.state !== 'closed' && typeof entry.activate === 'function') {
        entry.activate();
        return true;
    }
    if (typeof open === 'function') open();
    activateSkyWindowWhenReady(key);
    return false;
};

export const getSkyWindow = id => {
    const entry = windows.get(String(id));
    return entry ? cloneEntry(entry) : null;
};

export const getSkyWindows = () => snapshot();

export const getOpenSkyWindows = () => snapshot().filter(entry => entry.state !== 'closed');

export const getActiveSkyWindowId = () => activeId;

if (typeof window !== 'undefined') {
    // 便于插件窗口/调试面板在运行时查看当前登记结果，不作为业务接口使用。
    window.__skyWindowRegistry = {
        getWindows: getSkyWindows,
        getActiveId: getActiveSkyWindowId
    };
}
