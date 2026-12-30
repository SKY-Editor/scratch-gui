import classNames from 'classnames';
import {Trash2} from 'lucide-react';
import PropTypes from 'prop-types';
import React, {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';

import contextMenuStyles from '../context-menu/context-menu.css';
import styles from './sky-dock-context-menu.css';

const VIEWPORT_GAP = 6;

const SkyTrashContextMenu = ({x, y, onClear, onDismiss}) => {
    const menuRef = useRef(null);
    const itemRef = useRef(null);
    const [position, setPosition] = useState({left: x || 0, top: y || 0});

    useLayoutEffect(() => {
        const element = menuRef.current;
        if (!element || typeof window === 'undefined') return;
        const rect = element.getBoundingClientRect();
        const left = Math.max(
            VIEWPORT_GAP,
            Math.min(x || 0, window.innerWidth - rect.width - VIEWPORT_GAP)
        );
        const top = Math.max(
            VIEWPORT_GAP,
            Math.min(y || 0, window.innerHeight - rect.height - VIEWPORT_GAP)
        );
        setPosition(prev => (
            prev.left === left && prev.top === top ? prev : {left, top}
        ));
    }, [x, y]);

    useEffect(() => {
        const focusTimer = window.setTimeout(() => {
            if (itemRef.current) itemRef.current.focus();
        }, 0);
        return () => window.clearTimeout(focusTimer);
    }, []);

    useEffect(() => {
        const handlePointerDown = event => {
            if (menuRef.current && !menuRef.current.contains(event.target)) {
                onDismiss();
            }
        };
        const handleKeyDown = event => {
            if (event.key === 'Escape') {
                event.preventDefault();
                onDismiss();
            }
        };

        document.addEventListener('mousedown', handlePointerDown, true);
        document.addEventListener('contextmenu', handlePointerDown, true);
        window.addEventListener('keydown', handleKeyDown, true);
        window.addEventListener('resize', onDismiss);
        window.addEventListener('scroll', onDismiss, true);
        return () => {
            document.removeEventListener('mousedown', handlePointerDown, true);
            document.removeEventListener('contextmenu', handlePointerDown, true);
            window.removeEventListener('keydown', handleKeyDown, true);
            window.removeEventListener('resize', onDismiss);
            window.removeEventListener('scroll', onDismiss, true);
        };
    }, [onDismiss]);

    const handleMenuContextMenu = event => {
        event.preventDefault();
        event.stopPropagation();
    };

    return createPortal((
        <nav
            aria-label="回收站的 Dock 菜单"
            className={classNames(
                'react-contextmenu',
                'react-contextmenu--visible',
                contextMenuStyles.contextMenu,
                styles.menu
            )}
            // eslint-disable-next-line react/jsx-no-bind
            onContextMenu={handleMenuContextMenu}
            ref={menuRef}
            role="menu"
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
            <button
                className={classNames(
                    'react-contextmenu-item',
                    contextMenuStyles.menuItem,
                    styles.item
                )}
                onClick={onClear}
                ref={itemRef}
                role="menuitem"
                type="button"
            >
                <Trash2
                    aria-hidden="true"
                    className={styles.itemIcon}
                    size={14}
                    strokeWidth={2}
                />
                <span>{'清空回收站'}</span>
            </button>
        </nav>
    ), document.body);
};

SkyTrashContextMenu.propTypes = {
    onClear: PropTypes.func,
    onDismiss: PropTypes.func,
    x: PropTypes.number,
    y: PropTypes.number
};

SkyTrashContextMenu.defaultProps = {
    onClear: () => {},
    onDismiss: () => {},
    x: 0,
    y: 0
};

export default SkyTrashContextMenu;
