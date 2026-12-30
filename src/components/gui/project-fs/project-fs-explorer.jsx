// SKYEditor：项目文件管理 —— Windows 资源管理器风格视图
// 职责：地址栏 / 导航窗格 / 详细信息列表 / 状态栏，全部围绕「当前文件夹」工作。
// 交互：单击文件夹/项目在右侧打开，双击文件夹展开/折叠；
//       双击图片/代码文件弹出预览，双击 3D 模型进入 3D 画室，其余文件双击下载；
//       右键由窗口层统一接管，图片 / 贴图会多出「编辑图片」，3D 模型会多出「编辑模型」，SVG 与项目 .js 还会多出「编辑代码」。
/* eslint-disable react/jsx-no-bind */
import classNames from 'classnames';
import {
    ArrowDown,
    ArrowLeft,
    ArrowRight,
    ArrowUp,
    Backpack as BackpackGlyph,
    Box,
    Check,
    ChevronDown,
    ChevronRight,
    File as FileGlyph,
    FileCode,
    FileImage,
    Folder,
    FolderOpen,
    LayoutGrid,
    Monitor,
    RefreshCw,
    Search,
    Trash2,
    Volume2
} from 'lucide-react';
import PropTypes from 'prop-types';
import React from 'react';

import AddressMenu from './project-fs-address-menu.jsx';
import ProjectFsBackpackPane from './project-fs-backpack-pane.jsx';
import ProjectFsTrashPane from './project-fs-trash-pane.jsx';
import {
    getBackpackState,
    subscribeBackpack
} from '../../../lib/backpack/backpack-store.js';
import {
    getProjectTrashItems,
    subscribeProjectTrash
} from '../../../lib/project-trash';
import {copyText, readText} from './project-fs-clipboard.js';
import {
    DEFAULT_SORT_STATE,
    normalizeSortState,
    sortNodes
} from './project-fs-sort.js';
import styles from './project-fs.css';
import {t as skyT} from '../../../Theme/sky-editor/lib/i18n.js';

/** 「工作区」是文件管理器里的虚拟根页面（类似 Windows 的“此电脑”），不属于项目文件树。 */
const WORKSPACE_ID = 'sky-workspace';
const WORKSPACE_NODE = {
    id: WORKSPACE_ID,
    name: '工作区',
    kind: 'workspace',
    children: [],
    size: 0
};

const PROJECT_TREE_PREFIX = 'project:';
const getProjectTreeId = projectId => `${PROJECT_TREE_PREFIX}${projectId}`;

const IMAGE_EXTENSIONS = ['svg', 'png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp'];
const AUDIO_EXTENSIONS = ['wav', 'mp3', 'ogg', 'oga', 'm4a', 'flac', 'webm'];
const CODE_EXTENSIONS = ['js', 'jsx', 'ts', 'tsx', 'json'];

const TYPE_LABELS = {
    svg: 'SVG 图像',
    png: 'PNG 图像',
    jpg: 'JPEG 图像',
    jpeg: 'JPEG 图像',
    gif: 'GIF 图像',
    bmp: 'BMP 图像',
    webp: 'WebP 图像',
    wav: 'WAV 音频',
    mp3: 'MP3 音频',
    ogg: 'OGG 音频',
    oga: 'OGG 音频',
    m4a: 'M4A 音频',
    flac: 'FLAC 音频',
    webm: 'WebM 音频',
    glb: '3D 模型',
    gltf: '3D 模型',
    obj: '3D 模型',
    stl: '3D 模型',
    fbx: '3D 模型',
    js: 'JavaScript 文件',
    json: 'JSON 文件'
};

const BYTE_UNIT = 1024;
const KB = BYTE_UNIT;
const MB = KB * BYTE_UNIT;

const formatUnitValue = value => {
    if (!isFinite(value) || value < 0) return '';
    return String(value < 10 ? Math.round(value * 10) / 10 : Math.round(value));
};

// 真实字节数 → 人类可读大小（B / KB / MB），未知大小返回空串
const formatSize = bytes => {
    if (typeof bytes !== 'number' || !isFinite(bytes) || bytes < 0) return '';
    if (bytes < KB) return `${Math.round(bytes)} B`;
    if (bytes < MB) return `${formatUnitValue(bytes / KB)} KB`;
    return `${formatUnitValue(bytes / MB)} MB`;
};

const isImageFile = node => (
    node &&
    node.kind === 'file' &&
    IMAGE_EXTENSIONS.indexOf((node.ext || '').toLowerCase()) !== -1
);

// 目前虚拟文件系统里只有工程 .js 携带可读取的代码内容；
// SVG 虽然也是文本，但双击优先按图片预览，源码走右键「编辑代码」。
const isCodeFile = node => (
    node &&
    node.kind === 'file' &&
    node.payload &&
    node.payload.type === 'project'
);

const isModelFile = node => (
    node &&
    node.kind === 'file' &&
    node.payload &&
    node.payload.type === 'model'
);

const getTypeLabel = node => {
    if (node.kind === 'folder') {
        if (node.payload && node.payload.type === 'sprite3') return skyT("角色");
        if (node.payload && node.payload.type === 'stage') return node.name;
        return skyT("文件夹");
    }
    const ext = (node.ext || '').toLowerCase();
    return TYPE_LABELS[ext] || (ext ? skyT("{p0} 文件", {p0: ext.toUpperCase()}) : skyT("文件"));
};

// 节点图标：目录 / 音频 / 脚本 / 图片 / 其他；有缩略图的图片与角色优先显示缩略图
const TypeGlyph = ({node}) => {
    if (node.kind === 'workspace') {
        return (<Monitor
            className={styles.explorerGlyphWorkspace}
            size={17}
            strokeWidth={1.8}
            aria-hidden
        />);
    }
    if (node.kind === 'project' || node.kind === 'folder') {
        return (<Folder
            className={styles.explorerGlyphFolder}
            size={17}
            strokeWidth={1.8}
            aria-hidden
        />);
    }
    const ext = (node.ext || '').toLowerCase();
    if (node.payload && node.payload.type === 'model') {
        return (<Box
            className={styles.explorerGlyphMuted}
            size={17}
            strokeWidth={1.8}
            aria-hidden
        />);
    }
    if (AUDIO_EXTENSIONS.indexOf(ext) !== -1) {
        return (<Volume2
            className={styles.explorerGlyphMuted}
            size={17}
            strokeWidth={1.8}
            aria-hidden
        />);
    }
    if (CODE_EXTENSIONS.indexOf(ext) !== -1) {
        return (<FileCode
            className={styles.explorerGlyphMuted}
            size={17}
            strokeWidth={1.8}
            aria-hidden
        />);
    }
    if (IMAGE_EXTENSIONS.indexOf(ext) !== -1) {
        return (<FileImage
            className={styles.explorerGlyphMuted}
            size={17}
            strokeWidth={1.8}
            aria-hidden
        />);
    }
    return (<FileGlyph
        className={styles.explorerGlyphMuted}
        size={17}
        strokeWidth={1.8}
        aria-hidden
    />);
};

TypeGlyph.propTypes = {
    node: PropTypes.object.isRequired
};

const NodeIcon = ({node}) => (
    <span className={styles.explorerIcon}>
        <TypeGlyph node={node} />
        {node.thumbnail ? (
            <img
                className={styles.explorerThumb}
                src={node.thumbnail}
                alt=""
                draggable={false}
                onError={event => {
                    event.currentTarget.style.visibility = 'hidden';
                }}
            />
        ) : null}
    </span>
);

NodeIcon.propTypes = {
    node: PropTypes.object.isRequired
};

// 从根到目标节点的路径，用于地址栏面包屑
const findPath = (node, targetId, trail = []) => {
    if (!node) return [];
    const nextTrail = trail.concat(node);
    if (node.id === targetId) return nextTrail;
    if (!node.children) return [];
    for (let i = 0; i < node.children.length; i += 1) {
        const result = findPath(node.children[i], targetId, nextTrail);
        if (result.length > 0) return result;
    }
    return [];
};

const findNode = (node, targetId) => {
    if (!node) return null;
    if (node.id === targetId) return node;
    if (!node.children) return null;
    for (let i = 0; i < node.children.length; i += 1) {
        const result = findNode(node.children[i], targetId);
        if (result) return result;
    }
    return null;
};

const NavTreeItem = ({
    node,
    active,
    selected,
    selectedTreeId,
    expandedIds,
    currentFolderId,
    onToggle,
    onSelect,
    onOpen,
    onOpenWorkspace,
    onContextMenu,
    activeProjectId,
    getSortState
}) => {
    const isWorkspace = node.kind === 'workspace';
    const isProject = node.kind === 'project';
    const isFolder = node.kind === 'folder';
    // 左侧导航树只承载「容器」：工作区、项目、文件夹。
    // 文件节点仍然只出现在右侧内容区，避免左侧树被资源文件淹没。
    const treeChildren = (node.children || []).filter(child => (
        child && (
            child.kind === 'workspace' ||
            child.kind === 'project' ||
            child.kind === 'folder'
        )
    ));
    // 工作区里的项目保持打开顺序（旧 → 新）；真正的文件夹按「这个文件夹
    // 自己的排序状态」排直接子项，项目节点则用工程根目录的排序状态。
    const sortState = isWorkspace ? DEFAULT_SORT_STATE :
        getSortState(isProject ? '/' : node.id);
    const children = isWorkspace ? treeChildren : sortNodes(treeChildren, sortState);
    // 只有还存在「子文件夹」的节点才有展开箭头；只剩文件的目录不可展开。
    const canExpand = children.length > 0;
    const isExpanded = canExpand && expandedIds.indexOf(node.id) !== -1;

    const handleToggle = event => {
        event.preventDefault();
        event.stopPropagation();
        onToggle(node.id);
    };

    // 箭头只负责左侧树的展开/折叠，不触发右侧目录切换。
    const handleToggleDoubleClick = event => {
        event.preventDefault();
        event.stopPropagation();
    };

    // 单击文件夹/项目：直接打开右侧内容页，但不展开左侧路径。
    // 「工作区」不是项目文件树里的目录：在文件页只选中；若当前在背包 /
    // 回收站分类，则点击工作区切回文件列表的工作区首页。
    const handleRowClick = () => {
        onSelect(node.id);
        if (isWorkspace) {
            if (onOpenWorkspace) onOpenWorkspace();
            return;
        }
        if ((isFolder || isProject) && onOpen) {
            onOpen(node);
        }
    };

    // 双击文件夹/项目：保留单击已完成的右侧打开，同时切换左侧展开状态。
    // 工作区也保留原来的双击展开/折叠行为。
    const handleRowDoubleClick = event => {
        const target = event.target;
        if (target && typeof target.closest === 'function' &&
            target.closest(`.${styles.navTreeToggle}`)) {
            return;
        }
        if (canExpand) {
            onToggle(node.id);
        }
    };

    return (
        <React.Fragment>
            <div
                className={classNames(
                    styles.navTreeRow,
                    active && styles.navTreeRowActive,
                    selected && !active && styles.navTreeRowSelected
                )}
                onClick={handleRowClick}
                onDoubleClick={handleRowDoubleClick}
                onContextMenu={event => {
                    event.preventDefault();
                    event.stopPropagation();
                    if (!isWorkspace) onContextMenu(node, event);
                }}
            >
                {canExpand ? (
                    <button
                        aria-expanded={isExpanded ? 'true' : 'false'}
                        aria-label={isExpanded ? skyT("折叠") : skyT("展开")}
                        className={styles.navTreeToggle}
                        onClick={handleToggle}
                        onDoubleClick={handleToggleDoubleClick}
                        type="button"
                    >
                        {isExpanded ? (
                            <ChevronDown
                                size={13}
                                strokeWidth={2}
                                aria-hidden
                            />
                        ) : (
                            <ChevronRight
                                size={13}
                                strokeWidth={2}
                                aria-hidden
                            />
                        )}
                    </button>
                ) : (
                    isWorkspace ? null : <span className={styles.navTreeToggleSpacer} />
                )}
                <button
                    className={styles.navTreeLabel}
                    title={isFolder || isProject || isWorkspace ?
                        skyT("{p0}（单击打开，双击展开/折叠）", {p0: node.name}) :
                        skyT("{p0}（双击打开）", {p0: node.name})}
                    type="button"
                >
                    <NodeIcon node={node} />
                    <span className={styles.navTreeName}>{node.name}</span>
                    {isProject && node.project && node.project.dirty ? (
                        <span
                            className={styles.navTreeDirty}
                            title={skyT("有未保存的改动")}
                        />
                    ) : null}
                </button>
            </div>
            {isExpanded && children.length > 0 ? (
                <div className={styles.navTreeChildren}>
                    {children.map(child => (
                        <NavTreeItem
                            key={child.id}
                            node={child}
                            active={
                                child.kind === 'workspace' ?
                                    isWorkspace :
                                    (child.kind === 'project' ?
                                        (child.project.id === activeProjectId &&
                                            currentFolderId === '/') :
                                        (child.kind === 'folder' ?
                                            (child.id === currentFolderId) :
                                            false))
                            }
                            selected={selectedTreeId === child.id}
                            selectedTreeId={selectedTreeId}
                            expandedIds={expandedIds}
                            currentFolderId={currentFolderId}
                            onToggle={onToggle}
                            onSelect={onSelect}
                            onOpen={onOpen}
                            onOpenWorkspace={onOpenWorkspace}
                            onContextMenu={onContextMenu}
                            activeProjectId={activeProjectId}
                            getSortState={getSortState}
                        />
                    ))}
                </div>
            ) : null}
        </React.Fragment>
    );
};

NavTreeItem.propTypes = {
    node: PropTypes.object.isRequired,
    active: PropTypes.bool,
    selected: PropTypes.bool,
    selectedTreeId: PropTypes.string,
    expandedIds: PropTypes.array.isRequired,
    currentFolderId: PropTypes.string,
    onToggle: PropTypes.func.isRequired,
    onSelect: PropTypes.func.isRequired,
    onOpen: PropTypes.func.isRequired,
    onOpenWorkspace: PropTypes.func,
    onContextMenu: PropTypes.func.isRequired,
    activeProjectId: PropTypes.string,
    getSortState: PropTypes.func
};

NavTreeItem.defaultProps = {
    active: false,
    selected: false,
    selectedTreeId: null,
    currentFolderId: '',
    onOpenWorkspace: null,
    activeProjectId: null,
    getSortState: () => DEFAULT_SORT_STATE
};

// 鼠标点击也会让带 tabIndex 的行获得焦点，因此选中动作只放在 click 里；
// 避免 Ctrl/Shift 点击时 focus 先把多选清成单选。
const ToolbarButton = ({label, disabled, onClick, children}) => (
    <button
        className={styles.toolbarButton}
        onClick={onClick}
        disabled={disabled}
        title={label}
        aria-label={label}
        type="button"
    >
        {children}
    </button>
);

ToolbarButton.propTypes = {
    label: PropTypes.string.isRequired,
    disabled: PropTypes.bool,
    onClick: PropTypes.func.isRequired,
    children: PropTypes.node.isRequired
};

ToolbarButton.defaultProps = {
    disabled: false
};

const SortIndicator = ({sortKey, sortState}) => {
    if (!sortState || sortState.key !== sortKey) return null;
    const Icon = sortState.direction === 'desc' ? ArrowDown : ArrowUp;
    return (
        <Icon
            aria-hidden
            className={styles.sortArrow}
            size={11}
            strokeWidth={2}
        />
    );
};

SortIndicator.propTypes = {
    sortKey: PropTypes.string.isRequired,
    sortState: PropTypes.object
};

SortIndicator.defaultProps = {
    sortState: null
};

const ProjectFsExplorer = ({
    root,
    currentFolderId,
    selectedId,
    selectedIds,
    focusedId,
    query,
    canBack,
    canForward,
    canUp,
    openProjects,
    activeProjectId,
    projectsBusy,
    onActivateProject,
    onBack,
    onForward,
    onUp,
    onRefresh,
    onNavigate,
    onQueryChange,
    onSelect,
    onBlankClick,
    onKeyboardNavigate,
    onOpen,
    onDragStartFile,
    onContextMenu,
    onBlankContextMenu,
    onNavigatePath,
    onNotice,
    notice,
    sortState,
    onSortChange,
    getSortState,
    activeSection,
    onSectionChange,
    vm
}) => {
    const currentSection = activeSection || 'files';
    const isBackpackSection = currentSection === 'backpack';
    const isTrashSection = currentSection === 'trash';
    const isFilesSection = !isBackpackSection && !isTrashSection;
    const currentSort = normalizeSortState(sortState);
    const hasOpenProjects = (openProjects || []).length > 0;
    const isWorkspace = isFilesSection && currentFolderId === WORKSPACE_ID;

    // 文件管理器内嵌「背包」「回收站」分类的数量徽标与刷新信号
    const [backpackCount, setBackpackCount] = React.useState(
        () => (getBackpackState().contents || []).length
    );
    const [trashCount, setTrashCount] = React.useState(
        () => (getProjectTrashItems() || []).length
    );
    const [sectionRefreshToken, setSectionRefreshToken] = React.useState(0);
    React.useEffect(() => {
        const syncBackpackCount = () => {
            setBackpackCount((getBackpackState().contents || []).length);
        };
        syncBackpackCount();
        return subscribeBackpack(syncBackpackCount);
    }, []);
    React.useEffect(() => {
        const syncTrashCount = () => {
            setTrashCount((getProjectTrashItems() || []).length);
        };
        syncTrashCount();
        return subscribeProjectTrash(syncTrashCount);
    }, []);
    const [expandedTreeIds, setExpandedTreeIds] = React.useState(() => {
        const ids = [WORKSPACE_ID];
        if (activeProjectId) ids.push(getProjectTreeId(activeProjectId));
        return ids;
    });
    // 左侧树自己的选中项：单击只改变这一项，不触发目录切换。
    // 当前目录变化（地址栏、前进后退、右键打开）后自动跟随到新位置。
    const [treeSelectedId, setTreeSelectedId] = React.useState(currentFolderId);
    // 从左侧树点击文件夹打开右侧时，不要反过来把左侧路径自动展开。
    // 记录一个目标 id，让下面「同步展开当前路径」的 effect 跳过这一次。
    const treeOpenedFolderRef = React.useRef(null);
    React.useEffect(() => {
        setTreeSelectedId(currentFolderId);
    }, [currentFolderId]);
    const [editingPath, setEditingPath] = React.useState(false);
    const [pathDraft, setPathDraft] = React.useState('');
    const [addressMenu, setAddressMenu] = React.useState(null);
    const pathInputRef = React.useRef(null);
    const fileListRef = React.useRef(null);
    const workspaceGridRef = React.useRef(null);

    // 只展开当前项目；切换项目时收掉旧项目的分支，避免一个打开的项目
    // 保留着指向另一份文件树的过期子节点。
    React.useEffect(() => {
        setExpandedTreeIds(prev => {
            const next = prev.filter(id => String(id).indexOf(PROJECT_TREE_PREFIX) !== 0);
            if (activeProjectId) next.push(getProjectTreeId(activeProjectId));
            if (next.length === prev.length && next.every((id, index) => id === prev[index])) {
                return prev;
            }
            return next;
        });
    }, [activeProjectId]);

    // 地址栏/文件列表进入某个子目录时，左侧树同步展开它的祖先路径，
    // 让「分支式路径」始终能看出当前文件在哪一支。
    // 例外：从左侧树点击文件夹只负责在右侧打开，不应反过来展开左树。
    React.useEffect(() => {
        if (!isFilesSection || isWorkspace || !hasOpenProjects) {
            treeOpenedFolderRef.current = null;
            return;
        }
        if (treeOpenedFolderRef.current === currentFolderId) {
            return;
        }
        treeOpenedFolderRef.current = null;
        const trail = findPath(root, currentFolderId);
        const required = [];
        if (activeProjectId) required.push(getProjectTreeId(activeProjectId));
        trail.forEach(node => required.push(node.id));
        if (required.length === 0) return;
        setExpandedTreeIds(prev => {
            const next = prev.slice();
            let changed = false;
            required.forEach(id => {
                if (next.indexOf(id) === -1) {
                    next.push(id);
                    changed = true;
                }
            });
            return changed ? next : prev;
        });
    }, [isFilesSection, isWorkspace, hasOpenProjects, activeProjectId, currentFolderId, root]);

    const currentFolder = isWorkspace ? WORKSPACE_NODE : (findNode(root, currentFolderId) || root);
    const path = isWorkspace ?
        [WORKSPACE_NODE] :
        [WORKSPACE_NODE].concat(findPath(root, currentFolder.id));
    const baseBreadcrumbs = path.length > 0 ? path : [WORKSPACE_NODE, root];
    // 地址栏输入值使用稳定的英文根名 workspace，资源路径则显示界面里的中文名；
    // 与示例「workspace/作品1/角色1.sprite3/」保持一致，也便于从任何页面复制。
    const baseAddressPath = (() => {
        const names = baseBreadcrumbs.slice(1).map(node => node.name);
        return names.length > 0 ? `workspace/${names.join('/')}/` : 'workspace/';
    })();
    const sectionBreadcrumbs = isBackpackSection ?
        [{id: '__section_backpack__', name: skyT("背包"), kind: 'section'}] :
        (isTrashSection ?
            [{id: '__section_trash__', name: skyT("回收站"), kind: 'section'}] :
            null);
    const breadcrumbs = sectionBreadcrumbs || baseBreadcrumbs;
    const addressPath = sectionBreadcrumbs ?
        (isBackpackSection ? 'backpack/' : 'trash/') :
        baseAddressPath;
    const sectionRefresh = () => {
        setSectionRefreshToken(token => token + 1);
    };
    const allEntries = sortNodes(currentFolder.children, currentSort);
    const normalizedQuery = (query || '').trim().toLowerCase();
    const entries = normalizedQuery ?
        allEntries.filter(node => node.name.toLowerCase().indexOf(normalizedQuery) !== -1) :
        allEntries;
    const activeSelectionIds = selectedIds || (selectedId ? [selectedId] : []);

    // 方向键/Shift 连选后把焦点项滚进可视区，避免选中项跑到列表外。
    React.useEffect(() => {
        if (!focusedId) return;
        const container = isWorkspace ? workspaceGridRef.current : fileListRef.current;
        if (!container) return;
        const items = container.querySelectorAll('[data-fs-node-id]');
        for (let i = 0; i < items.length; i += 1) {
            if (items[i].getAttribute('data-fs-node-id') === focusedId) {
                items[i].scrollIntoView({block: 'nearest'});
                break;
            }
        }
    }, [focusedId, currentFolderId, isWorkspace]);

    const focusActiveContent = React.useCallback(() => {
        const container = isWorkspace ? workspaceGridRef.current : fileListRef.current;
        if (container && typeof container.focus === 'function') {
            container.focus({preventScroll: true});
        }
    }, [isWorkspace]);

    // 单击内容区空白：先由窗口层清空选择并保留焦点项，再把 DOM 焦点
    // 交给列表容器，这样紧接着按方向键就能继续从焦点项移动。
    const handleContentClick = event => {
        if (!isFilesSection) return;
        const target = event.target;
        if (!target || typeof target.closest !== 'function') return;
        if (target.closest('[role="option"]')) return;
        if (target.closest('[role="row"]')) return;
        if (target.closest('button, input, textarea, select, a, label')) return;
        if (onBlankClick) onBlankClick();
        focusActiveContent();
    };

    // 右侧内容区方向键：无 Shift 移动单选，按住 Shift 从锚点扩展到目标。
    // 上下左右在当前单列列表中顺序移动；输入框/按钮内的方向键不拦截。
    const handleSortClick = key => {
        if (!onSortChange) return;
        const sameKey = currentSort.key === key;
        onSortChange({
            key,
            direction: sameKey && currentSort.direction === 'asc' ? 'desc' : 'asc'
        });
    };
    const sortAriaLabel = key => {
        const labels = {name: skyT("名称"), type: skyT("类型"), size: skyT("大小")};
        const descending = currentSort.key === key && currentSort.direction === 'desc';
        return skyT("按{p0}{p1}排列", {p0: labels[key], p1: descending ? skyT("降序") : skyT("升序")});
    };

    // 工作区：保持打开顺序（旧项目在前、新打开的项目排在后面），
    // 不再把当前项目置顶，也不再按名称重排——切标签不会让卡片跳位置。
    const workspaceProjects = (openProjects || [])
        .filter(project => !normalizedQuery ||
            (project.title || '').toLowerCase().indexOf(normalizedQuery) !== -1);
    const selectedProject = isWorkspace ?
        (openProjects || []).find(project => project.id === selectedId) || null :
        null;

    const handleContentKeyDown = event => {
        if (!isFilesSection) return;
        const key = event.key;
        if (key !== 'ArrowDown' && key !== 'ArrowUp' &&
            key !== 'ArrowLeft' && key !== 'ArrowRight') return;
        const target = event.target;
        if (target && typeof target.closest === 'function' &&
            target.closest('button, input, textarea, select, a, [contenteditable="true"]')) {
            return;
        }
        if (!onKeyboardNavigate) return;
        const orderedIds = isWorkspace ?
            workspaceProjects.map(project => project.id) :
            entries.map(node => node.id);
        if (orderedIds.length === 0) return;
        event.preventDefault();
        event.stopPropagation();
        focusActiveContent();
        onKeyboardNavigate(key, event.shiftKey, orderedIds);
    };

    // 左侧导航树：工作区 → 所有已打开项目 → 当前项目的真实文件树。
    // 非活动项目只保留项目节点，展开时先切到该项目，根树刷新后再挂上子节点。
    const projectTreeNodes = workspaceProjects.map(project => ({
        id: getProjectTreeId(project.id),
        name: project.title,
        kind: 'project',
        project,
        children: project.id === activeProjectId && root ?
            sortNodes(root.children, getSortState('/')) :
            []
    }));
    const workspaceTreeNode = Object.assign({}, WORKSPACE_NODE, {
        children: projectTreeNodes
    });

    const handleTreeToggle = id => {
        // 手动展开/折叠后，允许后续按当前路径同步展开。
        treeOpenedFolderRef.current = null;
        setExpandedTreeIds(prev => (
            prev.indexOf(id) === -1 ?
                prev.concat(id) :
                prev.filter(item => item !== id)
        ));
    };

    // 左侧树节点单击：文件夹/项目直接打开右侧；工作区只选中。
    // 记录目标路径，避免打开右侧后自动展开左树（箭头和双击才负责展开）。
    const handleTreeOpen = node => {
        if (!node) return;
        if (!isFilesSection && onSectionChange) {
            onSectionChange('files');
        }
        if (node.kind === 'folder') {
            treeOpenedFolderRef.current = node.id;
        } else if (node.kind === 'project') {
            treeOpenedFolderRef.current = '/';
        }
        if (onOpen) onOpen(node);
    };

    const handleWorkspaceOpen = () => {
        if (isFilesSection) return;
        if (onSectionChange) onSectionChange('files');
        if (onNavigate) onNavigate(WORKSPACE_ID);
    };

    // 双击左侧树节点由 NavTreeItem 自己切换展开 / 折叠；
    // 文件夹仍会通过单击事件打开右侧内容页。

    const statusText = notice || (
        isWorkspace ?
            skyT("{p0} 个打开的项目", {p0: workspaceProjects.length}) :
            (normalizedQuery ? skyT("{p0} 个匹配项", {p0: entries.length}) : skyT("{p0} 个项目", {p0: entries.length}))
    );
    const selectionText = isWorkspace ?
        (activeSelectionIds.length > 1 ?
            skyT("已选择 {p0} 个项目", {p0: activeSelectionIds.length}) :
            (selectedProject ?
                skyT("已选择「{p0}」", {p0: selectedProject.title}) :
                (hasOpenProjects ?
                    skyT("单击文件夹在右侧打开；双击展开/折叠；右键项目可切换") :
                    skyT("新建或打开项目后会显示在这里")))) :
        (activeSelectionIds.length > 1 ?
            skyT("已选择 {p0} 项", {p0: activeSelectionIds.length}) :
            (activeSelectionIds.length === 1 ?
                skyT("已选择 1 项") :
                skyT("双击图片/代码预览，右键图片可编辑 / SVG·JS 可编辑代码")));
    const emptyTitle = normalizedQuery ? skyT("没有匹配项") : skyT("此文件夹为空");
    const emptyHint = normalizedQuery ? skyT("换一个关键词再试试。") : skyT("这里还没有资源。");
    const currentSize = !isWorkspace && currentFolder ? formatSize(currentFolder.size) : '';

    const beginPathEdit = () => {
        setPathDraft(addressPath);
        setEditingPath(true);
    };

    const cancelPathEdit = () => {
        setEditingPath(false);
        setPathDraft('');
    };

    const handleAddressBarClick = event => {
        if (editingPath || !isFilesSection) return;
        const target = event.target;
        if (target && typeof target.closest === 'function' && target.closest('button')) return;
        beginPathEdit();
    };

    const handleAddressContextMenu = event => {
        event.preventDefault();
        event.stopPropagation();
        if (!isFilesSection) return;
        setAddressMenu({x: event.clientX, y: event.clientY});
    };

    const handleAddressMenuClose = React.useCallback(() => {
        setAddressMenu(null);
    }, []);

    // 右键内容区空白处（不是某一行/某张卡片）：交给窗口层弹「当前文件夹」菜单。
    const handleContentContextMenu = event => {
        if (!isFilesSection) return;
        const target = event.target;
        if (target && typeof target.closest === 'function' && target.closest('[role="option"]')) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        if (onBlankContextMenu) onBlankContextMenu(event);
    };

    const handleCopyAddressPath = React.useCallback(async () => {
        try {
            await copyText(addressPath);
            onNotice(skyT("已复制文件路径"));
        } catch (error) {
            onNotice(skyT("复制失败：{p0}", {p0: error && error.message ? error.message : skyT("无法写入剪贴板")}));
        }
    }, [addressPath, onNotice]);

    const handlePasteAddressPath = React.useCallback(async () => {
        try {
            const clipboardText = await readText();
            const value = String(clipboardText || '').trim();
            if (!value) {
                onNotice(skyT("剪贴板中没有文件路径"));
                return;
            }
            if (editingPath) {
                setEditingPath(false);
                setPathDraft('');
            }
            onNavigatePath(value);
        } catch (error) {
            onNotice(skyT("读取剪贴板失败：{p0}", {p0: error && error.message ? error.message : skyT("请允许剪贴板权限")}));
        }
    }, [editingPath, onNavigatePath, onNotice]);

    // 进入编辑态后选中完整路径，用户可以直接输入新地址，也可以再次点击
    // 路径内部把光标放到要修改的位置。
    React.useEffect(() => {
        if (!isFilesSection && editingPath) {
            setEditingPath(false);
            setPathDraft('');
            setAddressMenu(null);
        }
    }, [isFilesSection, editingPath]);

    React.useEffect(() => {
        if (!editingPath) return;
        const input = pathInputRef.current;
        if (!input) return;
        input.focus();
        input.select();
    }, [editingPath]);

    // 退出编辑态时输入框只是淡出，DOM 仍然保留；必须主动失焦，
    // 否则它虽然不可见，仍会接收键盘输入。
    React.useEffect(() => {
        if (editingPath) return;
        const input = pathInputRef.current;
        if (input && document.activeElement === input) input.blur();
    }, [editingPath]);

    const handlePathKeyDown = event => {
        if (event.key === 'Enter') {
            event.preventDefault();
            event.stopPropagation();
            const value = pathDraft;
            setEditingPath(false);
            onNavigatePath(value);
            return;
        }
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            cancelPathEdit();
        }
    };

    return (
        <>
            <div className={styles.toolbar}>
                <div className={styles.navButtons}>
                    <ToolbarButton
                        label={skyT("后退")}
                        onClick={onBack}
                        disabled={!isFilesSection || !canBack}
                    >
                        <ArrowLeft
                            size={16}
                            strokeWidth={1.9}
                            aria-hidden
                        />
                    </ToolbarButton>
                    <ToolbarButton
                        label={skyT("前进")}
                        onClick={onForward}
                        disabled={!isFilesSection || !canForward}
                    >
                        <ArrowRight
                            size={16}
                            strokeWidth={1.9}
                            aria-hidden
                        />
                    </ToolbarButton>
                    <ToolbarButton
                        label={skyT("上一级")}
                        onClick={onUp}
                        disabled={!isFilesSection || !canUp}
                    >
                        <ArrowUp
                            size={16}
                            strokeWidth={1.9}
                            aria-hidden
                        />
                    </ToolbarButton>
                    <ToolbarButton
                        label={skyT("刷新")}
                        onClick={() => {
                            if (isFilesSection) {
                                onRefresh();
                            } else {
                                sectionRefresh();
                            }
                        }}
                    >
                        <RefreshCw
                            size={15}
                            strokeWidth={2}
                            aria-hidden
                        />
                    </ToolbarButton>
                </div>
                <div
                    className={styles.addressBar}
                    onClick={handleAddressBarClick}
                    onContextMenu={handleAddressContextMenu}
                    title={isFilesSection ?
                        skyT("单击编辑路径，右键复制或粘贴文件路径") :
                        breadcrumbs[0].name}
                >
                    {isBackpackSection ? (
                        <BackpackGlyph
                            className={styles.addressIcon}
                            size={16}
                            strokeWidth={1.9}
                            aria-hidden
                        />
                    ) : isTrashSection ? (
                        <Trash2
                            className={styles.addressIcon}
                            size={16}
                            strokeWidth={1.9}
                            aria-hidden
                        />
                    ) : isWorkspace ? (
                        <Monitor
                            className={styles.addressIcon}
                            size={16}
                            strokeWidth={1.9}
                            aria-hidden
                        />
                    ) : (
                        <Folder
                            className={styles.addressIcon}
                            size={16}
                            strokeWidth={1.9}
                            aria-hidden
                        />
                    )}
                    <div className={styles.addressEditor}>
                        <div
                            className={classNames(styles.breadcrumbs, {
                                [styles.breadcrumbsHidden]: editingPath
                            })}
                            aria-hidden={editingPath ? 'true' : undefined}
                        >
                            {breadcrumbs.map((node, index) => (
                                <React.Fragment key={node.id}>
                                    {index > 0 ? (
                                        <ChevronRight
                                            className={styles.breadcrumbSeparator}
                                            size={12}
                                            strokeWidth={2}
                                            aria-hidden
                                        />
                                    ) : null}
                                    <button
                                        className={classNames(
                                            styles.breadcrumb,
                                            index === breadcrumbs.length - 1 && styles.breadcrumbCurrent
                                        )}
                                        onClick={() => {
                                            if (isFilesSection) onNavigate(node.id);
                                        }}
                                        tabIndex={editingPath ? -1 : undefined}
                                        title={node.name}
                                        type="button"
                                    >
                                        {node.name}
                                    </button>
                                </React.Fragment>
                            ))}
                        </div>
                        <input
                            ref={pathInputRef}
                            className={classNames(styles.addressInput, {
                                [styles.addressInputVisible]: editingPath
                            })}
                            value={pathDraft}
                            onChange={event => setPathDraft(event.target.value)}
                            onKeyDown={handlePathKeyDown}
                            onBlur={cancelPathEdit}
                            onClick={event => event.stopPropagation()}
                            aria-label={skyT("文件路径")}
                            aria-hidden={editingPath ? undefined : 'true'}
                            tabIndex={editingPath ? 0 : -1}
                            title={skyT("输入路径后按 Enter 打开，按 Esc 取消")}
                            spellCheck={false}
                            autoComplete="off"
                        />
                    </div>
                </div>
                <label className={styles.searchBox}>
                    <Search
                        size={14}
                        strokeWidth={2}
                        aria-hidden
                    />
                    <input
                        className={styles.searchInput}
                        value={query}
                        onChange={event => onQueryChange(event.target.value)}
                        placeholder={isBackpackSection ?
                            skyT("搜索背包") :
                            (isTrashSection ? skyT("搜索回收站") : (isWorkspace ? skyT("搜索项目") : skyT("搜索")))}
                        aria-label={isBackpackSection ?
                            skyT("搜索背包") :
                            (isTrashSection ? skyT("搜索回收站") : (isWorkspace ? skyT("搜索打开的项目") : skyT("搜索当前文件夹")))}
                        spellCheck={false}
                    />
                </label>
            </div>
            <div className={styles.explorerMain}>
                <aside
                    className={styles.navPane}
                    aria-label={skyT("导航窗格")}
                >
                    <div
                        className={styles.navTree}
                        role="tree"
                        aria-label={skyT("文件管理器分类与工作区项目")}
                    >
                        <button
                            aria-current={isBackpackSection ? 'page' : undefined}
                            className={classNames(
                                styles.navShortcut,
                                isBackpackSection && styles.navShortcutActive
                            )}
                            data-fs-nav="backpack"
                            onClick={() => onSectionChange && onSectionChange('backpack')}
                            role="treeitem"
                            title={skyT("背包")}
                            type="button"
                        >
                            <span className={styles.navShortcutIcon}>
                                <BackpackGlyph
                                    size={15}
                                    strokeWidth={1.9}
                                    aria-hidden
                                />
                            </span>
                            <span className={styles.navTreeName}>{skyT("背包")}</span>
                            <span className={styles.navShortcutCount}>{backpackCount}</span>
                        </button>
                        <button
                            aria-current={isTrashSection ? 'page' : undefined}
                            className={classNames(
                                styles.navShortcut,
                                isTrashSection && styles.navShortcutActive
                            )}
                            data-fs-nav="trash"
                            onClick={() => onSectionChange && onSectionChange('trash')}
                            role="treeitem"
                            title={skyT("回收站")}
                            type="button"
                        >
                            <span className={styles.navShortcutIcon}>
                                <Trash2
                                    size={15}
                                    strokeWidth={1.9}
                                    aria-hidden
                                />
                            </span>
                            <span className={styles.navTreeName}>{skyT("回收站")}</span>
                            <span className={styles.navShortcutCount}>{trashCount}</span>
                        </button>
                        <div
                            className={styles.navShortcutDivider}
                            role="separator"
                        />
                        <NavTreeItem
                            node={workspaceTreeNode}
                            active={isWorkspace}
                            selected={treeSelectedId === workspaceTreeNode.id}
                            selectedTreeId={treeSelectedId}
                            expandedIds={expandedTreeIds}
                            currentFolderId={currentFolderId}
                            onToggle={handleTreeToggle}
                            onSelect={setTreeSelectedId}
                            onOpen={handleTreeOpen}
                            onOpenWorkspace={handleWorkspaceOpen}
                            onContextMenu={onContextMenu}
                            activeProjectId={activeProjectId}
                            getSortState={getSortState}
                        />
                    </div>
                </aside>
                <section
                    className={styles.contentPane}
                    aria-label={isBackpackSection ?
                        skyT("背包") :
                        (isTrashSection ? skyT("回收站") :
                            (isWorkspace ? skyT("打开的项目") : skyT("文件列表")))}
                    onClick={handleContentClick}
                    onContextMenu={handleContentContextMenu}
                    onKeyDown={handleContentKeyDown}
                >
                    {isBackpackSection ? (
                        <ProjectFsBackpackPane
                            query={query}
                            refreshToken={sectionRefreshToken}
                        />
                    ) : isTrashSection ? (
                        <ProjectFsTrashPane
                            query={query}
                            refreshToken={sectionRefreshToken}
                            vm={vm}
                        />
                    ) : isWorkspace ? (
                        <div className={styles.workspacePane}>
                            <div className={styles.workspaceIntro}>
                                <span className={styles.workspaceIntroIcon}>
                                    <Monitor
                                        size={22}
                                        strokeWidth={1.7}
                                        aria-hidden
                                    />
                                </span>
                                <div className={styles.workspaceIntroText}>
                                    <div className={styles.workspaceTitle}>{skyT("工作区")}</div>
                                    <div className={styles.workspaceSubtitle}>
                                        {skyT("此电脑 · 当前编辑器打开的项目")}
                                    </div>
                                </div>
                                <span className={styles.workspaceCount}>
                                    {skyT("{p0} 个项目", {p0: workspaceProjects.length})}
                                </span>
                            </div>
                            {workspaceProjects.length > 0 ? (
                                <div
                                    className={styles.workspaceGrid}
                                    role="listbox"
                                    aria-label={skyT("当前打开的项目")}
                                    aria-multiselectable="true"
                                    ref={workspaceGridRef}
                                    tabIndex={0}
                                >
                                    {workspaceProjects.map(project => {
                                        const active = project.id === activeProjectId;
                                        const selected = activeSelectionIds.indexOf(project.id) !== -1;
                                        return (
                                            <div
                                                key={project.id}
                                                className={classNames(
                                                    styles.projectCard,
                                                    active && styles.projectCardActive,
                                                    selected && styles.projectCardSelected,
                                                    !selected && focusedId === project.id && styles.projectCardFocused
                                                )}
                                                role="option"
                                                aria-selected={selected ? 'true' : 'false'}
                                                tabIndex={-1}
                                                data-fs-node-id={project.id}
                                                onClick={event => {
                                                    focusActiveContent();
                                                    onSelect(
                                                        project.id,
                                                        event,
                                                        workspaceProjects.map(item => item.id)
                                                    );
                                                }}
                                                onContextMenu={event => {
                                                    event.preventDefault();
                                                    event.stopPropagation();
                                                    onContextMenu({
                                                        id: project.id,
                                                        name: project.title,
                                                        kind: 'project',
                                                        project
                                                    }, event);
                                                }}
                                                onDoubleClick={() => {
                                                    // 双击不再切换项目；只有当前项目的卡片
                                                    // 可以双击进入文件根。切换项目走右键菜单。
                                                    if (active) onActivateProject(project);
                                                }}
                                                onKeyDown={event => {
                                                    if (event.key !== 'Enter' && event.key !== ' ') return;
                                                    event.preventDefault();
                                                    onActivateProject(project);
                                                }}
                                                title={active ?
                                                    skyT("{p0}（双击进入文件）", {p0: project.title}) :
                                                    skyT("{p0}（右键选择「在编辑器中打开」）", {p0: project.title})}
                                            >
                                                <span className={styles.projectCardIcon}>
                                                    <Folder
                                                        size={30}
                                                        strokeWidth={1.5}
                                                        aria-hidden
                                                    />
                                                    {project.dirty ? (
                                                        <span
                                                            className={styles.projectDirtyDot}
                                                            title={skyT("有未保存的改动")}
                                                        />
                                                    ) : null}
                                                </span>
                                                <span className={styles.projectCardBody}>
                                                    <span className={styles.projectCardName}>
                                                        {project.title}
                                                    </span>
                                                    <span className={styles.projectCardMeta}>
                                                        {active ? skyT("当前项目") : skyT("已打开")}
                                                    </span>
                                                </span>
                                                {active ? (
                                                    <span className={styles.projectActiveBadge}>
                                                        <Check
                                                            size={11}
                                                            strokeWidth={2.4}
                                                            aria-hidden
                                                        />
                                                        {skyT("当前")}
                                                    </span>
                                                ) : null}
                                                {active && projectsBusy ? (
                                                    <span className={styles.projectBusyDot} />
                                                ) : null}
                                            </div>
                                        );
                                    })}
                                </div>
                            ) : (
                                <div className={styles.emptyList}>
                                    {normalizedQuery ? (
                                        <Search
                                            size={30}
                                            strokeWidth={1.4}
                                            aria-hidden
                                        />
                                    ) : (
                                        <LayoutGrid
                                            size={30}
                                            strokeWidth={1.4}
                                            aria-hidden
                                        />
                                    )}
                                    <div className={styles.emptyListTitle}>
                                        {normalizedQuery ? skyT("没有匹配的项目") : skyT("还没有打开的项目")}
                                    </div>
                                    <div className={styles.emptyListHint}>
                                        {normalizedQuery ?
                                            skyT("换一个项目名再试试。") :
                                            skyT("在顶部标签栏新建或打开项目后，会显示在这里。")}
                                    </div>
                                </div>
                            )}
                        </div>
                    ) : (
                        <>
                            <div
                                className={styles.columnHeader}
                                role="row"
                            >
                                <button
                                    aria-label={sortAriaLabel('name')}
                                    className={styles.sortHeaderButton}
                                    onClick={() => handleSortClick('name')}
                                    title={skyT("点击切换名称升序 / 降序")}
                                    type="button"
                                >
                                    {skyT("名称")}
                                    <SortIndicator
                                        sortKey="name"
                                        sortState={currentSort}
                                    />
                                </button>
                                <span className={styles.typeColumn}>
                                    <button
                                        aria-label={sortAriaLabel('type')}
                                        className={styles.sortHeaderButton}
                                        onClick={() => handleSortClick('type')}
                                        title={skyT("点击切换类型升序 / 降序")}
                                        type="button"
                                    >
                                        {skyT("类型")}
                                        <SortIndicator
                                            sortKey="type"
                                            sortState={currentSort}
                                        />
                                    </button>
                                </span>
                                <span className={styles.sizeColumn}>
                                    <button
                                        aria-label={sortAriaLabel('size')}
                                        className={classNames(
                                            styles.sortHeaderButton,
                                            styles.sortHeaderButtonRight
                                        )}
                                        onClick={() => handleSortClick('size')}
                                        title={skyT("点击切换大小升序 / 降序")}
                                        type="button"
                                    >
                                        {skyT("大小")}
                                        <SortIndicator
                                            sortKey="size"
                                            sortState={currentSort}
                                        />
                                    </button>
                                </span>
                            </div>
                            <div
                                className={styles.fileList}
                                role="listbox"
                                aria-label={currentFolder.name}
                                aria-multiselectable="true"
                                ref={fileListRef}
                                tabIndex={0}
                            >
                                {entries.length > 0 ? entries.map(node => (
                                    <div
                                        key={node.id}
                                        className={classNames(
                                            styles.fileRow,
                                            activeSelectionIds.indexOf(node.id) !== -1 && styles.fileRowSelected,
                                            activeSelectionIds.indexOf(node.id) === -1 &&
                                                focusedId === node.id && styles.fileRowFocused
                                        )}
                                        role="option"
                                        aria-selected={activeSelectionIds.indexOf(node.id) === -1 ? 'false' : 'true'}
                                        tabIndex={-1}
                                        data-fs-node-id={node.id}
                                        onClick={event => {
                                            focusActiveContent();
                                            onSelect(
                                                node.id,
                                                event,
                                                entries.map(item => item.id)
                                            );
                                        }}
                                        onDoubleClick={() => onOpen(node)}
                                        draggable={node.kind === 'file' && !!node.payload}
                                        onDragStart={event => {
                                            if (onDragStartFile) onDragStartFile(node, event);
                                        }}
                                        onContextMenu={event => {
                                            event.preventDefault();
                                            event.stopPropagation();
                                            onContextMenu(node, event);
                                        }}
                                        onKeyDown={event => {
                                            if (event.key !== 'Enter' && event.key !== ' ') return;
                                            event.preventDefault();
                                            onOpen(node);
                                        }}
                                        title={node.kind === 'folder' ?
                                            node.name :
                                            (isImageFile(node) ?
                                                skyT("{p0}（双击预览图片）", {p0: node.name}) :
                                                (isCodeFile(node) ?
                                                    skyT("{p0}（双击预览代码）", {p0: node.name}) :
                                                    (isModelFile(node) ?
                                                        skyT("{p0}（双击编辑模型）", {p0: node.name}) :
                                                        skyT("{p0}（双击下载）", {p0: node.name}))))}
                                    >
                                        <span className={styles.nameCell}>
                                            <NodeIcon node={node} />
                                            <span className={styles.fileName}>{node.name}</span>
                                        </span>
                                        <span className={classNames(styles.typeCell, styles.typeColumn)}>
                                            {getTypeLabel(node)}
                                        </span>
                                        <span className={classNames(styles.fileSize, styles.sizeColumn)}>
                                            {node.kind === 'folder' ? '' : formatSize(node.size)}
                                        </span>
                                    </div>
                                )) : (
                                    <div className={styles.emptyList}>
                                        <FolderOpen
                                            size={32}
                                            strokeWidth={1.4}
                                            aria-hidden
                                        />
                                        <div className={styles.emptyListTitle}>{emptyTitle}</div>
                                        <div className={styles.emptyListHint}>{emptyHint}</div>
                                    </div>
                                )}
                            </div>
                        </>
                    )}
                </section>
            </div>
            {isFilesSection ? (
                <div className={styles.statusBar}>
                    <span className={styles.statusText}>{statusText}</span>
                    <span className={styles.statusSelection}>{selectionText}</span>
                    <span className={styles.statusSize}>{currentSize}</span>
                </div>
            ) : null}
            {addressMenu ? (
                <AddressMenu
                    x={addressMenu.x}
                    y={addressMenu.y}
                    onClose={handleAddressMenuClose}
                    onCopy={handleCopyAddressPath}
                    onPaste={handlePasteAddressPath}
                />
            ) : null}
        </>
    );
};

ProjectFsExplorer.propTypes = {
    root: PropTypes.object.isRequired,
    currentFolderId: PropTypes.string.isRequired,
    selectedId: PropTypes.string,
    selectedIds: PropTypes.arrayOf(PropTypes.string),
    focusedId: PropTypes.string,
    query: PropTypes.string,
    canBack: PropTypes.bool,
    canForward: PropTypes.bool,
    canUp: PropTypes.bool,
    openProjects: PropTypes.arrayOf(PropTypes.shape({
        id: PropTypes.string.isRequired,
        title: PropTypes.string,
        dirty: PropTypes.bool
    })),
    activeProjectId: PropTypes.string,
    projectsBusy: PropTypes.bool,
    onActivateProject: PropTypes.func.isRequired,
    onBack: PropTypes.func.isRequired,
    onForward: PropTypes.func.isRequired,
    onUp: PropTypes.func.isRequired,
    onRefresh: PropTypes.func.isRequired,
    onQueryChange: PropTypes.func.isRequired,
    onSelect: PropTypes.func.isRequired,
    onBlankClick: PropTypes.func,
    onKeyboardNavigate: PropTypes.func,
    onOpen: PropTypes.func.isRequired,
    onDragStartFile: PropTypes.func,
    onContextMenu: PropTypes.func.isRequired,
    onBlankContextMenu: PropTypes.func,
    onNavigatePath: PropTypes.func,
    onNotice: PropTypes.func,
    onNavigate: PropTypes.func.isRequired,
    notice: PropTypes.string,
    sortState: PropTypes.shape({
        key: PropTypes.string,
        direction: PropTypes.string
    }),
    onSortChange: PropTypes.func,
    getSortState: PropTypes.func,
    activeSection: PropTypes.oneOf(['files', 'backpack', 'trash']),
    onSectionChange: PropTypes.func,
    vm: PropTypes.object
};

ProjectFsExplorer.defaultProps = {
    activeSection: 'files',
    onSectionChange: null,
    vm: null,
    selectedId: null,
    selectedIds: [],
    focusedId: null,
    query: '',
    onBlankClick: null,
    onKeyboardNavigate: null,
    canBack: false,
    canForward: false,
    canUp: false,
    openProjects: [],
    activeProjectId: null,
    projectsBusy: false,
    onBlankContextMenu: null,
    onDragStartFile: null,
    onNavigatePath: () => {},
    onNotice: () => {},
    notice: null,
    sortState: DEFAULT_SORT_STATE,
    onSortChange: null,
    getSortState: () => DEFAULT_SORT_STATE
};

export {WORKSPACE_ID, formatSize, isImageFile, isCodeFile, findNode, findPath, getTypeLabel};
export default ProjectFsExplorer;
