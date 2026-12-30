import classNames from 'classnames';
import {Pin, PinOff, X} from 'lucide-react';
import PropTypes from 'prop-types';
import React, {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';

import contextMenuStyles from '../context-menu/context-menu.css';
import styles from './sky-dock-context-menu.css';

const VIEWPORT_GAP = 6;

const WindowIcon = ({icon, iconColor}) => {
    if (!icon) return null;
    if (iconColor) {
        return (
            <img
                alt=""
                aria-hidden="true"
                draggable={false}
                src={icon}
            />
        );
    }
    return (
        <span
            aria-hidden="true"
            className={styles.headerGlyph}
            style={{
                WebkitMaskImage: `url("${icon}")`,
                maskImage: `url("${icon}")`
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

const SkyDockContextMenu = props => {
    const menuRef = useRef(null);
    const firstItemRef = useRef(null);
    const [position, setPosition] = useState({
        left: props.x || 0,
        top: props.y || 0
    });

    // 菜单长度随窗口状态变化，挂载后按真实尺寸回收视口，避免底部溢出。
    useLayoutEffect(() => {
        const element = menuRef.current;
        if (!element || typeof window === 'undefined') return;
        const rect = element.getBoundingClientRect();
        const left = Math.max(
            VIEWPORT_GAP,
            Math.min(props.x || 0, window.innerWidth - rect.width - VIEWPORT_GAP)
        );
        const top = Math.max(
            VIEWPORT_GAP,
            Math.min(props.y || 0, window.innerHeight - rect.height - VIEWPORT_GAP)
        );
        setPosition(prev => (
            prev.left === left && prev.top === top ? prev : {left, top}
        ));
    }, [props.x, props.y, props.canClose, props.showPin]);

    useEffect(() => {
        const focusTimer = window.setTimeout(() => {
            if (firstItemRef.current && !firstItemRef.current.disabled) {
                firstItemRef.current.focus();
            }
        }, 0);
        return () => window.clearTimeout(focusTimer);
    }, []);

    useEffect(() => {
        const handlePointerDown = event => {
            if (menuRef.current && !menuRef.current.contains(event.target)) {
                props.onDismiss();
            }
        };
        const handleKeyDown = event => {
            if (event.key === 'Escape') {
                event.preventDefault();
                props.onDismiss();
            }
        };

        document.addEventListener('mousedown', handlePointerDown, true);
        document.addEventListener('contextmenu', handlePointerDown, true);
        window.addEventListener('keydown', handleKeyDown, true);
        window.addEventListener('resize', props.onDismiss);
        window.addEventListener('scroll', props.onDismiss, true);
        return () => {
            document.removeEventListener('mousedown', handlePointerDown, true);
            document.removeEventListener('contextmenu', handlePointerDown, true);
            window.removeEventListener('keydown', handleKeyDown, true);
            window.removeEventListener('resize', props.onDismiss);
            window.removeEventListener('scroll', props.onDismiss, true);
        };
    }, [props.onDismiss]);

    const pinLabel = props.pinned ?
        (props.canPin ? '取消固定' : '已固定到 Dock 栏') :
        '固定到 Dock 栏';
    const PinIcon = props.pinned && props.canPin ? PinOff : Pin;
    const extraActions = props.extraActions || [];

    const handleOpen = () => {
        if (props.onOpen) props.onOpen();
        props.onDismiss();
    };
    const handleTogglePin = () => {
        props.onTogglePin();
        props.onDismiss();
    };
    const handleClose = () => {
        props.onClose();
        props.onDismiss();
    };
    const handleExtraActionClick = action => () => {
        if (action.disabled) return;
        if (action.onClick) action.onClick();
        props.onDismiss();
    };

    return createPortal((
        <nav
            aria-label={`${props.title} 的 Dock 菜单`}
            className={classNames(
                'react-contextmenu',
                'react-contextmenu--visible',
                contextMenuStyles.contextMenu,
                styles.menu
            )}
            onContextMenu={event => {
                event.preventDefault();
                event.stopPropagation();
            }}
            ref={menuRef}
            role={'menu'}
            style={{
                left: `${position.left}px`,
                top: `${position.top}px`,
                position: 'fixed',
                display: 'block',
                visibility: 'visible',
                margin: 0,
                zIndex: 10100,
                pointerEvents: 'auto'
            }}
        >
            {/* 窗口身份项：始终第一项；未打开时点击打开，最小化时点击恢复，已打开时置顶 */}
            <button
                className={classNames(
                    'react-contextmenu-item',
                    contextMenuStyles.menuItem,
                    styles.header
                )}
                onClick={handleOpen}
                ref={firstItemRef}
                role={'menuitem'}
                title={`打开或恢复 ${props.title}`}
                type={'button'}
            >
                <span
                    aria-hidden="true"
                    className={styles.headerIcon}
                >
                    <WindowIcon
                        icon={props.icon}
                        iconColor={props.iconColor}
                    />
                </span>
                <span className={styles.headerTitle}>{props.title}</span>
            </button>
            {props.showPin ? (
                <button
                    className={classNames(
                        'react-contextmenu-item',
                        contextMenuStyles.menuItem,
                        styles.item,
                        {'react-contextmenu-item--disabled': !props.canPin}
                    )}
                    disabled={!props.canPin}
                    onClick={handleTogglePin}
                    role={'menuitem'}
                    type={'button'}
                >
                    <span
                        aria-hidden="true"
                        className={styles.itemIcon}
                    >
                        <PinIcon
                            size={16}
                            strokeWidth={1.6}
                        />
                    </span>
                    <span>{pinLabel}</span>
                </button>
            ) : null}
            {extraActions.map((action, index) => (
                <button
                    className={classNames(
                        'react-contextmenu-item',
                        contextMenuStyles.menuItem,
                        styles.item,
                        {'react-contextmenu-item--disabled': action.disabled}
                    )}
                    disabled={!!action.disabled}
                    key={action.key || `${action.label}-${index}`}
                    onClick={handleExtraActionClick(action)}
                    role={'menuitem'}
                    title={action.title || action.label}
                    type={'button'}
                >
                    <span
                        aria-hidden="true"
                        className={styles.itemIcon}
                    >
                        {action.icon || null}
                    </span>
                    <span>{action.label}</span>
                </button>
            ))}
            {/* 未打开的窗口没有任何可关闭的实例，直接不渲染关闭项 */}
            {props.canClose ? (
                <button
                    className={classNames(
                        'react-contextmenu-item',
                        contextMenuStyles.menuItem,
                        styles.item
                    )}
                    onClick={handleClose}
                    role={'menuitem'}
                    type={'button'}
                >
                    <span
                        aria-hidden="true"
                        className={styles.itemIcon}
                    >
                        <X
                            size={16}
                            strokeWidth={1.6}
                        />
                    </span>
                    <span>{'关闭窗口'}</span>
                </button>
            ) : null}
        </nav>
    ), document.body);
};

SkyDockContextMenu.propTypes = {
    canClose: PropTypes.bool,
    canPin: PropTypes.bool,
    extraActions: PropTypes.arrayOf(PropTypes.shape({
        key: PropTypes.string,
        label: PropTypes.string.isRequired,
        icon: PropTypes.node,
        disabled: PropTypes.bool,
        title: PropTypes.string,
        onClick: PropTypes.func
    })),
    icon: PropTypes.string,
    iconColor: PropTypes.bool,
    onClose: PropTypes.func,
    onDismiss: PropTypes.func,
    onOpen: PropTypes.func,
    onTogglePin: PropTypes.func,
    pinned: PropTypes.bool,
    showPin: PropTypes.bool,
    title: PropTypes.string,
    x: PropTypes.number,
    y: PropTypes.number
};

SkyDockContextMenu.defaultProps = {
    canClose: false,
    canPin: false,
    extraActions: [],
    icon: '',
    iconColor: false,
    pinned: false,
    showPin: true,
    title: ''
};

export default SkyDockContextMenu;
