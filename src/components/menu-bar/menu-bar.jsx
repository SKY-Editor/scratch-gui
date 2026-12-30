import classNames from 'classnames';
import {connect} from 'react-redux';
import {compose} from 'redux';
import {defineMessages, FormattedMessage, injectIntl, intlShape} from 'react-intl';
import PropTypes from 'prop-types';
import bindAll from 'lodash.bindall';
import bowser from 'bowser';
import React from 'react';

import VM from 'scratch-vm';

import Box from '../box/box.jsx';
import Button from '../button/button.jsx';
import CommunityButton from './community-button.jsx';
import ShareButton from './share-button.jsx';
import {ComingSoonTooltip} from '../coming-soon/coming-soon.jsx';
import Divider from '../divider/divider.jsx';
import ProjectWatcher from '../../containers/project-watcher.jsx';
import MenuBarMenu from './menu-bar-menu.jsx';
import MenuLabel from './tw-menu-label.jsx';
import {MenuItem, MenuSection} from '../menu/menu.jsx';
import ProjectTitleInput from './project-title-input.jsx';
import AuthorInfo from './author-info.jsx';
import SB3Downloader from '../../containers/sb3-downloader.jsx';
import DeletionRestorer from '../../containers/deletion-restorer.jsx';
import TurboMode from '../../containers/turbo-mode.jsx';
import MenuBarHOC from '../../containers/menu-bar-hoc.jsx';
import DesktopWindowControls from './desktop-window-controls.jsx';
import {isFramelessDesktop} from '../../platform/host.js';
import SettingsMenu from './settings-menu.jsx';
import SettingsWindow from '../../Theme/sky-editor/components/settings-window/settings-window.jsx';
import AddonsWindow from '../../Theme/sky-editor/components/addons-window/addons-window.jsx';
import PackagerWindow from '../packager/packager-window.jsx';
import ExportWindow from './export-window.jsx';
import BilupMenuBar from '../../Theme/bilup';
// SKY：版本管理（Git）与工作区书签，只在 sky-editor 主题下挂载，避免影响 Bilup UI
import GitWindow from '../../Theme/sky-editor/components/git-window/git-window.jsx';
import RemoteCoopWindow from '../../Theme/sky-editor/components/remote-coop-window/remote-coop-window.jsx';
import BookmarkMenu from '../../Theme/sky-editor/components/bookmarks-menu/bookmarks-menu.jsx';
import {detectMenuBarTheme} from '../../lib/sky-settings-store.js';
import {openSkyWindow} from '../../lib/sky-window-registry.js';
import {openSkyMods} from '../../lib/sky-mods.js';

import FramerateChanger from '../../containers/tw-framerate-changer.jsx';
import ChangeUsername from '../../containers/tw-change-username.jsx';
import CloudVariablesToggler from '../../containers/tw-cloud-toggler.jsx';
import TWSaveStatus from './tw-save-status.jsx';
import TWNews from './tw-news.jsx';

import {openTipsLibrary, openSettingsModal, openRestorePointModal} from '../../reducers/modals';
import {setPlayer} from '../../reducers/mode';
import {
    isTimeTravel220022BC,
    isTimeTravel1920,
    isTimeTravel1990,
    isTimeTravel2020,
    isTimeTravelNow,
    setTimeTravel
} from '../../reducers/time-travel';
import {
    autoUpdateProject,
    getIsUpdating,
    getIsShowingProject,
    manualUpdateProject,
    requestNewProject,
    remixProject,
    saveProjectAsCopy
} from '../../reducers/project-state';
import {
    openAboutMenu,
    closeAboutMenu,
    aboutMenuOpen,
    openAccountMenu,
    closeAccountMenu,
    accountMenuOpen,
    openFileMenu,
    closeFileMenu,
    fileMenuOpen,
    openEditMenu,
    closeEditMenu,
    editMenuOpen,
    openLoginMenu,
    closeLoginMenu,
    loginMenuOpen,
    openModeMenu,
    closeModeMenu,
    modeMenuOpen,
    settingsMenuOpen,
    openSettingsMenu,
    closeSettingsMenu,
    errorsMenuOpen,
    openErrorsMenu,
    closeErrorsMenu
} from '../../reducers/menus';
import {setFileHandle} from '../../reducers/tw.js';
import {PROJECT_PAGE_HOME, PROJECT_PAGE_PROJECT} from '../../reducers/project-page';
import {
    requestNew3dProjectInNewTab,
    requestNewProjectInCurrentTab,
    requestNewProjectInNewTab,
    requestOpenHomeTab,
    requestOpenPlayerPage
} from '../../lib/project-tabs-events.js';
import {openFeedback} from '../../lib/sky-feedback.js';
import {
    peekTabSession,
    requestOpenTab,
    selectActiveProjectTab
} from '../../lib/sky-tab-session.js';

import collectMetadata from '../../lib/collect-metadata';

import styles from './menu-bar.css';

import {MusicIcon} from '../music-player/icons.jsx';

import remixIcon from './icon--remix.svg';
import dropdownCaret from './dropdown-caret.svg';
import aboutIcon from './icon--about.svg';
import fileIcon from './icon--file.svg';
import editIcon from './icon--edit.svg';
import addonsIcon from './addons.svg';
import errorIcon from './tw-error.svg';
import advancedIcon from './tw-advanced.svg';
import toolsIcon from './sky-tools.svg';

import ninetiesLogo from './nineties_logo.svg';
import catLogo from './cat_logo.svg';
import prehistoricLogo from './prehistoric-logo.svg';
import oldtimeyLogo from './oldtimey-logo.svg';

import sharedMessages from '../../lib/shared-messages';

import SeeInsideButton from './tw-see-inside.jsx';
import {notScratchDesktop} from '../../lib/isScratchDesktop.js';
import {APP_NAME} from '../../lib/brand.js';

const twMessages = // 编辑器菜单栏主题色（独立于窗口标签栏）在模块加载时立即应用，
// 保证首帧顶栏就是用户所选配色（默认使用主题色）。
detectMenuBarTheme();

defineMessages({
    compileError: {
        id: 'tw.menuBar.compileError',
        defaultMessage: '{sprite}: {error}',
        description: 'Error message in error menu'
    }
});

const MenuBarItemTooltip = ({
    children,
    className,
    enable,
    id,
    place = 'bottom'
}) => {
    if (enable) {
        return (
            <React.Fragment>
                {children}
            </React.Fragment>
        );
    }
    return (
        <ComingSoonTooltip
            className={classNames(styles.comingSoon, className)}
            place={place}
            tooltipClassName={styles.comingSoonTooltip}
            tooltipId={id}
        >
            {children}
        </ComingSoonTooltip>
    );
};


MenuBarItemTooltip.propTypes = {
    children: PropTypes.node,
    className: PropTypes.string,
    enable: PropTypes.bool,
    id: PropTypes.string,
    place: PropTypes.oneOf(['top', 'bottom', 'left', 'right'])
};

const MenuItemTooltip = ({id, isRtl, children, className}) => (
    <ComingSoonTooltip
        className={classNames(styles.comingSoon, className)}
        isRtl={isRtl}
        place={isRtl ? 'left' : 'right'}
        tooltipClassName={styles.comingSoonTooltip}
        tooltipId={id}
    >
        {children}
    </ComingSoonTooltip>
);

MenuItemTooltip.propTypes = {
    children: PropTypes.node,
    className: PropTypes.string,
    id: PropTypes.string,
    isRtl: PropTypes.bool
};

const AboutButton = props => (
    <Button
        className={classNames(styles.menuBarItem, styles.hoverable)}
        iconClassName={styles.aboutIcon}
        iconSrc={aboutIcon}
        onClick={props.onClick}
    />
);

AboutButton.propTypes = {
    onClick: PropTypes.func.isRequired
};

// Unlike <MenuItem href="">, this uses an actual <a>
const MenuItemLink = props => (
    <a
        href={props.href}
        rel="noreferrer"
        target="_blank"
        className={styles.menuItemLink}
    >
        <MenuItem>{props.children}</MenuItem>
    </a>
);

MenuItemLink.propTypes = {
    children: PropTypes.node.isRequired,
    href: PropTypes.string.isRequired
};

class MenuBar extends React.Component {
    constructor (props) {
        super(props);
        this.state = {
            settingsWindowOpen: false,
            settingsWindowTab: 'settings',
            // 深链目标设置项锚点（设置窗口打开后滚动并高亮对应 data-settings-anchor）
            settingsWindowAnchor: '',
            // 每次从外部深链到设置页都递增；窗口已经打开且停在别的页面时，
            // 仅改 defaultTab 可能前后相同，无法触发 componentDidUpdate。
            settingsWindowRequest: 0,
            addonsWindowOpen: false,
            packagerWindowOpen: false,
            exportWindowOpen: false,
            toolsMenuOpen: false,
            gitWindowOpen: false,
            remoteCoopWindowOpen: false,
            newProjectMenuOpen: false
        };
        this.menuBarRef = React.createRef();
        this.menuMotionAnimations = [];
        // 上一次动画结束后的顶栏各控件位置，作为下次切页 FLIP 的「before」。
        // 避免在 React 提交阶段同步读取 getBoundingClientRect 强制整窗布局。
        this.menuLayoutCache = null;
        this.handleMenuResize = () => {
            this.menuLayoutCache = null;
        };
        bindAll(this, [
            'handleClickSeeInside',
            'handleClickNew',
            'handleClickNewInCurrentTab',
            'handleClickNewInNewTab',
            'handleClickNew3dInNewTab',
            'handleOpenNewProjectMenu',
            'handleScheduleCloseNewProjectMenu',
            'handleOpenFileMenu',
            'handleCloseFileMenu',
            'handleClickOpenHome',
            'handleClickNewWindow',
            'handleClickRemix',
            'handleClickSave',
            'handleClickSaveAsCopy',
            'handleClickPackager',
            'handleClickDesktopSettings',
            'handleClickRestorePoints',
            'handleClickSeeCommunity',
            'handleClickShare',
            'handleSetMode',
            'handleKeyPress',
            'handleRestoreOption',
            'handleOpenSettingsWindow',
            'handleCloseSettingsWindow',
            'handleSkyOpenSettings',
            'handleSkyLocateControl',
            'handleClickAdvanced',
            'handleOpenAddonsWindow',
            'handleCloseAddonsWindow',
            'handleClickAddons',
            'handleOpenPackagerWindow',
            'handleClosePackagerWindow',
            'handleOpenExportWindow',
            'handleCloseExportWindow',
            'handleOpenToolsMenu',
            'handleCloseToolsMenu',
            'handleOpenGitWindow',
            'handleCloseGitWindow',
            'handleOpenRemoteCoopWindow',
            'handleCloseRemoteCoopWindow',
            'handleOpenMusicPlayer',
            'getSaveToComputerHandler',
            'restoreOptionMessage'
        ]);
    }
    componentDidMount () {
        document.addEventListener('keydown', this.handleKeyPress);
        document.addEventListener('sky-open-settings', this.handleSkyOpenSettings);
        document.addEventListener('sky-locate-control', this.handleSkyLocateControl);
        window.addEventListener('resize', this.handleMenuResize);
    }
    componentWillUnmount () {
        window.removeEventListener('resize', this.handleMenuResize);
        document.removeEventListener('keydown', this.handleKeyPress);
        document.removeEventListener('sky-open-settings', this.handleSkyOpenSettings);
        document.removeEventListener('sky-locate-control', this.handleSkyLocateControl);
        if (this._skyLocateTimer) clearTimeout(this._skyLocateTimer);
        if (this._skyLocateEl && this._skyLocateEl.style) {
            this._skyLocateEl.style.boxShadow = '';
            this._skyLocateEl.style.borderRadius = '';
            this._skyLocateEl.style.transition = '';
        }
        clearTimeout(this.newProjectMenuTimer);
        this.cancelMenuMotion();
    }
    /**
     * 在 DOM 提交前记下顶栏当前各控件的布局位置。
     * FLIP 只对这些位置差做 transform/opacity 动画，不再逐帧过渡 max-width / margin。
     */
    getSnapshotBeforeUpdate (prevProps) {
        if (typeof window === 'undefined') return null;
        const wasTitleHidden = prevProps.uiTheme === 'sky-editor' &&
            prevProps.activePage !== PROJECT_PAGE_PROJECT;
        const isTitleHidden = this.props.uiTheme === 'sky-editor' &&
            this.props.activePage !== PROJECT_PAGE_PROJECT;
        const wasCommunityHidden = prevProps.enableCommunity && (
            prevProps.activePage !== PROJECT_PAGE_PROJECT);
        const isCommunityHidden = this.props.enableCommunity && (
            this.props.activePage !== PROJECT_PAGE_PROJECT);
        const pageChanged = prevProps.activePage !== this.props.activePage;
        if (!pageChanged && wasTitleHidden === isTitleHidden &&
            wasCommunityHidden === isCommunityHidden) {
            return null;
        }
        const elements = this.getMenuMotionElements();
        if (!elements.length) return null;
        let items = this.menuLayoutCache;
        if (!items || items.length !== elements.length ||
            !items.every((item, index) => item.key === elements[index].key)) {
            items = elements.map(({key, element}) => {
                const rect = element.getBoundingClientRect();
                return {key, left: rect.left, top: rect.top};
            });
        }
        return {
            items: items.map(({key, left, top}) => ({key, left, top})),
            titleRevealing: wasTitleHidden && !isTitleHidden,
            communityRevealing: wasCommunityHidden && !isCommunityHidden
        };
    }
    componentDidUpdate (prevProps, prevState, snapshot) {
        this.playMenuMotion(snapshot);
        // 文件菜单关闭时收起「新建」二级菜单，避免下次打开时残留展开态
        if (prevProps.fileMenuOpen && !this.props.fileMenuOpen && this.state.newProjectMenuOpen) {
            clearTimeout(this.newProjectMenuTimer);
            this.setState({newProjectMenuOpen: false});
        }
    }
    getMenuMotionElements () {
        const root = this.menuBarRef.current;
        if (!root) return [];
        const mainMenu = root.querySelector(`.${styles.mainMenu}`);
        if (!mainMenu) return [];
        return Array.from(mainMenu.children).map((element, index) => {
            let key;
            if (element.hasAttribute('data-project-title-slot')) {
                key = 'title';
            } else if (element.hasAttribute('data-community-button')) {
                key = 'community';
            } else if (element.dataset.skyMenuKey) {
                key = element.dataset.skyMenuKey;
            } else {
                key = `item-${index}`;
            }
            return {key, element};
        });
    }
    getMenuMotionEntries () {
        return this.getMenuMotionElements().map(({key, element}) => {
            const rect = element.getBoundingClientRect();
            return {key, element, rect: {left: rect.left, top: rect.top}};
        });
    }
    cancelMenuMotion () {
        if (!this.menuMotionAnimations) return;
        this.menuMotionAnimations.forEach(animation => {
            try {
                animation.cancel();
            } catch (e) {
                // 已结束的动画取消失败可以忽略
            }
        });
        this.menuMotionAnimations = [];
    }
    playMenuMotion (snapshot) {
        if (!snapshot || typeof window === 'undefined') return;
        if (typeof window.matchMedia === 'function' &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        this.cancelMenuMotion();
        const oldRects = new Map(snapshot.items.map(item => [item.key, item]));
        const entries = this.getMenuMotionEntries();
        this.menuLayoutCache = entries.map(({key, rect}) => ({
            key,
            left: rect.left,
            top: rect.top
        }));
        entries.forEach(({key, element, rect}) => {
            const oldRect = oldRects.get(key);
            if (!oldRect) return;
            if (key === 'title' || key === 'community') {
                const revealing = key === 'title' ? snapshot.titleRevealing : snapshot.communityRevealing;
                if (!revealing) return;
                const offset = key === 'title' ? -6 : 6;
                const animation = element.animate([
                    {opacity: 0, transform: `translate3d(${offset}px, 0, 0)`},
                    {opacity: 1, transform: 'translate3d(0, 0, 0)'}
                ], {
                    duration: 220,
                    delay: 60,
                    easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                    fill: 'backwards'
                });
                this.menuMotionAnimations.push(animation);
                return;
            }
            const dx = oldRect.left - rect.left;
            const dy = oldRect.top - rect.top;
            if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
            const animation = element.animate([
                {transform: `translate3d(${dx}px, ${dy}px, 0)`},
                {transform: 'translate3d(0, 0, 0)'}
            ], {
                duration: 280,
                easing: 'cubic-bezier(0.22, 1, 0.36, 1)'
            });
            this.menuMotionAnimations.push(animation);
        });
    }
    /** 打开文件菜单前先收起「新建」二级菜单，避免上次状态残留 */
    handleOpenFileMenu () {
        clearTimeout(this.newProjectMenuTimer);
        if (this.state.newProjectMenuOpen) this.setState({newProjectMenuOpen: false});
        this.props.onClickFile();
    }
    /** 关闭文件菜单时同步收起二级菜单，别让它在退场动画里继续挂着 */
    handleCloseFileMenu () {
        clearTimeout(this.newProjectMenuTimer);
        if (this.state.newProjectMenuOpen) this.setState({newProjectMenuOpen: false});
        this.props.onRequestCloseFile();
    }
    /** 悬停 / 点击「新建」：向右展开二级菜单（不走子菜单组件，避免被弹层裁剪） */
    handleOpenNewProjectMenu () {
        clearTimeout(this.newProjectMenuTimer);
        if (!this.state.newProjectMenuOpen) this.setState({newProjectMenuOpen: true});
    }
    /** 鼠标离开「新建」及其二级菜单后延时收起，留出斜向移动的容错时间 */
    handleScheduleCloseNewProjectMenu () {
        clearTimeout(this.newProjectMenuTimer);
        this.newProjectMenuTimer = setTimeout(() => {
            this.setState({newProjectMenuOpen: false});
        }, 180);
    }
    handleClickOpenHome () {
        this.props.onRequestCloseFile();
        requestOpenHomeTab();
    }
    handleClickNew () {
        // if the project is dirty, and user owns the project, we will autosave.
        // but if they are not logged in and can't save, user should consider
        // downloading or logging in first.
        // Note that if user is logged in and editing someone else's project,
        // they'll lose their work.
        const readyToReplaceProject = this.props.confirmReadyToReplaceProject(
            this.props.intl.formatMessage(sharedMessages.replaceProjectWarning)
        );
        this.props.onRequestCloseFile();
        if (readyToReplaceProject) {
            this.props.onClickNew(this.props.canSave && this.props.canCreateNew);
        }
        this.props.onRequestCloseFile();
    }
    handleClickNewWindow () {
        this.props.onClickNewWindow();
        this.props.onRequestCloseFile();
    }
    // SKY 皮肤：新建作品落到标签栏，由 ProjectTabsContainer 负责换入默认作品
    handleClickNewInCurrentTab () {
        this.props.onRequestCloseFile();
        requestNewProjectInCurrentTab();
    }
    handleClickNewInNewTab () {
        this.props.onRequestCloseFile();
        requestNewProjectInNewTab();
    }
    // SKY: 3D 项目（测试阶段）单独一个入口，不影响原来的新建行为
    handleClickNew3dInNewTab () {
        this.props.onRequestCloseFile();
        requestNew3dProjectInNewTab();
    }
    handleClickRemix () {
        this.props.onClickRemix();
        this.props.onRequestCloseFile();
    }
    handleClickSave () {
        this.props.onClickSave();
        this.props.onRequestCloseFile();
    }
    handleClickSaveAsCopy () {
        this.props.onClickSaveAsCopy();
        this.props.onRequestCloseFile();
    }
    handleClickPackager () {
        // SKY Editor: 打包/解包器以内嵌 Win11Window 窗口打开（仅 sky-editor 主题）；
        // 其余主题保持 TurboWarp 原行为（新标签页打开外部打包器）。
        if (this.props.uiTheme === 'sky-editor') {
            this.handleOpenPackagerWindow();
        } else {
            this.props.onClickPackager();
        }
        this.props.onRequestCloseFile();
    }
    handleClickDesktopSettings () {
        this.props.onClickDesktopSettings();
        this.props.onRequestCloseSettings();
    }
    handleOpenSettingsWindow (tab, anchor) {
        const nextTab = tab || 'settings';
        // 深链目标页每次都写回 state 并递增 request：窗口已打开但用户手动
        // 切到过别的页时，仅比较 defaultTab 无法把页面切回来。
        this.setState(previous => ({
            settingsWindowOpen: true,
            settingsWindowTab: nextTab,
            settingsWindowAnchor: anchor || '',
            settingsWindowRequest: previous.settingsWindowRequest + 1
        }));
        openSkyWindow('settingsWindow');
    }
    handleCloseSettingsWindow () {
        this.setState({settingsWindowOpen: false});
    }
    // 搜索弹窗 / Agent 功能卡片的设置深链通过 document 事件传到这里：
    // 打开设置窗口并切到对应 tab；窗口已打开时也会同步页面并置顶。
    handleSkyOpenSettings (event) {
        const detail = (event && event.detail) || {};
        this.handleOpenSettingsWindow(detail.tab || 'settings', detail.anchor || '');
    }
    // 「在 菜单栏 中打开」：定位并短暂高亮编辑器顶栏里真实的功能入口按钮
    handleSkyLocateControl (event) {
        const detail = (event && event.detail) || {};
        const controlId = detail.controlId;
        if (!controlId) return;
        let el = null;
        try {
            const safe = String(controlId).replace(/"/g, '\\"');
            el = document.querySelector(`[data-sky-agent-control="${safe}"]`);
        } catch (e) {
            el = null;
        }
        if (!el) return;
        if (typeof el.scrollIntoView === 'function') {
            el.scrollIntoView({behavior: 'smooth', block: 'nearest', inline: 'center'});
        }
        if (this._skyLocateTimer) clearTimeout(this._skyLocateTimer);
        if (this._skyLocateEl && this._skyLocateEl !== el && this._skyLocateEl.style) {
            this._skyLocateEl.style.boxShadow = '';
            this._skyLocateEl.style.borderRadius = '';
            this._skyLocateEl.style.transition = '';
        }
        this._skyLocateEl = el;
        if (el.style) {
            el.style.transition = 'box-shadow 0.2s ease';
            el.style.boxShadow = '0 0 0 2px #4083fb, 0 0 0 5px rgba(64, 131, 251, 0.2)';
            el.style.borderRadius = '8px';
        }
        this._skyLocateTimer = setTimeout(() => {
            if (el.style) {
                el.style.boxShadow = '';
                el.style.borderRadius = '';
                el.style.transition = '';
            }
            if (this._skyLocateEl === el) this._skyLocateEl = null;
        }, 2200);
    }
    handleOpenAddonsWindow () {
        openSkyWindow('addonsWindow', () => this.setState({addonsWindowOpen: true}));
    }
    handleCloseAddonsWindow () {
        this.setState({addonsWindowOpen: false});
    }
    handleOpenPackagerWindow () {
        openSkyWindow('packager', () => this.setState({packagerWindowOpen: true}));
    }
    handleClosePackagerWindow () {
        this.setState({packagerWindowOpen: false});
    }
    handleOpenExportWindow () {
        // 统一导出窗口：所有「导出 / 另存为 / 保存到电脑」入口都收敛到这里，
        // 由用户在窗口里选择 .sb3 / .star / .rj 后再落盘。
        openSkyWindow('exportWindow', () => this.setState({exportWindowOpen: true}));
        this.props.onRequestCloseFile();
    }
    handleCloseExportWindow () {
        this.setState({exportWindowOpen: false});
    }
    handleOpenToolsMenu () {
        this.setState({toolsMenuOpen: true});
    }
    handleCloseToolsMenu () {
        this.setState({toolsMenuOpen: false});
    }
    handleOpenGitWindow () {
        this.setState({toolsMenuOpen: false});
        openSkyWindow('gitWindow', () => this.setState({gitWindowOpen: true}));
    }
    handleCloseGitWindow () {
        this.setState({gitWindowOpen: false});
    }
    handleOpenRemoteCoopWindow () {
        // 协作面板本身由 remote-cooperation addon 提供，窗口只负责换容器；
        // 关窗口不会断开房间，连接状态由 addon 自己维护。
        this.setState({toolsMenuOpen: false});
        openSkyWindow('remoteCoopWindow', () => this.setState({remoteCoopWindowOpen: true}));
    }
    handleCloseRemoteCoopWindow () {
        this.setState({remoteCoopWindowOpen: false});
    }
    handleOpenMusicPlayer () {
        // 音乐窗口的 open 状态在 Redux 里；已打开时统一恢复并置顶。
        openSkyWindow('music-player', () => this.props.openMusicPlayer());
    }
    handleClickAddons () {
        if (this.props.uiTheme === 'sky-editor') {
            this.props.onRequestCloseEdit();
            // SKYEditor：顶栏「插件」统一打开 SKY Mods 的插件库页签
            openSkyMods({tab: 'addons'});
        } else {
            this.props.onClickAddonSettings();
        }
    }
    handleClickAdvanced () {
        if (this.props.uiTheme === 'sky-editor') {
            this.props.onRequestCloseEdit();
            this.handleOpenSettingsWindow('advanced');
        } else {
            this.props.onClickSettingsModal();
        }
    }
    handleClickRestorePoints () {
        // 还原点窗口可能已被最小化或压在其它窗口后面；从“文件 > 还原点”
        // 再次进入时统一恢复并置顶，而不是重复打开。
        openSkyWindow('restore-points', () => this.props.onClickRestorePoints());
        this.props.onRequestCloseFile();
    }
    handleClickSeeCommunity () {
        // SKY：不再走「同文档跳转 + 选项目」的老流程，只把「查看作品页面」交给标签栏容器——
        // 它会先存下整套标签页会话再跳转，作品页里「转到源代码」回来时标签还在。
        if (this.props.shouldSaveBeforeTransition()) {
            this.props.autoUpdateProject(); // 顺手保存当前作品
        }
        requestOpenPlayerPage();
    }
    handleClickShare (waitForUpdate) {
        if (!this.props.isShared) {
            if (this.props.canShare) { // save before transitioning to project page
                this.props.onShare();
            }
            if (this.props.canSave) { // save before transitioning to project page
                this.props.autoUpdateProject();
                waitForUpdate(true); // queue the transition to project page
            } else {
                waitForUpdate(false); // immediately transition to project page
            }
        }
    }
    handleSetMode (mode) {
        return () => {
            // Turn on/off filters for modes.
            if (mode === '1920') {
                document.documentElement.style.filter = 'brightness(.9)contrast(.8)sepia(1.0)';
                document.documentElement.style.height = '100%';
            } else if (mode === '1990') {
                document.documentElement.style.filter = 'hue-rotate(40deg)';
                document.documentElement.style.height = '100%';
            } else {
                document.documentElement.style.filter = '';
                document.documentElement.style.height = '';
            }

            // Change logo for modes
            if (mode === '1990') {
                document.getElementById('logo_img').src = ninetiesLogo;
            } else if (mode === '2020') {
                document.getElementById('logo_img').src = catLogo;
            } else if (mode === '1920') {
                document.getElementById('logo_img').src = oldtimeyLogo;
            } else if (mode === '220022BC') {
                document.getElementById('logo_img').src = prehistoricLogo;
            } else {
                document.getElementById('logo_img').src = this.props.logo;
            }

            this.props.onSetTimeTravelMode(mode);
        };
    }
    handleRestoreOption (restoreFun) {
        return () => {
            restoreFun();
            this.props.onRequestCloseEdit();
        };
    }
    handleSaveShortcut () {
        // 首页没有可保存的作品：快捷键直接吞掉，不打开保存弹窗，也不写任何文件。
        if (this.props.activePage === PROJECT_PAGE_HOME) return;
        // Ctrl+S 与右上角保存入口保持一致：还没绑定本地文件时先打开保存弹窗，
        // 已绑定文件时直接覆盖保存，避免每按一次快捷键都多走一步。
        if (this.props.canSaveProject === false) return;
        if (this.props.fileHandle) {
            this.props.handleSaveProject();
            return;
        }
        this.handleOpenExportWindow();
    }
    handleKeyPress (event) {
        const modifier = bowser.mac ? event.metaKey : event.ctrlKey;
        if (modifier && event.key) {
            if (event.key.toLowerCase() === 's') {
                if (!event.repeat) {
                    this.handleSaveShortcut();
                }
                event.preventDefault();
            } else if (event.key.toLowerCase() === 'o') {
                event.preventDefault();
                this.props.onStartSelectingFileUpload();
            }
        }
    }
    getSaveToComputerHandler (downloadProjectCallback) {
        return () => {
            this.props.onRequestCloseFile();
            downloadProjectCallback();
            if (this.props.onProjectTelemetryEvent) {
                const metadata = collectMetadata(this.props.vm, this.props.projectTitle, this.props.locale);
                this.props.onProjectTelemetryEvent('projectDidSave', metadata);
            }
        };
    }
    restoreOptionMessage (deletedItem) {
        switch (deletedItem) {
        case 'Sprite':
            return (<FormattedMessage
                defaultMessage="Restore Sprite"
                description="Menu bar item for restoring the last deleted sprite."
                id="gui.menuBar.restoreSprite"
            />);
        case 'Sound':
            return (<FormattedMessage
                defaultMessage="Restore Sound"
                description="Menu bar item for restoring the last deleted sound."
                id="gui.menuBar.restoreSound"
            />);
        case 'Costume':
            return (<FormattedMessage
                defaultMessage="Restore Costume"
                description="Menu bar item for restoring the last deleted costume."
                id="gui.menuBar.restoreCostume"
            />);
        default: {
            return (<FormattedMessage
                defaultMessage="Restore"
                description="Menu bar item for restoring the last deleted item in its disabled state." /* eslint-disable-line max-len */
                id="gui.menuBar.restore"
            />);
        }
        }
    }
    handleClickSeeInside () {
        // SKYEditor：作品页是独立文档（index.html），「转到源代码」不能只在
        // 当前首页文档里切 Redux 的 isPlayerOnly（那会变成从空白编辑器首页起步，
        // 标签页会话和作品都丢失）；应回到 editor.html，由标签栏容器按会话恢复。
        if (this.props.uiTheme === 'sky-editor' && this.props.isPlayerOnly) {
            const editorUrl = `${process.env.ROOT || ''}editor.html`;
            peekTabSession().then(record => {
                const activeProject = selectActiveProjectTab(record);
                if (activeProject && activeProject.id) {
                    requestOpenTab(activeProject.id);
                }
                window.location.assign(editorUrl);
            }).catch(() => {
                window.location.assign(editorUrl);
            });
            return;
        }
        this.props.onClickSeeInside();
    }
    buildAboutMenu (onClickAbout) {
        if (!onClickAbout) {
            // hide the button
            return null;
        }
        if (typeof onClickAbout === 'function') {
            // make a button which calls a function
            return <AboutButton onClick={onClickAbout} />;
        }
        // assume it's an array of objects
        // each item must have a 'title' FormattedMessage and a 'handleClick' function
        // generate a menu with items for each object in the array
        return (
            <MenuLabel
                open={this.props.aboutMenuOpen}
                onOpen={this.props.onRequestOpenAbout}
                onClose={this.props.onRequestCloseAbout}
            >
                <img
                    className={styles.aboutIcon}
                    src={aboutIcon}
                    draggable={false}
                />
                <MenuBarMenu
                    className={classNames(styles.menuBarMenu)}
                    open={this.props.aboutMenuOpen}
                    place={this.props.isRtl ? 'right' : 'left'}
                >
                    {
                        onClickAbout.map(itemProps => (
                            <MenuItem
                                key={itemProps.title}
                                isRtl={this.props.isRtl}
                                onClick={this.wrapAboutMenuCallback(itemProps.onClick)}
                            >
                                {itemProps.title}
                            </MenuItem>
                        ))
                    }
                </MenuBarMenu>
            </MenuLabel>
        );
    }
    wrapAboutMenuCallback (callback) {
        return () => {
            callback();
            this.props.onRequestCloseAbout();
        };
    }
    render () {
        // 首页没有可保存的作品：文件菜单和右上角保存入口都不显示。
        const isHomePage = this.props.activePage === PROJECT_PAGE_HOME;
        // 首页始终不显示；项目页直接恢复可见，由 WAAPI FLIP 负责展开动画。
        const hideProjectTitle = this.props.uiTheme === 'sky-editor' &&
            this.props.activePage !== PROJECT_PAGE_PROJECT;
        // 「查看作品页面」只在作品页显示，首页时收起并隐藏。
        const hideCommunityButton = this.props.enableCommunity && (
            this.props.activePage !== PROJECT_PAGE_PROJECT
        );
        const saveNowMessage = (
            <FormattedMessage
                defaultMessage="Save now"
                description="Menu bar item for saving now"
                id="gui.menuBar.saveNow"
            />
        );
        const createCopyMessage = (
            <FormattedMessage
                defaultMessage="Save as a copy"
                description="Menu bar item for saving as a copy"
                id="gui.menuBar.saveAsCopy"
            />
        );
        const remixMessage = (
            <FormattedMessage
                defaultMessage="Remix"
                description="Menu bar item for remixing"
                id="gui.menuBar.remix"
            />
        );
        const newProjectMessage = (
            <FormattedMessage
                defaultMessage="New"
                description="Menu bar item for creating a new project"
                id="gui.menuBar.new"
            />
        );
        const remixButton = (
            <Button
                className={classNames(
                    styles.menuBarButton,
                    styles.remixButton
                )}
                iconClassName={styles.remixButtonIcon}
                iconSrc={remixIcon}
                onClick={this.handleClickRemix}
            >
                {remixMessage}
            </Button>
        );
        // Show the About button only if we have a handler for it (like in the desktop app)
        const aboutButton = this.buildAboutMenu(this.props.onClickAbout);
        const menuBar = (
            <Box
                componentRef={this.menuBarRef}
                // 顶栏图标（单色 SVG）按背景明暗自适应：深底转白、浅底转黑
                data-sky-icon-adaptive-root=""
                className={classNames(
                    this.props.className,
                    styles.menuBar,
                    {
                        [styles.skyEditorCentered]: this.props.uiTheme === 'sky-editor' &&
                            this.props.menuBarPosition === 'center',
                        [styles.desktopTitlebar]: isFramelessDesktop()
                    }
                )}
            >
                <div
                    className={styles.mainMenu}
                    data-sky-menu-key="main-menu"
                >
                    <div
                        className={styles.fileGroup}
                        data-sky-menu-key="file-group"
                    >
                        {this.props.errors.length > 0 && <div>
                            <MenuLabel
                                open={this.props.errorsMenuOpen}
                                onOpen={this.props.onClickErrors}
                                onClose={this.props.onRequestCloseErrors}
                            >
                                <img
                                    src={errorIcon}
                                    draggable={false}
                                    width={20}
                                    height={20}
                                />
                                <img
                                    src={dropdownCaret}
                                    draggable={false}
                                    width={8}
                                    height={5}
                                />
                                <MenuBarMenu
                                    className={classNames(styles.menuBarMenu)}
                                    open={this.props.errorsMenuOpen}
                                    place={this.props.isRtl ? 'left' : 'right'}
                                >
                                    <MenuSection>
                                        <MenuItem onClick={openFeedback}>
                                            <FormattedMessage
                                                defaultMessage="Some scripts encountered errors."
                                                description="Link in error menu"
                                                id="tw.menuBar.reportError1"
                                            />
                                        </MenuItem>
                                        <MenuItem onClick={openFeedback}>
                                            <FormattedMessage
                                                defaultMessage="This is a bug. Please report it."
                                                description="Link in error menu"
                                                id="tw.menuBar.reportError2"
                                            />
                                        </MenuItem>
                                    </MenuSection>
                                    <MenuSection>
                                        {this.props.errors.map(({id, sprite, error}) => (
                                            <MenuItem key={id}>
                                                {this.props.intl.formatMessage(twMessages.compileError, {
                                                    sprite,
                                                    error
                                                })}
                                            </MenuItem>
                                        ))}
                                    </MenuSection>
                                </MenuBarMenu>
                            </MenuLabel>
                        </div>}
                        {(this.props.canChangeTheme || this.props.canChangeLanguage) && (<SettingsMenu
                            canChangeLanguage={this.props.canChangeLanguage}
                            canChangeTheme={this.props.canChangeTheme}
                            isRtl={this.props.isRtl}
                            onClickDesktopSettings={
                                this.props.onClickDesktopSettings &&
                                this.handleClickDesktopSettings
                            }
                            // eslint-disable-next-line react/jsx-no-bind
                            onOpenCustomSettings={
                                this.props.onClickAddonSettings &&
                                this.props.onClickAddonSettings.bind(null, 'editor-theme3')
                            }
                            onOpenSettingsWindow={this.handleOpenSettingsWindow}
                            onRequestClose={this.props.onRequestCloseSettings}
                            onRequestOpen={this.props.onClickSettings}
                            settingsMenuOpen={this.props.settingsMenuOpen}
                            uiTheme={this.props.uiTheme}
                        />)}
                        {(this.props.canManageFiles) && (
                            <MenuLabel
                                open={this.props.fileMenuOpen}
                                onOpen={this.handleOpenFileMenu}
                                onClose={this.handleCloseFileMenu}
                            >
                                <img
                                    src={fileIcon}
                                    draggable={false}
                                    width={20}
                                    height={20}
                                />
                                <span className={styles.collapsibleLabel}>
                                    <FormattedMessage
                                        defaultMessage="File"
                                        description="Text for file dropdown menu"
                                        id="gui.menuBar.file"
                                    />
                                </span>
                                <img
                                    src={dropdownCaret}
                                    draggable={false}
                                    width={8}
                                    height={5}
                                />
                                <MenuBarMenu
                                    className={classNames(styles.menuBarMenu)}
                                    open={this.props.fileMenuOpen}
                                    place={this.props.isRtl ? 'left' : 'right'}
                                >
                                    {this.props.uiTheme === 'sky-editor' ? (
                                        <React.Fragment>
                                            <div
                                                className={styles.newProjectFlyoutHost}
                                                onMouseEnter={this.handleOpenNewProjectMenu}
                                                onMouseOver={this.handleOpenNewProjectMenu}
                                                onMouseLeave={this.handleScheduleCloseNewProjectMenu}
                                            >
                                                <MenuItem onClick={this.handleOpenNewProjectMenu}>
                                                    {'新建'}
                                                    <span className={styles.newProjectCaret}>{'▸'}</span>
                                                </MenuItem>
                                                {this.state.newProjectMenuOpen ? (
                                                    <div
                                                        className={styles.newProjectFlyout}
                                                        role="menu"
                                                        onMouseEnter={this.handleOpenNewProjectMenu}
                                                    >
                                                        <button
                                                            type="button"
                                                            role="menuitem"
                                                            className={styles.newProjectFlyoutItem}
                                                            onClick={this.handleClickNewInNewTab}
                                                        >
                                                            <span
                                                                className={styles.newProjectFlyoutTitle}
                                                            >
                                                                {'新建作品'}
                                                            </span>
                                                            <span
                                                                className={styles.newProjectFlyoutHint}
                                                            >
                                                                {'保留当前作品，新建一个 Scratch 项目'}
                                                            </span>
                                                        </button>
                                                        <button
                                                            type="button"
                                                            role="menuitem"
                                                            className={styles.newProjectFlyoutItem}
                                                            onClick={this.handleClickNewInCurrentTab}
                                                        >
                                                            <span
                                                                className={styles.newProjectFlyoutTitle}
                                                            >
                                                                {'覆盖当前作品'}
                                                            </span>
                                                            <span
                                                                className={styles.newProjectFlyoutHint}
                                                            >
                                                                {'用同格式的项目替换当前标签页里的作品'}
                                                            </span>
                                                        </button>
                                                        <button
                                                            type="button"
                                                            role="menuitem"
                                                            className={styles.newProjectFlyoutItem}
                                                            onClick={this.handleClickNew3dInNewTab}
                                                        >
                                                            <span
                                                                className={styles.newProjectFlyoutTitle}
                                                            >
                                                                {'新建 3D 项目'}
                                                                <span
                                                                    className={
                                                                        styles.newProjectFlyoutBadge
                                                                    }
                                                                >
                                                                    {'测试'}
                                                                </span>
                                                            </span>
                                                            <span
                                                                className={styles.newProjectFlyoutHint}
                                                            >
                                                                {'带 3D 视口与「3D 空间」积木'}
                                                            </span>
                                                        </button>
                                                    </div>
                                                ) : null}
                                            </div>
                                            <MenuItem onClick={this.handleClickOpenHome}>
                                                {'打开首页'}
                                            </MenuItem>
                                        </React.Fragment>
                                    ) : (
                                        <MenuItem
                                            isRtl={this.props.isRtl}
                                            onClick={this.handleClickNew}
                                        >
                                            {newProjectMessage}
                                        </MenuItem>
                                    )}
                                    {this.props.onClickNewWindow && (
                                        <MenuItem
                                            isRtl={this.props.isRtl}
                                            onClick={this.handleClickNewWindow}
                                        >
                                            <FormattedMessage
                                                defaultMessage="New window"
                                                // eslint-disable-next-line max-len
                                                description="Part of desktop app. Menu bar item that creates a new window."
                                                id="tw.menuBar.newWindow"
                                            />
                                        </MenuItem>
                                    )}
                                    {(this.props.canSave || this.props.canCreateCopy || this.props.canRemix) && (
                                        <MenuSection>
                                            {this.props.canSave && !isHomePage && (
                                                <MenuItem onClick={this.handleClickSave}>
                                                    {saveNowMessage}
                                                </MenuItem>
                                            )}
                                            {this.props.canCreateCopy && !isHomePage && (
                                                <MenuItem onClick={this.handleOpenExportWindow}>
                                                    {createCopyMessage}
                                                </MenuItem>
                                            )}
                                            {this.props.canRemix && (
                                                <MenuItem onClick={this.handleClickRemix}>
                                                    {remixMessage}
                                                </MenuItem>
                                            )}
                                        </MenuSection>
                                    )}
                                    <MenuSection>
                                        <MenuItem
                                            onClick={this.props.onStartSelectingFileUpload}
                                        >
                                            {this.props.intl.formatMessage(sharedMessages.loadFromComputerTitle)}
                                        </MenuItem>
                                        {!isHomePage && (
                                            <SB3Downloader
                                                showSaveFilePicker={this.props.showSaveFilePicker}
                                            >
                                                {(_className, _downloadProject, extended) => (
                                                    <React.Fragment>
                                                        {extended.available && (
                                                            <React.Fragment>
                                                                {extended.name !== null && (
                                                                    // eslint-disable-next-line max-len
                                                                    <MenuItem onClick={this.getSaveToComputerHandler(extended.saveToLastFile)}>
                                                                        <FormattedMessage
                                                                            defaultMessage="Save to {file}"
                                                                            // eslint-disable-next-line max-len
                                                                            description="Menu bar item to save project to an existing file on the user's computer"
                                                                            id="tw.saveTo"
                                                                            values={{
                                                                                file: extended.name
                                                                            }}
                                                                        />
                                                                    </MenuItem>
                                                                )}
                                                                <MenuItem onClick={this.handleOpenExportWindow}>
                                                                    <FormattedMessage
                                                                        defaultMessage="Save as..."
                                                                        // eslint-disable-next-line max-len
                                                                        description="Menu bar item to select a new file to save the project as"
                                                                        id="tw.saveAs"
                                                                    />
                                                                </MenuItem>
                                                            </React.Fragment>
                                                        )}
                                                        {notScratchDesktop() && (
                                                            <MenuItem
                                                                onClick={this.handleOpenExportWindow}
                                                            >
                                                                {extended.available ? (
                                                                    <FormattedMessage
                                                                        defaultMessage="Save to separate file..."
                                                                        // eslint-disable-next-line max-len
                                                                        description="Download the project once, without being able to easily save to the same spot"
                                                                        id="tw.oldDownload"
                                                                    />
                                                                ) : (
                                                                    <FormattedMessage
                                                                        defaultMessage="Save to your computer"
                                                                        description="Menu bar item for downloading a project to your computer" // eslint-disable-line max-len
                                                                        id="gui.menuBar.downloadToComputer"
                                                                    />
                                                                )}
                                                            </MenuItem>
                                                        )}
                                                    </React.Fragment>
                                                )}
                                            </SB3Downloader>
                                        )}
                                    </MenuSection>
                                    {this.props.onClickPackager && (
                                        <MenuSection>
                                            <MenuItem
                                                onClick={this.handleClickPackager}
                                            >
                                                <FormattedMessage
                                                    defaultMessage="Package project"
                                                    // eslint-disable-next-line max-len
                                                    description="Menu bar item to open the current project in the packager"
                                                    id="tw.menuBar.package"
                                                />
                                            </MenuItem>
                                        </MenuSection>
                                    )}
                                    <MenuSection>
                                        <MenuItem onClick={this.handleClickRestorePoints}>
                                            <FormattedMessage
                                                defaultMessage="Restore points"
                                                description="Menu bar item to manage restore points"
                                                id="tw.menuBar.restorePoints"
                                            />
                                        </MenuItem>
                                    </MenuSection>
                                </MenuBarMenu>
                            </MenuLabel>
                        )}
                        <MenuLabel
                            open={this.props.editMenuOpen}
                            onOpen={this.props.onClickEdit}
                            onClose={this.props.onRequestCloseEdit}
                        >
                            <img
                                src={editIcon}
                                draggable={false}
                                width={20}
                                height={20}
                            />
                            <span className={styles.collapsibleLabel}>
                                <FormattedMessage
                                    defaultMessage="Edit"
                                    description="Text for edit dropdown menu"
                                    id="gui.menuBar.edit"
                                />
                            </span>
                            <img
                                src={dropdownCaret}
                                draggable={false}
                                width={8}
                                height={5}
                            />
                            <MenuBarMenu
                                className={classNames(styles.menuBarMenu)}
                                open={this.props.editMenuOpen}
                                place={this.props.isRtl ? 'left' : 'right'}
                            >
                                {this.props.isPlayerOnly ? null : (
                                    <DeletionRestorer>{(handleRestore, {restorable, deletedItem}) => (
                                        <MenuItem
                                            className={classNames({[styles.disabled]: !restorable})}
                                            onClick={this.handleRestoreOption(handleRestore)}
                                        >
                                            {this.restoreOptionMessage(deletedItem)}
                                        </MenuItem>
                                    )}</DeletionRestorer>
                                )}
                                <MenuSection>
                                    <TurboMode>{(toggleTurboMode, {turboMode}) => (
                                        <MenuItem onClick={toggleTurboMode}>
                                            {turboMode ? (
                                                <FormattedMessage
                                                    defaultMessage="Turn off Turbo Mode"
                                                    description="Menu bar item for turning off turbo mode"
                                                    id="gui.menuBar.turboModeOff"
                                                />
                                            ) : (
                                                <FormattedMessage
                                                    defaultMessage="Turn on Turbo Mode"
                                                    description="Menu bar item for turning on turbo mode"
                                                    id="gui.menuBar.turboModeOn"
                                                />
                                            )}
                                        </MenuItem>
                                    )}</TurboMode>
                                    <FramerateChanger>{(changeFramerate, {framerate}) => (
                                        <MenuItem onClick={changeFramerate}>
                                            {framerate === 60 ? (
                                                <FormattedMessage
                                                    defaultMessage="Turn off 60 FPS Mode"
                                                    description="Menu bar item for turning off 60 FPS mode"
                                                    id="tw.menuBar.60off"
                                                />
                                            ) : (
                                                <FormattedMessage
                                                    defaultMessage="Turn on 60 FPS Mode"
                                                    description="Menu bar item for turning on 60 FPS mode"
                                                    id="tw.menuBar.60on"
                                                />
                                            )}
                                        </MenuItem>
                                    )}</FramerateChanger>
                                    <ChangeUsername>{changeUsername => (
                                        <MenuItem onClick={changeUsername}>
                                            <FormattedMessage
                                                defaultMessage="Change Username"
                                                description="Menu bar item for changing the username"
                                                id="tw.menuBar.changeUsername"
                                            />
                                        </MenuItem>
                                    )}</ChangeUsername>
                                    <CloudVariablesToggler>{(toggleCloudVariables, {enabled, canUseCloudVariables}) => (
                                        <MenuItem
                                            className={classNames({[styles.disabled]: !canUseCloudVariables})}
                                            onClick={toggleCloudVariables}
                                        >
                                            {canUseCloudVariables ? (
                                                enabled ? (
                                                    <FormattedMessage
                                                        defaultMessage="Disable Cloud Variables"
                                                        description="Menu bar item for disabling cloud variables"
                                                        id="tw.menuBar.cloudOff"
                                                    />
                                                ) : (
                                                    <FormattedMessage
                                                        defaultMessage="Enable Cloud Variables"
                                                        description="Menu bar item for enabling cloud variables"
                                                        id="tw.menuBar.cloudOn"
                                                    />
                                                )
                                            ) : (
                                                <FormattedMessage
                                                    defaultMessage="Cloud Variables are not Available"
                                                    // eslint-disable-next-line max-len
                                                    description="Menu bar item for when cloud variables are not available"
                                                    id="tw.menuBar.cloudUnavailable"
                                                />
                                            )}
                                        </MenuItem>
                                    )}</CloudVariablesToggler>
                                </MenuSection>
                                <MenuSection>
                                    <MenuItem onClick={this.handleClickAdvanced}>
                                        <FormattedMessage
                                            defaultMessage="Advanced Settings"
                                            description="Menu bar item for advanced settings"
                                            id="tw.menuBar.moreSettings"
                                        />
                                    </MenuItem>
                                </MenuSection>
                            </MenuBarMenu>
                        </MenuLabel>
                        <BilupMenuBar />
                        {this.props.isTotallyNormal && (
                            <MenuLabel
                                open={this.props.modeMenuOpen}
                                onOpen={this.props.onClickMode}
                                onClose={this.props.onRequestCloseMode}
                            >
                                <FormattedMessage
                                    defaultMessage="Mode"
                                    description="Mode menu item in the menu bar"
                                    id="gui.menuBar.modeMenu"
                                />
                                <MenuBarMenu
                                    className={classNames(styles.menuBarMenu)}
                                    open={this.props.modeMenuOpen}
                                    place={this.props.isRtl ? 'left' : 'right'}
                                >
                                    <MenuSection>
                                        <MenuItem onClick={this.handleSetMode('NOW')}>
                                            <span className={classNames({[styles.inactive]: !this.props.modeNow})}>
                                                {'✓'}
                                            </span>
                                            {' '}
                                            <FormattedMessage
                                                defaultMessage="Normal mode"
                                                description="April fools: resets editor to not have any pranks"
                                                id="gui.menuBar.normalMode"
                                            />
                                        </MenuItem>
                                        <MenuItem onClick={this.handleSetMode('2020')}>
                                            <span className={classNames({[styles.inactive]: !this.props.mode2020})}>
                                                {'✓'}
                                            </span>
                                            {' '}
                                            <FormattedMessage
                                                defaultMessage="Caturday mode"
                                                description="April fools: Cat blocks mode"
                                                id="gui.menuBar.caturdayMode"
                                            />
                                        </MenuItem>
                                    </MenuSection>
                                </MenuBarMenu>
                            </MenuLabel>
                        )}

                        {this.props.onClickAddonSettings && (
                            <div
                                className={classNames(styles.menuBarItem, styles.hoverable)}
                                onClick={this.handleClickAddons}
                            >
                                <img
                                    src={addonsIcon}
                                    draggable={false}
                                    width={20}
                                    height={20}
                                />
                                <span className={styles.collapsibleLabel}>
                                    <FormattedMessage
                                        defaultMessage="Addons"
                                        description="Button to open addon settings"
                                        id="tw.menuBar.addons"
                                    />
                                </span>
                            </div>
                        )}
                        {this.props.onClickSettingsModal && (
                            <div
                                className={classNames(styles.menuBarItem, styles.hoverable)}
                                onClick={this.handleClickAdvanced}
                            >
                                <img
                                    src={advancedIcon}
                                    draggable={false}
                                    width={20}
                                    height={20}
                                />
                                <span className={styles.collapsibleLabel}>
                                    <FormattedMessage
                                        defaultMessage="Advanced"
                                        description="Button to open advanced settings menu"
                                        id="tw.menuBar.advanced"
                                    />
                                </span>
                            </div>
                        )}
                        {/* SKY：工具菜单（版本管理等）。仅在 sky-editor 主题出现，
                            不进入 bilup 主题，Bilup UI 保持原样。 */}
                        {(this.props.uiTheme === 'sky-editor') && (
                            <MenuLabel
                                open={this.state.toolsMenuOpen}
                                onOpen={this.handleOpenToolsMenu}
                                onClose={this.handleCloseToolsMenu}
                            >
                                <img
                                    src={toolsIcon}
                                    draggable={false}
                                    width={20}
                                    height={20}
                                />
                                <span className={styles.collapsibleLabel}>
                                    {'工具'}
                                </span>
                                <img
                                    src={dropdownCaret}
                                    draggable={false}
                                    width={8}
                                    height={5}
                                />
                                <MenuBarMenu
                                    className={classNames(styles.menuBarMenu)}
                                    open={this.state.toolsMenuOpen}
                                    place={this.props.isRtl ? 'left' : 'right'}
                                >
                                    <MenuSection>
                                        <MenuItem onClick={this.handleOpenGitWindow}>
                                            {'Git 版本管理'}
                                        </MenuItem>
                                        <MenuItem onClick={this.handleOpenRemoteCoopWindow}>
                                            {'远程协作'}
                                        </MenuItem>
                                    </MenuSection>
                                    <MenuSection>
                                        <MenuItem onClick={this.handleClickAddons}>
                                            {'扩展管理'}
                                        </MenuItem>
                                    </MenuSection>
                                </MenuBarMenu>
                            </MenuLabel>
                        )}
                        {/* SKY：工作区书签（记视角，不改积木），维持在工具菜单旁；首页无工作区，隐藏 */}
                        {(this.props.uiTheme === 'sky-editor' && !isHomePage) && (
                            <BookmarkMenu
                                menuBarPosition={this.props.menuBarPosition}
                                vm={this.props.vm}
                            />
                        )}
                    </div>

                    <Divider className={styles.divider} />

                    {this.props.canEditTitle ? (
                        <div
                            aria-hidden={hideProjectTitle ? 'true' : undefined}
                            className={classNames(
                                styles.menuBarItem,
                                styles.growable,
                                styles.titleSlot,
                                {
                                    [styles.titleSlotHome]: hideProjectTitle
                                }
                            )}
                            data-project-title-slot={hideProjectTitle ? 'hidden' : 'visible'}
                        >
                            <MenuBarItemTooltip
                                enable
                                id="title-field"
                            >
                                <ProjectTitleInput
                                    className={classNames(styles.titleFieldGrowable)}
                                />
                            </MenuBarItemTooltip>
                        </div>
                    ) : ((this.props.authorUsername && this.props.authorUsername !== this.props.username) ? (
                        <AuthorInfo
                            className={styles.authorInfo}
                            imageUrl={this.props.authorThumbnailUrl}
                            projectId={this.props.projectId}
                            projectTitle={this.props.projectTitle}
                            userId={this.props.authorId}
                            username={this.props.authorUsername}
                        />
                    ) : null)}
                    {this.props.canShare ? (
                        (this.props.isShowingProject || this.props.isUpdating) && (
                            <div className={classNames(styles.menuBarItem)}>
                                <ProjectWatcher onDoneUpdating={this.props.onSeeCommunity}>
                                    {
                                        waitForUpdate => (
                                            <ShareButton
                                                className={styles.menuBarButton}
                                                isShared={this.props.isShared}
                                                /* eslint-disable react/jsx-no-bind */
                                                onClick={() => {
                                                    this.handleClickShare(waitForUpdate);
                                                }}
                                                /* eslint-enable react/jsx-no-bind */
                                            />
                                        )
                                    }
                                </ProjectWatcher>
                            </div>
                        )
                    ) : this.props.showComingSoon ? (
                        <div className={classNames(styles.menuBarItem)}>
                            <MenuBarItemTooltip id="share-button">
                                <ShareButton className={styles.menuBarButton} />
                            </MenuBarItemTooltip>
                        </div>
                    ) : null}
                    {this.props.canRemix && (
                        <div className={classNames(styles.menuBarItem)}>
                            {remixButton}
                        </div>
                    )}
                    <div
                        aria-hidden={hideCommunityButton ? 'true' : null}
                        className={classNames(
                            styles.menuBarItem,
                            styles.communityButtonWrapper,
                            styles.communityButtonSlot,
                            {
                                [styles.communityButtonSlotHome]: hideCommunityButton
                            }
                        )}
                        data-community-button={hideCommunityButton ? 'hidden' : 'visible'}
                        data-sky-menu-key="community"
                    >
                        {this.props.enableCommunity ? (
                            <ProjectWatcher onDoneUpdating={this.props.onSeeCommunity}>
                                {
                                    waitForUpdate => (
                                        <CommunityButton
                                            className={styles.menuBarButton}
                                            /* eslint-disable react/jsx-no-bind */
                                            onClick={() => {
                                                this.handleClickSeeCommunity(waitForUpdate);
                                            }}
                                            /* eslint-enable react/jsx-no-bind */
                                        />
                                    )
                                }
                            </ProjectWatcher>
                        ) : (this.props.showComingSoon ? (
                            <MenuBarItemTooltip id="community-button">
                                <CommunityButton className={styles.menuBarButton} />
                            </MenuBarItemTooltip>
                        ) : (this.props.enableSeeInside ? (
                            <SeeInsideButton
                                className={styles.menuBarButton}
                                onClick={this.handleClickSeeInside}
                            />
                        ) : []))}
                    </div>
                    {/* SKY: 反馈按钮 → 统一打开反馈窗口 / 独立反馈页 */}
                    <div
                        className={classNames(styles.menuBarItem, {
                            [styles.feedbackHome]: isHomePage
                        })}
                        data-sky-menu-key="feedback"
                    >
                        <Button
                            className={styles.feedbackButton}
                            onClick={openFeedback}
                        >
                            <FormattedMessage
                                defaultMessage="{APP_NAME} Feedback"
                                description="Button to give feedback in the menu bar"
                                id="tw.feedbackButton"
                                values={{
                                    APP_NAME
                                }}
                            />
                        </Button>
                    </div>
                    {/* SKY: 音乐播放器入口按钮
                        用原生 button 而非 Button 组件：Button 会多包一层 .content div，
                        CSS Modules 下无法跨模块命中，导致图标与文字竖排。 */}
                    <div
                        className={styles.menuBarItem}
                        data-sky-menu-key="music"
                    >
                        <button
                            className={styles.musicPlayerButton}
                            onClick={this.handleOpenMusicPlayer}
                            id="sky.musicPlayerButton"
                        >
                            <MusicIcon size={16} />
                            <FormattedMessage
                                defaultMessage="Music"
                                description="Button to open the music player in the menu bar"
                                id="sky.musicPlayer.menuButton"
                            />
                        </button>
                    </div>
                </div>

                <div className={styles.menuBarSpacer} />

                <div className={styles.accountArea}>
                    <div className={styles.accountInfoGroup}>
                        {!isHomePage && (
                            <TWSaveStatus
                                showSaveFilePicker={this.props.showSaveFilePicker}
                                onRequestExport={this.handleOpenExportWindow}
                            />
                        )}
                    </div>
                    {aboutButton}
                </div>
            </Box>
        );

        return (
            <React.Fragment>
                {menuBar}
                {isFramelessDesktop() ? <DesktopWindowControls /> : null}
                <TWNews />
                {this.state.settingsWindowOpen && (
                    <SettingsWindow
                        onClose={this.handleCloseSettingsWindow}
                        defaultTab={this.state.settingsWindowTab}
                        focusAnchor={this.state.settingsWindowAnchor}
                        navigationToken={this.state.settingsWindowRequest}
                        canChangeLanguage={this.props.canChangeLanguage}
                        canChangeTheme={this.props.canChangeTheme}
                        onClickDesktopSettings={
                            this.props.onClickDesktopSettings &&
                            this.handleClickDesktopSettings
                        }
                        // eslint-disable-next-line react/jsx-no-bind
                        onOpenCustomSettings={
                            this.props.onClickAddonSettings &&
                            this.props.onClickAddonSettings.bind(null, 'editor-theme3')
                        }
                    />
                )}
                {(this.props.uiTheme === 'sky-editor' && this.state.addonsWindowOpen) && (
                    <AddonsWindow
                        onClose={this.handleCloseAddonsWindow}
                    />
                )}
                {(this.props.uiTheme === 'sky-editor' && this.state.packagerWindowOpen) && (
                    <PackagerWindow
                        onClose={this.handleClosePackagerWindow}
                    />
                )}
                {this.state.exportWindowOpen && (
                    <ExportWindow
                        onClose={this.handleCloseExportWindow}
                    />
                )}
                {(this.props.uiTheme === 'sky-editor' && this.state.gitWindowOpen) && (
                    <GitWindow
                        onClose={this.handleCloseGitWindow}
                    />
                )}
                {(this.props.uiTheme === 'sky-editor' && this.state.remoteCoopWindowOpen) && (
                    <RemoteCoopWindow
                        onClose={this.handleCloseRemoteCoopWindow}
                    />
                )}
            </React.Fragment>
        );
    }
}

MenuBar.propTypes = {
    activePage: PropTypes.string,
    enableSeeInside: PropTypes.bool,
    onClickSeeInside: PropTypes.func,
    aboutMenuOpen: PropTypes.bool,
    accountMenuOpen: PropTypes.bool,
    authorId: PropTypes.oneOfType([PropTypes.string, PropTypes.bool]),
    authorThumbnailUrl: PropTypes.string,
    authorUsername: PropTypes.oneOfType([PropTypes.string, PropTypes.bool]),
    autoUpdateProject: PropTypes.func,
    canChangeLanguage: PropTypes.bool,
    canChangeTheme: PropTypes.bool,
    canCreateCopy: PropTypes.bool,
    canCreateNew: PropTypes.bool,
    canEditTitle: PropTypes.bool,
    canManageFiles: PropTypes.bool,
    canRemix: PropTypes.bool,
    canSave: PropTypes.bool,
    canSaveProject: PropTypes.bool,
    canShare: PropTypes.bool,
    className: PropTypes.string,
    errors: PropTypes.arrayOf(PropTypes.shape({
        sprite: PropTypes.string,
        error: PropTypes.string,
        id: PropTypes.number
    })),
    errorsMenuOpen: PropTypes.bool,
    onClickErrors: PropTypes.func,
    onRequestCloseErrors: PropTypes.func,
    confirmReadyToReplaceProject: PropTypes.func,
    currentLocale: PropTypes.string.isRequired,
    editMenuOpen: PropTypes.bool,
    enableCommunity: PropTypes.bool,
    fileMenuOpen: PropTypes.bool,
    fileHandle: PropTypes.shape({
        name: PropTypes.string
    }),
    handleSaveProject: PropTypes.func,
    intl: intlShape,
    isPlayerOnly: PropTypes.bool,
    isRtl: PropTypes.bool,
    isShared: PropTypes.bool,
    isShowingProject: PropTypes.bool,
    isTotallyNormal: PropTypes.bool,
    isUpdating: PropTypes.bool,
    locale: PropTypes.string.isRequired,
    loginMenuOpen: PropTypes.bool,
    mode1920: PropTypes.bool,
    mode1990: PropTypes.bool,
    mode2020: PropTypes.bool,
    mode220022BC: PropTypes.bool,
    modeMenuOpen: PropTypes.bool,
    modeNow: PropTypes.bool,
    onClickAbout: PropTypes.oneOfType([
        PropTypes.func, // button mode: call this callback when the About button is clicked
        PropTypes.arrayOf( // menu mode: list of items in the About menu
            PropTypes.shape({
                title: PropTypes.string, // text for the menu item
                onClick: PropTypes.func // call this callback when the menu item is clicked
            })
        )
    ]),
    onClickAccount: PropTypes.func,
    onClickAddonSettings: PropTypes.func,
    openMusicPlayer: PropTypes.func,
    onClickDesktopSettings: PropTypes.func,
    onClickPackager: PropTypes.func,
    onClickRestorePoints: PropTypes.func,
    onClickEdit: PropTypes.func,
    onClickFile: PropTypes.func,
    onClickLogin: PropTypes.func,
    onClickMode: PropTypes.func,
    onClickNew: PropTypes.func,
    onClickNewWindow: PropTypes.func,
    onClickRemix: PropTypes.func,
    onClickSave: PropTypes.func,
    onClickSaveAsCopy: PropTypes.func,
    onClickSettings: PropTypes.func,
    onClickSettingsModal: PropTypes.func,
    onLogOut: PropTypes.func,
    onOpenRegistration: PropTypes.func,
    onOpenTipLibrary: PropTypes.func,
    onProjectTelemetryEvent: PropTypes.func,
    onRequestCloseAbout: PropTypes.func,
    onRequestCloseAccount: PropTypes.func,
    onRequestCloseEdit: PropTypes.func,
    onRequestCloseFile: PropTypes.func,
    onRequestCloseLogin: PropTypes.func,
    onRequestCloseMode: PropTypes.func,
    onRequestCloseSettings: PropTypes.func,
    onRequestOpenAbout: PropTypes.func,
    onSeeCommunity: PropTypes.func,
    onSetTimeTravelMode: PropTypes.func,
    onShare: PropTypes.func,
    onStartSelectingFileUpload: PropTypes.func,
    onToggleLoginOpen: PropTypes.func,
    projectId: PropTypes.string,
    projectTitle: PropTypes.string,
    renderLogin: PropTypes.func,
    sessionExists: PropTypes.bool,
    settingsMenuOpen: PropTypes.bool,
    shouldSaveBeforeTransition: PropTypes.func,
    showSaveFilePicker: PropTypes.func,
    showComingSoon: PropTypes.bool,
    username: PropTypes.string,
    uiTheme: PropTypes.string,
    menuBarPosition: PropTypes.string,
    userOwnsProject: PropTypes.bool,
    vm: PropTypes.instanceOf(VM).isRequired
};

MenuBar.defaultProps = {
    onShare: () => {}
};

const mapStateToProps = (state, ownProps) => {
    const loadingState = state.scratchGui.projectState.loadingState;
    const user = state.session && state.session.session && state.session.session.user;
    return {
        activePage: state.scratchGui.projectPage.activePage,
        authorUsername: state.scratchGui.tw.author.username,
        authorThumbnailUrl: state.scratchGui.tw.author.thumbnail,
        projectId: state.scratchGui.projectState.projectId,
        aboutMenuOpen: aboutMenuOpen(state),
        accountMenuOpen: accountMenuOpen(state),
        currentLocale: state.locales.locale,
        fileMenuOpen: fileMenuOpen(state),
        editMenuOpen: editMenuOpen(state),
        errors: state.scratchGui.tw.compileErrors,
        errorsMenuOpen: errorsMenuOpen(state),
        isPlayerOnly: state.scratchGui.mode.isPlayerOnly,
        isRtl: state.locales.isRtl,
        isUpdating: getIsUpdating(loadingState),
        isShowingProject: getIsShowingProject(loadingState),
        locale: state.locales.locale,
        loginMenuOpen: loginMenuOpen(state),
        modeMenuOpen: modeMenuOpen(state),
        projectTitle: state.scratchGui.projectTitle,
        sessionExists: state.session && typeof state.session.session !== 'undefined',
        settingsMenuOpen: settingsMenuOpen(state),
        username: user ? user.username : null,
        uiTheme: state.scratchGui.uiTheme,
        menuBarPosition: state.scratchGui.menuBarPosition,
        userOwnsProject: ownProps.authorUsername && user &&
            (ownProps.authorUsername === user.username),
        vm: state.scratchGui.vm,
        mode220022BC: isTimeTravel220022BC(state),
        mode1920: isTimeTravel1920(state),
        mode1990: isTimeTravel1990(state),
        mode2020: isTimeTravel2020(state),
        modeNow: isTimeTravelNow(state)
    };
};

const mapDispatchToProps = dispatch => ({
    onClickSeeInside: () => dispatch(setPlayer(false)),
    autoUpdateProject: () => dispatch(autoUpdateProject()),
    onOpenTipLibrary: () => dispatch(openTipsLibrary()),
    onClickAccount: () => dispatch(openAccountMenu()),
    onRequestCloseAccount: () => dispatch(closeAccountMenu()),
    onClickFile: () => dispatch(openFileMenu()),
    onRequestCloseFile: () => dispatch(closeFileMenu()),
    onClickEdit: () => dispatch(openEditMenu()),
    onRequestCloseEdit: () => dispatch(closeEditMenu()),
    onClickErrors: () => dispatch(openErrorsMenu()),
    onRequestCloseErrors: () => dispatch(closeErrorsMenu()),
    onClickLogin: () => dispatch(openLoginMenu()),
    onRequestCloseLogin: () => dispatch(closeLoginMenu()),
    onClickMode: () => dispatch(openModeMenu()),
    onRequestCloseMode: () => dispatch(closeModeMenu()),
    onRequestOpenAbout: () => dispatch(openAboutMenu()),
    onRequestCloseAbout: () => dispatch(closeAboutMenu()),
    onClickRestorePoints: () => dispatch(openRestorePointModal()),
    onClickSettings: () => dispatch(openSettingsMenu()),
    onClickSettingsModal: () => {
        dispatch(closeEditMenu());
        dispatch(openSettingsModal());
    },
    onRequestCloseSettings: () => dispatch(closeSettingsMenu()),
    onClickNew: needSave => {
        dispatch(requestNewProject(needSave));
        dispatch(setFileHandle(null));
    },
    onClickRemix: () => dispatch(remixProject()),
    onClickSave: () => dispatch(manualUpdateProject()),
    onClickSaveAsCopy: () => dispatch(saveProjectAsCopy()),
    onSeeCommunity: () => dispatch(setPlayer(true)),
    onSetTimeTravelMode: mode => dispatch(setTimeTravel(mode))
});

export default compose(
    injectIntl,
    MenuBarHOC,
    connect(
        mapStateToProps,
        mapDispatchToProps
    )
)(MenuBar);
