// SKYEditor：背包条目右键菜单
// 底部背包栏与文件管理器「背包」分类共用；Portal 到 body，样式沿用文件管理器
// 的中性上下文菜单，提供重命名、删除（打开背包自己的确认弹窗）。
import PropTypes from 'prop-types';
import React, {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {Pencil, Trash2} from 'lucide-react';

import styles from '../gui/project-fs/project-fs.css';
import {t as skyT} from '../../Theme/sky-editor/lib/i18n.js';

const VIEWPORT_MARGIN = 4;
const GLYPH = {
    'size': 14,
    'strokeWidth': 1.9,
    'aria-hidden': true,
    'focusable': false
};

const BackpackContextMenu = ({x, y, onRename, onDelete, onClose}) => {
    const menuRef = useRef(null);
    const [position, setPosition] = useState({left: x, top: y});

    useLayoutEffect(() => {
        const element = menuRef.current;
        if (!element || typeof window === 'undefined') return;
        const rect = element.getBoundingClientRect();
        const maxLeft = window.innerWidth - rect.width - VIEWPORT_MARGIN;
        const maxTop = window.innerHeight - rect.height - VIEWPORT_MARGIN;
        setPosition({
            left: Math.max(VIEWPORT_MARGIN, Math.min(x, maxLeft)),
            top: Math.max(VIEWPORT_MARGIN, Math.min(y, maxTop))
        });
    }, [x, y]);

    useEffect(() => {
        if (typeof document === 'undefined') return undefined;
        const handleOutside = event => {
            const element = menuRef.current;
            if (element && element.contains(event.target)) return;
            onClose();
        };
        const handleScroll = () => onClose();
        const handleKeyDown = event => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            if (typeof event.stopImmediatePropagation === 'function') {
                event.stopImmediatePropagation();
            }
            onClose();
        };
        const handleBlur = () => onClose();
        document.addEventListener('mousedown', handleOutside, true);
        document.addEventListener('contextmenu', handleOutside, true);
        document.addEventListener('scroll', handleScroll, true);
        document.addEventListener('keydown', handleKeyDown, true);
        window.addEventListener('blur', handleBlur);
        window.addEventListener('resize', handleBlur);
        return () => {
            document.removeEventListener('mousedown', handleOutside, true);
            document.removeEventListener('contextmenu', handleOutside, true);
            document.removeEventListener('scroll', handleScroll, true);
            document.removeEventListener('keydown', handleKeyDown, true);
            window.removeEventListener('blur', handleBlur);
            window.removeEventListener('resize', handleBlur);
        };
    }, [onClose]);

    const menuNode = (
        <div
            className={styles.menuLayer}
            style={{left: `${position.left}px`, top: `${position.top}px`}}
            data-sky-backpack-context-menu=""
        >
            <div
                className={styles.contextMenu}
                ref={menuRef}
                role="menu"
            >
                <div
                    className={styles.menuItem}
                    onClick={event => {
                        event.stopPropagation();
                        onClose();
                        if (onRename) onRename();
                    }}
                    role="menuitem"
                    tabIndex={-1}
                >
                    <Pencil
                        {...GLYPH}
                        className={styles.menuIcon}
                    />
                    <span className={styles.menuLabel}>{skyT("重命名")}</span>
                </div>
                <div className={styles.menuSeparator} role="separator" />
                <div
                    className={`${styles.menuItem} ${styles.menuItemDanger}`}
                    onClick={event => {
                        event.stopPropagation();
                        onClose();
                        if (onDelete) onDelete();
                    }}
                    role="menuitem"
                    tabIndex={-1}
                >
                    <Trash2
                        {...GLYPH}
                        className={styles.menuIcon}
                    />
                    <span className={styles.menuLabel}>{skyT("删除")}</span>
                </div>
            </div>
        </div>
    );

    if (typeof document === 'undefined') return menuNode;
    return createPortal(menuNode, document.body);
};

BackpackContextMenu.propTypes = {
    x: PropTypes.number.isRequired,
    y: PropTypes.number.isRequired,
    onRename: PropTypes.func,
    onDelete: PropTypes.func,
    onClose: PropTypes.func.isRequired
};

export default BackpackContextMenu;