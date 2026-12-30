// SKYEditor：文件管理器路径栏右键菜单。
// 只提供两个高频动作：复制当前路径 / 读取剪贴板并直接跳转。
import {ClipboardPaste, Copy} from 'lucide-react';
import PropTypes from 'prop-types';
import React, {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';

import styles from './project-fs.css';
import {t as skyT} from '../../../Theme/sky-editor/lib/i18n.js';

const VIEWPORT_MARGIN = 8;

const AddressMenu = ({x, y, onCopy, onPaste, onClose}) => {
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
        if (typeof document === 'undefined') return;
        const handlePointerDown = event => {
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

        document.addEventListener('mousedown', handlePointerDown, true);
        document.addEventListener('contextmenu', handlePointerDown, true);
        document.addEventListener('scroll', handleScroll, true);
        document.addEventListener('keydown', handleKeyDown, true);
        window.addEventListener('blur', handleBlur);
        window.addEventListener('resize', handleBlur);

        return () => {
            document.removeEventListener('mousedown', handlePointerDown, true);
            document.removeEventListener('contextmenu', handlePointerDown, true);
            document.removeEventListener('scroll', handleScroll, true);
            document.removeEventListener('keydown', handleKeyDown, true);
            window.removeEventListener('blur', handleBlur);
            window.removeEventListener('resize', handleBlur);
        };
    }, [onClose]);

    const runAction = action => {
        onClose();
        action();
    };

    const menu = (
        <div
            className={styles.menuLayer}
            style={{left: `${position.left}px`, top: `${position.top}px`}}
        >
            <div
                className={styles.contextMenu}
                ref={menuRef}
                role="menu"
            >
                <div
                    className={styles.menuItem}
                    role="menuitem"
                    tabIndex={-1}
                    onClick={() => runAction(onCopy)}
                >
                    <Copy className={styles.menuIcon} size={14} strokeWidth={1.9} aria-hidden />
                    <span className={styles.menuLabel}>{skyT("复制文件路径")}</span>
                </div>
                <div
                    className={styles.menuItem}
                    role="menuitem"
                    tabIndex={-1}
                    onClick={() => runAction(onPaste)}
                >
                    <ClipboardPaste className={styles.menuIcon} size={14} strokeWidth={1.9} aria-hidden />
                    <span className={styles.menuLabel}>{skyT("粘贴文件路径")}</span>
                </div>
            </div>
        </div>
    );

    if (typeof document === 'undefined') return menu;
    return createPortal(menu, document.body);
};

AddressMenu.propTypes = {
    x: PropTypes.number.isRequired,
    y: PropTypes.number.isRequired,
    onCopy: PropTypes.func.isRequired,
    onPaste: PropTypes.func.isRequired,
    onClose: PropTypes.func.isRequired
};

export default AddressMenu;
