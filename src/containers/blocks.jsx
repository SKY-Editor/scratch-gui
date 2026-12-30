import bindAll from 'lodash.bindall';
import classNames from 'classnames';
import debounce from 'lodash.debounce';
import defaultsDeep from 'lodash.defaultsdeep';
import makeToolboxXML from '../lib/make-toolbox-xml';
import PropTypes from 'prop-types';
import React from 'react';
import {intlShape, injectIntl, defineMessages} from 'react-intl';
import VMScratchBlocks from '../lib/blocks';
import VM from 'scratch-vm';

import log from '../lib/log.js';
import Prompt from './prompt.jsx';
import BlocksComponent from '../components/blocks/blocks.jsx';
import blockStyles from '../components/blocks/blocks.css';
import '../lib/gandi-colour-picker.css';
import ExtensionLibrary from './extension-library.jsx';
import extensionData from '../lib/libraries/extensions/index.jsx';
import CustomProcedures from './custom-procedures.jsx';
import errorBoundaryHOC from '../lib/error-boundary-hoc.jsx';
import {BLOCKS_DEFAULT_SCALE, STAGE_DISPLAY_SIZES} from '../lib/layout-constants';
import DropAreaHOC from '../lib/drop-area-hoc.jsx';
import DragConstants from '../lib/drag-constants';
import defineDynamicBlock from '../lib/define-dynamic-block';
import {Theme} from '../lib/themes';
import {injectExtensionBlockTheme, injectExtensionCategoryTheme} from '../lib/themes/blockHelpers';
import {getNameWithoutFolder} from '../lib/sky-folder-utils.js';
import {FolderOpen} from 'lucide-react';
import {getActiveCostumeThumbnail} from '../components/gui/project-fs/project-fs-assets.js';
import {
    OPEN_TARGET_IN_PANE_EVENT,
    consumePendingOpenRequest,
    peekPendingOpenRequest
} from '../lib/sky-split-workspace.js';
import {resetBlocksDebugStatus, setBlocksDebugStatus} from '../lib/sky-blocks-status.js';
import {applyBlocksWallpaperFromStorage} from '../lib/blocks-wallpaper.js';
import {
    SKY_MODS_ENABLE_RETURNS_EVENT,
    SKY_MODS_SELECT_CATEGORY_EVENT
} from '../lib/sky-mods.js';

import {connect} from 'react-redux';
import {updateToolbox} from '../reducers/toolbox';
import {activateColorPicker} from '../reducers/color-picker';
import {
    closeExtensionLibrary,
    openSoundRecorder,
    openConnectionModal,
    openCustomExtensionModal
} from '../reducers/modals';
import {activateCustomProcedures, deactivateCustomProcedures} from '../reducers/custom-procedures';
import {setConnectionModalExtensionId} from '../reducers/connection-modal';
import {updateMetrics} from '../reducers/workspace-metrics';
import {isTimeTravel2020} from '../reducers/time-travel';

import {is3dTarget} from '../lib/sky-space.js';
import {
    activateTab,
    BLOCKS_TAB_INDEX,
    SOUNDS_TAB_INDEX
} from '../reducers/editor-tab';
import AddonHooks from '../addons/hooks.js';
import {installCodeFrames} from '../addons/code-frames.js';
import LoadScratchBlocksHOC from '../lib/tw-load-scratch-blocks-hoc.jsx';
import {findTopBlock} from '../lib/backpack/code-payload.js';
import {gentlyRequestPersistentStorage} from '../lib/tw-persistent-storage.js';

// 积木区壁纸与网格设置：模块加载即把已保存的设置同步到 <html>，避免首屏闪烁。
applyBlocksWallpaperFromStorage();

// TW: Strings we add to scratch-blocks are localized here
const messages = defineMessages({
    PROCEDURES_RETURN: {
        defaultMessage: 'return {v}',
        // eslint-disable-next-line max-len
        description: 'The name of the "return" block from the Custom Reporters extension. {v} is replaced with a slot to insert a value.',
        id: 'tw.blocks.PROCEDURES_RETURN'
    },
    PROCEDURES_TO_REPORTER: {
        defaultMessage: 'Change To Reporter',
        // eslint-disable-next-line max-len
        description: 'Context menu item to change a command-shaped custom block into a reporter. Part of the Custom Reporters extension.',
        id: 'tw.blocks.PROCEDURES_TO_REPORTER'
    },
    PROCEDURES_TO_STATEMENT: {
        defaultMessage: 'Change To Statement',
        // eslint-disable-next-line max-len
        description: 'Context menu item to change a reporter-shaped custom block into a statement/command. Part of the Custom Reporters extension.',
        id: 'tw.blocks.PROCEDURES_TO_STATEMENT'
    },
    PROCEDURES_DOCS: {
        defaultMessage: 'How to use return',
        // eslint-disable-next-line max-len
        description: 'Button in extension list to learn how to use the "return" block from the Custom Reporters extension.',
        id: 'tw.blocks.PROCEDURES_DOCS'
    }
});

const SPLIT_GAP = 6;
const SPLIT_VERTICAL_PADDING = 12;
const MIN_SPLIT_RATIO = 0.2;
const MAX_SPLIT_RATIO = 0.8;
const MIN_SPLIT_PANE_PX = 120;
const SPLIT_OPEN_ANIMATION_MS = 560;
const SPLIT_SWITCH_ANIMATION_MS = 700;
const SPLIT_CLOSE_ANIMATION_MS = 480;
const SPLIT_ANIM_RADIUS = 12;
const SPLIT_ANIM_STYLE_PROPS = [
    '--sky-anim-p-left',
    '--sky-anim-p-top',
    '--sky-anim-p-width',
    '--sky-anim-p-height',
    '--sky-anim-s-left',
    '--sky-anim-s-top',
    '--sky-anim-s-width',
    '--sky-anim-s-height',
    '--sky-anim-p-frame-opacity',
    '--sky-anim-s-frame-opacity',
    '--sky-anim-divider-opacity'
];

const clampSplitProgress = value => Math.min(1, Math.max(0, value));
const easeInOutCubic = value => {
    const t = clampSplitProgress(value);
    return t < 0.5 ? 4 * t * t * t : 1 - (Math.pow(((-2 * t) + 2), 3) / 2);
};
const lerpSplitValue = (start, end, progress) => start + ((end - start) * progress);
const lerpSplitRect = (start, end, progress) => ({
    x: lerpSplitValue(start.x, end.x, progress),
    y: lerpSplitValue(start.y, end.y, progress),
    w: Math.max(0, lerpSplitValue(start.w, end.w, progress)),
    h: Math.max(0, lerpSplitValue(start.h, end.h, progress))
});

const addFunctionListener = (object, property, callback) => {
    const oldFn = object[property];
    object[property] = function (...args) {
        const result = oldFn.apply(this, args);
        callback.apply(this, result);
        return result;
    };
};

// 注意：不要用 canvas measureText 全局替换 Blockly.Field.getCachedWidth。
// SVG 文本宽度受字体回退、字重、字距、文本节点结构等影响，canvas 结果并不总是
// 与 getComputedTextLength() 一致；一旦写入 Blockly 的宽度缓存，就会出现文字
// 截断、字段错位或长度反复变化。文本宽度仍交给 scratch-blocks 原生实现；
// Blockly 已恢复为启动期预加载，进入项目后不再等待积木引擎初始化。

const DroppableBlocks = DropAreaHOC([
    DragConstants.BACKPACK_CODE
])(BlocksComponent);

class Blocks extends React.Component {
    constructor (props) {
        super(props);
        this.ScratchBlocks = VMScratchBlocks(props.vm, false);

        window.ScratchBlocks = this.ScratchBlocks;
        AddonHooks.blockly = this.ScratchBlocks;
        AddonHooks.blocklyCallbacks.forEach(i => i());
        AddonHooks.blocklyCallbacks.length = [];

        bindAll(this, [
            'attachVM',
            'detachVM',
            'getToolboxXML',
            'handleCategorySelected',
            'handleGandiScenesUpdate',
            'focusSceneToolboxCategory',
            'selectToolboxCategoryImmediately',
            'handleConnectionModalStart',
            'handleDrop',
            'handleStatusButtonUpdate',
            'handleOpenSoundRecorder',
            'handlePromptStart',
            'handlePromptCallback',
            'handlePromptClose',
            'handleCustomProceduresClose',
            'onScriptGlowOn',
            'onScriptGlowOff',
            'onBlockGlowOn',
            'onBlockGlowOff',
            'handleMonitorsUpdate',
            'handleExtensionAdded',
            'handleBlocksInfoUpdate',
            'onTargetsUpdate',
            'onVisualReport',
            'onWorkspaceUpdate',
            'onWorkspaceMetricsChange',
            'setBlocks',
            'setLocale',
            'handleEnableProcedureReturns',
            'setSecondaryHost',
            'setSecondaryPane',
            'setSecondaryFrame',
            'setPrimaryFrame',
            'setPrimaryHeader',
            'setSecondaryHeader',
            'setSplitDivider',
            'handleBlocksMouseDownCapture',
            'handleDocumentMouseMoveCapture',
            'handleDocumentMouseUpCapture',
            'handleDocumentKeyDownCapture',
            'handleWindowBlur',
            'handleWindowResize',
            'handlePaletteLayoutSettle',
            'handleSplitButtonClick',
            'handleSplitDividerPointerDown',
            'handleSplitDividerDoubleClick',
            'handleSplitDividerKeyDown',
            'handleSplitPointerMove',
            'handleSplitPointerUp',
            'handleStopPropagationMouseDown',
            'handleOpenTargetRequest',
            'handleModsSelectCategory',
            'handleModsEnableProcedureReturns',
            'onSecondaryWorkspaceMetricsChange',
            'notifyCodeFramesWorkspace'
        ]);
        this.ScratchBlocks.prompt = this.handlePromptStart;
        this.ScratchBlocks.statusButtonCallback = this.handleConnectionModalStart;
        this.ScratchBlocks.recordSoundCallback = this.handleOpenSoundRecorder;

        this.state = {
            prompt: null,
            splitMode: 'none',
            activePane: 'primary',
            paneTargets: {
                primary: null,
                secondary: null
            },
            splitRatio: 0.5,
            splitDragging: false,
            spriteDropHint: null
        };
        this.onTargetsUpdate = debounce(this.onTargetsUpdate, 100);
        this.toolboxUpdateQueue = [];
        this._paneViews = {primary: {}, secondary: {}};
        this._skipNextWorkspaceReload = false;
        this._suppressViewEvents = false;
        this._suppressPaneEvents = 0;
        this._mirrorTimeouts = {};
        this._pendingCrossTransfer = null;
        this._crossTransferBusy = 0;
        this._blocksPointerDown = false;
        this._crossTransferTimer = null;
        this._dragCleanupTimer = null;
        this._dragMirrorHidden = null;
        this._crossPanePreview = null;
        this._crossPaneHighlightedConnection = null;
        this._incrementalMutation = 0;
        this._layoutRaf = 0;
        this._layoutSyncUntil = 0;
        this._splitDrag = null;
        this._splitDragRaf = 0;
        this._pendingSplitRatio = null;
        this._splitAnimState = null;
        this._splitAnimRaf = 0;
        this._splitAnimCleanupRaf = 0;
        this._suppressNextSplitLayoutSync = false;
        this._lastSpriteDrag = null;
        this._flyoutObserver = null;
        this._flyoutObserverTimeout = null;
        this._blocksResizeObserver = null;
        this._pendingSceneCategoryFocus = false;
    }
    componentDidMount () {
        this.ScratchBlocks = VMScratchBlocks(this.props.vm, this.props.useCatBlocks);
        installCodeFrames(this.ScratchBlocks);
        this.ScratchBlocks.prompt = this.handlePromptStart;
        this.ScratchBlocks.statusButtonCallback = this.handleConnectionModalStart;
        this.ScratchBlocks.recordSoundCallback = this.handleOpenSoundRecorder;

        this.ScratchBlocks.FieldColourSlider.activateEyedropper_ = this.props.onActivateColorPicker;
        this.ScratchBlocks.Procedures.externalProcedureDefCallback = this.props.onActivateCustomProcedures;
        this.ScratchBlocks.ScratchMsgs.setLocale(this.props.locale);

        const Msg = this.ScratchBlocks.Msg;
        Msg.PROCEDURES_RETURN = this.props.intl.formatMessage(messages.PROCEDURES_RETURN, {
            v: '%1'
        });
        Msg.PROCEDURES_TO_REPORTER = this.props.intl.formatMessage(messages.PROCEDURES_TO_REPORTER);
        Msg.PROCEDURES_TO_STATEMENT = this.props.intl.formatMessage(messages.PROCEDURES_TO_STATEMENT);
        Msg.PROCEDURES_DOCS = this.props.intl.formatMessage(messages.PROCEDURES_DOCS);

        const workspaceConfig = defaultsDeep({},
            this.props.options,
            {
                rtl: this.props.isRtl,
                toolbox: this.props.toolboxXML,
                colours: this.props.theme.getBlockColors(),
                grid: {
                    colour: this.props.theme.getBlockColors().gridColor
                }
            },
            Blocks.defaultOptions
        );
        this.workspace = this.ScratchBlocks.inject(this.blocks, workspaceConfig);
        AddonHooks.blocklyWorkspace = this.workspace;
        this.installFlyoutHooks();

        // Register buttons under new callback keys for creating variables,
        // lists, and procedures from extensions.

        const toolboxWorkspace = this.workspace.getFlyout().getWorkspace();

        const varListButtonCallback = type =>
            (() => this.ScratchBlocks.Variables.createVariable(this.getActiveWorkspace(), null, type));
        const procButtonCallback = () => {
            this.ScratchBlocks.Procedures.createProcedureDefCallback_(this.getActiveWorkspace());
        };

        toolboxWorkspace.registerButtonCallback('MAKE_A_VARIABLE', varListButtonCallback(''));
        toolboxWorkspace.registerButtonCallback('MAKE_A_LIST', varListButtonCallback('list'));
        toolboxWorkspace.registerButtonCallback('MAKE_A_PROCEDURE', procButtonCallback);
        toolboxWorkspace.registerButtonCallback('EXTENSION_CALLBACK', block => {
            this.props.vm.handleExtensionButtonPress(block.callbackData_);
        });
        toolboxWorkspace.registerButtonCallback('OPEN_EXTENSION_DOCS', block => {
            const docsURI = block.callbackData_;
            const url = new URL(docsURI);
            if (url.protocol === 'http:' || url.protocol === 'https:') {
                window.open(docsURI, '_blank');
            }
        });
        toolboxWorkspace.registerButtonCallback('OPEN_RETURN_DOCS', () => {
            window.open('https://docs.turbowarp.org/return', '_blank');
        });

        // Store the xml of the toolbox that is actually rendered.
        // This is used in componentDidUpdate instead of prevProps, because
        // the xml can change while e.g. on the costumes tab.
        this._renderedToolboxXML = this.props.toolboxXML;

        // we actually never want the workspace to enable "refresh toolbox" - this basically re-renders the
        // entire toolbox every time we reset the workspace.  We call updateToolbox as a part of
        // componentDidUpdate so the toolbox will still correctly be updated
        this.setToolboxRefreshEnabled = this.workspace.setToolboxRefreshEnabled.bind(this.workspace);
        this.workspace.setToolboxRefreshEnabled = () => {
            this.setToolboxRefreshEnabled(false);
        };

        // @todo change this when blockly supports UI events
        addFunctionListener(this.workspace, 'translate', this.onWorkspaceMetricsChange);
        addFunctionListener(this.workspace, 'zoom', this.onWorkspaceMetricsChange);

        const initialTarget = this.props.vm.editingTarget ||
            (this.props.vm.runtime && this.props.vm.runtime.getTargetForStage
                ? this.props.vm.runtime.getTargetForStage()
                : null);
        this.panes = {
            primary: {
                key: 'primary',
                workspace: this.workspace,
                targetId: initialTarget ? initialTarget.id : null,
                listener: null,
                loading: false
            },
            secondary: {
                key: 'secondary',
                workspace: null,
                targetId: null,
                listener: null,
                loading: false
            }
        };
        this.panes.primary.listener = e => this.handlePaneBlocklyEvent('primary', e);
        this.installPrimaryWorkspacePaneHooks();
        this.installWorkspaceUndoSafety(this.workspace);
        this.blocks.addEventListener('mousedown', this.handleBlocksMouseDownCapture, true);
        document.addEventListener('mousemove', this.handleDocumentMouseMoveCapture, true);
        document.addEventListener('mouseup', this.handleDocumentMouseUpCapture, true);
        document.addEventListener('keydown', this.handleDocumentKeyDownCapture, true);
        window.addEventListener('blur', this.handleWindowBlur);
        window.addEventListener('resize', this.handleWindowResize);
        window.addEventListener('sky-palette-layout-settle', this.handlePaletteLayoutSettle);
        window.addEventListener(OPEN_TARGET_IN_PANE_EVENT, this.handleOpenTargetRequest);
        document.addEventListener(SKY_MODS_SELECT_CATEGORY_EVENT, this.handleModsSelectCategory);
        document.addEventListener(SKY_MODS_ENABLE_RETURNS_EVENT, this.handleModsEnableProcedureReturns);
        const staleBridgeRequest = peekPendingOpenRequest();
        if (staleBridgeRequest) {
            const incoming = Event && typeof Event === 'function' ?
                new Event(OPEN_TARGET_IN_PANE_EVENT) : {detail: staleBridgeRequest};
            incoming.detail = staleBridgeRequest;
            setTimeout(() => this.handleOpenTargetRequest(incoming), 0);
        }

        this.props.vm.setCompilerOptions({
            warpTimer: true
        });

        this.attachVM();
        // 多舞台为默认功能：积木栏初始默认聚焦内置「场景」分类，显示相关积木。
        if (!this.focusSceneToolboxCategory()) {
            this._pendingSceneCategoryFocus = true;
        }
        this.notifyCodeFramesWorkspace('primary');
        // Only update blocks/vm locale when visible to avoid sizing issues
        // If locale changes while not visible it will get handled in didUpdate
        if (this.props.isVisible) {
            this.setLocale();
        }

        // tw: Handle when extensions are added when Blocks isn't mounted
        for (const category of this.props.vm.runtime._blockInfo) {
            this.handleExtensionAdded(category);
        }

        gentlyRequestPersistentStorage();

        this.attachFlyoutOutline();
        this.attachFlyoutObserver();
        this.attachBlocksResizeObserver();
        this.attachPaletteToHostWithRetry();
        this.scheduleDebugStatusUpdate();
    }
    shouldComponentUpdate (nextProps, nextState) {
        return (
            this.state.prompt !== nextState.prompt ||
            this.state.splitMode !== nextState.splitMode ||
            this.state.activePane !== nextState.activePane ||
            this.state.paneTargets !== nextState.paneTargets ||
            this.state.splitRatio !== nextState.splitRatio ||
            this.state.splitDragging !== nextState.splitDragging ||
            this.state.spriteDropHint !== nextState.spriteDropHint ||
            (this.state.splitMode !== 'none' && this.props.assetDrag !== nextProps.assetDrag) ||
            this.isSpriteAssetDrag(this.props.assetDrag) ||
            this.isSpriteAssetDrag(nextProps.assetDrag) ||
            this.props.isVisible !== nextProps.isVisible ||
            this._renderedToolboxXML !== nextProps.toolboxXML ||
            this.props.extensionLibraryVisible !== nextProps.extensionLibraryVisible ||
            this.props.customProceduresVisible !== nextProps.customProceduresVisible ||
            this.props.locale !== nextProps.locale ||
            this.props.anyModalVisible !== nextProps.anyModalVisible ||
            this.props.stageSize !== nextProps.stageSize ||
            this.props.customStageSize !== nextProps.customStageSize ||
            this.props.theme !== nextProps.theme
        );
    }
    componentDidUpdate (prevProps, prevState) {
        this.scheduleDebugStatusUpdate();
        // 明暗 / 主题色切换后，scratch-blocks 首次注入的运行时配色不会自动刷新，
        // 需要主动重注入样式并同步工作区网格与积木栏配置。
        if (prevProps.theme !== this.props.theme) {
            this.refreshWorkspaceTheme();
        }
        if (prevProps.paletteHostRef !== this.props.paletteHostRef) {
            this.attachPaletteToHostWithRetry();
        }
        // If any modals are open, call hideChaff to close z-indexed field editors
        if (this.props.anyModalVisible && !prevProps.anyModalVisible) {
            this.ScratchBlocks.hideChaff();
        }

        // Only rerender the toolbox when the blocks are visible and the xml is
        // different from the previously rendered toolbox xml.
        // Do not check against prevProps.toolboxXML because that may not have been rendered.
        if (this.props.isVisible && this.props.toolboxXML !== this._renderedToolboxXML) {
            this.requestToolboxUpdate();
        }

        if (prevState && prevState.splitMode !== this.state.splitMode) {
            if (this._suppressNextSplitLayoutSync) {
                this._suppressNextSplitLayoutSync = false;
            } else {
                this.syncLayoutWithAnimation(420);
            }
            this.syncFlyoutTarget();
        } else if (prevState && prevState.splitRatio !== this.state.splitRatio &&
            this.state.splitMode !== 'none') {
            if (this._suppressNextSplitLayoutSync) {
                this._suppressNextSplitLayoutSync = false;
            } else if (this.state.splitDragging) {
                this.layoutSplitWorkspaces();
            } else {
                this.syncLayoutWithAnimation(340);
            }
        } else if (prevState && prevState.activePane !== this.state.activePane) {
            this.syncFlyoutTarget();
        }

        // 角色区拖拽角色/背景板到积木区：单窗格与分割窗格都支持在落点积木区打开。
        if (this.props.isVisible) {
            this.handleSpriteDragToPane(prevProps.assetDrag, this.props.assetDrag);
        } else if (this.state.spriteDropHint) {
            this.setState({spriteDropHint: null});
        }

        if (this.props.isVisible === prevProps.isVisible) {
            if (
                this.props.stageSize !== prevProps.stageSize ||
                this.props.customStageSize !== prevProps.customStageSize
            ) {
                // force workspace to redraw for the new stage size
                window.dispatchEvent(new Event('resize'));
            }
            if (this.state.splitMode === 'none' && prevState && prevState.splitMode !== 'none') {
                this.applySingleWorkspaceLayout();
            }
            return;
        }
        // @todo hack to resize blockly manually in case resize happened while hidden
        // @todo hack to reload the workspace due to gui bug #413
        if (this.props.isVisible) { // Scripts tab
            this.workspace.setVisible(true);
            if (this.panes && this.panes.secondary && this.panes.secondary.workspace) {
                this.panes.secondary.workspace.setVisible(true);
            }
            if (prevProps.locale !== this.props.locale || this.props.locale !== this.props.vm.getLocale()) {
                // call setLocale if the locale has changed, or changed while the blocks were hidden.
                // vm.getLocale() will be out of sync if locale was changed while not visible
                this.setLocale();
            } else {
                this.props.vm.refreshWorkspace();
                this.requestToolboxUpdate();
            }

            window.dispatchEvent(new Event('resize'));
            this.syncLayoutWithAnimation(80);
        } else {
            this.workspace.setVisible(false);
            if (this.panes && this.panes.secondary && this.panes.secondary.workspace) {
                this.panes.secondary.workspace.setVisible(false);
            }
        }
    }
    componentWillUnmount () {
        this.unmounted = true;
        this.detachFlyoutOutline();
        this.detachFlyoutObserver();
        this.detachBlocksResizeObserver();
        this.detachPaletteHost();
        if (this.blocks) {
            this.blocks.removeEventListener('mousedown', this.handleBlocksMouseDownCapture, true);
        }
        document.removeEventListener('mousemove', this.handleDocumentMouseMoveCapture, true);
        document.removeEventListener('mouseup', this.handleDocumentMouseUpCapture, true);
        document.removeEventListener('keydown', this.handleDocumentKeyDownCapture, true);
        window.removeEventListener('blur', this.handleWindowBlur);
        window.removeEventListener('resize', this.handleWindowResize);
        window.removeEventListener('sky-palette-layout-settle', this.handlePaletteLayoutSettle);
        window.removeEventListener(OPEN_TARGET_IN_PANE_EVENT, this.handleOpenTargetRequest);
        document.removeEventListener(SKY_MODS_SELECT_CATEGORY_EVENT, this.handleModsSelectCategory);
        document.removeEventListener(SKY_MODS_ENABLE_RETURNS_EVENT, this.handleModsEnableProcedureReturns);
        if (this.onTargetsUpdate && typeof this.onTargetsUpdate.cancel === 'function') {
            this.onTargetsUpdate.cancel();
        }
        if (this._debugStatusTimer) {
            clearTimeout(this._debugStatusTimer);
            this._debugStatusTimer = null;
        }
        resetBlocksDebugStatus();
        Object.keys(this._mirrorTimeouts || {}).forEach(key => {
            clearTimeout(this._mirrorTimeouts[key]);
        });
        this._mirrorTimeouts = {};
        this.cancelPendingCrossTransfer();
        if (this._layoutRaf) {
            cancelAnimationFrame(this._layoutRaf);
            this._layoutRaf = 0;
        }
        if (this._splitDragRaf) {
            cancelAnimationFrame(this._splitDragRaf);
            this._splitDragRaf = 0;
        }
        if (this._splitAnimRaf) {
            cancelAnimationFrame(this._splitAnimRaf);
            this._splitAnimRaf = 0;
        }
        this.clearSplitAnimationStyles();
        this.stopSplitDrag(true);
        if (this._flyoutObserverTimeout) {
            clearTimeout(this._flyoutObserverTimeout);
            this._flyoutObserverTimeout = null;
        }
        this.disposeSecondaryWorkspace();
        this.detachVM();
        this.disposeCodeFramesWorkspace(this.workspace);
        this.workspace.dispose();
        clearTimeout(this.toolboxUpdateTimeout);

        // Clear the flyout blocks so that they can be recreated on mount.
        this.props.vm.clearFlyoutBlocks();

        AddonHooks.blocklyWorkspace = null;
    }
    refreshWorkspaceTheme () {
        const ScratchBlocks = this.ScratchBlocks;
        const theme = this.props.theme;
        if (!ScratchBlocks || !theme || this.unmounted) return;
        if (!this.workspace || this.workspace.isDisposed) return;
        const blockColors = typeof theme.getBlockColors === 'function' ? theme.getBlockColors() : null;
        if (!blockColors) return;
        try {
            if (ScratchBlocks.Colours && typeof ScratchBlocks.Colours.overrideColours === 'function') {
                ScratchBlocks.Colours.overrideColours(blockColors);
            }
        } catch (err) {
            log.warn('切换颜色模式：更新积木配色失败', err);
        }
        try {
            if (ScratchBlocks.Css && typeof ScratchBlocks.Css.inject === 'function') {
                // 用最新 Blockly.Colours 重新注入运行时 CSS：分类栏、标签、缩放按钮滤镜、
                // 滚动条、复选框、右键菜单等由注入样式上色的元素都会立即跟随主题。
                ScratchBlocks.Css.inject(true, ScratchBlocks.Css.mediaPath_ || '');
            }
        } catch (err) {
            log.warn('切换颜色模式：刷新积木运行时样式失败', err);
        }
        try {
            // R138：高级注释里的积木缩略图是静态克隆 SVG，配色在生成时已写入，
            // 切换明暗/积木配色后需要按新配色重新生成，避免注释里残留旧配色。
            if (ScratchBlocks.skyGandiComments &&
                typeof ScratchBlocks.skyGandiComments.refreshTheme === 'function') {
                ScratchBlocks.skyGandiComments.refreshTheme();
            }
        } catch (err) {
            log.warn('切换颜色模式：刷新高级注释积木缩略图失败', err);
        }
        const workspaces = [];
        const addWorkspace = workspace => {
            if (workspace && !workspace.isDisposed && workspaces.indexOf(workspace) === -1) {
                workspaces.push(workspace);
            }
        };
        addWorkspace(this.workspace);
        if (this.panes && this.panes.secondary) addWorkspace(this.panes.secondary.workspace);
        if (this.workspace && typeof this.workspace.getFlyout === 'function') {
            const flyout = this.workspace.getFlyout();
            if (flyout && typeof flyout.getWorkspace === 'function') addWorkspace(flyout.getWorkspace());
        }
        workspaces.forEach(workspace => {
            try {
                if (!blockColors.gridColor) return;
                const pattern = workspace.grid_ && workspace.grid_.gridPattern_;
                if (pattern && pattern.children) {
                    Array.from(pattern.children).forEach(child => {
                        if (child && (child.tagName === 'line' || child.tagName === 'path')) {
                            child.setAttribute('stroke', blockColors.gridColor);
                        }
                    });
                }
                if (workspace.options && workspace.options.gridOptions) {
                    workspace.options.gridOptions.colour = blockColors.gridColor;
                }
            } catch (err) {
                log.warn('切换颜色模式：更新工作区网格失败', err);
            }
        });
        try {
            // 扩展分类配色 / 图标与主题相关；重建 toolbox XML。明暗切换生成的 XML
            // 相同时 updateToolbox 会直接跳过，不会重置分类与 flyout。
            const toolboxXML = this.getToolboxXML();
            if (toolboxXML && toolboxXML !== this.props.toolboxXML) {
                this.props.updateToolboxState(toolboxXML);
            }
        } catch (err) {
            log.warn('切换颜色模式：刷新积木栏分类配置失败', err);
        }
    }
    scheduleDebugStatusUpdate () {
        if (this.unmounted || this._debugStatusTimer) return;
        this._debugStatusTimer = setTimeout(() => {
            this._debugStatusTimer = null;
            this.publishDebugStatus();
        }, 0);
    }
    publishDebugStatus () {
        if (this.unmounted || !this.panes) return;
        const split = this.state.splitMode !== 'none' &&
            this.panes.secondary && this.panes.secondary.workspace;
        const activeKey = split && this.state.activePane === 'secondary' ? 'secondary' : 'primary';
        const pane = this.panes[activeKey] || this.panes.primary;
        const ws = pane && pane.workspace;
        const vm = this.props.vm;
        const runtime = vm && vm.runtime;
        let target = null;
        if (pane && pane.targetId && runtime && runtime.getTargetById) {
            target = runtime.getTargetById(pane.targetId);
        }
        if (!target && vm && vm.editingTarget) {
            target = vm.editingTarget;
        }
        let blockCount = 0;
        if (target && target.blocks && target.blocks._blocks) {
            const blocks = target.blocks._blocks;
            Object.keys(blocks).forEach(id => {
                const block = blocks[id];
                if (block && !block.deleted && !block.shadow) blockCount++;
            });
        }
        let targetName = '';
        if (target) {
            const rawName = typeof target.getName === 'function' ? target.getName() : target.name;
            if (typeof rawName === 'string') {
                targetName = getNameWithoutFolder(rawName);
            } else if (rawName && typeof rawName.realName === 'string') {
                targetName = getNameWithoutFolder(rawName.realName);
            }
        }
        const zoom = (ws && typeof ws.scale === 'number' && isFinite(ws.scale) && ws.scale > 0) ?
            ws.scale : 1;
        setBlocksDebugStatus({
            zoom,
            blockCount,
            targetName,
            splitMode: this.state.splitMode,
            activePane: activeKey
        });
    }
    requestToolboxUpdate () {
        clearTimeout(this.toolboxUpdateTimeout);
        this.toolboxUpdateTimeout = setTimeout(() => {
            this.updateToolbox();
        }, 0);
    }
    setLocale () {
        this.ScratchBlocks.ScratchMsgs.setLocale(this.props.locale);
        this.props.vm.setLocale(this.props.locale, this.props.messages)
            .then(() => {
                if (this.unmounted) return;
                this.workspace.getFlyout().setRecyclingEnabled(false);
                this.props.vm.refreshWorkspace();
                this.requestToolboxUpdate();
                this.withToolboxUpdates(() => {
                    this.workspace.getFlyout().setRecyclingEnabled(true);
                });
            });
    }

    updateToolbox () {
        this.toolboxUpdateTimeout = false;
        if (this.unmounted) return;
        // 拖动积木/分割条/按住鼠标（包括刚按下、还没超过拖动阈值的阶段）时都不要重建积木栏：
        // updateToolbox 会重建分类节点并回收/销毁 flyout 里的模板块，
        // 如果此时用户正按住某个模板块准备拖出，模板被销毁后会抛
        // 'oldBlock is not rendered.' 导致编辑器崩溃；拖动中重建也会让积木栏突然折叠、位置跳动。
        if (this.isBlockInteractionBusy()) {
            this.toolboxUpdateTimeout = setTimeout(() => {
                this.updateToolbox();
            }, 80);
            return;
        }
        const nextToolboxXML = this.props.toolboxXML;
        if (nextToolboxXML && nextToolboxXML === this._renderedToolboxXML) {
            // 内容未变化时跳过重建：避免无谓地重建分类栏/flyout、重置
            // flyout 高度以及触发 hide-flyout 的选中状态切换。
            if (this._pendingSceneCategoryFocus) this.focusSceneToolboxCategory();
            this.syncFlyoutTarget();
            const queue = this.toolboxUpdateQueue;
            this.toolboxUpdateQueue = [];
            queue.forEach(fn => fn());
            return;
        }

        const categoryId = this.workspace.toolbox_.getSelectedCategoryId();
        const offset = this.workspace.toolbox_.getCategoryScrollOffset();
        this.syncFlyoutTarget();
        this.workspace.updateToolbox(nextToolboxXML);
        this._renderedToolboxXML = nextToolboxXML;

        // In order to catch any changes that mutate the toolbox during "normal runtime"
        // (variable changes/etc), re-enable toolbox refresh.
        // Using the setter function will rerender the entire toolbox which we just rendered.
        this.workspace.toolboxRefreshEnabled_ = true;

        // 多舞台默认聚焦「场景」分类；其余情况恢复原先分类与滚动位置，
        // 不能只恢复滚动位置而不恢复选中项，否则高亮分类与右侧积木会错位。
        const toolbox = this.workspace.toolbox_;
        let targetCategoryId = null;
        if (this._pendingSceneCategoryFocus && this.focusSceneToolboxCategory()) {
            targetCategoryId = 'gandiScene';
        } else if (categoryId && typeof toolbox.getCategoryPositionById(categoryId) === 'number') {
            targetCategoryId = categoryId;
        }
        if (targetCategoryId) {
            const currentCategoryLen = toolbox.getCategoryLengthById(targetCategoryId);
            const targetOffset = targetCategoryId === categoryId && offset > 0 && offset < currentCategoryLen ?
                offset : 0;
            this.selectToolboxCategoryImmediately(toolbox, targetCategoryId, targetOffset);
        }

        const queue = this.toolboxUpdateQueue;
        this.toolboxUpdateQueue = [];
        queue.forEach(fn => fn());
        if (this.isPaletteDetached && this.isPaletteDetached()) {
            this.syncDetachedPaletteLayout();
        }
    }
    selectToolboxCategoryImmediately (toolbox, categoryId, offset = 0) {
        if (typeof toolbox.selectCategoryById === 'function') {
            toolbox.selectCategoryById(categoryId);
        } else {
            toolbox.setSelectedCategoryById(categoryId);
        }
        const flyout = toolbox.flyout_;
        if (flyout && flyout.scrollTarget) flyout.scrollTarget = null;
        const categoryPos = toolbox.getCategoryPositionById(categoryId);
        if (typeof categoryPos === 'number' && typeof toolbox.setFlyoutScrollPos === 'function') {
            toolbox.setFlyoutScrollPos(categoryPos + offset);
        }
        this.scrollToolboxCategoryIntoView(categoryId);
    }
    scrollToolboxCategoryIntoView (categoryId) {
        if (!this.blocks) return;
        const categoryEl = this.blocks.querySelector(`.scratchCategoryId-${categoryId}`);
        if (!categoryEl) return;
        let parent = categoryEl.parentElement;
        while (parent && parent !== document.body) {
            const style = window.getComputedStyle(parent);
            const scrollable = /(auto|scroll)/.test(style.overflowY) && parent.scrollHeight > parent.clientHeight + 1;
            if (scrollable) {
                const itemRect = categoryEl.getBoundingClientRect();
                const parentRect = parent.getBoundingClientRect();
                if (itemRect.bottom > parentRect.bottom) {
                    parent.scrollTop += itemRect.bottom - parentRect.bottom + 6;
                } else if (itemRect.top < parentRect.top) {
                    parent.scrollTop -= parentRect.top - itemRect.top + 6;
                }
                return;
            }
            parent = parent.parentElement;
        }
    }
    focusSceneToolboxCategory () {
        const toolbox = this.workspace && this.workspace.toolbox_;
        if (!toolbox || typeof toolbox.getCategoryPositionById !== 'function' ||
            typeof toolbox.selectCategoryById !== 'function') return false;
        if (typeof toolbox.getCategoryPositionById('gandiScene') !== 'number') return false;
        this.selectToolboxCategoryImmediately(toolbox, 'gandiScene');
        this._pendingSceneCategoryFocus = false;
        return true;
    }
    handleGandiScenesUpdate () {
        // 项目载入 / 新建场景 / 切换场景 / 导入场景后，积木栏重新默认聚焦「场景」分类。
        this._pendingSceneCategoryFocus = true;
        this.focusSceneToolboxCategory();
        this.requestToolboxUpdate();
    }

    withToolboxUpdates (fn) {
        // if there is a queued toolbox update, we need to wait
        if (this.toolboxUpdateTimeout) {
            this.toolboxUpdateQueue.push(fn);
        } else {
            fn();
        }
    }

    // ── 菜单（flyout）的底板 + 描边：画在菜单自己的 <svg> 里 ────────────────
    // 菜单本体是 <svg>，里面的 <path class="blocklyFlyoutBackground"> 只是填色，
    // 无法使用 border / border-radius。旧做法是在 .injectionDiv 上用 ::before
    // 画一层独立浮层，那层有 opacity 过渡，折叠/展开时会淡入淡出，和菜单不是
    // 一体 —— 已删除。现在改成往 flyout 的 <svg> 里插一个 <rect>：
    //   · 与菜单同一坐标系、同一个元素树，随菜单一起平移/被裁切；
    //   · 没有独立的图层，也没有任何透明度动画；
    //   · x 取 -分类栏宽度，让卡片左缘与分类栏左缘对齐（x = 0），
    //     左段被分类栏遮住，只露出 60…250+60 这一段。
    // 颜色写在 blocks.css 的 .skyFlyoutOutline 里，这里只管几何。
    attachFlyoutOutline () {
        if (this._flyoutOutlineTimer) return;
        this._outlineDisposed = false;
        this.syncFlyoutOutline = this.syncFlyoutOutline.bind(this);
        // Blockly 在 inject、切换分类、窗口缩放时都会重建 flyout 的 <svg> 或改写其
        // width/height，任何缓存的节点引用都可能变成游离节点（setAttribute 写在没有
        // 参与渲染的旧元素上，看上去就像"代码跑了但没描边"）。所以这里不留缓存，
        // 由 syncFlyoutOutline 每次现场查 DOM 并对齐，值未变则不写，开销可忽略。
        [0, 60, 200, 600, 1500, 3000].forEach(delay => {
            setTimeout(this.syncFlyoutOutline, delay);
        });
        this._flyoutOutlineTimer = setInterval(this.syncFlyoutOutline, 400);
        window.addEventListener('resize', this.syncFlyoutOutline);
        this.syncFlyoutOutline();
    }
    // ── 窗口化布局：把 Blockly 分类栏 + Flyout 搬到独立「积木栏」窗口 ─────
    // 编辑器窗口化后，积木栏和代码区是两个独立面板。Blockly 默认把 toolbox /
    // flyout 作为主 workspace 的兄弟节点放在同一个 injectionDiv 里，这里把它们
    // 迁到 EditorLayout 提供的 palette host，并用独立度量让 Flyout 占满积木栏窗口。
    getDetachedPaletteHost () {
        const ref = this.props.paletteHostRef;
        const host = ref && ref.current ? ref.current : null;
        if (!host || !host.isConnected) return null;
        if (this.blocks && host === this.blocks) return null;
        return host;
    }
    isPaletteDetached () {
        if (!this._paletteAttachedHost) return false;
        const host = this.getDetachedPaletteHost();
        return !!host && host === this._paletteAttachedHost;
    }
    attachPaletteToHostWithRetry () {
        if (this.unmounted || !this.props.paletteHostRef) return;
        if (!this._paletteAttachTimers) this._paletteAttachTimers = [];
        const tryAttach = attempt => {
            if (this.unmounted) return;
            if (this.attachPaletteToHost()) return;
            if (attempt < 12) {
                const timer = setTimeout(() => {
                    this._paletteAttachTimers = (this._paletteAttachTimers || [])
                        .filter(id => id !== timer);
                    tryAttach(attempt + 1);
                }, 60);
                this._paletteAttachTimers.push(timer);
            }
        };
        tryAttach(0);
        [0, 50, 180, 500, 1200].forEach(delay => {
            const timer = setTimeout(() => {
                if (this.unmounted) return;
                this._paletteAttachTimers = (this._paletteAttachTimers || [])
                    .filter(id => id !== timer);
                this.syncDetachedPaletteLayout();
            }, delay);
            this._paletteAttachTimers.push(timer);
        });
    }
    installDetachedMetricsHook () {
        const ws = this.workspace;
        if (!ws || ws._skyDetachedMetricsHook) return;
        const originalGetMetrics = ws.getMetrics;
        if (typeof originalGetMetrics !== 'function') return;
        const self = this;
        ws.getMetrics = function () {
            if (!self || self.unmounted || !self.isPaletteDetached || !self.isPaletteDetached()) {
                return originalGetMetrics.call(this);
            }
            const toolbox = this.toolbox_;
            if (!toolbox) return originalGetMetrics.call(this);
            // 代码区窗口不需要为积木栏预留左侧宽度：临时把 toolbox 逻辑宽度归零，
            // 让原版度量按代码区面板整宽计算 viewWidth / absoluteLeft。
            const savedWidth = toolbox.width;
            toolbox.width = 0;
            try {
                const metrics = originalGetMetrics.call(this);
                if (metrics) {
                    metrics.toolboxWidth = 0;
                    metrics.toolboxHeight = 0;
                    metrics.flyoutWidth = 0;
                    metrics.flyoutHeight = 0;
                }
                return metrics;
            } finally {
                toolbox.width = savedWidth;
            }
        };
        ws._skyDetachedMetricsHook = true;
    }
    syncDetachedPaletteLayout () {
        if (this.unmounted || !this.workspace) return;
        const host = this.getDetachedPaletteHost();
        if (!host) return;
        const toolbox = this.workspace.toolbox_;
        const flyout = toolbox && (toolbox.flyout_ || this.workspace.getFlyout());
        if (!toolbox || !flyout) return;
        // 积木栏折叠成分类窄栏期间，窗口宽度会被压到 60px；此时不能拿它
        // 重算 flyout 宽度（会把折叠位移量与积木列表宽度改成 120px 导致
        // 折叠错位/抖动）。保留展开态记录的宽度与 --sky-flyout-width，
        // 展开、窗口恢复原宽后再重新对齐。
        const flyoutNode = host.querySelector('.blocklyFlyout');
        const flyoutClosed = !!(flyoutNode && flyoutNode.classList.contains('sa-flyoutClose'));
        const paletteAnimating = !!(host.closest &&
            host.closest('[data-sky-layout-palette-animating="true"]'));
        if (flyoutClosed || paletteAnimating) return;
        const hostWidth = host.clientWidth;
        const hostHeight = host.clientHeight;
        if (!(hostWidth > 0) || !(hostHeight > 0)) return;
        const categoryWidth = 60;
        const flyoutWidth = Math.max(120, hostWidth - categoryWidth);
        flyout.DEFAULT_WIDTH = flyoutWidth;
        toolbox.width = categoryWidth + flyoutWidth;
        host.style.setProperty('--sky-flyout-width', `${flyoutWidth}px`);
        try {
            toolbox.position();
        } catch (err) {
            log.warn('定位独立积木栏分类栏失败', err);
        }
        try {
            flyout.position();
        } catch (err) {
            log.warn('定位独立积木栏失败', err);
        }
        try {
            if (flyout.scrollbar_ && typeof flyout.scrollbar_.resize === 'function') {
                flyout.scrollbar_.resize();
            }
        } catch (err) {
            // ignore
        }
        try {
            this.workspace.resize();
        } catch (err) {
            log.warn('调整代码区尺寸失败', err);
        }
        try {
            this.syncFlyoutOutline();
        } catch (err) {
            // ignore
        }
    }
    scheduleMainWorkspaceResize () {
        if (this._paletteResizeRaf || this.unmounted) return;
        const raf = typeof requestAnimationFrame === 'function' ?
            requestAnimationFrame : (fn => setTimeout(fn, 16));
        this._paletteResizeRaf = raf(() => {
            this._paletteResizeRaf = 0;
            if (this.unmounted) return;
            // 积木栏折叠/展开期间窗口宽度逐帧变化：此时不做 Blockly resize，
            // 由 EditorLayout 的过渡与 CSS 100% 画布撑满右侧代码区；动画结束
            // 的 sky-palette-layout-settle 事件里再一次性重排 Flyout 与画布。
            const host = this.getDetachedPaletteHost();
            const paletteAnimating = !!(host && host.closest &&
                host.closest('[data-sky-layout-palette-animating="true"]'));
            if (paletteAnimating) return;
            this.syncDetachedPaletteLayout();
            try {
                if (this.workspace) this.workspace.resize();
            } catch (err) {
                // ignore
            }
        });
    }
    attachPaletteToHost () {
        if (this.unmounted) return false;
        const host = this.getDetachedPaletteHost();
        if (!host || !this.workspace || !this.blocks) return false;
        const toolbox = this.workspace.toolbox_;
        const flyout = toolbox && (toolbox.flyout_ || this.workspace.getFlyout());
        if (!toolbox || !toolbox.HtmlDiv || !flyout || !flyout.svgGroup_) return false;
        const nodes = [toolbox.HtmlDiv, flyout.svgGroup_];
        if (flyout.scrollbar_) {
            // 注意：flyout.scrollbar_.svgGroup_ 是外层 svg 里的 <g>；
            // 必须搬走整个外层 <svg class="blocklyFlyoutScrollbar">，否则变成
            // 直接挂在 div 下的孤立 <g>，滚动条不显示。
            const scrollbarSvg = flyout.scrollbar_.outerSvg_ || flyout.scrollbar_.svgGroup_;
            if (scrollbarSvg) nodes.push(scrollbarSvg);
        }
        const alreadyAttached = this._paletteAttachedHost === host &&
            nodes.every(node => node.parentNode === host) &&
            flyout.workspace_ && flyout.workspace_.injectionDiv_ === host;
        if (!alreadyAttached) {
            // host 沿用原 .blocks 根的全部样式类，再叠加 injectionDiv，
            // 让 Blockly 内部样式与 sky 主题对该节点继续生效。
            const sourceClass = (this.blocks.className || '').replace(/\bsky-layout-palette-host\b/g, '').trim();
            host.className = `${sourceClass} sky-layout-palette-host injectionDiv`.trim();
            nodes.forEach(node => {
                if (node.parentNode !== host) host.appendChild(node);
            });
            Array.from(host.childNodes).forEach(child => {
                if (nodes.indexOf(child) === -1) host.removeChild(child);
            });
            if (flyout.workspace_) {
                flyout.workspace_.injectionDiv_ = host;
            }
            if (flyout.svgGroup_) flyout.svgGroup_.style.opacity = 1;
        }
        // 分类栏/积木栏的鼠标按下也应进入积木交互忙碌保护（拖动时禁止重建 toolbox）
        if (this._paletteMouseDownHost && this._paletteMouseDownHost !== host) {
            this._paletteMouseDownHost.removeEventListener('mousedown', this.handleBlocksMouseDownCapture, true);
        }
        if (this._paletteMouseDownHost !== host) {
            host.addEventListener('mousedown', this.handleBlocksMouseDownCapture, true);
            this._paletteMouseDownHost = host;
        }
        this._paletteAttachedHost = host;
        this.installFlyoutHooks();
        this.installDetachedMetricsHook();
        if (typeof ResizeObserver !== 'undefined' &&
            this._paletteResizeObserverTarget !== host) {
            if (this._paletteResizeObserver) this._paletteResizeObserver.disconnect();
            this._paletteResizeObserver = new ResizeObserver(() => {
                this.scheduleMainWorkspaceResize();
            });
            this._paletteResizeObserver.observe(host);
            this._paletteResizeObserverTarget = host;
        }
        this.syncDetachedPaletteLayout();
        return true;
    }
    detachPaletteHost () {
        if (this._paletteAttachTimers) {
            this._paletteAttachTimers.forEach(timer => clearTimeout(timer));
            this._paletteAttachTimers = [];
        }
        if (this._paletteResizeRaf) {
            const cancel = typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : clearTimeout;
            cancel(this._paletteResizeRaf);
            this._paletteResizeRaf = 0;
        }
        if (this._paletteResizeObserver) {
            this._paletteResizeObserver.disconnect();
            this._paletteResizeObserver = null;
        }
        this._paletteResizeObserverTarget = null;
        if (this._paletteMouseDownHost) {
            this._paletteMouseDownHost.removeEventListener('mousedown', this.handleBlocksMouseDownCapture, true);
            this._paletteMouseDownHost = null;
        }
        this._paletteAttachedHost = null;
    }
    syncFlyoutOutline () {
        if (this._outlineDisposed) return;
        const flyout = this.workspace &&
            typeof this.workspace.getFlyout === 'function' && this.workspace.getFlyout();
        let host = flyout && flyout.svgGroup_;
        // 注意：scratch-blocks 里 flyout.svgGroup_ 本身就是那棵 <svg>（不是 <g>），
        // ownerSVGElement 为 null。早前按「group 找 ownerSVGElement」取值会一路取到
        // 外层 div，width/height 自然拿不到，函数在几何校验处直接 return，表现就是
        // 「rect 注入了却永远是 0 尺寸、看不见描边」。
        if (host && host.tagName && host.tagName.toLowerCase() !== 'svg') {
            host = host.ownerSVGElement || host.parentNode;
        }
        const svg = host;
        if (!svg || !svg.tagName || svg.tagName.toLowerCase() !== 'svg' || !svg.isConnected) return;

        const width = parseFloat(svg.getAttribute('width'));
        const height = parseFloat(svg.getAttribute('height'));
        if (!(width > 0) || !(height > 0)) return;

        let rect = svg.querySelector('rect.skyFlyoutOutline');
        if (!rect) {
            const SVG_NS = 'http://www.w3.org/2000/svg';
            rect = document.createElementNS(SVG_NS, 'rect');
            rect.setAttribute('class', 'skyFlyoutOutline');
            // 描边中心线半径 11.5 + 半个描边宽度 0.5 = 外弧 12，与 --sky-radius 一致
            rect.setAttribute('rx', '11.5');
            rect.setAttribute('ry', '11.5');
            // 插到最前面 = 画在最底层，积木永远压在底板之上
            svg.insertBefore(rect, svg.firstChild);
        }

        // 底板几何（2026-11 用户指令确立，勿擅改）：
        // 菜单原位置、原大小不变，只把左侧边延长到分类栏左侧边并与之外缘对齐
        // —— 即底板 x 从 -分类栏宽（60px）起画，宽度补上 60px；
        // 分类栏是白色不透明卡片且 z-index(40) 高于 flyout(20)，天然叠在底板上方，
        // 把左延段盖住，两者各自保持完整圆角矩形（分类栏左上/左下圆角、底板在
        // 分类栏右缘之外的两角圆角都真实可见）。
        // 严禁再用纯色遮罩/裁剪去"修饰"这块区域：那会切断面板的折叠展开动画、
        // 并让菜单看起来没有延长到分类栏底部。
        const categoryWidth = 60;
        // 底边必须收在 injectionDiv 的可视底沿内：Blockly 按窗口算出的 flyout
        // <svg> 高度通常比 injectionDiv 高 26px（正常态由 injectionDiv 的
        // clip-path 在底沿裁掉，拖拽态由 .blocklyFlyout 的 clip-path 裁掉）。
        // 若 rect 仍按 svg 的完整高度绘制，底部两个圆角正好落在这条裁切线之外，
        // 被切成方角——用户看到的就是「积木栏底部右侧圆角不见了」。
        // 因此按 injectionDiv 底边反算 flyout 内实际可见高度，让底板底边与圆角
        // 都完整落在裁切线以内；同时保留 svg 自身高度给积木列表滚动使用。
        const detachedPaletteHost = this.isPaletteDetached() ? this.getDetachedPaletteHost() : null;
        const injectionDiv = detachedPaletteHost || (this.workspace && this.workspace.getInjectionDiv &&
            this.workspace.getInjectionDiv());
        let visibleHeight = height;
        if (injectionDiv) {
            const svgRect = svg.getBoundingClientRect();
            const injectionRect = injectionDiv.getBoundingClientRect();
            if (svgRect.height > 0 && injectionRect.height > 0) {
                const scaleY = svgRect.height / height || 1;
                const clippedHeight = Math.max(0, (injectionRect.bottom - svgRect.top) / scaleY);
                if (clippedHeight > 0) visibleHeight = Math.min(height, clippedHeight);
            }
        }
        const geometry = {
            x: -categoryWidth,
            y: 0.5,
            width: width + categoryWidth,
            height: Math.max(0, Math.round((visibleHeight - 1) * 100) / 100)
        };
        Object.keys(geometry).forEach(name => {
            const value = String(geometry[name]);
            if (rect.getAttribute(name) !== value) rect.setAttribute(name, value);
        });
    }
    detachFlyoutOutline () {
        this._outlineDisposed = true;
        if (this._flyoutOutlineTimer) {
            clearInterval(this._flyoutOutlineTimer);
            this._flyoutOutlineTimer = null;
        }
        window.removeEventListener('resize', this.syncFlyoutOutline);
    }
    attachFlyoutObserver () {
        if (typeof MutationObserver === 'undefined') return;
        const flyout = this.workspace &&
            typeof this.workspace.getFlyout === 'function' && this.workspace.getFlyout();
        const host = flyout && flyout.svgGroup_;
        if (!host) return;
        this._flyoutObserver = new MutationObserver(() => {
            if (this.state.splitMode === 'none' || this.unmounted) return;
            if (this._flyoutObserverTimeout) clearTimeout(this._flyoutObserverTimeout);
            this._flyoutObserverTimeout = setTimeout(() => {
                this._flyoutObserverTimeout = null;
                this.syncLayoutWithAnimation(360);
            }, 0);
        });
        this._flyoutObserver.observe(host, {attributes: true, attributeFilter: ['class']});
    }
    detachFlyoutObserver () {
        if (this._flyoutObserver) {
            try {
                this._flyoutObserver.disconnect();
            } catch (err) {
                // ignore
            }
            this._flyoutObserver = null;
        }
    }
    // 始终让 Blockly 工作区 SVG 贴合积木区容器的实际高度。
    // 容器在启动/切换标签时可能先按旧高度注入（实测 SVG 比容器高 26px），
    // 后续布局变化又不一定触发 window resize；SVG 多出来的底部会在正常态
    // 被 injectionDiv 的裁剪切掉（横向滚动条一并消失），拖拽放开裁剪时又
    // 会露出来造成底部拉伸。用 ResizeObserver 跟随容器尺寸，svgResize 后
    // 工作区与滚动条自然收在卡片内，不再依赖裁剪去遮。
    attachBlocksResizeObserver () {
        if (typeof ResizeObserver === 'undefined' || this._blocksResizeObserver) return;
        const injectionDiv = this.workspace && this.workspace.getInjectionDiv &&
            this.workspace.getInjectionDiv();
        const target = injectionDiv || this.blocks;
        if (!target) return;
        this._blocksResizeObserver = new ResizeObserver(() => {
            if (this.unmounted || !this.workspace) return;
            const host = this.workspace.getInjectionDiv && this.workspace.getInjectionDiv();
            if (!host || host.clientWidth <= 0 || host.clientHeight <= 0) return;
            if (this.state && this.state.splitMode === 'none') {
                this.applySingleWorkspaceLayout();
            } else {
                this.layoutSplitWorkspaces();
            }
        });
        this._blocksResizeObserver.observe(target);
    }
    detachBlocksResizeObserver () {
        if (this._blocksResizeObserver) {
            this._blocksResizeObserver.disconnect();
            this._blocksResizeObserver = null;
        }
    }
    getActiveWorkspace () {
        if (this.state.splitMode !== 'none' &&
            this.state.activePane === 'secondary' &&
            this.panes && this.panes.secondary && this.panes.secondary.workspace) {
            return this.panes.secondary.workspace;
        }
        return this.workspace;
    }
    installFlyoutHooks () {
        const flyout = this.workspace && typeof this.workspace.getFlyout === 'function' ?
            this.workspace.getFlyout() : null;
        if (!flyout) return;
        const self = this;
        // 上下分栏时 primary workspace 的 SVG 只有上窗格高，而共享积木栏（flyout）
        // 必须始终占满整个积木区高度。Blockly 在 updateToolbox/category 点击/resize
        // 时都会重新调用 flyout.position()，这里长期接管该方法，在上下分栏时强制用
        // 容器全高计算 flyout 高度，避免高度被重置回上窗格高度而被截断。
        // 窗口化布局：Flyout 已迁到独立积木栏窗口，position() 要按 palette host 的
        // 尺寸与原点计算（而不是代码区主工作区），否则 svg 宽高/位移/滚动条都会错位。
        if (!flyout._skySplitPositionHook && typeof flyout.position === 'function') {
            const originalPosition = flyout.position;
            flyout.position = function (...args) {
                if (!self || self.unmounted) return originalPosition.apply(this, args);
                if (self.isPaletteDetached && self.isPaletteDetached()) {
                    const host = self.getDetachedPaletteHost();
                    if (host && host.clientWidth > 0 && host.clientHeight > 0) {
                        const hostWidth = host.clientWidth;
                        const hostHeight = host.clientHeight;
                        const categoryWidth = 60;
                        // 折叠成分类窄栏时 host 只剩 60px：沿用展开态记录的
                        // flyout 宽度，不能重算成 120px，否则收起动画位移量、
                        // svg 宽度都会跳变。展开后再按真实容器宽度重算。
                        const collapsed = !!host.querySelector('.blocklyFlyout.sa-flyoutClose');
                        const paletteAnimating = !!(host.closest &&
                            host.closest('[data-sky-layout-palette-animating="true"]'));
                        const holdFlyoutWidth = collapsed || paletteAnimating;
                        const storedFlyoutWidth = parseFloat(
                            host.style.getPropertyValue('--sky-flyout-width')
                        );
                        const flyoutWidth = holdFlyoutWidth ?
                            (storedFlyoutWidth > 0 ? storedFlyoutWidth : Math.max(120, this.DEFAULT_WIDTH || 250)) :
                            Math.max(120, hostWidth - categoryWidth);
                        const toolbox = self.workspace && self.workspace.toolbox_;
                        if (toolbox) toolbox.width = categoryWidth + flyoutWidth;
                        this.DEFAULT_WIDTH = flyoutWidth;
                        if (!holdFlyoutWidth) {
                            host.style.setProperty('--sky-flyout-width', `${flyoutWidth}px`);
                        }
                        const targetWs = this.targetWorkspace_ || self.workspace;
                        const originalGetMetrics = targetWs && targetWs.getMetrics;
                        if (typeof originalGetMetrics === 'function') {
                            targetWs.getMetrics = function () {
                                const metrics = originalGetMetrics.call(this);
                                if (!metrics) return metrics;
                                return Object.assign({}, metrics, {
                                    viewWidth: hostWidth,
                                    viewHeight: hostHeight,
                                    absoluteLeft: 0,
                                    absoluteTop: 0,
                                    toolboxWidth: categoryWidth,
                                    toolboxHeight: 0,
                                    flyoutWidth,
                                    flyoutHeight: hostHeight
                                });
                            };
                        }
                        try {
                            return originalPosition.apply(this, args);
                        } finally {
                            if (typeof originalGetMetrics === 'function') {
                                targetWs.getMetrics = originalGetMetrics;
                            }
                        }
                    }
                }
                if (!self.state || self.state.splitMode !== 'horizontal') {
                    return originalPosition.apply(this, args);
                }
                const injectionDiv = self.workspace && self.workspace.getInjectionDiv &&
                    self.workspace.getInjectionDiv();
                const fullHeight = injectionDiv ? injectionDiv.clientHeight : 0;
                if (!(fullHeight > 0)) return originalPosition.apply(this, args);
                const targetWs = this.targetWorkspace_ || self.workspace;
                const originalGetMetrics = targetWs && targetWs.getMetrics;
                if (typeof originalGetMetrics !== 'function') {
                    return originalPosition.apply(this, args);
                }
                targetWs.getMetrics = function () {
                    const metrics = originalGetMetrics.call(this);
                    if (!metrics) return metrics;
                    return Object.assign({}, metrics, {viewHeight: fullHeight});
                };
                try {
                    return originalPosition.apply(this, args);
                } finally {
                    targetWs.getMetrics = originalGetMetrics;
                }
            };
            flyout._skySplitPositionHook = true;
        }
        // 从积木栏拖出新积木时补偿「源容器 → 目标代码区」的像素偏移：
        //   · 窗口化布局下，Flyout 在积木栏窗口（palette host），主工作区在代码区窗口；
        //   · 分割窗格下，目标还可能是第二积木区；
        // Blockly 原版 placeNewBlock_ 只比较各自相对自身 injectionDiv 的原点，
        // 漏掉容器偏移会让落点锚点偏离鼠标。这里统一用源 host 与目标 injectionDiv
        // 的矩形差补偿 target 的原点计算（与无头实测通过的做法一致）。
        if (!flyout._skySplitPlaceBlockHook && typeof flyout.placeNewBlock_ === 'function') {
            const originalPlaceNewBlock = flyout.placeNewBlock_;
            flyout.placeNewBlock_ = function (oldBlock) {
                const targetWs = this.targetWorkspace_ || self.workspace;
                if (!targetWs) return originalPlaceNewBlock.call(this, oldBlock);
                const detached = self.isPaletteDetached && self.isPaletteDetached();
                const targetInj = targetWs.getInjectionDiv && targetWs.getInjectionDiv();
                const sourceHost = detached ?
                    self.getDetachedPaletteHost() :
                    (self.workspace && self.workspace.getInjectionDiv &&
                        self.workspace.getInjectionDiv());
                const targetRect = targetInj && targetInj.getBoundingClientRect();
                const sourceRect = sourceHost && sourceHost.getBoundingClientRect();
                const dx = targetRect && sourceRect ? targetRect.left - sourceRect.left : 0;
                const dy = targetRect && sourceRect ? targetRect.top - sourceRect.top : 0;
                const needsOffset = !!(dx || dy) &&
                    typeof targetWs.getOriginOffsetInPixels === 'function';
                const needsFlyoutBorrow = targetWs !== self.workspace;
                if (!needsOffset && !needsFlyoutBorrow) {
                    return originalPlaceNewBlock.call(this, oldBlock);
                }
                const originalGetOrigin = targetWs.getOriginOffsetInPixels;
                if (needsOffset) {
                    targetWs.getOriginOffsetInPixels = function () {
                        const origin = originalGetOrigin.call(this);
                        return {x: origin.x + dx, y: origin.y + dy};
                    };
                }
                // 第二积木区没有自己的 flyout；复制积木期间临时借用主工作区的
                // flyout 做 id 冲突检查，确保新积木拿到唯一 id。
                let hadOwnGetFlyout = false;
                let originalGetFlyout = null;
                if (needsFlyoutBorrow && typeof targetWs.getFlyout === 'function') {
                    hadOwnGetFlyout = Object.prototype.hasOwnProperty.call(targetWs, 'getFlyout');
                    originalGetFlyout = targetWs.getFlyout;
                    targetWs.getFlyout = function () {
                        return self.workspace.getFlyout ? self.workspace.getFlyout() : null;
                    };
                }
                try {
                    return originalPlaceNewBlock.call(this, oldBlock);
                } finally {
                    if (needsOffset) {
                        targetWs.getOriginOffsetInPixels = originalGetOrigin;
                    }
                    if (needsFlyoutBorrow && originalGetFlyout) {
                        if (hadOwnGetFlyout) {
                            targetWs.getFlyout = originalGetFlyout;
                        } else {
                            delete targetWs.getFlyout;
                        }
                    }
                }
            };
            flyout._skySplitPlaceBlockHook = true;
        }
        // 容错：极少数时序下（例如工具箱刚被重建）手势里记录的积木栏模板已经
        // 被回收、没有 SVG 根节点，原版 placeNewBlock_ 会直接 throw
        // 'oldBlock is not rendered.' 并让整个编辑器白屏崩溃。这里改用当前
        // 积木栏里同 id/同类型的可用模板块继续创建拖拽积木。
        if (!flyout._skyCreateBlockRescue && typeof flyout.createBlock === 'function') {
            const originalCreateBlock = flyout.createBlock;
            const isRenderedFlyoutBlock = block => {
                try {
                    return !!(block && block.getSvgRoot && block.getSvgRoot());
                } catch (err) {
                    return false;
                }
            };
            flyout.createBlock = function (oldBlock) {
                let candidate = oldBlock;
                if (!isRenderedFlyoutBlock(candidate)) {
                    let replacement = null;
                    try {
                        const flyoutBlocks = this.workspace_ &&
                            typeof this.workspace_.getTopBlocks === 'function' ?
                            this.workspace_.getTopBlocks(false) : [];
                        replacement = flyoutBlocks.find(block =>
                            isRenderedFlyoutBlock(block) && oldBlock &&
                            (block.id === oldBlock.id || block.type === oldBlock.type));
                    } catch (err) {
                        replacement = null;
                    }
                    if (replacement) candidate = replacement;
                }
                return originalCreateBlock.call(this, candidate);
            };
            flyout._skyCreateBlockRescue = true;
        }
    }
    syncFlyoutTarget () {
        if (!this.workspace || typeof this.workspace.getFlyout !== 'function') return;
        const flyout = this.workspace.getFlyout();
        if (!flyout || !flyout.workspace_) return;
        const activeKey = this.state.splitMode === 'none' ? 'primary' : this.state.activePane;
        const targetWorkspace = (activeKey === 'secondary' &&
            this.panes && this.panes.secondary && this.panes.secondary.workspace) ?
            this.panes.secondary.workspace :
            this.workspace;
        try {
            flyout.targetWorkspace_ = targetWorkspace;
            flyout.workspace_.targetWorkspace = targetWorkspace;
            if (typeof targetWorkspace.getVariableMap === 'function') {
                flyout.workspace_.variableMap_ = targetWorkspace.getVariableMap();
            }
            if (typeof targetWorkspace.getGesture === 'function') {
                flyout.workspace_.getGesture = targetWorkspace.getGesture.bind(targetWorkspace);
            }
        } catch (err) {
            log.warn('同步积木栏目标失败', err);
        }
    }
    installPrimaryWorkspacePaneHooks () {
        if (!this.workspace || this._primaryPaneHooksInstalled) return;
        this._primaryPaneHooksInstalled = true;
        const primaryWs = this.workspace;
        const originalIsInside = primaryWs.isInsideBlocksArea.bind(primaryWs);
        primaryWs.isInsideBlocksArea = e => {
            if (originalIsInside(e)) return true;
            if (this.state.splitMode === 'none') return false;
            const secondaryRect = this.getPaneContentRect('secondary');
            return !!secondaryRect && this.isPointInRect(e.clientX, e.clientY, secondaryRect);
        };
    }
    installSecondaryWorkspacePaneHooks (ws) {
        const primaryWs = this.workspace;
        const originalIsInside = ws.isInsideBlocksArea.bind(ws);
        const originalIsDeleteArea = ws.isDeleteArea.bind(ws);
        ws.isInsideBlocksArea = e => {
            if (originalIsInside(e)) return true;
            if (this.state.splitMode === 'none') return false;
            const primaryRect = this.getPaneContentRect('primary');
            return !!primaryRect && this.isPointInRect(e.clientX, e.clientY, primaryRect);
        };
        ws.isDeleteArea = e => {
            const direct = originalIsDeleteArea(e);
            if (direct && direct !== this.ScratchBlocks.DELETE_AREA_NONE) return direct;
            const flyout = primaryWs.getFlyout && primaryWs.getFlyout();
            const flyoutSvg = flyout && flyout.svgGroup_;
            if (flyoutSvg && !flyoutSvg.classList.contains('sa-flyoutClose')) {
                const rect = flyoutSvg.getBoundingClientRect();
                if (rect.width > 0 && rect.height > 0 &&
                    e.clientX >= rect.left && e.clientX <= rect.right &&
                    e.clientY >= rect.top && e.clientY <= rect.bottom) {
                    return this.ScratchBlocks.DELETE_AREA_TOOLBOX;
                }
            }
            return this.ScratchBlocks.DELETE_AREA_NONE;
        };
    }
    ensureSecondaryWorkspace () {
        if (!this.panes || !this.panes.secondary) return null;
        if (this.panes.secondary.workspace) return this.panes.secondary.workspace;
        const host = this.secondaryHostEl;
        if (!host) return null;
        const blockColors = this.props.theme.getBlockColors();
        const config = defaultsDeep({},
            this.props.options,
            {
                rtl: this.props.isRtl,
                colours: blockColors,
                grid: {
                    colour: blockColors.gridColor
                }
            },
            Blocks.defaultOptions
        );
        delete config.toolbox;
        delete config.languageTree;
        config.scrollbars = true;
        // scratch-blocks 在没有 toolbox 时会回退到 Blocks.defaultToolbox，
        // 导致第二积木区也生成一套积木分类栏。注入期间临时禁用该回退。
        const blocksNamespace = this.ScratchBlocks.Blocks;
        const savedDefaultToolbox = blocksNamespace && blocksNamespace.defaultToolbox;
        if (blocksNamespace) blocksNamespace.defaultToolbox = null;
        let ws;
        try {
            ws = this.ScratchBlocks.inject(host, config);
        } finally {
            if (blocksNamespace) blocksNamespace.defaultToolbox = savedDefaultToolbox;
        }
        const primaryWs = this.workspace;
        // 二级 workspace 没有自己的 toolbox；保持 Blockly.mainWorkspace 永远指向
        // 主 workspace，避免依赖主工作区积木栏/插件的代码拿到 null。
        try {
            ws.markFocused = () => {
                this.ScratchBlocks.mainWorkspace = primaryWs;
            };
            ws.setToolboxRefreshEnabled = () => {};
            this.ScratchBlocks.mainWorkspace = primaryWs;
        } catch (err) {
            log.warn('初始化第二积木区失败', err);
        }
        this.panes.secondary.workspace = ws;
        this.panes.secondary.listener = e => this.handlePaneBlocklyEvent('secondary', e);
        ws.addChangeListener(this.panes.secondary.listener);
        this.installSecondaryWorkspacePaneHooks(ws);
        this.installWorkspaceUndoSafety(ws);
        addFunctionListener(ws, 'translate', this.onSecondaryWorkspaceMetricsChange);
        addFunctionListener(ws, 'zoom', this.onSecondaryWorkspaceMetricsChange);
        const injectionDiv = ws.getInjectionDiv && ws.getInjectionDiv();
        if (injectionDiv) injectionDiv.setAttribute('data-sky-pane', 'secondary');
        this._paneViews.secondary = {};
        return ws;
    }
    notifyCodeFramesWorkspace (paneKey) {
        if (!this.ScratchBlocks || !this.panes) return;
        const pane = this.panes[paneKey];
        const ws = pane && pane.workspace;
        if (!ws || ws.isDisposed) return;
        try {
            installCodeFrames(this.ScratchBlocks);
            const manager = this.ScratchBlocks.__skyCodeFrames;
            if (!manager || typeof manager.notifyWorkspace !== 'function') return;
            ws.__skyTargetId = pane.targetId || null;
            manager.notifyWorkspace(ws, pane.targetId || null, this.props.vm);
        } catch (err) {
            log.warn('同步代码框工作区失败', err);
        }
    }
    disposeCodeFramesWorkspace (ws) {
        if (!ws || !this.ScratchBlocks) return;
        try {
            const manager = this.ScratchBlocks.__skyCodeFrames;
            if (manager && typeof manager.removeWorkspace === 'function') {
                manager.removeWorkspace(ws);
            }
        } catch (err) {
            // ignore
        }
    }
    disposeSecondaryWorkspace () {
        if (!this.panes || !this.panes.secondary) return;
        const pane = this.panes.secondary;
        if (this._mirrorTimeouts) {
            Object.keys(this._mirrorTimeouts).forEach(key => {
                if (this._mirrorTimeouts[key]) {
                    clearTimeout(this._mirrorTimeouts[key]);
                    this._mirrorTimeouts[key] = null;
                }
            });
        }
        if (this._dragCleanupTimer) {
            clearTimeout(this._dragCleanupTimer);
            this._dragCleanupTimer = null;
        }
        if (this._pendingCrossTransfer &&
            (this._pendingCrossTransfer.sourceKey === 'secondary' ||
                this._pendingCrossTransfer.destKey === 'secondary')) {
            this.cancelPendingCrossTransfer();
        }
        if (this._dragMirrorHidden && this._dragMirrorHidden.key === 'secondary') {
            this._dragMirrorHidden = null;
        }
        this._splitDragStartInfo = null;
        if (pane.workspace) {
            const ws = pane.workspace;
            this.disposeCodeFramesWorkspace(ws);
            if (pane.listener) {
                try {
                    ws.removeChangeListener(pane.listener);
                } catch (err) {
                    // ignore
                }
            }
            try {
                this.purgeWorkspacePendingEvents(ws.id);
            } catch (err) {
                // ignore
            }
            // 销毁积木时关闭事件，避免为第二窗格的每一块积木额外排队 Delete 事件；
            // 销毁后再清理一次，防止任何针对已释放 workspace 的陈旧事件残留。
            const Events = this.ScratchBlocks && this.ScratchBlocks.Events;
            let eventsDisabled = false;
            try {
                if (Events && typeof Events.disable === 'function') {
                    Events.disable();
                    eventsDisabled = true;
                }
                ws.dispose();
            } catch (err) {
                log.warn('释放第二积木区失败', err);
            } finally {
                if (eventsDisabled) {
                    try {
                        Events.enable();
                    } catch (err) {
                        // ignore
                    }
                }
            }
            try {
                ws.undoStack_ = [];
                ws.redoStack_ = [];
                this.purgeWorkspacePendingEvents(ws.id);
            } catch (err) {
                // ignore
            }
        }
        pane.workspace = null;
        pane.listener = null;
        pane.targetId = null;
        pane.loading = false;
        this._paneViews.secondary = {};
        if (this.secondaryHostEl) {
            this.secondaryHostEl.innerHTML = '';
        }
    }
    isMutatingBlocklyEvent (event) {
        if (!event || !event.type) return false;
        return [
            'create',
            'delete',
            'change',
            'move',
            'var_create',
            'var_rename',
            'var_delete',
            'comment_create',
            'comment_change',
            'comment_move',
            'comment_delete'
        ].indexOf(event.type) !== -1;
    }
    handlePaneBlocklyEvent (paneKey, event) {
        if (!this.panes || this.unmounted || this._suppressPaneEvents > 0) return;
        const pane = this.panes[paneKey];
        if (!pane || !pane.workspace || pane.loading) return;
        const runtime = this.props.vm && this.props.vm.runtime;
        if (!runtime) return;
        const target = pane.targetId ? runtime.getTargetById(pane.targetId) : null;
        if (!target || !target.blocks) return;
        try {
            target.blocks.blocklyListen(event);
        } catch (err) {
            log.error('处理积木事件失败', err);
        }
        if (this.isMutatingBlocklyEvent(event)) {
            let synced = false;
            if (!this._incrementalMutation) {
                if (event.type === 'move') {
                    synced = this.syncMirrorBlockMove(paneKey, event, target);
                }
                if (!synced) this.scheduleMirrorReload(paneKey);
            }
            this.scheduleDebugStatusUpdate();
        }
    }
    syncMirrorBlockMove (sourceKey, event, target) {
        if (this.state.splitMode === 'none' || !this.panes || !event || !event.blockId || !target) {
            return false;
        }
        const otherKey = sourceKey === 'primary' ? 'secondary' : 'primary';
        const source = this.panes[sourceKey];
        const other = this.panes[otherKey];
        if (!source || !other || !other.workspace || other.loading ||
            !source.targetId || other.targetId !== source.targetId) {
            return false;
        }
        const blocks = target.blocks && target.blocks._blocks;
        const record = blocks && blocks[event.blockId];
        if (!record || !record.topLevel || record.parent) return false;
        let otherBlock = null;
        try {
            // 只能用第二窗格画布自身的 blockDB_ 查找，不能用 getBlockById：
            // scratch-blocks 的 getBlockById 会回退到主 flyout，可能误命中积木栏模板块。
            otherBlock = other.workspace.blockDB_ ?
                other.workspace.blockDB_[event.blockId] : null;
        } catch (err) {
            otherBlock = null;
        }
        if (!otherBlock || otherBlock.parentBlock_ || !otherBlock.getSvgRoot ||
            !otherBlock.getSvgRoot()) {
            return false;
        }
        try {
            const current = otherBlock.getRelativeToSurfaceXY();
            const dx = record.x - current.x;
            const dy = record.y - current.y;
            if (dx || dy) {
                const Events = this.ScratchBlocks && this.ScratchBlocks.Events;
                let disabled = false;
                if (Events && typeof Events.disable === 'function') {
                    Events.disable();
                    disabled = true;
                }
                try {
                    otherBlock.moveBy(dx, dy);
                } finally {
                    if (disabled) {
                        try {
                            Events.enable();
                        } catch (err) {
                            // ignore
                        }
                    }
                }
            }
            if (this._mirrorTimeouts[otherKey]) {
                clearTimeout(this._mirrorTimeouts[otherKey]);
                this._mirrorTimeouts[otherKey] = null;
            }
            return true;
        } catch (err) {
            log.warn('同步镜像积木位置失败', err);
            return false;
        }
    }
    scheduleMirrorReload (sourceKey) {
        if (this.state.splitMode === 'none' || !this.panes) return;
        const otherKey = sourceKey === 'primary' ? 'secondary' : 'primary';
        const source = this.panes[sourceKey];
        const other = this.panes[otherKey];
        if (!source || !other || !other.workspace || other.loading) return;
        if (!source.targetId || other.targetId !== source.targetId) return;
        if (this._mirrorTimeouts[otherKey]) clearTimeout(this._mirrorTimeouts[otherKey]);
        const runMirrorReload = () => {
            this._mirrorTimeouts[otherKey] = null;
            if (this.unmounted || !this.panes) return;
            // 正在拖动积木、按住鼠标、正在跨窗格转移或打开了输入/下拉浮层时都不要整窗格重载：
            // 这会销毁正在被操作的对象并造成闪烁、锚点偏移、积木闪现到选中窗格，甚至崩溃。
            if (this.isBlockInteractionBusy() || this.getOpenBlocklyWidgetOwner()) {
                this._mirrorTimeouts[otherKey] = setTimeout(runMirrorReload, 80);
                return;
            }
            const currentSource = this.panes[sourceKey];
            const currentOther = this.panes[otherKey];
            if (!currentSource || !currentOther || !currentOther.workspace ||
                currentOther.workspace.isDisposed ||
                !currentSource.targetId || currentOther.targetId !== currentSource.targetId) {
                return;
            }
            if (currentOther.loading) return;
            const target = this.props.vm.runtime.getTargetById(currentSource.targetId);
            if (!target) return;
            const xml = this.buildWorkspaceXML(target);
            if (!xml) return;
            this.loadPaneXML(otherKey, xml, {
                targetChanged: false,
                updateMetrics: otherKey === this.state.activePane
            });
        };
        this._mirrorTimeouts[otherKey] = setTimeout(runMirrorReload, 50);
    }
    buildWorkspaceXML (target) {
        if (!target) return null;
        try {
            const runtime = this.props.vm.runtime;
            const stage = runtime.getTargetForStage();
            if (!stage) return null;
            const globalVarMap = Object.assign({}, stage.variables);
            const localVarMap = target.isStage ?
                Object.create(null) :
                Object.assign({}, target.variables);
            const globalVariables = Object.keys(globalVarMap).map(k => globalVarMap[k]);
            const localVariables = Object.keys(localVarMap).map(k => localVarMap[k]);
            const workspaceComments = Object.keys(target.comments || {})
                .map(k => target.comments[k])
                .filter(comment => comment && comment.blockId === null);
            return `<xml xmlns="http://www.w3.org/1999/xhtml">
                <variables>
                    ${globalVariables.map(v => v.toXML()).join()}
                    ${localVariables.map(v => v.toXML(true)).join()}
                </variables>
                ${workspaceComments.map(c => c.toXML()).join()}
                ${target.blocks.toXML(target.comments)}
            </xml>`;
        } catch (err) {
            log.error('构建积木区 XML 失败', err);
            return null;
        }
    }
    getStoredPaneView (paneKey, targetId) {
        if (!targetId) return null;
        const local = this._paneViews[paneKey] && this._paneViews[paneKey][targetId];
        if (local) return local;
        if (paneKey === 'primary' && this.props.workspaceMetrics &&
            this.props.workspaceMetrics.targets &&
            this.props.workspaceMetrics.targets[targetId]) {
            const metrics = this.props.workspaceMetrics.targets[targetId];
            return {scrollX: metrics.scrollX, scrollY: metrics.scrollY, scale: metrics.scale};
        }
        return null;
    }
    getPaneCurrentView (paneKey) {
        const pane = this.panes && this.panes[paneKey];
        const ws = pane && pane.workspace;
        if (!ws) return null;
        return {scrollX: ws.scrollX, scrollY: ws.scrollY, scale: ws.scale};
    }
    scheduleMetricsUpdate (targetId, view) {
        if (!targetId || !view) return;
        setTimeout(() => {
            if (this.unmounted) return;
            const vm = this.props.vm;
            if (!vm || !vm.editingTarget || vm.editingTarget.id !== targetId) return;
            const activeKey = this.state.splitMode === 'none' ? 'primary' : this.state.activePane;
            const pane = this.panes && this.panes[activeKey];
            if (!pane || pane.targetId !== targetId) return;
            this.props.updateMetrics({
                targetID: targetId,
                scrollX: view.scrollX,
                scrollY: view.scrollY,
                scale: view.scale
            });
        }, 0);
    }
    applyPaneView (paneKey, targetId) {
        const pane = this.panes && this.panes[paneKey];
        const ws = pane && pane.workspace;
        if (!pane || !ws || !targetId) return;
        const saved = this.getStoredPaneView(paneKey, targetId);
        if (!saved) return;
        this._suppressViewEvents = true;
        try {
            ws.scrollX = saved.scrollX;
            ws.scrollY = saved.scrollY;
            ws.scale = saved.scale;
            ws.resize();
        } catch (err) {
            log.warn('恢复积木区视图失败', err);
        }
        this._suppressViewEvents = false;
        if (!this._paneViews[paneKey]) this._paneViews[paneKey] = {};
        this._paneViews[paneKey][targetId] = {scrollX: saved.scrollX, scrollY: saved.scrollY, scale: saved.scale};
        if ((this.state.splitMode === 'none' && paneKey === 'primary') ||
            (this.state.splitMode !== 'none' && this.state.activePane === paneKey)) {
            this.scheduleMetricsUpdate(targetId, saved);
        }
    }
    loadPaneXML (paneKey, xml, opts) {
        const options = opts || {};
        const pane = this.panes && this.panes[paneKey];
        if (!pane || !pane.workspace || !xml || pane.loading) return;
        const ws = pane.workspace;
        if (ws.isDisposed) return;
        const WorkspaceClass = this.ScratchBlocks && this.ScratchBlocks.Workspace;
        if (WorkspaceClass && typeof WorkspaceClass.getById === 'function' &&
            !WorkspaceClass.getById(ws.id)) {
            return;
        }
        const targetId = options.targetId || pane.targetId;
        const before = {scrollX: ws.scrollX, scrollY: ws.scrollY, scale: ws.scale};
        const saved = options.targetChanged && targetId ?
            this.getStoredPaneView(paneKey, targetId) : null;
        const view = saved || before;
        if (pane.listener) ws.removeChangeListener(pane.listener);
        pane.loading = true;
        this._suppressPaneEvents = (this._suppressPaneEvents || 0) + 1;
        this._suppressViewEvents = true;
        const Events = this.ScratchBlocks && this.ScratchBlocks.Events;
        // 进入重载前清掉这个 workspace 还没派发的旧事件：旧积木树即将被替换，
        // 如果旧事件稍后才派发，会作用到新载入的同 id 积木上造成状态错乱。
        try {
            this.purgeWorkspacePendingEvents(ws.id);
        } catch (err) {
            // ignore
        }
        let eventsDisabled = false;
        try {
            if (Events && typeof Events.disable === 'function') {
                Events.disable();
                eventsDisabled = true;
            }
            const dom = this.ScratchBlocks.Xml.textToDom(xml);
            this.ScratchBlocks.Xml.clearWorkspaceAndLoadFromXml(dom, ws);
        } catch (error) {
            if (error && error.message) {
                error.message = `Workspace Update Error: ${error.message}`;
            }
            log.error(error);
        } finally {
            if (eventsDisabled) {
                try {
                    Events.enable();
                } catch (err) {
                    // ignore
                }
            }
        }
        try {
            const safeView = {
                scrollX: isFinite(view.scrollX) ? view.scrollX : 0,
                scrollY: isFinite(view.scrollY) ? view.scrollY : 0,
                scale: isFinite(view.scale) && view.scale > 0 ? view.scale : 1
            };
            ws.scrollX = safeView.scrollX;
            ws.scrollY = safeView.scrollY;
            ws.scale = safeView.scale;
            ws.resize();
        } catch (err) {
            log.warn('加载积木区视图失败', err);
        }
        try {
            this.purgeWorkspacePendingEvents(ws.id);
        } catch (err) {
            // ignore
        }
        this._suppressViewEvents = false;
        pane.loading = false;
        this._suppressPaneEvents = Math.max(0, this._suppressPaneEvents - 1);
        if (pane.listener) ws.addChangeListener(pane.listener);
        // 只清理当前 workspace 自己的撤销/重做栈，不能用 ws.clearUndo()：
        // 后者会清除全局事件队列里其它窗格的 recordUndo 标记。
        this.resetWorkspaceHistory(ws);
        this.notifyCodeFramesWorkspace(paneKey);
        if (targetId) {
            if (!this._paneViews[paneKey]) this._paneViews[paneKey] = {};
            this._paneViews[paneKey][targetId] = {
                scrollX: view.scrollX,
                scrollY: view.scrollY,
                scale: view.scale
            };
        }
        const isActivePane = (this.state.splitMode === 'none' && paneKey === 'primary') ||
            (this.state.splitMode !== 'none' && this.state.activePane === paneKey);
        if (options.updateMetrics && isActivePane && targetId) {
            this.scheduleMetricsUpdate(targetId, view);
        }
        if (paneKey === 'primary' && this.state.splitMode === 'horizontal') {
            const injectionDiv = this.workspace.getInjectionDiv && this.workspace.getInjectionDiv();
            if (injectionDiv) this.expandFlyoutToFullHeight(injectionDiv.clientHeight);
        }
        this.scheduleDebugStatusUpdate();
    }
    getPaneContentRect (paneKey) {
        if (paneKey === 'primary') {
            if (this.primaryFrameEl) {
                const rect = this.primaryFrameEl.getBoundingClientRect();
                if (rect.width > 0 && rect.height > 0) return rect;
            }
            const svg = this.workspace && this.workspace.getParentSvg && this.workspace.getParentSvg();
            return svg ? svg.getBoundingClientRect() : null;
        }
        if (this.secondaryHostEl) {
            const rect = this.secondaryHostEl.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0) return rect;
        }
        return null;
    }
    isPointInRect (x, y, rect) {
        return !!rect && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
    }
    setSvgSurfaceSize (workspace, width, height) {
        if (!workspace || typeof workspace.getParentSvg !== 'function') return;
        const svg = workspace.getParentSvg();
        if (!svg) return;
        const w = Math.max(0, Math.round(width));
        const h = Math.max(0, Math.round(height));
        if (svg.cachedWidth_ !== w) {
            svg.setAttribute('width', `${w}px`);
            svg.cachedWidth_ = w;
        }
        if (svg.cachedHeight_ !== h) {
            svg.setAttribute('height', `${h}px`);
            svg.cachedHeight_ = h;
        }
        try {
            workspace.resize();
        } catch (err) {
            log.warn('调整积木区尺寸失败', err);
        }
    }
    applySingleWorkspaceLayout () {
        if (!this.workspace || !this.blocks) return;
        const injectionDiv = this.workspace.getInjectionDiv && this.workspace.getInjectionDiv();
        const width = injectionDiv ? injectionDiv.clientWidth : this.blocks.clientWidth;
        const height = injectionDiv ? injectionDiv.clientHeight : this.blocks.clientHeight - 12;
        this._suppressViewEvents = true;
        try {
            this.setSvgSurfaceSize(this.workspace, width, Math.max(0, height));
        } finally {
            this._suppressViewEvents = false;
        }
        try {
            if (this.workspace.recordCachedAreas) this.workspace.recordCachedAreas();
        } catch (err) {
            // ignore
        }
    }
    layoutSplitWorkspaces () {
        if (!this.blocks || !this.workspace) return;
        if (this._splitAnimState && this._splitAnimState.current) {
            // 过渡动画期间工作区画布保持预分配的尺寸，仅通过 clip-path / transform
            // 驱动几何变化；不要在逐帧回调里 resize Blockly workspace 或强制读取布局。
            // 动画结束后由 finishSplitAnimation 调用一次这里的静态布局。
            return;
        }
        const mode = this.state.splitMode;
        if (mode === 'none') {
            this.applySingleWorkspaceLayout();
            return;
        }
        const injectionDiv = this.workspace.getInjectionDiv && this.workspace.getInjectionDiv();
        if (!injectionDiv) return;
        const blocksRect = this.blocks.getBoundingClientRect();
        const injRect = injectionDiv.getBoundingClientRect();
        const injW = injectionDiv.clientWidth || Math.round(blocksRect.width);
        const injH = injectionDiv.clientHeight || Math.max(0, Math.round(blocksRect.height - 12));
        let svgW = injW;
        let svgH = injH;
        const frameRect = this.primaryFrameEl ? this.primaryFrameEl.getBoundingClientRect() : null;
        if (mode === 'vertical') {
            svgW = frameRect && frameRect.width > 0 ?
                Math.max(0, Math.min(injW, frameRect.right - blocksRect.left)) :
                Math.max(0, injW - 6);
            svgH = injH;
        } else {
            svgW = injW;
            svgH = frameRect && frameRect.height > 0 ?
                Math.max(0, Math.min(injH, frameRect.bottom - injRect.top)) :
                Math.max(0, Math.floor((injH - 6) / 2));
        }
        this._suppressViewEvents = true;
        try {
            this.setSvgSurfaceSize(this.workspace, svgW, svgH);
            const secondary = this.panes && this.panes.secondary && this.panes.secondary.workspace;
            if (secondary && this.secondaryHostEl &&
                this.secondaryHostEl.clientWidth > 0 && this.secondaryHostEl.clientHeight > 0) {
                this.ScratchBlocks.svgResize(secondary);
            }
        } finally {
            this._suppressViewEvents = false;
        }
        try {
            if (this.workspace.recordCachedAreas) this.workspace.recordCachedAreas();
            const secondary = this.panes && this.panes.secondary && this.panes.secondary.workspace;
            if (secondary && secondary.recordCachedAreas) secondary.recordCachedAreas();
        } catch (err) {
            // ignore
        }
        if (mode === 'horizontal') {
            this.expandFlyoutToFullHeight(injH);
        }
    }
    expandFlyoutToFullHeight (fullHeight) {
        if (!this.workspace || !fullHeight || fullHeight <= 0) return;
        const flyout = this.workspace.getFlyout && this.workspace.getFlyout();
        if (!flyout || !flyout.position) return;
        if (!flyout.isVisible || !flyout.isVisible()) return;
        this.installFlyoutHooks();
        try {
            // 上下分栏时 flyout.position 钩子会按整个积木区高度重新计算
            // 高度、背景路径与滚动条，这里只需触发一次重排即可。
            flyout.position();
            if (flyout.scrollbar_ && flyout.scrollbar_.resize) flyout.scrollbar_.resize();
        } catch (err) {
            log.warn('调整上下分割积木栏高度失败', err);
        }
    }
    syncLayoutWithAnimation (duration) {
        if (this.unmounted || this.state.splitMode === 'none') return;
        if (this._splitAnimState) return;
        const now = (typeof performance !== 'undefined' && performance.now) ?
            performance.now() : Date.now();
        this._layoutSyncUntil = Math.max(this._layoutSyncUntil || 0, now + (duration || 360));
        if (this._layoutRaf) return;
        const step = () => {
            this._layoutRaf = 0;
            if (this.unmounted) return;
            this.layoutSplitWorkspaces();
            const current = (typeof performance !== 'undefined' && performance.now) ?
                performance.now() : Date.now();
            if (current < this._layoutSyncUntil) {
                this._layoutRaf = requestAnimationFrame(step);
            }
        };
        this._layoutRaf = requestAnimationFrame(step);
    }
    handleWindowResize () {
        if (this._splitAnimState) {
            this.finishSplitAnimationImmediately();
            return;
        }
        if (this.isPaletteDetached && this.isPaletteDetached()) {
            this.scheduleMainWorkspaceResize();
        }
        if (this.state.splitMode !== 'none') {
            this.syncLayoutWithAnimation(120);
        } else {
            this.applySingleWorkspaceLayout();
        }
    }
    handlePaletteLayoutSettle () {
        if (this.unmounted || !this.isPaletteDetached || !this.isPaletteDetached()) return;
        this.syncDetachedPaletteLayout();
    }
    getSplitAnimBaseMetrics () {
        if (!this.blocks) return null;
        const rect = this.blocks.getBoundingClientRect();
        const width = this.blocks.clientWidth || Math.round(rect.width);
        const height = this.blocks.clientHeight || Math.round(rect.height);
        if (!(width > 0) || !(height > 0)) return null;
        const injectionDiv = this.workspace && this.workspace.getInjectionDiv ?
            this.workspace.getInjectionDiv() : null;
        const injH = injectionDiv && injectionDiv.clientHeight > 0 ?
            injectionDiv.clientHeight : Math.max(0, height - SPLIT_VERTICAL_PADDING);
        const workInset = this.getWorkInsetPx();
        const fullW = Math.max(0, width - workInset);
        if (!(fullW > 0) || !(injH > 0)) return null;
        return {width, height, workInset, gap: SPLIT_GAP, injH, fullW};
    }
    getSplitRectsForMode (mode, ratio, baseMetrics) {
        const base = baseMetrics || this.getSplitAnimBaseMetrics();
        if (!base) return null;
        const ratioValue = typeof ratio === 'number' && Number.isFinite(ratio) ? ratio : 0.5;
        if (mode === 'horizontal') {
            const extent = Math.max(1, base.injH - base.gap);
            const primarySize = extent * ratioValue;
            const secondarySize = extent - primarySize;
            return {
                primary: {x: base.workInset, y: 6, w: base.fullW, h: Math.max(0, primarySize)},
                secondary: {
                    x: base.workInset,
                    y: 6 + primarySize + base.gap,
                    w: base.fullW,
                    h: Math.max(0, secondarySize)
                }
            };
        }
        const extent = Math.max(1, base.fullW - base.gap);
        const primarySize = extent * ratioValue;
        const secondarySize = extent - primarySize;
        return {
            primary: {x: base.workInset, y: 6, w: Math.max(0, primarySize), h: base.injH},
            secondary: {
                x: base.workInset + primarySize + base.gap,
                y: 6,
                w: Math.max(0, secondarySize),
                h: base.injH
            }
        };
    }
    getCurrentSplitRects (baseMetrics) {
        const base = baseMetrics || this.getSplitAnimBaseMetrics();
        if (!base || !this.blocks) return null;
        const blocksRect = this.blocks.getBoundingClientRect();
        const readEl = el => {
            if (!el || typeof el.getBoundingClientRect !== 'function') return null;
            const r = el.getBoundingClientRect();
            if (!(r.width >= 0) || !(r.height >= 0)) return null;
            if (r.width === 0 && r.height === 0) return null;
            return {x: r.left - blocksRect.left, y: r.top - blocksRect.top, w: r.width, h: r.height};
        };
        const fallback = this.getSplitRectsForMode(
            this.state.splitMode === 'horizontal' ? 'horizontal' : 'vertical',
            this.state.splitRatio,
            base
        );
        if (!fallback) return null;
        return {
            primary: readEl(this.primaryFrameEl) || fallback.primary,
            secondary: readEl(this.secondaryPaneEl) || fallback.secondary
        };
    }
    getCurrentSplitFrameForTransition (baseMetrics) {
        const base = baseMetrics || this.getSplitAnimBaseMetrics();
        if (!base) return null;
        const anim = this._splitAnimState;
        if (anim && anim.current && anim.current.primary && anim.current.secondary) {
            const cloneRect = rect => ({x: rect.x, y: rect.y, w: rect.w, h: rect.h});
            return {
                primary: cloneRect(anim.current.primary),
                secondary: cloneRect(anim.current.secondary),
                pOpacity: typeof anim.current.pOpacity === 'number' ? anim.current.pOpacity : 1,
                sOpacity: typeof anim.current.sOpacity === 'number' ? anim.current.sOpacity : 1,
                dividerOpacity: typeof anim.current.dividerOpacity === 'number' ? anim.current.dividerOpacity : 0
            };
        }
        const rects = this.getCurrentSplitRects(base);
        if (!rects) return null;
        return {
            primary: rects.primary,
            secondary: rects.secondary,
            pOpacity: 1,
            sOpacity: 1,
            dividerOpacity: 1
        };
    }
    cancelSplitAnimationPreserveFrame () {
        // 打断动画时只停掉旧的时间轴，保留当前帧的内联几何；
        // 紧接着的新动画会以当前帧为起点 retarget，避免回弹到旧布局。
        if (this._splitAnimRaf) {
            cancelAnimationFrame(this._splitAnimRaf);
            this._splitAnimRaf = 0;
        }
        if (this._splitAnimCleanupRaf) {
            cancelAnimationFrame(this._splitAnimCleanupRaf);
            this._splitAnimCleanupRaf = 0;
        }
        this._splitAnimState = null;
    }
    abortSplitAnimationToLayout () {
        this.clearSplitAnimationStyles();
        this.syncLayoutWithAnimation(420);
    }
    measureSplitAnimationExtent (anim) {
        const samples = [0, 0.25, 0.5, 0.75, 1];
        let primaryW = 1;
        let primaryH = 1;
        let secondaryW = 1;
        let secondaryH = 1;
        samples.forEach(t => {
            let frame = null;
            try {
                frame = anim.frameAt(t, anim);
            } catch (err) {
                frame = null;
            }
            if (!frame) return;
            const p = frame.primary;
            const s = frame.secondary;
            if (p) {
                if (Number.isFinite(p.x) && Number.isFinite(p.w)) {
                    primaryW = Math.max(primaryW, p.x + p.w);
                }
                if (Number.isFinite(p.y) && Number.isFinite(p.h)) {
                    primaryH = Math.max(primaryH, (p.y - 6) + p.h);
                }
            }
            if (s) {
                if (Number.isFinite(s.w)) secondaryW = Math.max(secondaryW, s.w);
                if (Number.isFinite(s.h)) secondaryH = Math.max(secondaryH, s.h);
            }
        });
        return {
            primaryW: Math.max(1, Math.ceil(primaryW)),
            primaryH: Math.max(1, Math.ceil(primaryH)),
            secondaryW: Math.max(1, Math.ceil(secondaryW)),
            secondaryH: Math.max(1, Math.ceil(secondaryH))
        };
    }
    prepareWorkspaceSurfaceSize (workspace, width, height) {
        if (!workspace || typeof workspace.getParentSvg !== 'function') return;
        const svg = workspace.getParentSvg();
        if (!svg) return;
        const w = Math.max(1, Math.round(width));
        const h = Math.max(1, Math.round(height));
        if (svg.cachedWidth_ === w && svg.cachedHeight_ === h) return;
        try {
            // 动画期间只轻量更新 SVG viewport 尺寸，不调用 workspace.resize()；
            // resize 会连带 toolbox / flyout / scrollbar / metrics 计算与强制布局，
            // 在动画第一帧前造成明显卡顿。滚动条与缩放控件在动画期间隐藏，
            // 动画结束后的静态 layoutSplitWorkspaces() 会统一做完整 resize。
            if (svg.cachedWidth_ !== w) {
                svg.setAttribute('width', `${w}px`);
                svg.cachedWidth_ = w;
            }
            if (svg.cachedHeight_ !== h) {
                svg.setAttribute('height', `${h}px`);
                svg.cachedHeight_ = h;
            }
        } catch (err) {
            log.warn('准备分割动画画布尺寸失败', err);
        }
    }
    prepareSplitAnimation (anim) {
        if (!this.blocks || !anim || !anim.base) return;
        const base = anim.base;
        anim.surface = this.measureSplitAnimationExtent(anim);
        this.blocks.setAttribute('data-sky-split-animating', anim.kind);
        this.blocks.setAttribute('data-sky-split-anim-front', anim.front);
        const pane = this.secondaryPaneEl;
        if (pane) {
            // 动画期间第二窗格保持覆盖整个工作区的固定盒子，通过 clip-path 与
            // 内部 host 的 translate3d 表现移动/缩放，不再逐帧改变布局尺寸。
            pane.style.left = `${base.workInset}px`;
            pane.style.top = '6px';
            pane.style.right = 'auto';
            pane.style.bottom = 'auto';
            pane.style.width = `${base.fullW}px`;
            pane.style.height = `${base.injH}px`;
            pane.style.display = 'block';
            pane.style.transition = 'none';
            pane.style.overflow = 'hidden';
        }
        if (this.secondaryHostEl) {
            this.secondaryHostEl.style.transformOrigin = '0 0';
        }
        const primary = this.workspace;
        const secondary = this.panes && this.panes.secondary && this.panes.secondary.workspace;
        this._suppressViewEvents = true;
        try {
            this.prepareWorkspaceSurfaceSize(primary, anim.surface.primaryW, anim.surface.primaryH);
            if (secondary) {
                this.prepareWorkspaceSurfaceSize(secondary, anim.surface.secondaryW, anim.surface.secondaryH);
            }
        } finally {
            this._suppressViewEvents = false;
        }
    }
    applySplitAnimFrame (anim, frame) {
        if (!this.blocks || !anim || !frame || !frame.primary || !frame.secondary) return;
        const base = anim.base;
        const surface = anim.surface || {
            primaryW: base.width,
            primaryH: base.injH,
            secondaryW: base.fullW,
            secondaryH: base.injH
        };
        const p = frame.primary;
        const s = frame.secondary;
        const pOpacity = frame.pOpacity == null ? 1 : frame.pOpacity;
        const sOpacity = frame.sOpacity == null ? 1 : frame.sOpacity;
        const dividerOpacity = frame.dividerOpacity == null ? 0 : frame.dividerOpacity;
        const setBox = (el, rect, opacity) => {
            if (!el || !rect) return;
            el.style.left = `${Math.max(0, rect.x)}px`;
            el.style.top = `${Math.max(0, rect.y)}px`;
            el.style.right = 'auto';
            el.style.bottom = 'auto';
            el.style.width = `${Math.max(0, rect.w)}px`;
            el.style.height = `${Math.max(0, rect.h)}px`;
            if (opacity != null) el.style.opacity = String(opacity);
        };
        setBox(this.primaryFrameEl, p, pOpacity);
        setBox(this.secondaryFrameEl, s, sOpacity);
        if (this.primaryHeaderEl) {
            this.primaryHeaderEl.style.left = `${Math.max(0, p.x) + 10}px`;
            this.primaryHeaderEl.style.top = `${Math.max(0, p.y) + 8}px`;
            this.primaryHeaderEl.style.maxWidth = `${Math.max(0, p.w - 56)}px`;
            this.primaryHeaderEl.style.opacity = String(pOpacity);
        }
        const primarySvg = this.workspace && this.workspace.getParentSvg ?
            this.workspace.getParentSvg() : null;
        if (primarySvg) {
            const top = Math.max(0, p.y - 6);
            const left = Math.max(0, p.x);
            const right = Math.max(0, surface.primaryW - p.x - p.w);
            const bottom = Math.max(0, surface.primaryH - top - p.h);
            primarySvg.style.clipPath =
                `inset(${top}px ${right}px ${bottom}px ${left}px round ${SPLIT_ANIM_RADIUS}px)`;
        }
        const pane = this.secondaryPaneEl;
        if (pane) {
            const sx = Math.max(0, s.x - base.workInset);
            const sy = Math.max(0, s.y - 6);
            const sw = Math.max(0, s.w);
            const sh = Math.max(0, s.h);
            const clipTop = Math.max(0, sy);
            const clipLeft = Math.max(0, sx);
            const clipRight = Math.max(0, base.fullW - sx - sw);
            const clipBottom = Math.max(0, base.injH - sy - sh);
            pane.style.clipPath =
                `inset(${clipTop}px ${clipRight}px ${clipBottom}px ${clipLeft}px round ${SPLIT_ANIM_RADIUS}px)`;
            if (this.secondaryHostEl) {
                this.secondaryHostEl.style.transform = `translate3d(${sx}px, ${sy}px, 0)`;
            }
            if (this.secondaryHeaderEl) {
                this.secondaryHeaderEl.style.left = `${sx + 10}px`;
                this.secondaryHeaderEl.style.top = `${sy + 8}px`;
                this.secondaryHeaderEl.style.maxWidth = `${Math.max(0, sw - 56)}px`;
                this.secondaryHeaderEl.style.opacity = String(sOpacity);
            }
        }
        if (this.splitDividerEl) {
            this.splitDividerEl.style.opacity = String(dividerOpacity);
        }
    }
    clearSplitAnimationInlineStyles () {
        const clearBox = el => {
            if (!el) return;
            [
                'left', 'top', 'right', 'bottom', 'width', 'height', 'opacity',
                'clip-path', 'transform', 'transform-origin', 'max-width',
                'display', 'transition', 'overflow'
            ].forEach(name => el.style.removeProperty(name));
        };
        clearBox(this.primaryFrameEl);
        clearBox(this.secondaryFrameEl);
        clearBox(this.secondaryPaneEl);
        clearBox(this.secondaryHostEl);
        clearBox(this.primaryHeaderEl);
        clearBox(this.secondaryHeaderEl);
        if (this.splitDividerEl) this.splitDividerEl.style.removeProperty('opacity');
        const primarySvg = this.workspace && this.workspace.getParentSvg ?
            this.workspace.getParentSvg() : null;
        if (primarySvg) primarySvg.style.removeProperty('clip-path');
    }
    clearSplitAnimationStyles (options) {
        const opts = options || {};
        const keepAnimating = !!opts.keepAnimating;
        this._splitAnimState = null;
        if (this._splitAnimRaf) {
            cancelAnimationFrame(this._splitAnimRaf);
            this._splitAnimRaf = 0;
        }
        if (!keepAnimating && this._splitAnimCleanupRaf) {
            cancelAnimationFrame(this._splitAnimCleanupRaf);
            this._splitAnimCleanupRaf = 0;
        }
        this.clearSplitAnimationInlineStyles();
        if (this.blocks) {
            SPLIT_ANIM_STYLE_PROPS.forEach(name => {
                this.blocks.style.removeProperty(name);
            });
            this.blocks.removeAttribute('data-sky-split-anim-front');
            if (!keepAnimating) {
                this.blocks.removeAttribute('data-sky-split-animating');
            }
        }
    }
    startSplitAnimation (config) {
        if (!this.blocks || !this.workspace || !config || typeof config.frameAt !== 'function') {
            return false;
        }
        const base = config.base || this.getSplitAnimBaseMetrics();
        if (!base) return false;
        if (this._splitAnimRaf) {
            cancelAnimationFrame(this._splitAnimRaf);
            this._splitAnimRaf = 0;
        }
        if (this._splitAnimCleanupRaf) {
            cancelAnimationFrame(this._splitAnimCleanupRaf);
            this._splitAnimCleanupRaf = 0;
        }
        const anim = {
            kind: config.kind || 'open',
            mode: config.mode || this.state.splitMode,
            targetMode: config.targetMode || this.state.splitMode,
            front: config.front || 'primary',
            frameAt: config.frameAt,
            onComplete: config.onComplete || null,
            base,
            surface: null,
            current: null
        };
        const duration = typeof config.duration === 'number' && config.duration > 0 ?
            config.duration : 0;
        const applyFrame = frame => {
            anim.current = frame;
            this.applySplitAnimFrame(anim, frame);
        };
        this._splitAnimState = anim;
        this.prepareSplitAnimation(anim);
        applyFrame(anim.frameAt(0, anim));
        if (!(duration > 0)) {
            this.finishSplitAnimation();
            return true;
        }
        let startTime = null;
        const tick = now => {
            this._splitAnimRaf = 0;
            if (this.unmounted || this._splitAnimState !== anim) return;
            if (startTime === null) startTime = now;
            const t = clampSplitProgress((now - startTime) / duration);
            applyFrame(anim.frameAt(t, anim));
            if (t < 1) {
                this._splitAnimRaf = requestAnimationFrame(tick);
            } else {
                this.finishSplitAnimation();
            }
        };
        this._splitAnimRaf = requestAnimationFrame(tick);
        return true;
    }
    finishSplitAnimation () {
        const anim = this._splitAnimState;
        if (!anim) return;
        const onComplete = anim.onComplete;
        if (anim.kind === 'close') {
            if (onComplete) {
                onComplete(anim.current);
            } else {
                this.clearSplitAnimationStyles();
            }
            return;
        }
        const finalFrame = anim.frameAt(1, anim);
        anim.current = finalFrame;
        this.applySplitAnimFrame(anim, finalFrame);
        // 保留 data-sky-split-animating 直到静态布局完成并绘制一帧：
        // 否则在清除内联样式、恢复 CSS 过渡的同一帧里，浏览器会把上一帧
        // 动画几何当作过渡起点，额外播放 0.3s 的“回弹/追赶”过渡，造成
        // 动画结束后窗格尺寸滞后。
        this.clearSplitAnimationStyles({keepAnimating: true});
        this.layoutSplitWorkspaces();
        if (onComplete) onComplete(finalFrame);
        if (this.blocks && this.blocks.getAttribute('data-sky-split-animating')) {
            this._splitAnimCleanupRaf = requestAnimationFrame(() => {
                this._splitAnimCleanupRaf = 0;
                if (this.unmounted) return;
                if (this._splitAnimState) return;
                if (this.blocks) this.blocks.removeAttribute('data-sky-split-animating');
            });
        }
    }
    finishSplitAnimationImmediately () {
        const anim = this._splitAnimState;
        if (!anim) return;
        if (this._splitAnimRaf) {
            cancelAnimationFrame(this._splitAnimRaf);
            this._splitAnimRaf = 0;
        }
        const finalFrame = anim.frameAt(1, anim);
        anim.current = finalFrame;
        this.applySplitAnimFrame(anim, finalFrame);
        this.finishSplitAnimation();
    }
    setSecondaryHost (element) {
        this.secondaryHostEl = element;
    }
    setSecondaryPane (element) {
        this.secondaryPaneEl = element;
    }
    setSecondaryFrame (element) {
        this.secondaryFrameEl = element;
    }
    setPrimaryFrame (element) {
        this.primaryFrameEl = element;
    }
    setPrimaryHeader (element) {
        this.primaryHeaderEl = element;
    }
    setSecondaryHeader (element) {
        this.secondaryHeaderEl = element;
    }
    setSplitDivider (element) {
        this.splitDividerEl = element;
    }
    syncPaneTargetsState () {
        if (!this.panes || this.unmounted) return;
        const nextTargets = {
            primary: this.panes.primary ? this.panes.primary.targetId : null,
            secondary: (this.panes.secondary && this.panes.secondary.workspace) ?
                this.panes.secondary.targetId : null
        };
        const current = this.state.paneTargets || {};
        if (current.primary !== nextTargets.primary || current.secondary !== nextTargets.secondary) {
            this.setState({paneTargets: nextTargets});
        }
        this.scheduleDebugStatusUpdate();
    }
    handleSplitButtonClick (e) {
        if (e) {
            e.preventDefault();
            e.stopPropagation();
        }
        // 可打断动画：动画进行中点击按钮时，以「当前动画的目标状态」为逻辑基准
        // 推进到下一个布局，并从当前中间帧继续过渡，而不是丢弃点击。
        const currentTarget = (this._splitAnimState && this._splitAnimState.targetMode) ?
            this._splitAnimState.targetMode :
            this.state.splitMode;
        if (currentTarget === 'none') {
            if (this.state.splitMode === 'none') {
                this.enterSplit('vertical');
            } else {
                this.reopenVerticalSplitFromInterruptedClose();
            }
        } else if (currentTarget === 'vertical') {
            this.switchToHorizontalSplit();
        } else {
            this.exitSplit();
        }
    }
    getWorkInsetPx () {
        if (!this.blocks) return 316;
        let raw = '';
        try {
            raw = window.getComputedStyle(this.blocks).getPropertyValue('--sky-work-inset');
        } catch (err) {
            raw = '';
        }
        const parsed = parseFloat(raw);
        return Number.isFinite(parsed) ? parsed : 316;
    }
    getSplitExtent (modeOverride) {
        if (!this.blocks) return 0;
        const mode = modeOverride || this.state.splitMode;
        const rect = this.blocks.getBoundingClientRect();
        if (mode === 'vertical') {
            return Math.max(1, rect.width - this.getWorkInsetPx() - SPLIT_GAP);
        }
        if (mode === 'horizontal') {
            return Math.max(1, rect.height - SPLIT_VERTICAL_PADDING - SPLIT_GAP);
        }
        return 0;
    }
    clampSplitRatio (ratio, extentOverride) {
        const value = (typeof ratio === 'number' && Number.isFinite(ratio)) ? ratio : 0.5;
        const extent = (typeof extentOverride === 'number' && extentOverride > 0) ?
            extentOverride : this.getSplitExtent();
        if (!(extent > 0)) {
            return Math.min(MAX_SPLIT_RATIO, Math.max(MIN_SPLIT_RATIO, value));
        }
        const minByPx = Math.min(0.45, MIN_SPLIT_PANE_PX / extent);
        const minRatio = Math.max(MIN_SPLIT_RATIO, minByPx);
        const maxByPx = Math.max(0.55, 1 - (MIN_SPLIT_PANE_PX / extent));
        const maxRatio = Math.min(MAX_SPLIT_RATIO, maxByPx);
        if (maxRatio < minRatio) return 0.5;
        return Math.min(maxRatio, Math.max(minRatio, value));
    }
    applySplitRatio (ratio) {
        if (this.state.splitMode === 'none') return;
        const nextRatio = this.clampSplitRatio(ratio);
        if (nextRatio === this.state.splitRatio) return;
        this.setState({splitRatio: nextRatio});
    }
    handleSplitDividerPointerDown (e) {
        if (this.state.splitMode === 'none' || !this.blocks) return;
        if (typeof e.button === 'number' && e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.currentTarget && typeof e.currentTarget.focus === 'function') {
            try {
                e.currentTarget.focus({preventScroll: true});
            } catch (err) {
                // ignore
            }
        }
        const mode = this.state.splitMode;
        const extent = this.getSplitExtent(mode);
        if (!(extent > 0)) return;
        this._splitDrag = {
            pointerId: e.pointerId,
            mode,
            extent,
            startX: e.clientX,
            startY: e.clientY,
            startRatio: this.state.splitRatio
        };
        this._pendingSplitRatio = this.state.splitRatio;
        window.addEventListener('pointermove', this.handleSplitPointerMove, {passive: false});
        window.addEventListener('pointerup', this.handleSplitPointerUp);
        window.addEventListener('pointercancel', this.handleSplitPointerUp);
        if (document.documentElement) {
            document.documentElement.style.cursor = mode === 'vertical' ? 'col-resize' : 'row-resize';
        }
        if (document.body) {
            this._splitDragPrevUserSelect = document.body.style.userSelect;
            document.body.style.userSelect = 'none';
        }
        if (!this.state.splitDragging) this.setState({splitDragging: true});
    }
    handleSplitPointerMove (e) {
        const drag = this._splitDrag;
        if (!drag) return;
        if (typeof drag.pointerId === 'number' && typeof e.pointerId === 'number' &&
            e.pointerId !== drag.pointerId) return;
        if (e.cancelable) e.preventDefault();
        const delta = drag.mode === 'vertical' ?
            (e.clientX - drag.startX) :
            (e.clientY - drag.startY);
        const nextRatio = this.clampSplitRatio(
            drag.startRatio + (delta / drag.extent),
            drag.extent
        );
        this._pendingSplitRatio = nextRatio;
        if (this._splitDragRaf) return;
        this._splitDragRaf = requestAnimationFrame(() => {
            this._splitDragRaf = 0;
            if (!this._splitDrag || this.unmounted) return;
            const pending = this._pendingSplitRatio;
            if (typeof pending === 'number' && pending !== this.state.splitRatio) {
                this.setState({splitRatio: pending});
            }
        });
    }
    handleSplitPointerUp (e) {
        const drag = this._splitDrag;
        if (!drag) return;
        if (e && typeof drag.pointerId === 'number' && typeof e.pointerId === 'number' &&
            e.pointerId !== drag.pointerId) return;
        const pending = this._pendingSplitRatio;
        this.stopSplitDrag(true);
        if (this.unmounted) return;
        const updates = {};
        if (typeof pending === 'number' && pending !== this.state.splitRatio) {
            updates.splitRatio = pending;
        }
        if (this.state.splitDragging) updates.splitDragging = false;
        if (Object.keys(updates).length) this.setState(updates);
    }
    stopSplitDrag (force) {
        const hadDrag = !!this._splitDrag;
        if (hadDrag) {
            window.removeEventListener('pointermove', this.handleSplitPointerMove);
            window.removeEventListener('pointerup', this.handleSplitPointerUp);
            window.removeEventListener('pointercancel', this.handleSplitPointerUp);
        }
        this._splitDrag = null;
        if (this._splitDragRaf) {
            cancelAnimationFrame(this._splitDragRaf);
            this._splitDragRaf = 0;
        }
        if (typeof document !== 'undefined') {
            if (document.documentElement && document.documentElement.style.cursor) {
                document.documentElement.style.cursor = '';
            }
            if (document.body && typeof this._splitDragPrevUserSelect === 'string') {
                document.body.style.userSelect = this._splitDragPrevUserSelect;
                this._splitDragPrevUserSelect = null;
            }
        }
        if (force || this.unmounted) return;
        if (this.state.splitDragging) this.setState({splitDragging: false});
    }
    handleStopPropagationMouseDown (e) {
        if (e) e.stopPropagation();
    }
    handleSplitDividerDoubleClick (e) {
        if (e) {
            e.preventDefault();
            e.stopPropagation();
        }
        if (this.state.splitMode === 'none') return;
        this.applySplitRatio(0.5);
    }
    handleSplitDividerKeyDown (e) {
        const mode = this.state.splitMode;
        if (mode === 'none') return;
        const step = e.shiftKey ? 0.1 : 0.03;
        let delta = 0;
        if (mode === 'vertical') {
            if (e.key === 'ArrowLeft') delta = -step;
            else if (e.key === 'ArrowRight') delta = step;
        } else if (mode === 'horizontal') {
            if (e.key === 'ArrowUp') delta = -step;
            else if (e.key === 'ArrowDown') delta = step;
        }
        if (!delta) return;
        e.preventDefault();
        e.stopPropagation();
        this.applySplitRatio(this.state.splitRatio + delta);
    }
    enterSplit (mode, opts) {
        if (!this.panes || this.state.splitMode !== 'none') return;
        const options = opts || {};
        const nextSplitMode = mode || 'vertical';
        const vm = this.props.vm;
        const runtime = vm.runtime;
        const primaryTarget = vm.editingTarget || (runtime.getTargetForStage && runtime.getTargetForStage());
        if (!primaryTarget) return;
        const primaryTargetId = primaryTarget.id;
        const secondaryTargetId = options.secondaryTargetId || primaryTargetId;
        const secondaryTarget = runtime.getTargetById(secondaryTargetId) || primaryTarget;
        const activeKey = options.activePane === 'secondary' ? 'secondary' : 'primary';
        this.cancelPendingCrossTransfer();
        this.panes.primary.targetId = primaryTargetId;
        const primaryView = {
            scrollX: this.workspace.scrollX,
            scrollY: this.workspace.scrollY,
            scale: this.workspace.scale
        };
        this._paneViews.primary[primaryTargetId] = primaryView;
        this._suppressNextSplitLayoutSync = true;
        this.setState({
            splitMode: nextSplitMode,
            activePane: activeKey,
            splitRatio: 0.5,
            splitDragging: false,
            paneTargets: {
                primary: primaryTargetId,
                secondary: secondaryTargetId
            }
        }, () => {
            if (this.unmounted) return;
            const secondaryWs = this.ensureSecondaryWorkspace();
            if (!secondaryWs) {
                this.setState({
                    splitMode: 'none',
                    activePane: 'primary',
                    splitRatio: 0.5,
                    splitDragging: false,
                    paneTargets: {primary: primaryTargetId, secondary: null}
                });
                return;
            }
            this.panes.secondary.targetId = secondaryTarget.id;
            const existingSecondaryView = this._paneViews.secondary[secondaryTarget.id];
            const initialSecondaryView = existingSecondaryView ||
                (secondaryTarget.id === primaryTargetId ?
                    primaryView :
                    {
                        scrollX: 0,
                        scrollY: 0,
                        scale: (this.props.options && this.props.options.zoom &&
                            this.props.options.zoom.startScale) || BLOCKS_DEFAULT_SCALE
                    });
            this._paneViews.secondary[secondaryTarget.id] = initialSecondaryView;
            secondaryWs.scrollX = initialSecondaryView.scrollX;
            secondaryWs.scrollY = initialSecondaryView.scrollY;
            secondaryWs.scale = initialSecondaryView.scale;
            const xml = this.buildWorkspaceXML(secondaryTarget);
            if (xml) {
                this.loadPaneXML('secondary', xml, {
                    targetChanged: false,
                    updateMetrics: activeKey === 'secondary'
                });
            }
            this.notifyCodeFramesWorkspace('secondary');
            this.notifyCodeFramesWorkspace('primary');
            this.syncFlyoutTarget();
            if (activeKey === 'secondary' && vm.editingTarget &&
                vm.editingTarget.id !== secondaryTarget.id) {
                this._skipNextWorkspaceReload = true;
                vm.setEditingTarget(secondaryTarget.id);
            } else {
                const toolboxXML = this.getToolboxXML();
                if (toolboxXML) this.props.updateToolboxState(toolboxXML);
                this.requestToolboxUpdate();
            }
            this.startSplitOpenAnimation(nextSplitMode);
        });
    }
    startSplitOpenAnimation (mode, fromFrameOverride) {
        if (mode !== 'vertical') {
            this.abortSplitAnimationToLayout();
            return;
        }
        const base = this.getSplitAnimBaseMetrics();
        const targetRects = this.getSplitRectsForMode('vertical', this.state.splitRatio, base);
        if (!base || !targetRects) {
            this.abortSplitAnimationToLayout();
            return;
        }
        const primaryFinal = targetRects.primary;
        const secondaryFinal = targetRects.secondary;
        // 正常展开从「单窗格满幅」起步；若是在收起动画中被打断重开，
        // fromFrameOverride 会传入当前中间帧，从那里无缝续接。
        const fromFrame = fromFrameOverride || {
            primary: {x: base.workInset, y: 6, w: base.fullW, h: base.injH},
            secondary: {x: base.width, y: 6, w: 0, h: base.injH},
            pOpacity: 1,
            sOpacity: 0,
            dividerOpacity: 0
        };
        const frameAt = t => {
            // 当前角色积木区向左收窄；右侧积木区共用同一进度，右缘贴齐工作区右边界
            // 向左展开，保证两窗格宽度变化同步、中间间距恒定。
            const progress = easeInOutCubic(clampSplitProgress(t));
            const primary = lerpSplitRect(fromFrame.primary, primaryFinal, progress);
            const secondary = lerpSplitRect(fromFrame.secondary, secondaryFinal, progress);
            const widthOpacity = clampSplitProgress(secondary.w / 10);
            const sOpacity = fromFrameOverride ?
                lerpSplitValue(
                    fromFrame.sOpacity === null || typeof fromFrame.sOpacity !== 'number' ? widthOpacity : fromFrame.sOpacity,
                    widthOpacity,
                    progress
                ) :
                widthOpacity;
            return {
                primary,
                secondary,
                pOpacity: 1,
                sOpacity,
                dividerOpacity: clampSplitProgress((t - 0.82) / 0.18)
            };
        };
        const started = this.startSplitAnimation({
            kind: 'open',
            mode: 'vertical',
            targetMode: 'vertical',
            front: 'primary',
            duration: SPLIT_OPEN_ANIMATION_MS,
            frameAt,
            onComplete: () => this.scheduleDebugStatusUpdate()
        });
        if (!started) this.abortSplitAnimationToLayout();
    }
    switchToHorizontalSplit () {
        if (!this.panes || this.state.splitMode !== 'vertical' || !this.panes.secondary) return;
        const vm = this.props.vm;
        const primaryTargetId = this.panes.primary.targetId ||
            (vm.editingTarget && vm.editingTarget.id) ||
            (vm.runtime.getTargetForStage && vm.runtime.getTargetForStage().id);
        if (!primaryTargetId) return;
        const needVmSwitch = !vm.editingTarget || vm.editingTarget.id !== primaryTargetId;
        const base = this.getSplitAnimBaseMetrics();
        // 先抓取当前视觉帧（可能是上一次动画的中间帧），再取消旧时间轴；
        // 随后从这一帧继续向左右→上下布局过渡，实现可打断。
        const startFrame = base ? this.getCurrentSplitFrameForTransition(base) : null;
        const targetRects = base ? this.getSplitRectsForMode('horizontal', 0.5, base) : null;
        this.cancelSplitAnimationPreserveFrame();
        this.stopSplitDrag(true);
        this._suppressNextSplitLayoutSync = true;
        this.setState({
            splitMode: 'horizontal',
            activePane: 'primary',
            splitRatio: 0.5,
            splitDragging: false,
            paneTargets: {
                primary: primaryTargetId,
                secondary: this.panes.secondary ? this.panes.secondary.targetId : null
            }
        }, () => {
            if (this.unmounted) return;
            this.syncFlyoutTarget();
            if (needVmSwitch) {
                this._skipNextWorkspaceReload = true;
                vm.setEditingTarget(primaryTargetId);
            } else {
                const toolboxXML = this.getToolboxXML();
                if (toolboxXML) this.props.updateToolboxState(toolboxXML);
                this.requestToolboxUpdate();
                const view = this.getPaneCurrentView('primary');
                if (view) this.scheduleMetricsUpdate(primaryTargetId, view);
            }
            this.startSplitSwitchAnimation(base, startFrame, targetRects);
        });
    }
    startSplitSwitchAnimation (base, startFrame, targetRects) {
        if (!base || !startFrame || !startFrame.primary || !startFrame.secondary || !targetRects) {
            this.abortSplitAnimationToLayout();
            return;
        }
        // 从当前视觉帧起步，而不是强行把高度重置为满高：
        // 正常竖向布局下当前帧就是满高，能复现原有的两阶段形变；
        // 若上一次动画被中途打断，则保留当前中间几何继续插值，不产生跳变。
        const startPrimary = startFrame.primary;
        const startSecondary = startFrame.secondary;
        const targetPrimary = targetRects.primary;
        const targetSecondary = targetRects.secondary;
        const frameAt = t => {
            // 第一阶段（0~0.5）：上下高度与纵向位置收缩/下移（非线性缓动）
            const stage1 = t <= 0.5 ?
                easeInOutCubic(clampSplitProgress(t / 0.5)) : 1;
            // 第二阶段（0.5~1）：左右窗格横向平移并伸展（非线性缓动）
            const stage2 = t > 0.5 ?
                easeInOutCubic(clampSplitProgress((t - 0.5) / 0.5)) : 0;
            const primary = {
                x: lerpSplitValue(startPrimary.x, targetPrimary.x, stage2),
                y: lerpSplitValue(startPrimary.y, targetPrimary.y, stage1),
                w: Math.max(0, lerpSplitValue(startPrimary.w, targetPrimary.w, stage2)),
                h: Math.max(0, lerpSplitValue(startPrimary.h, targetPrimary.h, stage1))
            };
            const secondary = {
                x: lerpSplitValue(startSecondary.x, targetSecondary.x, stage2),
                y: lerpSplitValue(startSecondary.y, targetSecondary.y, stage1),
                w: Math.max(0, lerpSplitValue(startSecondary.w, targetSecondary.w, stage2)),
                h: Math.max(0, lerpSplitValue(startSecondary.h, targetSecondary.h, stage1))
            };
            return {
                primary,
                secondary,
                pOpacity: 1,
                sOpacity: 1,
                dividerOpacity: clampSplitProgress((t - 0.84) / 0.16)
            };
        };
        const started = this.startSplitAnimation({
            kind: 'switch',
            mode: 'horizontal',
            targetMode: 'horizontal',
            front: 'primary',
            duration: SPLIT_SWITCH_ANIMATION_MS,
            base,
            frameAt,
            onComplete: () => this.scheduleDebugStatusUpdate()
        });
        if (!started) this.abortSplitAnimationToLayout();
    }
    exitSplit () {
        if (!this.panes || this.state.splitMode === 'none') return;
        const vm = this.props.vm;
        const runtime = vm.runtime;
        const activeKey = this.state.activePane === 'secondary' ? 'secondary' : 'primary';
        const activePane = this.panes[activeKey] || this.panes.primary;
        const target = (vm.editingTarget || runtime.getTargetById(activePane.targetId) ||
            (runtime.getTargetForStage && runtime.getTargetForStage()));
        if (!target) return;
        this.cancelPendingCrossTransfer();
        this.stopSplitDrag(true);
        const base = this.getSplitAnimBaseMetrics();
        const startFrame = base ? this.getCurrentSplitFrameForTransition(base) : null;
        if (!base || !startFrame) {
            this.completeExitSplit(activeKey, target);
            return;
        }
        // 取消正在进行的时间轴但保留当前帧几何，从当前帧继续向「单窗格」收束。
        this.cancelSplitAnimationPreserveFrame();
        const mode = this.state.splitMode;
        const fullW = base.fullW;
        const fullH = base.injH;
        const left = base.workInset;
        const top = 6;
        const fullRect = {x: left, y: top, w: fullW, h: fullH};
        let targetPrimary;
        let targetSecondary;
        if (mode === 'horizontal') {
            // 横向分割：上方窗格保留/展开至满高，下方窗格向底部收起；
            // 若当前活动窗格是下方，则下方展开、上方从顶部收起。
            if (activeKey === 'primary') {
                targetPrimary = fullRect;
                targetSecondary = {x: left, y: top + fullH, w: fullW, h: 0};
            } else {
                targetPrimary = {x: left, y: top, w: fullW, h: 0};
                targetSecondary = fullRect;
            }
        } else if (activeKey === 'primary') {
            // 纵向分割：左侧窗格向右展开至满宽，右侧窗格向右缘收起。
            targetPrimary = fullRect;
            targetSecondary = {x: base.width, y: top, w: 0, h: fullH};
        } else {
            // 右侧窗格向左展开至满宽，左侧窗格向左缘收起。
            targetPrimary = {x: left, y: top, w: 0, h: fullH};
            targetSecondary = fullRect;
        }
        const chromeOpacity = rect => clampSplitProgress(Math.min(rect.w, rect.h) / 2);
        const frameAt = t => {
            // 从当前中间帧直接向目标帧做非线性插值：
            // 既复现正常关闭时活动窗格延伸/另一窗格收缩的效果，
            // 也能在任意动画中途打断后无跳变地继续过渡。
            const progress = easeInOutCubic(clampSplitProgress(t));
            const primary = lerpSplitRect(startFrame.primary, targetPrimary, progress);
            const secondary = lerpSplitRect(startFrame.secondary, targetSecondary, progress);
            const pOpacity = activeKey === 'primary' ? 1 : chromeOpacity(primary);
            const sOpacity = activeKey === 'secondary' ? 1 : chromeOpacity(secondary);
            const dividerOpacity = Math.max(0, 1 - clampSplitProgress(t / 0.25));
            return {
                primary,
                secondary,
                pOpacity,
                sOpacity,
                dividerOpacity
            };
        };
        const started = this.startSplitAnimation({
            kind: 'close',
            mode,
            targetMode: 'none',
            front: activeKey,
            duration: SPLIT_CLOSE_ANIMATION_MS,
            frameAt,
            onComplete: () => this.completeExitSplit(activeKey, target)
        });
        if (!started) {
            this.clearSplitAnimationStyles();
            this.completeExitSplit(activeKey, target);
        }
    }
    reopenVerticalSplitFromInterruptedClose () {
        if (!this.panes || !this.panes.secondary || !this.panes.secondary.workspace) {
            if (this.state.splitMode === 'none') this.enterSplit('vertical');
            return;
        }
        const vm = this.props.vm;
        const runtime = vm.runtime;
        const primaryTargetId = this.panes.primary.targetId ||
            (vm.editingTarget && vm.editingTarget.id) ||
            (runtime.getTargetForStage && runtime.getTargetForStage().id);
        if (!primaryTargetId) return;
        const secondaryTargetId = this.panes.secondary.targetId || null;
        const needVmSwitch = !vm.editingTarget || vm.editingTarget.id !== primaryTargetId;
        const base = this.getSplitAnimBaseMetrics();
        const startFrame = base ? this.getCurrentSplitFrameForTransition(base) : null;
        if (!base || !startFrame) {
            this.abortSplitAnimationToLayout();
            return;
        }
        const wasMode = this.state.splitMode;
        this.cancelSplitAnimationPreserveFrame();
        this.stopSplitDrag(true);
        const finishOpen = () => {
            if (this.unmounted) return;
            this.syncFlyoutTarget();
            if (needVmSwitch) {
                this._skipNextWorkspaceReload = true;
                vm.setEditingTarget(primaryTargetId);
            } else {
                const toolboxXML = this.getToolboxXML();
                if (toolboxXML) this.props.updateToolboxState(toolboxXML);
                this.requestToolboxUpdate();
                const view = this.getPaneCurrentView('primary');
                if (view) this.scheduleMetricsUpdate(primaryTargetId, view);
            }
            this.startSplitOpenAnimation('vertical', startFrame);
        };
        if (wasMode === 'vertical' && this.state.activePane === 'primary' && this.state.splitRatio === 0.5) {
            finishOpen();
            return;
        }
        if (wasMode !== 'vertical') this._suppressNextSplitLayoutSync = true;
        this.setState({
            splitMode: 'vertical',
            activePane: 'primary',
            splitRatio: 0.5,
            splitDragging: false,
            paneTargets: {
                primary: primaryTargetId,
                secondary: secondaryTargetId
            }
        }, finishOpen);
    }
    completeExitSplit (activeKey, target) {
        if (this.unmounted || !this.panes || !target) return;
        const activeView = this.getPaneCurrentView(activeKey) || this.getPaneCurrentView('primary');
        if (activeView && target.id) {
            if (!this._paneViews.primary) this._paneViews.primary = {};
            this._paneViews.primary[target.id] = {
                scrollX: activeView.scrollX,
                scrollY: activeView.scrollY,
                scale: activeView.scale
            };
        }
        this.clearSplitAnimationStyles();
        const primaryWs = this.panes.primary && this.panes.primary.workspace;
        // 关闭时若主积木区已经显示同一个角色（同角色分割，或关闭时当前选中的就是主窗格），
        // 它的积木树与 VM 已保持镜像同步，无需再解析/重载一次 XML；
        // 只需把当前选中窗格的视口（平移/缩放）接回主积木区即可，避免动画结束帧卡顿。
        const canKeepPrimaryBlocks = !!(primaryWs && !primaryWs.isDisposed &&
            !this.panes.primary.loading && this.panes.primary.targetId === target.id &&
            (!this.props.vm.editingTarget || this.props.vm.editingTarget.id === target.id));
        const keepView = activeView || this.getPaneCurrentView(activeKey);
        this.disposeSecondaryWorkspace();
        this.panes.primary.targetId = target.id;
        this.setState({
            splitMode: 'none',
            activePane: 'primary',
            splitRatio: 0.5,
            splitDragging: false,
            paneTargets: {primary: target.id, secondary: null}
        }, () => {
            if (this.unmounted) return;
            if (canKeepPrimaryBlocks) {
                try {
                    if (keepView) {
                        primaryWs.scrollX = isFinite(keepView.scrollX) ? keepView.scrollX : 0;
                        primaryWs.scrollY = isFinite(keepView.scrollY) ? keepView.scrollY : 0;
                        primaryWs.scale = isFinite(keepView.scale) && keepView.scale > 0 ?
                            keepView.scale : 1;
                    }
                } catch (err) {
                    log.warn('恢复主积木区视口失败', err);
                }
            } else {
                const xml = this.buildWorkspaceXML(target);
                if (xml) {
                    this.loadPaneXML('primary', xml, {
                        targetChanged: true,
                        updateMetrics: true
                    });
                }
            }
            this.notifyCodeFramesWorkspace('primary');
            this.syncFlyoutTarget();
            this.applySingleWorkspaceLayout();
            const toolboxXML = this.getToolboxXML();
            if (toolboxXML) this.props.updateToolboxState(toolboxXML);
            this.requestToolboxUpdate();
        });
    }
    activatePane (paneKey) {
        if (this.state.splitMode === 'none' || !this.panes) return;
        const pane = this.panes[paneKey];
        if (!pane || !pane.workspace || !pane.targetId) return;
        const vm = this.props.vm;
        const runtime = vm.runtime;
        if (!runtime.getTargetById(pane.targetId)) return;
        this.setState({
            activePane: paneKey,
            paneTargets: {
                primary: this.panes.primary.targetId,
                secondary: this.panes.secondary ? this.panes.secondary.targetId : null
            }
        }, () => {
            if (this.unmounted) return;
            this.syncFlyoutTarget();
            if (vm.editingTarget && vm.editingTarget.id === pane.targetId) {
                // 同一角色：toolbox 内容没有变化，不要重建积木栏。
                // 原实现无条件 requestToolboxUpdate() 会重建分类/flyout，
                // 可能触发 hide-flyout 的折叠逻辑并重置 flyout 尺寸。
                const view = this.getPaneCurrentView(paneKey);
                if (view) this.scheduleMetricsUpdate(pane.targetId, view);
                this.scheduleDebugStatusUpdate();
                return;
            }
            this._skipNextWorkspaceReload = true;
            vm.setEditingTarget(pane.targetId);
        });
    }
    assignPaneTarget (paneKey, targetId, opts) {
        if (!this.panes || !targetId) return;
        const options = opts || {};
        const runtime = this.props.vm.runtime;
        const target = runtime.getTargetById(targetId);
        if (!target) return;
        const select = options.select !== false;
        if (this.state.splitMode === 'none') {
            if (paneKey === 'secondary') {
                this.enterSplit('vertical', {
                    secondaryTargetId: targetId,
                    activePane: 'secondary'
                });
                return;
            }
            const vm = this.props.vm;
            if (!vm.editingTarget || vm.editingTarget.id !== targetId) {
                vm.setEditingTarget(targetId);
            } else {
                this.panes.primary.targetId = targetId;
                this.notifyCodeFramesWorkspace('primary');
                const view = this.getPaneCurrentView('primary');
                if (view) this.scheduleMetricsUpdate(targetId, view);
                const toolboxXML = this.getToolboxXML();
                if (toolboxXML) this.props.updateToolboxState(toolboxXML);
            }
            return;
        }
        const pane = this.panes[paneKey];
        if (!pane || !pane.workspace) return;
        const paneChanged = pane.targetId !== targetId;
        if (paneChanged) {
            pane.targetId = targetId;
            const xml = this.buildWorkspaceXML(target);
            if (xml) {
                this.loadPaneXML(paneKey, xml, {
                    targetChanged: true,
                    updateMetrics: this.state.activePane === paneKey && select
                });
            }
        }
        this.syncPaneTargetsState();
        if (!select) return;
        if (this.state.activePane === paneKey) {
            const vm = this.props.vm;
            if (!vm.editingTarget || vm.editingTarget.id !== targetId) {
                this._skipNextWorkspaceReload = true;
                vm.setEditingTarget(targetId);
            } else {
                this.syncFlyoutTarget();
                const toolboxXML = this.getToolboxXML();
                if (toolboxXML) this.props.updateToolboxState(toolboxXML);
                this.requestToolboxUpdate();
                const view = this.getPaneCurrentView(paneKey);
                if (view) this.scheduleMetricsUpdate(targetId, view);
            }
        } else {
            this.activatePane(paneKey);
        }
    }
    handleOpenTargetRequest (event) {
        const pending = consumePendingOpenRequest();
        const detail = (event && event.detail) || pending;
        if (!detail || !detail.targetId) return;
        if (this.props.activateBlocksTab) this.props.activateBlocksTab();
        const pane = detail.pane === 'right' ? 'secondary' : 'primary';
        if (pane === 'secondary') {
            if (this.state.splitMode === 'none') {
                this.enterSplit('vertical', {
                    secondaryTargetId: detail.targetId,
                    activePane: 'secondary'
                });
            } else {
                this.assignPaneTarget('secondary', detail.targetId);
            }
        } else {
            this.assignPaneTarget('primary', detail.targetId);
        }
    }
    handleBlocksMouseDownCapture (event) {
        if (!event || (event.button !== undefined && event.button !== 0)) return;
        // 在积木区/积木栏任何位置按下鼠标（哪怕还没开始拖动）都先记为指针按下，
        // 防止期间到达的 toolbox 重建/镜像重载销毁当前按住的对象。
        this._blocksPointerDown = true;
        this._splitDragStartInfo = null;
        const target = event.target;
        if (!target || !target.closest) return;
        const blockEl = target.closest('.blocklyDraggable');
        if (blockEl && blockEl.getBoundingClientRect) {
            const blockRect = blockEl.getBoundingClientRect();
            if (blockRect && blockRect.width > 0 && blockRect.height > 0) {
                this._splitDragStartInfo = {
                    clientX: event.clientX,
                    clientY: event.clientY,
                    blockLeft: blockRect.left,
                    blockTop: blockRect.top,
                    fromFlyout: !!blockEl.closest('.blocklyFlyout')
                };
            }
        }
        if (this.state.splitMode === 'none' || !this.panes ||
            !this.panes.secondary || !this.panes.secondary.workspace) {
            return;
        }
        if (target.closest('[data-sky-split-toggle]')) return;
        const activeKey = this.state.activePane;
        let clickedPane = null;
        if (this.secondaryPaneEl && this.secondaryPaneEl.contains(target)) {
            clickedPane = 'secondary';
        } else {
            const primarySvg = this.workspace.getParentSvg && this.workspace.getParentSvg();
            if (primarySvg && primarySvg.contains(target)) {
                clickedPane = 'primary';
            }
        }
        if (clickedPane && clickedPane !== activeKey) {
            this.activatePane(clickedPane);
        }
    }
    handleDocumentMouseMoveCapture (event) {
        if (this.state.splitMode === 'none' || !this.panes ||
            !this.panes.secondary || !this.panes.secondary.workspace) {
            return;
        }
        const active = this.getActiveDraggingGesture();
        if (!active) return;
        const blockDragger = active.blockDragger;
        const draggingBlock = blockDragger && blockDragger.draggingBlock_;
        if (!draggingBlock) return;
        const dragStartInfo = this._splitDragStartInfo;
        const fromFlyout = !!(active.gesture && active.gesture.flyout_) ||
            !!(dragStartInfo && dragStartInfo.fromFlyout) ||
            !!(draggingBlock.workspace && draggingBlock.workspace.isFlyout);
        if (!fromFlyout) {
            this.hideMirrorDuringDrag(active, draggingBlock);
        }
        let candidate = null;
        try {
            candidate = this.findCrossPaneConnectionCandidate(
                active, draggingBlock, event.clientX, event.clientY);
        } catch (err) {
            candidate = null;
        }
        this.updateCrossPanePreview(candidate);
    }
    hideMirrorDuringDrag (active, draggingBlock) {
        if (!active || !draggingBlock || !active.key || this._dragMirrorHidden) return;
        const otherKey = active.key === 'primary' ? 'secondary' : 'primary';
        const sourcePane = this.panes[active.key];
        const otherPane = this.panes[otherKey];
        if (!sourcePane || !otherPane || !otherPane.workspace ||
            !sourcePane.targetId || otherPane.targetId !== sourcePane.targetId) {
            return;
        }
        const otherBlock = this.getCanvasBlockById(otherPane.workspace, draggingBlock.id);
        if (!otherBlock || otherBlock === draggingBlock) return;
        try {
            const svgRoot = otherBlock.getSvgRoot && otherBlock.getSvgRoot();
            if (!svgRoot) return;
            const originalVisibility = svgRoot.getAttribute('visibility');
            this._dragMirrorHidden = {
                key: otherKey,
                blockId: draggingBlock.id,
                workspace: otherPane.workspace,
                targetId: otherPane.targetId,
                block: otherBlock,
                originalVisibility: originalVisibility
            };
            svgRoot.setAttribute('visibility', 'hidden');
        } catch (err) {
            this._dragMirrorHidden = null;
        }
    }
    revealHiddenMirror () {
        const hidden = this._dragMirrorHidden;
        if (!hidden) return;
        this._dragMirrorHidden = null;
        try {
            const ws = hidden.workspace;
            const block = this.getCanvasBlockById(ws, hidden.blockId) || hidden.block;
            if (block && block.getSvgRoot) {
                const svgRoot = block.getSvgRoot();
                if (svgRoot) {
                    if (hidden.originalVisibility === null || hidden.originalVisibility === undefined) {
                        svgRoot.removeAttribute('visibility');
                    } else {
                        svgRoot.setAttribute('visibility', hidden.originalVisibility);
                    }
                }
            }
        } catch (err) {
            // ignore
        }
    }
    describeConnectionSlot (block, connection) {
        if (!block || !connection) return null;
        if (block.outputConnection === connection) return {kind: 'output'};
        if (block.previousConnection === connection) return {kind: 'previous'};
        if (block.nextConnection === connection) return {kind: 'next'};
        const inputs = block.inputList || [];
        for (let i = 0; i < inputs.length; i++) {
            const input = inputs[i];
            if (input && input.connection === connection) {
                return {kind: 'input', name: input.name};
            }
        }
        return null;
    }
    getConnectionBySlot (block, slot) {
        if (!block || !slot) return null;
        if (slot.kind === 'output') return block.outputConnection || null;
        if (slot.kind === 'previous') return block.previousConnection || null;
        if (slot.kind === 'next') return block.nextConnection || null;
        if (slot.kind === 'input' && typeof block.getInput === 'function') {
            const input = block.getInput(slot.name);
            return input ? input.connection : null;
        }
        return null;
    }
    getDraggedConnectionList (draggingBlock) {
        const list = [];
        const add = connection => {
            if (connection && list.indexOf(connection) === -1) list.push(connection);
        };
        try {
            if (draggingBlock.getConnections_) {
                draggingBlock.getConnections_(false).forEach(add);
            }
        } catch (err) {
            // ignore
        }
        try {
            if (draggingBlock.lastConnectionInStack) {
                const last = draggingBlock.lastConnectionInStack();
                if (last && last !== draggingBlock.nextConnection) add(last);
            }
        } catch (err) {
            // ignore
        }
        return list;
    }
    isCrossPaneConnectionAllowed (local, candidate, excludedIds) {
        const Blockly = this.ScratchBlocks;
        if (!local || !candidate || !candidate.sourceBlock_) return false;
        const candidateBlock = candidate.sourceBlock_;
        if (candidateBlock.isInsertionMarker && candidateBlock.isInsertionMarker()) return false;
        if (excludedIds && candidateBlock.id && excludedIds[candidateBlock.id]) return false;
        const localBlock = local.sourceBlock_;
        if (!localBlock || localBlock === candidateBlock) return false;
        if (candidate.type !== Blockly.OPPOSITE_TYPE[local.type]) return false;
        if (typeof local.checkType_ === 'function' && !local.checkType_(candidate)) return false;
        if (typeof localBlock.isShadow === 'function' && localBlock.isShadow() &&
            typeof candidateBlock.isShadow === 'function' && !candidateBlock.isShadow()) {
            return false;
        }
        let superiorBlock = null;
        let superiorConnection = null;
        if (local.isSuperior()) {
            superiorBlock = localBlock;
            superiorConnection = local;
        } else {
            superiorBlock = candidateBlock;
            superiorConnection = candidate;
        }
        const defType = Blockly.PROCEDURES_DEFINITION_BLOCK_TYPE;
        const protoType = Blockly.PROCEDURES_PROTOTYPE_BLOCK_TYPE;
        if (defType && protoType && superiorBlock && superiorBlock.getInput) {
            const customInput = superiorBlock.getInput('custom_block');
            const customConnection = customInput && customInput.connection;
            if ((superiorBlock.type === defType &&
                    candidateBlock.type !== protoType &&
                    customConnection && superiorConnection === customConnection) ||
                (candidateBlock.type === protoType && superiorBlock.type !== defType)) {
                return false;
            }
        }
        switch (candidate.type) {
        case Blockly.PREVIOUS_STATEMENT:
            if (typeof local.canConnectToPrevious_ === 'function') {
                try {
                    return local.canConnectToPrevious_(candidate);
                } catch (err) {
                    return false;
                }
            }
            return false;
        case Blockly.OUTPUT_VALUE:
            return false;
        case Blockly.INPUT_VALUE:
            if (candidate.targetConnection && candidate.targetBlock()) {
                const occupied = candidate.targetBlock();
                if (typeof occupied.isMovable === 'function' && !occupied.isMovable() &&
                    typeof occupied.isShadow === 'function' && !occupied.isShadow()) {
                    return false;
                }
            }
            break;
        case Blockly.NEXT_STATEMENT: {
            const firstStatement = localBlock.getFirstStatementConnection ?
                localBlock.getFirstStatementConnection() : null;
            const candidateConnected = typeof candidate.isConnectedToNonInsertionMarker === 'function' ?
                candidate.isConnectedToNonInsertionMarker() : !!candidate.targetConnection;
            if (firstStatement && local === localBlock.previousConnection &&
                candidateConnected && !firstStatement.targetConnection) {
                return false;
            }
            if (candidateConnected && !localBlock.nextConnection) {
                const occupied = candidate.targetBlock();
                if (occupied && !(occupied.isShadow && occupied.isShadow()) &&
                    occupied.nextConnection) {
                    return false;
                }
            }
            break;
        }
        default:
            return false;
        }
        return true;
    }
    findCrossPaneConnectionCandidate (active, draggingBlock, clientX, clientY) {
        if (!active || !draggingBlock || !this.panes) return null;
        const otherKey = active.key === 'primary' ? 'secondary' : 'primary';
        const destPane = this.panes[otherKey];
        if (!destPane || !destPane.workspace) return null;
        const destPaneRect = this.getPaneContentRect(otherKey);
        if (!destPaneRect || !this.isPointInRect(clientX, clientY, destPaneRect)) return null;
        const sourceWs = active.ws;
        const destWs = destPane.workspace;
        if (!sourceWs || !destWs) return null;
        const sourceScale = sourceWs.scale || 1;
        const destScale = destWs.scale || 1;
        if (!(sourceScale > 0) || !(destScale > 0)) return null;
        const sourceInjection = sourceWs.getInjectionDiv && sourceWs.getInjectionDiv();
        const destInjection = destWs.getInjectionDiv && destWs.getInjectionDiv();
        if (!sourceInjection || !destInjection) return null;
        const sourceRect = sourceInjection.getBoundingClientRect();
        const destRect = destInjection.getBoundingClientRect();
        const sourceOrigin = sourceWs.getOriginOffsetInPixels ?
            sourceWs.getOriginOffsetInPixels() : {x: 0, y: 0};
        const destOrigin = destWs.getOriginOffsetInPixels ?
            destWs.getOriginOffsetInPixels() : {x: 0, y: 0};
        const gesture = active.gesture || {};
        const mouseDownXY = gesture.mouseDownXY_;
        let deltaPxX;
        let deltaPxY;
        if (mouseDownXY && typeof mouseDownXY.x === 'number') {
            deltaPxX = clientX - mouseDownXY.x;
            deltaPxY = clientY - mouseDownXY.y;
        } else {
            const delta = gesture.currentDragDeltaXY_ || {x: 0, y: 0};
            deltaPxX = delta.x;
            deltaPxY = delta.y;
        }
        const excludedIds = {};
        try {
            const descendants = draggingBlock.getDescendants ?
                draggingBlock.getDescendants(false) : [draggingBlock];
            descendants.forEach(block => {
                if (block && block.id) excludedIds[block.id] = true;
            });
        } catch (err) {
            // ignore
        }
        const Blockly = this.ScratchBlocks;
        const radius = Blockly.SNAP_RADIUS || 48;
        const radiusSq = radius * radius;
        const localConnections = this.getDraggedConnectionList(draggingBlock);
        let best = null;
        for (let ci = 0; ci < localConnections.length; ci++) {
            const local = localConnections[ci];
            if (!local || typeof local.x_ !== 'number' || typeof local.y_ !== 'number') continue;
            if (!isFinite(local.x_) || !isFinite(local.y_)) continue;
            const currentSourceX = local.x_ + deltaPxX / sourceScale;
            const currentSourceY = local.y_ + deltaPxY / sourceScale;
            const screenX = sourceRect.left + sourceOrigin.x + currentSourceX * sourceScale;
            const screenY = sourceRect.top + sourceOrigin.y + currentSourceY * sourceScale;
            const destX = (screenX - destRect.left - destOrigin.x) / destScale;
            const destY = (screenY - destRect.top - destOrigin.y) / destScale;
            const oppositeType = Blockly.OPPOSITE_TYPE && Blockly.OPPOSITE_TYPE[local.type];
            const dbList = destWs.connectionDBList;
            const db = dbList && dbList[oppositeType];
            const connections = db && db.connections_;
            if (!connections || !connections.length) continue;
            let lo = 0;
            let hi = connections.length;
            while (lo < hi) {
                const mid = (lo + hi) >> 1;
                if (connections[mid].y_ < destY) lo = mid + 1;
                else hi = mid;
            }
            const consider = idx => {
                const candidate = connections[idx];
                if (!candidate) return;
                const dy = candidate.y_ - destY;
                if (Math.abs(dy) > radius) return;
                const dx = candidate.x_ - destX;
                const distSq = dx * dx + dy * dy;
                if (distSq > radiusSq) return;
                if (best && distSq >= best.distSq) return;
                if (!this.isCrossPaneConnectionAllowed(local, candidate, excludedIds)) return;
                best = {
                    local: local,
                    destConnection: candidate,
                    distSq: distSq,
                    distance: Math.sqrt(distSq)
                };
            };
            let idx = lo - 1;
            while (idx >= 0 && Math.abs(connections[idx].y_ - destY) <= radius) {
                consider(idx);
                idx--;
            }
            idx = lo;
            while (idx < connections.length && Math.abs(connections[idx].y_ - destY) <= radius) {
                consider(idx);
                idx++;
            }
        }
        if (!best) return null;
        return {
            local: best.local,
            destConnection: best.destConnection,
            distance: best.distance,
            sourceKey: active.key,
            destKey: otherKey
        };
    }
    updateCrossPanePreview (candidate) {
        const previous = this._crossPanePreview;
        if (previous && candidate &&
            previous.local === candidate.local &&
            previous.destConnection === candidate.destConnection) {
            return;
        }
        this.clearCrossPanePreviewHighlight();
        if (!candidate) return;
        this._crossPanePreview = candidate;
        const connection = candidate.destConnection;
        if (connection && typeof connection.highlight === 'function') {
            try {
                connection.highlight();
                this._crossPaneHighlightedConnection = connection;
            } catch (err) {
                this._crossPaneHighlightedConnection = null;
            }
        }
    }
    clearCrossPanePreviewHighlight () {
        const connection = this._crossPaneHighlightedConnection;
        this._crossPaneHighlightedConnection = null;
        this._crossPanePreview = null;
        if (connection && typeof connection.unhighlight === 'function') {
            try {
                connection.unhighlight();
            } catch (err) {
                // ignore
            }
        }
    }
    getCanvasBlockById (workspace, blockId) {
        if (!workspace || !blockId) return null;
        if (workspace.blockDB_ && workspace.blockDB_[blockId]) {
            return workspace.blockDB_[blockId];
        }
        return null;
    }
    getOpenBlocklyWidgetOwner () {
        const Blockly = this.ScratchBlocks || this.props.ScratchBlocks;
        if (!Blockly) return null;
        try {
            if (Blockly.WidgetDiv && Blockly.WidgetDiv.owner_) return Blockly.WidgetDiv.owner_;
            if (Blockly.DropDownDiv && Blockly.DropDownDiv.owner_) return Blockly.DropDownDiv.owner_;
        } catch (err) {
            // ignore
        }
        return null;
    }
    hasDraggingBlocklyGesture () {
        if (!this.panes) return false;
        const workspaces = [];
        if (this.workspace) workspaces.push(this.workspace);
        if (this.panes.secondary && this.panes.secondary.workspace) {
            workspaces.push(this.panes.secondary.workspace);
        }
        try {
            const flyout = this.workspace && typeof this.workspace.getFlyout === 'function' ?
                this.workspace.getFlyout() : null;
            if (flyout && flyout.workspace_) workspaces.push(flyout.workspace_);
        } catch (err) {
            // ignore
        }
        for (let i = 0; i < workspaces.length; i++) {
            const ws = workspaces[i];
            const gesture = ws && ws.currentGesture_;
            if (!gesture) continue;
            try {
                if (gesture.isDraggingBlock_ || gesture.isDraggingWorkspace_ ||
                    gesture.isDraggingBubble_) {
                    return true;
                }
            } catch (err) {
                // ignore
            }
        }
        return false;
    }
    isBlockInteractionBusy () {
        if (this._splitDrag) return true;
        if (this._blocksPointerDown) return true;
        if (this._pendingCrossTransfer || this._crossTransferBusy > 0) return true;
        if (this.hasDraggingBlocklyGesture()) return true;
        if (this.getActiveDraggingGesture()) return true;
        return false;
    }
    purgeWorkspacePendingEvents (workspaceId) {
        if (!workspaceId) return;
        const Events = this.ScratchBlocks && this.ScratchBlocks.Events;
        const queue = Events && Events.FIRE_QUEUE_;
        if (!queue || !queue.length) return;
        try {
            for (let i = queue.length - 1; i >= 0; i--) {
                const event = queue[i];
                if (event && event.workspaceId === workspaceId) {
                    queue.splice(i, 1);
                }
            }
        } catch (err) {
            log.warn('清理积木区待派发事件失败', err);
        }
    }
    resetWorkspaceHistory (ws) {
        if (!ws) return;
        try {
            // 不能调用 ws.clearUndo()：scratch-blocks 的 clearUndo 会遍历全局事件队列，
            // 把其它积木区里尚未派发的事件也标成 recordUndo=false，破坏另一窗格的撤销记录。
            ws.undoStack_ = [];
            ws.redoStack_ = [];
        } catch (err) {
            log.warn('清理积木区历史失败', err);
        }
    }
    sanitizeWorkspaceHistory (ws) {
        if (!ws) return;
        const keepOwnEvents = stack => {
            if (!Array.isArray(stack)) return [];
            return stack.filter(event => event && event.workspaceId && event.workspaceId === ws.id);
        };
        ws.undoStack_ = keepOwnEvents(ws.undoStack_);
        ws.redoStack_ = keepOwnEvents(ws.redoStack_);
    }
    installWorkspaceUndoSafety (ws) {
        if (!ws || ws._skyUndoSafetyInstalled || typeof ws.undo !== 'function') return;
        const self = this;
        const originalUndo = ws.undo;
        ws.undo = function (...args) {
            try {
                if (ws.isDisposed) return false;
                const Blockly = self.ScratchBlocks;
                const allWorkspaces = Blockly && Blockly.Workspace &&
                    typeof Blockly.Workspace.getById === 'function' ? Blockly.Workspace : null;
                if (allWorkspaces && !allWorkspaces.getById(ws.id)) return false;
                self.sanitizeWorkspaceHistory(ws);
                return originalUndo.apply(ws, args);
            } catch (err) {
                log.warn('撤销/重做失败，已忽略失效的历史事件', err);
                return false;
            }
        };
        ws._skyUndoSafetyInstalled = true;
    }
    handleWindowBlur () {
        // 鼠标在窗口外松开时收不到 mouseup，避免 pointer-down 状态把积木栏更新永久挡住。
        this._blocksPointerDown = false;
    }
    isEditableKeyboardTarget (event) {
        const target = event && event.target;
        if (!target) return false;
        const tagName = target.tagName ? target.tagName.toUpperCase() : '';
        if (tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT') return true;
        if (target.isContentEditable) return true;
        return false;
    }
    performActivePaneUndo (redo) {
        if (this.state.splitMode === 'none' || !this.panes) return false;
        const activeKey = this.state.activePane === 'secondary' ? 'secondary' : 'primary';
        const activePane = this.panes[activeKey];
        if (!activePane || !activePane.workspace || activePane.workspace.isDisposed) return false;
        let ws = activePane.workspace;
        const stack = redo ? ws.redoStack_ : ws.undoStack_;
        if ((!Array.isArray(stack) || !stack.length) && this.panes.secondary &&
            this.panes.secondary.workspace &&
            activePane.targetId && this.panes.secondary.targetId === activePane.targetId) {
            // 同角色双窗格中镜像窗格的历史会被整窗格重载清空，此时借用另一窗格同一角色的历史。
            const otherKey = activeKey === 'primary' ? 'secondary' : 'primary';
            const otherPane = this.panes[otherKey];
            const otherStack = otherPane && otherPane.workspace ?
                (redo ? otherPane.workspace.redoStack_ : otherPane.workspace.undoStack_) : null;
            if (otherPane && otherPane.workspace && Array.isArray(otherStack) && otherStack.length) {
                ws = otherPane.workspace;
            }
        }
        return ws.undo(!!redo);
    }
    handleDocumentKeyDownCapture (event) {
        if (!event || this.isEditableKeyboardTarget(event)) return;
        const splitActive = this.state.splitMode !== 'none' && this.panes &&
            this.panes.secondary && this.panes.secondary.workspace;
        const key = event.key ? event.key.toLowerCase() : '';
        const isDeleteKey = event.key === 'Delete' || event.key === 'Backspace' ||
            event.keyCode === 46 || event.keyCode === 8;
        const hasModifier = event.ctrlKey || event.metaKey;
        // 分割模式下在第二窗格里拖动时，scratch-blocks 的全局键盘处理只看主工作区，
        // 会误以为“没在拖动”而删除/撤销正在拖动的积木，直接导致状态错乱或崩溃。
        if (splitActive && (this.hasDraggingBlocklyGesture() ||
            this._pendingCrossTransfer || this._crossTransferBusy > 0)) {
            if (isDeleteKey || hasModifier) {
                event.preventDefault();
                event.stopPropagation();
                if (event.stopImmediatePropagation) event.stopImmediatePropagation();
            }
            return;
        }
        if (!splitActive || !hasModifier || event.altKey) return;
        if (key !== 'z' && key !== 'y') return;
        // 原版 Ctrl+Z 永远作用在主窗格（Blockly.mainWorkspace）；当选中角色/右侧窗格时
        // 会把另一个角色的积木撤销掉。这里改为作用在当前激活的窗格上。
        event.preventDefault();
        event.stopPropagation();
        if (event.stopImmediatePropagation) event.stopImmediatePropagation();
        const redo = key === 'y' || !!event.shiftKey;
        this.performActivePaneUndo(redo);
    }
    getActiveDraggingGesture () {
        if (!this.panes) return null;
        const candidates = [];
        if (this.workspace) candidates.push({key: 'primary', ws: this.workspace});
        if (this.panes.secondary && this.panes.secondary.workspace) {
            candidates.push({key: 'secondary', ws: this.panes.secondary.workspace});
        }
        for (let i = 0; i < candidates.length; i++) {
            const candidate = candidates[i];
            const gesture = candidate.ws.currentGesture_;
            if (gesture && gesture.isDraggingBlock_ && gesture.blockDragger_ &&
                gesture.blockDragger_.draggingBlock_) {
                return {
                    key: candidate.key,
                    ws: candidate.ws,
                    gesture: gesture,
                    blockDragger: gesture.blockDragger_
                };
            }
        }
        return null;
    }
    handleDocumentMouseUpCapture (event) {
        if (!event || event.button === undefined || event.button === 0) {
            this._blocksPointerDown = false;
        }
        if (this.state.splitMode === 'none' || !this.panes ||
            !this.panes.secondary || !this.panes.secondary.workspace) {
            return;
        }
        if (event.button !== undefined && event.button !== 0) return;
        const dragStartInfo = this._splitDragStartInfo;
        this._splitDragStartInfo = null;
        const active = this.getActiveDraggingGesture();
        if (!active) {
            if (this._dragMirrorHidden) {
                this.scheduleDragEndMirrorCleanup(null);
            }
            return;
        }
        const blockDragger = active.blockDragger;
        if ((blockDragger.deleteArea_ &&
                blockDragger.deleteArea_ !== this.ScratchBlocks.DELETE_AREA_NONE) ||
            blockDragger.wouldDeleteBlock_) {
            this.scheduleDragEndMirrorCleanup(active);
            return;
        }
        const fromFlyout = !!(dragStartInfo && dragStartInfo.fromFlyout) ||
            !!(active.gesture && active.gesture.flyout_);
        let destKey;
        if (fromFlyout) {
            // 从积木栏（flyout）拖出的新积木：按鼠标松开时所在的窗格决定归属。
            if (this.isPointInRect(event.clientX, event.clientY, this.getPaneContentRect('secondary'))) {
                destKey = 'secondary';
            } else if (this.isPointInRect(event.clientX, event.clientY, this.getPaneContentRect('primary'))) {
                destKey = 'primary';
            } else {
                this.scheduleDragEndMirrorCleanup(active);
                return;
            }
            if (destKey === active.key) {
                // 落在发起拖动的同一积木区：Blockly 原生落点已经正确
                // （placeNewBlock_ 已补齐窗格原点偏移），不要再次重定位并重载双窗格，
                // 否则会在松手瞬间闪烁、跳动。
                this.scheduleDragEndMirrorCleanup(active);
                return;
            }
        } else {
            destKey = active.key === 'primary' ? 'secondary' : 'primary';
            const destRect = this.getPaneContentRect(destKey);
            if (!destRect || !this.isPointInRect(event.clientX, event.clientY, destRect)) {
                this.scheduleDragEndMirrorCleanup(active);
                return;
            }
        }
        const draggingBlock = blockDragger.draggingBlock_;
        if (!draggingBlock || !draggingBlock.id) {
            this.scheduleDragEndMirrorCleanup(active);
            return;
        }
        let connection = null;
        try {
            const connectionCandidate = this.findCrossPaneConnectionCandidate(
                active, draggingBlock, event.clientX, event.clientY);
            if (connectionCandidate && connectionCandidate.local &&
                connectionCandidate.destConnection) {
                const localOwner = connectionCandidate.local.sourceBlock_;
                const localSlot = this.describeConnectionSlot(
                    localOwner, connectionCandidate.local);
                if (localOwner && localSlot) {
                    connection = {
                        localOwnerId: localOwner.id,
                        localSlot: localSlot,
                        destConnection: connectionCandidate.destConnection
                    };
                }
            }
        } catch (err) {
            connection = null;
        }
        const mouseDownXY = active.gesture.mouseDownXY_ || {x: event.clientX, y: event.clientY};
        const startXY = blockDragger.startXY_ || {x: 0, y: 0};
        const mouseStartWs = this.clientToWorkspace(active.ws, mouseDownXY.x, mouseDownXY.y);
        const grabOffsetWs = {
            x: startXY.x - mouseStartWs.x,
            y: startXY.y - mouseStartWs.y
        };
        // 优先用按下鼠标时积木的屏幕位置计算抓取偏移，
        // 这样从积木栏（flyout，独立坐标系）直接拖到另一窗格时位置也准确。
        let grabOffsetScreen = null;
        if (dragStartInfo && dragStartInfo.blockLeft !== undefined) {
            grabOffsetScreen = {
                x: dragStartInfo.blockLeft - dragStartInfo.clientX,
                y: dragStartInfo.blockTop - dragStartInfo.clientY
            };
        } else {
            try {
                const svgRoot = draggingBlock.getSvgRoot && draggingBlock.getSvgRoot();
                if (svgRoot) {
                    const blockRect = svgRoot.getBoundingClientRect();
                    if (blockRect && blockRect.width > 0 && blockRect.height > 0) {
                        grabOffsetScreen = {
                            x: blockRect.left - event.clientX,
                            y: blockRect.top - event.clientY
                        };
                    }
                }
            } catch (err) {
                grabOffsetScreen = null;
            }
        }
        if (this._dragCleanupTimer) {
            clearTimeout(this._dragCleanupTimer);
            this._dragCleanupTimer = null;
        }
        // 跨窗格转移即将接管：立即取消两侧待执行的镜像整窗格重载，
        // 否则旧的延迟重载可能在原生拖拽结束、转移执行前的间隙把未落定的积木
        // 从 VM 的旧坐标载入目标窗格，造成“积木闪现到选中积木区”/锚点偏移。
        if (this._mirrorTimeouts) {
            Object.keys(this._mirrorTimeouts).forEach(key => {
                if (this._mirrorTimeouts[key]) {
                    clearTimeout(this._mirrorTimeouts[key]);
                    this._mirrorTimeouts[key] = null;
                }
            });
        }
        this._pendingCrossTransfer = {
            sourceKey: active.key,
            destKey: destKey,
            blockId: draggingBlock.id,
            clientX: event.clientX,
            clientY: event.clientY,
            sourceScale: active.ws.scale || 1,
            grabOffsetWs: grabOffsetWs,
            grabOffsetScreen: grabOffsetScreen,
            connection: connection
        };
        if (this._crossTransferTimer) clearTimeout(this._crossTransferTimer);
        this._crossTransferTimer = setTimeout(() => {
            this._crossTransferTimer = null;
            this.executePendingCrossTransfer(0);
        }, 0);
    }
    scheduleDragEndMirrorCleanup (active) {
        this.clearCrossPanePreviewHighlight();
        if (this._dragCleanupTimer) clearTimeout(this._dragCleanupTimer);
        const sourceKey = active ? active.key : null;
        this._dragCleanupTimer = setTimeout(() => {
            this._dragCleanupTimer = null;
            if (this.unmounted) return;
            this.flushBlocklyEventsNow();
            const hidden = this._dragMirrorHidden;
            if (hidden) {
                const runtime = this.props.vm && this.props.vm.runtime;
                const target = hidden.targetId && runtime && runtime.getTargetById ?
                    runtime.getTargetById(hidden.targetId) : null;
                const record = target && target.blocks && target.blocks._blocks ?
                    target.blocks._blocks[hidden.blockId] : null;
                if (record && record.topLevel !== false && !record.parent) {
                    this.moveBlockSilently(hidden.workspace, hidden.blockId, record.x, record.y);
                    this.revealHiddenMirror();
                } else {
                    // 结构已经变化或积木被删除：不显示旧镜像，交给镜像重载刷新。
                    this._dragMirrorHidden = null;
                    if (sourceKey) this.scheduleMirrorReload(sourceKey);
                }
            }
            this.scheduleDebugStatusUpdate();
        }, 0);
    }
    cancelPendingCrossTransfer () {
        this._pendingCrossTransfer = null;
        this._crossTransferBusy = 0;
        if (this._crossTransferTimer) {
            clearTimeout(this._crossTransferTimer);
            this._crossTransferTimer = null;
        }
        if (this._dragCleanupTimer) {
            clearTimeout(this._dragCleanupTimer);
            this._dragCleanupTimer = null;
        }
        this.clearCrossPanePreviewHighlight();
        this.revealHiddenMirror();
    }
    clientToWorkspace (workspace, clientX, clientY) {
        const injectionDiv = workspace.getInjectionDiv && workspace.getInjectionDiv();
        const rect = injectionDiv ? injectionDiv.getBoundingClientRect() : {left: 0, top: 0};
        const origin = workspace.getOriginOffsetInPixels ?
            workspace.getOriginOffsetInPixels() : {x: 0, y: 0};
        const scale = workspace.scale || 1;
        return {
            x: (clientX - rect.left - origin.x) / scale,
            y: (clientY - rect.top - origin.y) / scale
        };
    }
    computeDropPositionInPane (pending, destWorkspace) {
        const sourceScale = pending.sourceScale || 1;
        const destScale = destWorkspace.scale || 1;
        if (pending.grabOffsetScreen) {
            const screenRatio = destScale / sourceScale;
            const topLeftClient = {
                x: pending.clientX + pending.grabOffsetScreen.x * screenRatio,
                y: pending.clientY + pending.grabOffsetScreen.y * screenRatio
            };
            return this.clientToWorkspace(destWorkspace, topLeftClient.x, topLeftClient.y);
        }
        const destPointer = this.clientToWorkspace(destWorkspace, pending.clientX, pending.clientY);
        const scaleRatio = sourceScale / destScale;
        return {
            x: destPointer.x + pending.grabOffsetWs.x * scaleRatio,
            y: destPointer.y + pending.grabOffsetWs.y * scaleRatio
        };
    }
    flushBlocklyEventsNow () {
        try {
            const Events = this.ScratchBlocks && this.ScratchBlocks.Events;
            if (Events && typeof Events.fireNow_ === 'function') {
                Events.fireNow_();
            }
        } catch (err) {
            log.warn('派发积木事件失败', err);
        }
    }
    moveBlockSilently (workspace, blockOrId, x, y) {
        const block = typeof blockOrId === 'string' ?
            this.getCanvasBlockById(workspace, blockOrId) : blockOrId;
        if (!block || !block.getRelativeToSurfaceXY || !block.moveBy) return;
        if (typeof x !== 'number' || !isFinite(x) ||
            typeof y !== 'number' || !isFinite(y)) {
            return;
        }
        try {
            const current = block.getRelativeToSurfaceXY();
            const dx = x - current.x;
            const dy = y - current.y;
            if (!dx && !dy) return;
            const Events = this.ScratchBlocks && this.ScratchBlocks.Events;
            let disabled = false;
            if (Events && Events.isEnabled && Events.isEnabled()) {
                Events.disable();
                disabled = true;
            }
            try {
                block.moveBy(dx, dy);
            } finally {
                if (disabled) Events.enable();
            }
        } catch (err) {
            log.warn('静默移动积木失败', err);
        }
    }
    generateUniqueBlockId (target) {
        const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
        const blocks = target && target.blocks && target.blocks._blocks ?
            target.blocks._blocks : null;
        let id = '';
        do {
            id = '';
            for (let i = 0; i < 20; i++) {
                id += chars.charAt(Math.floor(Math.random() * chars.length));
            }
        } while (blocks && Object.prototype.hasOwnProperty.call(blocks, id));
        return id;
    }
    collectBlockSubtreeRecords (target, rootId) {
        const allBlocks = target && target.blocks && target.blocks._blocks ?
            target.blocks._blocks : {};
        const collected = [];
        const seen = {};
        const visit = blockId => {
            if (!blockId || seen[blockId]) return;
            const item = allBlocks[blockId];
            if (!item) return;
            seen[blockId] = true;
            collected.push(JSON.parse(JSON.stringify(item)));
            visit(item.next);
            if (item.inputs) {
                Object.keys(item.inputs).forEach(inputName => {
                    const input = item.inputs[inputName];
                    if (!input) return;
                    if (input.block) visit(input.block);
                    if (input.shadow && input.shadow !== input.block) visit(input.shadow);
                });
            }
        };
        visit(rootId);
        return collected;
    }
    removeBlockDomComments (dom) {
        if (!dom) return;
        try {
            const comments = dom.querySelectorAll ? dom.querySelectorAll('comment') : [];
            for (let i = comments.length - 1; i >= 0; i--) {
                const comment = comments[i];
                if (comment && comment.parentNode) comment.parentNode.removeChild(comment);
            }
        } catch (err) {
            // ignore
        }
    }
    remapBlockDomForTransfer (dom, copiedRecords, destTarget, position) {
        const idMap = {};
        const recordByOldId = {};
        (copiedRecords || []).forEach(rec => {
            if (rec && rec.id) recordByOldId[rec.id] = rec;
        });
        const getNewId = oldId => {
            if (!oldId) return oldId;
            if (!idMap[oldId]) idMap[oldId] = this.generateUniqueBlockId(destTarget);
            return idMap[oldId];
        };
        Object.keys(recordByOldId).forEach(getNewId);
        this.removeBlockDomComments(dom);
        const tagName = el => ((el && (el.nodeName || el.tagName)) || '').toLowerCase();
        const walk = el => {
            if (!el) return;
            const tag = tagName(el);
            if (tag === 'comment') {
                if (el.parentNode) el.parentNode.removeChild(el);
                return;
            }
            let record = null;
            if (tag === 'block' || tag === 'shadow') {
                const oldId = el.getAttribute && el.getAttribute('id');
                if (oldId) {
                    el.setAttribute('id', getNewId(oldId));
                    record = recordByOldId[oldId] || null;
                } else {
                    el.setAttribute('id', this.generateUniqueBlockId(destTarget));
                }
            }
            const children = el.childNodes ? Array.prototype.slice.call(el.childNodes) : [];
            for (let i = 0; i < children.length; i++) {
                const child = children[i];
                const childTag = tagName(child);
                if (childTag === 'field') {
                    const fieldName = child.getAttribute && child.getAttribute('name');
                    if (record && record.fields && fieldName && record.fields[fieldName]) {
                        const field = record.fields[fieldName];
                        if (field.id) {
                            child.setAttribute('id', field.id);
                            if (typeof field.value === 'string') child.textContent = field.value;
                            if (field.variableType !== undefined && field.variableType !== null) {
                                child.setAttribute('variabletype', field.variableType);
                            }
                        }
                    }
                } else if (childTag === 'comment') {
                    if (child.parentNode) child.parentNode.removeChild(child);
                } else if (child && child.nodeType === 1) {
                    walk(child);
                }
            }
        };
        walk(dom);
        if (dom && dom.setAttribute) {
            dom.setAttribute('x', String(Math.round(position.x)));
            dom.setAttribute('y', String(Math.round(position.y)));
        }
        return {dom: dom, idMap: idMap};
    }
    syncWorkspaceVariablesFromTarget (workspace, target) {
        if (!workspace || !target) return;
        const Blockly = this.ScratchBlocks;
        const Events = Blockly && Blockly.Events;
        const runtime = this.props.vm && this.props.vm.runtime;
        if (!runtime || typeof workspace.createVariable !== 'function') return;
        let disabled = false;
        if (Events && Events.isEnabled && Events.isEnabled()) {
            Events.disable();
            disabled = true;
        }
        try {
            const ensureVariable = (variable, isLocal) => {
                if (!variable || !variable.id) return;
                try {
                    if (workspace.getVariableById && workspace.getVariableById(variable.id)) return;
                } catch (err) {
                    // ignore
                }
                try {
                    workspace.createVariable(
                        variable.name || '',
                        variable.type || '',
                        variable.id,
                        isLocal,
                        !!variable.isCloud
                    );
                } catch (err) {
                    // ignore
                }
            };
            const stage = runtime.getTargetForStage ? runtime.getTargetForStage() : null;
            if (stage && stage.variables) {
                Object.keys(stage.variables).forEach(id => {
                    ensureVariable(stage.variables[id], false);
                });
            }
            if (!target.isStage && target.variables) {
                Object.keys(target.variables).forEach(id => {
                    ensureVariable(target.variables[id], true);
                });
            }
        } finally {
            if (disabled) Events.enable();
        }
    }
    importBlockDomToWorkspace (workspace, dom, fireEvents) {
        const Blockly = this.ScratchBlocks;
        const Events = Blockly && Blockly.Events;
        let disabled = false;
        if (!fireEvents && Events && Events.isEnabled && Events.isEnabled()) {
            Events.disable();
            disabled = true;
        }
        let topBlock = null;
        try {
            topBlock = Blockly.Xml.domToBlock(dom, workspace);
            if (topBlock && topBlock.setConnectionsHidden) {
                try {
                    topBlock.setConnectionsHidden(false);
                } catch (err) {
                    // ignore
                }
            }
        } finally {
            if (disabled) Events.enable();
        }
        return topBlock;
    }
    disposeBlockSilently (workspace, block) {
        if (!block) return;
        const Blockly = this.ScratchBlocks;
        const Events = Blockly && Blockly.Events;
        let disabled = false;
        if (Events && Events.isEnabled && Events.isEnabled()) {
            Events.disable();
            disabled = true;
        }
        try {
            if (block.getParent && block.getParent()) {
                try {
                    block.unplug(true);
                } catch (err) {
                    // ignore
                }
            }
            if (typeof block.dispose === 'function') {
                block.dispose(false, false);
            } else if (workspace && workspace.blockDB_ && block.id) {
                delete workspace.blockDB_[block.id];
            }
        } finally {
            if (disabled) Events.enable();
        }
    }
    tryConnectConnections (localConnection, candidateConnection) {
        if (!localConnection || !candidateConnection) return false;
        try {
            localConnection.connect(candidateConnection);
            return true;
        } catch (err) {
            log.warn('跨积木区拼接失败', err);
            return false;
        }
    }
    prepareSameTargetRecord (target, blockId, x, y, isConnected) {
        const blocks = target && target.blocks && target.blocks._blocks;
        const record = blocks && blocks[blockId];
        if (!record) return;
        if (record.parent) {
            const oldParent = blocks[record.parent];
            if (oldParent) {
                if (oldParent.next === blockId) oldParent.next = null;
                if (oldParent.inputs) {
                    Object.keys(oldParent.inputs).forEach(inputName => {
                        const input = oldParent.inputs[inputName];
                        if (input && input.block === blockId) input.block = null;
                    });
                }
            }
            record.parent = null;
        }
        if (!isConnected) {
            record.x = Math.round(x);
            record.y = Math.round(y);
            if (record.topLevel === false) record.topLevel = true;
        }
    }
    performSameTargetTransfer (pending, target, sourceWs, destWs, sourceBlock) {
        const Blockly = this.ScratchBlocks;
        const Events = Blockly && Blockly.Events;
        const record = target.blocks._blocks[pending.blockId];
        const conn = pending.connection;
        let destBlock = this.getCanvasBlockById(destWs, pending.blockId);
        if (!destBlock) {
            const dom = Blockly.Xml.blockToDom(sourceBlock, false);
            this.removeBlockDomComments(dom);
            const createdPos = this.computeDropPositionInPane(pending, destWs);
            dom.setAttribute('x', String(Math.round(createdPos.x)));
            dom.setAttribute('y', String(Math.round(createdPos.y)));
            this.syncWorkspaceVariablesFromTarget(destWs, target);
            destBlock = this.importBlockDomToWorkspace(destWs, dom, false);
            if (!destBlock) throw new Error('创建目标积木区镜像失败');
        }
        // 目标窗格的镜像块可能还挂在原来的父积木上；源窗格在拖动开始时已经解除连接，
        // 这里静默解除目标窗格镜像块的旧连接，保持两侧结构一致。
        if (destBlock.getParent && destBlock.getParent()) {
            let disabled = false;
            if (Events && Events.isEnabled && Events.isEnabled()) {
                Events.disable();
                disabled = true;
            }
            try {
                destBlock.unplug(false);
            } catch (err) {
                log.warn('解除镜像积木连接失败', err);
            } finally {
                if (disabled) Events.enable();
            }
        }
        let connected = false;
        if (conn && conn.localSlot && conn.destConnection && conn.localOwnerId) {
            const destOwnerBlock = this.getCanvasBlockById(destWs, conn.localOwnerId);
            const destLocalConnection = destOwnerBlock ?
                this.getConnectionBySlot(destOwnerBlock, conn.localSlot) : null;
            const destCandidate = conn.destConnection;
            const candidateValid = !!(destCandidate && destCandidate.sourceBlock_ &&
                destCandidate.sourceBlock_.workspace === destWs);
            if (destLocalConnection && candidateValid) {
                const destCandidateSlot = this.describeConnectionSlot(
                    destCandidate.sourceBlock_, destCandidate);
                const destCandidateOwnerId = destCandidate.sourceBlock_.id;
                const sourceLocalOwner = this.getCanvasBlockById(sourceWs, conn.localOwnerId);
                const sourceLocalConnection = sourceLocalOwner ?
                    this.getConnectionBySlot(sourceLocalOwner, conn.localSlot) : null;
                const sourceCandidateOwner = this.getCanvasBlockById(sourceWs, destCandidateOwnerId);
                const sourceCandidateConnection = sourceCandidateOwner && destCandidateSlot ?
                    this.getConnectionBySlot(sourceCandidateOwner, destCandidateSlot) : null;
                if (sourceLocalConnection && sourceCandidateConnection) {
                    this.prepareSameTargetRecord(target, pending.blockId, 0, 0, true);
                    if (this.tryConnectConnections(destLocalConnection, destCandidate)) {
                        let disabled = false;
                        if (Events && Events.isEnabled && Events.isEnabled()) {
                            Events.disable();
                            disabled = true;
                        }
                        try {
                            sourceLocalConnection.connect(sourceCandidateConnection);
                        } catch (err) {
                            log.warn('同步源积木区连接失败', err);
                        } finally {
                            if (disabled) Events.enable();
                        }
                        this.flushBlocklyEventsNow();
                        connected = true;
                    }
                }
            }
        }
        if (connected) return;
        const position = this.computeDropPositionInPane(pending, destWs);
        const x = Math.round(position.x);
        const y = Math.round(position.y);
        this.prepareSameTargetRecord(target, pending.blockId, x, y, false);
        try {
            if (target.blocks.emitProjectChanged) target.blocks.emitProjectChanged();
            else if (this.props.vm.runtime.emitProjectChanged) {
                this.props.vm.runtime.emitProjectChanged();
            }
        } catch (err) {
            // ignore
        }
        this.moveBlockSilently(sourceWs, sourceBlock, x, y);
        this.moveBlockSilently(destWs, destBlock, x, y);
    }
    performCrossTargetTransfer (pending, sourceTarget, destTarget, sourceWs, destWs, sourceBlock) {
        const Blockly = this.ScratchBlocks;
        const copied = this.collectBlockSubtreeRecords(sourceTarget, pending.blockId);
        if (!copied.length) throw new Error('没有可迁移的积木');
        try {
            if (sourceTarget.resolveVariableSharingConflictsWithTarget) {
                sourceTarget.resolveVariableSharingConflictsWithTarget(copied, destTarget);
            }
        } catch (err) {
            log.warn('处理跨角色积木变量冲突失败', err);
        }
        const position = this.computeDropPositionInPane(pending, destWs);
        const rawDom = Blockly.Xml.blockToDom(sourceBlock, false);
        const remapped = this.remapBlockDomForTransfer(rawDom, copied, destTarget, position);
        const dom = remapped.dom;
        const idMap = remapped.idMap;
        this.syncWorkspaceVariablesFromTarget(destWs, destTarget);
        // 先从源角色移除积木，再增量导入到目标角色；全程不整窗格重载，避免闪烁和卡顿。
        sourceTarget.blocks.deleteBlock(pending.blockId);
        this.disposeBlockSilently(sourceWs, sourceBlock);
        const topBlock = this.importBlockDomToWorkspace(destWs, dom, true);
        if (!topBlock) throw new Error('导入目标积木区失败');
        const conn = pending.connection;
        let connected = false;
        if (conn && conn.localSlot && conn.destConnection && conn.localOwnerId) {
            const newLocalOwnerId = idMap[conn.localOwnerId];
            const destOwnerBlock = this.getCanvasBlockById(destWs, newLocalOwnerId);
            const destLocalConnection = destOwnerBlock ?
                this.getConnectionBySlot(destOwnerBlock, conn.localSlot) : null;
            const destCandidate = conn.destConnection;
            const candidateValid = !!(destCandidate && destCandidate.sourceBlock_ &&
                destCandidate.sourceBlock_.workspace === destWs);
            if (destLocalConnection && candidateValid) {
                connected = this.tryConnectConnections(destLocalConnection, destCandidate);
            }
        }
        if (!connected) {
            // Xml.domToBlock 不会读取 x/y 属性，落点需要手动移动过去；
            // 连接成功的积木由连接布局决定位置，不能覆盖。
            this.moveBlockSilently(destWs, topBlock, position.x, position.y);
        }
        this.flushBlocklyEventsNow();
        if (!connected) {
            const newRootId = idMap[pending.blockId] || (topBlock && topBlock.id);
            if (newRootId && destTarget.blocks && destTarget.blocks._blocks) {
                const newRecord = destTarget.blocks._blocks[newRootId];
                if (newRecord) {
                    newRecord.x = Math.round(position.x);
                    newRecord.y = Math.round(position.y);
                }
            }
        }
        try {
            if (destTarget.blocks.updateTargetSpecificBlocks) {
                destTarget.blocks.updateTargetSpecificBlocks(destTarget.isStage);
            }
        } catch (err) {
            // ignore
        }
        try {
            if (destTarget.blocks.emitProjectChanged) destTarget.blocks.emitProjectChanged();
            else if (this.props.vm.runtime.emitProjectChanged) {
                this.props.vm.runtime.emitProjectChanged();
            }
        } catch (err) {
            // ignore
        }
    }
    executePendingCrossTransfer (retryCount) {
        const pending = this._pendingCrossTransfer;
        if (!pending) return;
        if (this.unmounted || this.state.splitMode === 'none' || !this.panes) {
            this._pendingCrossTransfer = null;
            this.clearCrossPanePreviewHighlight();
            this.revealHiddenMirror();
            return;
        }
        if (this._mirrorTimeouts) {
            Object.keys(this._mirrorTimeouts).forEach(key => {
                if (this._mirrorTimeouts[key]) {
                    clearTimeout(this._mirrorTimeouts[key]);
                    this._mirrorTimeouts[key] = null;
                }
            });
        }
        this._incrementalMutation = (this._incrementalMutation || 0) + 1;
        this._crossTransferBusy = (this._crossTransferBusy || 0) + 1;
        let shouldCleanupVisuals = true;
        try {
            // 原生 drag end（mouseup）会异步排队 BlockMove 等事件；在跨窗格处理之前
            // 先把这些事件同步派发完，避免旧坐标事件覆盖落点。
            this.flushBlocklyEventsNow();
            const runtime = this.props.vm.runtime;
            const sourcePane = this.panes[pending.sourceKey];
            const destPane = this.panes[pending.destKey];
            if (!sourcePane || !destPane || !destPane.workspace || !sourcePane.workspace) {
                this._pendingCrossTransfer = null;
                return;
            }
            const sourceTarget = sourcePane.targetId ?
                runtime.getTargetById(sourcePane.targetId) : null;
            const destTarget = destPane.targetId ?
                runtime.getTargetById(destPane.targetId) : null;
            if (!sourceTarget || !destTarget || !sourceTarget.blocks) {
                this._pendingCrossTransfer = null;
                return;
            }
            const allBlocks = sourceTarget.blocks._blocks || {};
            const record = allBlocks[pending.blockId];
            if (!record) {
                if ((retryCount || 0) < 8) {
                    shouldCleanupVisuals = false;
                    this._crossTransferTimer = setTimeout(() => {
                        this._crossTransferTimer = null;
                        this.executePendingCrossTransfer((retryCount || 0) + 1);
                    }, 50);
                    return;
                }
                this._pendingCrossTransfer = null;
                return;
            }
            this._pendingCrossTransfer = null;
            const sourceWs = sourcePane.workspace;
            const sourceBlock = this.getCanvasBlockById(sourceWs, pending.blockId);
            if (!sourceBlock) throw new Error('找不到待拖动的积木');
            // 若原生拖拽结束时在源窗格里吸附到了某个积木，先解除并同步给 VM。
            if (sourceBlock.getParent && sourceBlock.getParent()) {
                sourceBlock.unplug(true);
                this.flushBlocklyEventsNow();
            }
            if (sourceTarget.id === destTarget.id) {
                this.performSameTargetTransfer(
                    pending, sourceTarget, sourceWs, destPane.workspace, sourceBlock);
            } else {
                this.performCrossTargetTransfer(
                    pending, sourceTarget, destTarget, sourceWs, destPane.workspace, sourceBlock);
            }
            this.scheduleDebugStatusUpdate();
        } catch (err) {
            log.error('跨积木区拖动积木失败', err);
            this._pendingCrossTransfer = null;
            shouldCleanupVisuals = true;
            try {
                const src = this.panes[pending.sourceKey];
                const dst = this.panes[pending.destKey];
                if (src && src.targetId) this.refreshPanesForTarget(src.targetId, {activeToolbox: true});
                if (dst && dst.targetId) this.refreshPanesForTarget(dst.targetId, {activeToolbox: true});
            } catch (reloadErr) {
                log.error('跨积木区失败后刷新积木区失败', reloadErr);
            }
        } finally {
            this._incrementalMutation = Math.max(0, (this._incrementalMutation || 0) - 1);
            this._crossTransferBusy = Math.max(0, (this._crossTransferBusy || 0) - 1);
            if (shouldCleanupVisuals) {
                this.clearCrossPanePreviewHighlight();
                this.revealHiddenMirror();
                this.scheduleDebugStatusUpdate();
            }
        }
    }
    refreshPanesForTarget (targetId, opts) {
        if (!targetId || !this.panes) return;
        const options = opts || {};
        const runtime = this.props.vm.runtime;
        const target = runtime.getTargetById(targetId);
        if (!target) return;
        const xml = this.buildWorkspaceXML(target);
        if (!xml) return;
        Object.keys(this.panes).forEach(paneKey => {
            const pane = this.panes[paneKey];
            if (!pane || !pane.workspace || pane.targetId !== targetId) return;
            if (this._mirrorTimeouts[paneKey]) {
                clearTimeout(this._mirrorTimeouts[paneKey]);
                this._mirrorTimeouts[paneKey] = null;
            }
            const isActive = (this.state.splitMode === 'none' && paneKey === 'primary') ||
                (this.state.splitMode !== 'none' && this.state.activePane === paneKey);
            this.loadPaneXML(paneKey, xml, {
                targetChanged: false,
                updateMetrics: isActive
            });
        });
        if (options.activeToolbox) {
            const activeKey = this.state.splitMode === 'none' ? 'primary' : this.state.activePane;
            const activePane = this.panes[activeKey];
            if (activePane && activePane.targetId === targetId) {
                const toolboxXML = this.getToolboxXML();
                if (toolboxXML) this.props.updateToolboxState(toolboxXML);
            }
        }
    }
    isSpriteAssetDrag (assetDrag) {
        return !!(
            assetDrag &&
            assetDrag.dragging &&
            assetDrag.dragType === DragConstants.SPRITE &&
            assetDrag.currentOffset
        );
    }
    getSpriteDropPaneRect (paneKey) {
        if (this.state.splitMode === 'none') {
            if (paneKey !== 'primary' || !this.blocks) return null;
            const blocksRect = this.blocks.getBoundingClientRect();
            const inset = this.getWorkInsetPx();
            const left = blocksRect.left + inset;
            const top = blocksRect.top + 6;
            const right = blocksRect.right;
            const bottom = blocksRect.bottom - 6;
            if (right <= left || bottom <= top) return null;
            return {
                left,
                top,
                right,
                bottom,
                width: right - left,
                height: bottom - top
            };
        }
        return this.getPaneContentRect(paneKey);
    }
    getSpriteDropTargetName (target) {
        let name = '';
        try {
            name = target && target.getName ? target.getName() : '';
            if (typeof name === 'string') name = getNameWithoutFolder(name);
            if (!name && target && target.sprite && typeof target.sprite.name === 'string') {
                name = getNameWithoutFolder(target.sprite.name);
            }
        } catch (err) {
            name = '';
        }
        return name;
    }
    getSpriteDropHint (assetDrag) {
        if (!this.isSpriteAssetDrag(assetDrag) || !assetDrag.payload) return null;
        const runtime = this.props.vm && this.props.vm.runtime;
        if (!runtime || typeof runtime.getTargetById !== 'function') return null;
        const target = runtime.getTargetById(assetDrag.payload);
        if (!target) return null;
        const offset = assetDrag.currentOffset;
        if (!offset || !Number.isFinite(offset.x) || !Number.isFinite(offset.y)) return null;
        const paneKeys = this.state.splitMode === 'none' ? ['primary'] : ['secondary', 'primary'];
        let paneKey = null;
        for (let i = 0; i < paneKeys.length; i++) {
            const rect = this.getSpriteDropPaneRect(paneKeys[i]);
            if (rect && this.isPointInRect(offset.x, offset.y, rect)) {
                paneKey = paneKeys[i];
                break;
            }
        }
        if (!paneKey) return null;
        return {
            paneKey,
            targetId: target.id,
            name: this.getSpriteDropTargetName(target)
        };
    }
    updateSpriteDropHint (hint) {
        const prev = this.state.spriteDropHint;
        const same = (!prev && !hint) || !!(
            prev && hint &&
            prev.paneKey === hint.paneKey &&
            prev.targetId === hint.targetId &&
            prev.name === hint.name
        );
        if (same) return;
        this.setState({spriteDropHint: hint || null});
    }
    handleSpriteDragToPane (prevAssetDrag, assetDrag) {
        if (!assetDrag) return;
        if (this.isSpriteAssetDrag(assetDrag)) {
            this._lastSpriteDrag = {
                dragType: assetDrag.dragType,
                payload: assetDrag.payload,
                offset: assetDrag.currentOffset
            };
            this.updateSpriteDropHint(this.getSpriteDropHint(assetDrag));
            return;
        }
        this.updateSpriteDropHint(null);
        if (prevAssetDrag && prevAssetDrag.dragging && !assetDrag.dragging) {
            const last = this._lastSpriteDrag;
            this._lastSpriteDrag = null;
            if (!last || last.dragType !== DragConstants.SPRITE || !last.payload || !last.offset) return;
            const runtime = this.props.vm.runtime;
            const target = runtime.getTargetById(last.payload);
            if (!target) return;
            const primaryRect = this.getSpriteDropPaneRect('primary');
            const secondaryRect = this.getSpriteDropPaneRect('secondary');
            if (secondaryRect && this.isPointInRect(last.offset.x, last.offset.y, secondaryRect)) {
                this.assignPaneTarget('secondary', target.id);
            } else if (primaryRect && this.isPointInRect(last.offset.x, last.offset.y, primaryRect)) {
                this.assignPaneTarget('primary', target.id);
            }
        }
    }
    renderSpriteDropHint () {
        const hint = this.state.spriteDropHint;
        if (!hint || !this.blocks) return null;
        const rect = this.getSpriteDropPaneRect(hint.paneKey);
        if (!rect || rect.width <= 0 || rect.height <= 0) return null;
        const blocksRect = this.blocks.getBoundingClientRect();
        const style = {
            left: `${rect.left - blocksRect.left}px`,
            top: `${rect.top - blocksRect.top}px`,
            width: `${rect.width}px`,
            height: `${rect.height}px`
        };
        return (
            <div
                aria-live="polite"
                className={blockStyles.spriteDropOverlay}
                data-sky-sprite-drop-overlay={hint.paneKey}
                role="status"
                style={style}
            >
                <div className={blockStyles.spriteDropOverlayCard}>
                    <FolderOpen
                        aria-hidden="true"
                        className={blockStyles.spriteDropOverlayIcon}
                        size={30}
                        strokeWidth={1.7}
                    />
                    <span className={blockStyles.spriteDropOverlayTitle}>
                        在当前积木区打开
                    </span>
                    <span className={blockStyles.spriteDropOverlayName}>
                        {hint.name}
                    </span>
                </div>
            </div>
        );
    }
    getPaneHeaderInfo (targetId) {
        if (!targetId) return {name: '', thumbnail: null};
        const runtime = this.props.vm && this.props.vm.runtime;
        if (!runtime || typeof runtime.getTargetById !== 'function') {
            return {name: '', thumbnail: null};
        }
        const target = runtime.getTargetById(targetId);
        if (!target) return {name: '', thumbnail: null};
        let name = '';
        try {
            name = target.getName ? target.getName() : '';
            if (typeof name === 'string') name = getNameWithoutFolder(name);
            if (!name && target.sprite && typeof target.sprite.name === 'string') {
                name = getNameWithoutFolder(target.sprite.name);
            }
        } catch (err) {
            name = '';
        }
        let thumbnail = null;
        try {
            if (is3dTarget(target, runtime)) {
                thumbnail = target.thumbnail || null;
            }
            if (!thumbnail) {
                thumbnail = getActiveCostumeThumbnail(runtime, target);
            }
            if (!thumbnail) {
                thumbnail = target.thumbnail || null;
            }
        } catch (err) {
            thumbnail = null;
        }
        return {name, thumbnail};
    }
    renderPaneHeaderContent (info) {
        return (
            <React.Fragment>
                {info && info.thumbnail ? (
                    <img
                        alt=""
                        className={blockStyles.splitHeaderThumb}
                        draggable={false}
                        src={info.thumbnail}
                    />
                ) : (
                    <span
                        aria-hidden="true"
                        className={blockStyles.splitHeaderThumbPlaceholder}
                    />
                )}
                <span className={blockStyles.splitHeaderName}>
                    {info && info.name ? info.name : ''}
                </span>
            </React.Fragment>
        );
    }
    renderSplitToggleIcon (splitMode) {
        if (splitMode === 'vertical') {
            return (
                <svg
                    aria-hidden="true"
                    className={blockStyles.splitToggleIcon}
                    fill="none"
                    viewBox="0 0 18 18"
                >
                    <rect
                        x="2.25"
                        y="2.75"
                        width="5.5"
                        height="12.5"
                        rx="1.5"
                        stroke="currentColor"
                        strokeWidth="1.4"
                    />
                    <rect
                        x="10.25"
                        y="2.75"
                        width="5.5"
                        height="12.5"
                        rx="1.5"
                        stroke="currentColor"
                        strokeWidth="1.4"
                    />
                </svg>
            );
        }
        if (splitMode === 'horizontal') {
            return (
                <svg
                    aria-hidden="true"
                    className={blockStyles.splitToggleIcon}
                    fill="none"
                    viewBox="0 0 18 18"
                >
                    <rect
                        x="2.25"
                        y="2.25"
                        width="13.5"
                        height="5.5"
                        rx="1.5"
                        stroke="currentColor"
                        strokeWidth="1.4"
                    />
                    <rect
                        x="2.25"
                        y="10.25"
                        width="13.5"
                        height="5.5"
                        rx="1.5"
                        stroke="currentColor"
                        strokeWidth="1.4"
                    />
                </svg>
            );
        }
        return (
            <svg
                aria-hidden="true"
                className={blockStyles.splitToggleIcon}
                fill="none"
                viewBox="0 0 18 18"
            >
                <rect
                    x="2.25"
                    y="2.25"
                    width="13.5"
                    height="13.5"
                    rx="2"
                    stroke="currentColor"
                    strokeWidth="1.4"
                />
                <path
                    d="M9 5.25V12.75"
                    stroke="currentColor"
                    strokeLinecap="round"
                    strokeWidth="1.4"
                />
            </svg>
        );
    }
    attachVM () {
        this.workspace.addChangeListener(this.panes.primary.listener);
        this.flyoutWorkspace = this.workspace
            .getFlyout()
            .getWorkspace();
        this.flyoutWorkspace.addChangeListener(this.props.vm.flyoutBlockListener);
        this.flyoutWorkspace.addChangeListener(this.props.vm.monitorBlockListener);
        this.props.vm.addListener('SCRIPT_GLOW_ON', this.onScriptGlowOn);
        this.props.vm.addListener('SCRIPT_GLOW_OFF', this.onScriptGlowOff);
        this.props.vm.addListener('BLOCK_GLOW_ON', this.onBlockGlowOn);
        this.props.vm.addListener('BLOCK_GLOW_OFF', this.onBlockGlowOff);
        this.props.vm.addListener('VISUAL_REPORT', this.onVisualReport);
        this.props.vm.addListener('workspaceUpdate', this.onWorkspaceUpdate);
        this.props.vm.addListener('targetsUpdate', this.onTargetsUpdate);
        this.props.vm.addListener('MONITORS_UPDATE', this.handleMonitorsUpdate);
        this.props.vm.addListener('EXTENSION_ADDED', this.handleExtensionAdded);
        this.props.vm.addListener('BLOCKSINFO_UPDATE', this.handleBlocksInfoUpdate);
        this.props.vm.runtime.on('GANDI_SCENES_UPDATE', this.handleGandiScenesUpdate);
        this.props.vm.addListener('PERIPHERAL_CONNECTED', this.handleStatusButtonUpdate);
        this.props.vm.addListener('PERIPHERAL_DISCONNECTED', this.handleStatusButtonUpdate);
        if (this.flyoutWorkspace) {
            // Ensure the flyout palette follows the selected pane's target.
            this.syncFlyoutTarget();
        }
    }
    detachVM () {
        if (this.panes && this.panes.primary && this.panes.primary.listener) {
            this.workspace.removeChangeListener(this.panes.primary.listener);
        }
        if (this.panes && this.panes.secondary && this.panes.secondary.workspace &&
            this.panes.secondary.listener) {
            try {
                this.panes.secondary.workspace.removeChangeListener(this.panes.secondary.listener);
            } catch (err) {
                // Workspace may already be disposed during teardown.
            }
        }
        this.props.vm.removeListener('SCRIPT_GLOW_ON', this.onScriptGlowOn);
        this.props.vm.removeListener('SCRIPT_GLOW_OFF', this.onScriptGlowOff);
        this.props.vm.removeListener('BLOCK_GLOW_ON', this.onBlockGlowOn);
        this.props.vm.removeListener('BLOCK_GLOW_OFF', this.onBlockGlowOff);
        this.props.vm.removeListener('VISUAL_REPORT', this.onVisualReport);
        this.props.vm.removeListener('workspaceUpdate', this.onWorkspaceUpdate);
        this.props.vm.removeListener('targetsUpdate', this.onTargetsUpdate);
        this.props.vm.removeListener('MONITORS_UPDATE', this.handleMonitorsUpdate);
        this.props.vm.removeListener('EXTENSION_ADDED', this.handleExtensionAdded);
        this.props.vm.removeListener('BLOCKSINFO_UPDATE', this.handleBlocksInfoUpdate);
        this.props.vm.runtime.removeListener('GANDI_SCENES_UPDATE', this.handleGandiScenesUpdate);
        this.props.vm.removeListener('PERIPHERAL_CONNECTED', this.handleStatusButtonUpdate);
        this.props.vm.removeListener('PERIPHERAL_DISCONNECTED', this.handleStatusButtonUpdate);
    }

    updateToolboxBlockValue (id, value) {
        this.withToolboxUpdates(() => {
            const block = this.workspace
                .getFlyout()
                .getWorkspace()
                .getBlockById(id);
            if (block) {
                block.inputList[0].fieldRow[0].setValue(value);
            }
        });
    }

    onTargetsUpdate () {
        if (this.props.vm.editingTarget && this.workspace.getFlyout()) {
            ['glide', 'move', 'set'].forEach(prefix => {
                this.updateToolboxBlockValue(`${prefix}x`, Math.round(this.props.vm.editingTarget.x).toString());
                this.updateToolboxBlockValue(`${prefix}y`, Math.round(this.props.vm.editingTarget.y).toString());
            });
        }
        if (!this.unmounted && this.state.splitMode !== 'none') {
            const vm = this.props.vm;
            const activeKey = this.state.activePane;
            const pane = this.panes && this.panes[activeKey];
            const editingId = vm.editingTarget && vm.editingTarget.id;
            if (pane && pane.workspace && pane.targetId && editingId && pane.targetId !== editingId) {
                // 用户点击了角色区的其他角色/背景板：把当前选中的积木区切到该角色。
                this.assignPaneTarget(activeKey, editingId, {select: true});
            }
            if (!this.unmounted) {
                this.setState({paneTargets: Object.assign({}, this.state.paneTargets)});
            }
        }
        this.scheduleDebugStatusUpdate();
    }
    onWorkspaceMetricsChange () {
        if (this._suppressViewEvents) return;
        this.scheduleDebugStatusUpdate();
        const activeKey = this.state.splitMode === 'none' ? 'primary' : this.state.activePane;
        const pane = this.panes && this.panes.primary;
        const target = this.props.vm.editingTarget;
        if (activeKey !== 'primary') {
            if (pane && pane.targetId && !pane.loading) {
                if (!this._paneViews.primary) this._paneViews.primary = {};
                this._paneViews.primary[pane.targetId] = {
                    scrollX: this.workspace.scrollX,
                    scrollY: this.workspace.scrollY,
                    scale: this.workspace.scale
                };
            }
            return;
        }
        if (target && target.id) {
            const view = {
                scrollX: this.workspace.scrollX,
                scrollY: this.workspace.scrollY,
                scale: this.workspace.scale
            };
            if (!this._paneViews.primary) this._paneViews.primary = {};
            this._paneViews.primary[target.id] = view;
            // Dispatch updateMetrics later, since onWorkspaceMetricsChange may be (very indirectly)
            // called from a reducer, i.e. when you create a custom procedure.
            this.scheduleMetricsUpdate(target.id, view);
        }
    }
    onSecondaryWorkspaceMetricsChange () {
        if (this._suppressViewEvents) return;
        this.scheduleDebugStatusUpdate();
        const pane = this.panes && this.panes.secondary;
        const ws = pane && pane.workspace;
        if (!pane || !ws || pane.loading) return;
        const view = {
            scrollX: ws.scrollX,
            scrollY: ws.scrollY,
            scale: ws.scale
        };
        if (pane.targetId) {
            if (!this._paneViews.secondary) this._paneViews.secondary = {};
            this._paneViews.secondary[pane.targetId] = view;
        }
        if (this.state.splitMode !== 'none' && this.state.activePane === 'secondary' &&
            this.props.vm.editingTarget && this.props.vm.editingTarget.id === pane.targetId) {
            this.scheduleMetricsUpdate(pane.targetId, view);
        }
    }
    forEachPaneWorkspace (fn) {
        if (this.workspace) fn(this.workspace, 'primary');
        if (this.panes && this.panes.secondary && this.panes.secondary.workspace) {
            fn(this.panes.secondary.workspace, 'secondary');
        }
    }
    getCanvasBlockForPane (ws, blockId) {
        if (!ws || !blockId || ws.isDisposed) return null;
        const block = ws.blockDB_ && ws.blockDB_[blockId];
        return block && block.workspace === ws ? block : null;
    }
    onScriptGlowOn (data) {
        if (!data || !data.id) return;
        this.forEachPaneWorkspace(ws => {
            if (!this.getCanvasBlockForPane(ws, data.id) || !ws.glowStack) return;
            try {
                ws.glowStack(data.id, true);
            } catch (err) {
                // 分割窗格显示不同角色时，正在运行的积木可能只存在于其中一个窗格。
            }
        });
    }
    onScriptGlowOff (data) {
        if (!data || !data.id) return;
        this.forEachPaneWorkspace(ws => {
            if (!this.getCanvasBlockForPane(ws, data.id) || !ws.glowStack) return;
            try {
                ws.glowStack(data.id, false);
            } catch (err) {
                // 积木可能已经被删除或重载，忽略过期的熄灭事件。
            }
        });
    }
    onBlockGlowOn (data) {
        if (!data || !data.id) return;
        this.forEachPaneWorkspace(ws => {
            if (!this.getCanvasBlockForPane(ws, data.id) || !ws.glowBlock) return;
            try {
                ws.glowBlock(data.id, true);
            } catch (err) {
                // 同上：只点亮实际包含该积木的窗格。
            }
        });
    }
    onBlockGlowOff (data) {
        if (!data || !data.id) return;
        this.forEachPaneWorkspace(ws => {
            if (!this.getCanvasBlockForPane(ws, data.id) || !ws.glowBlock) return;
            try {
                ws.glowBlock(data.id, false);
            } catch (err) {
                // ignore
            }
        });
    }
    onVisualReport (data) {
        if (!data || !data.id) return;
        const paneKey = this.state && this.state.splitMode !== 'none' &&
            this.state.activePane === 'secondary' ? 'secondary' : 'primary';
        const otherKey = paneKey === 'primary' ? 'secondary' : 'primary';
        const candidates = [];
        const activePane = this.panes && this.panes[paneKey];
        const otherPane = this.panes && this.panes[otherKey];
        if (activePane && activePane.workspace) candidates.push(activePane.workspace);
        if (otherPane && otherPane.workspace) candidates.push(otherPane.workspace);
        if (this.workspace && candidates.indexOf(this.workspace) === -1) candidates.push(this.workspace);
        for (let i = 0; i < candidates.length; i++) {
            const ws = candidates[i];
            if (!this.getCanvasBlockForPane(ws, data.id) || !ws.reportValue) continue;
            try {
                ws.reportValue(data.id, data.value);
            } catch (err) {
                // 只在实际包含该积木的窗格上显示报告值，避免对另一个角色抛出异常。
            }
            return;
        }
        // 在积木栏中直接点击报告积木（如变量、大小等）时，VISUAL_REPORT 的 id 指向
        // 主工作区共享 flyout 里的模板块，不在任何画布窗格的 blockDB_ 中。
        // 交回主工作区 reportValue，由 scratch-blocks 的 getBlockById 回退查找到 flyout。
        const flyout = this.workspace && typeof this.workspace.getFlyout === 'function' ?
            this.workspace.getFlyout() : null;
        const flyoutWorkspace = flyout && typeof flyout.getWorkspace === 'function' ?
            flyout.getWorkspace() : null;
        if (!flyoutWorkspace || !this.getCanvasBlockForPane(flyoutWorkspace, data.id)) return;
        if (!this.workspace || typeof this.workspace.reportValue !== 'function') return;
        try {
            this.workspace.reportValue(data.id, data.value);
        } catch (err) {
            // 积木栏模板已被重建/移除时忽略过期的报告事件。
        }
    }
    getToolboxXML () {
        // Use try/catch because this requires digging pretty deep into the VM
        // Code inside intentionally ignores several error situations (no stage, etc.)
        // Because they would get caught by this try/catch
        try {
            let {editingTarget: target, runtime} = this.props.vm;
            const stage = runtime.getTargetForStage();
            // 换载项目时（尤其 3D/.skye3d）VM 会短暂没有舞台。此时 toolbox 本来就
            // 没有可用的造型名，直接跳过；VM 就绪后 onWorkspaceUpdate 会再构建一次。
            if (!stage) return null;
            if (!target) target = stage; // If no editingTarget, use the stage

            const stageCostumes = stage.getCostumes();
            const targetCostumes = target.getCostumes();
            const targetSounds = target.getSounds();
            const rawBlocksXML = this.props.vm.runtime.getBlocksXML(target);
            let dynamicBlocksXML = rawBlocksXML;
            try {
                dynamicBlocksXML = injectExtensionCategoryTheme(rawBlocksXML, this.props.theme);
            } catch (themeError) {
                // 皮肤主题注入是纯装饰：失败就用原始 XML，不能让整个积木栏跟着挂掉。
                log.warn('扩展分类主题注入失败，回退原始积木 XML', themeError);
            }
            // 3D 角色没有 2D 造型，getCostumes() 可能是空数组；这里取不到名字就给空串，
            // 不能让 toolbox 整体构建失败，否则切到 3D 角色时积木栏会停留在上一个角色。
            const targetCostumeName = targetCostumes.length > 0 ?
                targetCostumes[targetCostumes.length - 1].name : '';
            const stageCostumeName = stageCostumes.length > 0 ?
                stageCostumes[stageCostumes.length - 1].name : '';
            return makeToolboxXML(false, target.isStage, target.id, dynamicBlocksXML,
                targetCostumeName,
                stageCostumeName,
                targetSounds.length > 0 ? targetSounds[targetSounds.length - 1].name : '',
                this.props.theme.getBlockColors(),
                '',
                is3dTarget(target, runtime)
            );
        } catch (err) {
            // 原版这里静默吞掉所有异常，导致积木栏构建失败时没有任何痕迹。
            // 保留返回 null 的兜底，但至少把错误打到控制台。
            log.error('构建积木栏失败', err);
            return null;
        }
    }
    onWorkspaceUpdate (data) {
        const vm = this.props.vm;
        const runtime = vm.runtime;
        const editing = vm.editingTarget ||
            (runtime && runtime.getTargetForStage ? runtime.getTargetForStage() : null);
        if (!editing || !this.panes) return;
        const split = this.state.splitMode !== 'none' &&
            this.panes.secondary && this.panes.secondary.workspace;
        const activeKey = split && this.state.activePane === 'secondary' ? 'secondary' : 'primary';
        const activePane = this.panes[activeKey] || this.panes.primary;
        if (!activePane || !activePane.workspace) return;

        const currentView = {
            scrollX: activePane.workspace.scrollX,
            scrollY: activePane.workspace.scrollY,
            scale: activePane.workspace.scale
        };
        if (activePane.targetId) {
            if (!this._paneViews[activeKey]) this._paneViews[activeKey] = {};
            if (this.getStoredPaneView(activeKey, activePane.targetId)) {
                const stored = this.getStoredPaneView(activeKey, activePane.targetId);
                this._paneViews[activeKey][activePane.targetId] = {
                    scrollX: stored.scrollX,
                    scrollY: stored.scrollY,
                    scale: stored.scale
                };
            } else {
                this._paneViews[activeKey][activePane.targetId] = currentView;
            }
        }

        let targetChanged = false;
        if (!split) {
            if (this.panes.primary.targetId !== editing.id) {
                targetChanged = true;
                this.panes.primary.targetId = editing.id;
            }
        } else if (activePane.targetId !== editing.id) {
            targetChanged = true;
            activePane.targetId = editing.id;
        }

        // When we change sprites, update the toolbox to have the new sprite's blocks
        const toolboxXML = this.getToolboxXML();
        if (toolboxXML) {
            this.props.updateToolboxState(toolboxXML);
        }

        const skipActive = this._skipNextWorkspaceReload;
        this._skipNextWorkspaceReload = false;

        if (skipActive) {
            const stored = this.getStoredPaneView(activeKey, editing.id);
            if (stored) {
                this.applyPaneView(activeKey, editing.id);
            } else {
                const view = this.getPaneCurrentView(activeKey);
                if (view) {
                    this._paneViews[activeKey][editing.id] = view;
                    this.scheduleMetricsUpdate(editing.id, view);
                }
            }
        } else if (data && data.xml) {
            this.loadPaneXML(activeKey, data.xml, {
                targetChanged: targetChanged,
                updateMetrics: true
            });
        }

        // 同一角色同时显示在两个窗格时，另一侧也要同步到最新积木内容。
        if (split && !skipActive && data && data.xml) {
            const otherKey = activeKey === 'primary' ? 'secondary' : 'primary';
            const otherPane = this.panes[otherKey];
            if (otherPane && otherPane.workspace && otherPane.targetId === editing.id) {
                this.loadPaneXML(otherKey, data.xml, {
                    targetChanged: false,
                    updateMetrics: otherKey === this.state.activePane
                });
            }
        }

        this.syncPaneTargetsState();
        this.notifyCodeFramesWorkspace(activeKey);
        if (split) {
            const otherKeyForFrames = activeKey === 'primary' ? 'secondary' : 'primary';
            if (this.panes[otherKeyForFrames] && this.panes[otherKeyForFrames].workspace) {
                this.notifyCodeFramesWorkspace(otherKeyForFrames);
            }
        }
        this.syncFlyoutTarget();
        this.scheduleDebugStatusUpdate();
    }
    handleMonitorsUpdate (monitors) {
        // Update the checkboxes of the relevant monitors.
        // TODO: What about monitors that have fields? See todo in scratch-vm blocks.js changeBlock:
        // https://github.com/LLK/scratch-vm/blob/2373f9483edaf705f11d62662f7bb2a57fbb5e28/src/engine/blocks.js#L569-L576
        const flyout = this.workspace.getFlyout();
        for (const monitor of monitors.values()) {
            const blockId = monitor.get('id');
            const isVisible = monitor.get('visible');
            flyout.setCheckboxState(blockId, isVisible);
            // We also need to update the isMonitored flag for this block on the VM, since it's used to determine
            // whether the checkbox is activated or not when the checkbox is re-displayed (e.g. local variables/blocks
            // when switching between sprites).
            const block = this.props.vm.runtime.monitorBlocks.getBlock(blockId);
            if (block) {
                block.isMonitored = isVisible;
            }
        }
    }
    handleExtensionAdded (categoryInfo) {
        const defineBlocks = blockInfoArray => {
            if (blockInfoArray && blockInfoArray.length > 0) {
                const staticBlocksJson = [];
                const dynamicBlocksInfo = [];
                blockInfoArray.forEach(blockInfo => {
                    if (blockInfo.info && blockInfo.info.isDynamic) {
                        dynamicBlocksInfo.push(blockInfo);
                    } else if (blockInfo.json) {
                        staticBlocksJson.push(injectExtensionBlockTheme(blockInfo.json, this.props.theme));
                    }
                    // otherwise it's a non-block entry such as '---'
                });

                this.ScratchBlocks.defineBlocksWithJsonArray(staticBlocksJson);
                dynamicBlocksInfo.forEach(blockInfo => {
                    // This is creating the block factory / constructor -- NOT a specific instance of the block.
                    // The factory should only know static info about the block: the category info and the opcode.
                    // Anything else will be picked up from the XML attached to the block instance.
                    const extendedOpcode = `${categoryInfo.id}_${blockInfo.info.opcode}`;
                    const blockDefinition = defineDynamicBlock(
                        this.ScratchBlocks,
                        categoryInfo,
                        blockInfo,
                        extendedOpcode,
                        this.props.theme
                    );
                    this.ScratchBlocks.Blocks[extendedOpcode] = blockDefinition;
                });
            }
        };

        // scratch-blocks implements a menu or custom field as a special kind of block ("shadow" block)
        // these actually define blocks and MUST run regardless of the UI state
        defineBlocks(
            Object.getOwnPropertyNames(categoryInfo.customFieldTypes)
                .map(fieldTypeName => categoryInfo.customFieldTypes[fieldTypeName].scratchBlocksDefinition));
        defineBlocks(categoryInfo.menus);
        defineBlocks(categoryInfo.blocks);

        if (categoryInfo && categoryInfo.id === 'gandiScene') {
            this._pendingSceneCategoryFocus = true;
        }

        // Update the toolbox with new blocks if possible
        const toolboxXML = this.getToolboxXML();
        if (toolboxXML) {
            this.props.updateToolboxState(toolboxXML);
        }
    }
    handleBlocksInfoUpdate (categoryInfo) {
        // @todo Later we should replace this to avoid all the warnings from redefining blocks.
        this.handleExtensionAdded(categoryInfo);
    }
    handleCategorySelected (categoryId) {
        const extension = extensionData.find(ext => ext.extensionId === categoryId);
        if (extension && extension.launchPeripheralConnectionFlow) {
            this.handleConnectionModalStart(categoryId);
        }

        this.withToolboxUpdates(() => {
            this.workspace.toolbox_.setSelectedCategoryById(categoryId);
        });
    }
    setBlocks (blocks) {
        this.blocks = blocks;
    }
    handlePromptStart (message, defaultValue, callback, optTitle, optVarType) {
        const p = {prompt: {callback, message, defaultValue}};
        p.prompt.title = optTitle ? optTitle :
            this.ScratchBlocks.Msg.VARIABLE_MODAL_TITLE;
        p.prompt.varType = typeof optVarType === 'string' ?
            optVarType : this.ScratchBlocks.SCALAR_VARIABLE_TYPE;
        p.prompt.showVariableOptions = // This flag means that we should show variable/list options about scope
            optVarType !== this.ScratchBlocks.BROADCAST_MESSAGE_VARIABLE_TYPE &&
            p.prompt.title !== this.ScratchBlocks.Msg.RENAME_VARIABLE_MODAL_TITLE &&
            p.prompt.title !== this.ScratchBlocks.Msg.RENAME_LIST_MODAL_TITLE;
        p.prompt.showCloudOption = (optVarType === this.ScratchBlocks.SCALAR_VARIABLE_TYPE) && this.props.canUseCloud;
        this.setState(p);
    }
    handleConnectionModalStart (extensionId) {
        this.props.onOpenConnectionModal(extensionId);
    }
    handleStatusButtonUpdate () {
        this.forEachPaneWorkspace(ws => {
            if (ws) this.ScratchBlocks.refreshStatusButtons(ws);
        });
    }
    handleOpenSoundRecorder () {
        this.props.onOpenSoundRecorder();
    }

    /*
     * Pass along information about proposed name and variable options (scope and isCloud)
     * and additional potentially conflicting variable names from the VM
     * to the variable validation prompt callback used in scratch-blocks.
     */
    handlePromptCallback (input, variableOptions) {
        this.state.prompt.callback(
            input,
            this.props.vm.runtime.getAllVarNamesOfType(this.state.prompt.varType),
            variableOptions);
        this.handlePromptClose();
    }
    handlePromptClose () {
        this.setState({prompt: null});
    }
    handleCustomProceduresClose (data) {
        this.props.onRequestCloseCustomProcedures(data);
        const ws = this.getActiveWorkspace();
        if (ws && ws.refreshToolboxSelection_) ws.refreshToolboxSelection_();
        if (ws && ws.toolbox_ && ws.toolbox_.scrollToCategoryById) {
            ws.toolbox_.scrollToCategoryById('myBlocks');
        }
        if (this.workspace && this.workspace.refreshToolboxSelection_) {
            this.workspace.refreshToolboxSelection_();
        }
        if (this.workspace && this.workspace.toolbox_ && this.workspace.toolbox_.scrollToCategoryById) {
            this.workspace.toolbox_.scrollToCategoryById('myBlocks');
        }
    }
    handleDrop (dragInfo) {
        fetch(dragInfo.payload.bodyUrl)
            .then(response => response.json())
            .then(payload => {
                // based on https://github.com/ScratchAddons/ScratchAddons/pull/7028
                const topBlock = findTopBlock(payload);
                if (topBlock) {
                    const metrics = this.props.workspaceMetrics.targets[this.props.vm.editingTarget.id];
                    if (metrics) {
                        const {x, y} = dragInfo.currentOffset;
                        const {left, right} = this.workspace.scrollbar.hScroll.outerSvg_.getBoundingClientRect();
                        const {top} = this.workspace.scrollbar.vScroll.outerSvg_.getBoundingClientRect();
                        topBlock.x = (
                            this.props.isRtl ? metrics.scrollX - x + right : -metrics.scrollX + x - left
                        ) / metrics.scale;
                        topBlock.y = (-metrics.scrollY - top + y) / metrics.scale;
                    }
                }
                return this.props.vm.shareBlocksToTarget(payload, this.props.vm.editingTarget.id);
            })
            .then(() => {
                this.props.vm.refreshWorkspace();
                this.updateToolbox(); // To show new variables/custom blocks
            });
    }
    handleEnableProcedureReturns () {
        const ws = this.getActiveWorkspace();
        if (ws && ws.enableProcedureReturns) ws.enableProcedureReturns();
        this.requestToolboxUpdate();
    }
    // SKY Mods 扩展库嵌入在独立窗口里，拿不到 Blocks 实例；安装/选中扩展与启用返回值积木通过 document 事件转交这里
    handleModsSelectCategory (event) {
        const categoryId = event && event.detail && event.detail.categoryId;
        if (categoryId) this.handleCategorySelected(categoryId);
    }
    handleModsEnableProcedureReturns () {
        this.handleEnableProcedureReturns();
    }
    render () {
        /* eslint-disable no-unused-vars */
        const {
            anyModalVisible,
            canUseCloud,
            customStageSize,
            customProceduresVisible,
            extensionLibraryVisible,
            options,
            stageSize,
            vm,
            isRtl,
            isVisible,
            assetDrag,
            activateBlocksTab,
            onActivateColorPicker,
            onOpenConnectionModal,
            onOpenSoundRecorder,
            onOpenCustomExtensionModal,
            reduxOnOpenCustomExtensionModal,
            updateToolboxState,
            onActivateCustomProcedures,
            onRequestCloseExtensionLibrary,
            onRequestCloseCustomProcedures,
            toolboxXML,
            updateMetrics: updateMetricsProp,
            useCatBlocks,
            workspaceMetrics,
            paletteHostRef,
            ...props
        } = this.props;
        /* eslint-enable no-unused-vars */
        const {splitMode, activePane, paneTargets, splitRatio, splitDragging} = this.state;
        const isSplit = splitMode !== 'none';
        const blocksStyle = Object.assign({}, props.style, {
            '--sky-split-ratio': String(splitRatio)
        });
        const primaryInfo = this.getPaneHeaderInfo(paneTargets && paneTargets.primary);
        const secondaryInfo = isSplit ? this.getPaneHeaderInfo(paneTargets && paneTargets.secondary) : null;
        return (
            <React.Fragment>
                <DroppableBlocks
                    {...props}
                    componentRef={this.setBlocks}
                    data-sky-active-pane={activePane}
                    data-sky-split={splitMode}
                    data-sky-split-dragging={splitDragging ? 'true' : undefined}
                    onDrop={this.handleDrop}
                    style={blocksStyle}
                >
                    <div
                        className={blockStyles.splitPane}
                        data-sky-pane="secondary"
                        ref={this.setSecondaryPane}
                    >
                        <div
                            className={blockStyles.splitPaneHost}
                            ref={this.setSecondaryHost}
                        />
                        {isSplit ? (
                            <div
                                className={classNames(blockStyles.splitHeader, blockStyles.splitHeaderSecondary, {
                                    [blockStyles.splitHeaderActive]: activePane === 'secondary'
                                })}
                                ref={this.setSecondaryHeader}
                            >
                                {this.renderPaneHeaderContent(secondaryInfo)}
                            </div>
                        ) : null}
                    </div>
                    {isSplit ? (
                        <React.Fragment>
                            <div
                                className={classNames(blockStyles.splitFrame, blockStyles.splitFramePrimary, {
                                    [blockStyles.splitFrameActive]: activePane === 'primary'
                                })}
                                ref={this.setPrimaryFrame}
                            />
                            <div
                                className={classNames(blockStyles.splitFrame, blockStyles.splitFrameSecondary, {
                                    [blockStyles.splitFrameActive]: activePane === 'secondary'
                                })}
                                ref={this.setSecondaryFrame}
                            />
                            <div
                                className={classNames(blockStyles.splitHeader, blockStyles.splitHeaderPrimary, {
                                    [blockStyles.splitHeaderActive]: activePane === 'primary'
                                })}
                                ref={this.setPrimaryHeader}
                            >
                                {this.renderPaneHeaderContent(primaryInfo)}
                            </div>
                            <div
                                aria-label="调整两个积木区的占比"
                                aria-orientation={splitMode === 'vertical' ? 'vertical' : 'horizontal'}
                                aria-valuemax={80}
                                aria-valuemin={20}
                                aria-valuenow={Math.round(splitRatio * 100)}
                                className={blockStyles.splitDivider}
                                data-sky-split-divider="true"
                                ref={this.setSplitDivider}
                                role="separator"
                                tabIndex={0}
                                title="拖动调整积木区占比，双击恢复 50%"
                                onDoubleClick={this.handleSplitDividerDoubleClick}
                                onKeyDown={this.handleSplitDividerKeyDown}
                                onMouseDown={this.handleStopPropagationMouseDown}
                                onPointerDown={this.handleSplitDividerPointerDown}
                            />
                        </React.Fragment>
                    ) : null}
                    {this.renderSpriteDropHint()}
                    <button
                        aria-label="分割积木区"
                        aria-pressed={isSplit}
                        className={classNames(blockStyles.splitToggle, {
                            [blockStyles.splitToggleActive]: isSplit
                        })}
                        data-sky-split-mode={splitMode}
                        data-sky-split-toggle="true"
                        title="分割积木区"
                        type="button"
                        onClick={this.handleSplitButtonClick}
                        onMouseDown={this.handleStopPropagationMouseDown}
                    >
                        {this.renderSplitToggleIcon(splitMode)}
                    </button>
                </DroppableBlocks>
                {this.state.prompt ? (
                    <Prompt
                        defaultValue={this.state.prompt.defaultValue}
                        isStage={vm.runtime.getEditingTarget().isStage}
                        showListMessage={this.state.prompt.varType === this.ScratchBlocks.LIST_VARIABLE_TYPE}
                        label={this.state.prompt.message}
                        showCloudOption={this.state.prompt.showCloudOption}
                        showVariableOptions={this.state.prompt.showVariableOptions}
                        title={this.state.prompt.title}
                        vm={vm}
                        onCancel={this.handlePromptClose}
                        onOk={this.handlePromptCallback}
                    />
                ) : null}
                {extensionLibraryVisible ? (
                    <ExtensionLibrary
                        vm={vm}
                        onCategorySelected={this.handleCategorySelected}
                        onEnableProcedureReturns={this.handleEnableProcedureReturns}
                        onRequestClose={onRequestCloseExtensionLibrary}
                        onOpenCustomExtensionModal={onOpenCustomExtensionModal || reduxOnOpenCustomExtensionModal}
                    />
                ) : null}
                {customProceduresVisible ? (
                    <CustomProcedures
                        options={{
                            media: options.media
                        }}
                        onRequestClose={this.handleCustomProceduresClose}
                    />
                ) : null}
            </React.Fragment>
        );
    }
}

Blocks.propTypes = {
    intl: intlShape,
    activateBlocksTab: PropTypes.func,
    assetDrag: PropTypes.shape({
        dragging: PropTypes.bool,
        dragType: PropTypes.string,
        payload: PropTypes.any,
        currentOffset: PropTypes.shape({
            x: PropTypes.number,
            y: PropTypes.number
        })
    }),
    anyModalVisible: PropTypes.bool,
    canUseCloud: PropTypes.bool,
    customStageSize: PropTypes.shape({
        width: PropTypes.number,
        height: PropTypes.number
    }),
    customProceduresVisible: PropTypes.bool,
    extensionLibraryVisible: PropTypes.bool,
    isRtl: PropTypes.bool,
    isVisible: PropTypes.bool,
    locale: PropTypes.string.isRequired,
    messages: PropTypes.objectOf(PropTypes.string),
    onActivateColorPicker: PropTypes.func,
    onActivateCustomProcedures: PropTypes.func,
    onOpenConnectionModal: PropTypes.func,
    onOpenSoundRecorder: PropTypes.func,
    onOpenCustomExtensionModal: PropTypes.func,
    reduxOnOpenCustomExtensionModal: PropTypes.func,
    onRequestCloseCustomProcedures: PropTypes.func,
    onRequestCloseExtensionLibrary: PropTypes.func,
    options: PropTypes.shape({
        media: PropTypes.string,
        zoom: PropTypes.shape({
            controls: PropTypes.bool,
            wheel: PropTypes.bool,
            startScale: PropTypes.number
        }),
        comments: PropTypes.bool,
        collapse: PropTypes.bool
    }),
    stageSize: PropTypes.oneOf(Object.keys(STAGE_DISPLAY_SIZES)).isRequired,
    paletteHostRef: PropTypes.shape({current: PropTypes.any}),
    theme: PropTypes.instanceOf(Theme),
    toolboxXML: PropTypes.string,
    updateMetrics: PropTypes.func,
    updateToolboxState: PropTypes.func,
    useCatBlocks: PropTypes.bool,
    vm: PropTypes.instanceOf(VM).isRequired,
    workspaceMetrics: PropTypes.shape({
        targets: PropTypes.objectOf(PropTypes.object)
    })
};

Blocks.defaultOptions = {
    zoom: {
        controls: true,
        wheel: true,
        startScale: BLOCKS_DEFAULT_SCALE
    },
    grid: {
        spacing: 40,
        length: 2,
        colour: '#ddd'
    },
    comments: true,
    collapse: false,
    sounds: false
};

Blocks.defaultProps = {
    isVisible: true,
    options: Blocks.defaultOptions,
    theme: Theme.light
};

const mapStateToProps = state => ({
    anyModalVisible: (
        Object.keys(state.scratchGui.modals).some(key => state.scratchGui.modals[key]) ||
        state.scratchGui.mode.isFullScreen
    ),
    assetDrag: state.scratchGui.assetDrag,
    customStageSize: state.scratchGui.customStageSize,
    extensionLibraryVisible: state.scratchGui.modals.extensionLibrary,
    isRtl: state.locales.isRtl,
    locale: state.locales.locale,
    messages: state.locales.messages,
    toolboxXML: state.scratchGui.toolbox.toolboxXML,
    customProceduresVisible: state.scratchGui.customProcedures.active,
    workspaceMetrics: state.scratchGui.workspaceMetrics,
    useCatBlocks: isTimeTravel2020(state)
});

const mapDispatchToProps = dispatch => ({
    activateBlocksTab: () => dispatch(activateTab(BLOCKS_TAB_INDEX)),
    onActivateColorPicker: callback => dispatch(activateColorPicker(callback)),
    onActivateCustomProcedures: (data, callback) => dispatch(activateCustomProcedures(data, callback)),
    onOpenConnectionModal: id => {
        dispatch(setConnectionModalExtensionId(id));
        dispatch(openConnectionModal());
    },
    onOpenSoundRecorder: () => {
        // 切到「声音」标签页（SKYEditor 主题下该面板是 Gandi3 音乐编辑器，不弹窗）。
        dispatch(activateTab(SOUNDS_TAB_INDEX));
        dispatch(openSoundRecorder());
    },
    reduxOnOpenCustomExtensionModal: () => dispatch(openCustomExtensionModal()),
    onRequestCloseExtensionLibrary: () => {
        dispatch(closeExtensionLibrary());
    },
    onRequestCloseCustomProcedures: data => {
        dispatch(deactivateCustomProcedures(data));
    },
    updateToolboxState: toolboxXML => {
        dispatch(updateToolbox(toolboxXML));
    },
    updateMetrics: metrics => {
        dispatch(updateMetrics(metrics));
    }
});

export default injectIntl(errorBoundaryHOC('Blocks')(
    connect(
        mapStateToProps,
        mapDispatchToProps
    )(LoadScratchBlocksHOC(Blocks))
));
