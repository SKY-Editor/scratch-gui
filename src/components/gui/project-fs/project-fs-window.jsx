// SKYEditor：项目文件管理窗口
// 职责：承载 Windows 资源管理器风格的虚拟文件系统，窗口外壳复用 SKY 主题统一的 Win11 窗口组件。
// 入口：竖向侧边栏「文件管理」（gui.jsx），SKY Agent 的「工作区文件」复用同一窗口。
// 渲染层级：通过 Portal 挂到 document.body，脱离舞台容器的层叠上下文，
//           使标题栏与最小化/最大化/关闭按钮始终位于编辑器菜单栏之上、可正常点击。
// 数据：每次打开、以及 VM 结构变化（PROJECT_CHANGED / targetsUpdate）时重建，
//       保证树内容始终映射当前项目中真实的 target / 造型 / 声音。
//       角色切换造型时 scratch-vm 不派发任何事件（只改写 sprite.currentCostume），
//       故额外用轻量签名轮询感知造型索引变化，使角色节点缩略图自动跟随。
import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {injectIntl, intlShape} from 'react-intl';

import ThemedWindow from '../../tw-themed-window/themed-window.jsx';
import {cacheRuntimeAssets, getAssetById} from './project-fs-assets.js';
import ProjectFsCode from './project-fs-code.jsx';
import ProjectFsContextMenu from './project-fs-context-menu.jsx';
import {requestOpenTargetInPane} from '../../../lib/sky-split-workspace.js';
import {downloadNode, getFileData} from './project-fs-download.js';
import {
    buildAssetDragPayload,
    writeAssetDragData
} from './project-fs-dnd.js';
import ProjectFsExplorer, {
    WORKSPACE_ID,
    findNode,
    findPath,
    isCodeFile,
    isImageFile
} from './project-fs-explorer.jsx';
import ProjectFsImagePreview from './project-fs-image-preview.jsx';
import ProjectFsPathAlert from './project-fs-path-alert.jsx';
import ProjectFsProperties from './project-fs-properties.jsx';
import ProjectFsDeleteDialog from './project-fs-delete-dialog.jsx';
import ProjectFsRenameDialog from './project-fs-rename-dialog.jsx';
import {getRenameInfo} from './project-fs-rename.js';
import {
    KIND_LABELS,
    canPasteInto,
    createClipboard,
    deleteResource,
    isResourceFile,
    pasteIntoFolder
} from './project-fs-file-ops.js';
import {buildProjectFileTree} from './project-fs-tree.js';
import getProjectFsLabels from './project-fs-labels.js';
import {
    getFolderSortState,
    loadFolderSortMap,
    normalizeSortState,
    saveFolderSortMap
} from './project-fs-sort.js';
import {
    getOpenProjectPath,
    getOpenProjects,
    hasOpenProjectPath,
    requestActivateOpenProject,
    setOpenProjectPath,
    subscribeOpenProjects
} from '../../../lib/sky-open-projects.js';
import styles from './project-fs.css';
import windowIcon from '../icon--sky-files.svg';
import {t as skyT} from '../../../Theme/sky-editor/lib/i18n.js';

const WINDOW_WIDTH = 860;
const WINDOW_HEIGHT = 620;

// 工程 .js 内部是 JSON 文本：打开编辑器时按 2 空格缩进展示，方便直接改脚本/变量。
const prettyJson = source => {
    try {
        return JSON.stringify(JSON.parse(source), null, 2);
    } catch (e) {
        return source;
    }
};

// 地址栏路径解析：把用户输入的「workspace/项目/角色.sprite3/造型/」
// 拆成不依赖节点内部 id 的名称段。节点 id 仍是内部路径（如 /0/costumes/0），
// 用户看到和输入的是资源名，二者在这一层做映射。
const normalizePathText = value => (value || '')
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/')
    .trim();

const normalizePathName = value => (value || '')
    .trim()
    .replace(/\.sb3$/i, '')
    .toLocaleLowerCase();

const samePathName = (left, right) => normalizePathName(left) === normalizePathName(right);

const findPathChild = (parent, segment) => {
    const children = (parent && parent.children) || [];
    // 优先匹配当前语言的显示名，同时接受固定目录的英文真实路径段
    // （例如中文界面输入 stage/backdrops 也能进入「背景板/背景」）。
    const exact = children.find(child => (
        samePathName(child.name, segment) ||
        (child.pathName && samePathName(child.pathName, segment))
    ));
    if (exact) return exact;
    // 兼容用户省略 .sprite3 后缀：输入「角色1」也能进入「角色1.sprite3」目录。
    return children.find(child => (
        child.kind === 'folder' &&
        /\.sprite3$/i.test(child.name) &&
        normalizePathName(child.name.replace(/\.sprite3$/i, '')) === normalizePathName(segment)
    )) || null;
};

const resolvePathFromRoot = (root, segments) => {
    let current = root;
    for (let index = 0; index < segments.length; index += 1) {
        const child = findPathChild(current, segments[index]);
        if (!child) {
            return {error: skyT("找不到「{p0}」", {p0: segments[index]})};
        }
        const isLast = index === segments.length - 1;
        if (isLast && child.kind !== 'folder') {
            return {file: child, parent: current};
        }
        if (child.kind !== 'folder') {
            return {error: skyT("「{p0}」不是文件夹", {p0: segments[index]})};
        }
        current = child;
    }
    return {folder: current};
};

// 每个项目标签的文件管理器位置只保存根目录以下的文件夹名，不保存节点 id。
// 这样角色顺序变化、树重建后仍能按名称回到同一目录；null 表示工作区。
const getFolderNamePath = (root, folderId) => {
    if (!root || !folderId || folderId === WORKSPACE_ID) return null;
    const trail = findPath(root, folderId);
    if (trail.length === 0) return null;
    return trail.slice(1).map(node => node.name);
};

const getNavForFolder = (root, folderId) => {
    if (!root || !folderId || folderId === WORKSPACE_ID) {
        return {stack: [WORKSPACE_ID], index: 0};
    }
    const trail = findPath(root, folderId);
    if (trail.length === 0) return {stack: [WORKSPACE_ID], index: 0};
    const stack = [WORKSPACE_ID].concat(trail.map(node => node.id));
    return {stack, index: stack.length - 1};
};

const getNavForSavedPath = (root, path, hasPath) => {
    // 第一次切换到该项目时没有记录，直接进入项目根目录，而不是留在工作区。
    if (!hasPath) return getNavForFolder(root, '/');
    if (path === null) return {stack: [WORKSPACE_ID], index: 0};
    const result = resolvePathFromRoot(root, path);
    return getNavForFolder(root, result.folder ? result.folder.id : '/');
};

const tagProjectTree = (tree, projectId) => {
    if (tree && projectId) tree.projectId = projectId;
    return tree;
};

// 文件树重建后，用「名称路径」把旧目录映射到新目录。
// 角色节点按 runtime.targets 顺序生成 /0、/1…；一旦增删角色，旧 id 会
// 指向别的节点。这里不直接复用旧 id，而是沿旧路径逐级按名称匹配，
// 保证刷新内容时仍停留在用户原来的目录，而不是跳回工作区或误进别的目录。
const reconcileFolderId = (previousRoot, nextRoot, folderId) => {
    if (!previousRoot || !nextRoot || !folderId || folderId === WORKSPACE_ID) {
        return null;
    }
    const trail = findPath(previousRoot, folderId);
    if (trail.length === 0) return null;
    let current = nextRoot;
    for (let index = 1; index < trail.length; index += 1) {
        const segment = trail[index];
        const child = findPathChild(current, segment.name);
        if (!child || child.kind !== 'folder') return null;
        current = child;
    }
    return current.id;
};

const splitPathInput = value => {
    const normalized = normalizePathText(value);
    if (!normalized || normalized === '/') return [];
    return normalized.split('/').filter(Boolean);
};

// 图片预览 Blob 的 MIME：以文件真实扩展名为准，未知扩展名交给浏览器嗅探。
const IMAGE_MIME = {
    svg: 'image/svg+xml',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    bmp: 'image/bmp',
    webp: 'image/webp'
};

const getImageMime = node => {
    const ext = (node && node.ext ? node.ext : '').toLowerCase();
    return IMAGE_MIME[ext] || 'application/octet-stream';
};

// 默认尺寸使用绝对像素，不按当前视口收缩；全屏与非全屏打开文件管理器
// 必须得到同一个窗口大小。窗口小于默认值时由窗口壳/内容区自行滚动。
const computeWindowWidth = () => WINDOW_WIDTH;

// 右键菜单动作（与 project-fs-context-menu 中的 action 常量保持一致）
const ACTION_DOWNLOAD = 'download';
const ACTION_DOWNLOAD_FOLDER = 'download-folder';
const ACTION_OPEN = 'open';
const ACTION_OPEN_IN_EDITOR = 'open-in-editor';
const ACTION_OPEN_IN_LEFT_WORKSPACE = 'open-in-left-workspace';
const ACTION_OPEN_IN_RIGHT_WORKSPACE = 'open-in-right-workspace';
const ACTION_EDIT_IMAGE = 'edit-image';
const ACTION_EDIT_MODEL = 'edit-model';
const ACTION_EDIT_CODE = 'edit-code';
const ACTION_VIEW_IMAGE = 'view-image';
const ACTION_GO_TO_COSTUME_LIST = 'go-to-costume-list';
const ACTION_GO_TO_BACKDROP_LIST = 'go-to-backdrop-list';
const ACTION_RENAME = 'rename';
const ACTION_COPY = 'copy';
const ACTION_CUT = 'cut';
const ACTION_PASTE = 'paste';
const ACTION_DELETE = 'delete';
const ACTION_PROPERTIES = 'properties';
const ACTION_REFRESH = 'refresh';

// 底部提示自动淡出的时间
const NOTICE_DURATION = 2400;

const computeWindowHeight = () => WINDOW_HEIGHT;

// 造型签名：角色 id + 当前造型索引。仅用于比对是否发生造型切换，
// 不生成缩略图、不做资源编码，开销可忽略。
const buildCostumeSignature = vm => {
    const targets = (vm && vm.runtime && vm.runtime.targets) || [];
    return targets
        .filter(target => target && !target.isStage && target.isOriginal !== false)
        .map(target => `${target.id}:${target.currentCostume}`)
        .join('|');
};

// 造型切换感知间隔（毫秒）：仅在窗口打开期间运行
const COSTUME_POLL_INTERVAL = 400;

// 属性窗口用的体积格式：和资源管理器一致，最大到 MB，保留一位小数
const formatFileSize = bytes => {
    const value = Number(bytes) || 0;
    if (value < 1024) return `${value} B`;
    if (value < 1024 * 1024) {
        return `${(value / 1024).toFixed(value < 10 * 1024 ? 1 : 0)} KB`;
    }
    return `${(value / (1024 * 1024)).toFixed(1)} MB`;
};

// 递归统计文件夹下的文件数与总大小（属性窗口的「大小 / 包含」）
const collectFolderStats = (node, stats) => {
    const result = stats || {count: 0, size: 0};
    if (!node) return result;
    if (node.kind === 'file') {
        result.count += 1;
        result.size += Number(node.size) || 0;
        return result;
    }
    (node.children || []).forEach(child => collectFolderStats(child, result));
    return result;
};

const getNodeTypeLabel = node => {
    if (!node) return '';
    if (node.kind === 'workspace') return '工作区';
    if (node.kind === 'project') return 'SKYEditor 项目';
    if (node.payload && node.payload.type === 'sprite3') return '角色文件夹';
    if (node.kind === 'folder') return '文件夹';
    if (node.payload && node.payload.type === 'project') return '项目 JSON 文件';
    if (node.payload && node.payload.type === 'model') return '3D 模型';
    if (node.payload && node.payload.type === 'asset') {
        return KIND_LABELS[node.payload.assetType] || '资源文件';
    }
    return '文件';
};

const ProjectFsWindow = ({
    vm,
    projectTitle,
    revealRequest,
    sectionRequest,
    intl,
    onClose,
    onEditAsset,
    onEditCode,
    onOpenSettings,
    onRenameProject
}) => {
    const projectLocale = intl && intl.locale;
    const treeLabels = useMemo(
        () => getProjectFsLabels(intl),
        // 只跟随语言标识变化；intl 对象本身可能在父级每次渲染时重建，
        // 若把它放进依赖会让 rebuild → setRoot → 再渲染形成死循环。
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [projectLocale]
    );
    const [root, setRoot] = useState(() => tagProjectTree(
        buildProjectFileTree(vm, projectTitle, treeLabels),
        getOpenProjects().activeProjectId
    ));
    const [windowSize] = useState(() => ({
        width: computeWindowWidth(),
        height: computeWindowHeight()
    }));
    const [nav, setNav] = useState({stack: [WORKSPACE_ID], index: 0});
    // 文件管理器左侧分类：工作区文件 / 背包 / 回收站
    const [activeSection, setActiveSection] = useState(() => (
        sectionRequest && sectionRequest.section ? sectionRequest.section : 'files'
    ));
    // 多选状态：ids 为已选集合；primaryId 是最后点击/当前项；anchorId 是
    // Shift 连选的起点；focusId 是「焦点项」——单击内容区空白后选择会被
    // 清空，但焦点外框仍留在这里，方向键从这里继续移动。
    // 四者放在同一个 state 中，避免快速连续点击时读到旧值导致跳项。
    const [selection, setSelection] = useState({
        ids: [],
        anchorId: null,
        primaryId: null,
        focusId: null
    });
    const selectedId = selection.primaryId;
    const selectedIds = selection.ids;
    const focusedId = selection.focusId || selection.primaryId;
    // 地址栏输入跨项目路径时，先请求切换标签；等目标项目树重建后再继续
    // 解析剩余路径，避免用旧项目的 root 去匹配新项目目录。
    const pendingPathRef = useRef(null);
    // 实时刷新时用旧树、旧路径做目录映射；放在 ref 中避免 rebuild 依赖
    // root/currentFolderId 后触发自身循环重建。
    const rootRef = useRef(null);
    const currentFolderIdRef = useRef(WORKSPACE_ID);
    // 标签切换时暂存「目标项目 + 上次路径」，等新项目的 root 真正建好后再恢复。
    const pendingProjectRestoreRef = useRef(null);
    const previousActiveProjectIdRef = useRef(getOpenProjects().activeProjectId);
    // 文件管理器是关掉再打开会重新挂载的窗口；首次挂载时也要恢复当前
    // 项目上次停留的目录，而不是每次打开都回到工作区。
    const initialPathRestoredRef = useRef(false);
    // 搜索弹窗定位请求只处理一次；同一个节点再次搜索时 token 会变化。
    const revealTokenRef = useRef(null);
    const [query, setQuery] = useState('');
    // 「工作区」页数据：由项目标签容器广播的全部已打开项目
    const [openProjectsState, setOpenProjectsState] = useState(() => getOpenProjects());
    // 右键菜单状态：{node, x, y}；null 表示未打开
    const [menuState, setMenuState] = useState(null);
    // 重命名弹窗：节点来自项目卡片 / 左侧树 / 文件列表
    const [renameNode, setRenameNode] = useState(null);
    // 项目标题由标签容器异步回传；先本地覆盖，避免树根短暂停留旧名字
    const [projectTitleOverride, setProjectTitleOverride] = useState(null);
    // 底部操作反馈（下载成功 / 打包中 / 失败），null 表示显示默认提示
    const [notice, setNotice] = useState(null);
    // 地址栏路径不存在时使用独立弹窗，保留用户输入的完整路径
    const [pathAlert, setPathAlert] = useState(null);
    // 双击预览：{kind: 'image'|'code', fileName, src?, source?, error?}
    const [preview, setPreview] = useState(null);
    // 资源剪贴板：{mode: 'copy'|'cut', node}，仅在文件管理器内部有效
    const [clipboard, setClipboard] = useState(null);
    // 属性窗口可以多开：每个实例独立登记，共用 appId=project-fs 归到同一个 Dock 图标
    const [propertiesWindows, setPropertiesWindows] = useState([]);
    // 待确认删除的节点
    const [pendingDelete, setPendingDelete] = useState(null);
    const propertiesSeqRef = useRef(0);

    // 文件管理器左侧分类：工作区文件 / 背包 / 回收站
    const handleSectionChange = useCallback(section => {
        if (section !== 'files' && section !== 'backpack' && section !== 'trash') return;
        setActiveSection(section);
        setQuery('');
        setMenuState(null);
        setRenameNode(null);
        setNotice(null);
    }, []);
    const sectionRequestToken = sectionRequest && sectionRequest.token;
    useEffect(() => {
        if (!sectionRequest || !sectionRequest.section) return;
        handleSectionChange(sectionRequest.section);
        // 只响应新的定位请求，token 相同不重复切换
    }, [sectionRequestToken]);

    const currentFolderId = nav.stack[nav.index] || '/';
    rootRef.current = root;
    currentFolderIdRef.current = currentFolderId;
    const currentFolderNode = root ? findNode(root, currentFolderId) : null;
    const openProjectsCount = (openProjectsState.projects || []).length;
    const effectiveProjectTitle = projectTitleOverride || projectTitle;
    // 每个项目、每个文件夹各有一份排序状态。项目 id 保证不同标签页互不影响；
    // 带上标题是为了避免「关掉旧项目后 tab-1 被新项目复用」时读到旧状态。
    const folderSortStorageKey = openProjectsState.activeProjectId ?
        `${openProjectsState.activeProjectId}:${effectiveProjectTitle || ''}` :
        `workspace:${effectiveProjectTitle || ''}`;
    const [folderSortMap, setFolderSortMap] = useState(
        () => loadFolderSortMap(folderSortStorageKey)
    );

    // 切换项目 / 项目改名后读取对应的文件夹排序表；没有记录时全部回到名称升序。
    useEffect(() => {
        setFolderSortMap(loadFolderSortMap(folderSortStorageKey));
    }, [folderSortStorageKey]);

    const getFolderSort = useCallback(
        folderId => getFolderSortState(folderSortMap, folderId),
        [folderSortMap]
    );
    const currentSortState = getFolderSort(currentFolderId);
    const handleSortChange = useCallback(nextSort => {
        const normalized = normalizeSortState(nextSort);
        setFolderSortMap(prev => {
            const next = Object.assign({}, prev, {[currentFolderId]: normalized});
            saveFolderSortMap(folderSortStorageKey, next);
            return next;
        });
    }, [currentFolderId, folderSortStorageKey]);

    const resetSelection = useCallback(() => {
        setSelection({ids: [], anchorId: null, primaryId: null, focusId: null});
    }, []);

    // 单击内容区空白：取消所有选中项，但保留最后选中项的焦点外框，
    // 方便紧接着用方向键从该位置继续移动选择。
    const clearSelectionKeepingFocus = useCallback(() => {
        setSelection(previous => {
            const focusId = previous.primaryId || previous.focusId;
            if (!focusId) {
                return previous.ids.length === 0 ? previous :
                    {ids: [], anchorId: null, primaryId: null, focusId: null};
            }
            return {
                ids: [],
                anchorId: focusId,
                primaryId: null,
                focusId
            };
        });
    }, []);

    const rebuild = useCallback(() => {
        // 标签切换期间 VM 已经在装目标项目，但 activeProjectId 还是旧的；
        // 这时重建会把目标树误标成旧项目。等标签容器把 busy 放回 false
        // 且 activeId 同步完成后再统一重建。
        if (openProjectsState.busy) return;
        const nextRoot = tagProjectTree(
            buildProjectFileTree(vm, effectiveProjectTitle, treeLabels),
            openProjectsState.activeProjectId
        );
        if (!nextRoot) {
            setRoot(nextRoot);
            return;
        }
        // 标签切换时不能拿旧项目的路径去新树里做同名映射：
        // 两个项目可能有同名角色，会跳进错误目录。此时保留导航栈，
        // 等 restoreProjectPath 按目标项目自己的历史路径恢复。
        const pendingRestore = pendingProjectRestoreRef.current;
        if (pendingRestore && pendingRestore.projectId === openProjectsState.activeProjectId) {
            rootRef.current = nextRoot;
            setRoot(nextRoot);
            return;
        }
        const previousRoot = rootRef.current;
        const previousFolderId = currentFolderIdRef.current;
        // 内容刷新只替换树数据，不重置导航栈；如果目录 id 因角色顺序变化
        // 而漂移，则按旧路径的名称重新定位到新树中的同一目录。
        if (previousRoot && previousFolderId && previousFolderId !== WORKSPACE_ID) {
            const currentReconciledId = previousFolderId === '/' ?
                '/' :
                reconcileFolderId(previousRoot, nextRoot, previousFolderId);
            if (!currentReconciledId) {
                // 当前目录在重建后的树里已经不存在（例如角色被删除），
                // 不要把一个复用的数字 id 当成原目录；回到工作区。
                setNav({stack: [WORKSPACE_ID], index: 0});
                resetSelection();
            } else {
                setNav(previous => {
                    const stack = previous.stack.map(id => (
                        id === WORKSPACE_ID ?
                            id :
                            (reconcileFolderId(previousRoot, nextRoot, id) || id)
                    ));
                    if (stack.every((id, index) => id === previous.stack[index])) {
                        return previous;
                    }
                    return {
                        stack,
                        index: previous.index
                    };
                });
            }
        }
        rootRef.current = nextRoot;
        setRoot(nextRoot);
    }, [vm, effectiveProjectTitle, treeLabels, openProjectsState.activeProjectId,
        openProjectsState.busy, resetSelection]);

    // 项目标题变化（另存为 / 标签重命名 / 外部恢复）时同步树
    useEffect(() => {
        setProjectTitleOverride(null);
    }, [projectTitle]);

    // 切换项目时丢弃上一个项目的本地标题覆盖
    useEffect(() => {
        setProjectTitleOverride(null);
    }, [openProjectsState.activeProjectId]);

    // 标签切换前先保存旧项目正在浏览的位置；同时给新项目挂一个待恢复请求。
    // 必须放在 rebuild effect 之前执行：rebuild 看到 pending 后只换树，
    // 不会拿旧项目的目录名去新项目里猜路径。
    useEffect(() => {
        const previousId = previousActiveProjectIdRef.current;
        const nextId = openProjectsState.activeProjectId;
        const previousStillOpen = !!previousId && (openProjectsState.projects || [])
            .some(project => project.id === previousId);

        if (previousStillOpen && previousId !== nextId && rootRef.current) {
            const path = getFolderNamePath(rootRef.current, currentFolderIdRef.current);
            setOpenProjectPath(previousId, path);
        }

        previousActiveProjectIdRef.current = nextId;
        if (nextId && nextId !== previousId) {
            const project = (openProjectsState.projects || []).find(item => item.id === nextId);
            pendingProjectRestoreRef.current = {
                projectId: nextId,
                projectTitle: project ? project.title : '',
                path: getOpenProjectPath(nextId),
                hasPath: hasOpenProjectPath(nextId)
            };
        } else if (!nextId) {
            pendingProjectRestoreRef.current = null;
        }
    }, [openProjectsState.activeProjectId, openProjectsState.projects]);

    // 文件管理器首次挂载：如果当前项目已有记录，直接恢复到上次目录。
    // 只执行一次，后续标签切换交给 pendingProjectRestoreRef。
    useEffect(() => {
        if (initialPathRestoredRef.current) return;
        const activeId = openProjectsState.activeProjectId;
        if (!activeId || !root || root.projectId !== activeId) return;
        initialPathRestoredRef.current = true;
        if (!hasOpenProjectPath(activeId)) return;
        setNav(getNavForSavedPath(root, getOpenProjectPath(activeId), true));
        resetSelection();
    }, [root, openProjectsState.activeProjectId, resetSelection]);

    // 项目标题变化（如另存为 / 重命名）时同步树
    useEffect(() => {
        rebuild();
    }, [rebuild]);

    // 当前项目内的目录变化随时写回该标签的路径记录。
    // 标签切换的过渡期 root 可能还属于旧项目，用 projectId 和 pending 双重过滤。
    useEffect(() => {
        const activeId = openProjectsState.activeProjectId;
        if (!activeId || pendingProjectRestoreRef.current) return;
        if (!root || root.projectId !== activeId) return;
        const path = getFolderNamePath(root, currentFolderId);
        setOpenProjectPath(activeId, path);
    }, [root, currentFolderId, openProjectsState.activeProjectId]);

    // 项目结构变化时同步树（增删角色、改名、增删造型/声音等）
    useEffect(() => {
        // 注意：effect 只能「不返回」或返回清理函数；返回 null 会被 React
        // 当成「空清理函数」，卸载时调用 null 直接崩掉整个编辑器。
        if (!vm || !vm.runtime) return;
        const runtime = vm.runtime;
        const handler = () => rebuild();
        runtime.on('PROJECT_CHANGED', handler);
        if (typeof vm.on === 'function') vm.on('targetsUpdate', handler);
        return () => {
            runtime.removeListener('PROJECT_CHANGED', handler);
            if (typeof vm.removeListener === 'function') vm.removeListener('targetsUpdate', handler);
        };
    }, [vm, rebuild]);

    // 补齐造型切换：scratch-vm 仅在增删/重命名 target 时派发 targetsUpdate，
    // setCostume 只改写 currentCostume 并重绘（不派发事件），
    // 因此用签名轮询感知造型索引变化，使角色节点缩略图自动跟随当前造型。
    useEffect(() => {
        if (!vm || !vm.runtime) return;
        let lastSignature = buildCostumeSignature(vm);
        const timer = setInterval(() => {
            const nextSignature = buildCostumeSignature(vm);
            if (nextSignature === lastSignature) return;
            lastSignature = nextSignature;
            rebuild();
        }, COSTUME_POLL_INTERVAL);
        return () => clearInterval(timer);
    }, [vm, rebuild]);

    // 订阅「工作区」项目列表：标签页打开/关闭/切换、标题或脏标记变化都会刷新。
    useEffect(() => subscribeOpenProjects(setOpenProjectsState), []);

    // 没有任何打开的项目时，文件管理器只保留「工作区」空页面：
    // 不显示上一个项目残留的文件夹、预览或右键菜单。
    useEffect(() => {
        if (openProjectsCount > 0) return;
        setNav(prev => (
            prev.stack.length === 1 && prev.stack[0] === WORKSPACE_ID ?
                prev :
                {stack: [WORKSPACE_ID], index: 0}
        ));
        resetSelection();
        setQuery(prev => (prev === '' ? prev : ''));
        setPreview(prev => (prev === null ? prev : null));
        setMenuState(prev => (prev === null ? prev : null));
        setRenameNode(prev => (prev === null ? prev : null));
        setProjectTitleOverride(prev => (prev === null ? prev : null));
        pendingPathRef.current = null;
    }, [openProjectsCount, resetSelection]);

    // 反馈提示自动消失
    useEffect(() => {
        if (!notice) return;
        const timer = setTimeout(() => setNotice(null), NOTICE_DURATION);
        return () => clearTimeout(timer);
    }, [notice]);

    // 图片预览使用 Blob URL：关闭/切换预览时释放，避免长期占用内存。
    useEffect(() => {
        const src = preview && preview.kind === 'image' ? preview.src : null;
        if (!src || src.indexOf('blob:') !== 0) return;
        return () => URL.revokeObjectURL(src);
    }, [preview]);

    // 树重建后若当前文件夹已不存在（角色被删 / 项目切换），回到工作区。
    // 工作区是虚拟根页面，不属于文件树，必须单独放行。
    useEffect(() => {
        if (!root) return;
        const pendingRestore = pendingProjectRestoreRef.current;
        if (pendingRestore && pendingRestore.projectId === openProjectsState.activeProjectId) return;
        if (currentFolderId === WORKSPACE_ID) return;
        if (findNode(root, currentFolderId)) return;
        setNav({stack: [WORKSPACE_ID], index: 0});
        resetSelection();
    }, [root, currentFolderId, openProjectsState.activeProjectId, resetSelection]);

    // 新项目的树就绪后，恢复该项目上次停留的目录。
    // 路径只按文件夹名解析；目标目录已被删除时退回项目根目录。
    useEffect(() => {
        const pendingRestore = pendingProjectRestoreRef.current;
        if (!pendingRestore || pendingRestore.projectId !== openProjectsState.activeProjectId) return;
        if (!root || root.projectId !== pendingRestore.projectId) return;
        pendingProjectRestoreRef.current = null;
        setNav(getNavForSavedPath(root, pendingRestore.path, pendingRestore.hasPath));
        resetSelection();
        setQuery('');
    }, [root, openProjectsState.activeProjectId, resetSelection]);

    const navigateTo = useCallback(folderId => {
        if (!folderId) return;
        setNav(previous => {
            if (previous.stack[previous.index] === folderId) return previous;
            const stack = previous.stack.slice(0, previous.index + 1).concat(folderId);
            return {stack, index: stack.length - 1};
        });
        resetSelection();
        setQuery('');
    }, [resetSelection]);

    // 搜索弹窗命中文件：导航到所在目录并选中该节点。
    // 用 token 去重，避免树因增删资源重建时把用户又拉回上一次搜索结果。
    useEffect(() => {
        if (!revealRequest || !revealRequest.nodeId || !root) return;
        if (revealTokenRef.current === revealRequest.token) return;
        const node = findNode(root, revealRequest.nodeId);
        if (!node) return;
        revealTokenRef.current = revealRequest.token;
        if (node.kind === 'folder') {
            navigateTo(node.id);
            return;
        }
        const path = findPath(root, node.id);
        const parent = path.length > 1 ? path[path.length - 2] : null;
        if (parent) navigateTo(parent.id);
        setSelection({
            ids: [node.id],
            anchorId: node.id,
            primaryId: node.id,
            focusId: node.id
        });
    }, [revealRequest, root, navigateTo]);

    const handleBack = useCallback(() => {
        setNav(previous => ({
            stack: previous.stack,
            index: Math.max(0, previous.index - 1)
        }));
        resetSelection();
        setQuery('');
    }, [resetSelection]);

    const handleForward = useCallback(() => {
        setNav(previous => ({
            stack: previous.stack,
            index: Math.min(previous.stack.length - 1, previous.index + 1)
        }));
        resetSelection();
        setQuery('');
    }, [resetSelection]);

    const handleUp = useCallback(() => {
        if (!root || currentFolderId === WORKSPACE_ID) return;
        // 项目根目录的上一级就是「工作区」
        if (currentFolderId === '/') {
            navigateTo(WORKSPACE_ID);
            return;
        }
        const path = findPath(root, currentFolderId);
        if (path.length <= 1) return;
        navigateTo(path[path.length - 2].id);
    }, [root, currentFolderId, navigateTo]);

    // 地址栏 / 粘贴路径失败：统一使用模态提示，文案保留用户输入的原始路径。
    const showPathNotFound = useCallback(path => {
        setNotice(null);
        setPathAlert(path);
    }, []);

    // 地址栏路径导航：
    //   workspace/                         → 工作区
    //   workspace/作品1/                   → 项目根目录
    //   workspace/作品1/角色1.sprite3/      → 角色目录
    // 同时兼容反斜杠、多余斜杠、省略 .sprite3，以及不带 workspace 的
    // 「作品1/角色1.sprite3/」。非当前项目会先切标签，再在 pendingPathRef
    // 中等待新项目树就绪后继续解析。
    const handleNavigatePath = useCallback(rawPath => {
        const text = (rawPath || '').trim();
        if (!text) {
            setNotice('请输入文件路径');
            return;
        }
        pendingPathRef.current = null;
        const normalizedText = normalizePathText(text);
        if (normalizedText === '/' && openProjectsState.activeProjectId) {
            navigateTo('/');
            return;
        }

        const parts = splitPathInput(text);
        if (parts.length === 0) {
            navigateTo(WORKSPACE_ID);
            return;
        }
        if (parts.some(part => part === '.' || part === '..')) {
            showPathNotFound(text);
            return;
        }

        const projects = openProjectsState.projects || [];
        const first = parts[0];
        const startsWithWorkspace = normalizePathName(first) === 'workspace' || first === '工作区';
        let project = null;
        let segments = [];

        if (startsWithWorkspace) {
            if (parts.length === 1) {
                navigateTo(WORKSPACE_ID);
                return;
            }
            const projectName = parts[1];
            project = projects.find(item => samePathName(item.title, projectName)) || null;
            if (!project) {
                showPathNotFound(text);
                return;
            }
            segments = parts.slice(2);
        } else {
            project = projects.find(item => samePathName(item.title, first)) || null;
            if (!project) {
                showPathNotFound(text);
                return;
            }
            segments = parts.slice(1);
        }

        if (project.id !== openProjectsState.activeProjectId) {
            pendingPathRef.current = {
                projectId: project.id,
                projectTitle: project.title,
                rawPath: text,
                segments
            };
            requestActivateOpenProject(project.id);
            setNotice(skyT("正在切换到「{p0}」…", {p0: project.title}));
            return;
        }

        if (!root) {
            setNotice('项目尚未加载，请稍后再试');
            return;
        }

        const result = resolvePathFromRoot(root, segments);
        if (result.error) {
            showPathNotFound(text);
            return;
        }
        if (result.file) {
            navigateTo(result.parent.id);
            setSelection({
                ids: [result.file.id],
                anchorId: result.file.id,
                primaryId: result.file.id,
                focusId: result.file.id
            });
            return;
        }
        navigateTo(result.folder.id);
    }, [
        navigateTo,
        openProjectsState.activeProjectId,
        openProjectsState.projects,
        root,
        showPathNotFound
    ]);

    // 切换项目完成后继续执行地址栏里尚未走完的路径。
    useEffect(() => {
        const pending = pendingPathRef.current;
        if (!pending) return;
        if (openProjectsState.activeProjectId !== pending.projectId) return;
        if (!root || !samePathName(root.name, pending.projectTitle)) return;
        pendingPathRef.current = null;

        const result = resolvePathFromRoot(root, pending.segments);
        if (result.error) {
            showPathNotFound(pending.rawPath);
            return;
        }
        if (result.file) {
            navigateTo(result.parent.id);
            setSelection({
                ids: [result.file.id],
                anchorId: result.file.id,
                primaryId: result.file.id,
                focusId: result.file.id
            });
            return;
        }
        navigateTo(result.folder.id);
    }, [openProjectsState.activeProjectId, root, navigateTo, showPathNotFound]);

    // 工作区里打开一个项目：当前项目直接进入文件根；
    // 非当前项目先请求标签容器切换，切过去后由该项目自己的路径记录恢复位置。
    const handleWorkspaceOpenProject = useCallback(project => {
        if (!project) return;
        if (project.id === openProjectsState.activeProjectId) {
            navigateTo('/');
            return;
        }
        requestActivateOpenProject(project.id);
        setNotice(skyT("正在切换到「{p0}」…", {p0: project.title}));
    }, [openProjectsState.activeProjectId, navigateTo]);

    // 文件列表/工作区的选择：
    // - 普通点击：只选当前项；
    // - Ctrl（macOS 上 Meta）点击：切换当前项，并从当前项重新设置 Shift 锚点；
    // - Shift 点击：选择锚点到当前项之间的所有可见项（包含两端）；
    // - Ctrl+Shift 点击：把这段范围追加到已有选择中。
    const handleSelect = useCallback((id, event, orderedIds) => {
        if (!id) return;
        const order = (orderedIds && orderedIds.length > 0) ? orderedIds : [id];
        const index = order.indexOf(id);
        const shiftKey = !!(event && event.shiftKey);
        const toggleKey = !!(event && (event.ctrlKey || event.metaKey));

        setSelection(previous => {
            if (shiftKey && previous.anchorId !== null && index !== -1) {
                const anchorIndex = order.indexOf(previous.anchorId);
                if (anchorIndex !== -1) {
                    const start = Math.min(anchorIndex, index);
                    const end = Math.max(anchorIndex, index);
                    const range = order.slice(start, end + 1);
                    const ids = toggleKey ?
                        Array.from(new Set(previous.ids.concat(range))) :
                        range;
                    return {
                        ids,
                        anchorId: previous.anchorId,
                        primaryId: id,
                        focusId: id
                    };
                }
            }

            if (toggleKey) {
                const exists = previous.ids.indexOf(id) !== -1;
                const ids = exists ?
                    previous.ids.filter(item => item !== id) :
                    previous.ids.concat(id);
                return {
                    ids,
                    anchorId: id,
                    primaryId: ids.length > 0 ? id : null,
                    focusId: id
                };
            }

            return {ids: [id], anchorId: id, primaryId: id, focusId: id};
        });
    }, []);

    // 右侧内容区的方向键导航：
    // - 无 Shift：选择相邻项（上下左右都按列表顺序移动，适合当前单列列表）；
    // - Shift：从锚点扩展到目标项，复用鼠标 Shift 连选的同一套范围规则；
    // - 焦点项由 clearSelectionKeepingFocus 保留，因此空白单击后也能继续。
    const handleKeyboardNavigate = useCallback((key, shiftKey, orderedIds) => {
        const order = orderedIds || [];
        if (order.length === 0) return;
        let step = 0;
        if (key === 'ArrowDown' || key === 'ArrowRight') step = 1;
        else if (key === 'ArrowUp' || key === 'ArrowLeft') step = -1;
        if (step === 0) return;

        setSelection(previous => {
            const primaryIndex = order.indexOf(previous.primaryId);
            const currentIndex = primaryIndex >= 0 ? primaryIndex : order.indexOf(previous.focusId);
            let nextIndex;
            if (currentIndex === -1) {
                nextIndex = step > 0 ? 0 : order.length - 1;
            } else {
                nextIndex = Math.max(0, Math.min(order.length - 1, currentIndex + step));
            }
            const nextId = order[nextIndex];

            if (shiftKey) {
                const foundAnchorIndex = order.indexOf(previous.anchorId);
                const anchorIndex = foundAnchorIndex >= 0 ?
                    foundAnchorIndex :
                    (currentIndex >= 0 ? currentIndex : nextIndex);
                const start = Math.min(anchorIndex, nextIndex);
                const end = Math.max(anchorIndex, nextIndex);
                return {
                    ids: order.slice(start, end + 1),
                    anchorId: order[anchorIndex],
                    primaryId: nextId,
                    focusId: nextId
                };
            }

            return {
                ids: [nextId],
                anchorId: nextId,
                primaryId: nextId,
                focusId: nextId
            };
        });
    }, []);

    // 右键菜单：记录被点击的节点 + 鼠标视口坐标。
    // 若右键落在已有多选中的一项上，保留整组选择，只把当前项切到它。
    const handleNodeContextMenu = useCallback((node, event) => {
        setSelection(previous => (
            previous.ids.indexOf(node.id) === -1 ?
                {ids: [node.id], anchorId: node.id, primaryId: node.id, focusId: node.id} :
                Object.assign({}, previous, {primaryId: node.id, focusId: node.id})
        ));
        setMenuState({
            node,
            x: event.clientX,
            y: event.clientY
        });
    }, []);

    const handleMenuClose = useCallback(() => {
        setMenuState(null);
    }, []);

    // 右键内容区空白处：菜单针对「当前所在文件夹」，并提供粘贴 / 刷新 / 属性
    const handleBlankContextMenu = useCallback(event => {
        resetSelection();
        setMenuState({
            node: null,
            blank: true,
            x: event.clientX,
            y: event.clientY
        });
    }, [resetSelection]);

    // 属性窗口：把节点信息折算成「类型 / 位置 / 大小 / 包含 / 归属」几行，
    // 每开一个就生成一个独立 windowId；位置按 18px 逐级错开，避免完全重叠。
    const handleOpenProperties = useCallback(node => {
        if (!node) return;
        const path = root ? findPath(root, node.id) : [];
        const location = path.slice(0, -1).map(item => item.name)
            .join(' \\ ') || '工作区';
        const stats = collectFolderStats(node);
        const typeLabel = getNodeTypeLabel(node);
        const rows = [
            {label: '类型', value: typeLabel},
            {label: '位置', value: location}
        ];
        if (node.kind === 'workspace') {
            rows.push({
                label: '包含',
                value: skyT("{p0} 个已打开项目", {p0: (openProjectsState.projects || []).length})
            });
        } else if (node.kind === 'folder') {
            rows.push({label: '大小', value: formatFileSize(stats.size), mono: true});
            rows.push({label: '包含', value: skyT("{p0} 个文件", {p0: stats.count})});
        } else {
            rows.push({label: '大小', value: formatFileSize(stats.size || node.size), mono: true});
        }
        if (node.payload && node.payload.targetId && vm && vm.runtime) {
            const target = vm.runtime.getTargetById(node.payload.targetId);
            if (target) {
                rows.push({
                    label: '所属角色',
                    value: target.isStage ? treeLabels.stageBoard : (
                        typeof target.getName === 'function' ? target.getName() : target.sprite.name
                    )
                });
            }
        }
        if (node.payload && node.payload.assetId) {
            rows.push({label: '资源 ID', value: node.payload.assetId, mono: true});
        }

        propertiesSeqRef.current += 1;
        const seq = propertiesSeqRef.current;
        setPropertiesWindows(prev => prev.concat({
            key: `project-fs-props-${seq}`,
            nodeId: node.id,
            name: node.name,
            typeLabel,
            rows,
            thumbnail: node.thumbnail || null,
            offset: {
                x: (prev.length % 5) * 18,
                y: (prev.length % 5) * 18
            }
        }));
    }, [root, vm, openProjectsState.projects, treeLabels]);

    const handleCloseProperties = useCallback(key => {
        setPropertiesWindows(prev => prev.filter(item => item.key !== key));
    }, []);

    // 文件操作：复制 / 剪切只登记剪贴板；粘贴才真正改动工程
    const handleCopyNode = useCallback((node, mode) => {
        const entry = createClipboard(mode, node);
        if (!entry) {
            setNotice('该文件不支持复制');
            return;
        }
        setClipboard(entry);
        setNotice(mode === 'cut' ?
            skyT("已剪切「{p0}」，到同类目录粘贴即可移动", {p0: node.name}) :
            skyT("已复制「{p0}」，到同类目录粘贴即可生成副本", {p0: node.name}));
    }, []);

    const handlePaste = useCallback(async folder => {
        if (!clipboard || !folder) return;
        const result = await pasteIntoFolder(vm, root, folder, clipboard);
        setNotice(result.message || (result.ok ? '已粘贴' : '粘贴失败'));
        if (result.ok) {
            if (clipboard.mode === 'cut') setClipboard(null);
            rebuild();
        }
    }, [clipboard, vm, root, rebuild]);

    const handleConfirmDelete = useCallback(() => {
        const target = pendingDelete;
        if (!target) return;
        const result = deleteResource(vm, target);
        setNotice(result.message || (result.ok ? '已删除' : '删除失败'));
        setPendingDelete(null);
        if (result.ok) {
            // 文件已被移除，指向它的属性窗口没有意义了，跟着一起关掉
            setPropertiesWindows(prev => prev.filter(item => item.nodeId !== target.id));
            rebuild();
        }
    }, [pendingDelete, vm, rebuild]);

    const handleDeleteClose = useCallback(() => {
        setPendingDelete(null);
    }, []);

    // 菜单里可以粘贴的目标：空白处 = 当前目录；右键目录 = 该目录
    const menuPasteTarget = menuState ? (
        menuState.blank ?
            currentFolderNode :
            (menuState.node && menuState.node.kind === 'folder' ? menuState.node : null)
    ) : null;
    const canPasteHere = !!(clipboard && menuPasteTarget && canPasteInto(menuPasteTarget, clipboard));

    // 统一下载：给出「打包中 / 已下载 / 失败」的可见反馈，
    // 文件夹和 .sprite3 都需要 zip 打包，没有反馈时用户会以为点击无效。
    const handleDownload = useCallback((node, options) => {
        if (!node || (!node.payload && node.kind !== 'folder')) return;
        const forceFolder = !!(options && options.folder);
        const isFolderDownload = node.kind === 'folder' &&
            (forceFolder || !node.payload || node.payload.type !== 'sprite3');
        const fileName = isFolderDownload ?
            `${node.name}.zip` :
            (node.payload.fileName || node.name);
        if (isFolderDownload) {
            setNotice(skyT("正在打包 {p0} 文件夹…", {p0: node.name}));
        } else if (node.payload.type === 'sprite3') {
            setNotice(skyT("正在打包 {p0}…", {p0: fileName}));
        }
        Promise.resolve(downloadNode(vm, node, Object.assign({}, options, {
            folderSort: folderSortMap
        }))).then(ok => {
            setNotice(ok ? skyT("已下载 {p0}", {p0: fileName}) : skyT("下载失败：{p0}", {p0: fileName}));
        })
            .catch(() => {
                setNotice(skyT("下载失败：{p0}", {p0: fileName}));
            });
    }, [vm, folderSortMap]);

    // 编辑图片 → Paint：定位原角色/舞台与造型索引，再由 GUI 层切换标签。
    // SVG 的源码编辑是独立入口（编辑代码），这里只负责图片本身。
    const handleEditImage = useCallback(node => {
        if (!node || !node.payload || !onEditAsset) return;
        if (!vm || !vm.runtime) return;
        setPreview(null);
        const payload = node.payload;
        const target = vm.runtime.getTargetById(payload.targetId);
        if (!target) {
            setNotice('原角色已不存在，无法编辑');
            return;
        }
        onEditAsset({
            targetId: payload.targetId,
            assetType: payload.assetType,
            assetIndex: payload.assetIndex,
            fileName: node.name
        });
    }, [vm, onEditAsset]);

    // 转到造型/背景列表：定位资源对应的角色或舞台与索引，切换到编辑器的造型/背景页。
    const handleGoToCostumeList = useCallback(node => {
        if (!node || !node.payload || !onEditAsset) return;
        if (!vm || !vm.runtime) return;
        const payload = node.payload;
        if (payload.assetType !== 'costume') return;
        const isBackdrop = !!payload.targetIsStage;
        setPreview(null);
        const target = vm.runtime.getTargetById(payload.targetId);
        if (!target) {
            setNotice(isBackdrop ? '舞台已不存在，无法转到背景列表' : '原角色已不存在，无法转到造型列表');
            return;
        }
        onEditAsset({
            targetId: payload.targetId,
            assetType: 'costume',
            assetIndex: payload.assetIndex,
            fileName: node.name
        });
    }, [vm, onEditAsset]);

    // 编辑模型 → 3D 画室：和「编辑图片」同一个入口，只是模型没有代码编辑。
    const handleEditModel = useCallback(node => {
        if (!node || !node.payload || !onEditAsset) return;
        if (!vm || !vm.runtime) return;
        setPreview(null);
        const payload = node.payload;
        const target = vm.runtime.getTargetById(payload.targetId);
        if (!target) {
            setNotice('原角色已不存在，无法编辑');
            return;
        }
        onEditAsset({
            targetId: payload.targetId,
            assetType: 'model',
            modelIndex: payload.modelIndex,
            fileName: node.name
        });
    }, [vm, onEditAsset]);

    // 编辑代码：
    // - 项目 .js：读取 vm.toJSON()，保存时校验 JSON 并重新加载工程；
    // - SVG 造型/背景：读取资源文本，保存时写回造型资源。
    const handleEditCode = useCallback(node => {
        if (!node || !node.payload || !onEditCode) return;
        if (!vm || !vm.runtime) return;
        setPreview(null);
        const payload = node.payload;
        if (payload.type === 'project') {
            let source = null;
            try {
                source = vm.toJSON();
            } catch (e) {
                onEditCode({
                    fileName: node.name,
                    source: null,
                    error: '读取项目 JSON 失败'
                });
                return;
            }
            if (typeof source !== 'string' || !source.trim()) {
                onEditCode({
                    fileName: node.name,
                    source: null,
                    error: '项目 JSON 为空，暂时无法编辑'
                });
                return;
            }
            onEditCode({
                fileName: node.name,
                source: prettyJson(source),
                description: '直接编辑项目 JSON（已按 2 空格缩进展示）；保存后会重新加载当前项目，' +
                    '未保存的改动会被覆盖。建议只修改脚本、变量等结构字段，' +
                    '不要改资源的 assetId / md5ext。',
                onSave: async nextSource => {
                    let project = null;
                    try {
                        project = JSON.parse(nextSource);
                    } catch (e) {
                        return {ok: false, error: skyT("项目 JSON 解析失败：{p0}", {p0: (e && e.message) || '格式不正确'})};
                    }
                    if (!project || typeof project !== 'object' || !Array.isArray(project.targets)) {
                        return {ok: false, error: '项目 JSON 缺少 targets 数组，无法加载'};
                    }
                    if (typeof vm.loadProject !== 'function') {
                        return {ok: false, error: '当前编辑器版本不支持重新加载项目'};
                    }
                    try {
                        // 确保当前造型/声音资源已进 storage 缓存，避免刚保存的 SVG 在重载时丢失。
                        cacheRuntimeAssets(vm.runtime);
                        await vm.loadProject(nextSource);
                        rebuild();
                        return {ok: true};
                    } catch (e) {
                        let message = '';
                        if (typeof e === 'string') {
                            message = e;
                        } else if (e && e.message) {
                            message = e.message;
                        } else {
                            try {
                                message = JSON.stringify(e);
                            } catch (jsonError) {
                                message = '未知错误';
                            }
                        }
                        return {ok: false, error: skyT("项目 JSON 加载失败：{p0}", {p0: message || '未知错误'})};
                    }
                }
            });
            return;
        }
        const target = vm.runtime.getTargetById(payload.targetId);
        if (!target) {
            setNotice('原角色已不存在，无法编辑代码');
            return;
        }
        const asset = (() => {
            const costumes = (target.sprite && target.sprite.costumes) || [];
            const costume = costumes[payload.assetIndex];
            return (costume && costume.asset) || getAssetById(vm.runtime, payload.assetId);
        })();
        if (!asset || typeof asset.decodeText !== 'function') {
            onEditCode({
                fileName: node.name,
                source: null,
                error: '资源尚未载入，暂时无法读取 SVG 源码'
            });
            return;
        }
        let source = null;
        try {
            source = asset.decodeText();
        } catch (e) {
            onEditCode({
                fileName: node.name,
                source: null,
                error: '读取 SVG 源码失败'
            });
            return;
        }
        onEditCode({
            fileName: node.name,
            source,
            onSave: nextSource => {
                try {
                    if (typeof vm.setEditingTarget === 'function') {
                        vm.setEditingTarget(payload.targetId);
                    }
                    const costumes = (target.sprite && target.sprite.costumes) || [];
                    const costume = costumes[payload.assetIndex];
                    if (!costume) return {ok: false, error: '原造型已不存在，无法保存'};
                    if (typeof vm.updateSvg !== 'function') {
                        return {ok: false, error: '当前编辑器版本不支持写回 SVG'};
                    }
                    vm.updateSvg(
                        payload.assetIndex,
                        nextSource,
                        costume.rotationCenterX,
                        costume.rotationCenterY
                    );
                    rebuild();
                    return {ok: true};
                } catch (e) {
                    return {ok: false, error: (e && e.message) || '保存 SVG 源码失败'};
                }
            }
        });
    }, [vm, onEditCode, rebuild]);

    // 双击默认打开预览：
    // - 图片（SVG/PNG/JPG...）→ 图片预览窗口，只读查看，不进入 Paint；
    // - 工程 .js → 代码预览窗口，只读展示 JSON；
    // - 其他文件仍沿用下载，避免双击无响应。
    const handlePreview = useCallback(node => {
        if (!node || !node.payload) return;

        if (node.payload.type === 'project') {
            if (!vm || typeof vm.toJSON !== 'function') {
                setPreview({
                    kind: 'code',
                    fileName: node.name,
                    source: null,
                    error: '当前编辑器不支持预览项目代码。'
                });
                return;
            }
            let source = null;
            try {
                source = vm.toJSON();
            } catch (e) {
                setPreview({
                    kind: 'code',
                    fileName: node.name,
                    source: null,
                    error: '读取项目 JSON 失败，无法预览。'
                });
                return;
            }
            if (typeof source !== 'string' || !source.trim()) {
                setPreview({
                    kind: 'code',
                    fileName: node.name,
                    source: null,
                    error: '项目 JSON 为空，暂时无法预览。'
                });
                return;
            }
            setPreview({
                kind: 'code',
                fileName: node.name,
                source: prettyJson(source)
            });
            return;
        }

        if (node.payload.type === 'asset' && isImageFile(node)) {
            const data = getFileData(vm, node);
            if (!data) {
                setPreview({
                    kind: 'image',
                    fileName: node.name,
                    src: null,
                    error: '图片资源尚未载入，无法预览。'
                });
                return;
            }
            const blob = data instanceof Blob ?
                data :
                new Blob([data], {type: getImageMime(node)});
            setPreview({
                kind: 'image',
                fileName: node.name,
                src: URL.createObjectURL(blob)
            });
            return;
        }

        setNotice('该文件类型暂不支持预览');
    }, [vm]);

    const handlePreviewClose = useCallback(() => {
        setPreview(null);
    }, []);

    // 文件行拖动：只把真正的造型/声音资源写入 DataTransfer，由 GUI 的
    // 全局 drop 监听器落到角色卡片或预览区。工程 .js、.sprite3 不参与。
    const handleDragStartFile = useCallback((node, event) => {
        const payload = buildAssetDragPayload(node);
        if (!payload || !event || !event.dataTransfer) {
            if (event) event.preventDefault();
            return;
        }
        if (!writeAssetDragData(event.dataTransfer, payload)) {
            event.preventDefault();
            setNotice('这个文件无法拖动');
        }
    }, []);

    // 打开节点：项目进入项目根目录；文件夹进入对应目录；
    // 图片/工程代码打开预览；其余文件沿用原来的下载动作。
    const handleOpenNode = useCallback(node => {
        if (!node) return;
        if (node.kind === 'project') {
            if (node.project) handleWorkspaceOpenProject(node.project);
            return;
        }
        if (node.kind === 'workspace') {
            setPreview(null);
            navigateTo(WORKSPACE_ID);
            return;
        }
        if (node.kind === 'folder') {
            setPreview(null);
            navigateTo(node.id);
            return;
        }
        if (node.payload && node.payload.type === 'model') {
            handleEditModel(node);
            return;
        }
        if (isImageFile(node) || isCodeFile(node)) {
            handlePreview(node);
            return;
        }
        handleDownload(node);
    }, [navigateTo, handlePreview, handleDownload, handleWorkspaceOpenProject, handleEditModel]);

    const handleMenuAction = useCallback(action => {
        if (!menuState) return;
        const target = menuState.node;
        const blank = !!menuState.blank;
        setMenuState(null);

        if (action === ACTION_REFRESH) {
            rebuild();
            setNotice('已刷新');
            return;
        }
        if (action === ACTION_PROPERTIES) {
            // 工作区是虚拟根：root 的真实 id 是 '/'，而导航栈里存的是
            // WORKSPACE_ID 哨兵值，findNode 找不到它。工作区本身没有文件系统
            // 意义上的属性，按产品约定改为打开「设置 > 关于」。
            const isWorkspace = (blank && currentFolderId === WORKSPACE_ID) ||
                (!!target && target.kind === 'workspace');
            if (isWorkspace && onOpenSettings) {
                onOpenSettings('about');
                return;
            }
            if (isWorkspace) {
                handleOpenProperties({
                    id: WORKSPACE_ID,
                    name: '工作区',
                    kind: 'workspace',
                    children: []
                });
            } else {
                handleOpenProperties(blank ? currentFolderNode : target);
            }
            return;
        }
        if (action === ACTION_PASTE) {
            handlePaste(blank ? currentFolderNode : (target || currentFolderNode));
            return;
        }
        if (action === ACTION_OPEN_IN_EDITOR) {
            if (target && target.project) handleWorkspaceOpenProject(target.project);
            return;
        }
        if (action === ACTION_OPEN_IN_LEFT_WORKSPACE || action === ACTION_OPEN_IN_RIGHT_WORKSPACE) {
            const targetId = target && target.payload && target.payload.targetId;
            if (targetId) {
                requestOpenTargetInPane(
                    targetId,
                    action === ACTION_OPEN_IN_LEFT_WORKSPACE ? 'left' : 'right'
                );
            }
            return;
        }
        if (!target) return;

        if (action === ACTION_COPY) {
            handleCopyNode(target, 'copy');
        } else if (action === ACTION_CUT) {
            handleCopyNode(target, 'cut');
        } else if (action === ACTION_DELETE) {
            setPendingDelete(target);
        } else if (action === ACTION_DOWNLOAD) {
            handleDownload(target);
        } else if (action === ACTION_DOWNLOAD_FOLDER) {
            handleDownload(target, {folder: true});
        } else if (action === ACTION_OPEN) {
            navigateTo(target.id);
        } else if (action === ACTION_EDIT_IMAGE) {
            handleEditImage(target);
        } else if (action === ACTION_VIEW_IMAGE) {
            handlePreview(target);
        } else if (action === ACTION_GO_TO_COSTUME_LIST || action === ACTION_GO_TO_BACKDROP_LIST) {
            handleGoToCostumeList(target);
        } else if (action === ACTION_EDIT_MODEL) {
            handleEditModel(target);
        } else if (action === ACTION_EDIT_CODE) {
            handleEditCode(target);
        } else if (action === ACTION_RENAME) {
            setRenameNode(target);
        }
    }, [
        menuState,
        currentFolderId,
        currentFolderNode,
        navigateTo,
        handleWorkspaceOpenProject,
        handleDownload,
        handlePreview,
        handleEditImage,
        handleGoToCostumeList,
        handleEditModel,
        handleEditCode,
        handleOpenProperties,
        handlePaste,
        handleCopyNode,
        onOpenSettings,
        rebuild
    ]);

    const handleRenameClose = useCallback(() => {
        setRenameNode(null);
    }, []);

    const handleRenameSubmit = useCallback(name => {
        const target = renameNode;
        if (!target) return;
        const info = getRenameInfo(target);
        if (!info) {
            setRenameNode(null);
            return;
        }

        try {
            const runtime = vm && vm.runtime;
            if (info.kind === 'project') {
                if (target.project && target.project.id !== openProjectsState.activeProjectId) {
                    throw new Error('请先切换到该项目再重命名');
                }
                onRenameProject(name);
                setProjectTitleOverride(name);
            } else if (info.kind === 'sprite') {
                if (!vm || typeof vm.renameSprite !== 'function') {
                    throw new Error('当前项目不支持重命名角色');
                }
                vm.renameSprite(target.payload.targetId, name);
                if (runtime && typeof runtime.emitProjectChanged === 'function') {
                    runtime.emitProjectChanged();
                }
            } else {
                if (!vm || !vm.runtime || typeof vm.runtime.getTargetById !== 'function') {
                    throw new Error('当前项目找不到要重命名的对象');
                }
                const assetTarget = vm.runtime.getTargetById(target.payload.targetId);
                if (!assetTarget) throw new Error('找不到对应角色');
                if (info.kind === 'costume') {
                    if (typeof assetTarget.renameCostume !== 'function') {
                        throw new Error('当前对象不支持重命名造型');
                    }
                    assetTarget.renameCostume(target.payload.assetIndex, name);
                } else if (info.kind === 'sound') {
                    if (typeof assetTarget.renameSound !== 'function') {
                        throw new Error('当前对象不支持重命名音频');
                    }
                    assetTarget.renameSound(target.payload.assetIndex, name);
                } else if (info.kind === 'model') {
                    const models = Array.isArray(assetTarget.models) ? assetTarget.models : [];
                    const model = models[target.payload.modelIndex];
                    if (!model) throw new Error('模型不存在，无法重命名');
                    model.name = name;
                } else if (info.kind === 'texture') {
                    const textures = Array.isArray(assetTarget.textures) ? assetTarget.textures : [];
                    const texture = textures[target.payload.assetIndex];
                    if (!texture) throw new Error('贴图不存在，无法重命名');
                    texture.name = name;
                }
                if (typeof vm.emitTargetsUpdate === 'function') vm.emitTargetsUpdate();
                if (runtime && typeof runtime.emitProjectChanged === 'function') {
                    runtime.emitProjectChanged();
                }
            }
            setNotice(skyT("重命名成功：{p0}", {p0: name}));
            setRenameNode(null);
        } catch (error) {
            setNotice(skyT("重命名失败：{p0}", {p0: error && error.message ? error.message : '未知错误'}));
            setRenameNode(null);
        }
    }, [renameNode, vm, onRenameProject, openProjectsState.activeProjectId]);

    const windowNode = (
        <>
            <ThemedWindow
                windowId="project-fs"
                title="文件管理"
                icon={windowIcon}
                onClose={onClose}
                defaultWidth={windowSize.width}
                defaultHeight={windowSize.height}
                flushBody
            >
                <div
                    className={styles.windowBody}
                    data-sky-project-fs=""
                >
                    {root ? (
                        <ProjectFsExplorer
                            root={root}
                            currentFolderId={currentFolderId}
                            selectedId={selectedId}
                            selectedIds={selectedIds}
                            focusedId={focusedId}
                            query={query}
                            canBack={nav.index > 0}
                            canForward={nav.index < nav.stack.length - 1}
                            canUp={currentFolderId !== WORKSPACE_ID}
                            openProjects={openProjectsState.projects}
                            activeProjectId={openProjectsState.activeProjectId}
                            projectsBusy={openProjectsState.busy}
                            onActivateProject={handleWorkspaceOpenProject}
                            onBack={handleBack}
                            onForward={handleForward}
                            onUp={handleUp}
                            onRefresh={rebuild}
                            onNavigate={navigateTo}
                            onQueryChange={setQuery}
                            onSelect={handleSelect}
                            onBlankClick={clearSelectionKeepingFocus}
                            onKeyboardNavigate={handleKeyboardNavigate}
                            onOpen={handleOpenNode}
                            onDragStartFile={handleDragStartFile}
                            onContextMenu={handleNodeContextMenu}
                            onBlankContextMenu={handleBlankContextMenu}
                            onNavigatePath={handleNavigatePath}
                            onNotice={setNotice}
                            notice={notice}
                            sortState={currentSortState}
                            onSortChange={handleSortChange}
                            getSortState={getFolderSort}
                            activeSection={activeSection}
                            onSectionChange={handleSectionChange}
                            vm={vm}
                        />
                    ) : (
                        <div className={styles.emptyState}>
                            <div className={styles.emptyStateTitle}>{'暂时读不到项目资源'}</div>
                            <div className={styles.emptyStateHint}>{'请先打开一个作品，再查看文件结构。'}</div>
                        </div>
                    )}
                </div>
                {menuState ? (
                    <ProjectFsContextMenu
                        node={menuState.node}
                        x={menuState.x}
                        y={menuState.y}
                        activeProjectId={openProjectsState.activeProjectId}
                        canPasteHere={canPasteHere}
                        onClose={handleMenuClose}
                        onAction={handleMenuAction}
                    />
                ) : null}
                {renameNode ? (
                    <ProjectFsRenameDialog
                        node={renameNode}
                        onClose={handleRenameClose}
                        onSubmit={handleRenameSubmit}
                    />
                ) : null}
                {pendingDelete ? (
                    <ProjectFsDeleteDialog
                        name={pendingDelete.name}
                        typeLabel={isResourceFile(pendingDelete) ? getNodeTypeLabel(pendingDelete) : ''}
                        onClose={handleDeleteClose}
                        onConfirm={handleConfirmDelete}
                    />
                ) : null}
                {pathAlert ? (
                    <ProjectFsPathAlert
                        path={pathAlert}
                        onClose={() => setPathAlert(null)}
                    />
                ) : null}
            </ThemedWindow>
            {propertiesWindows.map(item => (
                <ProjectFsProperties
                    key={item.key}
                    windowId={item.key}
                    name={item.name}
                    typeLabel={item.typeLabel}
                    rows={item.rows}
                    thumbnail={item.thumbnail}
                    initialOffset={item.offset}
                    onClose={handleCloseProperties}
                />
            ))}
            {preview && preview.kind === 'image' ? (
                <ProjectFsImagePreview
                    fileName={preview.fileName}
                    src={preview.src}
                    error={preview.error}
                    onClose={handlePreviewClose}
                />
            ) : null}
            {preview && preview.kind === 'code' ? (
                <ProjectFsCode
                    fileName={preview.fileName}
                    source={preview.source}
                    error={preview.error}
                    description="只读预览；需要修改请关闭后用右键「编辑代码」打开。"
                    readOnly
                    onClose={handlePreviewClose}
                />
            ) : null}
        </>
    );

    // 无 document（理论上的非浏览器环境）时退回普通渲染
    if (typeof document === 'undefined') return windowNode;

    // 与其他标准窗口（如扩展库）一致：只把窗口本体挂到 body，
    // 不再额外包一层全屏定位容器。
    // 原因：Win11Window 自带的 .win11-overlay 是一块 pointer-events:none 的全屏层，
    // 只在窗口本体上恢复响应；一旦外面再套一层全屏容器并给子元素写 pointer-events:auto，
    // 这条规则会命中 overlay，把整屏变成点击拦截层——窗口外的编辑器全部点不动。
    return createPortal(windowNode, document.body);
};

ProjectFsWindow.propTypes = {
    vm: PropTypes.shape({
        runtime: PropTypes.shape({
            targets: PropTypes.array,
            getTargetById: PropTypes.func,
            on: PropTypes.func,
            removeListener: PropTypes.func,
            emitProjectChanged: PropTypes.func
        }),
        on: PropTypes.func,
        removeListener: PropTypes.func,
        setEditingTarget: PropTypes.func,
        renameSprite: PropTypes.func,
        emitTargetsUpdate: PropTypes.func,
        updateSvg: PropTypes.func,
        toJSON: PropTypes.func,
        loadProject: PropTypes.func
    }),
    projectTitle: PropTypes.string,
    intl: intlShape.isRequired,
    revealRequest: PropTypes.shape({
        nodeId: PropTypes.string,
        token: PropTypes.number
    }),
    sectionRequest: PropTypes.shape({
        section: PropTypes.oneOf(['files', 'backpack', 'trash']),
        token: PropTypes.number
    }),
    onClose: PropTypes.func.isRequired,
    onEditAsset: PropTypes.func,
    onEditCode: PropTypes.func,
    onOpenSettings: PropTypes.func,
    onRenameProject: PropTypes.func
};

ProjectFsWindow.defaultProps = {
    vm: null,
    projectTitle: '',
    revealRequest: null,
    sectionRequest: null,
    onEditAsset: null,
    onEditCode: null,
    onOpenSettings: null,
    onRenameProject: () => {}
};

export default injectIntl(ProjectFsWindow);
