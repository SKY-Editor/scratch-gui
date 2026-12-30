// 书包窗口：按「文件管理」的资源管理器三段布局重做
// （顶部工具栏 + 左侧内容分类 + 右侧详细信息列表 + 底部状态栏）。
// 默认入口仍然是底部书包栏，只有点击「在窗口中打开」才渲染本窗口。
import classNames from 'classnames';
import PropTypes from 'prop-types';
import React, {useEffect, useMemo, useState} from 'react';
import {
    Backpack as BackpackGlyph,
    ChevronRight,
    RefreshCw,
    Search,
    X
} from 'lucide-react';

import ThemedWindow from '../tw-themed-window/themed-window.jsx';
import BackpackRow from './backpack-row.jsx';
import BackpackCategoryIcon from './backpack-category-icon.jsx';
import {
    BACKPACK_CATEGORIES,
    BACKPACK_CATEGORY_ALL,
    filterBackpackItems,
    getBackpackCategory,
    getBackpackCounts,
    getItemDisplayName
} from './backpack-meta.js';
import windowIcon from './backpack-icon.svg';
import styles from './backpack-window.css';

const BackpackWindow = ({
    blockDragOver,
    containerRef,
    contents,
    dragOver,
    error,
    loading,
    onClose,
    onDelete,
    onMore,
    onMouseEnter,
    onMouseLeave,
    onRefresh,
    onRename,
    showMore
}) => {
    const [category, setCategory] = useState(BACKPACK_CATEGORY_ALL);
    const [query, setQuery] = useState('');
    const [selectedId, setSelectedId] = useState(null);

    const counts = useMemo(() => getBackpackCounts(contents), [contents]);
    const filteredContents = useMemo(
        () => filterBackpackItems(contents, category, query),
        [contents, category, query]
    );
    const activeCategory = getBackpackCategory(category);
    const hasFilter = category !== BACKPACK_CATEGORY_ALL || query.trim().length > 0;
    const selectedItem = filteredContents.find(item => String(item.id) === String(selectedId));

    useEffect(() => {
        if (selectedId === null) return;
        if (!contents.some(item => String(item.id) === String(selectedId))) {
            setSelectedId(null);
        }
    }, [contents, selectedId]);

    const clearFilters = () => {
        setCategory(BACKPACK_CATEGORY_ALL);
        setQuery('');
    };

    const handleContentClick = event => {
        if (event.target.closest('[class*="react-contextmenu-wrapper"]')) return;
        setSelectedId(null);
    };

    const summaryText = hasFilter ?
        `显示 ${filteredContents.length} 个项目 · 共 ${contents.length} 个` :
        `${contents.length} 个项目`;

    return (
        <ThemedWindow
            flushBody
            defaultHeight={600}
            defaultWidth={860}
            icon={windowIcon}
            onClose={onClose}
            title="书包"
            windowId="sky-backpack"
        >
            <div
                className={classNames(styles.windowBody, {
                    [styles.dropActive]: dragOver || blockDragOver
                })}
                data-sky-backpack-window=""
                onMouseEnter={onMouseEnter}
                onMouseLeave={onMouseLeave}
                ref={containerRef}
            >
                <div className={styles.toolbar}>
                    <div className={styles.navButtons}>
                        <button
                            aria-label="刷新书包"
                            className={styles.toolbarButton}
                            onClick={onRefresh}
                            title="刷新"
                            type="button"
                        >
                            <RefreshCw
                                aria-hidden="true"
                                className={classNames({[styles.spinning]: loading})}
                                size={15}
                                strokeWidth={2}
                            />
                        </button>
                    </div>
                    <div className={styles.addressBar}>
                        <BackpackGlyph
                            aria-hidden="true"
                            className={styles.addressIcon}
                            size={16}
                            strokeWidth={1.9}
                        />
                        <div className={styles.breadcrumbs}>
                            <button
                                className={classNames(
                                    styles.breadcrumb,
                                    category === BACKPACK_CATEGORY_ALL && !query && styles.breadcrumbCurrent
                                )}
                                onClick={() => setCategory(BACKPACK_CATEGORY_ALL)}
                                type="button"
                            >
                                书包
                            </button>
                            {category !== BACKPACK_CATEGORY_ALL ? (
                                <>
                                    <ChevronRight
                                        aria-hidden="true"
                                        className={styles.breadcrumbSeparator}
                                        size={12}
                                        strokeWidth={2}
                                    />
                                    <button
                                        className={classNames(
                                            styles.breadcrumb,
                                            !query && styles.breadcrumbCurrent
                                        )}
                                        onClick={() => setCategory(category)}
                                        type="button"
                                    >
                                        {activeCategory.label}
                                    </button>
                                </>
                            ) : null}
                            {query.trim() ? (
                                <>
                                    <ChevronRight
                                        aria-hidden="true"
                                        className={styles.breadcrumbSeparator}
                                        size={12}
                                        strokeWidth={2}
                                    />
                                    <span className={styles.breadcrumbQuery}>
                                        搜索：{query.trim()}
                                    </span>
                                </>
                            ) : null}
                        </div>
                    </div>
                    <label className={styles.searchBox}>
                        <Search
                            aria-hidden="true"
                            size={14}
                            strokeWidth={2}
                        />
                        <input
                            aria-label="搜索书包"
                            className={styles.searchInput}
                            onChange={event => setQuery(event.target.value)}
                            onKeyDown={event => {
                                if (event.key === 'Escape') {
                                    event.preventDefault();
                                    event.stopPropagation();
                                    setQuery('');
                                }
                            }}
                            placeholder="搜索书包"
                            spellCheck={false}
                            value={query}
                        />
                        {query ? (
                            <button
                                aria-label="清除搜索"
                                className={styles.searchClear}
                                onClick={() => setQuery('')}
                                type="button"
                            >
                                <X
                                    aria-hidden="true"
                                    size={12}
                                    strokeWidth={2.1}
                                />
                            </button>
                        ) : null}
                    </label>
                </div>

                <div className={styles.explorerMain}>
                    <aside
                        aria-label="书包内容分类"
                        className={styles.navPane}
                    >
                        <div className={styles.navHeading}>内容分类</div>
                        {BACKPACK_CATEGORIES.map(itemCategory => {
                            const active = category === itemCategory.key;
                            return (
                                <button
                                    aria-current={active ? 'true' : undefined}
                                    className={classNames(styles.navItem, {
                                        [styles.navItemActive]: active
                                    })}
                                    key={itemCategory.key}
                                    onClick={() => setCategory(itemCategory.key)}
                                    type="button"
                                >
                                    <BackpackCategoryIcon
                                        category={itemCategory.key}
                                        size={14}
                                        strokeWidth={1.9}
                                    />
                                    <span className={styles.navItemName}>
                                        {itemCategory.label}
                                    </span>
                                    <span className={styles.navItemCount}>
                                        {counts[itemCategory.key] || 0}
                                    </span>
                                </button>
                            );
                        })}
                    </aside>

                    <section
                        aria-label="书包内容列表"
                        className={styles.contentPane}
                        onClick={handleContentClick}
                    >
                        <div
                            aria-hidden="true"
                            className={styles.columnHeader}
                        >
                            <span>名称</span>
                            <span>类型</span>
                        </div>

                        {error !== false ? (
                            <div className={styles.emptyList}>
                                <div className={styles.emptyListTitle}>书包加载失败</div>
                                <div className={styles.errorMessage}>{error}</div>
                                {onRefresh ? (
                                    <button
                                        className={styles.stateAction}
                                        onClick={onRefresh}
                                        type="button"
                                    >
                                        重试
                                    </button>
                                ) : null}
                            </div>
                        ) : (loading && contents.length === 0) ? (
                            <div className={styles.emptyList}>
                                <div className={styles.emptyListHint}>正在读取书包…</div>
                            </div>
                        ) : contents.length === 0 ? (
                            <div className={styles.emptyList}>
                                <div className={styles.emptyListTitle}>书包是空的</div>
                                <div className={styles.emptyListHint}>
                                    把积木、造型、声音或角色拖到下方书包栏，或在积木右键菜单选择「存入背包」。
                                </div>
                            </div>
                        ) : filteredContents.length === 0 ? (
                            <div className={styles.emptyList}>
                                <div className={styles.emptyListTitle}>没有找到匹配的内容</div>
                                <div className={styles.emptyListHint}>
                                    试试其他关键词，或切换回「全部内容」分类。
                                </div>
                                {hasFilter ? (
                                    <button
                                        className={styles.stateAction}
                                        onClick={clearFilters}
                                        type="button"
                                    >
                                        清除筛选
                                    </button>
                                ) : null}
                            </div>
                        ) : (
                            <div
                                aria-label="书包内容"
                                className={styles.fileList}
                                role="listbox"
                            >
                                {filteredContents.map(item => (
                                    <BackpackRow
                                        className={styles.windowRow}
                                        item={item}
                                        key={item.id}
                                        onDelete={onDelete}
                                        onRename={onRename}
                                        onSelect={id => setSelectedId(String(id))}
                                        selected={String(selectedId) === String(item.id)}
                                    />
                                ))}
                                {showMore && onMore ? (
                                    <button
                                        className={styles.loadMore}
                                        disabled={loading}
                                        onClick={event => {
                                            event.stopPropagation();
                                            onMore();
                                        }}
                                        type="button"
                                    >
                                        {loading ? '加载中…' : '加载更多'}
                                    </button>
                                ) : null}
                            </div>
                        )}
                    </section>
                </div>

                <div className={styles.statusBar}>
                    <span className={styles.statusText}>{summaryText}</span>
                    {selectedItem ? (
                        <span className={styles.statusSelection}>
                            {`已选择：${getItemDisplayName(selectedItem)}`}
                        </span>
                    ) : null}
                    <span className={styles.statusHint}>
                        拖动项目到编辑器中使用 · 右键可重命名或删除
                    </span>
                </div>
            </div>
        </ThemedWindow>
    );
};

BackpackWindow.propTypes = {
    blockDragOver: PropTypes.bool,
    containerRef: PropTypes.func,
    contents: PropTypes.arrayOf(PropTypes.shape({
        id: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
        name: PropTypes.string,
        thumbnailUrl: PropTypes.string,
        type: PropTypes.string
    })),
    dragOver: PropTypes.bool,
    error: PropTypes.oneOfType([PropTypes.bool, PropTypes.string]),
    loading: PropTypes.bool,
    onClose: PropTypes.func,
    onDelete: PropTypes.func,
    onMore: PropTypes.func,
    onMouseEnter: PropTypes.func,
    onMouseLeave: PropTypes.func,
    onRefresh: PropTypes.func,
    onRename: PropTypes.func,
    showMore: PropTypes.bool
};

BackpackWindow.defaultProps = {
    blockDragOver: false,
    contents: [],
    dragOver: false,
    loading: false,
    showMore: false
};

export default BackpackWindow;