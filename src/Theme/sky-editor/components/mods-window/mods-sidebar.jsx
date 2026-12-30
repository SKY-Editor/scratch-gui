import classNames from 'classnames';
import PropTypes from 'prop-types';
import React from 'react';

import styles from './mods-window.css';

/*
 * SKY Mods 三页共用的左侧栏（扩展库 / 插件库 / 素材库同一套骨架）。
 *
 * 视觉口径与设置窗口左侧栏完全一致：
 *   200px 实底侧栏（深 #232428 / 浅 #f7f8fa）、条目 34px 高 / 10px 圆角 /
 *   左右各 10px 外边距、11px 分组标题 + ▼ 折叠、选中态 = 强调色淡底 +
 *   左侧 3px 强调色指示条 + 加粗。
 *
 * blocks 结构（顺序即渲染顺序）：
 *   {type: 'item',  id, label, icon, color, badge}                    // 独立页
 *   {type: 'group', id, label, items: [{id, label, icon, color, badge}]} // 可折叠分类
 *
 * icon 与 color 二选一：color 是品牌色（扩展库 / 插件库 / 素材库的来源库），
 * 渲染成与扩展库侧栏同规格的 7px 圆点，占用同一个 16px 图标位。
 */
const ModsSidebar = ({blocks, active, onSelect}) => {
    // 分组折叠状态：默认全展开，与设置窗口一致（点分组标题切换）
    const [collapsed, setCollapsed] = React.useState({});
    const toggleGroup = React.useCallback(id => {
        setCollapsed(prev => ({...prev, [id]: !prev[id]}));
    }, []);

    const renderItem = item => (
        <button
            aria-current={active === item.id ? 'page' : null}
            className={classNames(styles.navItem, {
                [styles.navItemActive]: active === item.id
            })}
            key={item.id}
            onClick={() => onSelect(item.id)}
            type="button"
        >
            {item.color ? (
                <span
                    className={styles.navDot}
                    style={{'--sm-dot-color': item.color}}
                />
            ) : null}
            {!item.color && item.icon ? (
                <img
                    alt=""
                    className={styles.navIcon}
                    draggable={false}
                    src={item.icon}
                />
            ) : null}
            <span className={styles.navLabel}>{item.label}</span>
            {typeof item.badge === 'number' ? (
                <span className={styles.navBadge}>{item.badge}</span>
            ) : null}
        </button>
    );

    return (
        <aside className={styles.sidebar}>
            <div className={styles.sidebarScroll}>
                {blocks.map(block => {
                    if (block.type !== 'group') return renderItem(block);

                    const open = !collapsed[block.id];
                    return (
                        <div key={block.id}>
                            <button
                                aria-expanded={open}
                                className={classNames(styles.navGroup, {
                                    [styles.navGroupOpen]: open
                                })}
                                onClick={() => toggleGroup(block.id)}
                                type="button"
                            >
                                <span className={styles.navCaret}>{'\u25BC'}</span>
                                <span>{block.label}</span>
                            </button>
                            <div
                                className={classNames(styles.navGroupItems, {
                                    [styles.navGroupItemsOpen]: open
                                })}
                            >
                                <div className={styles.navGroupItemsInner}>
                                    {(block.items || []).map(renderItem)}
                                    {(!block.items || block.items.length === 0) && block.emptyText ? (
                                        <div className={styles.navGroupEmpty}>{block.emptyText}</div>
                                    ) : null}
                                </div>
                            </div>
                        </div>
                    );
                })}
            </div>
        </aside>
    );
};

ModsSidebar.propTypes = {
    active: PropTypes.string.isRequired,
    blocks: PropTypes.arrayOf(PropTypes.shape({
        id: PropTypes.string,
        label: PropTypes.string,
        type: PropTypes.oneOf(['item', 'group']),
        icon: PropTypes.string,
        color: PropTypes.string,
        badge: PropTypes.number,
        emptyText: PropTypes.string,
        items: PropTypes.array
    })).isRequired,
    onSelect: PropTypes.func.isRequired
};

export default ModsSidebar;
