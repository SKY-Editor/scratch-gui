/* eslint-disable react/jsx-no-bind */
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import classNames from 'classnames';
import PropTypes from 'prop-types';
import {
    getSkyWindow,
    getSkyWindows,
    SKY_DEFAULT_WINDOW_ICON,
    subscribeSkyWindows
} from '../../lib/sky-window-registry.js';
import styles from './sky-window-preview.css';

// 预览采用纵向堆叠：每个窗口是一张独立卡片，卡片自身就是圆角底板，
// 内部中性色层只在 hover / focus 时出现。标题栏、关闭按钮、字号都保持
// 正常尺寸，不能对整个卡片做 transform: scale()，否则控件会一起被放大。
const THUMB_WIDTH = 160;
const THUMB_HEIGHT = 116;
const HEADER_HEIGHT = 24;
const HEADER_GAP = 4;
const CARD_PADDING = 6;
const CARD_BORDER = 1;
const CARD_GAP = 8;
const CARD_WIDTH = THUMB_WIDTH + ((CARD_PADDING + CARD_BORDER) * 2);
const CARD_HEIGHT = HEADER_HEIGHT + HEADER_GAP + THUMB_HEIGHT +
    ((CARD_PADDING + CARD_BORDER) * 2);
const OPEN_DELAY = 80;
const CLOSE_DELAY = 120;
// 关闭时让面板再向左多走 4px，保证右缘完全越过 Dock 右边界后才卸载。
const CLOSE_LANDING_MARGIN = 4;
// 预览框的裁剪容器需要给卡片阴影留一点上下空间；左侧从 Dock 右缘的
// 8px 留白之后开始裁，保证预览与 Dock 之间始终有固定间距。
const CLIP_SHADOW_PAD = 24;
// 预览卡片与 Dock 栏之间固定留 8px，避免卡片贴着 Dock 边框。
const DOCK_PREVIEW_GAP = 8;
const ENTER_DURATION = 180;
const EXIT_DURATION = 140;
const SKY_WINDOW_PREVIEW_TOGGLE_EVENT = 'sky-window-preview-toggle';
const SKY_WINDOW_PREVIEW_CLOSE_EVENT = 'sky-window-preview-close';
// 预览面板打开/完全收起时广播，供 Dock 未打开应用的名称提示避让。
const SKY_WINDOW_PREVIEW_STATE_EVENT = 'sky-window-preview-state';

const emitPreviewState = (active, appId) => {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(new CustomEvent(SKY_WINDOW_PREVIEW_STATE_EVENT, {
        detail: {active, appId: appId || null}
    }));
};

const WindowIcon = ({icon, iconColor}) => {
    const source = icon || SKY_DEFAULT_WINDOW_ICON;
    if (iconColor) {
        return (
            <img
                alt=""
                className={styles.iconImage}
                draggable={false}
                src={source}
            />
        );
    }
    return (
        <span
            className={styles.iconMask}
            style={{
                WebkitMaskImage: `url("${source}")`,
                maskImage: `url("${source}")`
            }}
        />
    );
};

WindowIcon.propTypes = {
    icon: PropTypes.string,
    iconColor: PropTypes.bool
};

WindowIcon.defaultProps = {
    icon: '',
    iconColor: false
};

// 把真实窗口 DOM 克隆成缩略图。
//
// 不用截图库：窗口最小化后内容仍完整保留在 DOM 中，直接克隆可以保留标题栏、
// 主题、文字、Blockly 画布和大多数布局；canvas 单独复制位图，避免预览里
// 舞台/画布变成空白。克隆节点 pointer-events 全部关闭，不会触发原窗口事件。
const buildPreview = (entry, source, targetWidth, maxHeight) => {
    if (!source || !source.cloneNode) return null;

    const width = source.offsetWidth ||
        entry.previewWidth ||
        parseFloat(source.style && source.style.width) ||
        900;
    const height = source.offsetHeight ||
        entry.previewHeight ||
        parseFloat(source.style && source.style.height) ||
        600;
    if (!width || !height) return null;

    const node = source.cloneNode(true);

    // 去掉最小化视觉状态，让克隆内容以完整窗口形态显示在缩略图里。
    Array.from(node.classList).forEach(className => {
        if (className.includes('win11-minimized')) node.classList.remove(className);
    });
    node.removeAttribute('data-window-minimized');
    node.removeAttribute('inert');
    node.removeAttribute('tabindex');
    node.setAttribute('aria-hidden', 'true');
    node.classList.add(styles.previewCloneRoot);
    // 克隆节点不能把原窗口的 id 带进来，否则会污染全局 id 查询。
    node.querySelectorAll('[id]').forEach(element => element.removeAttribute('id'));

    node.style.position = 'absolute';
    node.style.left = '0';
    node.style.top = '0';
    node.style.width = `${width}px`;
    node.style.height = `${height}px`;
    node.style.minWidth = '0';
    node.style.minHeight = '0';
    node.style.maxWidth = 'none';
    node.style.maxHeight = 'none';
    node.style.margin = '0';
    node.style.transform = 'none';
    node.style.opacity = '1';
    node.style.visibility = 'visible';
    node.style.display = 'flex';
    node.style.pointerEvents = 'none';
    node.style.zIndex = '0';
    node.style.animation = 'none';
    node.style.transition = 'none';

    // 表单控件的 value/checked 不是 HTML 属性，cloneNode 不会自动带过去。
    const sourceFields = source.querySelectorAll('input, textarea, select');
    const clonedFields = node.querySelectorAll('input, textarea, select');
    sourceFields.forEach((field, index) => {
        const target = clonedFields[index];
        if (!target) return;
        try {
            if (field.type === 'checkbox' || field.type === 'radio') {
                target.checked = field.checked;
            } else {
                target.value = field.value;
            }
        } catch (error) {
            // 只读/特殊控件忽略即可，预览不承担编辑职责。
        }
        target.tabIndex = -1;
    });
    node.querySelectorAll('button, a, [tabindex]').forEach(element => {
        element.tabIndex = -1;
    });
    node.querySelectorAll('[autofocus]').forEach(element => {
        element.removeAttribute('autofocus');
    });

    // 克隆 canvas 位图；toDataURL 可能受跨域污染，失败时保留空白 canvas。
    const sourceCanvases = source.querySelectorAll('canvas');
    const clonedCanvases = node.querySelectorAll('canvas');
    sourceCanvases.forEach((canvas, index) => {
        const target = clonedCanvases[index];
        if (!target) return;
        target.width = canvas.width;
        target.height = canvas.height;
        try {
            const context = target.getContext('2d');
            if (context) context.drawImage(canvas, 0, 0);
        } catch (error) {
            // 跨域 / WebGL 画布无法复制时保持空白，不影响其余窗口内容。
        }
    });

    // 宽度锁死为 targetWidth：窗口再宽/再窄，卡片左右都不变；
    // 高度按窗口自身比例算，超出缩略图高度时从底部裁切。
    const scale = targetWidth / width;
    const contentHeight = height * scale;
    const frameHeight = Math.max(
        1,
        Math.min(contentHeight, maxHeight)
    );
    node.style.transform = `scale(${scale})`;
    node.style.transformOrigin = 'top left';
    return {
        node,
        width: targetWidth,
        height: frameHeight,
        contentHeight,
        scale
    };
};

// 单张预览卡：圆角底板 + 内部中性色状态层；状态层与底板同尺寸，
// 只在鼠标进入整张卡片时出现。关闭按钮随卡片 hover / 自身 hover /
// focus-visible 显示，点击区域始终保留。
const PreviewCard = ({card, onActivate, onClose}) => {
    const hostRef = useRef(null);

    useEffect(() => {
        const host = hostRef.current;
        if (!host || !card.node) return () => {};
        host.innerHTML = '';
        host.appendChild(card.node);
        return () => {
            if (card.node.parentNode === host) host.removeChild(card.node);
        };
    }, [card]);

    const handleKeyDown = event => {
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onActivate(card.id);
        }
    };

    return (
        <div
            className={styles.previewCard}
            style={{
                height: `${CARD_HEIGHT}px`,
                width: `${CARD_WIDTH}px`
            }}
        >
            <span
                aria-hidden="true"
                className={styles.previewInner}
            />
            <div
                aria-label={card.title}
                className={styles.previewActivate}
                onClick={() => onActivate(card.id)}
                onKeyDown={handleKeyDown}
                role="button"
                tabIndex={0}
            >
                <span className={styles.header}>
                    <span className={styles.headerIcon}>
                        <WindowIcon
                            icon={card.icon}
                            iconColor={card.iconColor}
                        />
                    </span>
                    <span className={styles.headerTitle}>{card.title}</span>
                </span>
                <span
                    className={styles.thumb}
                    style={{height: `${THUMB_HEIGHT}px`}}
                >
                    {card.node && card.width ? (
                        <span
                            className={styles.cloneFrame}
                            style={{
                                width: `${card.width}px`,
                                height: `${card.height}px`
                            }}
                        >
                            <span
                                className={styles.cloneHost}
                                ref={hostRef}
                            />
                        </span>
                    ) : (
                        <span className={styles.fallback}>
                            <WindowIcon
                                icon={card.icon}
                                iconColor={card.iconColor}
                            />
                        </span>
                    )}
                </span>
            </div>
            <button
                aria-label={`关闭 ${card.title}`}
                className={styles.previewClose}
                onClick={event => {
                    event.stopPropagation();
                    onClose(card.id);
                }}
                type="button"
            >
                <svg
                    aria-hidden="true"
                    fill="none"
                    height="10"
                    viewBox="0 0 10 10"
                    width="10"
                >
                    <path
                        d="M1.5 1.5l7 7M8.5 1.5l-7 7"
                        stroke="currentColor"
                        strokeLinecap="round"
                        strokeWidth="1.4"
                    />
                </svg>
            </button>
        </div>
    );
};

PreviewCard.propTypes = {
    card: PropTypes.shape({
        id: PropTypes.string.isRequired,
        title: PropTypes.string,
        icon: PropTypes.string,
        iconColor: PropTypes.bool,
        node: PropTypes.object,
        width: PropTypes.number,
        height: PropTypes.number
    }).isRequired,
    onActivate: PropTypes.func.isRequired,
    onClose: PropTypes.func.isRequired
};

const SkyWindowHoverPreview = ({suppressedWindowId}) => {
    const [previews, setPreviews] = useState(null);
    const [panelClosing, setPanelClosing] = useState(false);
    // 每次真正打开一组预览时递增，用 key 让面板重新挂载并从 Dock 下方进场；
    // 关闭时不能改变这个 key，否则退出动画会被新节点打断。
    const [panelInstance, setPanelInstance] = useState(0);
    const [anchorRect, setAnchorRect] = useState(null);
    const [dockRect, setDockRect] = useState(null);
    const panelRef = useRef(null);
    const activeKeyRef = useRef(null);
    // 点击 Dock 图标展开的预览是「钉住」状态：鼠标移出按钮既不收起，
    // 也不触发其它图标的悬停预览；再次点击同一图标才关闭。
    const pinnedRef = useRef(false);
    const pendingKeyRef = useRef(null);
    const openTimerRef = useRef(null);
    const closeTimerRef = useRef(null);
    const exitTimerRef = useRef(null);
    // 关闭单张卡片后面板会变窄，鼠标可能正好落到面板外；此时不要立刻
    // 当成“移出预览”收起，否则用户点一次关闭按钮会把整个预览关掉。
    const ignorePanelLeaveRef = useRef(0);
    const cacheRef = useRef(new Map());

    const clearOpenTimer = useCallback(() => {
        if (openTimerRef.current) {
            clearTimeout(openTimerRef.current);
            openTimerRef.current = null;
        }
        pendingKeyRef.current = null;
    }, []);

    const clearCloseTimer = useCallback(() => {
        if (closeTimerRef.current) {
            clearTimeout(closeTimerRef.current);
            closeTimerRef.current = null;
        }
    }, []);

    const clearExitTimer = useCallback(() => {
        if (exitTimerRef.current) {
            clearTimeout(exitTimerRef.current);
            exitTimerRef.current = null;
        }
    }, []);

    const finishClose = useCallback(() => {
        clearExitTimer();
        const closedAppId = activeKeyRef.current;
        activeKeyRef.current = null;
        pinnedRef.current = false;
        setPreviews(null);
        setAnchorRect(null);
        setDockRect(null);
        setPanelClosing(false);
        emitPreviewState(false, closedAppId);
    }, [clearExitTimer]);

    const closePreview = useCallback((immediate = false) => {
        clearOpenTimer();
        clearCloseTimer();
        clearExitTimer();
        if (immediate) {
            // 点击预览或关闭最后一张卡片时直接原地收起，不滑向 Dock、也不等退场动画。
            finishClose();
            return;
        }
        if (!activeKeyRef.current) return;
        activeKeyRef.current = null;
        pinnedRef.current = false;
        setPanelClosing(true);
        // 正常情况下由 animationend 结束；这个定时器只做 reduced-motion /
        // 动画事件丢失时的兜底，不能早于 CSS 动画时长。
        exitTimerRef.current = setTimeout(finishClose, EXIT_DURATION + 80);
    }, [clearCloseTimer, clearExitTimer, clearOpenTimer, finishClose]);

    // Dock 按钮的右键菜单打开时，只压掉该按钮自己的预览。
    useEffect(() => {
        if (!suppressedWindowId) return;
        if (pendingKeyRef.current === suppressedWindowId) {
            clearOpenTimer();
        }
        if (activeKeyRef.current === suppressedWindowId) {
            closePreview();
        }
    }, [suppressedWindowId, clearOpenTimer, closePreview]);

    const scheduleClose = useCallback(() => {
        clearCloseTimer();
        if (!activeKeyRef.current) return;
        closeTimerRef.current = setTimeout(() => closePreview(), CLOSE_DELAY);
    }, [clearCloseTimer, closePreview]);

    // 钉住的预览只有在再次点击 Dock 图标时才收起；面板自身移出也不收起。
    const handlePanelMouseLeave = useCallback(() => {
        if (pinnedRef.current) return;
        if (Date.now() < ignorePanelLeaveRef.current) return;
        scheduleClose();
    }, [scheduleClose]);

    // 取某个 Dock 图标对应的窗口分组：appId 相同、且还没有真正关闭的窗口。
    // 排序沿用窗口登记表的注册顺序（旧 → 新），与预览的排布方向一致。
    const getWindowGroup = useCallback(appId => getSkyWindows().filter(entry => (
        entry.state !== 'closed' &&
        (entry.appId || entry.id) === appId
    )), []);

    const openPreview = useCallback((tab, options = {}) => {
        clearOpenTimer();
        clearCloseTimer();
        clearExitTimer();
        ignorePanelLeaveRef.current = 0;

        if (!tab) return;
        const windowId = tab.getAttribute('data-window-id');
        const appId = tab.getAttribute('data-app-id') || windowId;
        if (!appId) return;

        const entries = getWindowGroup(appId);
        if (entries.length === 0) return;

        const anchor = tab.getBoundingClientRect();
        const dock = tab.closest('[class*="tab-list-sky-dock"]');
        const nextDockRect = dock ? dock.getBoundingClientRect() : anchor;
        const wasOpen = !!activeKeyRef.current;
        const cards = [];
        entries.forEach(entry => {
            const source = typeof entry.getPreviewNode === 'function' ? entry.getPreviewNode() : null;
            const sourceWidth = source ? source.offsetWidth : 0;
            const sourceHeight = source ? source.offsetHeight : 0;
            const cached = cacheRef.current.get(entry.id);
            const built = cached &&
                cached.source === source &&
                cached.width === sourceWidth &&
                cached.height === sourceHeight &&
                cached.targetWidth === THUMB_WIDTH &&
                cached.maxHeight === THUMB_HEIGHT ?
                cached.value :
                null;
            let preview = built;
            if (!preview && source) {
                preview = buildPreview(entry, source, THUMB_WIDTH, THUMB_HEIGHT);
                cacheRef.current.set(entry.id, {
                    source,
                    width: sourceWidth,
                    height: sourceHeight,
                    targetWidth: THUMB_WIDTH,
                    maxHeight: THUMB_HEIGHT,
                    value: preview
                });
            }
            cards.push({
                id: entry.id,
                title: entry.title || entry.id,
                icon: entry.icon,
                iconColor: entry.iconColor,
                node: preview ? preview.node : null,
                width: preview ? preview.width : THUMB_WIDTH,
                height: preview ? preview.height : THUMB_HEIGHT
            });
        });

        activeKeyRef.current = appId;
        pinnedRef.current = !!options.pinned;
        emitPreviewState(true, appId);
        setAnchorRect(anchor);
        setDockRect(nextDockRect);
        setPreviews(cards);
        setPanelClosing(false);
        // 已经从另一个 Dock 图标打开时，保留同一个面板节点，让卡片数量和
        // 纵向位置平滑过渡；只有从关闭状态重新打开才重挂载并播放进场动画。
        if (!wasOpen) setPanelInstance(value => value + 1);

        // 首次打开时面板由 CSS animation 从左侧滑入；切换不同预览时元素
        // 不卸载，只让 top/left/width 过渡到新位置，避免动画半路闪现。
    }, [clearCloseTimer, clearExitTimer, clearOpenTimer, getWindowGroup]);

    // Dock 上的多窗口图标点击：只展开/关闭预览，不再把整组窗口最小化。
    // 点击另一个多窗口图标时直接切换预览内容，保持不关闭并整体平移。
    useEffect(() => {
        const handleToggle = event => {
            const appId = event && event.detail && event.detail.appId;
            if (!appId) return;
            if (activeKeyRef.current === appId) {
                closePreview();
                return;
            }
            const selector = `button[data-app-id="${String(appId).replace(/"/g, '\\"')}"]`;
            const tab = document.querySelector(selector);
            if (tab) openPreview(tab, {pinned: true});
        };
        // 单窗口 Dock 图标直接最小化/还原时，顺手收起可能由悬停产生的
        // 同一应用预览，避免刚最小化就被预览重新盖住。
        const handleClose = event => {
            const appId = event && event.detail && event.detail.appId;
            if (appId && activeKeyRef.current !== appId) return;
            closePreview();
        };
        window.addEventListener(SKY_WINDOW_PREVIEW_TOGGLE_EVENT, handleToggle);
        window.addEventListener(SKY_WINDOW_PREVIEW_CLOSE_EVENT, handleClose);
        return () => {
            window.removeEventListener(SKY_WINDOW_PREVIEW_TOGGLE_EVENT, handleToggle);
            window.removeEventListener(SKY_WINDOW_PREVIEW_CLOSE_EVENT, handleClose);
        };
    }, [closePreview, openPreview]);

    // 某个被预览的窗口关闭后，只移除它自己的卡片；全部关完才收起面板。
    useEffect(() => {
        if (!previews) return () => {};
        return subscribeSkyWindows(list => {
            const aliveIds = new Set(list.filter(entry => entry.state !== 'closed').map(entry => entry.id));
            const remaining = previews.filter(card => aliveIds.has(card.id));
            if (remaining.length === previews.length) return;
            if (remaining.length === 0) {
                closePreview();
                return;
            }
            ignorePanelLeaveRef.current = Date.now() + 500;
            clearCloseTimer();
            setPreviews(remaining);
        });
    }, [previews, closePreview, clearCloseTimer]);

    useEffect(() => {
        const clearHoverTimers = () => {
            clearOpenTimer();
            clearCloseTimer();
        };

        const handleMouseOver = event => {
            const target = event.target;
            if (!target || !target.closest) return;

            if (panelRef.current && panelRef.current.contains(target)) {
                clearHoverTimers();
                return;
            }

            // 点击展开的预览已钉住：鼠标经过任何图标都不再切换/收起。
            if (pinnedRef.current && activeKeyRef.current) return;

            const tab = target.closest('button[data-window-id]');
            if (!tab) {
                // 面板刚因关闭一张卡片而收缩时，指针会落到下面的页面元素上；
                // 这段豁免期内不要把它当成主动移出预览。
                if (Date.now() < ignorePanelLeaveRef.current) return;
                // 指针移到侧栏或页面其它位置时，预览按 Windows 的行为延迟收起。
                if (activeKeyRef.current) scheduleClose();
                return;
            }

            const windowId = tab.getAttribute('data-window-id');
            const appId = tab.getAttribute('data-app-id') || windowId;
            if (tab.dataset && tab.dataset.skyHoverPreviewSuppressed === 'true') {
                clearOpenTimer();
                if (activeKeyRef.current === appId) closePreview();
                return;
            }
            if (windowId && windowId === suppressedWindowId) {
                clearOpenTimer();
                if (activeKeyRef.current === appId) closePreview();
                return;
            }

            const group = getWindowGroup(appId);
            // 打开的窗口和最小化窗口都显示预览；单个窗口也显示。
            if (group.length === 0) {
                if (activeKeyRef.current) scheduleClose();
                return;
            }

            if (appId === activeKeyRef.current) {
                clearHoverTimers();
                return;
            }

            clearOpenTimer();
            clearCloseTimer();
            pendingKeyRef.current = appId;
            openTimerRef.current = setTimeout(() => {
                openTimerRef.current = null;
                pendingKeyRef.current = null;
                // 入口在等待期间被点击过（单窗口直接最小化/还原）时，
                // 即使悬停计时器已经排队，也不能在点击后再弹出预览。
                if (tab.dataset && tab.dataset.skyHoverPreviewSuppressed === 'true') return;
                openPreview(tab);
            }, OPEN_DELAY);
        };

        const handleMouseOut = event => {
            const target = event.target;
            if (!target || !target.closest) return;
            if (pinnedRef.current && activeKeyRef.current) return;
            const tab = target.closest('button[data-window-id]');
            if (!tab) return;
            const related = event.relatedTarget;
            if (related && (
                tab.contains(related) ||
                (panelRef.current && panelRef.current.contains(related))
            )) return;
            const appId = tab.getAttribute('data-app-id') || tab.getAttribute('data-window-id');
            if (appId === activeKeyRef.current) {
                scheduleClose();
            } else if (appId === pendingKeyRef.current) {
                clearOpenTimer();
            }
        };

        document.addEventListener('mouseover', handleMouseOver, true);
        document.addEventListener('mouseout', handleMouseOut, true);
        return () => {
            document.removeEventListener('mouseover', handleMouseOver, true);
            document.removeEventListener('mouseout', handleMouseOut, true);
            clearHoverTimers();
            clearExitTimer();
        };
    }, [
        clearCloseTimer,
        clearExitTimer,
        clearOpenTimer,
        closePreview,
        getWindowGroup,
        openPreview,
        scheduleClose,
        suppressedWindowId
    ]);

    // 最小化窗口恢复/关闭后，清掉缓存里的旧 DOM，避免下一次预览引用已卸载节点。
    useEffect(() => {
        const unsubscribe = subscribeSkyWindows(list => {
            const aliveIds = new Set(list.map(entry => entry.id));
            Array.from(cacheRef.current.keys()).forEach(id => {
                if (!aliveIds.has(id)) cacheRef.current.delete(id);
            });
        });
        return unsubscribe;
    }, []);

    useEffect(() => () => {
        clearOpenTimer();
        clearCloseTimer();
        clearExitTimer();
    }, [clearCloseTimer, clearExitTimer, clearOpenTimer]);

    if (!previews || previews.length === 0) return null;

    const viewportHeight = typeof window === 'undefined' ? 0 : window.innerHeight;
    // 预览整体竖排：宽度只等于一张卡片，不再把多张卡横向铺开。
    // 卡片之间的间距也由列表负责，外层不再额外留左右 padding。
    const panelWidth = CARD_WIDTH;
    // Dock 从编辑器的顶部工具栏下方开始；预览不能越过这个上边界，
    // 否则多张卡片时第一张会被顶部工具栏裁掉。留出和 Dock 相同的 8px
    // 安全间距，保证预览顶部始终完整可见。
    const topLimit = Math.max(
        CLIP_SHADOW_PAD + DOCK_PREVIEW_GAP,
        (dockRect ? dockRect.top : 0) + DOCK_PREVIEW_GAP
    );
    const naturalPanelHeight = (previews.length * CARD_HEIGHT) +
        (CARD_GAP * Math.max(0, previews.length - 1));
    // 高度也要按安全上边界收缩，避免为了优先居中而把底部顶出视口。
    const maxPanelHeight = Math.max(
        CARD_HEIGHT,
        viewportHeight - topLimit - CLIP_SHADOW_PAD - DOCK_PREVIEW_GAP
    );
    const panelHeight = Math.min(naturalPanelHeight, maxPanelHeight);
    const needsScroll = naturalPanelHeight > panelHeight;
    const anchorCenter = anchorRect ?
        anchorRect.top + (anchorRect.height / 2) :
        (viewportHeight / 2);
    // 类似 Windows 任务栏预览：优先让整组预览围绕 Dock 图标垂直居中，
    // 空间不够时再贴住安全上边界；超过最大高度时列表内部滚动。
    const panelTop = Math.max(
        topLimit,
        Math.min(
            anchorCenter - (panelHeight / 2),
            viewportHeight - panelHeight - CLIP_SHADOW_PAD - DOCK_PREVIEW_GAP
        )
    );

    // 真正的裁剪容器：左边从 Dock 右缘开始，overflow:hidden 负责把
    // 面板在 Dock 下方的部分裁掉。这里不使用任何纯色蒙板，因此不会出现
    // 蒙板色号和页面背景不一致、或圆角处漏内容的问题。
    const dockRight = dockRect ? dockRect.right : (anchorRect ? anchorRect.right : 0);
    const clipLeft = Math.max(0, dockRight + DOCK_PREVIEW_GAP);
    const clipTop = Math.max(0, panelTop - CLIP_SHADOW_PAD);
    const panelTopInsideClip = panelTop - clipTop;

    const handlePanelAnimationEnd = event => {
        if (event.target !== event.currentTarget) return;
        if (!panelClosing) return;
        const animationName = String(event.animationName || '').toLowerCase();
        if (!animationName.includes('exit')) return;
        // 右侧完全进入 Dock 后才允许卸载。
        finishClose();
    };

    const activate = id => {
        const entry = getSkyWindow(id);
        if (entry && typeof entry.activate === 'function') entry.activate();
        // 点击预览后直接把整个预览原地收起，不保留面板，也不播放退场动画。
        closePreview(true);
    };

    const closeCard = id => {
        // 先给一次鼠标离开事件豁免：关闭窗口会触发布局变化，鼠标可能
        // 在面板收缩时落到外面。
        ignorePanelLeaveRef.current = Date.now() + 500;
        clearCloseTimer();
        const entry = getSkyWindow(id);
        if (entry && typeof entry.close === 'function') entry.close();
        const remaining = previews.filter(card => card.id !== id);
        if (remaining.length === 0) {
            // 关闭最后一张预览卡后直接原地收起，不播放滑动退场动画。
            closePreview(true);
            return;
        }
        setPreviews(remaining);
    };

    return createPortal(
        <div
            className={styles.clipViewport}
            style={{
                height: `${panelHeight + (CLIP_SHADOW_PAD * 2)}px`,
                left: `${clipLeft}px`,
                top: `${clipTop}px`
            }}
        >
            <div
                className={classNames(styles.panel, {
                    [styles.panelClosing]: panelClosing
                })}
                key={panelInstance}
                onAnimationEnd={handlePanelAnimationEnd}
                onMouseEnter={clearCloseTimer}
                onMouseLeave={handlePanelMouseLeave}
                ref={panelRef}
                style={{
                    '--sky-preview-enter-duration': `${ENTER_DURATION}ms`,
                    '--sky-preview-exit-duration': `${EXIT_DURATION}ms`,
                    '--sky-preview-exit': `${-panelWidth - CLOSE_LANDING_MARGIN}px`,
                    'height': `${panelHeight}px`,
                    'top': `${panelTopInsideClip}px`,
                    'width': `${panelWidth}px`
                }}
            >
                <span
                    className={styles.previewList}
                    style={{overflowY: needsScroll ? 'auto' : 'visible'}}
                >
                    {previews.map(card => (
                        <PreviewCard
                            key={card.id}
                            card={card}
                            onActivate={activate}
                            onClose={closeCard}
                        />
                    ))}
                </span>
            </div>
        </div>,
        document.body
    );
};

SkyWindowHoverPreview.propTypes = {
    suppressedWindowId: PropTypes.string
};

SkyWindowHoverPreview.defaultProps = {
    suppressedWindowId: null
};

export {
    SKY_WINDOW_PREVIEW_CLOSE_EVENT,
    SKY_WINDOW_PREVIEW_STATE_EVENT,
    SKY_WINDOW_PREVIEW_TOGGLE_EVENT
};
export default SkyWindowHoverPreview;
