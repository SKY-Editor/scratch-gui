import PropTypes from 'prop-types';
import React from 'react';
import classNames from 'classnames';
import {FormattedMessage} from 'react-intl';
import SpriteSelectorItem from '../../containers/sprite-selector-item.jsx';
import Box from '../box/box.jsx';
import ActionMenu from '../action-menu/action-menu.jsx';
import SortableAsset from './sortable-asset.jsx';
import SortableHOC from '../../lib/sortable-hoc.jsx';
import DragConstants from '../../lib/drag-constants';
import {getFolderNames, makeUniqueFolderName} from '../../lib/sky-folder-utils';
import {SkyFolderDraftRow, SkyFolderName} from '../sprite-selector/sky-sprite-row-fields.jsx';

import styles from './selector.css';

const Selector = props => {
    const {
        buttons,
        checkedItems,
        checkedCount,
        containerRef,
        dragType,
        isRtl,
        items,
        selectedItemIndex,
        draggingIndex,
        draggingType,
        ordering,
        onAddSortable,
        onRemoveSortable,
        onCheckToggle,
        onDeleteChecked,
        onDeleteClick,
        onDuplicateClick,
        onExportClick,
        onItemClick,
        onOpenInFileManager,
        variant
    } = props;

    const isRelevantDrag = draggingType === dragType;
    // 造型页支持两套列表：modern 卡片（旧版）与 SE 紧凑行（与文件管理器同步）。
    const isModern = variant === 'modern';
    const isSe = variant === 'se';
    const itemVariant = isSe ? 'se-costume' : variant;
    const [folderDraft, setFolderDraft] = React.useState(null);
    const [folderRenameRequest, setFolderRenameRequest] = React.useState({name: null, token: 0});
    const getExistingFolderNames = React.useCallback(() => {
        const names = getFolderNames(items);
        const bridge = window.SKYEditorFolders;
        if (bridge && typeof bridge.getFolders === 'function') {
            const registeredNames = bridge.getFolders({scope: dragType});
            if (Array.isArray(registeredNames)) {
                for (const folderName of registeredNames) names.add(folderName);
            }
        }
        return names;
    }, [dragType, items]);

    React.useEffect(() => {
        if (!isSe) return;
        const handleCreateFolderRequest = event => {
            const detail = event && event.detail;
            if (!detail ||
                String(detail.scope || '').toUpperCase() !== String(dragType || '').toUpperCase() ||
                typeof detail.targetIndex !== 'number') {
                return;
            }
            setFolderDraft({
                targetIndex: detail.targetIndex,
                value: makeUniqueFolderName('新建文件夹', getExistingFolderNames()),
                placeholder: '文件夹名称'
            });
        };
        window.addEventListener('sky-folder-create-request', handleCreateFolderRequest);
        return () => window.removeEventListener('sky-folder-create-request', handleCreateFolderRequest);
    }, [dragType, getExistingFolderNames, isSe]);

    const handleFolderDraftChange = React.useCallback(value => {
        setFolderDraft(previous => (previous ? {...previous, value} : previous));
    }, []);
    const handleFolderDraftCancel = React.useCallback(() => {
        setFolderDraft(null);
    }, []);
    const handleFolderDraftCommit = React.useCallback(value => {
        if (!folderDraft) return;
        const name = String(value || '').trim();
        const bridge = window.SKYEditorFolders;
        if (!name || !bridge || typeof bridge.createFolder !== 'function') return;
        const accepted = bridge.createFolder({
            scope: dragType,
            targetIndex: folderDraft.targetIndex,
            name
        });
        if (!accepted) return;
        setFolderDraft(null);
        setFolderRenameRequest(previous => ({
            name,
            token: previous.token + 1
        }));
    }, [dragType, folderDraft]);
    const handleFolderRenameRequest = React.useCallback(folderName => {
        setFolderRenameRequest(previous => ({
            name: folderName,
            token: previous.token + 1
        }));
    }, []);
    const handleFolderRenameCancel = React.useCallback(() => {
        setFolderRenameRequest(previous => ({
            name: null,
            token: previous.token + 1
        }));
    }, []);
    const handleFolderRenameCommit = React.useCallback((oldName, newName) => {
        const bridge = window.SKYEditorFolders;
        if (!bridge || typeof bridge.renameFolder !== 'function') return false;
        const accepted = bridge.renameFolder({
            scope: dragType,
            oldName,
            newName
        });
        if (accepted) {
            setFolderRenameRequest(previous => ({
                name: null,
                token: previous.token + 1
            }));
        }
        return accepted;
    }, [dragType]);
    const handleFolderRemove = React.useCallback(folderName => {
        const bridge = window.SKYEditorFolders;
        if (!bridge || typeof bridge.removeFolder !== 'function') return;
        bridge.removeFolder({
            scope: dragType,
            folder: folderName
        });
        setFolderRenameRequest(previous => ({
            name: null,
            token: previous.token + 1
        }));
    }, [dragType]);

    let newButtonSection = null;

    if (buttons.length > 0) {
        const {img, title, onClick} = buttons[0];
        const moreButtons = buttons.slice(1);
        newButtonSection = (
            <Box className={styles.newButtons}>
                <ActionMenu
                    img={img}
                    moreButtons={moreButtons}
                    title={title}
                    tooltipPlace={isRtl ? 'left' : 'right'}
                    onClick={onClick}
                />
            </Box>
        );
    }

    return (
        <Box
            className={classNames(
                props.className,
                styles.wrapper,
                isModern && styles.wrapperModern,
                isSe && styles.wrapperSe
            )}
            componentRef={containerRef}
        >
            <Box
                className={classNames(
                    styles.listArea,
                    isModern && styles.listAreaModern,
                    isSe && styles.listAreaSe
                )}
            >
                {folderDraft ? (
                    <SkyFolderDraftRow
                        placeholder={folderDraft.placeholder}
                        value={folderDraft.value}
                        onCancel={handleFolderDraftCancel}
                        onChange={handleFolderDraftChange}
                        onCommit={handleFolderDraftCommit}
                    />
                ) : null}
                {items.map((item, index) => {
                    const itemData = item.name && typeof item.name === 'object' ? item.name : null;
                    const isFolder = !!(itemData && typeof itemData.folder === 'string');
                    const folderName = isFolder ? itemData.folder : null;
                    const indent = isSe && itemData && typeof itemData.inFolder === 'string' ? 1 : 0;
                    const folderMenuItems = isFolder ? [
                        {
                            key: 'rename-folder',
                            label: <FormattedMessage
                                defaultMessage="重命名文件夹"
                                description="Menu item to rename a costume folder in the SKYEditor costume pane"
                                id="sky.costumeSelector.renameFolder"
                            />,
                            onClick: () => handleFolderRenameRequest(folderName)
                        },
                        {
                            key: 'remove-folder',
                            dangerous: true,
                            label: <FormattedMessage
                                defaultMessage="删除文件夹"
                                description="Menu item to remove a costume folder in the SKYEditor costume pane"
                                id="sky.costumeSelector.removeFolder"
                            />,
                            onClick: () => handleFolderRemove(folderName)
                        }
                    ] : null;
                    return (
                        <SortableAsset
                            id={item.name}
                            index={isRelevantDrag ? ordering.indexOf(index) : index}
                            key={item.name}
                            onAddSortable={onAddSortable}
                            onRemoveSortable={onRemoveSortable}
                        >
                            <SpriteSelectorItem
                                asset={isSe && isFolder ? null : item.asset}
                                checked={!isFolder && onCheckToggle && checkedItems ? checkedItems.has(index) : false}
                                checkedCount={isFolder ? 0 : (onDeleteChecked ? checkedCount : 0)}
                                className={classNames(styles.listItem, {
                                    [styles.listItemModern]: isModern,
                                    [styles.listItemSe]: isSe,
                                    [styles.placeholder]: isRelevantDrag && index === draggingIndex
                                })}
                                costumeURL={isSe && isFolder ? null : item.url}
                                customMenuItems={isSe ? folderMenuItems : null}
                                details={isSe && isFolder ? null : item.details}
                                dragPayload={item.dragPayload}
                                dragType={dragType}
                                id={index}
                                indent={isSe ? indent : 0}
                                index={index}
                                isFolder={isFolder}
                                name={item.name}
                                nameContent={isSe && isFolder ? (
                                    <SkyFolderName
                                        folder={folderName}
                                        open={!!itemData.folderOpen}
                                        renameToken={folderRenameRequest &&
                                            folderRenameRequest.name === folderName ?
                                            folderRenameRequest.token : 0}
                                        onRenameCancel={handleFolderRenameCancel}
                                        onRenameFolder={handleFolderRenameCommit}
                                    />
                                ) : null}
                                number={index + 1 /* 1-indexed */}
                                rightContent={isSe && isFolder ? (
                                    <span className={styles.seFolderCount}>
                                        {item.items ? item.items.length : 0}
                                    </span>
                                ) : null}
                                selected={!isFolder && index === selectedItemIndex}
                                variant={itemVariant}
                                onClick={onItemClick}
                                onCheckToggle={!isFolder && onCheckToggle ? () => onCheckToggle(index) : null}
                                onDeleteButtonClick={isFolder ? null : onDeleteClick}
                                onDeleteChecked={isFolder ? null : onDeleteChecked}
                                onDuplicateButtonClick={isFolder ? null : onDuplicateClick}
                                onExportButtonClick={isFolder ? null : onExportClick}
                                onOpenInFileManager={isFolder || !onOpenInFileManager ? null : () => onOpenInFileManager(index)}
                            />
                        </SortableAsset>
                    );
                })}
            </Box>
            {newButtonSection}
        </Box>
    );
};

Selector.propTypes = {
    buttons: PropTypes.arrayOf(PropTypes.shape({
        title: PropTypes.string.isRequired,
        img: PropTypes.string.isRequired,
        onClick: PropTypes.func
    })),
    checkedItems: PropTypes.object,
    checkedCount: PropTypes.number,
    className: PropTypes.string,
    containerRef: PropTypes.func,
    dragType: PropTypes.oneOf(Object.keys(DragConstants)),
    draggingIndex: PropTypes.number,
    draggingType: PropTypes.oneOf(Object.keys(DragConstants)),
    isRtl: PropTypes.bool,
    items: PropTypes.arrayOf(PropTypes.shape({
        url: PropTypes.string,
        name: PropTypes.any // modified by folders addon
    })),
    onAddSortable: PropTypes.func,
    onCheckToggle: PropTypes.func,
    onDeleteChecked: PropTypes.func,
    onDeleteClick: PropTypes.func,
    onDuplicateClick: PropTypes.func,
    onExportClick: PropTypes.func,
    onItemClick: PropTypes.func.isRequired,
    onOpenInFileManager: PropTypes.func,
    onRemoveSortable: PropTypes.func,
    ordering: PropTypes.arrayOf(PropTypes.number),
    selectedItemIndex: PropTypes.number.isRequired,
    // 'modern' = 造型页卡片式列表；'se' = SE 紧凑行；其它/不传 = 上游竖排格子
    variant: PropTypes.string
};

export default SortableHOC(Selector);
