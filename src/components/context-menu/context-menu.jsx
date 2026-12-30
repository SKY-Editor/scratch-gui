import React, {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {ContextMenu, MenuItem} from 'react-contextmenu';
import classNames from 'classnames';

import styles from './context-menu.css';
// SKYEditor 全局右键菜单统一样式（仅 sky-editor 主题 + 选择「SKYEditor样式」时命中，其余情况零影响）
import './sky-context-menu.css';
// 右键菜单统一皮肤（图1 分组块 + 同心圆角，图2 内缩细分割线）——所有菜单实现的最终收口层
import './sky-ctx-menu-unified.css';

const StyledContextMenu = props => (
    <ContextMenu
        {...props}
        className={styles.contextMenu}
    />
);

const StyledMenuItem = props => (
    <MenuItem
        {...props}
        attributes={{className: styles.menuItem}}
    />
);

const BorderedMenuItem = props => (
    <MenuItem
        {...props}
        attributes={{className: classNames(styles.menuItem, styles.menuItemBordered)}}
    />
);

const DangerousMenuItem = props => (
    <MenuItem
        {...props}
        attributes={{className: classNames(styles.menuItem, styles.menuItemBordered, styles.menuItemDanger)}}
    />
);


// SKYEditor 自管二级菜单：react-contextmenu 2.x 的 SubMenu 不会给子菜单
// 切换 pointer-events，会被 context-menu.css 的 pointer-events:none 穿透，
// 导致子菜单项无法点击。这里改用独立悬停面板，显隐与命中测试由自己控制。
const SUBMENU_GAP = 4; // 与主菜单外沿的间距
const SUBMENU_EDGE = 8; // 距视口边缘的最小安全距离

const StyledSubMenu = ({title, children}) => {
    const [visible, setVisible] = useState(false);
    const [placement, setPlacement] = useState(null);
    const rowRef = useRef(null);
    const panelRef = useRef(null);
    const openTimer = useRef(null);
    const closeTimer = useRef(null);

    const clearTimers = () => {
        if (openTimer.current) {
            clearTimeout(openTimer.current);
            openTimer.current = null;
        }
        if (closeTimer.current) {
            clearTimeout(closeTimer.current);
            closeTimer.current = null;
        }
    };

    const handleMouseEnter = () => {
        if (closeTimer.current) {
            clearTimeout(closeTimer.current);
            closeTimer.current = null;
        }
        if (visible || openTimer.current) return;
        openTimer.current = setTimeout(() => {
            openTimer.current = null;
            setVisible(true);
        }, 60);
    };

    const handleMouseLeave = () => {
        if (openTimer.current) {
            clearTimeout(openTimer.current);
            openTimer.current = null;
        }
        if (closeTimer.current) return;
        closeTimer.current = setTimeout(() => {
            closeTimer.current = null;
            setVisible(false);
        }, 140);
    };

    useEffect(() => {
        const handleHide = () => {
            clearTimers();
            setVisible(false);
        };
        window.addEventListener('REACT_CONTEXTMENU_HIDE', handleHide);
        return () => {
            clearTimers();
            window.removeEventListener('REACT_CONTEXTMENU_HIDE', handleHide);
        };
    }, []);

    // 定位：上沿对齐所属菜单按钮；右侧展开，空间不足时翻到左侧；
    // 与主菜单外沿保持 SUBMENU_GAP 间距，并限制在视口内。
    useLayoutEffect(() => {
        if (!visible) {
            setPlacement(null);
            return;
        }
        const row = rowRef.current;
        const panel = panelRef.current;
        if (!row || !panel) return;
        const rowRect = row.getBoundingClientRect();
        const menu = row.closest('nav.react-contextmenu') || row;
        const menuRect = menu.getBoundingClientRect();
        const panelRect = panel.getBoundingClientRect();
        const isRtl = window.getComputedStyle(menu).direction === 'rtl';
        const rightSpace = window.innerWidth - menuRect.right - SUBMENU_GAP - SUBMENU_EDGE;
        const leftSpace = menuRect.left - SUBMENU_GAP - SUBMENU_EDGE;
        let side = isRtl ? 'left' : 'right';
        if (side === 'right' && rightSpace < panelRect.width && leftSpace >= panelRect.width) {
            side = 'left';
        } else if (side === 'left' && leftSpace < panelRect.width && rightSpace >= panelRect.width) {
            side = 'right';
        }
        let left = side === 'right' ?
            menuRect.right + SUBMENU_GAP :
            menuRect.left - SUBMENU_GAP - panelRect.width;
        const maxLeft = window.innerWidth - SUBMENU_EDGE - panelRect.width;
        if (left > maxLeft) left = maxLeft;
        if (left < SUBMENU_EDGE) left = SUBMENU_EDGE;
        let top = rowRect.top;
        const maxTop = window.innerHeight - SUBMENU_EDGE - panelRect.height;
        if (top > maxTop) top = maxTop;
        if (top < SUBMENU_EDGE) top = SUBMENU_EDGE;
        setPlacement({
            side,
            left: Math.round(left),
            top: Math.round(top)
        });
    }, [visible, children]);

    const panelStyle = placement ? {
        left: placement.left,
        top: placement.top
    } : {
        visibility: 'hidden',
        left: 0,
        top: 0
    };

    return (
        <div
            aria-expanded={visible}
            aria-haspopup="true"
            className={classNames(
                'react-contextmenu-item',
                styles.menuItem,
                styles.subMenuItem,
                placement && placement.side === 'left' && styles.subMenuItemLeft
            )}
            onMouseEnter={handleMouseEnter}
            onMouseLeave={handleMouseLeave}
            ref={rowRef}
            role="menuitem"
            tabIndex={-1}
        >
            <span>{title}</span>
            {visible ? (
                <nav
                    className={classNames('react-contextmenu', styles.subMenuPanel)}
                    data-side={placement ? placement.side : 'right'}
                    onMouseEnter={handleMouseEnter}
                    onMouseLeave={handleMouseLeave}
                    ref={panelRef}
                    role="menu"
                    style={panelStyle}
                    tabIndex={-1}
                >
                    {children}
                </nav>
            ) : null}
        </div>
    );
};

const MenuDivider = () => <MenuItem divider />;

export {
    BorderedMenuItem,
    DangerousMenuItem,
    MenuDivider,
    StyledContextMenu as ContextMenu,
    StyledMenuItem as MenuItem,
    StyledSubMenu as SubMenu
};
