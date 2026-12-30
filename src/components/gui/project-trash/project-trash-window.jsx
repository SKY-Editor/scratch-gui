// SKYEditor：项目回收站窗口
// ---------------------------------------------------------------------------
// 入口：左侧竖向标签栏最下方（gui.jsx 的 sky-trash-tab）。
// 数据：lib/project-trash.js —— 按项目标签隔离，随标签页会话持久化。
// 能力：查看已删除的角色 / 图片（造型、背景）/ 音乐，单项恢复、彻底删除、
//       清空回收站。界面沿用文件管理器的中性灰阶资源管理器布局。
// ---------------------------------------------------------------------------
import classNames from 'classnames';
import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {createPortal} from 'react-dom';
import {
    ChevronRight,
    Image as ImageIcon,
    Layers,
    Music,
    RotateCcw,
    Search,
    Trash2,
    User
} from 'lucide-react';

import ThemedWindow from '../../tw-themed-window/themed-window.jsx';
import {
    clearProjectTrash,
    getProjectTrashItems,
    removeProjectTrashItem,
    restoreTrashItem,
    subscribeProjectTrash
} from '../../../lib/project-trash';
import styles from './project-trash.css';
import windowIcon from '../icon--sky-trash.svg';
import {t as skyT} from '../../../Theme/sky-editor/lib/i18n.js';

const WINDOW_WIDTH = 860;
const WINDOW_HEIGHT = 620;
const NOTICE_DURATION = 2600;

const FILTERS = [
    {id: 'all', label: '全部', icon: Layers},
    {id: 'sprite', label: '角色', icon: User},
    {id: 'costume', label: '图片', icon: ImageIcon},
    {id: 'sound', label: '音乐', icon: Music}
];

const formatSize = bytes => {
    if (!bytes && bytes !== 0) return '';
    const units = ['B', 'KB', 'MB', 'GB'];
    let value = Number(bytes);
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
        value /= 1024;
        unit += 1;
    }
    return `${unit === 0 ? value : value.toFixed(1)} ${units[unit]}`;
};

const formatWhen = timestamp => {
    if (!timestamp) return '';
    const diff = Math.max(0, Date.now() - timestamp);
    if (diff < 60 * 1000) return skyT("刚刚");
    if (diff < 60 * 60 * 1000) return skyT("{p0} 分钟前", {p0: Math.floor(diff / (60 * 1000))});
    if (diff < 24 * 60 * 60 * 1000) return skyT("{p0} 小时前", {p0: Math.floor(diff / (60 * 60 * 1000))});
    return new Date(timestamp).toLocaleDateString('zh-CN', {
        month: '2-digit',
        day: '2-digit'
    });
};

const formatFullWhen = timestamp => {
    if (!timestamp) return '';
    try {
        return new Date(timestamp).toLocaleString('zh-CN', {hour12: false});
    } catch (e) {
        return formatWhen(timestamp);
    }
};

const getTypeLabel = item => {
    if (item.type === 'sprite') return skyT("角色");
    if (item.type === 'sound') return skyT("音乐");
    return item.isStage ? skyT("背景") : skyT("图片");
};

const getSourceLabel = item => {
    if (item.type === 'sprite') return skyT("角色");
    if (item.isStage) return skyT("背景板");
    return item.targetName || skyT("角色");
};

const getItemTooltip = item => {
    const details = [
        getTypeLabel(item),
        skyT("来源：{p0}", {p0: getSourceLabel(item)}),
        formatFullWhen(item.createdAt),
        formatSize(item.size)
    ].filter(Boolean);
    return `${item.name}\n${details.join(' · ')}`;
};

const ProjectTrashWindow = ({vm, projectTitle, onClose}) => {
    const [items, setItems] = useState(() => getProjectTrashItems());
    const [activeFilter, setActiveFilter] = useState('all');
    const [query, setQuery] = useState('');
    const [selectedId, setSelectedId] = useState(null);
    const [busyId, setBusyId] = useState(null);
    const [confirmId, setConfirmId] = useState(null);
    const [confirmClear, setConfirmClear] = useState(false);
    const [notice, setNotice] = useState(null);

    useEffect(() => {
        setItems(getProjectTrashItems());
        return subscribeProjectTrash(() => {
            setItems(getProjectTrashItems());
        });
    }, []);

    useEffect(() => {
        if (!notice) return;
        const timer = setTimeout(() => setNotice(null), NOTICE_DURATION);
        return () => clearTimeout(timer);
    }, [notice]);

    useEffect(() => {
        if (selectedId && !items.some(item => item.id === selectedId)) {
            setSelectedId(null);
        }
        if (confirmId && !items.some(item => item.id === confirmId)) {
            setConfirmId(null);
        }
        if (confirmClear && items.length === 0) {
            setConfirmClear(false);
        }
    }, [items, selectedId, confirmId, confirmClear]);

    const counts = useMemo(() => {
        const result = {all: items.length, sprite: 0, costume: 0, sound: 0};
        items.forEach(item => {
            if (Object.prototype.hasOwnProperty.call(result, item.type)) result[item.type] += 1;
        });
        return result;
    }, [items]);

    const normalizedQuery = query.trim().toLowerCase();

    const visibleItems = useMemo(() => {
        let result = activeFilter === 'all' ?
            items :
            items.filter(item => item.type === activeFilter);
        if (normalizedQuery) {
            result = result.filter(item => (
                `${item.name || ''} ${getSourceLabel(item)} ${getTypeLabel(item)}`
                    .toLowerCase()
                    .includes(normalizedQuery)
            ));
        }
        return result;
    }, [items, activeFilter, normalizedQuery]);

    const totalSize = useMemo(() => (
        items.reduce((total, item) => total + (Number(item.size) || 0), 0)
    ), [items]);

    const selectedItem = useMemo(() => (
        items.find(item => item.id === selectedId) || null
    ), [items, selectedId]);

    const currentProjectTitle = projectTitle || skyT("未命名作品");
    const activeFilterInfo = FILTERS.find(filter => filter.id === activeFilter) || FILTERS[0];
    const showFilterCrumb = activeFilter !== 'all';

    const handleFilterChange = useCallback(filterId => {
        setActiveFilter(filterId);
        setSelectedId(null);
        setConfirmId(null);
    }, []);

    const handleQueryChange = useCallback(event => {
        setQuery(event.target.value);
        setSelectedId(null);
        setConfirmId(null);
    }, []);

    const handleBreadcrumbRoot = useCallback(() => {
        setActiveFilter('all');
        setQuery('');
        setSelectedId(null);
        setConfirmId(null);
    }, []);

    const handleRestore = useCallback(item => {
        if (busyId) return;
        setBusyId(item.id);
        setNotice(null);
        Promise.resolve(restoreTrashItem(vm, item))
            .then(() => {
                removeProjectTrashItem(item.id);
                setNotice(skyT("已恢复「{p0}」", {p0: item.name}));
            })
            .catch(error => {
                setNotice(error && error.message ? error.message : skyT("恢复失败"));
            })
            .then(() => {
                setBusyId(null);
            });
    }, [busyId, vm]);

    const handleRemove = useCallback(item => {
        removeProjectTrashItem(item.id);
        setConfirmId(null);
        setSelectedId(current => (current === item.id ? null : current));
        setNotice(skyT("已彻底删除「{p0}」", {p0: item.name}));
    }, []);

    const handleClear = useCallback(() => {
        clearProjectTrash();
        setConfirmClear(false);
        setSelectedId(null);
        setConfirmId(null);
        setNotice(skyT("回收站已清空"));
    }, []);

    const emptyTrash = items.length === 0;
    const emptyTitle = emptyTrash ?
        skyT("回收站是空的") :
        (normalizedQuery ? skyT("没有匹配的内容") : skyT("这个分类下没有内容"));
    const emptyHint = emptyTrash ?
        skyT("删除的角色、图片和音乐会自动保留在这里，可随时恢复。") :
        (normalizedQuery ?
            skyT("换一个名称或来源再试试。") :
            skyT("切换到「全部」查看其他已删除资源。"));
    const EmptyIcon = !emptyTrash && normalizedQuery ? Search : Trash2;

    const statusText = notice ||
        skyT("删除的资源会保留在这里；恢复后会回到原角色或舞台。");
    const statusSelection = selectedItem ?
        skyT("已选择「{p0}」", {p0: selectedItem.name}) :
        (normalizedQuery ? skyT("找到 {p0} 项", {p0: visibleItems.length}) : '');
    const statusSize = skyT("共 {p0} 项 · {p1}", {
        p0: items.length,
        p1: formatSize(totalSize) || '0 B'
    });

    const windowNode = (
        <ThemedWindow
            windowId="project-trash"
            title={skyT("回收站")}
            icon={windowIcon}
            onClose={onClose}
            defaultWidth={WINDOW_WIDTH}
            defaultHeight={WINDOW_HEIGHT}
            flushBody
        >
            <div
                className={styles.windowBody}
                data-sky-project-trash=""
            >
                <div className={styles.toolbar}>
                    {confirmClear ? (
                        <div
                            className={styles.clearConfirm}
                            role="group"
                            aria-label={skyT("清空回收站确认")}
                        >
                            <span className={styles.confirmText}>{skyT("清空全部？")}</span>
                            <button
                                className={styles.dangerButton}
                                onClick={handleClear}
                                type="button"
                            >
                                {skyT("清空")}
                            </button>
                            <button
                                className={styles.plainButton}
                                onClick={() => setConfirmClear(false)}
                                type="button"
                            >
                                {skyT("取消")}
                            </button>
                        </div>
                    ) : (
                        <button
                            className={styles.commandButton}
                            disabled={items.length === 0}
                            onClick={() => {
                                setConfirmClear(true);
                                setConfirmId(null);
                            }}
                            title={skyT("清空回收站")}
                            type="button"
                        >
                            <Trash2
                                size={15}
                                strokeWidth={1.9}
                                aria-hidden
                                focusable={false}
                            />
                            <span>{skyT("清空回收站")}</span>
                        </button>
                    )}
                    <div
                        className={styles.addressBar}
                        title={skyT("回收站")}
                    >
                        <Trash2
                            className={styles.addressIcon}
                            size={16}
                            strokeWidth={1.9}
                            aria-hidden
                            focusable={false}
                        />
                        <div className={styles.addressEditor}>
                            <div className={styles.breadcrumbs}>
                                <button
                                    className={styles.breadcrumb}
                                    onClick={handleBreadcrumbRoot}
                                    title={skyT("回收站")}
                                    type="button"
                                >
                                    {skyT("回收站")}
                                </button>
                                <ChevronRight
                                    className={styles.breadcrumbSeparator}
                                    size={12}
                                    strokeWidth={2}
                                    aria-hidden
                                    focusable={false}
                                />
                                <button
                                    className={classNames(
                                        styles.breadcrumb,
                                        !showFilterCrumb && styles.breadcrumbCurrent
                                    )}
                                    onClick={handleBreadcrumbRoot}
                                    title={currentProjectTitle}
                                    type="button"
                                >
                                    {currentProjectTitle}
                                </button>
                                {showFilterCrumb ? (
                                    <React.Fragment>
                                        <ChevronRight
                                            className={styles.breadcrumbSeparator}
                                            size={12}
                                            strokeWidth={2}
                                            aria-hidden
                                            focusable={false}
                                        />
                                        <span
                                            className={classNames(
                                                styles.breadcrumb,
                                                styles.breadcrumbCurrent
                                            )}
                                            title={skyT(activeFilterInfo.label)}
                                        >
                                            {skyT(activeFilterInfo.label)}
                                        </span>
                                    </React.Fragment>
                                ) : null}
                            </div>
                        </div>
                    </div>
                    <label className={styles.searchBox}>
                        <Search
                            size={14}
                            strokeWidth={2}
                            aria-hidden
                            focusable={false}
                        />
                        <input
                            className={styles.searchInput}
                            value={query}
                            onChange={handleQueryChange}
                            placeholder={skyT("搜索回收站")}
                            aria-label={skyT("搜索回收站")}
                            spellCheck={false}
                            autoComplete="off"
                        />
                    </label>
                </div>
                <div className={styles.explorerMain}>
                    <aside
                        className={styles.navPane}
                        aria-label={skyT("导航窗格")}
                    >
                        <div className={styles.navHeading}>{skyT("回收站")}</div>
                        <div className={styles.navList}>
                            {FILTERS.map(filter => {
                                const FilterIcon = filter.icon;
                                const isActive = activeFilter === filter.id;
                                return (
                                    <button
                                        key={filter.id}
                                        className={classNames(
                                            styles.navItem,
                                            isActive && styles.navItemActive
                                        )}
                                        aria-pressed={isActive ? 'true' : 'false'}
                                        onClick={() => handleFilterChange(filter.id)}
                                        type="button"
                                    >
                                        <FilterIcon
                                            className={styles.navItemIcon}
                                            size={15}
                                            strokeWidth={1.8}
                                            aria-hidden
                                            focusable={false}
                                        />
                                        <span className={styles.navItemName}>
                                            {skyT(filter.label)}
                                        </span>
                                        <span className={styles.navItemCount}>
                                            {counts[filter.id] || 0}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                        <div className={styles.navDivider} />
                        <div className={styles.navHeading}>{skyT("当前项目")}</div>
                        <div
                            className={styles.navProject}
                            title={currentProjectTitle}
                        >
                            <span className={styles.navProjectIcon}>
                                <Trash2
                                    size={16}
                                    strokeWidth={1.8}
                                    aria-hidden
                                    focusable={false}
                                />
                            </span>
                            <div className={styles.navProjectText}>
                                <div className={styles.navProjectName}>
                                    {currentProjectTitle}
                                </div>
                                <div className={styles.navProjectMeta}>
                                    {skyT("{p0} 项 · {p1}", {
                                        p0: items.length,
                                        p1: formatSize(totalSize) || '0 B'
                                    })}
                                </div>
                            </div>
                        </div>
                    </aside>
                    <section
                        className={styles.contentPane}
                        aria-label={skyT("回收站列表")}
                    >
                        <div
                            className={styles.columnHeader}
                            role="row"
                        >
                            <span>{skyT("名称")}</span>
                            <span>{skyT("类型")}</span>
                            <span>{skyT("删除时间")}</span>
                            <span className={styles.sizeHeader}>{skyT("大小")}</span>
                            <span className={styles.actionsHeader}>{skyT("操作")}</span>
                        </div>
                        <div
                            className={styles.fileList}
                            role="listbox"
                            aria-label={skyT("回收站列表")}
                            onClick={() => setSelectedId(null)}
                        >
                            {visibleItems.length === 0 ? (
                                <div className={styles.emptyList}>
                                    <EmptyIcon
                                        size={32}
                                        strokeWidth={1.4}
                                        aria-hidden
                                        focusable={false}
                                    />
                                    <div className={styles.emptyListTitle}>{emptyTitle}</div>
                                    <div className={styles.emptyListHint}>{emptyHint}</div>
                                </div>
                            ) : visibleItems.map(item => {
                                const isConfirming = confirmId === item.id;
                                if (isConfirming) {
                                    return (
                                        <div
                                            key={item.id}
                                            className={classNames(styles.trashRow, styles.rowConfirming)}
                                            role="option"
                                            aria-selected="true"
                                            onClick={event => event.stopPropagation()}
                                        >
                                            <span
                                                className={styles.confirmItemName}
                                                title={item.name}
                                            >
                                                {item.name}
                                            </span>
                                            <span className={styles.confirmText}>
                                                {skyT("彻底删除后无法恢复")}
                                            </span>
                                            <div className={styles.rowConfirmActions}>
                                                <button
                                                    className={styles.dangerButton}
                                                    onClick={() => handleRemove(item)}
                                                    type="button"
                                                >
                                                    {skyT("删除")}
                                                </button>
                                                <button
                                                    className={styles.plainButton}
                                                    onClick={() => setConfirmId(null)}
                                                    type="button"
                                                >
                                                    {skyT("取消")}
                                                </button>
                                            </div>
                                        </div>
                                    );
                                }
                                const isSelected = selectedId === item.id;
                                const isBusy = busyId === item.id;
                                return (
                                    <div
                                        key={item.id}
                                        className={classNames(
                                            styles.trashRow,
                                            isSelected && styles.trashRowSelected
                                        )}
                                        role="option"
                                        aria-selected={isSelected ? 'true' : 'false'}
                                        tabIndex={-1}
                                        onClick={event => {
                                            event.stopPropagation();
                                            setSelectedId(item.id);
                                        }}
                                    >
                                        <span
                                            className={styles.nameCell}
                                            title={getItemTooltip(item)}
                                        >
                                            <span className={styles.thumb}>
                                                {item.thumbnail ? (
                                                    <img
                                                        className={styles.thumbImage}
                                                        draggable={false}
                                                        src={item.thumbnail}
                                                        alt=""
                                                    />
                                                ) : item.type === 'sound' ? (
                                                    <Music
                                                        size={14}
                                                        strokeWidth={1.7}
                                                        aria-hidden
                                                        focusable={false}
                                                    />
                                                ) : item.type === 'sprite' ? (
                                                    <User
                                                        size={14}
                                                        strokeWidth={1.7}
                                                        aria-hidden
                                                        focusable={false}
                                                    />
                                                ) : (
                                                    <ImageIcon
                                                        size={14}
                                                        strokeWidth={1.7}
                                                        aria-hidden
                                                        focusable={false}
                                                    />
                                                )}
                                            </span>
                                            <span className={styles.fileName}>{item.name}</span>
                                        </span>
                                        <span className={styles.typeCell}>
                                            {getTypeLabel(item)}
                                        </span>
                                        <span
                                            className={styles.timeCell}
                                            title={formatFullWhen(item.createdAt)}
                                        >
                                            {formatWhen(item.createdAt)}
                                        </span>
                                        <span className={styles.fileSize}>
                                            {formatSize(item.size)}
                                        </span>
                                        <span className={styles.actionsCell}>
                                            <button
                                                className={styles.restoreButton}
                                                disabled={isBusy}
                                                onClick={event => {
                                                    event.stopPropagation();
                                                    handleRestore(item);
                                                }}
                                                title={skyT("恢复「{p0}」", {p0: item.name})}
                                                type="button"
                                            >
                                                <RotateCcw
                                                    size={12}
                                                    strokeWidth={2}
                                                    aria-hidden
                                                    focusable={false}
                                                />
                                                {isBusy ? skyT("恢复中…") : skyT("恢复")}
                                            </button>
                                            {isBusy ? null : (
                                                <button
                                                    className={styles.iconButton}
                                                    aria-label={skyT("彻底删除「{p0}」", {p0: item.name})}
                                                    onClick={event => {
                                                        event.stopPropagation();
                                                        setSelectedId(item.id);
                                                        setConfirmId(item.id);
                                                        setConfirmClear(false);
                                                    }}
                                                    title={skyT("彻底删除")}
                                                    type="button"
                                                >
                                                    <Trash2
                                                        size={14}
                                                        strokeWidth={1.9}
                                                        aria-hidden
                                                        focusable={false}
                                                    />
                                                </button>
                                            )}
                                        </span>
                                    </div>
                                );
                            })}
                        </div>
                    </section>
                </div>
                <div className={styles.statusBar}>
                    <span
                        className={classNames(
                            styles.statusText,
                            notice && styles.statusNotice
                        )}
                    >
                        {statusText}
                    </span>
                    <span className={styles.statusSelection}>{statusSelection}</span>
                    <span className={styles.statusSize}>{statusSize}</span>
                </div>
            </div>
        </ThemedWindow>
    );

    if (typeof document === 'undefined') return windowNode;
    return createPortal(windowNode, document.body);
};

ProjectTrashWindow.propTypes = {
    vm: PropTypes.shape({
        runtime: PropTypes.object,
        addSprite: PropTypes.func,
        addCostume: PropTypes.func,
        addSound: PropTypes.func
    }),
    projectTitle: PropTypes.string,
    onClose: PropTypes.func.isRequired
};

ProjectTrashWindow.defaultProps = {
    vm: null,
    projectTitle: ''
};

export default ProjectTrashWindow;
