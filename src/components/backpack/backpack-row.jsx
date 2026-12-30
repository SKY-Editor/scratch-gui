// 背包内容行：复用 SpriteSelectorItem 的拖拽能力（可把内容直接拖回项目），
// 右键菜单改用背包自己的中性菜单：底部栏、文件管理器背包分类完全一致。
import classNames from 'classnames';
import PropTypes from 'prop-types';
import React, {useCallback, useState} from 'react';

import SpriteSelectorItem from '../../containers/sprite-selector-item.jsx';
import DragConstants from '../../lib/drag-constants';
import {
    requestBackpackDelete,
    requestBackpackRename
} from '../../lib/backpack/backpack-store.js';
import BackpackContextMenu from './backpack-context-menu.jsx';
import {
    formatBackpackSize,
    getItemDisplayName,
    getItemTypeLabel
} from './backpack-meta.js';
import styles from './backpack-row.css';

const DRAG_TYPE_MAP = {
    costume: DragConstants.BACKPACK_COSTUME,
    sound: DragConstants.BACKPACK_SOUND,
    script: DragConstants.BACKPACK_CODE,
    sprite: DragConstants.BACKPACK_SPRITE
};

const NOOP = () => {};

const BackpackRow = ({
    className,
    compact,
    item,
    onDelete,
    onRename,
    onSelect,
    selected,
    variant
}) => {
    const displayName = getItemDisplayName(item);
    const typeLabel = getItemTypeLabel(item);
    const sizeLabel = formatBackpackSize(item.size);
    const [menu, setMenu] = useState(null);

    const handleCloseMenu = useCallback(() => setMenu(null), []);

    const handleRename = useCallback(() => {
        if (onRename) {
            onRename(item.id);
        } else {
            requestBackpackRename(item.id);
        }
    }, [item.id, onRename]);

    const handleDelete = useCallback(() => {
        if (onDelete) {
            onDelete(item.id);
        } else {
            requestBackpackDelete(item.id);
        }
    }, [item.id, onDelete]);

    return (
        <div
            className={classNames(
                styles.rowShell,
                variant === 'file' && styles.fileShell
            )}
            onContextMenu={event => {
                event.preventDefault();
                event.stopPropagation();
                if (onSelect) onSelect(item.id);
                setMenu({x: event.clientX, y: event.clientY});
            }}
        >
            {/* SpriteSelectorItem 的 mouseenter/mouseleave 会把 hoveredTarget.sprite
                写成行 id；拖积木经过背包行时 TargetPane 会把它误当成“拖到角色卡片上”
                并尝试跨角色分享积木（还会因 sprites 映射结构报错）。背包行不需要这个
                全局悬停目标，覆盖为 noop，拖拽能力仍由 SpriteSelectorItem 自身处理。 */}
            <SpriteSelectorItem
                className={classNames(
                    styles.row,
                    compact && styles.compact,
                    variant === 'file' && styles.file,
                    selected && styles.rowSelected,
                    className
                )}
                costumeURL={item.thumbnailUrl}
                dragPayload={item}
                dragType={DRAG_TYPE_MAP[item.type]}
                id={item.id}
                name={displayName}
                onClick={onSelect || NOOP}
                onMouseEnter={NOOP}
                onMouseLeave={NOOP}
                preventContextMenu
                rightContent={
                    <span className={styles.metaCells}>
                        <span className={styles.typeCell}>{typeLabel}</span>
                        <span className={styles.sizeCell}>{sizeLabel}</span>
                    </span>
                }
                selected={!!selected}
            />
            {menu ? (
                <BackpackContextMenu
                    onClose={handleCloseMenu}
                    onDelete={handleDelete}
                    onRename={handleRename}
                    x={menu.x}
                    y={menu.y}
                />
            ) : null}
        </div>
    );
};

BackpackRow.propTypes = {
    className: PropTypes.string,
    compact: PropTypes.bool,
    item: PropTypes.shape({
        id: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
        name: PropTypes.string,
        size: PropTypes.number,
        thumbnailUrl: PropTypes.string,
        type: PropTypes.string
    }).isRequired,
    onDelete: PropTypes.func,
    onRename: PropTypes.func,
    onSelect: PropTypes.func,
    selected: PropTypes.bool,
    variant: PropTypes.oneOf(['bar', 'file'])
};

BackpackRow.defaultProps = {
    compact: false,
    selected: false,
    variant: 'bar'
};

export default BackpackRow;