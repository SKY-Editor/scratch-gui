import React, {useCallback, useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {
    SKY_WINDOW_PREVIEW_STATE_EVENT
} from './sky-window-preview.jsx';
import {
    SKY_WINDOW_STATE_CLOSED,
    SKY_WINDOW_STATE_EVENT
} from '../../lib/sky-window-state-events.js';
import styles from './sky-dock-hover-label.css';

// 名称提示与 Dock 外沿保持 8px，和窗口悬停预览使用同一间距；
// 相对于 36px 图标本身则留出 16px，避免贴着图标或覆盖 Dock 边框。
const DOCK_LABEL_GAP = 8;
const VIEWPORT_EDGE_GAP = 8;
const MIN_LABEL_WIDTH = 80;
const SHOW_DELAY = 180;
const HOVER_LABEL_SELECTOR = '[data-sky-dock-hover-label]';
const DOCK_SELECTOR = '[class*="tab-list-sky-dock"]';

const getClosestTab = target => (
    target && typeof target.closest === 'function' ?
        target.closest(HOVER_LABEL_SELECTOR) :
        null
);

// 只有未打开的应用显示名称提示：
// - 窗口型图标有 data-window-state，仅 closed 时显示；
// - 没有窗口状态的入口（如搜索）属于随点随开，始终按未打开处理。
const getEligibleLabel = tab => {
    if (!tab || !tab.isConnected) return '';
    const label = tab.getAttribute('data-sky-dock-hover-label');
    if (!label) return '';
    const windowState = tab.getAttribute('data-window-state');
    if (windowState && windowState !== SKY_WINDOW_STATE_CLOSED) return '';
    return label;
};

const getTooltipPosition = tab => {
    const tabRect = tab.getBoundingClientRect();
    const dock = tab.closest(DOCK_SELECTOR);
    const anchorRight = dock ?
        Math.max(tabRect.right, dock.getBoundingClientRect().right) :
        tabRect.right;
    const preferredLeft = anchorRight + DOCK_LABEL_GAP;
    const maxLeft = Math.max(
        VIEWPORT_EDGE_GAP,
        window.innerWidth - MIN_LABEL_WIDTH - VIEWPORT_EDGE_GAP
    );
    const left = Math.min(preferredLeft, maxLeft);
    const halfHeight = 18;
    const centerY = tabRect.top + (tabRect.height / 2);
    const top = Math.max(
        VIEWPORT_EDGE_GAP + halfHeight,
        Math.min(centerY, window.innerHeight - VIEWPORT_EDGE_GAP - halfHeight)
    );
    return {
        left,
        top,
        maxWidth: Math.max(40, window.innerWidth - left - VIEWPORT_EDGE_GAP)
    };
};

/**
 * Dock 未打开应用的悬浮名称提示。
 *
 * 提示通过 portal 挂到 body，避免被 Dock 自身的 overflow 裁切；
 * 位置固定在图标右侧，并与窗口悬停预览互斥，避免两个浮层同时叠在 Dock 右边。
 * @returns {React.ReactNode} 名称提示 portal
 */
const SkyDockHoverLabel = () => {
    const [tooltip, setTooltip] = useState(null);
    const pendingTabRef = useRef(null);
    const showTimerRef = useRef(null);
    const activeTabRef = useRef(null);
    const hoveredTabRef = useRef(null);
    const previewActiveRef = useRef(false);
    const revalidateFrameRef = useRef(null);

    const clearShowTimer = useCallback(() => {
        if (showTimerRef.current) {
            clearTimeout(showTimerRef.current);
            showTimerRef.current = null;
        }
    }, []);

    const cancelPending = useCallback(() => {
        clearShowTimer();
        pendingTabRef.current = null;
    }, [clearShowTimer]);

    const hide = useCallback(() => {
        cancelPending();
        activeTabRef.current = null;
        setTooltip(current => (current ? null : current));
    }, [cancelPending]);

    const scheduleShow = useCallback(tab => {
        clearShowTimer();
        pendingTabRef.current = tab;
        showTimerRef.current = setTimeout(() => {
            showTimerRef.current = null;
            if (pendingTabRef.current !== tab) return;
            pendingTabRef.current = null;
            if (previewActiveRef.current) return;
            const label = getEligibleLabel(tab);
            if (!label) return;
            activeTabRef.current = tab;
            setTooltip({
                label,
                ...getTooltipPosition(tab)
            });
        }, SHOW_DELAY);
    }, [clearShowTimer]);

    useEffect(() => {
        const resetHover = () => {
            hoveredTabRef.current = null;
            hide();
        };

        const handleMouseOver = event => {
            const tab = getClosestTab(event.target);
            if (!tab) {
                resetHover();
                return;
            }
            const label = getEligibleLabel(tab);
            if (!label) {
                resetHover();
                return;
            }
            if (hoveredTabRef.current === tab &&
                (pendingTabRef.current === tab || activeTabRef.current === tab)) {
                return;
            }
            hoveredTabRef.current = tab;
            if (previewActiveRef.current) {
                if (pendingTabRef.current || activeTabRef.current) hide();
                return;
            }
            if (activeTabRef.current === tab) return;
            hide();
            scheduleShow(tab);
        };

        const handleMouseOut = event => {
            const tab = getClosestTab(event.target);
            if (!tab) return;
            const related = event.relatedTarget;
            if (related && tab.contains(related)) return;
            if (hoveredTabRef.current === tab) hoveredTabRef.current = null;
            if (pendingTabRef.current === tab) {
                clearShowTimer();
                pendingTabRef.current = null;
            }
            if (activeTabRef.current === tab) {
                activeTabRef.current = null;
                setTooltip(current => (current ? null : current));
            }
        };

        const handleDockPress = event => {
            if (!getClosestTab(event.target)) return;
            resetHover();
        };

        const handleKeyDown = event => {
            if (event.key === 'Escape') resetHover();
        };

        const handleViewportChange = () => {
            if (hoveredTabRef.current || pendingTabRef.current || activeTabRef.current) {
                resetHover();
            }
        };

        // 固定入口的窗口状态由 Gui 直接改 DOM 上的 data-window-state，
        // 这里等这一轮监听器跑完后的下一帧再读取最新状态。
        const handleWindowState = () => {
            if (revalidateFrameRef.current) {
                cancelAnimationFrame(revalidateFrameRef.current);
            }
            revalidateFrameRef.current = requestAnimationFrame(() => {
                revalidateFrameRef.current = null;
                const hovered = hoveredTabRef.current;
                if (hovered && !getEligibleLabel(hovered)) {
                    resetHover();
                    return;
                }
                if (pendingTabRef.current && !getEligibleLabel(pendingTabRef.current)) {
                    cancelPending();
                }
                if (activeTabRef.current && !getEligibleLabel(activeTabRef.current)) {
                    hide();
                }
            });
        };

        const handlePreviewState = event => {
            const active = !!(event && event.detail && event.detail.active);
            previewActiveRef.current = active;
            if (active) {
                cancelPending();
                activeTabRef.current = null;
                setTooltip(current => (current ? null : current));
                return;
            }
            const hovered = hoveredTabRef.current;
            if (!hovered) return;
            let stillHovered = false;
            try {
                stillHovered = hovered.matches(':hover');
            } catch (error) {
                stillHovered = false;
            }
            if (stillHovered && getEligibleLabel(hovered)) {
                scheduleShow(hovered);
            }
        };

        document.addEventListener('mouseover', handleMouseOver, true);
        document.addEventListener('mouseout', handleMouseOut, true);
        document.addEventListener('mousedown', handleDockPress, true);
        document.addEventListener('contextmenu', handleDockPress, true);
        document.addEventListener('scroll', handleViewportChange, true);
        window.addEventListener('resize', handleViewportChange);
        window.addEventListener('blur', handleViewportChange);
        window.addEventListener('keydown', handleKeyDown, true);
        window.addEventListener(SKY_WINDOW_STATE_EVENT, handleWindowState);
        window.addEventListener(SKY_WINDOW_PREVIEW_STATE_EVENT, handlePreviewState);
        return () => {
            document.removeEventListener('mouseover', handleMouseOver, true);
            document.removeEventListener('mouseout', handleMouseOut, true);
            document.removeEventListener('mousedown', handleDockPress, true);
            document.removeEventListener('contextmenu', handleDockPress, true);
            document.removeEventListener('scroll', handleViewportChange, true);
            window.removeEventListener('resize', handleViewportChange);
            window.removeEventListener('blur', handleViewportChange);
            window.removeEventListener('keydown', handleKeyDown, true);
            window.removeEventListener(SKY_WINDOW_STATE_EVENT, handleWindowState);
            window.removeEventListener(SKY_WINDOW_PREVIEW_STATE_EVENT, handlePreviewState);
            clearShowTimer();
            if (revalidateFrameRef.current) {
                cancelAnimationFrame(revalidateFrameRef.current);
                revalidateFrameRef.current = null;
            }
        };
    }, [cancelPending, clearShowTimer, hide, scheduleShow]);

    if (!tooltip || typeof document === 'undefined' || !document.body) return null;

    return createPortal((
        <div
            className={styles.tooltip}
            role="tooltip"
            style={{
                left: `${tooltip.left}px`,
                top: `${tooltip.top}px`,
                maxWidth: `${tooltip.maxWidth}px`
            }}
        >
            {tooltip.label}
        </div>
    ), document.body);
};

export default SkyDockHoverLabel;
