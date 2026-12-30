// SKYEditor：文件管理器「回收站」分类面板
// 复用 project-trash 的数据层与列表样式，把原独立回收站窗口里的筛选、搜索、
// 恢复、彻底删除、清空回收站完整搬进文件管理器内容区。
/* eslint-disable react/jsx-no-bind */
import classNames from 'classnames';
import {
    Image as ImageIcon,
    Layers,
    Music,
    RotateCcw,
    Search,
    Trash2,
    User
} from 'lucide-react';
import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useMemo, useState} from 'react';

import {
    clearProjectTrash,
    getProjectTrashItems,
    removeProjectTrashItem,
    restoreTrashItem,
    subscribeProjectTrash
} from '../../../lib/project-trash';
import styles from './project-fs.css';
import trashStyles from '../project-trash/project-trash.css';
import {t as skyT} from '../../../Theme/sky-editor/lib/i18n.js';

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

const ProjectFsTrashPane = ({vm, query, refreshToken}) => {
    const [items, setItems] = useState(() => getProjectTrashItems());
    const [activeFilter, setActiveFilter] = useState('all');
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
        if (refreshToken > 0) setItems(getProjectTrashItems());
    }, [refreshToken]);

    useEffect(() => {
        if (!notice) return undefined;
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

    const normalizedQuery = String(query || '').trim().toLowerCase();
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
    const selectedItem = useMemo(
        () => items.find(item => item.id === selectedId) || null,
        [items, selectedId]
    );

    const handleFilterChange = useCallback(filterId => {
        setActiveFilter(filterId);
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

    return (
        <div
            className={trashStyles.windowBody}
            data-sky-fs-trash-pane=""
            data-sky-project-trash=""
        >
            <div className={styles.sectionFilterBar}>
                <div
                    aria-label={skyT("回收站内容分类")}
                    className={styles.sectionTabs}
                    role="tablist"
                >
                    {FILTERS.map(filter => {
                        const FilterIcon = filter.icon;
                        const active = activeFilter === filter.id;
                        return (
                            <button
                                aria-selected={active ? 'true' : 'false'}
                                className={classNames(styles.sectionTab, {
                                    [styles.sectionTabActive]: active
                                })}
                                key={filter.id}
                                onClick={() => handleFilterChange(filter.id)}
                                role="tab"
                                type="button"
                            >
                                <FilterIcon
                                    size={13}
                                    strokeWidth={1.9}
                                    aria-hidden
                                    focusable={false}
                                />
                                <span>{skyT(filter.label)}</span>
                                <span className={styles.sectionTabCount}>{counts[filter.id] || 0}</span>
                            </button>
                        );
                    })}
                </div>
                <div className={styles.sectionFilterActions}>
                    {confirmClear ? (
                        <div
                            className={trashStyles.clearConfirm}
                            role="group"
                            aria-label={skyT("清空回收站确认")}
                        >
                            <span className={trashStyles.confirmText}>{skyT("清空全部？")}</span>
                            <button
                                className={trashStyles.dangerButton}
                                onClick={handleClear}
                                type="button"
                            >
                                {skyT("清空")}
                            </button>
                            <button
                                className={trashStyles.plainButton}
                                onClick={() => setConfirmClear(false)}
                                type="button"
                            >
                                {skyT("取消")}
                            </button>
                        </div>
                    ) : (
                        <button
                            className={trashStyles.commandButton}
                            disabled={items.length === 0}
                            onClick={() => {
                                setConfirmClear(true);
                                setConfirmId(null);
                            }}
                            title={skyT("清空回收站")}
                            type="button"
                        >
                            <Trash2
                                size={14}
                                strokeWidth={1.9}
                                aria-hidden
                                focusable={false}
                            />
                            <span>{skyT("清空回收站")}</span>
                        </button>
                    )}
                </div>
            </div>
            <section
                aria-label={skyT("回收站列表")}
                className={trashStyles.contentPane}
            >
                <div className={trashStyles.columnHeader} role="row">
                    <span>{skyT("名称")}</span>
                    <span>{skyT("类型")}</span>
                    <span>{skyT("删除时间")}</span>
                    <span className={trashStyles.sizeHeader}>{skyT("大小")}</span>
                    <span className={trashStyles.actionsHeader}>{skyT("操作")}</span>
                </div>
                <div
                    aria-label={skyT("回收站列表")}
                    className={trashStyles.fileList}
                    onClick={() => setSelectedId(null)}
                    role="listbox"
                >
                    {visibleItems.length === 0 ? (
                        <div className={trashStyles.emptyList}>
                            <EmptyIcon
                                size={32}
                                strokeWidth={1.4}
                                aria-hidden
                                focusable={false}
                            />
                            <div className={trashStyles.emptyListTitle}>{emptyTitle}</div>
                            <div className={trashStyles.emptyListHint}>{emptyHint}</div>
                        </div>
                    ) : visibleItems.map(item => {
                        const isConfirming = confirmId === item.id;
                        if (isConfirming) {
                            return (
                                <div
                                    aria-selected="true"
                                    className={classNames(trashStyles.trashRow, trashStyles.rowConfirming)}
                                    key={item.id}
                                    onClick={event => event.stopPropagation()}
                                    role="option"
                                >
                                    <span
                                        className={trashStyles.confirmItemName}
                                        title={item.name}
                                    >
                                        {item.name}
                                    </span>
                                    <span className={trashStyles.confirmText}>
                                        {skyT("彻底删除后无法恢复")}
                                    </span>
                                    <div className={trashStyles.rowConfirmActions}>
                                        <button
                                            className={trashStyles.dangerButton}
                                            onClick={() => handleRemove(item)}
                                            type="button"
                                        >
                                            {skyT("删除")}
                                        </button>
                                        <button
                                            className={trashStyles.plainButton}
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
                                aria-selected={isSelected ? 'true' : 'false'}
                                className={classNames(
                                    trashStyles.trashRow,
                                    isSelected && trashStyles.trashRowSelected
                                )}
                                key={item.id}
                                onClick={event => {
                                    event.stopPropagation();
                                    setSelectedId(item.id);
                                }}
                                role="option"
                                tabIndex={-1}
                            >
                                <span
                                    className={trashStyles.nameCell}
                                    title={getItemTooltip(item)}
                                >
                                    <span className={trashStyles.thumb}>
                                        {item.thumbnail ? (
                                            <img
                                                alt=""
                                                className={trashStyles.thumbImage}
                                                draggable={false}
                                                src={item.thumbnail}
                                            />
                                        ) : item.type === 'sound' ? (
                                            <Music
                                                aria-hidden
                                                focusable={false}
                                                size={14}
                                                strokeWidth={1.7}
                                            />
                                        ) : item.type === 'sprite' ? (
                                            <User
                                                aria-hidden
                                                focusable={false}
                                                size={14}
                                                strokeWidth={1.7}
                                            />
                                        ) : (
                                            <ImageIcon
                                                aria-hidden
                                                focusable={false}
                                                size={14}
                                                strokeWidth={1.7}
                                            />
                                        )}
                                    </span>
                                    <span className={trashStyles.fileName}>{item.name}</span>
                                </span>
                                <span className={trashStyles.typeCell}>
                                    {getTypeLabel(item)}
                                </span>
                                <span
                                    className={trashStyles.timeCell}
                                    title={formatFullWhen(item.createdAt)}
                                >
                                    {formatWhen(item.createdAt)}
                                </span>
                                <span className={trashStyles.fileSize}>
                                    {formatSize(item.size)}
                                </span>
                                <span className={trashStyles.actionsCell}>
                                    <button
                                        className={trashStyles.restoreButton}
                                        disabled={isBusy}
                                        onClick={event => {
                                            event.stopPropagation();
                                            handleRestore(item);
                                        }}
                                        title={skyT("恢复「{p0}」", {p0: item.name})}
                                        type="button"
                                    >
                                        <RotateCcw
                                            aria-hidden
                                            focusable={false}
                                            size={12}
                                            strokeWidth={2}
                                        />
                                        {isBusy ? skyT("恢复中…") : skyT("恢复")}
                                    </button>
                                    {isBusy ? null : (
                                        <button
                                            aria-label={skyT("彻底删除「{p0}」", {p0: item.name})}
                                            className={trashStyles.iconButton}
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
                                                aria-hidden
                                                focusable={false}
                                                size={14}
                                                strokeWidth={1.9}
                                            />
                                        </button>
                                    )}
                                </span>
                            </div>
                        );
                    })}
                </div>
            </section>
            <div className={trashStyles.statusBar}>
                <span
                    className={classNames(
                        trashStyles.statusText,
                        notice && trashStyles.statusNotice
                    )}
                >
                    {statusText}
                </span>
                <span className={trashStyles.statusSelection}>{statusSelection}</span>
                <span className={trashStyles.statusSize}>{statusSize}</span>
            </div>
        </div>
    );
};

ProjectFsTrashPane.propTypes = {
    vm: PropTypes.shape({
        runtime: PropTypes.object,
        addSprite: PropTypes.func,
        addCostume: PropTypes.func,
        addSound: PropTypes.func
    }),
    query: PropTypes.string,
    refreshToken: PropTypes.number
};

ProjectFsTrashPane.defaultProps = {
    vm: null,
    query: '',
    refreshToken: 0
};

export default ProjectFsTrashPane;