import React, {useCallback, useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import classNames from 'classnames';
import {
    getActiveSkyWindowId,
    getOpenSkyWindows,
    SKY_DEFAULT_WINDOW_ICON,
    subscribeSkyWindows
} from '../../lib/sky-window-registry.js';
import styles from './sky-window-switcher.css';

const sortByRecent = list => [...list].sort((a, b) => b.lastActiveAt - a.lastActiveAt);

const isTypingTarget = target => {
    if (!target || target.nodeType !== 1) return false;
    if (target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]')) return true;
    return !!target.closest('.monaco-editor');
};

const WindowIcon = ({entry}) => {
    const icon = entry.icon || SKY_DEFAULT_WINDOW_ICON;
    if (entry.iconColor) {
        return (
            <img
                alt=""
                className={styles.iconImage}
                draggable={false}
                src={icon}
            />
        );
    }
    return (
        <span
            className={styles.iconMask}
            style={{
                WebkitMaskImage: `url("${icon}")`,
                maskImage: `url("${icon}")`
            }}
        />
    );
};

/**
 * Shift+Tab 窗口切换器。
 *
 * 交互口径接近 Windows 的任务切换：
 * - 第一次 Shift+Tab 打开浮层，显示当前所有打开的窗口（最近使用的排在前面）；
 * - 浮层打开后继续 Shift+Tab / Tab / 方向键在窗口间移动；
 * - Enter 或点击卡片切到对应窗口，Esc 或点击空白处关闭。
 *
 * 只在 sky-editor 的竖向布局挂载；输入框/代码编辑器内保留系统原生的反向 Tab。
 */
const SkyWindowSwitcher = () => {
    const [open, setOpen] = useState(false);
    const [windows, setWindows] = useState([]);
    const [selectedId, setSelectedId] = useState(null);
    const openRef = useRef(false);
    const windowsRef = useRef([]);
    const selectedRef = useRef(null);
    const dialogRef = useRef(null);
    const previousFocusRef = useRef(null);

    const publishWindows = useCallback(list => {
        const next = sortByRecent(list.filter(entry => entry.state !== 'closed'));
        windowsRef.current = next;
        setWindows(next);
        setSelectedId(prev => {
            const stillThere = prev && next.some(entry => entry.id === prev);
            if (stillThere) return prev;
            const active = getActiveSkyWindowId();
            const initial = next.some(entry => entry.id === active) ? active : (next[0] ? next[0].id : null);
            selectedRef.current = initial;
            return initial;
        });
    }, []);

    const closeSwitcher = useCallback((restoreFocus = true) => {
        openRef.current = false;
        setOpen(false);
        setSelectedId(null);
        selectedRef.current = null;
        if (restoreFocus) {
            const previous = previousFocusRef.current;
            window.setTimeout(() => {
                if (previous && typeof previous.focus === 'function' && document.contains(previous)) {
                    previous.focus();
                }
            }, 0);
        }
    }, []);

    const selectWindow = useCallback(id => {
        selectedRef.current = id;
        setSelectedId(id);
    }, []);

    const cycle = useCallback(delta => {
        const list = windowsRef.current;
        if (!list.length) return;
        const currentIndex = list.findIndex(entry => entry.id === selectedRef.current);
        const nextIndex = currentIndex === -1 ?
            (delta > 0 ? 0 : list.length - 1) :
            (currentIndex + delta + list.length) % list.length;
        selectWindow(list[nextIndex].id);
    }, [selectWindow]);

    const activateWindow = useCallback(id => {
        const entry = windowsRef.current.find(item => item.id === id);
        closeSwitcher(false);
        if (entry && typeof entry.activate === 'function') {
            entry.activate();
        }
    }, [closeSwitcher]);

    const openSwitcher = useCallback(() => {
        previousFocusRef.current = document.activeElement;
        const list = sortByRecent(getOpenSkyWindows());
        windowsRef.current = list;
        setWindows(list);
        const active = getActiveSkyWindowId();
        const initial = list.some(entry => entry.id === active) ? active : (list[0] ? list[0].id : null);
        selectedRef.current = initial;
        setSelectedId(initial);
        openRef.current = true;
        setOpen(true);
    }, []);

    useEffect(() => {
        const handleKeyDown = event => {
            if (event.isComposing) return;

            // 输入控件、代码编辑器内保留系统反向 Tab，不抢用户的焦点导航。
            if (event.key === 'Tab' && event.shiftKey &&
                !event.ctrlKey && !event.metaKey && !event.altKey &&
                !isTypingTarget(event.target)) {
                event.preventDefault();
                event.stopPropagation();
                if (!openRef.current) openSwitcher();
                else cycle(-1);
                return;
            }

            if (!openRef.current) return;

            if (event.key === 'Escape') {
                event.preventDefault();
                closeSwitcher();
                return;
            }
            if (event.key === 'Tab') {
                event.preventDefault();
                event.stopPropagation();
                cycle(event.shiftKey ? -1 : 1);
                return;
            }
            if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
                event.preventDefault();
                cycle(1);
                return;
            }
            if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
                event.preventDefault();
                cycle(-1);
                return;
            }
            if (event.key === 'Enter' && selectedRef.current) {
                event.preventDefault();
                activateWindow(selectedRef.current);
            }
        };

        window.addEventListener('keydown', handleKeyDown, true);
        return () => window.removeEventListener('keydown', handleKeyDown, true);
    }, [activateWindow, closeSwitcher, cycle, openSwitcher]);

    useEffect(() => {
        if (!open) return undefined;
        const unsubscribe = subscribeSkyWindows(publishWindows);
        requestAnimationFrame(() => {
            if (dialogRef.current) dialogRef.current.focus();
        });
        return unsubscribe;
    }, [open, publishWindows]);

    useEffect(() => () => {
        openRef.current = false;
    }, []);

    if (!open) return null;

    return createPortal(
        <div
            className={styles.overlay}
            onMouseDown={event => {
                if (event.target === event.currentTarget) closeSwitcher();
            }}
        >
            <div
                aria-label="切换窗口"
                aria-modal="true"
                className={styles.dialog}
                ref={dialogRef}
                role="dialog"
                tabIndex={-1}
            >
                <div className={styles.header}>
                    <span>切换窗口</span>
                    <span className={styles.count}>
                        {windows.length ? `${windows.length} 个已打开窗口` : '当前没有打开的窗口'}
                    </span>
                </div>
                {windows.length ? (
                    <div className={styles.grid}>
                        {windows.map(entry => (
                            <button
                                aria-current={entry.id === selectedId ? 'true' : undefined}
                                className={classNames(styles.card, {
                                    [styles.cardSelected]: entry.id === selectedId
                                })}
                                key={entry.id}
                                onClick={() => activateWindow(entry.id)}
                                onMouseEnter={() => selectWindow(entry.id)}
                                tabIndex={-1}
                                title={entry.title}
                                type="button"
                            >
                                <span className={styles.iconWrap}>
                                    <WindowIcon entry={entry} />
                                </span>
                                <span className={styles.title}>{entry.title}</span>
                                <span className={styles.meta}>
                                    {entry.state === 'minimized' ? '已最小化' : '已打开'}
                                </span>
                            </button>
                        ))}
                    </div>
                ) : (
                    <div className={styles.empty}>没有可切换的窗口</div>
                )}
                <div className={styles.footer}>
                    <span>Shift+Tab 切换</span>
                    <span>Enter 打开</span>
                    <span>Esc 关闭</span>
                </div>
            </div>
        </div>,
        document.body
    );
};

export default SkyWindowSwitcher;
