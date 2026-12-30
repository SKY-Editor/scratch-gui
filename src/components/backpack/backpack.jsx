import React, {useMemo, useState} from 'react';
import PropTypes from 'prop-types';
import classNames from 'classnames';
import {FormattedMessage} from 'react-intl';
import {Backpack as BackpackGlyph, ChevronDown, Maximize2, Search, X} from 'lucide-react';

import {ComingSoonTooltip} from '../coming-soon/coming-soon.jsx';
import BackpackRow from './backpack-row.jsx';
import BackpackCategoryIcon from './backpack-category-icon.jsx';
import {
    BACKPACK_CATEGORIES,
    BACKPACK_CATEGORY_ALL,
    filterBackpackItems,
    getBackpackCounts
} from './backpack-meta.js';
import styles from './backpack.css';

const Backpack = ({
    blockDragOver,
    containerRef,
    contents,
    dragOver,
    error,
    expanded,
    loading,
    showMore,
    onToggle,
    onDelete,
    onRename,
    onMouseEnter,
    onMouseLeave,
    onMore,
    onOpenWindow
}) => {
    const [category, setCategory] = useState(BACKPACK_CATEGORY_ALL);
    const [query, setQuery] = useState('');
    const showDropHint = !!(dragOver || blockDragOver);

    const counts = useMemo(() => getBackpackCounts(contents), [contents]);
    const filteredContents = useMemo(
        () => filterBackpackItems(contents, category, query),
        [contents, category, query]
    );
    const hasFilter = category !== BACKPACK_CATEGORY_ALL || query.trim().length > 0;
    const clearFilters = () => {
        setCategory(BACKPACK_CATEGORY_ALL);
        setQuery('');
    };

    const handleHeaderKeyDown = event => {
        if (!onToggle) return;
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onToggle();
        }
    };

    return (
        <div
            className={classNames(styles.backpackContainer, {
                [styles.backpackContainerExpanded]: expanded,
                [styles.backpackContainerDropActive]: showDropHint
            })}
            data-sky-backpack-bar=""
            onMouseEnter={onMouseEnter}
            onMouseLeave={onMouseLeave}
            ref={containerRef}
        >
            <div
                aria-expanded={!!expanded}
                className={styles.backpackHeader}
                onClick={onToggle}
                onKeyDown={handleHeaderKeyDown}
                role="button"
                tabIndex={0}
            >
                <span className={styles.headerTitle}>
                    {onToggle ? (
                        <ChevronDown
                            aria-hidden="true"
                            className={classNames(styles.headerChevron, {
                                [styles.headerChevronOpen]: expanded
                            })}
                            size={13}
                            strokeWidth={2}
                        />
                    ) : null}
                    <BackpackGlyph
                        aria-hidden="true"
                        className={styles.headerIcon}
                        size={14}
                        strokeWidth={1.9}
                    />
                    {onToggle ? (
                        <span className={styles.headerLabel}>背包</span>
                    ) : (
                        <ComingSoonTooltip
                            place="top"
                            tooltipId="backpack-tooltip"
                        >
                            <span className={styles.headerLabel}>背包</span>
                        </ComingSoonTooltip>
                    )}
                    <span
                        className={styles.headerCount}
                        title={`${contents.length} 个项目`}
                    >
                        {contents.length}
                    </span>
                </span>
                {onOpenWindow ? (
                    <button
                        aria-label="在文件管理器中打开背包"
                        className={styles.openWindowButton}
                        onClick={event => {
                            event.stopPropagation();
                            onOpenWindow();
                        }}
                        title="在文件管理器中打开背包"
                        type="button"
                    >
                        <Maximize2
                            aria-hidden="true"
                            size={11}
                            strokeWidth={1.9}
                        />
                        <span>在窗口中打开</span>
                    </button>
                ) : null}
            </div>

            <div
                aria-hidden={!expanded}
                className={classNames(styles.backpackList, {
                    [styles.backpackListCollapsed]: !expanded
                })}
            >
                <div className={styles.barToolbar}>
                    <div
                        aria-label="背包内容分类"
                        className={styles.categoryTabs}
                        role="tablist"
                    >
                        {BACKPACK_CATEGORIES.map(itemCategory => {
                            const active = category === itemCategory.key;
                            return (
                                <button
                                    aria-selected={active ? 'true' : 'false'}
                                    className={classNames(styles.categoryTab, {
                                        [styles.categoryTabActive]: active
                                    })}
                                    key={itemCategory.key}
                                    onClick={event => {
                                        event.stopPropagation();
                                        setCategory(itemCategory.key);
                                    }}
                                    role="tab"
                                    title={itemCategory.label}
                                    type="button"
                                >
                                    <BackpackCategoryIcon
                                        category={itemCategory.key}
                                        size={12}
                                        strokeWidth={1.9}
                                    />
                                    <span>{itemCategory.shortLabel}</span>
                                    <span className={styles.categoryCount}>
                                        {counts[itemCategory.key] || 0}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                    <label
                        className={styles.barSearch}
                        onClick={event => event.stopPropagation()}
                    >
                        <Search
                            aria-hidden="true"
                            size={13}
                            strokeWidth={2}
                        />
                        <input
                            aria-label="搜索背包"
                            className={styles.barSearchInput}
                            onChange={event => setQuery(event.target.value)}
                            onKeyDown={event => {
                                if (event.key === 'Escape') {
                                    event.preventDefault();
                                    event.stopPropagation();
                                    setQuery('');
                                }
                            }}
                            placeholder="搜索背包"
                            spellCheck={false}
                            value={query}
                        />
                        {query ? (
                            <button
                                aria-label="清除搜索"
                                className={styles.clearSearch}
                                onClick={event => {
                                    event.stopPropagation();
                                    setQuery('');
                                }}
                                type="button"
                            >
                                <X
                                    aria-hidden="true"
                                    size={11}
                                    strokeWidth={2.1}
                                />
                            </button>
                        ) : null}
                    </label>
                </div>

                {error !== false ? (
                    <div className={styles.statusMessage}>
                        <div className={styles.stateTitle}>背包加载失败</div>
                        <div className={styles.errorMessage}>{error}</div>
                    </div>
                ) : (loading && contents.length === 0) ? (
                    <div className={styles.statusMessage}>
                        <FormattedMessage
                            defaultMessage="Loading..."
                            description="Loading backpack message"
                            id="gui.backpack.loadingBackpack"
                        />
                    </div>
                ) : contents.length === 0 ? (
                    <div className={styles.statusMessage}>
                        <div className={styles.stateTitle}>背包是空的</div>
                        <div className={styles.stateHint}>
                            把积木、造型、声音或角色拖到背包，或在积木右键菜单选择「存入背包」。
                        </div>
                    </div>
                ) : (
                    <>
                        <div
                            aria-hidden="true"
                            className={styles.barColumnHeader}
                        >
                            <span>名称</span>
                            <span className={styles.barColumnMeta}>
                                <span className={styles.barColumnType}>类型</span>
                                <span className={styles.barColumnSize}>大小</span>
                            </span>
                        </div>
                        {filteredContents.length > 0 ? (
                            <div
                                aria-label="背包内容"
                                className={styles.backpackListInner}
                                role="listbox"
                            >
                                {filteredContents.map(item => (
                                    <BackpackRow
                                        className={styles.backpackItem}
                                        compact
                                        item={item}
                                        key={item.id}
                                        onDelete={onDelete}
                                        onRename={onRename}
                                    />
                                ))}
                                {showMore && onMore ? (
                                    <button
                                        className={styles.more}
                                        onClick={event => {
                                            event.stopPropagation();
                                            onMore();
                                        }}
                                        type="button"
                                    >
                                        <FormattedMessage
                                            defaultMessage="More"
                                            description="Load more from backpack"
                                            id="gui.backpack.more"
                                        />
                                    </button>
                                ) : null}
                            </div>
                        ) : (
                            <div className={styles.statusMessage}>
                                <div className={styles.stateTitle}>没有找到匹配的内容</div>
                                <div className={styles.stateHint}>
                                    试试其他关键词，或切换回「全部」分类。
                                </div>
                                {hasFilter ? (
                                    <button
                                        className={styles.stateAction}
                                        onClick={event => {
                                            event.stopPropagation();
                                            clearFilters();
                                        }}
                                        type="button"
                                    >
                                        清除筛选
                                    </button>
                                ) : null}
                            </div>
                        )}
                    </>
                )}
            </div>
            {showDropHint ? (
                <div
                    className={styles.dropHint}
                    data-sky-backpack-drop-hint=""
                >
                    <BackpackGlyph
                        aria-hidden="true"
                        size={15}
                        strokeWidth={1.9}
                    />
                    <span>添加到背包</span>
                </div>
            ) : null}
        </div>
    );
};

Backpack.propTypes = {
    blockDragOver: PropTypes.bool,
    containerRef: PropTypes.func,
    contents: PropTypes.arrayOf(PropTypes.shape({
        id: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
        thumbnailUrl: PropTypes.string,
        type: PropTypes.string,
        name: PropTypes.string
    })),
    dragOver: PropTypes.bool,
    error: PropTypes.oneOfType([PropTypes.bool, PropTypes.string]),
    expanded: PropTypes.bool,
    loading: PropTypes.bool,
    onDelete: PropTypes.func,
    onRename: PropTypes.func,
    onMore: PropTypes.func,
    onMouseEnter: PropTypes.func,
    onMouseLeave: PropTypes.func,
    onOpenWindow: PropTypes.func,
    onToggle: PropTypes.func,
    showMore: PropTypes.bool
};

Backpack.defaultProps = {
    blockDragOver: false,
    contents: [],
    dragOver: false,
    expanded: false,
    loading: false,
    showMore: false,
    onMore: null,
    onOpenWindow: null,
    onToggle: null
};

export default Backpack;