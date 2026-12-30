import PropTypes from 'prop-types';
import React from 'react';
import {createPortal} from 'react-dom';
import classNames from 'classnames';
import bindAll from 'lodash.bindall';
import {defineMessages, injectIntl, intlShape, FormattedMessage} from 'react-intl';
import {Box, ChevronDown, FolderPlus, Image as ImageIcon, Paintbrush, Plus, Search, Sparkles, Upload} from 'lucide-react';

import BoxComponent from '../box/box.jsx';
import SpriteInfo from '../../containers/sprite-info.jsx';
import SpriteList from './sprite-list.jsx';
import ActionMenu from '../action-menu/action-menu.jsx';
import {STAGE_DISPLAY_SIZES} from '../../lib/layout-constants';
import {getFolderNames, makeUniqueFolderName} from '../../lib/sky-folder-utils';
import {requestOpenTargetInPane} from '../../lib/sky-split-workspace.js';
import DragConstants from '../../lib/drag-constants';
import DragRecognizer from '../../lib/drag-recognizer';
import {isRtl} from '@turbowarp/scratch-l10n';
import SettingsStore from '../../addons/settings-store-singleton';

import styles from './sprite-selector.css';
import contextMenuStyles from '../context-menu/context-menu.css';

import fileUploadIcon from '../action-menu/icon--file-upload.svg';
import paintIcon from '../action-menu/icon--paint.svg';
import spriteIcon from '../action-menu/icon--sprite.svg';
import surpriseIcon from '../action-menu/icon--surprise.svg';
import searchIcon from '../action-menu/icon--search.svg';

const messages = defineMessages({
    addSpriteFromLibrary: {
        id: 'gui.spriteSelector.addSpriteFromLibrary',
        description: 'Button to add a sprite in the target pane from library',
        defaultMessage: 'Choose a Sprite'
    },
    addSpriteFromPaint: {
        id: 'gui.spriteSelector.addSpriteFromPaint',
        description: 'Button to add a sprite in the target pane from paint',
        defaultMessage: 'Paint'
    },
    addSpriteFromSurprise: {
        id: 'gui.spriteSelector.addSpriteFromSurprise',
        description: 'Button to add a random sprite in the target pane',
        defaultMessage: 'Surprise'
    },
    addSpriteFromFile: {
        id: 'gui.spriteSelector.addSpriteFromFile',
        description: 'Button to add a sprite in the target pane from file',
        defaultMessage: 'Upload Sprite'
    },
    add3dSprite: {
        id: 'gui.spriteSelector.add3dSprite',
        description: 'Button to create a 3D sprite in a 3D project',
        defaultMessage: '新建 3D 角色'
    },
    searchSprites: {
        id: 'gui.spriteSelector.searchSprites',
        description: 'Placeholder for the sprite search box in the SKYEditor sprite pane',
        defaultMessage: 'Search sprites...'
    },
    newSprite: {
        id: 'sky.spriteSelector.newSprite',
        description: 'Button to create a new sprite in the SKYEditor sprite pane',
        defaultMessage: '新建角色'
    },
    newBackdrop: {
        id: 'sky.spriteSelector.newBackdrop',
        description: 'Button to create a new backdrop in the SKYEditor sprite pane',
        defaultMessage: '新建背景'
    },
    newSpriteMenu: {
        id: 'sky.spriteSelector.newSpriteMenu',
        description: 'Aria label for the new sprite options button in the SKYEditor sprite pane',
        defaultMessage: '新建角色选项'
    },
    newBackdropMenu: {
        id: 'sky.spriteSelector.newBackdropMenu',
        description: 'Aria label for the new backdrop options button in the SKYEditor sprite pane',
        defaultMessage: '新建背景选项'
    },
    hdUpload: {
        id: 'sky.spriteSelector.hdUpload',
        description: 'Menu item that uploads an image using the HD image upload addon',
        defaultMessage: '高清上传'
    },
    newFolder: {
        id: 'sky.spriteSelector.newFolder',
        description: 'Button on the SKYEditor sprite pane toolbar to create a sprite folder',
        defaultMessage: '新建文件夹'
    },
    newFolderPlaceholder: {
        id: 'sky.spriteSelector.newFolderPlaceholder',
        description: 'Placeholder for the inline new sprite folder name input',
        defaultMessage: '文件夹名称'
    },
    chooseSpriteFirst: {
        id: 'sky.spriteSelector.chooseSpriteFirst',
        description: 'Tooltip shown when creating a sprite folder without selecting a sprite',
        defaultMessage: '请先选择一个角色'
    },
    importSprite: {
        id: 'sky.spriteSelector.importSprite',
        description: 'Menu item that imports a sprite from a file in the sprite pane context menu',
        defaultMessage: '导入角色'
    },
    chooseSprite: {
        id: 'sky.spriteSelector.chooseSprite',
        description: 'Menu item that opens the sprite library in the sprite pane context menu',
        defaultMessage: '选择角色'
    },
    addBackdropFromLibrary: {
        id: 'gui.spriteSelector.addBackdropFromLibrary',
        description: 'Button to add a backdrop in the target pane from library',
        defaultMessage: 'Choose a Backdrop'
    },
    addBackdropFromPaint: {
        id: 'gui.stageSelector.addBackdropFromPaint',
        description: 'Button to add a backdrop in the target pane from paint',
        defaultMessage: 'Paint'
    },
    addBackdropFromFile: {
        id: 'gui.stageSelector.addBackdropFromFile',
        description: 'Button to add a backdrop in the target pane from file',
        defaultMessage: 'Upload Backdrop'
    }
});

// 角色区底部「背景板」行：外观与原来保持一致，额外接入 DragRecognizer，
// 让背景板能和角色行一样拖到左/右积木区切换窗格所属 target。
class SpriteStageRow extends React.Component {
    constructor (props) {
        super(props);
        bindAll(this, [
            'handleClick',
            'handleDrag',
            'handleDragEnd',
            'handleMouseDown'
        ]);
        this.noClick = false;
        this.dragStarted = false;
        this.dragRecognizer = new DragRecognizer({
            onDrag: this.handleDrag,
            onDragEnd: this.handleDragEnd
        });
    }
    componentWillUnmount () {
        this.dragRecognizer.reset();
    }
    handleClick (e) {
        if (e.target && typeof e.target.closest === 'function' && e.target.closest('[role="menu"]')) {
            return;
        }
        if (!this.noClick) this.props.onClick();
    }
    handleDrag (currentOffset) {
        if (!this.props.onDrag) return;
        this.dragStarted = true;
        this.noClick = true;
        this.props.onDrag({
            img: this.props.thumbnail,
            currentOffset: currentOffset,
            dragging: true,
            dragType: DragConstants.SPRITE,
            index: null,
            payload: this.props.stageId
        });
    }
    handleDragEnd () {
        if (this.dragStarted) {
            this.dragStarted = false;
            if (this.props.onDrag) {
                this.props.onDrag({
                    img: null,
                    currentOffset: null,
                    dragging: false,
                    dragType: null,
                    index: null
                });
            }
        }
        setTimeout(() => {
            this.noClick = false;
        });
    }
    handleMouseDown (e) {
        this.dragRecognizer.start(e);
    }
    render () {
        return (
            <button
                className={classNames(styles.seStageRow, {
                    [styles.seStageRowSelected]: this.props.selected
                })}
                data-sky-stage-row="true"
                data-sky-drop-target={this.props.stageId}
                type="button"
                onClick={this.handleClick}
                onContextMenu={this.props.onContextMenu}
                onMouseDown={this.handleMouseDown}
                onTouchStart={this.handleMouseDown}
            >
                <span className={styles.seThumb}>
                    {this.props.thumbnail ? (
                        <img
                            alt=""
                            draggable={false}
                            src={this.props.thumbnail}
                        />
                    ) : (
                        <ImageIcon
                            aria-hidden="true"
                            size={14}
                            strokeWidth={1.6}
                        />
                    )}
                </span>
                <span className={styles.seNameText}>
                    <FormattedMessage
                        defaultMessage="Backdrop Board"
                        description="Label for the stage row in the SKYEditor sprite pane"
                        id="sky.stageSelector.backdropBoard"
                    />
                </span>
            </button>
        );
    }
}

SpriteStageRow.propTypes = {
    onContextMenu: PropTypes.func,
    onDrag: PropTypes.func,
    onClick: PropTypes.func.isRequired,
    selected: PropTypes.bool,
    stageId: PropTypes.string.isRequired,
    thumbnail: PropTypes.string
};

const SpriteSelectorComponent = function (props) {
    const {
        checkedCount,
        checkedItems,
        editingTarget,
        hoveredTarget,
        intl,
        onChangeSpriteDirection,
        onChangeSpriteName,
        onChangeSpriteRotationStyle,
        onChangeSpriteSize,
        onChangeSpriteVisibility,
        onChangeSpriteX,
        onChangeSpriteY,
        onChangeSpriteZ,
        onCheckToggle,
        onDeleteChecked,
        onDrop,
        onDeleteSprite,
        onDuplicateSprite,
        onExportSprite,
        onFileUploadClick,
        onBackdropFileUploadClick,
        onBackdropUpload,
        onHdSpriteUpload,
        onHdBackdropUpload,
        onNewSpriteClick,
        onNew3dSpriteClick,
        onNewBackdropClick,
        onOpenInFileManager,
        onStageDrag,
        onPaintSpriteClick,
        onPaintBackdropClick,
        onSelectSprite,
        onSpriteUpload,
        onSurpriseSpriteClick,
        raised,
        selectedId,
        backdropFileInput,
        spriteFileInput,
        spritePaneStyle,
        sprites,
        stage,
        stageSize,
        ...componentProps
    } = props;
    const [searchQuery, setSearchQuery] = React.useState('');
    const [openMenu, setOpenMenu] = React.useState(null);
    const [blankMenuPosition, setBlankMenuPosition] = React.useState(null);
    const [stageMenuPosition, setStageMenuPosition] = React.useState(null);
    const [renameRequest, setRenameRequest] = React.useState({id: null, token: 0});
    const [folderDraft, setFolderDraft] = React.useState(null);
    const [folderRenameRequest, setFolderRenameRequest] = React.useState({name: null, token: 0});
    const [, refreshAddonState] = React.useState(0);
    const createMenuRef = React.useRef(null);
    const blankMenuRef = React.useRef(null);
    const stageMenuRef = React.useRef(null);
    const spriteToggleRef = React.useRef(null);
    const backdropToggleRef = React.useRef(null);
    const hdSpriteInputRef = React.useRef(null);
    const hdBackdropInputRef = React.useRef(null);
    const isSe = spritePaneStyle === 'se';

    const isAddonEnabled = addonId => {
        try {
            return SettingsStore.getAddonEnabled(addonId);
        } catch (error) {
            return false;
        }
    };
    const getAddonChoice = (addonId, settingId, fallback) => {
        try {
            if (!SettingsStore.getAddonEnabled(addonId)) return fallback;
            return SettingsStore.getAddonSetting(addonId, settingId) || fallback;
        } catch (error) {
            return fallback;
        }
    };
    const hdUploadEnabled = isAddonEnabled('better-img-uploads');
    const foldersEnabled = isAddonEnabled('folders');
    const spriteDefaultAction = getAddonChoice('paint-by-default', 'sprite', 'library');

    // 插件设置变化时立刻刷新按钮默认行为和“高清上传”菜单项，不需要重载页面。
    React.useEffect(() => {
        const handleSettingsChanged = event => {
            const addonId = event && event.detail && event.detail.addonId;
            if (addonId && addonId !== 'better-img-uploads' && addonId !== 'paint-by-default' && addonId !== 'folders') {
                return;
            }
            refreshAddonState(version => version + 1);
        };
        const handleStorage = event => {
            if (!event.key || event.key === 'tw:addons') {
                refreshAddonState(version => version + 1);
            }
        };
        SettingsStore.addEventListener('setting-changed', handleSettingsChanged);
        SettingsStore.addEventListener('addon-changed', handleSettingsChanged);
        window.addEventListener('storage', handleStorage);
        return () => {
            SettingsStore.removeEventListener('setting-changed', handleSettingsChanged);
            SettingsStore.removeEventListener('addon-changed', handleSettingsChanged);
            window.removeEventListener('storage', handleStorage);
        };
    }, []);

    // 下拉菜单的外点关闭和 Esc 关闭。挂在 document 上而不是靠遮罩，
    // 这样菜单不会改变角色区的布局，也不会挡住下面的角色行。
    React.useEffect(() => {
        if (!openMenu) return;
        const handlePointerDown = event => {
            if (!createMenuRef.current || createMenuRef.current.contains(event.target)) {
                return;
            }
            setOpenMenu(null);
        };
        const handleKeyDown = event => {
            if (event.key !== 'Escape') return;
            const toggle = openMenu === 'sprite' ? spriteToggleRef.current : backdropToggleRef.current;
            setOpenMenu(null);
            if (toggle) toggle.focus();
        };
        document.addEventListener('pointerdown', handlePointerDown);
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('pointerdown', handlePointerDown);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [openMenu]);

    // 角色区空白处右键菜单：点击菜单外或按 Esc 关闭。
    React.useEffect(() => {
        if (!blankMenuPosition) return;
        const handlePointerDown = event => {
            if (blankMenuRef.current && blankMenuRef.current.contains(event.target)) {
                return;
            }
            setBlankMenuPosition(null);
        };
        const handleKeyDown = event => {
            if (event.key === 'Escape') setBlankMenuPosition(null);
        };
        document.addEventListener('pointerdown', handlePointerDown);
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('pointerdown', handlePointerDown);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [blankMenuPosition]);

    // 背景板右键菜单：点击菜单外或按 Esc 关闭。
    React.useEffect(() => {
        if (!stageMenuPosition) return;
        const handlePointerDown = event => {
            if (stageMenuRef.current && stageMenuRef.current.contains(event.target)) {
                return;
            }
            setStageMenuPosition(null);
        };
        const handleKeyDown = event => {
            if (event.key === 'Escape') setStageMenuPosition(null);
        };
        document.addEventListener('pointerdown', handlePointerDown);
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('pointerdown', handlePointerDown);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [stageMenuPosition]);

    let selectedSprite = sprites[selectedId];
    let spriteInfoDisabled = false;
    if (typeof selectedSprite === 'undefined') {
        selectedSprite = {};
        spriteInfoDisabled = true;
    }
    const selectedIs3d = Boolean(selectedSprite.kind === '3d' || (
        selectedSprite.kind !== '2d' && (
            selectedSprite.space === 'content' ||
            Boolean(selectedSprite.sky3d)
        )
    ));
    const selectedZ = selectedIs3d && selectedSprite.sky3d &&
        typeof selectedSprite.sky3d.z === 'number' ?
        selectedSprite.sky3d.z : 0;
    const canCreateFolder = foldersEnabled;
    const normalizedQuery = searchQuery.trim().toLowerCase();
    const getSpriteName = sprite => {
        if (typeof sprite.name === 'string') return sprite.name;
        if (sprite.name && typeof sprite.name.realName === 'string') return sprite.name.realName;
        return sprite.name ? String(sprite.name) : '';
    };
    const spriteItems = Object.keys(sprites)
        .map(id => sprites[id])
        .filter(sprite => !normalizedQuery ||
            getSpriteName(sprite).toLowerCase()
                .includes(normalizedQuery));
    const stageUrl = stage && stage.costume && stage.costume.asset ?
        stage.costume.asset.encodeDataURI() : null;
    // SKY: 3D 项目多一个「新建 3D 角色」入口；2D 项目里这个回调是 null，菜单不出现
    const moreButtons = [];
    if (onNew3dSpriteClick) {
        moreButtons.push({
            title: intl.formatMessage(messages.add3dSprite),
            img: spriteIcon,
            onClick: onNew3dSpriteClick
        });
    }
    moreButtons.push({
        title: intl.formatMessage(messages.addSpriteFromFile),
        img: fileUploadIcon,
        onClick: onFileUploadClick,
        fileAccept: '.svg, .png, .bmp, .jpg, .jpeg, .jfif, .webp, .sprite2, .sprite3, .gif',
        fileChange: onSpriteUpload,
        fileInput: spriteFileInput,
        fileMultiple: true
    }, {
        title: intl.formatMessage(messages.addSpriteFromSurprise),
        img: surpriseIcon,
        onClick: onSurpriseSpriteClick // TODO need real function for this
    }, {
        title: intl.formatMessage(messages.addSpriteFromPaint),
        img: paintIcon,
        onClick: onPaintSpriteClick // TODO need real function for this
    }, {
        title: intl.formatMessage(messages.addSpriteFromLibrary),
        img: searchIcon,
        onClick: onNewSpriteClick
    });
    // SE 版把新建入口收进顶部工具栏。主按钮保留默认动作，右侧箭头负责展开二级菜单。
    const handleSpriteDefaultClick = React.useCallback(() => {
        setOpenMenu(null);
        if (spriteDefaultAction === 'paint' && onPaintSpriteClick) {
            onPaintSpriteClick();
        } else if (spriteDefaultAction === 'upload' && onFileUploadClick) {
            onFileUploadClick();
        } else if (onNewSpriteClick) {
            // surprise 已被新版角色区移除，插件选了 surprise 时回退到角色库。
            onNewSpriteClick();
        }
    }, [spriteDefaultAction, onPaintSpriteClick, onFileUploadClick, onNewSpriteClick]);
    const handleBackdropDefaultClick = React.useCallback(() => {
        setOpenMenu(null);
        if (onNewBackdropClick) onNewBackdropClick();
    }, [onNewBackdropClick]);
    const handleSpriteMenuToggle = React.useCallback(() => {
        setOpenMenu(open => (open === 'sprite' ? null : 'sprite'));
    }, []);
    const handleBackdropMenuToggle = React.useCallback(() => {
        setOpenMenu(open => (open === 'backdrop' ? null : 'backdrop'));
    }, []);
    const handleCloseMenu = React.useCallback(() => {
        setOpenMenu(null);
    }, []);
    const handleSearchChange = React.useCallback(event => {
        setSearchQuery(event.target.value);
    }, []);
    const handleStageClick = React.useCallback(() => {
        onSelectSprite(stage.id);
    }, [onSelectSprite, stage]);
    const handleRenameSprite = React.useCallback(id => {
        setRenameRequest(previous => ({
            id,
            token: previous.token + 1
        }));
    }, []);
    const beginNewFolder = React.useCallback(targetId => {
        if (!foldersEnabled) return;
        const existingFolderNames = getFolderNames(sprites);
        const folderBridge = window.SKYEditorFolders;
        if (folderBridge && typeof folderBridge.getFolders === 'function') {
            const registeredNames = folderBridge.getFolders({scope: 'SPRITE'});
            if (Array.isArray(registeredNames)) {
                for (const folderName of registeredNames) existingFolderNames.add(folderName);
            }
        }
        // 空白处/工具栏创建空文件夹；从角色右键菜单进入时会传入该角色 targetId，
        // 由 folders 插件的 createFolderInScope 在创建后自动把该角色移入新文件夹。
        setFolderDraft({
            targetId: targetId || null,
            value: makeUniqueFolderName('新建文件夹', existingFolderNames),
            placeholder: intl.formatMessage(messages.newFolderPlaceholder)
        });
    }, [foldersEnabled, intl, sprites]);
    const handleCreateSpriteFolder = React.useCallback(targetId => {
        beginNewFolder(targetId);
    }, [beginNewFolder]);
    const handleMoveSpriteToFolder = React.useCallback((targetId, folder) => {
        if (!targetId) return false;
        const folderBridge = window.SKYEditorFolders;
        if (!folderBridge || typeof folderBridge.setItemFolder !== 'function') return false;
        return folderBridge.setItemFolder({
            scope: 'SPRITE',
            targetId,
            folder
        });
    }, []);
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
            scope: 'SPRITE',
            targetId: folderDraft.targetId,
            name
        });
        if (!accepted) return;
        setFolderDraft(null);
        setFolderRenameRequest(previous => ({
            name,
            token: previous.token + 1
        }));
    }, [folderDraft]);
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
            scope: 'SPRITE',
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
    }, []);
    const handleFolderRemove = React.useCallback(folderName => {
        const bridge = window.SKYEditorFolders;
        if (!bridge || typeof bridge.removeFolder !== 'function') return;
        bridge.removeFolder({
            scope: 'SPRITE',
            folder: folderName
        });
        setFolderRenameRequest(previous => ({
            name: null,
            token: previous.token + 1
        }));
    }, []);
    React.useEffect(() => {
        const handleCreateFolderRequest = event => {
            const detail = event && event.detail;
            if (!detail || String(detail.scope || '').toUpperCase() !== 'SPRITE') return;
            beginNewFolder(detail.targetId);
        };
        window.addEventListener('sky-folder-create-request', handleCreateFolderRequest);
        return () => window.removeEventListener('sky-folder-create-request', handleCreateFolderRequest);
    }, [beginNewFolder]);
    const handleScrollContextMenu = React.useCallback(event => {
        const target = event.target;
        if (target && target.closest && (
            target.closest('[data-sky-sprite-item]') ||
            target.closest('[data-sky-stage-row]') ||
            target.closest('button') ||
            target.closest('input')
        )) {
            return;
        }
        event.preventDefault();
        setOpenMenu(null);
        const menuWidth = 208;
        const menuHeight = foldersEnabled ? 154 : 122;
        const x = Math.max(8, Math.min(event.clientX, window.innerWidth - menuWidth - 8));
        const y = Math.max(8, Math.min(event.clientY, window.innerHeight - menuHeight - 8));
        setBlankMenuPosition({x, y});
    }, [foldersEnabled]);
    const handleBlankNewSprite = React.useCallback(() => {
        setBlankMenuPosition(null);
        if (onPaintSpriteClick) onPaintSpriteClick();
    }, [onPaintSpriteClick]);
    const handleBlankImportSprite = React.useCallback(() => {
        setBlankMenuPosition(null);
        if (onFileUploadClick) onFileUploadClick();
    }, [onFileUploadClick]);
    const handleBlankChooseSprite = React.useCallback(() => {
        setBlankMenuPosition(null);
        if (onNewSpriteClick) onNewSpriteClick();
    }, [onNewSpriteClick]);
    const handleBlankNewFolder = React.useCallback(() => {
        setBlankMenuPosition(null);
        beginNewFolder();
    }, [beginNewFolder]);
    const handleContextMenuInside = React.useCallback(event => {
        event.preventDefault();
        event.stopPropagation();
    }, []);
    const handleStageContextMenu = React.useCallback(event => {
        if (!stage || !stage.id) return;
        event.preventDefault();
        event.stopPropagation();
        setOpenMenu(null);
        setBlankMenuPosition(null);
        const menuWidth = 208;
        const menuHeight = 122;
        const x = Math.max(8, Math.min(event.clientX, window.innerWidth - menuWidth - 8));
        const y = Math.max(8, Math.min(event.clientY, window.innerHeight - menuHeight - 8));
        setStageMenuPosition({x, y});
    }, [stage]);
    const handleStageOpenInPane = React.useCallback(pane => {
        setStageMenuPosition(null);
        if (stage && stage.id) requestOpenTargetInPane(stage.id, pane);
    }, [stage]);
    const handleStageOpenInLeft = React.useCallback(() => {
        handleStageOpenInPane('left');
    }, [handleStageOpenInPane]);
    const handleStageOpenInRight = React.useCallback(() => {
        handleStageOpenInPane('right');
    }, [handleStageOpenInPane]);
    const handleStageOpenInFileManager = React.useCallback(() => {
        setStageMenuPosition(null);
        if (stage && stage.id && onOpenInFileManager) onOpenInFileManager(stage.id);
    }, [onOpenInFileManager, stage]);
    const handleHdSpriteInputChange = React.useCallback(event => {
        const files = Array.from(event.target.files || []);
        event.target.value = null;
        if (onHdSpriteUpload) onHdSpriteUpload(files);
    }, [onHdSpriteUpload]);
    const handleHdBackdropInputChange = React.useCallback(event => {
        const files = Array.from(event.target.files || []);
        event.target.value = null;
        if (onHdBackdropUpload) onHdBackdropUpload(files);
    }, [onHdBackdropUpload]);
    const triggerHdSpriteUpload = React.useCallback(() => {
        setOpenMenu(null);
        if (hdSpriteInputRef.current) hdSpriteInputRef.current.click();
    }, []);
    const triggerHdBackdropUpload = React.useCallback(() => {
        setOpenMenu(null);
        if (hdBackdropInputRef.current) hdBackdropInputRef.current.click();
    }, []);

    const spriteMenuItems = [];
    if (onFileUploadClick) {
        spriteMenuItems.push({
            key: 'upload',
            label: intl.formatMessage(messages.addSpriteFromFile),
            icon: Upload,
            handleClick: onFileUploadClick
        });
    }
    if (onNewSpriteClick) {
        spriteMenuItems.push({
            key: 'library',
            label: intl.formatMessage(messages.addSpriteFromLibrary),
            icon: Search,
            handleClick: onNewSpriteClick
        });
    }
    if (onPaintSpriteClick) {
        spriteMenuItems.push({
            key: 'paint',
            label: intl.formatMessage(messages.addSpriteFromPaint),
            icon: Paintbrush,
            handleClick: onPaintSpriteClick
        });
    }
    if (hdUploadEnabled && onHdSpriteUpload) {
        spriteMenuItems.push({
            key: 'hd',
            label: intl.formatMessage(messages.hdUpload),
            icon: Sparkles,
            handleClick: triggerHdSpriteUpload
        });
    }

    const backdropMenuItems = [];
    if (onBackdropFileUploadClick) {
        backdropMenuItems.push({
            key: 'upload',
            label: intl.formatMessage(messages.addBackdropFromFile),
            icon: Upload,
            handleClick: onBackdropFileUploadClick
        });
    }
    if (onNewBackdropClick) {
        backdropMenuItems.push({
            key: 'library',
            label: intl.formatMessage(messages.addBackdropFromLibrary),
            icon: Search,
            handleClick: onNewBackdropClick
        });
    }
    if (onPaintBackdropClick) {
        backdropMenuItems.push({
            key: 'paint',
            label: intl.formatMessage(messages.addBackdropFromPaint),
            icon: Paintbrush,
            handleClick: onPaintBackdropClick
        });
    }
    if (hdUploadEnabled && onHdBackdropUpload) {
        backdropMenuItems.push({
            key: 'hd',
            label: intl.formatMessage(messages.hdUpload),
            icon: Sparkles,
            handleClick: triggerHdBackdropUpload
        });
    }
    return (
        <BoxComponent
            className={classNames(styles.spriteSelector, {
                [styles.seSpriteSelector]: isSe
            })}
            {...componentProps}
        >

            <SpriteInfo
                className={isSe ? styles.seHiddenSpriteInfo : null}
                direction={selectedSprite.direction}
                disabled={spriteInfoDisabled}
                is3d={selectedIs3d}
                name={selectedSprite.name}
                rotationStyle={selectedSprite.rotationStyle}
                size={selectedSprite.size}
                stageSize={stageSize}
                visible={selectedSprite.visible}
                x={selectedSprite.x}
                y={selectedSprite.y}
                z={selectedZ}
                onChangeDirection={onChangeSpriteDirection}
                onChangeName={onChangeSpriteName}
                onChangeRotationStyle={onChangeSpriteRotationStyle}
                onChangeSize={onChangeSpriteSize}
                onChangeVisibility={onChangeSpriteVisibility}
                onChangeX={onChangeSpriteX}
                onChangeY={onChangeSpriteY}
                onChangeZ={onChangeSpriteZ}
            />

            <SpriteList
                checkedCount={checkedCount}
                checkedItems={checkedItems}
                editingTarget={editingTarget}
                hoveredTarget={hoveredTarget}
                items={spriteItems}
                raised={raised}
                selectedId={selectedId}
                variant={isSe ? 'se' : null}
                onChangeDirection={onChangeSpriteDirection}
                onChangeName={onChangeSpriteName}
                onChangeSize={onChangeSpriteSize}
                onChangeVisibility={onChangeSpriteVisibility}
                onChangeX={onChangeSpriteX}
                onChangeY={onChangeSpriteY}
                onChangeZ={onChangeSpriteZ}
                onCheckToggle={onCheckToggle}
                onCreateSpriteFolder={foldersEnabled ? handleCreateSpriteFolder : null}
                onDeleteChecked={onDeleteChecked}
                onDeleteSprite={onDeleteSprite}
                onDrop={onDrop}
                onDuplicateSprite={onDuplicateSprite}
                onExportSprite={onExportSprite}
                onFolderDraftCancel={handleFolderDraftCancel}
                onFolderDraftChange={handleFolderDraftChange}
                onFolderDraftCommit={handleFolderDraftCommit}
                onFolderRenameCancel={handleFolderRenameCancel}
                onMoveSpriteToFolder={foldersEnabled ? handleMoveSpriteToFolder : null}
                onOpenInFileManager={onOpenInFileManager}
                onRemoveFolder={handleFolderRemove}
                onRenameFolder={handleFolderRenameRequest}
                onRenameFolderCommit={handleFolderRenameCommit}
                onRenameSprite={handleRenameSprite}
                onSelectSprite={onSelectSprite}
                onContextMenu={isSe ? handleScrollContextMenu : null}
                folderDraft={folderDraft}
                folderRenameRequest={folderRenameRequest}
                renameRequest={renameRequest}
            />

            {isSe ? (
                <React.Fragment>
                    <div className={styles.seToolbar}>
                        <label className={styles.seSearchBar}>
                            <Search
                                aria-hidden="true"
                                size={14}
                                strokeWidth={2}
                            />
                            <input
                                className={styles.seSearchInput}
                                aria-label={intl.formatMessage(messages.searchSprites)}
                                autoComplete="off"
                                placeholder={intl.formatMessage(messages.searchSprites)}
                                spellCheck={false}
                                type="text"
                                value={searchQuery}
                                onChange={handleSearchChange}
                            />
                        </label>
                        <div
                            className={styles.seCreateGroup}
                            ref={createMenuRef}
                        >
                            <div className={styles.seCreate}>
                                <div className={styles.seSplitButton}>
                                    <button
                                        className={styles.seSplitMain}
                                        aria-label={intl.formatMessage(messages.newSprite)}
                                        type="button"
                                        onClick={handleSpriteDefaultClick}
                                    >
                                        <Plus
                                            aria-hidden="true"
                                            size={14}
                                            strokeWidth={2}
                                        />
                                        <span>{intl.formatMessage(messages.newSprite)}</span>
                                    </button>
                                    <button
                                        className={classNames(styles.seSplitToggle, {
                                            [styles.seSplitToggleOpen]: openMenu === 'sprite'
                                        })}
                                        aria-expanded={openMenu === 'sprite'}
                                        aria-haspopup="menu"
                                        aria-label={intl.formatMessage(messages.newSpriteMenu)}
                                        ref={spriteToggleRef}
                                        type="button"
                                        onClick={handleSpriteMenuToggle}
                                    >
                                        <ChevronDown
                                            aria-hidden="true"
                                            className={styles.seCreateChevron}
                                            size={12}
                                            strokeWidth={2}
                                        />
                                    </button>
                                </div>
                                {openMenu === 'sprite' ? (
                                    <div
                                        className={styles.seCreateMenu}
                                        role="menu"
                                        onClick={handleCloseMenu}
                                    >
                                        {spriteMenuItems.map(item => {
                                            const Icon = item.icon;
                                            return (
                                                <button
                                                    className={styles.seCreateMenuItem}
                                                    key={item.key}
                                                    role="menuitem"
                                                    type="button"
                                                    onClick={item.handleClick}
                                                >
                                                    <Icon
                                                        aria-hidden="true"
                                                        size={14}
                                                        strokeWidth={1.8}
                                                    />
                                                    <span>{item.label}</span>
                                                </button>
                                            );
                                        })}
                                        {onNew3dSpriteClick ? (
                                            <React.Fragment>
                                                <div className={styles.seCreateMenuDivider} />
                                                <button
                                                    className={styles.seCreateMenuItem}
                                                    role="menuitem"
                                                    type="button"
                                                    onClick={onNew3dSpriteClick}
                                                >
                                                    <Box
                                                        aria-hidden="true"
                                                        size={14}
                                                        strokeWidth={1.8}
                                                    />
                                                    <span>{intl.formatMessage(messages.add3dSprite)}</span>
                                                </button>
                                            </React.Fragment>
                                        ) : null}
                                    </div>
                                ) : null}
                            </div>
                            <div className={styles.seCreate}>
                                <div className={styles.seSplitButton}>
                                    <button
                                        className={styles.seSplitMain}
                                        aria-label={intl.formatMessage(messages.newBackdrop)}
                                        type="button"
                                        onClick={handleBackdropDefaultClick}
                                    >
                                        <ImageIcon
                                            aria-hidden="true"
                                            size={14}
                                            strokeWidth={2}
                                        />
                                        <span>{intl.formatMessage(messages.newBackdrop)}</span>
                                    </button>
                                    <button
                                        className={classNames(styles.seSplitToggle, {
                                            [styles.seSplitToggleOpen]: openMenu === 'backdrop'
                                        })}
                                        aria-expanded={openMenu === 'backdrop'}
                                        aria-haspopup="menu"
                                        aria-label={intl.formatMessage(messages.newBackdropMenu)}
                                        ref={backdropToggleRef}
                                        type="button"
                                        onClick={handleBackdropMenuToggle}
                                    >
                                        <ChevronDown
                                            aria-hidden="true"
                                            className={styles.seCreateChevron}
                                            size={12}
                                            strokeWidth={2}
                                        />
                                    </button>
                                </div>
                                {openMenu === 'backdrop' ? (
                                    <div
                                        className={styles.seCreateMenu}
                                        role="menu"
                                        onClick={handleCloseMenu}
                                    >
                                        {backdropMenuItems.map(item => {
                                            const Icon = item.icon;
                                            return (
                                                <button
                                                    className={styles.seCreateMenuItem}
                                                    key={item.key}
                                                    role="menuitem"
                                                    type="button"
                                                    onClick={item.handleClick}
                                                >
                                                    <Icon
                                                        aria-hidden="true"
                                                        size={14}
                                                        strokeWidth={1.8}
                                                    />
                                                    <span>{item.label}</span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                ) : null}
                            </div>
                        </div>
                        {foldersEnabled ? (
                            <button
                                aria-label={intl.formatMessage(messages.newFolder)}
                                className={styles.seFolderButton}
                                disabled={!canCreateFolder}
                                title={canCreateFolder ?
                                    intl.formatMessage(messages.newFolder) :
                                    intl.formatMessage(messages.chooseSpriteFirst)}
                                type="button"
                                onClick={() => beginNewFolder()}
                            >
                                <FolderPlus
                                    aria-hidden="true"
                                    size={15}
                                    strokeWidth={1.8}
                                />
                            </button>
                        ) : null}
                    </div>
                    <input
                        accept=".svg, .png, .bmp, .jpg, .jpeg, .jfif, .webp, .sprite2, .sprite3, .gif"
                        className={styles.seFileInput}
                        multiple
                        ref={spriteFileInput}
                        type="file"
                        onChange={onSpriteUpload}
                    />
                    <input
                        accept=".svg, .png, .bmp, .jpg, .jpeg, .jfif, .webp, .gif"
                        className={styles.seFileInput}
                        multiple
                        ref={backdropFileInput}
                        type="file"
                        onChange={onBackdropUpload}
                    />
                    <input
                        accept=".svg, .png, .bmp, .jpg, .jpeg, .jfif, .sprite2, .sprite3"
                        className={styles.seFileInput}
                        multiple
                        ref={hdSpriteInputRef}
                        type="file"
                        onChange={handleHdSpriteInputChange}
                    />
                    <input
                        accept=".svg, .png, .bmp, .jpg, .jpeg, .jfif"
                        className={styles.seFileInput}
                        multiple
                        ref={hdBackdropInputRef}
                        type="file"
                        onChange={handleHdBackdropInputChange}
                    />
                </React.Fragment>
            ) : null}

            {isSe && stage && stage.id ? (
                <SpriteStageRow
                    selected={stage.id === selectedId}
                    stageId={stage.id}
                    thumbnail={stageUrl}
                    onClick={handleStageClick}
                    onContextMenu={handleStageContextMenu}
                    onDrag={onStageDrag}
                />
            ) : null}

            {isSe && stageMenuPosition && typeof document !== 'undefined' ? createPortal((
                <nav
                    aria-label="背景板菜单"
                    className={classNames(
                        'react-contextmenu',
                        'react-contextmenu--visible',
                        contextMenuStyles.contextMenu,
                        styles.seContextMenu
                    )}
                    onContextMenu={handleContextMenuInside}
                    ref={stageMenuRef}
                    role="menu"
                    style={{
                        left: `${stageMenuPosition.x}px`,
                        top: `${stageMenuPosition.y}px`
                    }}
                >
                    <button
                        className={classNames(
                            'react-contextmenu-item',
                            contextMenuStyles.menuItem,
                            styles.seContextMenuItem
                        )}
                        role="menuitem"
                        type="button"
                        onClick={handleStageOpenInLeft}
                    >
                        <span>在左侧积木区打开</span>
                    </button>
                    <button
                        className={classNames(
                            'react-contextmenu-item',
                            contextMenuStyles.menuItem,
                            styles.seContextMenuItem
                        )}
                        role="menuitem"
                        type="button"
                        onClick={handleStageOpenInRight}
                    >
                        <span>在右侧积木区打开</span>
                    </button>
                    <button
                        className={classNames(
                            'react-contextmenu-item',
                            contextMenuStyles.menuItem,
                            styles.seContextMenuItem
                        )}
                        role="menuitem"
                        type="button"
                        onClick={handleStageOpenInFileManager}
                    >
                        <span>
                            <FormattedMessage
                                defaultMessage="Open in File Manager"
                                description="Menu item to reveal this item in the project file manager"
                                id="sky.projectFs.openInFileManager"
                            />
                        </span>
                    </button>
                </nav>
            ), document.body) : null}

            {isSe && blankMenuPosition && typeof document !== 'undefined' ? createPortal((
                <nav
                    aria-label="角色区菜单"
                    className={classNames(
                        'react-contextmenu',
                        'react-contextmenu--visible',
                        contextMenuStyles.contextMenu,
                        styles.seContextMenu
                    )}
                    onContextMenu={handleContextMenuInside}
                    ref={blankMenuRef}
                    role="menu"
                    style={{
                        left: `${blankMenuPosition.x}px`,
                        top: `${blankMenuPosition.y}px`
                    }}
                >
                    <button
                        className={classNames(
                            'react-contextmenu-item',
                            contextMenuStyles.menuItem,
                            styles.seContextMenuItem
                        )}
                        role="menuitem"
                        type="button"
                        onClick={handleBlankNewSprite}
                    >
                        <Plus
                            aria-hidden="true"
                            size={14}
                            strokeWidth={1.8}
                        />
                        <span>{intl.formatMessage(messages.newSprite)}</span>
                    </button>
                    <button
                        className={classNames(
                            'react-contextmenu-item',
                            contextMenuStyles.menuItem,
                            styles.seContextMenuItem
                        )}
                        role="menuitem"
                        type="button"
                        onClick={handleBlankImportSprite}
                    >
                        <Upload
                            aria-hidden="true"
                            size={14}
                            strokeWidth={1.8}
                        />
                        <span>{intl.formatMessage(messages.importSprite)}</span>
                    </button>
                    <button
                        className={classNames(
                            'react-contextmenu-item',
                            contextMenuStyles.menuItem,
                            styles.seContextMenuItem
                        )}
                        role="menuitem"
                        type="button"
                        onClick={handleBlankChooseSprite}
                    >
                        <Search
                            aria-hidden="true"
                            size={14}
                            strokeWidth={1.8}
                        />
                        <span>{intl.formatMessage(messages.chooseSprite)}</span>
                    </button>
                    {foldersEnabled ? (
                        <button
                            className={classNames(
                                'react-contextmenu-item',
                                contextMenuStyles.menuItem,
                                styles.seContextMenuItem
                            )}
                            role="menuitem"
                            type="button"
                            onClick={handleBlankNewFolder}
                        >
                            <FolderPlus
                                aria-hidden="true"
                                size={14}
                                strokeWidth={1.8}
                            />
                            <span>{intl.formatMessage(messages.newFolder)}</span>
                        </button>
                    ) : null}
                </nav>
            ), document.body) : null}

            {isSe ? null : (
                <ActionMenu
                    className={styles.addButton}
                    img={spriteIcon}
                    moreButtons={moreButtons}
                    title={intl.formatMessage(messages.addSpriteFromLibrary)}
                    tooltipPlace={isRtl(intl.locale) ? 'right' : 'left'}
                    onClick={onNewSpriteClick}
                />
            )}
        </BoxComponent>
    );
};

SpriteSelectorComponent.propTypes = {
    checkedCount: PropTypes.number,
    checkedItems: PropTypes.object,
    editingTarget: PropTypes.string,
    hoveredTarget: PropTypes.shape({
        hoveredSprite: PropTypes.string,
        receivedBlocks: PropTypes.bool
    }),
    intl: intlShape.isRequired,
    onChangeSpriteDirection: PropTypes.func,
    onChangeSpriteName: PropTypes.func,
    onChangeSpriteRotationStyle: PropTypes.func,
    onChangeSpriteSize: PropTypes.func,
    onChangeSpriteVisibility: PropTypes.func,
    onChangeSpriteX: PropTypes.func,
    onChangeSpriteY: PropTypes.func,
    onChangeSpriteZ: PropTypes.func,
    onCheckToggle: PropTypes.func,
    onDeleteChecked: PropTypes.func,
    onDeleteSprite: PropTypes.func,
    onDrop: PropTypes.func,
    onDuplicateSprite: PropTypes.func,
    onExportSprite: PropTypes.func,
    onFileUploadClick: PropTypes.func,
    onBackdropFileUploadClick: PropTypes.func,
    onBackdropUpload: PropTypes.func,
    onHdSpriteUpload: PropTypes.func,
    onHdBackdropUpload: PropTypes.func,
    onNewSpriteClick: PropTypes.func,
    onNew3dSpriteClick: PropTypes.func,
    onNewBackdropClick: PropTypes.func,
    onOpenInFileManager: PropTypes.func,
    onStageDrag: PropTypes.func,
    onPaintSpriteClick: PropTypes.func,
    onPaintBackdropClick: PropTypes.func,
    onSelectSprite: PropTypes.func,
    onSpriteUpload: PropTypes.func,
    onSurpriseSpriteClick: PropTypes.func,
    raised: PropTypes.bool,
    selectedId: PropTypes.string,
    backdropFileInput: PropTypes.func,
    spriteFileInput: PropTypes.func,
    spritePaneStyle: PropTypes.string,
    sprites: PropTypes.shape({
        id: PropTypes.shape({
            costume: PropTypes.shape({
                url: PropTypes.string,
                name: PropTypes.string.isRequired,
                bitmapResolution: PropTypes.number.isRequired,
                rotationCenterX: PropTypes.number.isRequired,
                rotationCenterY: PropTypes.number.isRequired
            }),
            name: PropTypes.string.isRequired,
            order: PropTypes.number.isRequired
        })
    }),
    stage: PropTypes.shape({
        id: PropTypes.string,
        costume: PropTypes.shape({
            asset: PropTypes.object // eslint-disable-line react/forbid-prop-types
        })
    }),
    stageSize: PropTypes.oneOf(Object.keys(STAGE_DISPLAY_SIZES)).isRequired
};

export default injectIntl(SpriteSelectorComponent);
