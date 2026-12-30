import classNames from 'classnames';
import PropTypes from 'prop-types';
import React from 'react';

import DeleteButton from '../delete-button/delete-button.jsx';
import styles from './sprite-selector-item.css';
import {ContextMenuTrigger} from 'react-contextmenu';
import {
    DangerousMenuItem,
    ContextMenu,
    MenuDivider,
    MenuItem,
    SubMenu
} from '../context-menu/context-menu.jsx';
import {FormattedMessage} from 'react-intl';
import {requestOpenTargetInPane} from '../../lib/sky-split-workspace.js';

// react-contextmenu requires unique id to match trigger and context menu
let contextMenuId = 0;

const SpriteSelectorItem = props => {
    const hasOpenSubmenu = Boolean(props.onOpenInFileManager ||
        (!props.isFolder && props.dropTargetId));
    const hasCustomItems = Boolean(props.customMenuItems && props.customMenuItems.length);
    const hasPrimarySection = hasOpenSubmenu || hasCustomItems ||
        Boolean(props.onDuplicateButtonClick || props.onExportButtonClick);
    const showDeleteSingle = Boolean(props.onDeleteButtonClick && !props.checkedCount);
    const showDeleteChecked = Boolean(props.checkedCount > 0 && props.onDeleteChecked);
    const hasMiddleSection = Boolean(props.onRenameButtonClick || showDeleteSingle || showDeleteChecked);
    const folderOptions = !props.isFolder && props.onMoveToFolder ?
        (props.folderNames || []).filter(name => name && name !== props.inFolder) : [];
    const hasFolderSection = !props.isFolder && Boolean(
        props.onCreateFolder ||
        (props.onMoveToFolder && (props.inFolder || folderOptions.length))
    );
    const hasAnyBeforeFolder = hasPrimarySection || hasMiddleSection;

    return (
    <ContextMenuTrigger
        attributes={{
            className: classNames(props.className, styles.spriteSelectorItem, {
                [styles.isSelected]: props.selected,
                [styles.modern]: props.variant === 'modern',
                [styles.seRow]: props.variant === 'se',
                [styles.seCostume]: props.variant === 'se-costume'
            }),
            'data-sky-drop-target': props.dropTargetId || undefined,
            'data-sky-sprite-item': props.variant === 'se' ? 'true' : null,
            'data-sky-folder-item': props.isFolder && props.variant === 'se' ? 'true' : null,
            style: props.indent ? {paddingLeft: `${8 + (props.indent * 14)}px`} : undefined,
            onClick: props.onClick,
            onMouseEnter: props.onMouseEnter,
            onMouseLeave: props.onMouseLeave,
            onMouseDown: props.onMouseDown,
            onTouchStart: props.onMouseDown
        }}
        disable={props.preventContextMenu}
        id={`${props.name}-${contextMenuId}`}
        ref={props.componentRef}
    >
        {typeof props.number === 'undefined' ? null : (
            <div className={styles.number}>{props.number}</div>
        )}
        {props.onCheckToggle ? (
            <label
                className={styles.checkButton}
                onClick={e => e.stopPropagation()}
                onMouseDown={e => e.stopPropagation()}
                onTouchStart={e => e.stopPropagation()}
            >
                <input
                    type="checkbox"
                    checked={!!props.checked}
                    onChange={() => props.onCheckToggle()}
                    onClick={e => e.stopPropagation()}
                />
            </label>
        ) : null}
        {props.costumeURL ? (
            <div className={styles.spriteImageOuter}>
                <div className={styles.spriteImageInner}>
                    <img
                        className={styles.spriteImage}
                        draggable={false}
                        loading="lazy"
                        src={props.costumeURL}
                    />
                </div>
            </div>
        ) : null}
        <div className={styles.spriteInfo}>
            {props.nameContent ? props.nameContent : (
                <div className={styles.spriteName}>
                    {typeof props.name === 'string' ? props.name : String(props.name || '')}
                </div>
            )}
            {props.details ? (
                <div className={styles.spriteDetails}>{props.details}</div>
            ) : null}
        </div>
        {props.rightContent ? (
            <div className={styles.spriteRightContent}>{props.rightContent}</div>
        ) : null}
        {(props.selected && props.onDeleteButtonClick && !props.checkedCount) ? (
            <DeleteButton
                className={styles.deleteButton}
                onClick={props.onDeleteButtonClick}
            />
        ) : null }
        {props.isFolder || props.onDuplicateButtonClick || props.onDeleteButtonClick ||
        props.onExportButtonClick || props.onOpenInFileManager || hasCustomItems ||
        props.onCreateFolder || props.onMoveToFolder ||
        (!props.isFolder && props.dropTargetId) ? (
            <ContextMenu id={`${props.name}-${contextMenuId++}`}>
                {hasOpenSubmenu ? (
                    <SubMenu
                        title={(
                            <FormattedMessage
                                defaultMessage="打开"
                                description="Submenu for opening a sprite in different places"
                                id="sky.spriteSelector.open"
                            />
                        )}
                    >
                        {props.onOpenInFileManager ? (
                            <MenuItem onClick={props.onOpenInFileManager}>
                                <FormattedMessage
                                    defaultMessage="在文件管理器中显示"
                                    description="Menu item to reveal this resource in the project file manager"
                                    id="sky.spriteSelector.openInFileManager"
                                />
                            </MenuItem>
                        ) : null}
                        {!props.isFolder && props.dropTargetId ? (
                            <React.Fragment>
                                <MenuItem onClick={() => requestOpenTargetInPane(props.dropTargetId, 'left')}>
                                    在左侧积木区打开
                                </MenuItem>
                                <MenuItem onClick={() => requestOpenTargetInPane(props.dropTargetId, 'right')}>
                                    在右侧积木区打开
                                </MenuItem>
                            </React.Fragment>
                        ) : null}
                    </SubMenu>
                ) : null}
                {props.customMenuItems ? props.customMenuItems.map(item => (
                    item.dangerous ? (
                        <DangerousMenuItem
                            key={item.key}
                            onClick={item.onClick}
                        >
                            {item.label}
                        </DangerousMenuItem>
                    ) : (
                        <MenuItem
                            key={item.key}
                            onClick={item.onClick}
                        >
                            {item.label}
                        </MenuItem>
                    )
                )) : null}
                {props.onDuplicateButtonClick ? (
                    <MenuItem onClick={props.onDuplicateButtonClick}>
                        <FormattedMessage
                            defaultMessage="duplicate"
                            description="Menu item to duplicate in the right click menu"
                            id="gui.spriteSelectorItem.contextMenuDuplicate"
                        />
                    </MenuItem>
                ) : null}
                {props.onExportButtonClick ? (
                    <MenuItem onClick={props.onExportButtonClick}>
                        <FormattedMessage
                            defaultMessage="export"
                            description="Menu item to export the selected item"
                            id="gui.spriteSelectorItem.contextMenuExport"
                        />
                    </MenuItem>
                ) : null }
                {hasPrimarySection && hasMiddleSection ? <MenuDivider /> : null}
                {props.onRenameButtonClick ? (
                    <MenuItem onClick={props.onRenameButtonClick}>
                        <FormattedMessage
                            defaultMessage="rename"
                            description="Menu item to rename an item"
                            id="tw.spriteSelectorItem.rename"
                        />
                    </MenuItem>
                ) : null}
                {showDeleteSingle ? (
                    <DangerousMenuItem onClick={props.onDeleteButtonClick}>
                        <FormattedMessage
                            defaultMessage="delete"
                            description="Menu item to delete in the right click menu"
                            id="gui.spriteSelectorItem.contextMenuDelete"
                        />
                    </DangerousMenuItem>
                ) : null }
                {showDeleteChecked ? (
                    <DangerousMenuItem onClick={props.onDeleteChecked}>
                        <FormattedMessage
                            defaultMessage="删除已勾选({count}项)"
                            description="Menu item to delete all checked items in the right click menu"
                            id="gui.spriteSelectorItem.contextMenuDeleteChecked"
                            values={{count: props.checkedCount}}
                        />
                    </DangerousMenuItem>
                ) : null }
                {hasAnyBeforeFolder && hasFolderSection ? <MenuDivider /> : null}
                {props.onCreateFolder ? (
                    <MenuItem onClick={props.onCreateFolder}>
                        <FormattedMessage
                            defaultMessage="创建文件夹"
                            description="Menu item to create a sprite folder for this sprite"
                            id="sky.spriteSelector.createFolder"
                        />
                    </MenuItem>
                ) : null}
                {folderOptions.map(folder => (
                    <MenuItem
                        key={`move-to-folder-${folder}`}
                        onClick={() => props.onMoveToFolder(folder)}
                    >
                        <FormattedMessage
                            defaultMessage="加入文件夹：{folder}"
                            description="Menu item to move a sprite into an existing folder"
                            id="sky.spriteSelector.addToFolder"
                            values={{folder}}
                        />
                    </MenuItem>
                ))}
                {!props.isFolder && props.inFolder && props.onMoveToFolder ? (
                    <MenuItem onClick={() => props.onMoveToFolder(null)}>
                        <FormattedMessage
                            defaultMessage="移出文件夹"
                            description="Menu item to remove a sprite from its current folder"
                            id="sky.spriteSelector.removeFromFolder"
                        />
                    </MenuItem>
                ) : null}
            </ContextMenu>
        ) : null}
    </ContextMenuTrigger>
    );
};

SpriteSelectorItem.propTypes = {
    checked: PropTypes.bool,
    checkedCount: PropTypes.number,
    className: PropTypes.string,
    componentRef: PropTypes.func,
    costumeURL: PropTypes.string,
    customMenuItems: PropTypes.arrayOf(PropTypes.shape({
        dangerous: PropTypes.bool,
        key: PropTypes.string.isRequired,
        label: PropTypes.node.isRequired,
        onClick: PropTypes.func.isRequired
    })),
    details: PropTypes.string,
    dropTargetId: PropTypes.string,
    folderNames: PropTypes.arrayOf(PropTypes.string),
    inFolder: PropTypes.string,
    indent: PropTypes.number,
    isFolder: PropTypes.bool,
    // eslint-disable-next-line react/forbid-prop-types
    name: PropTypes.any,
    nameContent: PropTypes.node,
    number: PropTypes.number,
    onClick: PropTypes.func,
    onCheckToggle: PropTypes.func,
    onCreateFolder: PropTypes.func,
    onDeleteChecked: PropTypes.func,
    onDeleteButtonClick: PropTypes.func,
    onDuplicateButtonClick: PropTypes.func,
    onExportButtonClick: PropTypes.func,
    onMoveToFolder: PropTypes.func,
    onOpenInFileManager: PropTypes.func,
    onRenameButtonClick: PropTypes.func,
    onMouseDown: PropTypes.func,
    onMouseEnter: PropTypes.func,
    onMouseLeave: PropTypes.func,
    preventContextMenu: PropTypes.bool,
    rightContent: PropTypes.node,
    selected: PropTypes.bool.isRequired,
    // 'modern' = 造型页横排卡片；'se' = SE 角色行；'se-costume' = SE 造型行
    variant: PropTypes.string
};

export default SpriteSelectorItem;
