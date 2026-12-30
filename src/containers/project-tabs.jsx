import PropTypes from 'prop-types';
import React from 'react';
import {connect} from 'react-redux';

import FeedbackWindow from '../components/feedback-window/feedback-window.jsx';
import FeedbackFormWindow from '../components/feedback-window/feedback-form-window.jsx';
import NewProjectDialog from '../components/new-project-dialog/new-project-dialog.jsx';
import ProjectTabs from '../components/project-tabs/project-tabs.jsx';
import Loader from '../components/loader/loader.jsx';
import downloadBlob from '../lib/download-blob';
import {exportProjectArchive} from '../lib/project-formats/export-formats';
import {FORMAT} from '../lib/project-formats/detect';
import {loadAnyProject} from '../lib/project-formats';
import {build3dProjectData, THREE_D_PROJECT_TITLE} from '../lib/project-formats/three-d-project';
import {buildSky3dProjectData, SKY3D_PROJECT_TITLE} from '../lib/project-formats/sky3d-game-project';
import notificationCenter from '../lib/sky-notification-center.js';
import {flushThumbnails} from '../lib/sky-3d-thumbnails.js';
import storage from '../lib/storage';
import {t as skyT} from '../Theme/sky-editor/lib/i18n.js';
import {
    subscribeNew3dProjectInNewTab,
    subscribeNewProjectDialog,
    subscribeNewProjectInCurrentTab,
    subscribeNewProjectInNewTab,
    subscribeOpenHomeTab,
    subscribeOpenPlayerPage,
    subscribeOpenProjectFile
} from '../lib/project-tabs-events';
import {saveLastProject} from '../lib/sky-last-project';
import {
    publishOpenProjects,
    subscribeActivateOpenProject,
    subscribeCreateOpenProject
} from '../lib/sky-open-projects';
import {saveTabSession, takeResumeTabSession, takeRequestedTab} from '../lib/sky-tab-session';
import {
    clearProjectTrash,
    dropProjectTrash,
    exportProjectTrash,
    importProjectTrash,
    setActiveProjectKey
} from '../lib/project-trash';
import {subscribeOpenFeedback} from '../lib/sky-feedback';
import {openSkyWindow} from '../lib/sky-window-registry';
import {setProjectTitle} from '../reducers/project-title';
import {setProjectUnchanged} from '../reducers/project-changed';
import {setActiveProjectPage} from '../reducers/project-page';
import {setFileHandle} from '../reducers/tw';

const DEFAULT_PROJECT_TITLE = 'SKYEditor 项目';
const HOME_TAB_ID = 'home';

/** 三种作品形式的新建标题统一为默认名称 */
const TITLES = {
    '2d': DEFAULT_PROJECT_TITLE,
    '3d': THREE_D_PROJECT_TITLE,
    'sky3d': SKY3D_PROJECT_TITLE
};

/** 三种作品形式给 Agent / 卡片展示的统一名称 */
const PROJECT_KIND_LABELS = {
    '2d': 'Scratch 2D 项目',
    '3d': '3D 项目',
    'sky3d': 'SKY 3D 混合项目'
};

/** 把 Agent / 外部传入的项目类型归一化为内部 2d / 3d / sky3d */
const normalizeProjectKind = value => {
    const raw = String(value === undefined || value === null ? '' : value).trim().toLowerCase();
    if (!raw || raw === '2d' || raw === 'scratch' || raw === 'scratch2d' || raw === 'scratch-2d' ||
        raw === '2d项目' || raw === '2d 项目' || raw === 'scratch项目' || raw === 'scratch 项目') {
        return '2d';
    }
    if (raw === '3d' || raw === 'three' || raw === 'three3d' || raw === '3d项目' || raw === '3d 项目') {
        return '3d';
    }
    if (raw === 'sky3d' || raw === 'sky-3d' || raw === 'sky 3d' || raw === 'hybrid' || raw === 'mixed' ||
        raw === '3d混合' || raw === '3d混合项目' || raw === '3d 混合项目' || raw === 'sky 3d 混合项目') {
        return 'sky3d';
    }
    return null;
};

const normalizeRequestedProjectTitle = value => {
    const raw = String(value === undefined || value === null ? '' : value).trim();
    return raw ? raw.slice(0, 120) : '';
};

/**
 * 按作品形式把默认项目底子改造成对应模板。
 * 三种形式共用一条新建链路，只有这一步不同。
 * @param {'2d'|'3d'|'sky3d'} kind 作品形式
 * @param {object} base 默认项目底子
 * @returns {object|null} 可直接 loadProject 的项目对象
 */
const buildSnapshot = (kind, base) => {
    if (kind === '3d') return build3dProjectData(base);
    if (kind === 'sky3d') return buildSky3dProjectData(base);
    return base;
};

// 项目新建 / 导入 / 关闭结果统一走编辑器右下角全局通知
const notifyProject = (message, type = 'success', options = {}) => {
    if (!message) return;
    try {
        notificationCenter.show(message, type, {
            title: options.title || '项目',
            key: options.key
        });
    } catch (error) {
        // 通知中心异常不影响项目操作本身
    }
};

const projectErrorText = (error, fallback) => (error && error.message) || fallback;

/**
 * 把当前打开的项目标签广播给文件管理器「工作区」。
 * 只传标题/脏标记/激活项，不传快照；切标签仍由本容器自己的 handleSelectTab 完成。
 */
const broadcastOpenProjects = ({tabs, activeId, busy}) => {
    const active = tabs.find(tab => tab.id === activeId) || null;
    publishOpenProjects({
        projects: tabs
            .filter(tab => tab.kind === 'project')
            .map(tab => ({
                id: tab.id,
                title: tab.title || DEFAULT_PROJECT_TITLE,
                dirty: !!tab.dirty,
                spaceKind: tab.spaceKind || '2d'
            })),
        activeProjectId: active && active.kind === 'project' ? active.id : null,
        busy: !!busy
    });
};

/**
 * 标签栏容器：把「标签页」映射成"一份可随时换入换出的 sb3 快照"。
 *
 * 设计取舍：
 *   - 单 VM / 单 Redux store 的架构下，无法真正并行跑多份项目。切标签时把当前
 *     项目序列化成 sb3 存进标签，再把目标标签的快照 loadProject 进同一个 VM，
 *     等价于"多开"但不复制运行时（脚本、舞台、监视器都只有一个）。
 *   - 首页（kind: 'home'）也是普通标签：可排序、复制、关闭；切过去时只保存当前
 *     作品快照、不加载任何项目，VM 里保留原项目，只是被首页盖住；切回项目标签再
 *     把快照装回去。首页不参与重命名和导出（保存 .sb3）。
 *   - 新建标签页 / 新建到当前标签页直接加载本地缓存的默认项目（storage 内置），
 *     不依赖网络，也不再走 requestNewProject 的异步 redux 流程，便于"等加载完再切换"。
 *   - 标题与"未保存"标记跟随 redux（projectTitle / projectChanged），
 *     切走时写回标签，切回来时再写回 redux。
 *   - 右键菜单（复制 / 重命名 / 保存 / 关闭）只改对应标签，不打断当前编辑；
 *     首页菜单保留复制 / 关闭，隐藏重命名 / 保存。
 */
class ProjectTabsContainer extends React.Component {
    constructor (props) {
        super(props);
        this.state = {
            // 默认只打开首页：不预置任何项目标签，VM 里的默认作品由首页盖住，
            // 等用户「新建」或打开作品时再落成项目标签。
            tabs: [{
                id: HOME_TAB_ID,
                kind: 'home',
                title: skyT('首页'),
                snapshot: null,
                dirty: false
            }],
            activeId: HOME_TAB_ID,
            busy: false,
            // 「新建项目」专用的加载层：启动时不显示，只在真正创建作品时覆盖编辑器
            newProjectLoading: false,
            // 「新建作品」格式弹窗：标签栏「+」、首页「新建项目」都先经过它
            newProjectDialogOpen: false,
            // 「反馈」窗口：菜单栏反馈按钮（所有主题共用）打开
            feedbackWindowOpen: false,
            // 「创建反馈」窗口：反馈窗口里点「创建反馈」后另开的独立表单窗口
            feedbackFormWindowOpen: false,
            // 最近一次提交的反馈结果（在反馈窗口内显示成功视图）与修改内容时的表单草稿
            feedbackResult: null,
            feedbackDraft: null
        };
        this.tabSeq = 0;
        this.syncing = false;
        this.syncTimer = null;
        this.rememberTimer = null;
        this.newProjectLoadingTimer = null;
        this.newProjectLoadingStartedAt = 0;
        // VM 当前装着哪个项目标签（首页盖住编辑器时仍保留该 ID，便于返回时直接复用）
        this.loadedProjectTabId = null;
        this.loadingProjectData = false;
        this.handleVmWorkspaceUpdate = this.handleVmWorkspaceUpdate.bind(this);
        this.handleSelectTab = this.handleSelectTab.bind(this);
        this.handleCloseTab = this.handleCloseTab.bind(this);
        this.handleNewInCurrentTab = this.handleNewInCurrentTab.bind(this);
        this.handleNewInNewTab = this.handleNewInNewTab.bind(this);
        this.handleNew3dInNewTab = this.handleNew3dInNewTab.bind(this);
        this.handleNewTabRequest = this.handleNewTabRequest.bind(this);
        this.handleRenameTab = this.handleRenameTab.bind(this);
        this.handleReorderTab = this.handleReorderTab.bind(this);
        this.handleSaveTab = this.handleSaveTab.bind(this);
        this.handleDuplicateTab = this.handleDuplicateTab.bind(this);
        this.handleOpenHome = this.handleOpenHome.bind(this);
        this.handleOpenPlayerPage = this.handleOpenPlayerPage.bind(this);
        this.bootstrap = this.bootstrap.bind(this);
        this.persistTabSession = this.persistTabSession.bind(this);
        this.restoreTabSession = this.restoreTabSession.bind(this);
        this.handleOpenProjectFile = this.handleOpenProjectFile.bind(this);
        this.rememberSnapshot = this.rememberSnapshot.bind(this);
        this.handleBeforeUnload = this.handleBeforeUnload.bind(this);
        this.openNewProjectDialog = this.openNewProjectDialog.bind(this);
        this.handleCloseNewProjectDialog = this.handleCloseNewProjectDialog.bind(this);
        this.handlePickNewProjectFormat = this.handlePickNewProjectFormat.bind(this);
        this.handleOpenFeedback = this.handleOpenFeedback.bind(this);
        this.handleCloseFeedback = this.handleCloseFeedback.bind(this);
        this.handleOpenFeedbackForm = this.handleOpenFeedbackForm.bind(this);
        this.handleCloseFeedbackForm = this.handleCloseFeedbackForm.bind(this);
        this.handleEditFeedbackResult = this.handleEditFeedbackResult.bind(this);
        this.handleFeedbackSubmitted = this.handleFeedbackSubmitted.bind(this);
    }

    componentDidMount () {
        // 回收站按标签页隔离：首屏先绑定当前激活标签，后续由
        // componentDidUpdate 跟随 activeId 切换。
        setActiveProjectKey(this.state.activeId);
        broadcastOpenProjects(this.state);
        this.props.onSetActiveProjectPage(this.state.tabs[0].kind);
        this.unsubscribeNewTab = subscribeNewProjectInNewTab(this.handleNewTabRequest);
        this.unsubscribeNewProjectDialog = subscribeNewProjectDialog(this.openNewProjectDialog);
        this.unsubscribeNewCurrent = subscribeNewProjectInCurrentTab(this.handleNewInCurrentTab);
        this.unsubscribeNew3d = subscribeNew3dProjectInNewTab(this.handleNew3dInNewTab);
        this.unsubscribeOpenHome = subscribeOpenHomeTab(this.handleOpenHome);
        this.unsubscribeOpenPlayer = subscribeOpenPlayerPage(this.handleOpenPlayerPage);
        this.unsubscribeOpenProjectFile = subscribeOpenProjectFile(this.handleOpenProjectFile);
        this.unsubscribeFeedback = subscribeOpenFeedback(this.handleOpenFeedback);
        this.unsubscribeActivateOpenProject = subscribeActivateOpenProject(projectId => {
            this.handleSelectTab(projectId);
        });
        // R18：SKY Agent 请求新建项目（支持自定义名称 / 2d / 3d / sky3d）
        this.unsubscribeCreateOpenProject = subscribeCreateOpenProject(request => {
            this.createProjectWithConfig({name: request && request.name, type: request && request.type})
                .then(result => {
                    if (request && typeof request.resolve === 'function') request.resolve(result);
                })
                .catch(error => {
                    if (request && typeof request.resolve === 'function') {
                        request.resolve({
                            ok: false,
                            error: error && error.message ? error.message : String(error)
                        });
                    }
                });
        });
        window.addEventListener('pagehide', this.handleBeforeUnload);
        if (this.props.vm && typeof this.props.vm.on === 'function') {
            this.props.vm.on('workspaceUpdate', this.handleVmWorkspaceUpdate);
        }
        this.bootstrap();
    }

    /**
     * 首页期间 VM 里的项目若被其它工具（终端 / 还原点 / 文件管理器等）改动或替换，
     * 就不能再把首页前保存的快照当作仍在 VM 里，返回作品标签时需照常按快照重载。
     */
    handleVmWorkspaceUpdate () {
        if (this.loadingProjectData) return;
        const active = this.getActiveTab();
        if (active && active.kind === 'home') {
            this.loadedProjectTabId = null;
        }
    }

    /**
     * 启动入口：普通打开编辑器时固定停在首页，不恢复项目、不加载默认作品。
     * 只有从作品页面回到源代码时（暂存会话标记仍在、带 requestedTabId）
     * 才恢复那一次标签会话；浏览器后退等无 requestedTabId 的情况也恢复
     * 会话里记录的 activeId，避免作品标签丢失。
     */
    async bootstrap () {
        const requestedTabId = takeRequestedTab();
        const wantsNewProject = new URLSearchParams(window.location.search).get('skyNew') === '1';
        if (wantsNewProject) {
            const cleanUrl = new URL(window.location.href);
            cleanUrl.searchParams.delete('skyNew');
            window.history.replaceState(null, '', `${cleanUrl.pathname}${cleanUrl.search}${cleanUrl.hash}`);
        }
        const record = await takeResumeTabSession();
        if (record) {
            try {
                await this.restoreTabSession(record, requestedTabId);
                if (wantsNewProject) this.openNewProjectDialog();
                return;
            } catch (e) {
                // eslint-disable-next-line no-console
                console.error('[ProjectTabs] 恢复标签页会话失败，回退首页', e);
            }
        }
        if (wantsNewProject) this.openNewProjectDialog();
    }

    /** 把整份会话（标签 + 快照 + 激活项）存进 IndexedDB，供跳转到作品页面后回来恢复 */
    async persistTabSession () {
        const {tabs, activeId} = this.state;
        const active = this.getActiveTab();
        let activeSnapshot = null;
        if (active && active.kind === 'project') {
            try {
                activeSnapshot = await this.captureProject();
            } catch (e) {
                activeSnapshot = null;
            }
        }
        const sessionTabs = tabs.map(tab => {
            if (tab.kind !== 'project') {
                return {id: tab.id, kind: 'home', title: skyT('首页'), dirty: false, snapshot: null};
            }
            const isActive = tab.id === activeId;
            return {
                id: tab.id,
                kind: 'project',
                title: tab.title || DEFAULT_PROJECT_TITLE,
                dirty: isActive ? !!this.props.projectChanged : !!tab.dirty,
                snapshot: isActive ? activeSnapshot : (tab.snapshot || null),
                // 空间类型必须跟着会话走，否则重开编辑器后 3D 标签会被当成 2D 保存。
                // 缩略图体积大，不写进会话，首次保存会缺 `.thumbs/`。
                spaceKind: isActive ? this.currentProjectKind() : (tab.spaceKind || '2d'),
                trash: exportProjectTrash(tab.id)
            };
        });
        const token = `session-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        await saveTabSession({tabs: sessionTabs, activeId, tabSeq: this.tabSeq}, token);
    }

    /** 恢复会话：先摆好标签栏，再把激活标签的快照装回 VM */
    async restoreTabSession (record, requestedTabId) {
        const tabs = record.tabs.map((tab, index) => {
            const tabId = tab.id || `tab-${index + 1}`;
            if (tab.kind !== 'home' && Array.isArray(tab.trash)) {
                importProjectTrash(tabId, tab.trash);
            }
            return {
                id: tabId,
                kind: tab.kind === 'home' ? 'home' : 'project',
                title: tab.kind === 'home' ? skyT('首页') : (tab.title || DEFAULT_PROJECT_TITLE),
                snapshot: tab.snapshot || null,
                spaceKind: tab.kind === 'home' ? null : (tab.spaceKind || '2d'),
                spaceMeta: null,
                dirty: !!tab.dirty,
                fileHandle: null
            };
        });
        const preferredId = requestedTabId && tabs.some(tab => tab.id === requestedTabId) ?
            requestedTabId :
            record.activeId;
        const activeId = tabs.some(tab => tab.id === preferredId) ? preferredId : tabs[0].id;
        const active = tabs.find(tab => tab.id === activeId);
        const maxIdSeq = tabs.reduce((max, tab) => {
            const match = /^tab-(\d+)$/.exec(String(tab.id));
            return match ? Math.max(max, Number(match[1])) : max;
        }, 0);
        this.tabSeq = Math.max(record.tabSeq || 0, maxIdSeq);
        this.syncing = true;
        setActiveProjectKey(activeId);
        this.setState({tabs, activeId, busy: false});
        if (!active || active.kind !== 'project') {
            this.loadedProjectTabId = null;
            this.syncing = false;
            return;
        }
        const data = active.snapshot || await this.loadDefaultProjectData();
        await this.loadProjectData(data);
        this.loadedProjectTabId = active.id;
        this.setState(state => ({
            tabs: state.tabs.map(tab => (
                tab.id === active.id ? {
                    ...tab,
                    snapshot: data,
                    spaceKind: this.currentProjectKind(),
                    spaceMeta: this.captureSpaceMeta()
                } : tab
            ))
        }));
        this.props.onSetProjectTitle(active.title);
        this.markActiveClean();
    }

    /** 「查看作品页面」：先存会话再跳过去，作品页里「转到源代码」回来时能原样恢复 */
    async handleOpenPlayerPage () {
        try {
            await this.persistTabSession();
        } catch (e) {
            // 存不下也照常跳转
        }
        window.location.assign(`${process.env.ROOT || '/'}?fps=60`);
    }

    /** 把一份 sb3 数据装进新标签页并激活 */
    async openProjectSnapshot (data, title) {
        this.setState({busy: true});
        this.syncing = true;
        try {
            await this.loadProjectData(data);
            this.tabSeq += 1;
            const tab = {
                id: `tab-${this.tabSeq}`,
                kind: 'project',
                title: title || DEFAULT_PROJECT_TITLE,
                snapshot: data,
                dirty: false,
                fileHandle: null
            };
            clearProjectTrash(tab.id);
            this.loadedProjectTabId = tab.id;
            this.setState(state => ({
                tabs: state.tabs.concat(tab),
                activeId: tab.id,
                busy: false
            }), () => {
                this.props.onSetProjectTitle(tab.title);
                this.markActiveClean();
            });
        } catch (e) {
            this.syncing = false;
            this.setState({busy: false});
            throw e;
        }
    }

    /** 记住一份项目快照，供「默认启动页 = 上次打开的项目」下次启动恢复 */
    rememberSnapshot (title, data) {
        if (!data) return;
        saveLastProject({
            title: title || DEFAULT_PROJECT_TITLE,
            data
        });
    }

    handleBeforeUnload () {
        // 页面即将卸载：尽力同步发起一次快照保存（不等待）
        const active = this.getActiveTab();
        if (!active || active.kind !== 'project') return;
        try {
            const blob = this.props.vm.saveProjectSb3();
            if (blob && typeof blob.arrayBuffer === 'function') {
                blob.arrayBuffer().then(buffer => this.rememberSnapshot(
                    this.props.projectTitle || active.title,
                    buffer
                )).catch(() => {});
            }
        } catch (e) {
            // ignore：卸载阶段的保存失败不影响主流程
        }
    }

    componentDidUpdate (prevProps, prevState) {
        broadcastOpenProjects(this.state);
        const activeIdChanged = prevState.activeId !== this.state.activeId;
        if (activeIdChanged) {
            setActiveProjectKey(this.state.activeId);
            // 文件句柄跟着当前标签走：切到别的项目时不能继续拿着上一个项目的文件句柄，
            // 否则 Ctrl+S 会把当前作品写进另一个项目的文件里。
            const nextActive = this.getActiveTab();
            this.props.onSetFileHandle(
                nextActive && nextActive.kind === 'project' ? (nextActive.fileHandle || null) : null
            );
        }
        const activePage = this.getActiveTab() ? this.getActiveTab().kind : 'home';
        if (prevProps.activePage !== activePage) {
            this.props.onSetActiveProjectPage(activePage);
        }
        if (this.syncing) return;
        const active = this.getActiveTab();
        // 首页不是作品，标题 / 脏标记不同步
        if (!active || active.kind !== 'project') return;
        // 用户另存为后 SB3Downloader 会更新全局 fileHandle；把新句柄记到当前标签，
        // 之后再切回来仍能保存到同一个文件，而不会串到其它标签。
        if (!activeIdChanged && prevProps.fileHandle !== this.props.fileHandle &&
            (active.fileHandle || null) !== (this.props.fileHandle || null)) {
            this.updateActiveTab({fileHandle: this.props.fileHandle || null});
        }
        if (prevProps.projectTitle !== this.props.projectTitle && active.kind !== 'home') {
            this.updateActiveTab({title: this.props.projectTitle || DEFAULT_PROJECT_TITLE});
        }
        if (prevProps.projectChanged !== this.props.projectChanged) {
            this.updateActiveTab({dirty: this.props.projectChanged});
        }
        if (prevProps.projectChanged && !this.props.projectChanged) {
            // 保存 / 载入后统一清掉脏标记
            this.updateActiveTab({dirty: false});
        }
        // 编辑过程中节流记住当前作品，让「上次打开的项目」尽量新
        if (this.props.projectChanged) {
            clearTimeout(this.rememberTimer);
            this.rememberTimer = setTimeout(() => {
                this.captureProject()
                    .then(buffer => this.rememberSnapshot(
                        this.props.projectTitle || (active && active.title),
                        buffer
                    ))
                    .catch(() => {});
            }, 2000);
        }
    }

    componentWillUnmount () {
        if (this.unsubscribeNewTab) this.unsubscribeNewTab();
        if (this.unsubscribeNewProjectDialog) this.unsubscribeNewProjectDialog();
        if (this.unsubscribeNewCurrent) this.unsubscribeNewCurrent();
        if (this.unsubscribeNew3d) this.unsubscribeNew3d();
        if (this.unsubscribeOpenHome) this.unsubscribeOpenHome();
        if (this.unsubscribeOpenPlayer) this.unsubscribeOpenPlayer();
        if (this.unsubscribeOpenProjectFile) this.unsubscribeOpenProjectFile();
        if (this.unsubscribeFeedback) this.unsubscribeFeedback();
        if (this.unsubscribeActivateOpenProject) this.unsubscribeActivateOpenProject();
        if (this.unsubscribeCreateOpenProject) this.unsubscribeCreateOpenProject();
        if (this.props.vm && typeof this.props.vm.removeListener === 'function') {
            this.props.vm.removeListener('workspaceUpdate', this.handleVmWorkspaceUpdate);
        }
        window.removeEventListener('pagehide', this.handleBeforeUnload);
        clearTimeout(this.syncTimer);
        clearTimeout(this.rememberTimer);
        clearTimeout(this.newProjectLoadingTimer);
    }

    /* ---------------- 基础动作 ---------------- */

    /** 显示新建项目的加载层，并保证至少可见一小段时间，避免一瞬间闪屏 */
    beginNewProjectLoading () {
        clearTimeout(this.newProjectLoadingTimer);
        this.newProjectLoadingStartedAt = Date.now();
        this.setState({newProjectLoading: true});
    }

    /**
     * 隐藏新建项目加载层。
     * @param {Function} [afterHide] 加载层真正消失后执行，避免全局通知被加载层盖住
     * @returns {void}
     */
    endNewProjectLoading (afterHide) {
        const elapsed = Date.now() - this.newProjectLoadingStartedAt;
        const remaining = Math.max(0, 450 - elapsed);
        clearTimeout(this.newProjectLoadingTimer);
        this.newProjectLoadingTimer = setTimeout(() => {
            this.setState({newProjectLoading: false}, () => {
                if (typeof afterHide === 'function') afterHide();
            });
        }, remaining);
    }

    getActiveTab () {
        return this.state.tabs.find(tab => tab.id === this.state.activeId) || null;
    }

    updateActiveTab (patch) {
        this.setState(state => ({
            tabs: state.tabs.map(tab => (
                tab.id === state.activeId ? {...tab, ...patch} : tab
            ))
        }));
    }

    /** 当前项目 → sb3 ArrayBuffer（不含标题，标题在 redux） */
    captureProject () {
        return Promise.resolve(this.props.vm.saveProjectSb3())
            .then(blob => {
                if (blob && typeof blob.arrayBuffer === 'function') return blob.arrayBuffer();
                // 兜底：很老的浏览器没有 Blob.arrayBuffer
                return new Promise((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onload = () => resolve(reader.result);
                    reader.onerror = reject;
                    reader.readAsArrayBuffer(blob);
                });
            });
    }

    /**
     * 当前 3D 项目 → 场景模式 + 角色缩略图。
     * 标签切走以后 VM 里已经是别的作品，只有这里顺手存下来，
     * 非当前标签保存时才有可能写出带 `.thumbs/` 的完整 `.skye3d`。
     * @returns {object|null} {mode, thumbnails}；2D 项目返回 null
     */
    captureSpaceMeta () {
        const vm = this.props.vm;
        const runtime = vm && vm.runtime;
        const scene = runtime && runtime.sky3d;
        if (!scene || !scene.enabled) return null;
        // 补拍放在切走之前，避免"刚改完模型就切标签"存到旧图
        flushThumbnails(vm);
        return {
            mode: scene.mode || '',
            thumbnails: (runtime.targets || [])
                .filter(target => target && !target.isStage && target.space === 'content' &&
                    target.thumbnail)
                .map(target => ({
                    targetId: target.id,
                    name: target.getName ? target.getName() : 'sprite',
                    dataUrl: target.thumbnail
                }))
        };
    }

    /** 本地缓存的默认空作品（storage 内置，无网络依赖） */
    loadDefaultProjectData () {
        return storage.load(storage.AssetType.Project, 0, storage.DataFormat.JSON)
            .then(asset => {
                const data = asset && asset.data;
                if (!data) throw new Error('默认作品数据不可用');
                // 复制一份：同一份 buffer 会被多个标签页复用，避免被下游改动
                return data instanceof ArrayBuffer ? data.slice(0) : data;
            });
    }

    loadProjectData (data) {
        if (!data) return Promise.resolve();
        const vm = this.props.vm;
        vm.quit();
        // 统一入口：.star / .rj / .ocb 等第三方容器会先还原成 sb3 再载入，
        // 标准 sb3 原样透传，保持 scratch-parser 校验不变。
        this.loadingProjectData = true;
        let promise;
        try {
            promise = loadAnyProject(vm, data);
        } catch (e) {
            this.loadingProjectData = false;
            throw e;
        }
        return Promise.resolve(promise).then(
            result => {
                this.loadingProjectData = false;
                return result;
            },
            error => {
                this.loadingProjectData = false;
                throw error;
            }
        );
    }

    markActiveClean () {
        this.syncing = false;
        this.props.onSetProjectUnchanged();
        this.setState(state => ({
            tabs: state.tabs.map(tab => (
                tab.id === state.activeId ? {...tab, dirty: false} : tab
            ))
        }));
        // 载入完成后 VM 仍可能补发 PROJECT_CHANGED（皮肤/渲染器异步），再清一次
        clearTimeout(this.syncTimer);
        this.syncTimer = setTimeout(() => {
            this.props.onSetProjectUnchanged();
            this.setState(state => ({
                tabs: state.tabs.map(tab => (
                    tab.id === state.activeId ? {...tab, dirty: false} : tab
                ))
            }));
        }, 400);
    }

    /* ---------------- 切换 ---------------- */

    async handleSelectTab (tabId) {
        const {tabs, activeId, busy} = this.state;
        if (busy || tabId === activeId) return;
        const target = tabs.find(tab => tab.id === tabId);
        if (!target) return;
        const current = tabs.find(tab => tab.id === activeId);

        this.setState({busy: true});
        this.syncing = true;
        let snapshot = null;
        let spaceMeta = null;
        let spaceKind = null;
        if (current && current.kind === 'project') {
            try {
                spaceKind = this.currentProjectKind();
                snapshot = await this.captureProject();
                spaceMeta = this.captureSpaceMeta();
                this.rememberSnapshot(current.title, snapshot);
            } catch (e) {
                // 抓不到快照就别切，避免把当前工作弄丢
                this.syncing = false;
                this.setState({busy: false});
                // eslint-disable-next-line no-console
                console.error('[ProjectTabs] 保存当前作品快照失败', e);
                return;
            }
        }

        const nextTabs = tabs.map(tab => (
            tab.id === activeId && tab.kind === 'project' ? {
                ...tab,
                snapshot,
                spaceKind,
                spaceMeta,
                title: this.props.projectTitle || DEFAULT_PROJECT_TITLE,
                dirty: this.props.projectChanged
            } : tab
        ));

        try {
            let targetSnapshot = null;
            if (target.kind === 'project') {
                // 首页只是盖住编辑器、不卸载 VM：从首页点回刚被盖住的项目时，
                // VM 里的项目仍然完整，直接复用，避免重建 VM / Blockly 工作区阻塞切换动画。
                const reuseLoadedProject = target.id === this.loadedProjectTabId;
                if (!reuseLoadedProject) {
                    // 首次进入的项目标签还没有快照：载入本地默认作品
                    targetSnapshot = target.snapshot || await this.loadDefaultProjectData();
                    await this.loadProjectData(targetSnapshot);
                    this.loadedProjectTabId = target.id;
                }
            }
            this.setState({
                tabs: nextTabs.map(tab => (
                    tab.id === tabId && targetSnapshot ? {
                        ...tab,
                        snapshot: targetSnapshot,
                        spaceKind: this.currentProjectKind(),
                        spaceMeta: this.captureSpaceMeta()
                    } : tab
                )),
                activeId: tabId,
                busy: false
            }, () => {
                if (target.kind !== 'project') {
                    this.syncing = false;
                    return;
                }
                this.props.onSetProjectTitle(target.title);
                this.setState(state => ({
                    tabs: state.tabs.map(tab => (
                        tab.id === tabId ? {...tab, dirty: false} : tab
                    ))
                }), () => this.markActiveClean());
            });
        } catch (e) {
            this.loadedProjectTabId = null;
            this.syncing = false;
            this.setState({busy: false});
            // eslint-disable-next-line no-console
            console.error('[ProjectTabs] 切换标签页失败', e);
        }
    }

    /* ---------------- 新建 ---------------- */

    async createBlankTab (requestedTitle) {
        const snapshot = await this.loadDefaultProjectData();
        await this.loadProjectData(snapshot);
        this.tabSeq += 1;
        return {
            id: `tab-${this.tabSeq}`,
            kind: 'project',
            title: requestedTitle || DEFAULT_PROJECT_TITLE,
            snapshot,
            spaceKind: '2d',
            spaceMeta: null,
            dirty: false,
            fileHandle: null
        };
    }

    /** 3D 项目：同一份默认项目底子，补上 sky3d 标记与初始 3D 姿态 */
    create3dTab (requestedTitle) {
        return this.createTabOfKind('3d', requestedTitle);
    }

    /** SKY 3D 项目：3D 内容层 + 原版 Scratch 界面层，同一个舞台叠加 */
    createSky3dTab (requestedTitle) {
        return this.createTabOfKind('sky3d', requestedTitle);
    }

    /**
     * 按作品形式新建标签页（2d / 3d / sky3d 共用）。
     * @param {'2d'|'3d'|'sky3d'} kind 作品形式
     * @param {string} [requestedTitle] 可选自定义项目名称（来自用户 / SKY Agent）
     * @returns {object} 新标签对象
     */
    async createTabOfKind (kind, requestedTitle) {
        const base = await this.loadDefaultProjectData();
        const projectData = buildSnapshot(kind, base);
        if (!projectData) throw new Error('项目模板不可用');
        await this.loadProjectData(projectData);
        this.tabSeq += 1;
        return {
            id: `tab-${this.tabSeq}`,
            kind: 'project',
            title: requestedTitle || TITLES[kind],
            snapshot: projectData,
            spaceKind: kind,
            spaceMeta: null,
            dirty: false,
            fileHandle: null
        };
    }

    /**
     * R18：供 SKY Agent 调用的新建项目入口。
     * 支持 2d（Scratch）/ 3d / sky3d（SKY 3D 混合）三种类型与自定义名称；
     * 用户在对话中指定名称/类型时必须按指定值创建。
     * @param {{name?: string, type?: string}} options
     * @returns {Promise<{ok: boolean, id?: string, title?: string, kind?: string, typeLabel?: string, error?: string}>}
     */
    async createProjectWithConfig ({name, type} = {}) {
        const kind = normalizeProjectKind(type);
        if (!kind) {
            return {ok: false, error: `不支持的项目类型：${type === undefined ? '(空)' : type}（可用：2d / 3d / sky3d）`};
        }
        if (this.state.busy) {
            return {ok: false, error: '编辑器正忙，请等当前操作完成后再试'};
        }
        const title = normalizeRequestedProjectTitle(name);
        let result;
        if (kind === '3d') {
            result = await this.handleNewTabWith(() => this.createTabOfKind('3d', title));
        } else if (kind === 'sky3d') {
            result = await this.handleNewTabWith(() => this.createTabOfKind('sky3d', title));
        } else {
            result = await this.handleNewTabWith(() => this.createBlankTab(title));
        }
        if (!result || !result.ok) return result || {ok: false, error: '新建项目失败'};
        return {
            ok: true,
            id: result.id,
            title: result.title,
            kind: result.kind,
            typeLabel: PROJECT_KIND_LABELS[result.kind] || PROJECT_KIND_LABELS['2d']
        };
    }

    /**
     * 当前 VM 里的作品属于哪种形式。
     * 纯 3D 项目没有 mode 字段（老约定），只有混合项目显式写 'hybrid'，
     * 所以这里不靠"有没有 sky3d"区分，靠 mode。
     * @returns {'2d'|'3d'|'sky3d'} 作品形式
     */
    currentProjectKind () {
        const vm = this.props.vm;
        const scene = vm && vm.runtime && vm.runtime.sky3d;
        // 序列化时 sb3 会把 2D 项目的 runtime.sky3d 置空，因此"有场景且启用"才是 3D 系作品
        if (!scene || !scene.enabled) return '2d';
        return scene.mode === 'hybrid' ? 'sky3d' : '3d';
    }

    /** 当前 VM 里的作品是否为 3D（纯 3D 或混合） */
    isCurrentProject3D () {
        return this.currentProjectKind() !== '2d';
    }

    async handleNewInCurrentTab () {
        if (this.state.busy) return;
        const active = this.getActiveTab();
        if (!active) {
            return this.handleNewInNewTab();
        }
        // 首页是普通标签：在首页里「新建到当前标签页」直接把首页替换成作品，
        // 和项目标签里的覆盖行为一致，不再额外新开一枚标签。
        const replacingHome = active.kind === 'home';
        if (!replacingHome && this.props.projectChanged &&
            // eslint-disable-next-line no-alert
            !window.confirm('当前标签页里的作品有未保存的修改，新建会覆盖它。继续？')) {
            return;
        }
        // 覆盖当前作品时沿用当前作品的形式：SKY 3D 仍建 SKY 3D、3D 仍建 3D、Scratch 仍建 Scratch；
        // 首页没有“当前形式”，保持默认 2D。
        const kind = replacingHome ? '2d' : this.currentProjectKind();
        this.setState({busy: true});
        this.syncing = true;
        this.beginNewProjectLoading();
        try {
            const base = await this.loadDefaultProjectData();
            const snapshot = buildSnapshot(kind, base);
            if (!snapshot) throw new Error('项目模板不可用');
            const title = TITLES[kind];
            await this.loadProjectData(snapshot);
            const nextId = replacingHome ? `tab-${++this.tabSeq}` : active.id;
            this.loadedProjectTabId = nextId;
            clearProjectTrash(nextId);
            this.rememberSnapshot(title, snapshot);
            this.setState(state => ({
                busy: false,
                activeId: nextId,
                tabs: state.tabs.map(tab => (
                    tab.id === active.id ? {
                        ...tab,
                        id: nextId,
                        kind: 'project',
                        snapshot,
                        spaceKind: kind,
                        spaceMeta: null,
                        title,
                        dirty: false,
                        fileHandle: null
                    } : tab
                ))
            }), () => {
                // 覆盖当前标签后是另一个作品，必须清掉旧文件句柄；
                // 首页替换成项目时 activeId 变化本来会同步，这里统一兜底。
                this.props.onSetFileHandle(null);
                this.props.onSetProjectTitle(title);
                this.markActiveClean();
                this.endNewProjectLoading(() => notifyProject(`已新建「${title}」`, 'success', {
                    title: '新建项目',
                    key: 'sky-project-new'
                }));
            });
        } catch (e) {
            this.loadedProjectTabId = null;
            this.syncing = false;
            this.setState({busy: false});
            this.endNewProjectLoading(() => notifyProject(projectErrorText(e, '新建项目失败'), 'error', {
                title: '新建项目失败',
                key: 'sky-project-new'
            }));
            // eslint-disable-next-line no-console
            console.error('[ProjectTabs] 新建作品失败', e);
        }
    }

    /** 打开「新建作品」格式弹窗（+ 按钮、首页「新建项目」共用） */
    openNewProjectDialog () {
        if (this.state.busy) return;
        this.setState({newProjectDialogOpen: true});
    }

    handleCloseNewProjectDialog () {
        if (this.state.newProjectDialogOpen) this.setState({newProjectDialogOpen: false});
    }

    /**
     * 「SKYEditor 反馈」：菜单栏按钮触发，打开反馈窗口（独立页面与它内容同源）。
     * 传入 options.autoCreateForm 时（如插件窗口的「插件反馈」），同时自动弹出
     * 创建反馈表单窗口，并把 options.initialValues 作为表单初始值。
     */
    handleOpenFeedback (options) {
        const autoCreateForm = !!(options && options.autoCreateForm);
        if (!autoCreateForm) {
            openSkyWindow('feedbackWindow', () => this.setState({feedbackWindowOpen: true}));
            return;
        }
        const initialValues = options.initialValues || null;
        this.setState({
            feedbackWindowOpen: true,
            feedbackFormWindowOpen: true,
            feedbackDraft: initialValues,
            feedbackResult: null
        });
        openSkyWindow('feedbackWindow', () => this.setState({feedbackWindowOpen: true}));
        openSkyWindow('feedbackFormWindow', () => this.setState({feedbackFormWindowOpen: true}));
    }

    handleCloseFeedback () {
        if (this.state.feedbackWindowOpen || this.state.feedbackFormWindowOpen) {
            this.setState({
                feedbackWindowOpen: false,
                feedbackFormWindowOpen: false,
                feedbackResult: null,
                feedbackDraft: null
            });
        }
    }

    /** 反馈窗口里的「创建反馈」：另开独立表单窗口；已打开时由 openSkyWindow 恢复并置顶 */
    handleOpenFeedbackForm () {
        this.setState({feedbackDraft: null});
        openSkyWindow('feedbackFormWindow', () => this.setState({feedbackFormWindowOpen: true}));
    }

    handleCloseFeedbackForm () {
        if (this.state.feedbackFormWindowOpen) this.setState({feedbackFormWindowOpen: false});
    }

    /**
     * 结果页「修改内容」：带上此前填写的内容重新打开独立表单窗口
     * @param {object} payload 上次填写并提交的反馈表单内容
     */
    handleEditFeedbackResult (payload) {
        this.setState({feedbackDraft: payload || null});
        openSkyWindow('feedbackFormWindow', () => this.setState({feedbackFormWindowOpen: true}));
    }

    /**
     * 表单提交成功：直接关闭表单窗口，回到（并置顶）反馈窗口显示结果视图
     * @param {object} prepared 已组装好的反馈邮件与表单内容
     */
    handleFeedbackSubmitted (prepared) {
        this.setState({
            feedbackResult: prepared,
            feedbackDraft: prepared && prepared.payload ? prepared.payload : null,
            feedbackFormWindowOpen: false,
            feedbackWindowOpen: true
        }, () => {
            openSkyWindow('feedbackWindow', () => this.setState({feedbackWindowOpen: true}));
        });
    }

    /** 弹窗里选中一种格式：先收起弹窗，再按格式建标签 */
    handlePickNewProjectFormat (kind) {
        this.setState({newProjectDialogOpen: false});
        if (kind === '3d') return this.handleNew3dInNewTab();
        if (kind === 'sky3d') return this.handleNewSky3dInNewTab();
        return this.handleNewInNewTab();
    }

    async handleNewInNewTab () {
        return this.handleNewTabWith(() => this.createBlankTab());
    }

    /** 「新建 3D 项目（测试）」：新开一个 3D 项目标签页 */
    async handleNew3dInNewTab () {
        return this.handleNewTabWith(() => this.create3dTab());
    }

    /** 「新建 SKY 3D 项目」：新开一个混合项目标签页 */
    async handleNewSky3dInNewTab () {
        return this.handleNewTabWith(() => this.createSky3dTab());
    }

    /**
     * 新建标签页的公共流程：先存下当前作品快照，再创建新标签并切过去。
     * @param {Function} createTab 返回新标签对象的异步函数
     */
    async handleNewTabWith (createTab) {
        if (this.state.busy) return {ok: false, error: '编辑器正忙，请稍后再试'};
        this.setState({busy: true});
        this.syncing = true;
        const {tabs, activeId} = this.state;
        const current = tabs.find(tab => tab.id === activeId);
        let currentSnapshot = null;
        let spaceMeta = null;
        let spaceKind = null;
        if (current && current.kind === 'project') {
            try {
                spaceKind = this.currentProjectKind();
                currentSnapshot = await this.captureProject();
                spaceMeta = this.captureSpaceMeta();
                this.rememberSnapshot(current.title, currentSnapshot);
            } catch (e) {
                this.syncing = false;
                this.setState({busy: false});
                // eslint-disable-next-line no-console
                console.error('[ProjectTabs] 保存当前作品快照失败', e);
                return {ok: false, error: projectErrorText(e, '保存当前作品快照失败')};
            }
        }
        const nextTabs = tabs.map(tab => (
            tab.id === activeId && tab.kind === 'project' ? {
                ...tab,
                snapshot: currentSnapshot,
                spaceKind,
                spaceMeta,
                title: this.props.projectTitle || DEFAULT_PROJECT_TITLE,
                dirty: this.props.projectChanged
            } : tab
        ));
        try {
            this.beginNewProjectLoading();
            const newTab = await createTab();
            this.loadedProjectTabId = newTab.id;
            clearProjectTrash(newTab.id);
            this.rememberSnapshot(newTab.title, newTab.snapshot);
            return await new Promise(resolve => {
                this.setState({
                    tabs: nextTabs.concat(newTab),
                    activeId: newTab.id,
                    busy: false
                }, () => {
                    this.props.onSetProjectTitle(newTab.title);
                    this.markActiveClean();
                    this.endNewProjectLoading(() => notifyProject(`已新建「${newTab.title}」`, 'success', {
                        title: '新建项目',
                        key: 'sky-project-new'
                    }));
                    resolve({
                        ok: true,
                        id: newTab.id,
                        title: newTab.title,
                        kind: newTab.spaceKind || '2d'
                    });
                });
            });
        } catch (e) {
            this.loadedProjectTabId = null;
            this.syncing = false;
            this.setState({busy: false});
            this.endNewProjectLoading(() => notifyProject(projectErrorText(e, '新建项目失败'), 'error', {
                title: '新建项目失败',
                key: 'sky-project-new'
            }));
            // eslint-disable-next-line no-console
            console.error('[ProjectTabs] 新建标签页失败', e);
            return {ok: false, error: projectErrorText(e, '新建项目失败')};
        }
    }

    handleNewTabRequest () {
        this.handleNewInNewTab();
    }

    /* ---------------- 关闭 ---------------- */

    async handleCloseTab (tabId) {
        const {tabs, activeId, busy} = this.state;
        if (busy) return;
        const index = tabs.findIndex(tab => tab.id === tabId);
        if (index === -1) return;
        const closing = tabs[index];
        if (closing.dirty &&
            // eslint-disable-next-line no-alert
            !window.confirm(`「${closing.title || DEFAULT_PROJECT_TITLE}」有未保存的修改，关闭后这些修改会丢失。继续？`)) {
            return;
        }
        // 标签页已确认关闭：它的回收站也一并丢弃，避免下次新标签复用 id 时串数据。
        dropProjectTrash(tabId);
        const remaining = tabs.filter(tab => tab.id !== tabId);

        // 标签栏始终保留一个标签：最后一个项目标签回到首页；最后一个首页保留原样
        if (remaining.length === 0) {
            if (closing.kind === 'home') return;
            this.loadedProjectTabId = null;
            this.syncing = false;
            this.setState({
                tabs: [{
                    id: HOME_TAB_ID,
                    kind: 'home',
                    title: skyT('首页'),
                    snapshot: null,
                    dirty: false
                }],
                activeId: HOME_TAB_ID,
                busy: false
            }, () => {
                this.markActiveClean();
                notifyProject(`已关闭「${closing.title || DEFAULT_PROJECT_TITLE}」`, 'success', {
                    title: '关闭项目',
                    key: 'sky-project-close'
                });
            });
            return;
        }

        if (tabId !== activeId) {
            if (tabId === this.loadedProjectTabId) this.loadedProjectTabId = null;
            this.setState({tabs: remaining}, () => {
                if (closing.kind === 'project') {
                    notifyProject(`已关闭「${closing.title || DEFAULT_PROJECT_TITLE}」`, 'success', {
                        title: '关闭项目',
                        key: 'sky-project-close'
                    });
                }
            });
            return;
        }

        // 关掉的是当前标签：先切到相邻标签，再把旧标签移除
        const neighbor = remaining[index] || remaining[index - 1];
        this.setState({busy: true});
        this.syncing = true;
        try {
            if (neighbor.kind === 'project') {
                const neighborSnapshot = neighbor.snapshot || await this.loadDefaultProjectData();
                await this.loadProjectData(neighborSnapshot);
                this.loadedProjectTabId = neighbor.id;
                this.setState(state => ({
                    tabs: state.tabs
                        .filter(tab => tab.id !== tabId)
                        .map(tab => (tab.id === neighbor.id ? {
                            ...tab,
                            snapshot: neighborSnapshot,
                            spaceKind: this.currentProjectKind(),
                            spaceMeta: this.captureSpaceMeta()
                        } : tab))
                }));
            } else {
                this.loadedProjectTabId = null;
                this.setState({tabs: remaining});
            }
            this.setState({
                busy: false,
                activeId: neighbor.id
            }, () => {
                const notifyClosed = () => {
                    if (closing.kind !== 'project') return;
                    notifyProject(
                        `已关闭「${closing.title || DEFAULT_PROJECT_TITLE}」`,
                        'success',
                        {
                            title: '关闭项目',
                            key: 'sky-project-close'
                        }
                    );
                };
                if (neighbor.kind !== 'project') {
                    this.syncing = false;
                    notifyClosed();
                    return;
                }
                this.props.onSetProjectTitle(neighbor.title);
                this.setState(state => ({
                    tabs: state.tabs.map(tab => (
                        tab.id === neighbor.id ? {...tab, dirty: false} : tab
                    ))
                }), () => {
                    this.markActiveClean();
                    notifyClosed();
                });
            });
        } catch (e) {
            this.loadedProjectTabId = null;
            this.syncing = false;
            this.setState({busy: false});
            notifyProject(projectErrorText(e, '关闭项目失败'), 'error', {
                title: '关闭失败',
                key: 'sky-project-close'
            });
            // eslint-disable-next-line no-console
            console.error('[ProjectTabs] 关闭标签页失败', e);
        }
    }

    /* ---------------- 右键菜单：重命名 / 保存 ---------------- */

    handleRenameTab (tabId) {
        const tab = this.state.tabs.find(item => item.id === tabId);
        if (!tab || tab.kind !== 'project') return;
        // eslint-disable-next-line no-alert
        const raw = window.prompt('重命名标签页（同时作为作品标题）', tab.title || DEFAULT_PROJECT_TITLE);
        if (raw === null) return;
        const nextTitle = raw.trim().slice(0, 100);
        if (!nextTitle || nextTitle === tab.title) return;
        this.setState(state => ({
            tabs: state.tabs.map(item => (item.id === tabId ? {...item, title: nextTitle} : item))
        }));
        if (tabId === this.state.activeId) {
            this.props.onSetProjectTitle(nextTitle);
        }
    }

    /**
     * 拖动排序：把 tabId 移动到 toIndex（首页与项目标签完全同级，可自由排序）。
     * @param {string} tabId 被拖动的标签 id
     * @param {number} toIndex 目标插入位置
     * @returns {void}
     */
    handleReorderTab (tabId, toIndex) {
        const {tabs} = this.state;
        const fromIndex = tabs.findIndex(tab => tab.id === tabId);
        if (fromIndex === -1) return;
        let insertAt = Math.max(0, Math.min(toIndex, tabs.length));
        const nextTabs = tabs.slice();
        const [moved] = nextTabs.splice(fromIndex, 1);
        if (fromIndex < insertAt) insertAt -= 1;
        insertAt = Math.max(0, Math.min(insertAt, nextTabs.length));
        if (insertAt === fromIndex) return;
        nextTabs.splice(insertAt, 0, moved);
        this.setState({tabs: nextTabs});
    }

    /**
     * 复制标签页：项目标签复制一份独立 sb3 快照；首页标签复制为另一枚首页标签。
     * 都插在源标签右侧，不切换激活项（当前编辑器内容不受影响）。
     * @param {string} tabId 源标签 id
     * @returns {Promise<void>}
     */
    async handleDuplicateTab (tabId) {
        const tabs = this.state.tabs;
        const source = tabs.find(tab => tab.id === tabId);
        if (!source) return;
        if (source.kind === 'home') {
            this.tabSeq += 1;
            const copy = {
                id: `home-${this.tabSeq}`,
                kind: 'home',
                title: source.title || skyT('首页'),
                snapshot: null,
                dirty: false
            };
            this.setState(state => {
                const nextTabs = state.tabs.slice();
                const at = nextTabs.findIndex(tab => tab.id === tabId);
                nextTabs.splice(at === -1 ? nextTabs.length : at + 1, 0, copy);
                return {tabs: nextTabs};
            });
            return;
        }
        let snapshot = null;
        if (tabId === this.state.activeId) {
            try {
                snapshot = await this.captureProject();
            } catch (e) {
                snapshot = null;
            }
        }
        if (!snapshot) snapshot = source.snapshot || await this.loadDefaultProjectData();
        if (!snapshot) return;
        this.tabSeq += 1;
        const baseTitle = (source.title || DEFAULT_PROJECT_TITLE).replace(/( 副本)( \d+)?$/, '');
        const copyTitle = `${baseTitle} 副本`;
        const sameTitleCount = tabs.filter(tab => tab.title === copyTitle).length;
        const copy = {
            id: `tab-${this.tabSeq}`,
            kind: 'project',
            title: sameTitleCount ? `${copyTitle} ${sameTitleCount + 1}` : copyTitle,
            snapshot,
            // 副本继承源标签的空间类型和缩略图，保存时仍是完整的 .skye3d
            spaceKind: tabId === this.state.activeId ? this.currentProjectKind() : source.spaceKind,
            spaceMeta: tabId === this.state.activeId ? this.captureSpaceMeta() : (source.spaceMeta || null),
            dirty: !!source.dirty,
            // 副本是另一份作品，不能继承源标签的文件句柄，否则保存会覆盖原文件。
            fileHandle: null
        };
        importProjectTrash(copy.id, exportProjectTrash(tabId));
        this.setState(state => {
            const nextTabs = state.tabs.slice();
            const at = nextTabs.findIndex(tab => tab.id === tabId);
            nextTabs.splice(at === -1 ? nextTabs.length : at + 1, 0, copy);
            return {tabs: nextTabs};
        });
    }

    handleSaveTab (tabId) {
        const tab = this.state.tabs.find(item => item.id === tabId);
        if (!tab || tab.kind !== 'project') return null;
        const isActive = tabId === this.state.activeId;
        const runtime = this.props.vm && this.props.vm.runtime;
        // 空间类型以标签自己记录为准：非当前标签的 VM 里是别的作品，
        // 拿 runtime.sky3d 判断会把 3D 标签当成 2D 存成裸 sb3（静默丢 3D）。
        const spaceKind = isActive ? this.currentProjectKind() : (tab.spaceKind || '2d');
        const is3d = spaceKind !== '2d';
        const title = (tab.title || DEFAULT_PROJECT_TITLE).substring(0, 100);
        const filename = `${title}.${is3d ? 'skye3d' : 'sb3'}`;

        /**
         * 把 sb3 字节按空间类型包成最终下载 blob。
         * @param {ArrayBuffer|Blob} data sb3 字节
         * @param {object|null} meta {mode, thumbnails}
         * @returns {Promise<Blob>} 最终文件
         */
        const packBySpace = (data, meta) => {
            if (!is3d) return Promise.resolve(new Blob([data], {type: 'application/octet-stream'}));
            return Promise.resolve(exportProjectArchive(
                new Blob([data], {type: 'application/octet-stream'}),
                FORMAT.SKYE3D,
                {
                    title: title,
                    mode: (meta && meta.mode) || '',
                    thumbnails: (meta && meta.thumbnails) || []
                }
            ));
        };

        if (isActive) {
            // 先同步补拍待更新的缩略图，再打包；否则刚改完模型马上保存会写旧图。
            if (is3d) flushThumbnails(this.props.vm);
            return Promise.resolve(this.props.vm.saveProjectSb3())
                .then(blob => {
                    const meta = is3d ? {
                        mode: runtime.sky3d ? runtime.sky3d.mode : '',
                        thumbnails: (runtime.targets || [])
                            .filter(target => target && !target.isStage && target.space === 'content' &&
                                target.thumbnail)
                            .map(target => ({
                                targetId: target.id,
                                name: target.getName ? target.getName() : 'sprite',
                                dataUrl: target.thumbnail
                            }))
                    } : null;
                    return blob.arrayBuffer().then(bytes => packBySpace(bytes, meta));
                })
                .then(blob => {
                    downloadBlob(filename, blob);
                    return blob;
                });
        }
        if (!tab.snapshot) {
            // 非当前标签且还没有快照（刚打开就没动过）→ 存默认作品
            return this.loadDefaultProjectData()
                .then(data => packBySpace(data, null))
                .then(blob => downloadBlob(filename, blob));
        }
        // 非当前标签：用切走时顺手存下的空间信息，仍能写出完整的 .skye3d；
        // 只有从会话恢复、没留下缩略图的标签会缺 `.thumbs/`，内容本身不丢。
        return packBySpace(tab.snapshot, tab.spaceMeta)
            .then(blob => downloadBlob(filename, blob));
    }

    /* ---------------- 首页：打开本地作品 ---------------- */

    async handleOpenProjectFile (file, fileHandle) {
        if (!file || this.state.busy) return;
        this.setState({busy: true});
        this.syncing = true;
        try {
            const buffer = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result);
                reader.onerror = reject;
                reader.readAsArrayBuffer(file);
            });
            const title = (file.name || '').replace(/\.(?:sb[23]?|skye3d?|star|rj[23]?|ocb)$/i, '').slice(0, 100) ||
                DEFAULT_PROJECT_TITLE;
            const {tabs, activeId} = this.state;
            const current = tabs.find(tab => tab.id === activeId);
            let nextTabs = tabs;
            if (current && current.kind === 'project') {
                const spaceKind = this.currentProjectKind();
                const snapshot = await this.captureProject();
                const spaceMeta = this.captureSpaceMeta();
                nextTabs = tabs.map(tab => (
                    tab.id === activeId ? {
                        ...tab,
                        snapshot,
                        spaceKind,
                        spaceMeta,
                        title: this.props.projectTitle || DEFAULT_PROJECT_TITLE,
                        dirty: this.props.projectChanged
                    } : tab
                ));
            }
            await this.loadProjectData(buffer);
            this.rememberSnapshot(title, buffer);
            this.tabSeq += 1;
            const tab = {
                id: `tab-${this.tabSeq}`,
                kind: 'project',
                title,
                snapshot: buffer,
                // 空间类型以实际载入结果为准：同一个 .sb3 里可能有 3D 角色，
                // 不能按源文件扩展名判断。
                spaceKind: this.currentProjectKind(),
                spaceMeta: this.captureSpaceMeta(),
                dirty: false,
                // 只有 .sb3 的句柄能安全写回；.star / .rj 导入后导出格式不同，
                // 不能拿源文件句柄覆盖，交给用户另存。
                fileHandle: (fileHandle && /\.sb3$/i.test(file.name || '')) ? fileHandle : null
            };
            clearProjectTrash(tab.id);
            this.loadedProjectTabId = tab.id;
            this.setState({
                tabs: nextTabs.concat(tab),
                activeId: tab.id,
                busy: false
            }, () => {
                this.props.onSetProjectTitle(title);
                this.markActiveClean();
                notifyProject(`已导入「${title}」`, 'success', {
                    title: '导入项目',
                    key: 'sky-project-import'
                });
            });
        } catch (e) {
            this.loadedProjectTabId = null;
            this.syncing = false;
            this.setState({busy: false});
            notifyProject('打开作品失败，请确认是有效的 .sb3 / .sb2 / .star / .rj / .rj2 / .rj3 / .ocb 文件。', 'error', {
                title: '导入失败',
                key: 'sky-project-import'
            });
            // eslint-disable-next-line no-console
            console.error('[ProjectTabs] 打开本地作品失败', e);
        }
    }

    /* ---------------- 首页 ---------------- */

    /** 首页标签被关掉后重新打开（与新建项目一致，追加到标签栏末尾） */
    async handleOpenHome () {
        if (this.state.busy) return;
        const existing = this.state.tabs.find(tab => tab.kind === 'home');
        if (existing) {
            this.handleSelectTab(existing.id);
            return;
        }
        const current = this.getActiveTab();
        this.setState({busy: true});
        this.syncing = true;
        let snapshot = null;
        if (current && current.kind === 'project') {
            try {
                snapshot = await this.captureProject();
                this.rememberSnapshot(current.title, snapshot);
            } catch (e) {
                this.syncing = false;
                this.setState({busy: false});
                // eslint-disable-next-line no-console
                console.error('[ProjectTabs] 保存当前作品快照失败', e);
                return;
            }
        }
        this.setState(state => ({
            tabs: state.tabs.map(tab => (
                current && tab.id === current.id && tab.kind === 'project' ? {
                    ...tab,
                    snapshot,
                    title: this.props.projectTitle || DEFAULT_PROJECT_TITLE,
                    dirty: this.props.projectChanged
                } : tab
            )).concat([{
                id: HOME_TAB_ID,
                kind: 'home',
                title: skyT('首页'),
                snapshot: null,
                dirty: false
            }]),
            activeId: HOME_TAB_ID,
            busy: false
        }), () => {
            this.syncing = false;
        });
    }

    render () {
        const active = this.getActiveTab();
        const isHome = !!active && active.kind === 'home';
        return (
            <React.Fragment>
                <ProjectTabs
                    activeId={this.state.activeId}
                    activePage={isHome ? 'home' : 'project'}
                    busy={this.state.busy}
                    hasDock={this.props.hasDock}
                    tabs={this.state.tabs}
                    onCloseTab={this.handleCloseTab}
                    onDuplicateTab={this.handleDuplicateTab}
                    onRenameTab={this.handleRenameTab}
                    onReorderTab={this.handleReorderTab}
                    onRequestNewInNewTab={this.openNewProjectDialog}
                    onSaveTab={this.handleSaveTab}
                    onSelectTab={this.handleSelectTab}
                />
                <NewProjectDialog
                    busy={this.state.busy}
                    open={this.state.newProjectDialogOpen}
                    onClose={this.handleCloseNewProjectDialog}
                    onPick={this.handlePickNewProjectFormat}
                />
                {this.state.feedbackWindowOpen ? (
                    <FeedbackWindow
                        onClose={this.handleCloseFeedback}
                        onOpenForm={this.handleOpenFeedbackForm}
                        onEditResult={this.handleEditFeedbackResult}
                        result={this.state.feedbackResult}
                    />
                ) : null}
                {this.state.feedbackFormWindowOpen ? (
                    <FeedbackFormWindow
                        initialValues={this.state.feedbackDraft}
                        onClose={this.handleCloseFeedbackForm}
                        onSubmitted={this.handleFeedbackSubmitted}
                    />
                ) : null}
                {this.state.newProjectLoading ? (
                    <Loader
                        isFullScreen
                        messageId="gui.loader.creating"
                    />
                ) : null}
            </React.Fragment>
        );
    }
}

ProjectTabsContainer.propTypes = {
    activePage: PropTypes.string,
    fileHandle: PropTypes.shape({
        name: PropTypes.string
    }),
    hasDock: PropTypes.bool,
    onSetActiveProjectPage: PropTypes.func,
    onSetFileHandle: PropTypes.func,
    onSetProjectTitle: PropTypes.func,
    onSetProjectUnchanged: PropTypes.func,
    projectChanged: PropTypes.bool,
    projectTitle: PropTypes.string,
    vm: PropTypes.shape({
        loadProject: PropTypes.func.isRequired,
        quit: PropTypes.func.isRequired,
        runtime: PropTypes.object,
        saveProjectSb3: PropTypes.func.isRequired
    })
};

const mapStateToProps = state => ({
    activePage: state.scratchGui.projectPage.activePage,
    fileHandle: state.scratchGui.tw.fileHandle,
    projectChanged: state.scratchGui.projectChanged,
    projectTitle: state.scratchGui.projectTitle,
    vm: state.scratchGui.vm
});

const mapDispatchToProps = dispatch => ({
    onSetActiveProjectPage: activePage => dispatch(setActiveProjectPage(activePage)),
    onSetFileHandle: fileHandle => dispatch(setFileHandle(fileHandle)),
    onSetProjectTitle: title => dispatch(setProjectTitle(title)),
    onSetProjectUnchanged: () => dispatch(setProjectUnchanged())
});

export default connect(
    mapStateToProps,
    mapDispatchToProps
)(ProjectTabsContainer);


