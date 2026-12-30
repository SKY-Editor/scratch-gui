import classNames from 'classnames';
import {Trash2} from 'lucide-react';
import omit from 'lodash.omit';
import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {defineMessages, FormattedMessage, injectIntl, intlShape} from 'react-intl';
import {connect} from 'react-redux';
import MediaQuery from 'react-responsive';
import {Tab, Tabs, TabList, TabPanel} from 'react-tabs';
import tabStyles from 'react-tabs/style/react-tabs.css';
import VM from 'scratch-vm';

// 积木编辑器依赖 scratch-blocks。性能优化曾把这里改成 React.lazy 并在首页跳过挂载，
// 结果 Blockly 没在启动阶段建立全局工作区，插件、舞台和部分命令拿不到运行环境。
// 现在恢复为静态接入：首页启动可以慢一点，但进入项目时编辑器必须完整可用。
import EditorLayout from '../editor-layout/editor-layout.jsx';
import {LAYOUT_MODES} from '../editor-layout/layout-model';
import Blocks from '../../containers/blocks.jsx';
import CostumeTab from '../../containers/costume-tab.jsx';
import TargetPane from '../../containers/target-pane.jsx';
import SoundTab from '../../containers/sound-tab.jsx';
import StageWrapper from '../../containers/stage-wrapper.jsx';
import Loader from '../loader/loader.jsx';
import Box from '../box/box.jsx';
import MenuBar from '../menu-bar/menu-bar.jsx';
// bilup 主题专属：官方 Bilup 完整布局（镜像自克隆源 E:\秦始皇计划\第三方编辑器临时存放文件\Bilup\scratch-gui）
// Bilup 布局依赖 Monaco 等大模块，只在用户真正切到 bilup 主题时加载，
// 避免 SKYEditor 首页为未使用的主题解析数 MB 代码。
const BilupGUI = React.lazy(() => import('../../bilup-ui/components/gui/gui.jsx'));
import MusicPlayerWindow from '../music-player/music-player-window.jsx';
import SkySpotlightSearch from './sky-spotlight-search.jsx';
import SkyRunDialog, {SKY_RUN_WINDOW_ID} from './sky-run-dialog.jsx';
import SkyAiWindow from './sky-ai-window.jsx';
import SkyAgentControlBridge from './sky-agent-control-bridge.jsx';
// SKY Mods：扩展 / 插件 / 素材库三合一窗口，由竖向标签栏入口或原本的插件、扩展、素材入口打开
import SkyModsWindow from '../../Theme/sky-editor/components/mods-window/mods-window.jsx';
// SKYEditor：项目难度分享卡窗口（Dr.Scratch 七维评估 + 复制/下载分享卡）
import SkyDifficultyWindow from '../../Theme/sky-editor/components/difficulty-window/difficulty-window.jsx';
// SKYEditor：SKYEditor扩展制作器独立窗口（扩展库侧栏「制作扩展」按钮打开）
import SkyExtensionsEditorWindow
    from '../../Theme/sky-editor/components/extensions-editor-window/extensions-editor-window.jsx';
// SKYEditor：创客次元（forum.ctspace.xyz）云盘窗口
import SkyCtspaceWindow from '../../Theme/sky-editor/components/ctspace-window/ctspace-window.jsx';
// SKYEditor：终端窗口（浏览器虚拟工作区，xterm 引擎按需加载）
import SkyTerminalWindow from '../../Theme/sky-editor/components/terminal-window/terminal-window.jsx';
// SKYEditor：Gandi3 MIDI 音乐编辑器（SKYEditor 主题下「声音」标签页的面板内容）
import SkyMusicEditorEmbed from '../sound-editor/sky-music-editor-embed.jsx';
// SKYEditor：项目标签栏（菜单栏下方，一个标签页 = 一个作品）
import ProjectTabs from '../../containers/project-tabs.jsx';
// SKYEditor：底部调试状态栏（坐标 / 积木区缩放 / 积木数 / 角色 / FPS / 运行状态）
import SkyStatusBar from '../../containers/sky-status-bar.jsx';
// SKYEditor：真正的独立首页（不再作为编辑器上的 fixed 覆盖层）
import HomePage from '../home-page/home-page.jsx';
import {
    requestNewProjectDialog,
    requestOpenProjectFile
} from '../../lib/project-tabs-events.js';
import SkyAddonWindowHost from './sky-addon-window-host.jsx';
import SkyFolderDialogHost from './sky-folder-dialog-host.jsx';
import SkyWindowSwitcher from './sky-window-switcher.jsx';
import SkyWindowHoverPreview, {
    SKY_WINDOW_PREVIEW_CLOSE_EVENT,
    SKY_WINDOW_PREVIEW_TOGGLE_EVENT
} from './sky-window-preview.jsx';
import SkyDockHoverLabel from './sky-dock-hover-label.jsx';
import SkyDockContextMenu from './sky-dock-context-menu.jsx';
import SkyDock from '../sky-dock/sky-dock.jsx';
import SkyTrashClearDialog from './sky-trash-clear-dialog.jsx';
// SKYEditor：右下角浮条通知（移植自 Bilup 的 notification-manager / NotificationsProvider）
import SkyNotificationHost from '../sky-notification/sky-notification-host.jsx';
import {
    getSkyWindows,
    openSkyWindow,
    SKY_DEFAULT_WINDOW_ICON,
    subscribeSkyWindows
} from '../../lib/sky-window-registry.js';
import {SKY_MODS_OPEN_EVENT, openSkyMods} from '../../lib/sky-mods.js';
import {
    getPinnedSkyWindows,
    isSkyWindowPinned,
    pinSkyWindow,
    subscribePinnedSkyWindows,
    unpinSkyWindow
} from '../../lib/sky-dock-pins.js';
// SKYEditor：项目文件管理窗口（竖向侧边栏「文件管理」入口 + SKY Agent「工作区文件」共用）
import ProjectFsWindow from './project-fs/project-fs-window.jsx';
import {
    applyProjectFsAssetDrop,
    hasTransferType,
    readAssetDragData
} from './project-fs/project-fs-dnd.js';
import {
    applyCloudAssetDrop,
    hasCloudTransferType,
    readCloudDragData
} from '../../lib/cloud-asset-dnd.js';
import {getProjectFsNodeId} from './project-fs/project-fs-tree.js';
import notificationCenter from '../../lib/sky-notification-center.js';
// SKYEditor：文件管理「编辑代码」窗口（SVG 源码编辑）
import ProjectFsCode from './project-fs/project-fs-code.jsx';
// SKYEditor：项目回收站（左侧竖向标签栏最下方入口 + 独立窗口）
import ProjectTrashWindow from './project-trash/project-trash-window.jsx';
import {
    clearProjectTrash,
    getProjectTrashCount,
    installProjectTrash,
    subscribeProjectTrash
} from '../../lib/project-trash';
import {
    getOpenProjects,
    requestActivateOpenProject,
    subscribeOpenProjects
} from '../../lib/sky-open-projects.js';
import {
    requestSkyWindowMinimize,
    requestSkyWindowRestore,
    SKY_WINDOW_STATE_CLOSED,
    SKY_WINDOW_STATE_EVENT,
    SKY_WINDOW_STATE_MINIMIZED,
    SKY_WINDOW_STATE_OPEN
} from '../../lib/sky-window-state-events.js';
import CostumeLibrary from '../../containers/costume-library.jsx';
import BackdropLibrary from '../../containers/backdrop-library.jsx';
// SKYEditor：录音弹窗（SKYEditor 主题下声音页换成音乐编辑器窗口后，由 GUI 根级托管）
import RecordModal from '../../containers/record-modal.jsx';
import Watermark from '../../containers/watermark.jsx';

import Backpack from '../../containers/backpack.jsx';
import BrowserModal from '../browser-modal/browser-modal.jsx';
import TipsLibrary from '../../containers/tips-library.jsx';
import Cards from '../../containers/cards.jsx';
import Alerts from '../../containers/alerts.jsx';
import DragLayer from '../../containers/drag-layer.jsx';
import ConnectionModal from '../../containers/connection-modal.jsx';
import TelemetryModal from '../telemetry-modal/telemetry-modal.jsx';
import TWUsernameModal from '../../containers/tw-username-modal.jsx';
import TWSettingsModal from '../../containers/tw-settings-modal.jsx';
import TWSecurityManager from '../../containers/tw-security-manager.jsx';
import TWCustomExtensionModal from '../../containers/tw-custom-extension-modal.jsx';
import TWRestorePointManager from '../../containers/tw-restore-point-manager.jsx';
import TWFontsModal from '../../containers/tw-fonts-modal.jsx';
import TWUnknownPlatformModal from '../../containers/tw-unknown-platform-modal.jsx';
import TWInvalidProjectModal from '../../containers/tw-invalid-project-modal.jsx';
// SKYEditor：统一账号登录窗口宿主（accounts.requireLogin 的 UI 出口）
import AccountLoginHost from '../account/account-login-host.jsx';

import {STAGE_SIZE_MODES, FIXED_WIDTH, UNCONSTRAINED_NON_STAGE_WIDTH} from '../../lib/layout-constants';
import {resolveStageSize} from '../../lib/screen-utils';
import {Theme} from '../../lib/themes';
import {PROJECT_CODE_TAB_INDEX} from '../../reducers/editor-tab';
import ProjectCodeView from './project-code/project-code-view.jsx';

import {isRendererSupported, isBrowserSupported} from '../../lib/tw-environment-support-prober';

import styles from './gui.css';
import addExtensionIcon from './icon--extensions.svg';
import codeIcon from '!../../lib/tw-recolor/build!./icon--code.svg';
import costumesIcon from '!../../lib/tw-recolor/build!./icon--costumes.svg';
import soundsIcon from '!../../lib/tw-recolor/build!./icon--sounds.svg';
import variablesIcon from '!../../lib/tw-recolor/build!./icon--variables.svg';
import searchIcon from '../action-menu/icon--search.svg';
import skyAiIcon from './icon--sky-ai.svg';
import skyModsIcon from './icon--sky-mods.svg';
import skyCloudIcon from './icon--sky-cloud.svg';
import skyFilesIcon from './icon--sky-files.svg';
import skyCodeIcon from './icon--sky-code.svg';
import skyTerminalIcon from './icon--sky-terminal.svg';
import skyTrashIcon from './icon--sky-trash.svg';
import skyDifficultyIcon from '../../Theme/sky-editor/components/difficulty-window/difficulty-icon.svg';
import {applyCustomFontFromStorage} from '../../lib/custom-font.js';

// SKYEditor 自定义字体：启动时从 IndexedDB 恢复用户上传的字体并应用为编辑器界面字体。
applyCustomFontFromStorage();

const messages = defineMessages({
    addExtension: {
        id: 'gui.gui.addExtension',
        description: 'Button to add an extension in the target pane',
        defaultMessage: 'Add Extension'
    }
});

const getFullscreenBackgroundColor = () => {
    const params = new URLSearchParams(location.search);
    if (params.has('fullscreen-background')) {
        return params.get('fullscreen-background');
    }
    if (window.matchMedia('(prefers-color-scheme: dark)').matches) {
        return '#111';
    }
    return 'white';
};

const fullscreenBackgroundColor = getFullscreenBackgroundColor();

// 左侧竖向标签栏里「打开窗口」的入口与窗口实例的对应关系。
// 这些 id 必须与对应窗口 ThemedWindow 的 id/windowId 完全一致：
//   ProjectFsWindow → project-fs；SkyAiWindow → sky-agent；
//   SkyModsWindow → skyModsWindow；SkyCtspaceWindow → skyCtspaceWindow；
//   SkyTerminalWindow → skyTerminalWindow；ProjectTrashWindow → project-trash。
// 页面型标签（代码/造型/声音/变量）不在这里，继续使用 react-tabs 的
// is-selected 蓝色底样式，不显示窗口状态竖条。
// （「声音」是内容型标签：面板内容在 SKYEditor 主题下整体替换为 Gandi3 音乐编辑器，不弹窗。）
const SKY_WINDOW_TAB_IDS = {
    files: 'project-fs',
    ai: 'sky-agent',
    mods: 'skyModsWindow',
    cloud: 'skyCtspaceWindow',
    terminal: 'skyTerminalWindow',
    trash: 'project-trash',
    difficulty: 'skyDifficultyWindow'
};

// 左侧栏已经有固定入口的窗口不再重复生成动态图标。
const SKY_FIXED_WINDOW_TAB_ID_SET = new Set(Object.values(SKY_WINDOW_TAB_IDS));

// 不允许「固定到 Dock 栏」的窗口：账号授权 / 登录窗口是流程性窗口，
// 由账号状态驱动开关，固定下来没有意义（关闭后也无法凭图标重新唤起）。
// 右键菜单对它们只保留「窗口名」和「关闭窗口」两项。
const SKY_UNPINNABLE_WINDOW_ID_SET = new Set([
    'skyPointereLoginWindow',
    'skyCtspaceLoginWindow'
]);

// 固定入口没有窗口实例（窗口已关闭）时，Dock 右键菜单仍需显示图标和名称。
const SKY_FIXED_WINDOW_META = {
    [SKY_WINDOW_TAB_IDS.files]: {icon: skyFilesIcon, title: '文件管理'},
    [SKY_WINDOW_TAB_IDS.ai]: {icon: skyAiIcon, title: 'SKY Agent'},
    [SKY_WINDOW_TAB_IDS.mods]: {icon: skyModsIcon, title: 'SKY Mods'},
    [SKY_WINDOW_TAB_IDS.cloud]: {icon: skyCloudIcon, title: '指向云盘'},
    [SKY_WINDOW_TAB_IDS.terminal]: {icon: skyTerminalIcon, title: '终端'},
    [SKY_WINDOW_TAB_IDS.trash]: {icon: skyTrashIcon, title: '回收站'},
    [SKY_WINDOW_TAB_IDS.difficulty]: {icon: skyDifficultyIcon, title: '项目难度'}
};

const GUIComponent = props => {
    const [skySearchOpen, setSkySearchOpen] = useState(false);
    // SKYEditor：SKY Agent 窗口开关（点击侧边栏「AI」标签打开；再次点击最小化；关闭走标题栏关闭按钮）
    const [aiWindowOpen, setAiWindowOpen] = useState(false);
    // SKYEditor：SKY Mods 窗口开关（竖向标签栏入口 + 原插件/扩展/素材入口统一打开这里）
    const [modsWindowOpen, setModsWindowOpen] = useState(false);
    // 每次由外部入口唤起时带上目标页签（及素材类型），对象身份变化即触发窗口切页
    const [modsWindowRequest, setModsWindowRequest] = useState(null);
    // SKYEditor：Gandi3 音乐编辑器是否已挂载（「声音」标签页首次选中时挂载，
    // 之后切到代码/造型再切回来不重新加载 iframe，工程与播放状态保留）。
    const [musicEditorMounted, setMusicEditorMounted] = useState(false);
    // SKYEditor：左侧 Dock「代码」标签页是否已挂载（首次选中时挂载，之后保持挂载，
    // 切到其他标签再切回不会丢失未保存的代码草稿；是否刷新仍由 active 控制）。
    const [projectCodeMounted, setProjectCodeMounted] = useState(false);
    // SKYEditor：SKYEditor扩展制作器窗口开关（扩展库侧栏「制作扩展」按钮派发事件打开；
    // 没有固定侧栏入口，窗口打开期间由窗口登记表在 Dock 生成动态图标）
    const [extensionsEditorOpen, setExtensionsEditorOpen] = useState(false);
    // SKYEditor：项目难度分享卡窗口开关（Dr.Scratch 七维评估）
    const [difficultyWindowOpen, setDifficultyWindowOpen] = useState(false);
    // SKYEditor：创客次元云盘窗口开关（竖向标签栏入口；直链长期有效，适合放作品素材）
    const [ctspaceWindowOpen, setCtspaceWindowOpen] = useState(false);
    // SKYEditor：终端窗口开关。终端引擎（xterm / just-bash）在窗口内按需加载，
    // 这里只维护窗口生命周期，避免把几 MB 的浏览器 shell 拖进初始包。
    const [terminalWindowOpen, setTerminalWindowOpen] = useState(false);
    // SKYEditor：「运行」窗口。没有 Dock 入口，只通过 Alt+R 打开；
    // runDialogFocusRequest 每次唤起递增，用于已打开时也把焦点交回输入框。
    const [runDialogOpen, setRunDialogOpen] = useState(false);
    const [runDialogFocusRequest, setRunDialogFocusRequest] = useState(0);
    // SKYEditor：项目文件管理窗口（竖向侧边栏「文件管理」打开；SKY Agent 的
    // 「工作区文件」也复用同一状态，避免出现两扇重复窗口）。
    const [projectFsOpen, setProjectFsOpen] = useState(false);
    // 搜索弹窗定位到某个项目文件：交给文件管理器导航并选中
    const [projectFsReveal, setProjectFsReveal] = useState(null);
    // 文件管理器打开时定位的分类（如底部背包栏「在窗口中打开」→ 背包）
    const [projectFsSectionRequest, setProjectFsSectionRequest] = useState(null);
    // 文件管理「编辑图片」时，请求造型/声音页选中对应资源。
    // 注意：右键「在文件管理器中打开」不再使用这个请求，避免同时切换编辑器页面。
    // token 保证连续编辑同一个资源也会重新应用选中，而不是被去重忽略。
    const [assetFocusRequest, setAssetFocusRequest] = useState(null);
    const assetFocusRequestSeqRef = useRef(0);
    // 文件管理「编辑模型 / 编辑贴图」→ 3D 画室选中对应资产并切到对象/材质页。
    const [sky3dFocusRequest, setSky3dFocusRequest] = useState(null);
    const sky3dFocusRequestSeqRef = useRef(0);
    // SKYEditor：文件管理里「编辑代码」打开的源码窗口
    const [projectFsCode, setProjectFsCode] = useState(null);
    // SKYEditor：项目回收站窗口。删除动作由 lib/project-trash.js 统一接管，
    // 这里只负责入口开关与标签栏上的数量角标。
    const [trashWindowOpen, setTrashWindowOpen] = useState(false);
    const [trashCount, setTrashCount] = useState(() => getProjectTrashCount());
    // 回收站右键菜单复用 Dock 通用窗口菜单；这里只保留清空确认弹窗状态。
    const [trashClearDialog, setTrashClearDialog] = useState(null);
    // 左侧窗口型标签的竖条状态由 Win11Window 广播，只驱动入口的竖条，
    // 不改变页面标签的 is-selected 样式。固定图标直接改 data-window-state，
    // 动态图标才需要进 React state（见下方订阅）。
    // 与窗口状态表同步的即时表：快速连点时 React state 还没提交，
    // 点击逻辑必须读 ref，否则会按上一帧的 open/minimized 重复派发同方向事件。
    // 固定 Dock 图标的 windowState 只是 data-* 视觉属性，直接改 DOM，
    // 不再为了一个图标状态重渲染整个编辑器 GUI（这是连点卡顿的主因）。
    const windowTabStatesRef = useRef({});
    const updateWindowTabState = useCallback((windowId, state) => {
        if (!windowId) return;
        const previous = windowTabStatesRef.current;
        if (previous[windowId] === state) return;
        windowTabStatesRef.current = {...previous, [windowId]: state};
        if (typeof document === 'undefined') return;
        document.querySelectorAll('[data-window-id]').forEach(node => {
            if (node.getAttribute('data-window-id') === windowId) {
                node.setAttribute('data-window-state', state);
            }
        });
    }, []);
    // SKYEditor：扩展库侧栏「制作扩展」按钮通过 document 事件请求打开扩展制作器窗口。
    // 用 document 而非 window，和本文件其他「sky-*」自定义事件（如 sky-open-settings）保持一致。
    useEffect(() => {
        const handleOpenExtensionsEditor = () => setExtensionsEditorOpen(true);
        document.addEventListener('sky-editor-open-extensions-editor', handleOpenExtensionsEditor);
        return () => {
            document.removeEventListener('sky-editor-open-extensions-editor', handleOpenExtensionsEditor);
        };
    }, []);
    // SKYEditor：原顶栏「插件」、扩展按钮、添加角色/造型/背景/声音入口统一请求打开 SKY Mods。
    // 已打开时由 openSkyWindow 恢复最小化并置顶；请求对象变化让窗口切到目标页签。
    useEffect(() => {
        const handleOpenMods = event => {
            const detail = (event && event.detail) || {};
            setModsWindowRequest({...detail, token: Date.now()});
            openSkyWindow(SKY_WINDOW_TAB_IDS.mods, () => setModsWindowOpen(true));
        };
        document.addEventListener(SKY_MODS_OPEN_EVENT, handleOpenMods);
        return () => {
            document.removeEventListener(SKY_MODS_OPEN_EVENT, handleOpenMods);
        };
    }, []);
    // 首页激活时编辑器只被遮罩盖住而不卸载；若键盘 Tab 进入被盖住的编辑器区域，
    // 把焦点送回首页的第一个可聚焦控件，避免操作到看不见的编辑器。
    useEffect(() => {
        const handleHomeFocusGuard = event => {
            const target = event.target;
            if (!target || !target.closest) return;
            if (!document.querySelector('[data-sky-home-page]')) return;
            if (!target.closest(`.${styles.flexWrapper}`)) return;
            const home = document.querySelector('[data-sky-home-page]');
            const firstFocusable = home && home.querySelector(
                'button, [role="button"], a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
            );
            if (firstFocusable) {
                firstFocusable.focus();
            } else if (target.blur) {
                target.blur();
            }
        };
        document.addEventListener('focusin', handleHomeFocusGuard, true);
        return () => document.removeEventListener('focusin', handleHomeFocusGuard, true);
    }, []);
    // 所有已打开窗口的登记表。固定入口（文件/AI/Mods/云盘/回收站）已有标签，
    // 这里只把没有固定入口的窗口渲染成左侧栏的动态图标。
    const [skyWindowEntries, setSkyWindowEntries] = useState(() => getSkyWindows());
    const skyWindowEntriesRef = useRef(skyWindowEntries);
    // Alt+D 的「全部最小化」会话态：只有上一轮由 Alt+D 把当前这批可最小化
    // 窗口全部收起，且之后没有窗口新开或手动恢复时，下一次才允许恢复。
    // 关闭窗口只减少这一批里的成员，不打断剩余窗口的恢复。
    const altDAllMinimizedRef = useRef(false);
    // 用于识别窗口登记表里的状态变化，防止用户手动恢复/新开窗口后
    // Alt+D 仍把旧的一批最小化窗口恢复出来。
    const previousSkyWindowStatesRef = useRef(new Map());
    const hasSkyWindowStateBaselineRef = useRef(false);
    const dynamicWindowSignatureRef = useRef('');
    // Dock 右键「固定到 Dock 栏」的窗口元数据；关闭时窗口收进 Dock，图标保留。
    // 一次性授权 / 登录窗口（PointerE、创客次元）不支持固定，这里顺带把历史遗留的
    // 固定记录滤掉，避免关掉窗口后 Dock 里留下一个既不能重新唤起、也没有
    // 「取消固定」入口的僵尸图标。
    const [skyDockPins, setSkyDockPins] = useState(() => getPinnedSkyWindows()
        .filter(pin => !SKY_UNPINNABLE_WINDOW_ID_SET.has(pin.id)));
    // Dock 右键菜单：{x, y, windowId, title, pinned, canPin, canClose}。
    const [skyDockMenu, setSkyDockMenu] = useState(null);
    // 首页「最近项目」直接订阅标签栏广播的打开列表；首页本身不再由 ProjectTabs
    // 叠加渲染，而是作为 GUI 主内容区的独立页面渲染。
    // 只在首页激活时订阅：编辑器里改标题/脏标记也会广播，不能让整个 GUI
    // 跟着每个字符重渲染。
    const [openProjects, setOpenProjects] = useState(() => getOpenProjects());
    const openProjectsSignatureRef = useRef('');

    useEffect(() => {
        const page = props.activePage;
        if (page !== 'home') return () => {};
        const applyOpenProjects = next => {
            const signature = [
                next.activeProjectId || '',
                next.busy ? '1' : '0',
                next.projects.map(project => [
                    project.id,
                    project.title,
                    project.dirty ? '1' : '0'
                ].join('\u0001')).join('\u0002')
            ].join('\u0003');
            if (signature === openProjectsSignatureRef.current) return;
            openProjectsSignatureRef.current = signature;
            setOpenProjects(next);
        };
        setOpenProjects(getOpenProjects());
        return subscribeOpenProjects(applyOpenProjects);
    }, [props.activePage]);

    useEffect(() => subscribeSkyWindows(list => {
        skyWindowEntriesRef.current = list;

        // 维护 Alt+D 的「这批窗口仍由快捷键收着」判定：
        // - 窗口最小化（open -> minimized）是 Alt+D 自己产生的正常过渡，不清标记；
        // - 新登记窗口、最小化/关闭后重新变 open、其它可见状态变化，都视为用户
        //   改变了窗口集合或可见状态，下一次 Alt+D 必须重新最小化全部；
        // - 关闭窗口只减少这一批里的成员，不打断对其余窗口的恢复。
        const previousStates = previousSkyWindowStatesRef.current;
        if (!hasSkyWindowStateBaselineRef.current) {
            hasSkyWindowStateBaselineRef.current = true;
            previousSkyWindowStatesRef.current = new Map(
                list.map(entry => [entry.id, entry.state])
            );
        } else {
            const nextStates = new Map();
            let invalidated = false;
            list.forEach(entry => {
                nextStates.set(entry.id, entry.state);
                const previousState = previousStates.get(entry.id);
                if (previousState === undefined) {
                    // 新登记/重新打开的窗口；只登记但处于 closed 的不算新窗口。
                    if (entry.state !== SKY_WINDOW_STATE_CLOSED) invalidated = true;
                } else if (previousState !== entry.state) {
                    const minimizedByShortcut =
                        previousState === SKY_WINDOW_STATE_OPEN &&
                        entry.state === SKY_WINDOW_STATE_MINIMIZED;
                    const closedWindow = entry.state === SKY_WINDOW_STATE_CLOSED;
                    if (!minimizedByShortcut && !closedWindow) invalidated = true;
                }
            });
            // 登记表里直接移除也属于关闭窗口，不打断剩余窗口的恢复。
            if (invalidated) altDAllMinimizedRef.current = false;
            previousSkyWindowStatesRef.current = nextStates;
        }

        // 固定入口的窗口状态只影响 Dock 图标的 data-window-state，
        // 已由 updateWindowTabState 直接改 DOM；这里只比较动态图标，
        // 避免文件管理/AI 等固定窗口最小化时整页 GUI 重渲染。
        const dynamicSignature = list
            .filter(entry => !SKY_FIXED_WINDOW_TAB_ID_SET.has(entry.id))
            .map(entry => [
                entry.id,
                entry.title,
                entry.icon,
                entry.iconColor ? '1' : '0',
                entry.state,
                entry.order
            ].join('\u0001'))
            .join('\u0002');
        if (dynamicSignature === dynamicWindowSignatureRef.current) return;
        dynamicWindowSignatureRef.current = dynamicSignature;
        setSkyWindowEntries(list);
    }), []);
    useEffect(() => subscribePinnedSkyWindows(setSkyDockPins), []);

    useEffect(() => {
        const dispose = installProjectTrash(props.vm);
        return dispose;
    }, [props.vm]);

    useEffect(() => {
        setTrashCount(getProjectTrashCount());
        return subscribeProjectTrash(() => {
            setTrashCount(getProjectTrashCount());
        });
    }, []);

    // 接收 Win11Window 的窗口状态广播。只接受三种合法状态，
    // 相同状态不触发额外渲染，避免最小化/恢复时标签栏抖动。
    useEffect(() => {
        const handleWindowState = event => {
            const detail = event && event.detail;
            if (!detail || !detail.windowId) return;
            const {windowId, state} = detail;
            if (state !== SKY_WINDOW_STATE_OPEN &&
                state !== SKY_WINDOW_STATE_MINIMIZED &&
                state !== SKY_WINDOW_STATE_CLOSED) return;
            updateWindowTabState(windowId, state);
        };
        window.addEventListener(SKY_WINDOW_STATE_EVENT, handleWindowState);
        return () => window.removeEventListener(SKY_WINDOW_STATE_EVENT, handleWindowState);
    }, [updateWindowTabState]);

    // 文件管理「编辑图片」：定位原角色/舞台与造型，切到 Paint 标签。
    const handleProjectFsEditAsset = useCallback(asset => {
        const activeVm = props.vm;
        if (!asset || !activeVm || !activeVm.runtime) return;
        const target = activeVm.runtime.getTargetById(asset.targetId);
        if (!target) return;
        activeVm.setEditingTarget(target.id);

        // 3D 角色：模型 / 贴图和 2D 造型走同一个「编辑」入口，
        // 由 3D 画室根据请求选中资产并切到对象/材质页。
        const is3d = target.kind === '3d' || Array.isArray(target.models);
        if (is3d && (asset.assetType === 'model' || asset.assetType === 'texture')) {
            sky3dFocusRequestSeqRef.current += 1;
            setSky3dFocusRequest({
                targetId: target.id,
                assetType: asset.assetType,
                modelIndex: asset.modelIndex,
                textureIndex: asset.assetType === 'texture' ? asset.assetIndex : asset.textureIndex,
                token: sky3dFocusRequestSeqRef.current
            });
            if (props.onActivateCostumesTab) props.onActivateCostumesTab();
            updateWindowTabState(SKY_WINDOW_TAB_IDS.files, SKY_WINDOW_STATE_MINIMIZED);
            requestSkyWindowMinimize(SKY_WINDOW_TAB_IDS.files);
            return;
        }

        const costumes = (target.sprite && target.sprite.costumes) || [];
        if (Number.isInteger(asset.assetIndex) &&
            costumes[asset.assetIndex] &&
            typeof target.setCostume === 'function') {
            target.setCostume(asset.assetIndex);
            assetFocusRequestSeqRef.current += 1;
            setAssetFocusRequest({
                targetId: target.id,
                assetType: 'costume',
                assetIndex: asset.assetIndex,
                token: assetFocusRequestSeqRef.current
            });
        }
        if (props.onActivateCostumesTab) props.onActivateCostumesTab();
        // 编辑图片只是切到画笔，不是关闭文件管理器：
        // 保留窗口实例、目录和选中状态，只请求最小化，用户可从 Dock 恢复。
        updateWindowTabState(SKY_WINDOW_TAB_IDS.files, SKY_WINDOW_STATE_MINIMIZED);
        requestSkyWindowMinimize(SKY_WINDOW_TAB_IDS.files);
    }, [props.vm, props.onActivateCostumesTab, updateWindowTabState]);

    // 文件管理「编辑代码」：打开 SVG 源码窗口，保存逻辑由 ProjectFsWindow 注入。
    const handleProjectFsEditCode = useCallback(code => {
        // 源码窗口可能处于最小化或压在其他窗口后面；先写入新内容，再统一唤起。
        setProjectFsCode(code);
        openSkyWindow('project-fs-code');
    }, []);

    const handleProjectFsClose = useCallback(() => {
        setProjectFsOpen(false);
        setProjectFsReveal(null);
        setProjectFsSectionRequest(null);
    }, []);

    // 底部背包栏「在文件管理器中打开背包」：打开文件管理器并定位到「背包」分类
    const handleOpenBackpackInFileManager = useCallback(() => {
        setProjectFsSectionRequest({section: 'backpack', token: Date.now()});
        openSkyWindow(SKY_WINDOW_TAB_IDS.files, () => setProjectFsOpen(true));
    }, []);

    // 搜索弹窗：文件结果 → 打开文件管理器，并定位 / 选中对应节点。
    const handleSkySearchOpenFile = useCallback(nodeId => {
        if (!nodeId) return;
        setProjectFsSectionRequest({section: 'files', token: Date.now()});
        setProjectFsReveal({nodeId, token: Date.now()});
        openSkyWindow(SKY_WINDOW_TAB_IDS.files, () => setProjectFsOpen(true));
    }, []);

    // 右键「在文件管理器中打开」的唯一职责：打开文件管理器并定位对应节点。
    // 不能顺手切换编辑目标、造型页或声音页：用户从文件管理器入口进入时，
    // 目标文件不应在编辑器其他区域被同时打开。
    const handleOpenInFileManager = useCallback((targetId, assetType, assetIndex) => {
        const nodeId = getProjectFsNodeId(props.vm, targetId, assetType, assetIndex);
        if (!nodeId) {
            notificationCenter.show('找不到这个角色对应的项目文件', 'warning');
            return;
        }
        handleSkySearchOpenFile(nodeId);
    }, [props.vm, handleSkySearchOpenFile]);

    // 造型 / 声音面板没有直接传 targetId，用当前编辑角色补上。
    const handleOpenAssetInFileManager = useCallback((assetType, assetIndex) => {
        const target = props.vm && props.vm.editingTarget;
        if (!target) return;
        handleOpenInFileManager(target.id, assetType, assetIndex);
    }, [props.vm, handleOpenInFileManager]);

    // 文件管理器文件行拖到角色卡片 / 预览区：使用自定义 DataTransfer 类型，
    // 与系统「拖入文件」的 Files 类型互不干扰。
    useEffect(() => {
        const getDropTarget = event => {
            let node = event && event.target;
            if (!node) return null;
            if (node.nodeType !== 1) node = node.parentElement;
            if (!node || typeof node.closest !== 'function') return null;
            return node.closest('[data-sky-drop-target]');
        };
        const handleDragOver = event => {
            if (!hasTransferType(event.dataTransfer)) return;
            const dropTarget = getDropTarget(event);
            if (!dropTarget || !dropTarget.getAttribute('data-sky-drop-target')) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = 'copy';
        };
        const handleDrop = event => {
            if (!hasTransferType(event.dataTransfer)) return;
            const dropTarget = getDropTarget(event);
            const targetId = dropTarget && dropTarget.getAttribute('data-sky-drop-target');
            if (!targetId) return;
            event.preventDefault();
            const payload = readAssetDragData(event.dataTransfer);
            if (!payload) {
                notificationCenter.show('拖放内容已失效，请重新拖动', 'warning');
                return;
            }
            applyProjectFsAssetDrop(props.vm, payload, targetId).then(result => {
                if (!result || !result.message) return;
                notificationCenter.show(result.message, result.ok ? 'success' : 'error', {
                    key: result.ok ? 'project-fs-drop-success' : 'project-fs-drop-error',
                    duration: 3000
                });
            });
        };
        document.addEventListener('dragover', handleDragOver, true);
        document.addEventListener('drop', handleDrop, true);
        return () => {
            document.removeEventListener('dragover', handleDragOver, true);
            document.removeEventListener('drop', handleDrop, true);
        };
    }, [props.vm]);

    // 云盘文件拖到角色卡 / 背景板 / 预览区 / 角色区空白处。
    // 云盘拖放用独立的自定义类型，不和本地文件管理器、系统文件拖入混在一起。
    useEffect(() => {
        const getDropNode = event => {
            let node = event && event.target;
            if (!node) return null;
            if (node.nodeType !== 1) node = node.parentElement;
            if (!node || typeof node.closest !== 'function') return null;
            return node;
        };
        const handleDragOver = event => {
            if (!hasCloudTransferType(event.dataTransfer)) return;
            const node = getDropNode(event);
            if (!node) return;
            const dropTarget = node.closest('[data-sky-drop-target]');
            const createZone = node.closest('[data-sky-cloud-create-sprite]');
            if (!dropTarget && !createZone) return;
            event.preventDefault();
            event.stopPropagation();
            if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
        };
        const handleDrop = event => {
            if (!hasCloudTransferType(event.dataTransfer)) return;
            const node = getDropNode(event);
            if (!node) return;
            const dropTarget = node.closest('[data-sky-drop-target]');
            const createZone = node.closest('[data-sky-cloud-create-sprite]');
            const targetId = dropTarget && dropTarget.getAttribute('data-sky-drop-target');
            if (!targetId && !createZone) return;
            event.preventDefault();
            event.stopPropagation();
            const payload = readCloudDragData(event.dataTransfer);
            if (!payload) {
                notificationCenter.show('云盘拖放内容已失效，请重新拖动', 'warning');
                return;
            }
            applyCloudAssetDrop({
                vm: props.vm,
                payload,
                targetId: targetId || '',
                createSprite: !targetId && Boolean(createZone)
            }).then(result => {
                if (!result || !result.message) return;
                notificationCenter.show(result.message, result.ok ? 'success' : 'error', {
                    key: result.ok ? 'cloud-asset-drop-success' : 'cloud-asset-drop-error',
                    duration: 4000
                });
            });
        };
        document.addEventListener('dragover', handleDragOver, true);
        document.addEventListener('drop', handleDrop, true);
        return () => {
            document.removeEventListener('dragover', handleDragOver, true);
            document.removeEventListener('drop', handleDrop, true);
        };
    }, [props.vm]);

    // 搜索弹窗：代码结果可能属于后台项目。先切到对应标签，等工程载入完成后
    // 再打开文件管理器定位 /<项目名>.js；不能直接在当前项目树里找别人的节点。
    const handleSkySearchOpenCode = useCallback(item => {
        if (!item || !item.nodeId) return;
        const openState = getOpenProjects();
        const activeProjectId = openState && openState.activeProjectId;
        if (!item.projectId || !activeProjectId || item.projectId === activeProjectId) {
            handleSkySearchOpenFile(item.nodeId);
            return;
        }

        let unsubscribe = null;
        let timeoutId = 0;
        let finished = false;
        const cleanup = () => {
            if (timeoutId) {
                window.clearTimeout(timeoutId);
                timeoutId = 0;
            }
            if (unsubscribe) {
                unsubscribe();
                unsubscribe = null;
            }
        };
        const openWhenReady = () => {
            const current = getOpenProjects();
            if (!current || current.activeProjectId !== item.projectId || current.busy) return;
            if (finished) return;
            finished = true;
            cleanup();
            handleSkySearchOpenFile(item.nodeId);
        };

        unsubscribe = subscribeOpenProjects(openWhenReady);
        timeoutId = window.setTimeout(() => {
            if (finished) return;
            finished = true;
            cleanup();
        }, 6000);
        requestActivateOpenProject(item.projectId);
    }, [handleSkySearchOpenFile]);

    // 搜索弹窗：角色结果 → 切换当前角色并打开造型页。
    const handleSkySearchOpenSprite = useCallback(targetId => {
        const activeVm = props.vm;
        if (!targetId || !activeVm || typeof activeVm.setEditingTarget !== 'function') return;
        activeVm.setEditingTarget(targetId);
        if (props.onActivateCostumesTab) props.onActivateCostumesTab();
    }, [props.vm, props.onActivateCostumesTab]);

    // 搜索弹窗：图片结果 → 复用文件管理器的「编辑图片」，定位造型并打开 Paint。
    const handleSkySearchOpenImage = useCallback(asset => {
        if (!asset || !asset.targetId) return;
        handleProjectFsEditAsset(asset);
    }, [handleProjectFsEditAsset]);

    // 搜索弹窗：音频结果 → 切换当前角色并打开声音页。
    const handleSkySearchOpenAudio = useCallback(targetId => {
        const activeVm = props.vm;
        if (!targetId || !activeVm || typeof activeVm.setEditingTarget !== 'function') return;
        activeVm.setEditingTarget(targetId);
        if (props.onActivateSoundsTab) props.onActivateSoundsTab();
    }, [props.vm, props.onActivateSoundsTab]);

    // 所有“打开设置并定位到某个页面”的入口都走同一个事件；
    // 菜单栏负责打开/恢复窗口并把页面切到 detail.tab。
    const handleOpenSettings = useCallback(tab => {
        document.dispatchEvent(new CustomEvent('sky-open-settings', {
            detail: {tab: tab || 'settings'}
        }));
    }, []);

    const handleProjectFsCodeClose = useCallback(() => {
        setProjectFsCode(null);
    }, []);

    // 代码窗口的保存动作由 ProjectFsWindow 生成并挂在这个对象上；
    // 这里包一层稳定的 handler，避免 JSX 里直接使用对象方法。
    const handleProjectFsCodeSave = useCallback(source => {
        if (!projectFsCode || typeof projectFsCode.onSave !== 'function') {
            return {ok: false, error: '当前文件不支持保存'};
        }
        return projectFsCode.onSave(source);
    }, [projectFsCode]);

    // SKYEditor：顶部下滑式积木搜索面板的打开入口。
    // 1) find-bar 插件拦截到 Ctrl+F 后派发 sky-open-search-window 事件；
    // 2) 插件被禁用时由下面的 keydown 兜底监听到 Ctrl+F；
    // 3) 竖向侧边栏搜索标签同样走 setSkySearchOpen。
    useEffect(() => {
        const handleSkyOpenSearch = () => {
            setSkySearchOpen(true);
        };
        const handleSkySearchShortcut = e => {
            // find-bar 已经处理过（preventDefault）就不再重复打开
            if (e.defaultPrevented) return;
            if (e.shiftKey || e.altKey) return;
            if ((e.ctrlKey || e.metaKey) && e.key && e.key.toLowerCase() === 'f') {
                e.preventDefault();
                setSkySearchOpen(true);
            }
        };
        document.addEventListener('sky-open-search-window', handleSkyOpenSearch);
        window.addEventListener('keydown', handleSkySearchShortcut, true);
        return () => {
            document.removeEventListener('sky-open-search-window', handleSkyOpenSearch);
            window.removeEventListener('keydown', handleSkySearchShortcut, true);
        };
    }, []);

    // SKYEditor：SKY Agent 侧栏主页能力按钮 → 宿主既有能力的通道。
    // agent 侧只负责派发事件（detail.panel = 'files' | 'terminal' | 'browser'），
    // 这里一律走项目已有的窗口 / 面板实现，不存在第二套实现，也不做假入口。
    // - files：项目资源文件窗口（ProjectFsWindow，与舞台左下测试入口同一组件）
    // - terminal：终端窗口（SkyTerminalWindow，与 Dock「终端」入口同一实例）
    // - browser：宿主未内置网页浏览器，agent 侧已给空态，此处不响应
    useEffect(() => {
        const handleAgentOpenPanel = event => {
            const panel = event && event.detail && event.detail.panel;
            if (panel === 'files') {
                const nodeId = event && event.detail && event.detail.nodeId;
                if (nodeId) {
                    // R18：Agent 的「在文件管理器中打开」直接定位到项目文件（如 /项目名.js）
                    handleSkySearchOpenFile(nodeId);
                    return;
                }
                // 文件管理窗口可能已最小化或压在其它窗口后面；统一恢复并置顶。
                openSkyWindow(SKY_WINDOW_TAB_IDS.files, () => setProjectFsOpen(true));
                return;
            }
            if (panel === 'terminal') {
                // 终端窗口与 Dock 固定入口共用同一个 React 窗口实例；
                // 统一走登记表恢复并置顶，避免重复创建第二个终端。
                openSkyWindow(SKY_WINDOW_TAB_IDS.terminal, () => setTerminalWindowOpen(true));
            }
        };
        document.addEventListener('sky-agent-open-panel', handleAgentOpenPanel);
        return () => document.removeEventListener('sky-agent-open-panel', handleAgentOpenPanel);
    }, [handleSkySearchOpenFile]);

    // 窗口化布局：积木栏独立窗口的 palette host 节点，交给 Blocks 容器把
    // Blockly 分类栏 / Flyout DOM 迁入；必须是稳定 ref，避免面板重挂。
    const paletteHostRef = useRef(null);

    const {
        accountNavOpen,
        activePage,
        activeTabIndex,
        alertsVisible,
        authorId,
        authorThumbnailUrl,
        authorUsername,
        basePath,
        backdropLibraryVisible,
        backpackHost,
        backpackVisible,
        blocksId,
        blocksTabVisible,
        cardsVisible,
        canChangeLanguage,
        canChangeTheme,
        canCreateNew,
        canEditTitle,
        canManageFiles,
        canRemix,
        canSave,
        canCreateCopy,
        canShare,
        canUseCloud,
        children,
        connectionModalVisible,
        costumeLibraryVisible,
        costumesTabVisible,
        customStageSize,
        editorUiLayout,
        enableCommunity,
        intl,
        isCreating,
        isEmbedded,
        isFullScreen,
        isPlayerOnly,
        isRtl,
        isShared,
        isWindowFullScreen,
        isTelemetryEnabled,
        isTotallyNormal,
        loading,
        logo,
        renderLogin,
        onClickAbout,
        onClickAccountNav,
        onCloseAccountNav,
        onClickAddonSettings,
        onClickDesktopSettings,
        onClickNewWindow,
        onClickPackager,
        onLogOut,
        onOpenRegistration,
        onToggleLoginOpen,
        onActivateCostumesTab,
        onActivateSoundsTab,
        onActivateTab,
        onClickLogo,
        onExtensionButtonClick,
        onOpenCustomExtensionModal,
        onProjectTelemetryEvent,
        onRequestCloseBackdropLibrary,
        onRequestCloseCostumeLibrary,
        onRequestCloseTelemetryModal,
        onSeeCommunity,
        onShare,
        onShowPrivacyPolicy,
        onStartSelectingFileUpload,
        onTelemetryModalCancel,
        onTelemetryModalOptIn,
        onTelemetryModalOptOut,
        // 创客次元云盘「上传当前作品」用它拼 .sb3 文件名
        projectTitle,
        onSetProjectTitle,
        securityManager,
        showComingSoon,
        showOpenFilePicker,
        showSaveFilePicker,
        soundsTabVisible,
        soundRecorderVisible,
        stageSizeMode,
        targetIsStage,
        telemetryModalVisible,
        theme,
        tipsLibraryVisible,
        usernameModalVisible,
        settingsModalVisible,
        customExtensionModalVisible,
        fontsModalVisible,
        unknownPlatformModalVisible,
        invalidProjectModalVisible,
        uiTheme,
        tabLayout,
        vm,
        ...componentProps
    } = omit(props, 'dispatch');
    if (uiTheme === 'bilup') {
        // 官方 Bilup 完整布局：菜单栏/舞台区/角色面板/状态栏/水印全部照抄克隆源
        // 必须透传 vm，否则 bilup-ui 的 Stage 等容器读 this.props.vm.renderer 时
        // vm 为 undefined，直接抛 "Cannot read properties of undefined (reading 'renderer')"
        return (
            <React.Suspense fallback={<Loader isFullScreen />}>
                <BilupGUI vm={vm} />
            </React.Suspense>
        );
    }
    if (children) {
        return <Box {...componentProps}>{children}</Box>;
    }

    const isSkyVertical = uiTheme === 'sky-editor' && tabLayout === 'vertical';
    // 左侧 Dock「代码」标签只在竖向布局下存在（横向标签栏保持原有标签数）；
    // 切换布局瞬间若当前停在代码标签，需要把受控 selectedIndex 收回到可见范围。
    const hasProjectCodeTab = isSkyVertical;
    const maxVisibleContentTabIndex = hasProjectCodeTab ?
        PROJECT_CODE_TAB_INDEX :
        (uiTheme === 'sky-editor' ? 3 : 2);
    const safeActiveTabIndex = Math.min(
        Math.max(activeTabIndex, 0),
        maxVisibleContentTabIndex
    );
    // Dock（竖向标签栏）：项目标签栏显示时，Dock 需要向上顶到菜单栏下沿。
    const hasSkyDock = isSkyVertical && !isFullScreen;
    // SKYEditor 主题启用四区窗口化布局（积木栏 / 代码区 / 预览区 / 角色区）；
    // 其它主题保持原有固定布局不变。
    const skyWindowized = uiTheme === 'sky-editor';
    // 独立首页：只在 SKY 主题、非全屏、当前标签是首页时接管主内容区。
    // 编辑器仍然挂载在隐藏的预加载层里，Blockly / 插件 hooks 不因切首页被卸载。
    const isSkyHome = uiTheme === 'sky-editor' && !isFullScreen && activePage === 'home';

    // 动态窗口标签：只补 Dock 没有固定入口的窗口；固定入口保持原位置和原交互。
    // closed 也保留到窗口卸载：此时按钮正在播放向左滑出的退场动画。
    const dynamicSkyWindows = isSkyVertical ? skyWindowEntries.filter(entry => (
        !SKY_FIXED_WINDOW_TAB_ID_SET.has(entry.id) &&
        // 归入某个固定应用分组的窗口（如文件管理器的「属性」弹窗）不再单独出图标，
        // 统一由那个固定图标代表，和 Windows 任务栏的分组行为一致。
        !SKY_FIXED_WINDOW_TAB_ID_SET.has(entry.appId)
    )) : [];
    const pinnedWindowIdSet = new Set(skyDockPins.map(pin => pin.id));
    // 同一 Dock 图标下的窗口数量（含固定入口本身）：文件管理器与其属性弹窗
    // 共用 appId=project-fs，图标据此显示「多窗口」重叠背板。
    const skyWindowGroupCounts = {};
    skyWindowEntries.forEach(entry => {
        if (entry.state === SKY_WINDOW_STATE_CLOSED) return;
        const groupId = entry.appId || entry.id;
        skyWindowGroupCounts[groupId] = (skyWindowGroupCounts[groupId] || 0) + 1;
    });
    // 固定但当前未登记（例如窗口已经收进 Dock 后又被外部卸载）的图标仍要显示；
    // 正常从右键菜单关闭时，窗口会走 minimize 保留登记，不会落到这条兜底里。
    const pinnedOnlyWindows = isSkyVertical ? skyDockPins
        .filter(pin => !dynamicSkyWindows.some(entry => entry.id === pin.id))
        .map(pin => ({
            ...pin,
            state: SKY_WINDOW_STATE_CLOSED
        })) : [];
    const dockDynamicWindows = dynamicSkyWindows.concat(pinnedOnlyWindows);

    // SKYEditor 竖向标签栏：图标使用 mask 渲染，颜色跟随主题明暗（--text-primary），
    // 深色主题=白色图标，浅色主题=深色图标。
    //
    // 【例外：iconColor 图标】mask 只能裁形状、再用单色填充，因此只适用于
    // 单色线条 / 单色图形。品牌 logo（pointere-logo.png、ctspace-logo.png 等
    // 带底色或多种颜色的图标）走 mask 时，整张图的 alpha 几乎全是 1，
    // 结果就是一块实心色块 —— 按钮在、图标"没了"（深色 Dock 上是白色圆角方块）。
    // 这类窗口在登记时已标记 iconColor（要求保留原色），竖向改为 <img> 原色显示。
    const renderSkyTabIcon = (iconSrc, iconColor) => (
        (isSkyVertical && !iconColor) ? (
            <span
                className={styles.skyTabIcon}
                style={{
                    WebkitMaskImage: `url("${iconSrc}")`,
                    maskImage: `url("${iconSrc}")`
                }}
            />
        ) : (
            <img
                draggable={false}
                className={iconColor ? styles.skyTabIconImage : null}
                src={iconSrc}
            />
        )
    );

    // SKYEditor：竖向/横向标签栏通用的「附加动作标签」（如搜索按钮）。
    // 这类标签没有自己的面板，点击后执行任意动作（打开独立窗口/执行命令）。
    // 只需要在这里写好这一个渲染模板，横向与竖向两种标签栏就会自动适配：
    // —— 布局（横排/竖排、尺寸、圆角、图标形式）全部由 CSS 类决定，组件层
    //    不再关心 tabLayout；
    // —— 新增一个这样的按钮，只需照抄一行 renderSkyActionTab({...})，无需
    //    再写任何布局分支。统一标记（.sky-tab）与调用方式见文档
    //    《SKYEditor-标签栏统一调用指南》（E:\秦始皇计划\SKY Editor\文档\）。
    // 窗口型入口可传入 windowState，仅用于左侧竖向栏的状态竖条；
    // 页面型标签不传该属性，保持原来的蓝色选中底样式。
    const renderSkyActionTab = ({
        key, icon, iconColor, title, label, hoverLabel, onClick, onContextMenu, className, badge, windowState,
        windowId, pinned, appId, windowCount
    }) => {
        // 同一个应用开了多个窗口（如文件管理器 + 多个属性弹窗）时，
        // 图标背板显示两枚重叠的圆角方块，和 Windows 任务栏的多窗口标记一致。
        const stacked = typeof windowCount === 'number' && windowCount > 1;
        // 单窗口与普通 Dock 图标保持 Windows 任务栏语义：点击直接最小化 /
        // 还原，不把「打开预览」当成点击结果。只有同一图标下确实有多个
        // 窗口时才用点击展开/收起多窗口预览。
        const openWindowCount = typeof windowCount === 'number' ? windowCount : 0;
        const hasOpenWindow = openWindowCount > 0 &&
            windowState !== SKY_WINDOW_STATE_CLOSED;
        const hasSingleOpenWindow = openWindowCount === 1 &&
            windowState !== SKY_WINDOW_STATE_CLOSED;
        const isRestoringWindow = windowState === SKY_WINDOW_STATE_MINIMIZED;
        const handleDockClick = event => {
            if (!hasOpenWindow || hasSingleOpenWindow) {
                // 点击单窗口图标会直接最小化/还原。只有最小化需要压掉
                // 悬停预览；还原时预览必须保持打开，方便继续切换同组窗口。
                if (!isRestoringWindow && event.detail > 0 &&
                    event.currentTarget && event.currentTarget.dataset) {
                    event.currentTarget.dataset.skyHoverPreviewSuppressed = 'true';
                }
                if (!isRestoringWindow) {
                    // 单窗口最小化：如果悬停已经产生同一应用的预览，
                    // 先收起再执行最小化，避免点击结果被预览盖住。
                    window.dispatchEvent(new CustomEvent(SKY_WINDOW_PREVIEW_CLOSE_EVENT, {
                        detail: {appId: appId || windowId}
                    }));
                }
                if (onClick) onClick(event);
                return;
            }
            // 多窗口图标：点击展开/收起预览；单窗口仍由上面的窗口动作处理。
            event.preventDefault();
            event.stopPropagation();
            window.dispatchEvent(new CustomEvent(SKY_WINDOW_PREVIEW_TOGGLE_EVENT, {
                detail: {appId: appId || windowId}
            }));
        };
        const handleDockMouseLeave = event => {
            if (event.currentTarget && event.currentTarget.dataset) {
                delete event.currentTarget.dataset.skyHoverPreviewSuppressed;
            }
        };
        return (
            <button
                key={key}
                type="button"
                className={classNames(tabClassNames.tab, className)}
                aria-label={typeof label === 'string' ? label : title}
                onClick={handleDockClick}
                onMouseLeave={handleDockMouseLeave}
                onContextMenu={onContextMenu}
                data-window-id={windowId}
                data-window-state={windowState}
                data-app-id={appId || windowId}
                data-window-count={stacked ? windowCount : null}
                data-sky-dock-hover-label={(typeof hoverLabel === 'string' ? hoverLabel : title) || null}
            >
                {stacked ? (
                    <span
                        aria-hidden="true"
                        className={styles.skyDockStack}
                    >
                        <span className={styles.skyDockStackBack} />
                        <span className={styles.skyDockStackFront} />
                    </span>
                ) : null}
                {renderSkyTabIcon(icon, iconColor)}
                {label}
                {badge ? (
                    <span className={styles.skyTabBadge}>
                        {badge > 99 ? '99+' : badge}
                    </span>
                ) : null}
                {pinned ? (
                    <span
                        aria-hidden="true"
                        className={styles.skyDockPinDot}
                    />
                ) : null}
            </button>
        );
    };

    // react-tabs 判断点击是否属于当前 Tabs 容器时，会沿 DOM 祖先向上查找。
    // SKY 的 Dock 会把 TabList portal 到 body，原生 Tab 点击因此到不了
    // react-tabs 的 onSelect（代码、变量这类没有单独 onClick 的标签会失效）。
    // 这里按 TabList 的 DOM 顺序补一次派发，保证 portal 后仍能正常切换。
    const handleSkyDockTabClick = useCallback(event => {
        if (!hasSkyDock || !onActivateTab) return;
        const target = event.target;
        if (!(target instanceof Element)) return;
        const tab = target.closest('[role="tab"]');
        if (!tab || !event.currentTarget.contains(tab)) return;
        const tabs = Array.from(event.currentTarget.children)
            .filter(child => child.getAttribute('role') === 'tab');
        const index = tabs.indexOf(tab);
        if (index >= 0) onActivateTab(index);
    }, [hasSkyDock, onActivateTab]);

    // SKYEditor：竖向/横向标签栏通用的「内容型标签」快捷入口。
    // 内容型标签 = 原生 <Tab>，自带对应的标签面板（TabPanel），在两类布局下
    // 都能正常切换面板，无需额外适配；示例见《SKYEditor-标签栏统一调用指南》
    // 文档中的"变量标签"。
    const renderSkyContentTab = ({key, icon, label, className}) => (
        <Tab
            key={key}
            className={classNames(tabClassNames.tab, className)}
        >
            {renderSkyTabIcon(icon)}
            {label}
        </Tab>
    );

    const tabClassNames = {
        tabs: classNames(
            styles.tabs,
            isSkyVertical ? styles.tabsSkySidebar : null,
            hasSkyDock ? styles.tabsWithStandaloneDock : null
        ),
        tab: classNames(tabStyles.reactTabsTab, styles.tab, 'sky-tab'),
        tabList: classNames(
            tabStyles.reactTabsTabList,
            styles.tabList,
            uiTheme === 'sky-editor' && tabLayout === 'vertical' ? styles.tabListSkySidebar : null,
            hasSkyDock ? styles.tabListSkyDock : null,
            hasSkyDock ? styles.skyDockStandalone : null
        ),
        tabPanel: classNames(tabStyles.reactTabsTabPanel, styles.tabPanel),
        tabPanelSelected: classNames(tabStyles.reactTabsTabPanelSelected, styles.isSelected),
        tabSelected: classNames(tabStyles.reactTabsTabSelected, styles.isSelected)
    };

    const unconstrainedWidth = (
        UNCONSTRAINED_NON_STAGE_WIDTH +
        FIXED_WIDTH +
        Math.max(0, customStageSize.width - FIXED_WIDTH)
    );

    // SKYEditor 竖向侧边栏：搜索标签。点击打开顶部下滑式积木搜索面板。
    const handleSkySidebarSearch = () => {
        setSkySearchOpen(true);
    };

    // 窗口型标签的统一点击逻辑：
    // - 已最小化：不重建窗口，向现有 Win11Window 发 restore 事件；
    // - 已经打开且可见：向现有窗口发 minimize 事件，让它缩小移动到该按钮，
    //   不再像以前那样直接关闭窗口（关闭只保留标题栏关闭按钮/右键关闭）；
    // - 已关闭：正常打开。
    // 状态表在窗口事件之外先乐观更新一次，保证点击瞬间竖条就开始动画；
    // 窗口真正 mount / minimize / close 后会用广播状态覆盖它。
    const getSkyWindowTabState = (windowId, isOpen) => (
        windowTabStatesRef.current[windowId] ||
        (isOpen ? SKY_WINDOW_STATE_OPEN : SKY_WINDOW_STATE_CLOSED)
    );

    const toggleSkyWindowTab = (windowId, isOpen, setOpen) => {
        const currentState = getSkyWindowTabState(windowId, isOpen);
        if (currentState === SKY_WINDOW_STATE_MINIMIZED) {
            updateWindowTabState(windowId, SKY_WINDOW_STATE_OPEN);
            if (isOpen) {
                requestSkyWindowRestore(windowId);
            } else {
                setOpen(true);
            }
            return;
        }
        if (isOpen && currentState !== SKY_WINDOW_STATE_CLOSED) {
            updateWindowTabState(windowId, SKY_WINDOW_STATE_MINIMIZED);
            requestSkyWindowMinimize(windowId);
            return;
        }
        updateWindowTabState(windowId, SKY_WINDOW_STATE_OPEN);
        setOpen(true);
    };

    // SKYEditor 竖向侧边栏：SKY Agent 标签。点击打开 SKY Agent 窗口。
    const handleSkySidebarAi = () => {
        toggleSkyWindowTab(SKY_WINDOW_TAB_IDS.ai, aiWindowOpen, setAiWindowOpen);
    };

    // 「声音」标签页首次选中时挂载 Gandi3 音乐编辑器（之后保持挂载：
    // 第一次显示时面板已有真实尺寸，GMW 不会在 0×0 容器里初始化；
    // 切到代码/造型再切回来也不重新加载 iframe）。
    useEffect(() => {
        if (uiTheme === 'sky-editor' && soundsTabVisible && !musicEditorMounted) {
            setMusicEditorMounted(true);
        }
    }, [uiTheme, soundsTabVisible, musicEditorMounted]);

    // 「代码」标签页首次选中时挂载代码编辑器；之后保持挂载以保留未保存草稿，
    // 切走时通过 active=false 暂停自动刷新与外部覆盖。
    useEffect(() => {
        if (isSkyVertical && safeActiveTabIndex === PROJECT_CODE_TAB_INDEX && !projectCodeMounted) {
            setProjectCodeMounted(true);
        }
    }, [isSkyVertical, safeActiveTabIndex, projectCodeMounted]);

    // SKYEditor 竖向侧边栏：SKY Mods 入口。点击打开 / 最小化 / 恢复 Mods 窗口。
    const handleSkySidebarMods = () => {
        // 从侧栏重新打开时回到默认页签（扩展库），不沿用上次外部入口指定的页签
        if (!modsWindowOpen) setModsWindowRequest(null);
        toggleSkyWindowTab(SKY_WINDOW_TAB_IDS.mods, modsWindowOpen, setModsWindowOpen);
    };

    // SKYEditor：积木区扩展按钮。SKYEditor 主题下统一进 SKY Mods 扩展库；
    // 其他主题仍打开原有扩展库窗口，保证 Scratch 基本功能不变。
    const handleSkyExtensionButtonClick = () => {
        if (uiTheme === 'sky-editor') {
            openSkyMods({tab: 'extensions'});
            return;
        }
        if (onExtensionButtonClick) onExtensionButtonClick();
    };

    // SKYEditor 竖向侧边栏：项目难度分享卡。点击打开 / 最小化 / 恢复窗口。
    const handleSkySidebarDifficulty = () => {
        toggleSkyWindowTab(
            SKY_WINDOW_TAB_IDS.difficulty,
            difficultyWindowOpen,
            setDifficultyWindowOpen
        );
    };

    // SKYEditor 竖向侧边栏：文件管理。点击打开 / 最小化 / 恢复项目文件管理窗口。
    const handleSkySidebarFiles = () => {
        toggleSkyWindowTab(SKY_WINDOW_TAB_IDS.files, projectFsOpen, setProjectFsOpen);
    };

    // SKYEditor 竖向侧边栏：创客次元云盘。点击打开 / 最小化 / 恢复云盘窗口。
    const handleSkySidebarCloud = () => {
        toggleSkyWindowTab(SKY_WINDOW_TAB_IDS.cloud, ctspaceWindowOpen, setCtspaceWindowOpen);
    };

    // SKYEditor 竖向侧边栏：终端。与其它固定窗口一致，点击打开 / 最小化 / 恢复。
    const handleSkySidebarTerminal = () => {
        toggleSkyWindowTab(
            SKY_WINDOW_TAB_IDS.terminal,
            terminalWindowOpen,
            setTerminalWindowOpen
        );
    };

    // SKYEditor：「运行」窗口。Alt+R 或 Dock 图标打开；已打开时统一恢复并置顶，
    // 不重复创建，也不把运行当成普通可最小化窗口。
    const handleOpenRunDialog = useCallback(() => {
        openSkyWindow(SKY_RUN_WINDOW_ID, () => setRunDialogOpen(true));
        setRunDialogFocusRequest(count => count + 1);
    }, []);

    const handleRunDialogClose = useCallback(() => {
        setRunDialogOpen(false);
    }, []);

    const handleRunOpenTerminal = useCallback(() => {
        openSkyWindow(SKY_WINDOW_TAB_IDS.terminal, () => setTerminalWindowOpen(true));
    }, []);

    const handleRunOpenFiles = useCallback(() => {
        openSkyWindow(SKY_WINDOW_TAB_IDS.files, () => setProjectFsOpen(true));
    }, []);

    // 设置窗口由菜单栏统一打开/恢复/置顶；这里只发 deep-link 事件，
    // 不再额外抢一次焦点，避免两套唤起逻辑互相覆盖。
    const handleRunOpenSettings = useCallback(tab => {
        handleOpenSettings(tab);
    }, [handleOpenSettings]);

    // Alt+R 全局打开运行窗口。使用 capture 阶段拦截，避免浏览器/宿主菜单
    // 在编辑器之前消费 Alt+R；按住不放产生的重复 keydown 不重复叠加窗口。
    useEffect(() => {
        const handleRunShortcut = event => {
            if (event.defaultPrevented || event.repeat) return;
            if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
            const key = String(event.key || '').toLowerCase();
            if (key !== 'r' && event.code !== 'KeyR') return;
            event.preventDefault();
            event.stopPropagation();
            handleOpenRunDialog();
        };
        document.addEventListener('keydown', handleRunShortcut, true);
        return () => document.removeEventListener('keydown', handleRunShortcut, true);
    }, [handleOpenRunDialog]);

    // Alt+D 全局切换「最小化全部 / 恢复这一批最小化窗口」。
    // 只有上一轮 Alt+D 收起后没有新开窗口、也没有窗口被手动恢复，才允许恢复；
    // 关闭窗口只减少这一批成员，不影响对剩余窗口的恢复。
    // 运行窗口等 disableMinimize 的窗口没有登记 minimize，不参与这套切换。
    useEffect(() => {
        const handleMinimizeAllShortcut = event => {
            if (event.defaultPrevented) return;
            if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
            const key = String(event.key || '').toLowerCase();
            if (key !== 'd' && event.code !== 'KeyD') return;
            // 浏览器默认把 Alt+D 当“聚焦地址栏”，必须在 capture 阶段拦掉。
            event.preventDefault();
            event.stopPropagation();
            if (event.repeat) return;

            const entries = getSkyWindows().filter(entry => (
                entry.state !== SKY_WINDOW_STATE_CLOSED &&
                typeof entry.minimize === 'function'
            ));
            const openEntries = entries.filter(entry =>
                entry.state === SKY_WINDOW_STATE_OPEN);
            const minimizedEntries = entries.filter(entry =>
                entry.state === SKY_WINDOW_STATE_MINIMIZED &&
                typeof entry.restore === 'function');
            const allMinimized = entries.length > 0 &&
                minimizedEntries.length === entries.length;

            if (altDAllMinimizedRef.current && allMinimized) {
                altDAllMinimizedRef.current = false;
                // 按最近活跃时间从旧到新恢复，最后恢复的窗口留在最上层。
                minimizedEntries
                    .slice()
                    .sort((a, b) => a.lastActiveAt - b.lastActiveAt)
                    .forEach(entry => entry.restore());
                return;
            }

            if (openEntries.length === 0) {
                // 已经是“全部可最小化窗口都收起”的状态（例如刚打开了不可
                // 最小化的运行窗口，触发了上面的失效标记）：本次仍视为一次
                // “最小化全部”命令，下一次 Alt+D 再恢复，而不是立刻恢复。
                if (entries.length > 0) altDAllMinimizedRef.current = true;
                return;
            }
            openEntries.forEach(entry => entry.minimize());
            altDAllMinimizedRef.current = true;
        };
        document.addEventListener('keydown', handleMinimizeAllShortcut, true);
        return () => document.removeEventListener('keydown', handleMinimizeAllShortcut, true);
    }, []);

    // SKYEditor 竖向侧边栏：回收站。固定在 Dock 内最下方，点击打开 / 最小化 / 恢复。
    const handleSkySidebarTrash = () => {
        setSkyDockMenu(null);
        toggleSkyWindowTab(SKY_WINDOW_TAB_IDS.trash, trashWindowOpen, setTrashWindowOpen);
    };

    // 回收站右键菜单：和普通 Dock 窗口共用同一套菜单结构，
    // 清空回收站作为额外动作由菜单的 extraActions 注入。
    const handleSkyTrashContextMenu = event => {
        event.preventDefault();
        event.stopPropagation();
        const anchorRect = event.currentTarget.getBoundingClientRect();
        const state = event.currentTarget.dataset.windowState || SKY_WINDOW_STATE_CLOSED;
        setSkyDockMenu({
            x: Math.round(anchorRect.right + 8),
            y: Math.round(anchorRect.top),
            windowId: SKY_WINDOW_TAB_IDS.trash,
            title: '回收站',
            icon: skyTrashIcon,
            iconColor: false,
            state,
            isFixed: true,
            pinned: true,
            canPin: false,
            // 回收站是 Dock 内置的固定入口，没有「固定到 Dock 栏」这一动作，
            // 显式关掉该菜单项（否则会显示一条永远灰色的「已固定到 Dock 栏」）。
            showPin: false,
            canClose: state !== SKY_WINDOW_STATE_CLOSED
        });
    };

    const handleSkyTrashClearRequest = () => {
        setSkyDockMenu(null);
        setTrashClearDialog({
            mode: trashCount > 0 ? 'confirm' : 'empty',
            count: trashCount
        });
    };

    const handleSkyTrashClearConfirm = () => {
        const count = trashCount;
        clearProjectTrash();
        setTrashClearDialog({mode: 'done', count});
    };

    // 动态窗口图标沿用固定入口的点击语义：已最小化则恢复，已打开则最小化。
    // 没有 minimize 入口的 addon 窗口则退化为置顶/打开。
    const handleSkyDynamicWindowTab = entry => {
        // 关闭中的图标只剩退场动画，点击不再触发打开/最小化。
        if (entry.state === SKY_WINDOW_STATE_CLOSED) return;
        // 运行窗口是不可最小化的系统型窗口：Dock 点击只置顶，不收起。
        if (entry.id === SKY_RUN_WINDOW_ID) {
            if (entry.activate) entry.activate();
            return;
        }
        if (entry.state === SKY_WINDOW_STATE_MINIMIZED && entry.restore) {
            entry.restore();
            return;
        }
        if (entry.minimize) {
            entry.minimize();
            return;
        }
        if (entry.activate) entry.activate();
    };

    // Dock 右键菜单：固定窗口也优先走窗口自身的 close 动作，
    // 这样会先播放统一的缩放 + 淡出退场动画，再由 Win11Window 请求父级卸载。
    // 只有窗口尚未登记（极端兜底）时才直接收起对应 React 状态。
    const closeSkyFixedWindow = windowId => {
        updateWindowTabState(windowId, SKY_WINDOW_STATE_CLOSED);
        const entry = skyWindowEntriesRef.current.find(item => item.id === windowId);
        if (entry && typeof entry.close === 'function') {
            entry.close();
            return;
        }
        switch (windowId) {
        case SKY_WINDOW_TAB_IDS.files:
            handleProjectFsClose();
            break;
        case SKY_WINDOW_TAB_IDS.ai:
            setAiWindowOpen(false);
            break;
        case SKY_WINDOW_TAB_IDS.mods:
            setModsWindowOpen(false);
            break;
        case SKY_WINDOW_TAB_IDS.cloud:
            setCtspaceWindowOpen(false);
            break;
        case SKY_WINDOW_TAB_IDS.terminal:
            setTerminalWindowOpen(false);
            break;
        case SKY_WINDOW_TAB_IDS.trash:
            setTrashWindowOpen(false);
            break;
        default:
            break;
        }
    };

    // Dock 右键菜单头项：已关闭的固定窗口打开；最小化/已打开的实例
    // 统一交给 openSkyWindow 恢复并置顶。
    const openSkyFixedWindow = windowId => {
        updateWindowTabState(windowId, SKY_WINDOW_STATE_OPEN);
        const openers = {
            [SKY_WINDOW_TAB_IDS.files]: () => setProjectFsOpen(true),
            [SKY_WINDOW_TAB_IDS.ai]: () => setAiWindowOpen(true),
            [SKY_WINDOW_TAB_IDS.mods]: () => setModsWindowOpen(true),
            [SKY_WINDOW_TAB_IDS.cloud]: () => setCtspaceWindowOpen(true),
            [SKY_WINDOW_TAB_IDS.terminal]: () => setTerminalWindowOpen(true),
            [SKY_WINDOW_TAB_IDS.trash]: () => setTrashWindowOpen(true),
            [SKY_WINDOW_TAB_IDS.difficulty]: () => setDifficultyWindowOpen(true)
        };
        const open = openers[windowId];
        if (open) openSkyWindow(windowId, open);
    };

    const handleSkyDockMenuOpen = () => {
        if (!skyDockMenu) return;
        const {windowId, isFixed, state} = skyDockMenu;
        const entry = skyWindowEntriesRef.current.find(item => item.id === windowId);
        if (state === SKY_WINDOW_STATE_CLOSED) {
            if (isFixed) {
                openSkyFixedWindow(windowId);
            } else if (entry && typeof entry.activate === 'function') {
                entry.activate();
            }
            return;
        }
        // 最小化/已打开的窗口统一走登记表：恢复、置顶一次完成。
        if (!openSkyWindow(windowId) && state === SKY_WINDOW_STATE_MINIMIZED) {
            requestSkyWindowRestore(windowId);
        }
    };

    const handleSkyDockContextMenu = event => {
        if (!hasSkyDock) return;
        const button = event.target.closest('[data-window-id]');
        if (!button || !event.currentTarget.contains(button)) return;
        event.preventDefault();
        event.stopPropagation();

        const windowId = button.dataset.windowId;
        if (!windowId) return;
        // 固定锚点：菜单不跟随鼠标坐标，始终从该 Dock 图标右侧展开，
        // 顶边与图标顶边对齐（Y 轴同高）。
        const anchorRect = button.getBoundingClientRect();
        const menuGap = 8;
        const isFixed = SKY_FIXED_WINDOW_TAB_ID_SET.has(windowId);
        const liveEntry = skyWindowEntries.find(entry => entry.id === windowId);
        const fixedMeta = SKY_FIXED_WINDOW_META[windowId];
        const buttonState = button.dataset.windowState || (liveEntry && liveEntry.state) ||
            SKY_WINDOW_STATE_CLOSED;
        const isRunWindow = windowId === SKY_RUN_WINDOW_ID;
        const pinned = isFixed || pinnedWindowIdSet.has(windowId);

        setSkyDockMenu({
            x: Math.round(anchorRect.right + menuGap),
            y: Math.round(anchorRect.top),
            windowId,
            title: (liveEntry && liveEntry.title) || (fixedMeta && fixedMeta.title) ||
                button.title || windowId,
            icon: (liveEntry && liveEntry.icon) || (fixedMeta && fixedMeta.icon) ||
                SKY_DEFAULT_WINDOW_ICON,
            iconColor: !!(liveEntry && liveEntry.iconColor),
            state: buttonState,
            isFixed,
            pinned,
            // 运行是系统型临时窗口：不提供固定到 Dock 的入口，也不参与最小化。
            // 账号授权 / 登录窗口同理，见 SKY_UNPINNABLE_WINDOW_ID_SET。
            showPin: !isRunWindow && !SKY_UNPINNABLE_WINDOW_ID_SET.has(windowId),
            canPin: !isRunWindow && !SKY_UNPINNABLE_WINDOW_ID_SET.has(windowId) && !isFixed &&
                (pinned || (!!liveEntry && buttonState !== SKY_WINDOW_STATE_CLOSED)),
            canClose: buttonState !== SKY_WINDOW_STATE_CLOSED
        });
    };

    const handleSkyDockMenuTogglePin = () => {
        if (!skyDockMenu || skyDockMenu.isFixed) return;
        const {windowId} = skyDockMenu;
        if (isSkyWindowPinned(windowId)) {
            unpinSkyWindow(windowId);
            return;
        }
        const entry = skyWindowEntriesRef.current.find(item => item.id === windowId);
        if (!entry) return;
        pinSkyWindow({
            id: entry.id,
            title: entry.title,
            icon: entry.icon,
            iconColor: entry.iconColor
        });
    };

    const handleSkyDockMenuClose = () => {
        if (!skyDockMenu) return;
        const {windowId, isFixed} = skyDockMenu;
        if (isFixed) {
            closeSkyFixedWindow(windowId);
            return;
        }
        const entry = skyWindowEntriesRef.current.find(item => item.id === windowId);
        if (!entry) return;
        // 右键「关闭窗口」是显式关闭：先把固定状态撤掉，避免留下一个
        // 已无法重新启动的固定图标；固定带来的「关闭后仍留在 Dock」只
        // 作用于窗口标题栏的关闭（由 Win11Window 收进 Dock）。
        if (isSkyWindowPinned(windowId)) {
            unpinSkyWindow(windowId);
        }
        if (entry.close) entry.close();
    };

    return (<MediaQuery minWidth={unconstrainedWidth}>{isUnconstrained => {
        const stageSize = resolveStageSize(stageSizeMode, isUnconstrained);
        // 窗口化布局中预览窗口自动匹配舞台尺寸，舞台按用户选择的大小模式
        // 直接渲染自然尺寸（不再套用旧版受宽度约束的 large/constrained 样式）。
        const windowStageSize = skyWindowized ? stageSizeMode : stageSize;

        const alwaysEnabledModals = (
            <React.Fragment>
                {<AccountLoginHost />}
                <TWSecurityManager securityManager={securityManager} />
                <TWRestorePointManager />
                {usernameModalVisible && <TWUsernameModal />}
                {settingsModalVisible && <TWSettingsModal />}
                {customExtensionModalVisible && <TWCustomExtensionModal />}
                {fontsModalVisible && <TWFontsModal />}
                {unknownPlatformModalVisible && <TWUnknownPlatformModal />}
                {invalidProjectModalVisible && <TWInvalidProjectModal />}
                {/* SKYEditor：独立于原有 Alerts / InlineMessages 的右下角通知通道 */}
                {<SkyNotificationHost />}
            </React.Fragment>
        );

        // ── 窗口化布局复用节点（同一批 React 元素只渲染一次，避免重挂） ──
        const blocksNode = (
            <Blocks
                key={`${blocksId}/${theme.blocks}`}
                canUseCloud={canUseCloud}
                grow={1}
                isVisible={blocksTabVisible}
                options={{
                    media: `${basePath}static/${theme.getBlocksMediaFolder()}/`
                }}
                paletteHostRef={skyWindowized ? paletteHostRef : undefined}
                stageSize={stageSize}
                onOpenCustomExtensionModal={onOpenCustomExtensionModal}
                theme={theme}
                vm={vm}
            />
        );
        // 保留 .blocks-wrapper 包裹层：hide-flyout 等 addon 会查找该容器插入占位元素，
        // 缺少它会在初始化时直接抛 appendChild of null。
        const workspaceNode = (
            <Box className={styles.blocksWrapper}>
                {blocksNode}
            </Box>
        );
        const extensionButtonNode = (
            <Box className={styles.extensionButtonContainer}>
                <button
                    className={styles.extensionButton}
                    title={intl.formatMessage(messages.addExtension)}
                    onClick={handleSkyExtensionButtonClick}
                >
                    <img
                        className={styles.extensionButtonIcon}
                        draggable={false}
                        src={addExtensionIcon}
                    />
                </button>
            </Box>
        );
        const watermarkNode = (
            <Box className={styles.watermark}>
                <Watermark />
            </Box>
        );
        const stageNode = (
            <StageWrapper
                isFullScreen={isFullScreen}
                isRendererSupported={isRendererSupported()}
                isRtl={isRtl}
                stageSize={windowStageSize}
                vm={vm}
            />
        );
        const spritesNode = (
            <Box className={styles.targetWrapper}>
                <TargetPane
                    onOpenInFileManager={handleOpenInFileManager}
                    stageSize={stageSize}
                    vm={vm}
                />
            </Box>
        );
        const backpackNode = backpackVisible ? (
            <Backpack
                host={backpackHost}
                onOpenBackpackWindow={handleOpenBackpackInFileManager}
            />
        ) : null;
        const emptyWindowTabPanels = skyWindowized ? (
            <React.Fragment>
                <TabPanel className={tabClassNames.tabPanel} />
                <TabPanel className={tabClassNames.tabPanel} />
                <TabPanel className={tabClassNames.tabPanel} />
                <TabPanel className={classNames(tabClassNames.tabPanel, styles.skyVariablePanel)} />
                {hasProjectCodeTab ? (
                    <TabPanel className={classNames(tabClassNames.tabPanel, styles.skyProjectCodePanel)} />
                ) : null}
            </React.Fragment>
        ) : null;
        // 非代码标签页（造型 / 声音 / 变量 / 项目代码）：窗口化时作为浮层覆盖
        // 「积木栏 + 代码区」的联合区域，底层 Blocks 继续挂载不卸载。
        // 这里直接复用 .tab-panel / .is-selected 样式按 safeActiveTabIndex 显隐，
        // 避免再挂一套没有 TabList 的 react-tabs（会报 Tab/TabPanel 数量不匹配）。
        const skyTabOverlayNode = skyWindowized ? (
            <div className={styles.skyTabOverlayPanels}>
                <div className={classNames(
                    tabClassNames.tabPanel,
                    safeActiveTabIndex === 0 ? tabClassNames.tabPanelSelected : null
                )} />
                <div className={classNames(
                    tabClassNames.tabPanel,
                    safeActiveTabIndex === 1 ? tabClassNames.tabPanelSelected : null
                )}>
                    {costumesTabVisible ? <CostumeTab
                        assetFocusRequest={assetFocusRequest && assetFocusRequest.assetType === 'costume' ?
                            assetFocusRequest : null}
                        sky3dFocusRequest={sky3dFocusRequest}
                        onOpenInFileManager={handleOpenAssetInFileManager}
                        vm={vm}
                    /> : null}
                </div>
                <div className={classNames(
                    tabClassNames.tabPanel,
                    safeActiveTabIndex === 2 ? tabClassNames.tabPanelSelected : null
                )}>
                    {(soundsTabVisible || musicEditorMounted) ? <SkyMusicEditorEmbed flush /> : null}
                </div>
                <div className={classNames(
                    tabClassNames.tabPanel,
                    styles.skyVariablePanel,
                    safeActiveTabIndex === 3 ? tabClassNames.tabPanelSelected : null
                )}>
                    {/* 变量管理面板：内容由 variable-manager 插件注入到该容器 */}
                </div>
                {hasProjectCodeTab ? (
                    <div className={classNames(
                        tabClassNames.tabPanel,
                        styles.skyProjectCodePanel,
                        safeActiveTabIndex === PROJECT_CODE_TAB_INDEX ? tabClassNames.tabPanelSelected : null
                    )}>
                        {projectCodeMounted ? (
                            <ProjectCodeView
                                active={!isSkyHome && safeActiveTabIndex === PROJECT_CODE_TAB_INDEX}
                                projectTitle={projectTitle}
                                vm={vm}
                            />
                        ) : null}
                    </div>
                ) : null}
            </div>
        ) : null;

        return isPlayerOnly ? (
            <React.Fragment>
                {/* TW: When the window is fullscreen, use an element to display the background color */}
                {/* The default color for transparency is inconsistent between browsers and there isn't an existing */}
                {/* element for us to style that fills the entire screen. */}
                {isWindowFullScreen ? (
                    <div
                        className={styles.fullscreenBackground}
                        style={{
                            backgroundColor: fullscreenBackgroundColor
                        }}
                    />
                ) : null}
                <StageWrapper
                    isFullScreen={isFullScreen}
                    isEmbedded={isEmbedded}
                    isRendererSupported={isRendererSupported()}
                    isRtl={isRtl}
                    loading={loading}
                    stageSize={STAGE_SIZE_MODES.full}
                    vm={vm}
                >
                    {alertsVisible ? (
                        <Alerts className={styles.alertsContainer} />
                    ) : null}
                </StageWrapper>
                {alwaysEnabledModals}
            </React.Fragment>
        ) : (
            <Box
                className={classNames(
                    styles.pageWrapper,
                    isSkyHome ? styles.pageWrapperHome : null
                )}
                dir={isRtl ? 'rtl' : 'ltr'}
                style={{
                    minWidth: isSkyHome ? 0 : 1024 + Math.max(0, customStageSize.width - 480),
                    minHeight: 640 + Math.max(0, customStageSize.height - 360)
                }}
                {...componentProps}
            >
                {alwaysEnabledModals}
                {telemetryModalVisible ? (
                    <TelemetryModal
                        isRtl={isRtl}
                        isTelemetryEnabled={isTelemetryEnabled}
                        onCancel={onTelemetryModalCancel}
                        onOptIn={onTelemetryModalOptIn}
                        onOptOut={onTelemetryModalOptOut}
                        onRequestClose={onRequestCloseTelemetryModal}
                        onShowPrivacyPolicy={onShowPrivacyPolicy}
                    />
                ) : null}
                {loading ? (
                    <Loader isFullScreen />
                ) : null}
                {isCreating ? (
                    <Loader
                        isFullScreen
                        messageId="gui.loader.creating"
                    />
                ) : null}
                {isBrowserSupported() ? null : (
                    <BrowserModal
                        isRtl={isRtl}
                        onClickDesktopSettings={onClickDesktopSettings}
                    />
                )}
                {tipsLibraryVisible ? (
                    <TipsLibrary />
                ) : null}
                {cardsVisible ? (
                    <Cards />
                ) : null}
                {alertsVisible ? (
                    <Alerts className={styles.alertsContainer} />
                ) : null}
                {connectionModalVisible ? (
                    <ConnectionModal
                        vm={vm}
                    />
                ) : null}
                {costumeLibraryVisible ? (
                    <CostumeLibrary
                        vm={vm}
                        onRequestClose={onRequestCloseCostumeLibrary}
                    />
                ) : null}
                {backdropLibraryVisible ? (
                    <BackdropLibrary
                        vm={vm}
                        onRequestClose={onRequestCloseBackdropLibrary}
                    />
                ) : null}
                {/* SKYEditor 主题下「声音」页已整体替换为音乐编辑器窗口：旧声音页不再挂载，
                    录音弹窗（积木分类里的录音按钮）改由 GUI 根级渲染，保证录音功能仍可用。 */}
                {(uiTheme === 'sky-editor' && soundRecorderVisible) ? (
                    <RecordModal onNewSound={() => {}} />
                ) : null}
                <MenuBar
                    accountNavOpen={accountNavOpen}
                    authorId={authorId}
                    authorThumbnailUrl={authorThumbnailUrl}
                    authorUsername={authorUsername}
                    canChangeLanguage={canChangeLanguage}
                    canChangeTheme={canChangeTheme}
                    canCreateCopy={canCreateCopy}
                    canCreateNew={canCreateNew}
                    canEditTitle={canEditTitle}
                    canManageFiles={canManageFiles}
                    canRemix={canRemix}
                    canSave={canSave}
                    canShare={canShare}
                    className={styles.menuBarPosition}
                    enableCommunity={enableCommunity}
                    isShared={isShared}
                    isTotallyNormal={isTotallyNormal}
                    logo={logo}
                    renderLogin={renderLogin}
                    showComingSoon={showComingSoon}
                    showOpenFilePicker={showOpenFilePicker}
                    showSaveFilePicker={showSaveFilePicker}
                    onClickAbout={onClickAbout}
                    onClickAccountNav={onClickAccountNav}
                    onClickAddonSettings={onClickAddonSettings}
                    onClickDesktopSettings={onClickDesktopSettings}
                    onClickNewWindow={onClickNewWindow}
                    onClickPackager={onClickPackager}
                    onClickLogo={onClickLogo}
                    onCloseAccountNav={onCloseAccountNav}
                    onLogOut={onLogOut}
                    onOpenRegistration={onOpenRegistration}
                    onProjectTelemetryEvent={onProjectTelemetryEvent}
                    onSeeCommunity={onSeeCommunity}
                    onShare={onShare}
                    onStartSelectingFileUpload={onStartSelectingFileUpload}
                    onToggleLoginOpen={onToggleLoginOpen}
                />
                {/* SKYEditor：项目标签栏（仅 sky-editor 皮肤、非全屏时出现）。
                    每个标签页持有一份 sb3 快照，切换时换入同一个 VM。 */}
                {(uiTheme === 'sky-editor' && !isFullScreen) ? (
                    <ProjectTabs hasDock={hasSkyDock} />
                ) : null}
                <Box
                    className={classNames(
                        styles.bodyWrapper,
                        isSkyHome ? styles.bodyWrapperHome : null
                    )}
                >
                    {/* 首页时编辑器不卸载，只把主布局移出可视层：Blockly、舞台和
                        插件仍按启动期完成初始化，切回项目不需要重新建工作区。 */}
                    <Box
                        className={classNames(
                            styles.flexWrapper,
                            hasSkyDock ? styles.flexWrapperWithDock : null
                        )}
                    >
                        {/* 非竖向布局时追加 editorWrapperNoSidebar：
                            左侧竖栏不存在，gui.css 据此把「竖栏宽度 / 竖栏占位」
                            两个 CSS 变量的取值清零 —— 分割线（::after）随之不再
                            绘制，背包（另一个 CSS Module）通过继承这两个变量自动
                            取消 58px 避让、向左贴合。 */}
                        <Box className={classNames(
                            styles.editorWrapper,
                            isSkyVertical ? null : styles.editorWrapperNoSidebar
                        )}>
                            <Tabs
                                forceRenderTabPanel
                                className={classNames(
                                    tabClassNames.tabs,
                                    skyWindowized ? (isSkyVertical ?
                                        styles.skyWindowTabsHidden : styles.skyWindowTabsBar) : null
                                )}
                                selectedIndex={safeActiveTabIndex}
                                selectedTabClassName={tabClassNames.tabSelected}
                                selectedTabPanelClassName={tabClassNames.tabPanelSelected}
                                onSelect={onActivateTab}
                            >
                                <SkyDock active={hasSkyDock} isHome={isSkyHome}>
                                    <TabList
                                        className={classNames(
                                            tabClassNames.tabList,
                                            isSkyHome ? styles.skyDockHome : null,
                                            (uiTheme === 'sky-editor' && !isFullScreen && !isSkyHome) ?
                                                styles.skyDockWithStatusBar : null
                                        )}
                                        onClick={hasSkyDock ? handleSkyDockTabClick : undefined}
                                        onContextMenu={hasSkyDock ? handleSkyDockContextMenu : undefined}
                                    >
                                    <Tab className={classNames(tabClassNames.tab, 'sky-project-only')}>
                                        {renderSkyTabIcon(codeIcon())}
                                        <FormattedMessage
                                            defaultMessage="Code"
                                            description="Button to get to the code panel"
                                            id="gui.gui.codeTab"
                                        />
                                    </Tab>
                                    <Tab
                                        className={classNames(tabClassNames.tab, 'sky-project-only')}
                                        onClick={onActivateCostumesTab}
                                    >
                                        {renderSkyTabIcon(costumesIcon())}
                                        {targetIsStage ? (
                                            <FormattedMessage
                                                defaultMessage="Backdrops"
                                                description="Button to get to the backdrops panel"
                                                id="gui.gui.backdropsTab"
                                            />
                                        ) : (
                                            <FormattedMessage
                                                defaultMessage="Costumes"
                                                description="Button to get to the costumes panel"
                                                id="gui.gui.costumesTab"
                                            />
                                        )}
                                    </Tab>
                                    {/* SKYEditor：「声音」标签。与「代码 / 造型 / 变量」一样是原生内容标签
                                        （原生 <Tab>，占下标 2）；SKYEditor 主题下它的面板内容整体替换为
                                        Gandi3 音乐编辑器（见下方 TabPanel），不再弹窗。
                                        其它主题（经典 / Azure / Bilup）仍保留原声音标签页。 */}
                                    <Tab
                                        className={classNames(tabClassNames.tab, 'sky-project-only')}
                                        onClick={onActivateSoundsTab}
                                    >
                                        {renderSkyTabIcon(soundsIcon())}
                                        <FormattedMessage
                                            defaultMessage="Sounds"
                                            description="Button to get to the sounds panel"
                                            id="gui.gui.soundsTab"
                                        />
                                    </Tab>
                                    {(uiTheme === 'sky-editor') && renderSkyContentTab({
                                        key: 'sky-variables-tab',
                                        className: 'sky-project-only',
                                        icon: variablesIcon(),
                                        label: (
                                            <FormattedMessage
                                                defaultMessage="Variables"
                                                description="Button to get to the variables manager panel"
                                                id="gui.gui.variablesTab"
                                            />
                                        )
                                    })}
                                    {/* SKYEditor 左侧 Dock「代码」内容标签（下标 4，仅竖向布局）：
                                        只读展示当前项目的 ${项目名}.js（与文件管理器同源，vm.toJSON()），
                                        带 2 空格缩进、行号与语法着色。横向标签栏不追加，避免与首页积木标签重名。 */}
                                    {hasProjectCodeTab && renderSkyContentTab({
                                        key: 'sky-project-code-tab',
                                        className: 'sky-project-only',
                                        icon: skyCodeIcon,
                                        label: (
                                            <FormattedMessage
                                                defaultMessage="代码"
                                                description="Button to get to the project code panel"
                                                id="gui.gui.projectCodeTab"
                                            />
                                        )
                                    })}
                                    {/* SKYEditor：项目文件管理（竖向侧边栏）。
                                        项目结构 / 造型 / 声音按文件树展示，右键可下载原始资源；
                                        原舞台中央的测试悬浮按钮已移除，统一由这里进入。 */}
                                    {(uiTheme === 'sky-editor') && renderSkyActionTab({
                                        key: 'sky-files-tab',
                                        icon: skyFilesIcon,
                                        title: '文件管理',
                                        label: (
                                            <FormattedMessage
                                                defaultMessage="文件管理"
                                                description="Button to open the project file manager"
                                                id="gui.gui.filesTab"
                                            />
                                        ),
                                        onClick: handleSkySidebarFiles,
                                        windowId: SKY_WINDOW_TAB_IDS.files,
                                        appId: SKY_WINDOW_TAB_IDS.files,
                                        windowCount: skyWindowGroupCounts[SKY_WINDOW_TAB_IDS.files] ||
                                            (projectFsOpen ? 1 : 0),
                                        windowState: getSkyWindowTabState(
                                            SKY_WINDOW_TAB_IDS.files,
                                            projectFsOpen
                                        )
                                    })}
                                    {(uiTheme === 'sky-editor' && tabLayout === 'vertical') && renderSkyActionTab({
                                        key: 'sky-search-tab',
                                        icon: searchIcon,
                                        title: intl.formatMessage({id: 'gui.gui.searchTab', defaultMessage: '搜索'}),
                                        label: (
                                            <FormattedMessage
                                                defaultMessage="搜索"
                                                description="Button to open the search window"
                                                id="gui.gui.searchTab"
                                            />
                                        ),
                                        onClick: handleSkySidebarSearch
                                    })}
                                    {/* SKY Agent 标签：横向 / 竖向标签栏都要有入口。
                                        布局差异全部由 CSS 负责（竖向=纯图标方块，
                                        横向=图标+文字），组件层不再按 tabLayout 分支；
                                        它是 <button>，不占 <Tab>/<TabPanel> 的序号，
                                        横向渲染也不会打乱 tab 索引。 */}
                                    {(uiTheme === 'sky-editor') && renderSkyActionTab({
                                        key: 'sky-ai-tab',
                                        icon: skyAiIcon,
                                        title: intl.formatMessage({id: 'gui.gui.aiTab', defaultMessage: 'SKY Agent'}),
                                        label: (
                                            <FormattedMessage
                                                defaultMessage="SKY Agent"
                                                description="Button to open the AI assistant window"
                                                id="gui.gui.aiTab"
                                            />
                                        ),
                                        onClick: handleSkySidebarAi,
                                        windowId: SKY_WINDOW_TAB_IDS.ai,
                                        windowState: getSkyWindowTabState(
                                            SKY_WINDOW_TAB_IDS.ai,
                                            aiWindowOpen
                                        )
                                    })}
                                    {/* SKY Mods：把扩展 / 插件 / 素材库收进一扇窗。原插件、扩展、素材入口也统一打开这里。 */}
                                    {(uiTheme === 'sky-editor') && renderSkyActionTab({
                                        key: 'sky-mods-tab',
                                        icon: skyModsIcon,
                                        title: 'SKY Mods',
                                        label: 'Mods',
                                        onClick: handleSkySidebarMods,
                                        windowId: SKY_WINDOW_TAB_IDS.mods,
                                        windowState: getSkyWindowTabState(
                                            SKY_WINDOW_TAB_IDS.mods,
                                            modsWindowOpen
                                        )
                                    })}
                                    {/* SKYEditor：项目难度入口。生成 Dr.Scratch 七维评估分享卡。 */}
                                    {(uiTheme === 'sky-editor') && renderSkyActionTab({
                                        key: 'sky-difficulty-tab',
                                        icon: skyDifficultyIcon,
                                        title: '项目难度',
                                        label: '难度',
                                        onClick: handleSkySidebarDifficulty,
                                        windowId: SKY_WINDOW_TAB_IDS.difficulty,
                                        windowState: getSkyWindowTabState(
                                            SKY_WINDOW_TAB_IDS.difficulty,
                                            difficultyWindowOpen
                                        )
                                    })}
                                    {/* SKYEditor：指向云盘入口。PointerE 账号授权，登录一次后续复用。 */}
                                    {(uiTheme === 'sky-editor') && renderSkyActionTab({
                                        key: 'sky-cloud-tab',
                                        icon: skyCloudIcon,
                                        title: '指向云盘',
                                        label: '云盘',
                                        onClick: handleSkySidebarCloud,
                                        windowId: SKY_WINDOW_TAB_IDS.cloud,
                                        windowState: getSkyWindowTabState(
                                            SKY_WINDOW_TAB_IDS.cloud,
                                            ctspaceWindowOpen
                                        )
                                    })}
                                    {/* SKYEditor：终端入口。浏览器虚拟 /repo 工作区，支持文件与 Git 命令。 */}
                                    {(uiTheme === 'sky-editor') && renderSkyActionTab({
                                        key: 'sky-terminal-tab',
                                        icon: skyTerminalIcon,
                                        title: '终端',
                                        label: '终端',
                                        onClick: handleSkySidebarTerminal,
                                        windowId: SKY_WINDOW_TAB_IDS.terminal,
                                        windowState: getSkyWindowTabState(
                                            SKY_WINDOW_TAB_IDS.terminal,
                                            terminalWindowOpen
                                        )
                                    })}
                                    {/* 动态窗口入口：任何没有固定侧栏入口的已打开窗口，
                                        都会把自己的图标补到这里；最小化时保留图标并缩短状态条。 */}
                                    {dockDynamicWindows.map(entry => {
                                        const entryPinned = pinnedWindowIdSet.has(entry.id);
                                        return renderSkyActionTab({
                                            key: `sky-window-tab-${entry.id}`,
                                            icon: entry.icon || SKY_DEFAULT_WINDOW_ICON,
                                            iconColor: entry.iconColor,
                                            title: entry.state === SKY_WINDOW_STATE_MINIMIZED ?
                                                `${entry.title}（已最小化）` :
                                                (entryPinned ? `${entry.title}（已固定）` : entry.title),
                                            hoverLabel: entry.title,
                                            label: entry.title,
                                            onClick: () => handleSkyDynamicWindowTab(entry),
                                            className: classNames(
                                                styles.skyDynamicWindowTab,
                                                'sky-project-only',
                                                entryPinned ? styles.skyDynamicWindowTabPinned : null,
                                                entry.state === SKY_WINDOW_STATE_CLOSED ?
                                                    styles.skyDynamicWindowTabClosing :
                                                    null
                                            ),
                                            pinned: entryPinned,
                                            windowId: entry.id,
                                            appId: entry.appId || entry.id,
                                            windowCount: skyWindowGroupCounts[entry.appId || entry.id] || 1,
                                            windowState: entry.state
                                        });
                                    })}
                                    {/* 回收站入口固定在 Dock 最下方，与上方常规图标分区；
                                        删除角色 / 造型 / 背景 / 声音后自动收集。 */}
                                    {isSkyVertical && renderSkyActionTab({
                                        key: 'sky-trash-tab',
                                        icon: skyTrashIcon,
                                        title: '回收站',
                                        label: (
                                            <FormattedMessage
                                                defaultMessage="回收站"
                                                description="Button to open the project trash window"
                                                id="gui.gui.trashTab"
                                            />
                                        ),
                                        onClick: handleSkySidebarTrash,
                                        onContextMenu: handleSkyTrashContextMenu,
                                        className: classNames(styles.skyTrashTab, 'sky-project-only'),
                                        badge: trashCount,
                                        windowId: SKY_WINDOW_TAB_IDS.trash,
                                        windowState: getSkyWindowTabState(
                                            SKY_WINDOW_TAB_IDS.trash,
                                            trashWindowOpen
                                        )
                                    })}
                                    </TabList>
                                </SkyDock>
                                {skyWindowized ? emptyWindowTabPanels : (
                                    <React.Fragment>
                                        <TabPanel className={tabClassNames.tabPanel}>
                                            {workspaceNode}
                                            {extensionButtonNode}
                                            {watermarkNode}
                                        </TabPanel>
                                        <TabPanel className={tabClassNames.tabPanel}>
                                            {costumesTabVisible ? <CostumeTab
                                                assetFocusRequest={assetFocusRequest && assetFocusRequest.assetType === 'costume' ?
                                                    assetFocusRequest : null}
                                                sky3dFocusRequest={sky3dFocusRequest}
                                                onOpenInFileManager={handleOpenAssetInFileManager}
                                                vm={vm}
                                            /> : null}
                                        </TabPanel>
                                        {/* 「声音」标签页（下标 2）。
                                            SKYEditor 主题：整个面板内容 = Gandi3 MIDI 音乐编辑器（iframe 无边框铺满面板，
                                            不再有原声音页的声音列表 / 波形 / 效果按钮，也不弹窗）；
                                            首次选中时挂载，之后保持挂载（切走再切回不重新加载）。
                                            其它主题：保持原声音标签页不变。 */}
                                        {(uiTheme === 'sky-editor') ? (
                                            <TabPanel className={tabClassNames.tabPanel}>
                                                {(soundsTabVisible || musicEditorMounted) ? <SkyMusicEditorEmbed flush /> : null}
                                            </TabPanel>
                                        ) : (
                                            <TabPanel className={tabClassNames.tabPanel}>
                                                {soundsTabVisible ? <SoundTab
                                                    assetFocusRequest={
                                                        assetFocusRequest && assetFocusRequest.assetType === 'sound' ?
                                                            assetFocusRequest : null
                                                    }
                                                    onOpenInFileManager={handleOpenAssetInFileManager}
                                                    vm={vm}
                                                /> : null}
                                            </TabPanel>
                                        )}
                                        {(uiTheme === 'sky-editor') && (
                                            <TabPanel className={classNames(tabClassNames.tabPanel, styles.skyVariablePanel)}>
                                                {/* 变量管理面板：内容由 variable-manager 插件注入到该容器 */}
                                            </TabPanel>
                                        )}
                                        {hasProjectCodeTab && (
                                            <TabPanel className={classNames(tabClassNames.tabPanel, styles.skyProjectCodePanel)}>
                                                {projectCodeMounted ? (
                                                    <ProjectCodeView
                                                        active={!isSkyHome && safeActiveTabIndex === PROJECT_CODE_TAB_INDEX}
                                                        projectTitle={projectTitle}
                                                        vm={vm}
                                                    />
                                                ) : null}
                                            </TabPanel>
                                        )}
                                    </React.Fragment>
                                )}
                            </Tabs>
                            {skyWindowized ? (
                                <EditorLayout
                                    backpackNode={backpackNode}
                                    isStageFullScreen={isFullScreen}
                                    layoutMode={editorUiLayout === LAYOUT_MODES.GANDI3 ?
                                        LAYOUT_MODES.GANDI3 : LAYOUT_MODES.TURBOWARP}
                                    paletteExtras={extensionButtonNode}
                                    paletteHostRef={paletteHostRef}
                                    stageNode={stageNode}
                                    spritesNode={spritesNode}
                                    tabOverlayActive={safeActiveTabIndex !== 0}
                                    tabOverlayNode={skyTabOverlayNode}
                                    withDock={hasSkyDock}
                                    workspaceExtras={watermarkNode}
                                    workspaceNode={workspaceNode}
                                />
                            ) : (
                                <React.Fragment>
                                    {backpackNode}
                                    <Box className={classNames(styles.stageAndTargetWrapper, styles[stageSize])}>
                                        {stageNode}
                                        {spritesNode}
                                    </Box>
                                </React.Fragment>
                            )}
                        </Box>
                    </Box>
                    {isSkyHome ? (
                        <React.Fragment>
                            <div
                                aria-hidden="true"
                                className={styles.homeEditorCover}
                            />
                            <HomePage
                            activeId={openProjects.activeProjectId}
                            hasDock={hasSkyDock}
                            projectTabs={openProjects.projects}
                            onNewProject={requestNewProjectDialog}
                            onOpenProjectFile={requestOpenProjectFile}
                            onSelectTab={requestActivateOpenProject}
                            />
                        </React.Fragment>
                    ) : null}
                </Box>
                {(uiTheme === 'sky-editor' && !isFullScreen) ? (
                    <SkyStatusBar hidden={isSkyHome} />
                ) : null}
                {/* 远程协作已改为窗口形式（工具 → 远程协作）。
                    addon 仍按 [class*='skyRemoteCoopPanel'] 找挂载点，所以这里保留
                    一个常驻且不可见的宿主：addon 的根节点平时待在这里（保持连接、
                    保持状态），窗口打开时由窗口把它搬进 body，关闭时搬回。
                    注意：class 名不要改，改了 addon 会找不到挂载点。 */}
                {(uiTheme === 'sky-editor') && (
                    <div
                        aria-hidden="true"
                        className={styles.skyRemoteCoopPanel}
                    />
                )}
                <DragLayer />
                {<MusicPlayerWindow />}
                {skySearchOpen && (
                    <SkySpotlightSearch
                        vm={vm}
                        projectTitle={projectTitle}
                        isHome={isSkyHome}
                        onClose={() => setSkySearchOpen(false)}
                        onOpenAudio={handleSkySearchOpenAudio}
                        onOpenFile={handleSkySearchOpenFile}
                        onOpenImage={handleSkySearchOpenImage}
                        onOpenProjectCode={handleSkySearchOpenCode}
                        onOpenSetting={handleOpenSettings}
                        onOpenSprite={handleSkySearchOpenSprite}
                    />
                )}
                {/* SKYEditor：「运行」窗口。Alt+R 打开，同时以动态窗口出现在 Dock；
                    不可最小化，Dock 右键菜单不提供固定入口。 */}
                {(runDialogOpen) && (
                    <SkyRunDialog
                        focusRequest={runDialogFocusRequest}
                        onClose={handleRunDialogClose}
                        onOpenFiles={handleRunOpenFiles}
                        onOpenSettings={handleRunOpenSettings}
                        onOpenTerminal={handleRunOpenTerminal}
                    />
                )}
                {/* SKY Agent 功能卡片：把真实设置控件 Portal 到对话卡片宿主里（常驻，无自己的 DOM） */}
                <SkyAgentControlBridge />
                {(aiWindowOpen) && (
                    <SkyAiWindow vm={vm} onClose={() => setAiWindowOpen(false)} onReveal={handleSkySearchOpenFile} />
                )}
                {/* SKYEditor：SKY Mods 窗口——扩展 / 插件 / 素材库统一入口 */}
                {(modsWindowOpen) && (
                    <SkyModsWindow
                        request={modsWindowRequest}
                        vm={vm}
                        onClose={() => {
                            setModsWindowOpen(false);
                            setModsWindowRequest(null);
                        }}
                    />
                )}
                {/* SKYEditor：SKYEditor扩展制作器独立窗口（扩展库侧栏「制作扩展」按钮打开；
                    iframe 托管 /static/skyeditor-extensions-editor/，支持热重载与在新标签页打开） */}
                {(extensionsEditorOpen) && (
                    <SkyExtensionsEditorWindow vm={vm} onClose={() => setExtensionsEditorOpen(false)} />
                )}
                {/* SKYEditor：项目难度分享卡窗口 */}
                {(difficultyWindowOpen) && (
                    <SkyDifficultyWindow
                        vm={vm}
                        projectTitle={projectTitle}
                        onClose={() => setDifficultyWindowOpen(false)}
                    />
                )}
                {/* SKYEditor：创客次元云盘窗口（上传 / 直链 / 删除） */}
                {(ctspaceWindowOpen) && (
                    <SkyCtspaceWindow
                        vm={vm}
                        projectTitle={projectTitle}
                        onClose={() => setCtspaceWindowOpen(false)}
                    />
                )}
                {/* SKYEditor：终端窗口（Dock「终端」入口；终端引擎在窗口内部按需加载） */}
                {(terminalWindowOpen) && (
                    <SkyTerminalWindow
                        vm={vm}
                        projectTitle={projectTitle}
                        onClose={() => setTerminalWindowOpen(false)}
                    />
                )}
                {/* SKYEditor：项目文件管理窗口（侧边栏「文件管理」+ Agent「工作区文件」共用一份状态） */}
                {(projectFsOpen) && (
                    <ProjectFsWindow
                        vm={vm}
                        projectTitle={projectTitle}
                        revealRequest={projectFsReveal}
                        sectionRequest={projectFsSectionRequest}
                        onClose={handleProjectFsClose}
                        onEditAsset={handleProjectFsEditAsset}
                        onEditCode={handleProjectFsEditCode}
                        onOpenSettings={handleOpenSettings}
                        onRenameProject={onSetProjectTitle}
                    />
                )}
                {(projectFsCode) && (
                    <ProjectFsCode
                        fileName={projectFsCode.fileName}
                        source={projectFsCode.source}
                        error={projectFsCode.error}
                        description={projectFsCode.description}
                        onSave={handleProjectFsCodeSave}
                        onClose={handleProjectFsCodeClose}
                    />
                )}
                {/* SKYEditor：项目回收站窗口（左侧竖向标签栏最下方入口） */}
                {(trashWindowOpen) && (
                    <ProjectTrashWindow
                        vm={vm}
                        projectTitle={projectTitle}
                        onClose={() => setTrashWindowOpen(false)}
                    />
                )}
                {/* SKYEditor：addon 窗口（调试器等）交给 React 主体系 Win11Window 渲染 */}
                {<SkyAddonWindowHost />}
                {/* SKYEditor：文件夹插件的输入/确认窗口统一走 ThemedWindow */}
                {<SkyFolderDialogHost />}
                {/* SKYEditor：Shift+Tab 窗口切换器（只在有左侧栏的竖向布局启用） */}
                {isSkyVertical ? <SkyWindowSwitcher /> : null}
                {/* SKYEditor：最小化窗口的悬浮缩略图预览 */}
                {isSkyVertical ? (
                    <SkyWindowHoverPreview
                        suppressedWindowId={skyDockMenu ? skyDockMenu.windowId : null}
                    />
                ) : null}
                {/* SKYEditor：Dock 未打开应用的悬浮名称提示（固定在图标右侧） */}
                {isSkyVertical ? <SkyDockHoverLabel /> : null}
                {/* SKYEditor：Dock 窗口按钮右键菜单 */}
                {(skyDockMenu) ? (
                    <SkyDockContextMenu
                        canClose={skyDockMenu.canClose}
                        canPin={skyDockMenu.canPin}
                        extraActions={skyDockMenu.windowId === SKY_WINDOW_TAB_IDS.trash ? [{
                            key: 'clear-trash',
                            label: '清空回收站',
                            title: '清空回收站',
                            icon: (
                                <Trash2
                                    aria-hidden="true"
                                    size={16}
                                    strokeWidth={1.6}
                                />
                            ),
                            onClick: handleSkyTrashClearRequest
                        }] : []}
                        icon={skyDockMenu.icon}
                        iconColor={skyDockMenu.iconColor}
                        onClose={handleSkyDockMenuClose}
                        onDismiss={() => setSkyDockMenu(null)}
                        onOpen={handleSkyDockMenuOpen}
                        onTogglePin={handleSkyDockMenuTogglePin}
                        pinned={skyDockMenu.pinned}
                        showPin={skyDockMenu.showPin !== false}
                        title={skyDockMenu.title}
                        x={skyDockMenu.x}
                        y={skyDockMenu.y}
                    />
                ) : null}
                {/* SKYEditor：清空回收站的确认与结果提示 */}
                {(trashClearDialog) ? (
                    <SkyTrashClearDialog
                        count={trashClearDialog.count}
                        mode={trashClearDialog.mode}
                        onCancel={() => setTrashClearDialog(null)}
                        onConfirm={handleSkyTrashClearConfirm}
                        onDismiss={() => setTrashClearDialog(null)}
                    />
                ) : null}
            </Box>
        );
    }}</MediaQuery>);
};

GUIComponent.propTypes = {
    accountNavOpen: PropTypes.bool,
    activePage: PropTypes.string,
    activeTabIndex: PropTypes.number,
    authorId: PropTypes.oneOfType([PropTypes.string, PropTypes.bool]), // can be false
    authorThumbnailUrl: PropTypes.string,
    authorUsername: PropTypes.oneOfType([PropTypes.string, PropTypes.bool]), // can be false
    backdropLibraryVisible: PropTypes.bool,
    backpackHost: PropTypes.string,
    backpackVisible: PropTypes.bool,
    basePath: PropTypes.string,
    blocksTabVisible: PropTypes.bool,
    blocksId: PropTypes.string,
    canChangeLanguage: PropTypes.bool,
    canChangeTheme: PropTypes.bool,
    canCreateCopy: PropTypes.bool,
    canCreateNew: PropTypes.bool,
    canEditTitle: PropTypes.bool,
    canManageFiles: PropTypes.bool,
    canRemix: PropTypes.bool,
    canSave: PropTypes.bool,
    canShare: PropTypes.bool,
    canUseCloud: PropTypes.bool,
    cardsVisible: PropTypes.bool,
    children: PropTypes.node,
    costumeLibraryVisible: PropTypes.bool,
    costumesTabVisible: PropTypes.bool,
    customStageSize: PropTypes.shape({
        width: PropTypes.number,
        height: PropTypes.number
    }),
    enableCommunity: PropTypes.bool,
    intl: intlShape.isRequired,
    isCreating: PropTypes.bool,
    isEmbedded: PropTypes.bool,
    isFullScreen: PropTypes.bool,
    isPlayerOnly: PropTypes.bool,
    isRtl: PropTypes.bool,
    isShared: PropTypes.bool,
    isWindowFullScreen: PropTypes.bool,
    isTotallyNormal: PropTypes.bool,
    loading: PropTypes.bool,
    logo: PropTypes.string,
    onActivateCostumesTab: PropTypes.func,
    onActivateSoundsTab: PropTypes.func,
    onActivateTab: PropTypes.func,
    onClickAccountNav: PropTypes.func,
    onClickAddonSettings: PropTypes.func,
    onClickDesktopSettings: PropTypes.func,
    onClickNewWindow: PropTypes.func,
    onClickPackager: PropTypes.func,
    onClickLogo: PropTypes.func,
    onCloseAccountNav: PropTypes.func,
    onExtensionButtonClick: PropTypes.func,
    onOpenCustomExtensionModal: PropTypes.func,
    onLogOut: PropTypes.func,
    onOpenRegistration: PropTypes.func,
    onRequestCloseBackdropLibrary: PropTypes.func,
    onRequestCloseCostumeLibrary: PropTypes.func,
    onRequestCloseTelemetryModal: PropTypes.func,
    onSeeCommunity: PropTypes.func,
    onShare: PropTypes.func,
    onShowPrivacyPolicy: PropTypes.func,
    onStartSelectingFileUpload: PropTypes.func,
    onTabSelect: PropTypes.func,
    onTelemetryModalCancel: PropTypes.func,
    onTelemetryModalOptIn: PropTypes.func,
    onTelemetryModalOptOut: PropTypes.func,
    onToggleLoginOpen: PropTypes.func,
    projectTitle: PropTypes.string,
    onSetProjectTitle: PropTypes.func,
    renderLogin: PropTypes.func,
    securityManager: PropTypes.shape({}),
    showComingSoon: PropTypes.bool,
    showOpenFilePicker: PropTypes.func,
    showSaveFilePicker: PropTypes.func,
    soundsTabVisible: PropTypes.bool,
    soundRecorderVisible: PropTypes.bool,
    stageSizeMode: PropTypes.oneOf(Object.keys(STAGE_SIZE_MODES)),
    targetIsStage: PropTypes.bool,
    telemetryModalVisible: PropTypes.bool,
    theme: PropTypes.instanceOf(Theme),
    uiTheme: PropTypes.string,
    tabLayout: PropTypes.string,
    editorUiLayout: PropTypes.oneOf([LAYOUT_MODES.TURBOWARP, LAYOUT_MODES.GANDI3]),
    tipsLibraryVisible: PropTypes.bool,
    usernameModalVisible: PropTypes.bool,
    settingsModalVisible: PropTypes.bool,
    customExtensionModalVisible: PropTypes.bool,
    fontsModalVisible: PropTypes.bool,
    unknownPlatformModalVisible: PropTypes.bool,
    invalidProjectModalVisible: PropTypes.bool,
    vm: PropTypes.instanceOf(VM).isRequired
};
GUIComponent.defaultProps = {
    backpackHost: null,
    backpackVisible: false,
    basePath: './',
    blocksId: 'original',
    canChangeLanguage: true,
    canChangeTheme: true,
    canCreateNew: false,
    canEditTitle: false,
    canManageFiles: true,
    canRemix: false,
    canSave: false,
    canCreateCopy: false,
    canShare: false,
    canUseCloud: false,
    enableCommunity: false,
    isCreating: false,
    isShared: false,
    isTotallyNormal: false,
    loading: false,
    projectTitle: '',
    showComingSoon: false,
    stageSizeMode: STAGE_SIZE_MODES.large
};

const mapStateToProps = state => ({
    activePage: state.scratchGui.projectPage.activePage,
    customStageSize: state.scratchGui.customStageSize,
    isWindowFullScreen: state.scratchGui.tw.isWindowFullScreen,
    // This is the button's mode, as opposed to the actual current state
    blocksId: state.scratchGui.timeTravel.year.toString(),
    stageSizeMode: state.scratchGui.stageSize.stageSize,
    theme: state.scratchGui.theme.theme,
    uiTheme: state.scratchGui.uiTheme,
    tabLayout: state.scratchGui.tabLayout,
    editorUiLayout: state.scratchGui.editorUiLayout,
    // 云盘窗口「上传当前作品」用它拼 .sb3 文件名
    projectTitle: state.scratchGui.projectTitle
});

export default injectIntl(connect(
    mapStateToProps
)(GUIComponent));
