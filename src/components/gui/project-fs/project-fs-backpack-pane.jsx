// SKYEditor：文件管理器「背包」分类面板
// 与底部背包栏共用 lib/backpack/backpack-store.js 的数据；按文件管理器的
// 资源管理器三段布局呈现：内容分类 + 名称/类型/大小列 + 右键菜单 + 状态栏。
/* eslint-disable react/jsx-no-bind */
import classNames from 'classnames';
import {
    Backpack as BackpackGlyph,
    RefreshCw,
    Search
} from 'lucide-react';
import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useMemo, useState} from 'react';

import BackpackRow from '../../backpack/backpack-row.jsx';
import BackpackCategoryIcon from '../../backpack/backpack-category-icon.jsx';
import {
    BACKPACK_CATEGORIES,
    BACKPACK_CATEGORY_ALL,
    filterBackpackItems,
    formatBackpackSize,
    getBackpackCounts,
    getItemDisplayName,
    getItemTypeLabel
} from '../../backpack/backpack-meta.js';
import {
    ensureBackpackLoaded,
    getBackpackState,
    refreshBackpack,
    subscribeBackpack
} from '../../../lib/backpack/backpack-store.js';
import styles from './project-fs.css';
import {t as skyT} from '../../../Theme/sky-editor/lib/i18n.js';

const ProjectFsBackpackPane = ({query, refreshToken}) => {
    const [snapshot, setSnapshot] = useState(() => getBackpackState());
    const [category, setCategory] = useState(BACKPACK_CATEGORY_ALL);
    const [selectedId, setSelectedId] = useState(null);

    useEffect(() => {
        setSnapshot(getBackpackState());
        const unsubscribe = subscribeBackpack(setSnapshot);
        return unsubscribe;
    }, []);

    useEffect(() => {
        if (refreshToken > 0) {
            refreshBackpack();
        } else {
            ensureBackpackLoaded({loadAll: true});
        }
    }, [refreshToken]);

    const contents = snapshot.contents || [];
    const loading = !!snapshot.loading;
    const error = snapshot.error;
    const counts = useMemo(() => getBackpackCounts(contents), [contents]);
    const filtered = useMemo(
        () => filterBackpackItems(contents, category, query),
        [contents, category, query]
    );
    const hasFilter = category !== BACKPACK_CATEGORY_ALL || String(query || '').trim().length > 0;

    useEffect(() => {
        if (selectedId === null) return;
        if (!contents.some(item => String(item.id) === String(selectedId))) {
            setSelectedId(null);
        }
    }, [contents, selectedId]);

    const selectedItem = useMemo(
        () => contents.find(item => String(item.id) === String(selectedId)) || null,
        [contents, selectedId]
    );

    const totalSize = useMemo(() => (
        filtered.reduce((total, item) => total + (Number(item.size) || 0), 0)
    ), [filtered]);

    const clearFilters = useCallback(() => {
        setCategory(BACKPACK_CATEGORY_ALL);
    }, []);

    const summaryText = hasFilter ?
        skyT("显示 {p0} 个项目 · 共 {p1} 个", {p0: filtered.length, p1: contents.length}) :
        skyT("{p0} 个项目", {p0: contents.length});
    const selectionText = selectedItem ?
        skyT("已选择「{p0}」· {p1} · {p2}", {
            p0: getItemDisplayName(selectedItem),
            p1: getItemTypeLabel(selectedItem),
            p2: formatBackpackSize(selectedItem.size) || skyT("未知大小")
        }) :
        (hasFilter ? skyT("可通过顶部搜索或分类筛选背包内容") : skyT("拖动内容到编辑器中使用；右键可重命名或删除"));

    return (
        <div
            className={styles.sectionPane}
            data-sky-fs-backpack-pane=""
        >
            <div className={styles.sectionFilterBar}>
                <div
                    aria-label={skyT("背包内容分类")}
                    className={styles.sectionTabs}
                    role="tablist"
                >
                    {BACKPACK_CATEGORIES.map(itemCategory => {
                        const active = category === itemCategory.key;
                        return (
                            <button
                                aria-selected={active ? 'true' : 'false'}
                                className={classNames(styles.sectionTab, {
                                    [styles.sectionTabActive]: active
                                })}
                                key={itemCategory.key}
                                onClick={() => setCategory(itemCategory.key)}
                                role="tab"
                                title={itemCategory.label}
                                type="button"
                            >
                                <BackpackCategoryIcon
                                    category={itemCategory.key}
                                    size={13}
                                    strokeWidth={1.9}
                                />
                                <span>{itemCategory.shortLabel}</span>
                                <span className={styles.sectionTabCount}>
                                    {counts[itemCategory.key] || 0}
                                </span>
                            </button>
                        );
                    })}
                </div>
            </div>

            <div className={styles.columnHeader} role="row">
                <span>{skyT("名称")}</span>
                <span className={classNames(styles.typeCell, styles.typeColumn)}>{skyT("类型")}</span>
                <span className={classNames(styles.fileSize, styles.sizeColumn)}>{skyT("大小")}</span>
            </div>

            <div
                aria-label={skyT("背包内容")}
                className={styles.fileList}
                onClick={event => {
                    const target = event.target;
                    if (target && typeof target.closest === 'function' &&
                        target.closest('[role="option"]')) return;
                    if (target && typeof target.closest === 'function' &&
                        target.closest('button, input, a, label')) return;
                    setSelectedId(null);
                }}
                role="listbox"
            >
                {error ? (
                    <div className={styles.emptyList}>
                        <div className={styles.emptyListTitle}>{skyT("背包加载失败")}</div>
                        <div className={styles.emptyListHint}>{String(error)}</div>
                        <button
                            className={styles.sectionAction}
                            onClick={() => refreshBackpack()}
                            type="button"
                        >
                            {skyT("重试")}
                        </button>
                    </div>
                ) : (loading && contents.length === 0) ? (
                    <div className={styles.emptyList}>
                        <RefreshCw
                            className={styles.sectionSpinning}
                            size={22}
                            strokeWidth={1.6}
                            aria-hidden
                        />
                        <div className={styles.emptyListHint}>{skyT("正在读取背包…")}</div>
                    </div>
                ) : contents.length === 0 ? (
                    <div className={styles.emptyList}>
                        <BackpackGlyph
                            size={30}
                            strokeWidth={1.4}
                            aria-hidden
                        />
                        <div className={styles.emptyListTitle}>{skyT("背包是空的")}</div>
                        <div className={styles.emptyListHint}>
                            {skyT("把积木、造型、声音或角色拖到背包，或在积木右键菜单选择「存入背包」。")}
                        </div>
                    </div>
                ) : filtered.length === 0 ? (
                    <div className={styles.emptyList}>
                        <Search
                            size={30}
                            strokeWidth={1.4}
                            aria-hidden
                        />
                        <div className={styles.emptyListTitle}>{skyT("没有找到匹配的内容")}</div>
                        <div className={styles.emptyListHint}>
                            {skyT("试试其他关键词，或切换回「全部内容」分类。")}
                        </div>
                        {category !== BACKPACK_CATEGORY_ALL ? (
                            <button
                                className={styles.sectionAction}
                                onClick={clearFilters}
                                type="button"
                            >
                                {skyT("清除分类筛选")}
                            </button>
                        ) : null}
                    </div>
                ) : (
                    filtered.map(item => (
                        <div
                            className={styles.sectionRowWrap}
                            data-sky-backpack-item-id={String(item.id)}
                            key={item.id}
                            role="option"
                            aria-selected={String(selectedId) === String(item.id) ? 'true' : 'false'}
                        >
                            <BackpackRow
                                compact={false}
                                item={item}
                                onSelect={id => setSelectedId(String(id))}
                                selected={String(selectedId) === String(item.id)}
                                variant="file"
                            />
                        </div>
                    ))
                )}
            </div>

            <div className={styles.statusBar}>
                <span className={styles.statusText}>{summaryText}</span>
                <span className={styles.statusSelection}>{selectionText}</span>
                <span className={styles.statusSize}>
                    {formatBackpackSize(totalSize) || '0 B'}
                </span>
            </div>
        </div>
    );
};

ProjectFsBackpackPane.propTypes = {
    query: PropTypes.string,
    refreshToken: PropTypes.number
};

ProjectFsBackpackPane.defaultProps = {
    query: '',
    refreshToken: 0
};

export default ProjectFsBackpackPane;