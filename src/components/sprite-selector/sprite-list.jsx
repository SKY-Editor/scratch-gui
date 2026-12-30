import PropTypes from 'prop-types';
import React from 'react';
import classNames from 'classnames';
import {FormattedMessage} from 'react-intl';

import DragConstants from '../../lib/drag-constants';
import {getNameWithoutFolder} from '../../lib/sky-folder-utils';

import Box from '../box/box.jsx';
import SpriteSelectorItem from '../../containers/sprite-selector-item.jsx';
import SortableHOC from '../../lib/sortable-hoc.jsx';
import SortableAsset from '../asset-panel/sortable-asset.jsx';
import ThrottledPropertyHOC from '../../lib/throttled-property-hoc.jsx';
import {
    SkyFolderDraftRow,
    SkyFolderName,
    SkySpriteName,
    SkySpriteRowFields
} from './sky-sprite-row-fields.jsx';

import styles from './sprite-selector.css';

// 文件夹插件会把角色名包成 {toString, realName, realIndex, inFolder}，
// 取真实名称用于行内显示和重命名；普通角色仍是字符串。
const getSpriteName = sprite => {
    if (typeof sprite.name === 'string') return getNameWithoutFolder(sprite.name);
    if (sprite.name && typeof sprite.name.realName === 'string') {
        return getNameWithoutFolder(sprite.name.realName);
    }
    return sprite.name ? getNameWithoutFolder(String(sprite.name)) : '';
};

const ThrottledSpriteSelectorItem = ThrottledPropertyHOC('asset', 500)(SpriteSelectorItem);

const SpriteList = function (props) {
    const {
        containerRef,
        checkedItems,
        checkedCount,
        editingTarget,
        draggingIndex,
        draggingType,
        hoveredTarget,
        mouseOverIndex,
        onDeleteSprite,
        onDeleteChecked,
        onDuplicateSprite,
        onExportSprite,
        onContextMenu,
        onCreateSpriteFolder,
        onOpenInFileManager,
        onMoveSpriteToFolder,
        onRenameSprite,
        onSelectSprite,
        onCheckToggle,
        onChangeName,
        onChangeDirection,
        onChangeSize,
        onChangeVisibility,
        onChangeX,
        onChangeY,
        onChangeZ,
        onAddSortable,
        onRemoveSortable,
        ordering,
        raised,
        selectedId,
        items,
        folderDraft,
        folderRenameRequest,
        onFolderDraftCancel,
        onFolderDraftChange,
        onFolderDraftCommit,
        onFolderRenameCancel,
        onRemoveFolder,
        onRenameFolder,
        onRenameFolderCommit,
        renameRequest,
        variant
    } = props;

    const isSpriteDrag = draggingType === DragConstants.SPRITE;
    const isSe = variant === 'se';
    const spriteFolderNames = React.useMemo(() => {
        const names = [];
        const seen = new Set();
        const addName = name => {
            if (typeof name === 'string' && name && !seen.has(name)) {
                seen.add(name);
                names.push(name);
            }
        };
        const bridge = window.SKYEditorFolders;
        if (bridge && typeof bridge.getFolders === 'function') {
            try {
                const registered = bridge.getFolders({scope: 'SPRITE'});
                if (Array.isArray(registered)) registered.forEach(addName);
            } catch (e) {
                // 文件夹插件未就绪时忽略，菜单仍会展示创建文件夹入口
            }
        }
        if (Array.isArray(items)) {
            for (const item of items) {
                const data = item && item.name && typeof item.name === 'object' ? item.name : null;
                if (!data) continue;
                if (typeof data.folder === 'string') addName(data.folder);
                else if (typeof data.inFolder === 'string') addName(data.inFolder);
            }
        }
        return names;
    }, [items]);
    const hasDropTarget = isSpriteDrag &&
        typeof draggingIndex === 'number' &&
        typeof mouseOverIndex === 'number' &&
        mouseOverIndex >= 0 &&
        mouseOverIndex !== draggingIndex;
    const dropBefore = hasDropTarget && mouseOverIndex < draggingIndex;
    const dropAfter = hasDropTarget && mouseOverIndex > draggingIndex;

    return (
        <Box
            className={classNames(styles.scrollWrapper, {
                [styles.seScrollWrapper]: isSe,
                [styles.scrollWrapperDragging]: draggingType === DragConstants.BACKPACK_SPRITE
            })}
            componentRef={containerRef}
            data-sky-cloud-create-sprite="true"
            onContextMenu={onContextMenu}
        >
            <Box
                className={classNames(styles.itemsWrapper, {
                    [styles.seItemsWrapper]: isSe
                })}
            >
                {folderDraft ? (
                    <SkyFolderDraftRow
                        placeholder={folderDraft.placeholder}
                        value={folderDraft.value}
                        onCancel={onFolderDraftCancel}
                        onChange={onFolderDraftChange}
                        onCommit={onFolderDraftCommit}
                    />
                ) : null}
                {items.map((sprite, index) => {

                    // If the sprite has just received a block drop, used for green highlight
                    const receivedBlocks = (
                        hoveredTarget.sprite === sprite.id &&
                    sprite.id !== editingTarget &&
                    hoveredTarget.receivedBlocks
                    );

                    // If the sprite is indicating it can receive block dropping, used for blue highlight
                    let isRaised = !receivedBlocks && raised && sprite.id !== editingTarget;

                    // A sprite is also raised if a costume or sound is being dragged.
                    // Note the absence of the self-sharing check: a sprite can share assets with itself.
                    // This is a quirk of 2.0, but seems worth leaving possible, it
                    // allows quick (albeit unusual) duplication of assets.
                    isRaised = isRaised || [
                        DragConstants.COSTUME,
                        DragConstants.SOUND,
                        DragConstants.BACKPACK_COSTUME,
                        DragConstants.BACKPACK_SOUND,
                        DragConstants.BACKPACK_CODE].includes(draggingType);

                    // 文件夹插件会把文件夹条目也塞进 items：它的 name / id 是对象，
                    // 没有角色的 x/y/大小/方向，不能渲染行内属性。
                    const itemData = sprite.name && typeof sprite.name === 'object' ? sprite.name : null;
                    const isFolder = !!(itemData && typeof itemData.folder === 'string');
                    const folderName = isFolder ? itemData.folder : null;
                    const indent = isSe && itemData && typeof itemData.inFolder === 'string' ? 1 : 0;
                    const rowChangeName = !isFolder && itemData &&
                        typeof itemData.inFolder === 'string' && onChangeName ?
                        newName => onChangeName(`${itemData.inFolder}//${newName}`) :
                        onChangeName;
                    const isRealSprite = !isFolder && isSe &&
                        typeof sprite.id === 'string' &&
                        typeof sprite.x === 'number' &&
                        typeof sprite.y === 'number' &&
                        typeof sprite.size === 'number' &&
                        typeof sprite.direction === 'number';
                    // 3D 角色的位置还多一维 z；老项目可能没有 kind，但有
                    // space=content 或 sky3d 状态时同样按 3D 角色处理。
                    const is3dSprite = isRealSprite && (
                        sprite.kind === '3d' ||
                        (sprite.kind !== '2d' && (
                            sprite.space === 'content' ||
                            Boolean(sprite.sky3d)
                        ))
                    );
                    const folderMenuItems = isFolder ? [
                        onRenameFolder ? {
                            key: 'rename-folder',
                            label: <FormattedMessage
                                defaultMessage="重命名文件夹"
                                description="Menu item to rename a sprite folder in the SKYEditor sprite pane"
                                id="sky.spriteSelector.renameFolder"
                            />,
                            onClick: () => onRenameFolder(folderName)
                        } : null,
                        onRemoveFolder ? {
                            key: 'remove-folder',
                            dangerous: true,
                            label: <FormattedMessage
                                defaultMessage="删除文件夹"
                                description="Menu item to remove a sprite folder in the SKYEditor sprite pane"
                                id="sky.spriteSelector.removeFolder"
                            />,
                            onClick: () => onRemoveFolder(folderName)
                        } : null
                    ].filter(Boolean) : null;

                    return (
                        <SortableAsset
                            className={classNames(styles.spriteWrapper, {
                                [styles.seSpriteWrapper]: isSe,
                                [styles.dropBefore]: index === mouseOverIndex && dropBefore,
                                [styles.dropAfter]: index === mouseOverIndex && dropAfter,
                                [styles.placeholder]: isSpriteDrag && index === draggingIndex})}
                            index={isSpriteDrag ? ordering.indexOf(index) : index}
                            key={sprite.name}
                            onAddSortable={onAddSortable}
                            onRemoveSortable={onRemoveSortable}
                        >
                            <ThrottledSpriteSelectorItem
                                asset={isSe && isFolder ? null :
                                    (sprite.thumbnail ? null : (sprite.costume && sprite.costume.asset))}
                                checked={!isFolder && onCheckToggle && checkedItems ? checkedItems.has(sprite.id) : false}
                                checkedCount={isFolder ? 0 : (onDeleteChecked ? checkedCount : 0)}
                                className={classNames(styles.sprite, {
                                    [styles.raised]: isRaised,
                                    [styles.receivedBlocks]: receivedBlocks
                                })}
                                // 3D 角色没有有意义的造型，卡片用引擎拍的缩略图
                                costumeURL={isSe && isFolder ? null : (sprite.thumbnail || null)}
                                customMenuItems={isSe ? folderMenuItems : null}
                                dragPayload={sprite.id}
                                dragType={DragConstants.SPRITE}
                                dropTargetId={isFolder ? undefined : sprite.id}
                                folderNames={isSe && !isFolder ? spriteFolderNames : null}
                                id={sprite.id}
                                inFolder={isSe && !isFolder && itemData &&
                                    typeof itemData.inFolder === 'string' ? itemData.inFolder : null}
                                indent={isSe ? indent : 0}
                                index={index}
                                isFolder={isFolder}
                                key={sprite.id}
                                name={sprite.name}
                                nameContent={isSe && isFolder ? (
                                    <SkyFolderName
                                        folder={folderName}
                                        open={!!itemData.folderOpen}
                                        renameToken={folderRenameRequest &&
                                            folderRenameRequest.name === folderName ?
                                            folderRenameRequest.token : 0}
                                        onRenameCancel={onFolderRenameCancel}
                                        onRenameFolder={onRenameFolderCommit}
                                    />
                                ) : (isSe && isRealSprite ? (
                                    <SkySpriteName
                                        id={sprite.id}
                                        name={getSpriteName(sprite)}
                                        onChangeName={rowChangeName}
                                        onSelect={onSelectSprite}
                                        renameToken={renameRequest &&
                                            renameRequest.id === sprite.id ?
                                            renameRequest.token : 0}
                                    />
                                ) : null)}
                                rightContent={isSe && isFolder ? (
                                    <span className={styles.seFolderCount}>
                                        {sprite.items ? sprite.items.length : 0}
                                    </span>
                                ) : (isSe && isRealSprite ? (
                                    <SkySpriteRowFields
                                        direction={sprite.direction}
                                        id={sprite.id}
                                        is3d={is3dSprite}
                                        size={sprite.size}
                                        visible={sprite.visible}
                                        x={sprite.x}
                                        y={sprite.y}
                                        z={is3dSprite && sprite.sky3d &&
                                            typeof sprite.sky3d.z === 'number' ?
                                            sprite.sky3d.z : 0}
                                        onChangeDirection={onChangeDirection}
                                        onChangeSize={onChangeSize}
                                        onChangeVisibility={onChangeVisibility}
                                        onChangeX={onChangeX}
                                        onChangeY={onChangeY}
                                        onChangeZ={onChangeZ}
                                        onSelect={onSelectSprite}
                                    />
                                ) : null)}
                                selected={!isFolder && sprite.id === selectedId}
                                variant={isSe ? 'se' : null}
                                onClick={isFolder ? undefined : onSelectSprite}
                                onCheckToggle={!isFolder && onCheckToggle ? () => onCheckToggle(sprite.id) : null}
                                onCreateFolder={isSe && !isFolder && onCreateSpriteFolder ?
                                    () => onCreateSpriteFolder(sprite.id) : null}
                                onDeleteButtonClick={isFolder ? null : onDeleteSprite}
                                onDeleteChecked={isFolder ? null : onDeleteChecked}
                                onDuplicateButtonClick={isFolder ? null : onDuplicateSprite}
                                onExportButtonClick={isFolder ? null : onExportSprite}
                                onMoveToFolder={isSe && !isFolder && onMoveSpriteToFolder ?
                                    folder => onMoveSpriteToFolder(sprite.id, folder) : null}
                                onOpenInFileManager={isFolder || !onOpenInFileManager ? null : () => onOpenInFileManager(sprite.id)}
                                onRenameButtonClick={isFolder ? null : (onRenameSprite || null)}
                            />
                        </SortableAsset>
                    );
                })}
            </Box>
        </Box>
    );
};

SpriteList.propTypes = {
    containerRef: PropTypes.func,
    checkedItems: PropTypes.object,
    checkedCount: PropTypes.number,
    draggingIndex: PropTypes.number,
    draggingType: PropTypes.oneOf(Object.keys(DragConstants)),
    editingTarget: PropTypes.string,
    hoveredTarget: PropTypes.shape({
        hoveredSprite: PropTypes.string,
        receivedBlocks: PropTypes.bool,
        sprite: PropTypes.string
    }),
    mouseOverIndex: PropTypes.number,
    items: PropTypes.arrayOf(PropTypes.shape({
        costume: PropTypes.shape({
            url: PropTypes.string,
            name: PropTypes.string.isRequired,
            bitmapResolution: PropTypes.number.isRequired,
            rotationCenterX: PropTypes.number.isRequired,
            rotationCenterY: PropTypes.number.isRequired
        }),
        name: PropTypes.any, // modified by folders addon
        order: PropTypes.number.isRequired
    })),
    folderDraft: PropTypes.shape({
        placeholder: PropTypes.string,
        value: PropTypes.string.isRequired
    }),
    folderRenameRequest: PropTypes.shape({
        name: PropTypes.string,
        token: PropTypes.number
    }),
    onAddSortable: PropTypes.func,
    onChangeDirection: PropTypes.func,
    onChangeName: PropTypes.func,
    onChangeSize: PropTypes.func,
    onChangeVisibility: PropTypes.func,
    onChangeX: PropTypes.func,
    onChangeY: PropTypes.func,
    onChangeZ: PropTypes.func,
    onCheckToggle: PropTypes.func,
    onCreateSpriteFolder: PropTypes.func,
    onDeleteChecked: PropTypes.func,
    onDeleteSprite: PropTypes.func,
    onDuplicateSprite: PropTypes.func,
    onExportSprite: PropTypes.func,
    onFolderDraftCancel: PropTypes.func,
    onFolderDraftChange: PropTypes.func,
    onFolderDraftCommit: PropTypes.func,
    onFolderRenameCancel: PropTypes.func,
    onMoveSpriteToFolder: PropTypes.func,
    onOpenInFileManager: PropTypes.func,
    onRemoveFolder: PropTypes.func,
    onRenameFolder: PropTypes.func,
    onRenameFolderCommit: PropTypes.func,
    onRenameSprite: PropTypes.func,
    onRemoveSortable: PropTypes.func,
    onContextMenu: PropTypes.func,
    onSelectSprite: PropTypes.func,
    ordering: PropTypes.arrayOf(PropTypes.number),
    raised: PropTypes.bool,
    renameRequest: PropTypes.shape({
        id: PropTypes.string,
        token: PropTypes.number
    }),
    selectedId: PropTypes.string,
    variant: PropTypes.string
};

export default SortableHOC(SpriteList);
