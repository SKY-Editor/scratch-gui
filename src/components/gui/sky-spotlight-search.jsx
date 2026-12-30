import PropTypes from 'prop-types';
import React, {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState
} from 'react';
import ReactDOM from 'react-dom';
import {defineMessages, injectIntl, intlShape} from 'react-intl';

import searchIcon from '../action-menu/icon--search.svg';
import codeIcon from './icon--code.svg';
import costumesIcon from './icon--costumes.svg';
import filesIcon from './icon--sky-files.svg';
import soundsIcon from './icon--sounds.svg';
import settingsIcon from '../menu-bar/icon--settings.svg';
import {
    CUSTOM_TYPES,
    KIND_LABELS,
    MAX_RESULTS,
    SCOPES,
    buildSkySearchIndex,
    filterItemsByScope,
    groupResults,
    revealBlock,
    searchItems
} from './sky-search-index.js';
import getProjectFsLabels from './project-fs/project-fs-labels.js';
import styles from './sky-spotlight-search.css';

const messages = defineMessages({
    placeholder: {
        id: 'gui.gui.spotlightSearchPlaceholder',
        defaultMessage: '搜索项目代码、角色、积木或设置',
        description: 'Placeholder of the unified search panel'
    },
    noMatch: {
        id: 'gui.gui.spotlightSearchNoMatch',
        defaultMessage: '没有找到匹配的内容',
        description: 'Shown when the unified search has no result'
    },
    noContent: {
        id: 'gui.gui.spotlightSearchEmpty',
        defaultMessage: '当前没有可搜索的内容',
        description: 'Shown when there is nothing to search'
    },
    noCustomScope: {
        id: 'gui.gui.spotlightSearchNoCustomScope',
        defaultMessage: '请至少勾选一个搜索范围',
        description: 'Shown when custom scope has no selected type'
    },
    loading: {
        id: 'gui.gui.spotlightSearchLoading',
        defaultMessage: '正在建立搜索索引…',
        description: 'Shown while the search index is being built'
    },
    clear: {
        id: 'gui.gui.spotlightSearchClear',
        defaultMessage: '清空',
        description: 'Tooltip of the clear button'
    },
    customTitle: {
        id: 'gui.gui.spotlightSearchCustomTitle',
        defaultMessage: '自定义搜索范围',
        description: 'Title of the custom scope checkbox panel'
    },
    customAll: {
        id: 'gui.gui.spotlightSearchCustomAll',
        defaultMessage: '全选',
        description: 'Select all custom search types'
    },
    customNone: {
        id: 'gui.gui.spotlightSearchCustomNone',
        defaultMessage: '清空',
        description: 'Clear all custom search types'
    },
    resultCount: {
        id: 'gui.gui.spotlightSearchResultCount',
        defaultMessage: '个结果',
        description: 'Suffix of the result count in the footer'
    }
});

const ALL_CUSTOM_TYPES = CUSTOM_TYPES.map(option => option.id);

const KIND_ICONS = {
    sprite: costumesIcon,
    image: costumesIcon,
    audio: soundsIcon,
    code: codeIcon,
    file: filesIcon,
    setting: settingsIcon
};

const renderHighlighted = (text, query) => {
    const needle = query.trim();
    if (!needle) return text;
    const lowerText = text.toLowerCase();
    const lowerNeedle = needle.toLowerCase();
    const nodes = [];
    let cursor = 0;
    let index = lowerText.indexOf(lowerNeedle);
    let key = 0;
    while (index !== -1) {
        if (index > cursor) nodes.push(text.slice(cursor, index));
        nodes.push(<mark key={`hit-${key++}`}>{text.slice(index, index + lowerNeedle.length)}</mark>);
        cursor = index + lowerNeedle.length;
        index = lowerText.indexOf(lowerNeedle, cursor);
    }
    if (cursor < text.length) nodes.push(text.slice(cursor));
    return nodes;
};

const SkySpotlightSearch = ({
    intl,
    vm,
    projectTitle,
    isHome,
    onClose,
    onOpenSprite,
    onOpenImage,
    onOpenAudio,
    onOpenFile,
    onOpenProjectCode,
    onOpenSetting
}) => {
    const [query, setQuery] = useState('');
    const [scope, setScope] = useState('all');
    const [customTypes, setCustomTypes] = useState(ALL_CUSTOM_TYPES);
    const [searchState, setSearchState] = useState(null);
    // 初始不选中任何结果；只有鼠标悬停或键盘导航时才出现高亮。
    const [activeIndex, setActiveIndex] = useState(null);
    const [entered, setEntered] = useState(false);
    const [closing, setClosing] = useState(false);
    const inputRef = useRef(null);
    const listRef = useRef(null);
    const resultsRef = useRef([]);
    const closingRef = useRef(false);

    const closeSelf = useCallback(() => {
        if (closingRef.current) return;
        closingRef.current = true;
        setClosing(true);
        window.setTimeout(() => onClose(), 220);
    }, [onClose]);

    // 建立索引：项目文件树 + 当前角色积木 + 设置项。同步构建，打开即可搜索。
    const projectLocale = intl && intl.locale;
    const projectLabels = useMemo(
        () => getProjectFsLabels(intl),
        // 与文件管理器一致：只跟随语言标识，避免 intl 对象重建触发索引循环。
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [projectLocale]
    );
    useEffect(() => {
        let cancelled = false;
        const build = () => {
            const next = buildSkySearchIndex({
                vm,
                projectTitle,
                projectLabels,
                // 首页没有当前项目上下文：不要再把隐藏编辑器里的默认 VM 当成
                // 用户项目来索引，否则会出现「未命名项目.js」这种伪结果。
                includeVmProject: !isHome
            });
            if (!cancelled) setSearchState(next);
        };
        build();
        // 打开瞬间 Blockly 可能还在懒加载，稍后补一次索引
        const retry = window.setTimeout(build, 420);
        return () => {
            cancelled = true;
            window.clearTimeout(retry);
        };
    }, [vm, projectTitle, projectLabels, isHome]);

    useEffect(() => {
        const raf = window.requestAnimationFrame(() => setEntered(true));
        return () => window.cancelAnimationFrame(raf);
    }, []);

    const items = searchState ? searchState.items : [];
    const scopedItems = useMemo(
        () => filterItemsByScope(items, scope, customTypes),
        [items, scope, customTypes]
    );
    const results = useMemo(() => searchItems(scopedItems, query), [scopedItems, query]);
    const groups = useMemo(() => groupResults(results), [results]);

    useEffect(() => {
        setActiveIndex(null);
    }, [query, scope, customTypes]);

    useEffect(() => {
        if (activeIndex === null) return;
        const container = listRef.current;
        if (!container) return;
        const node = container.querySelector(`[data-index="${activeIndex}"]`);
        if (node && typeof node.scrollIntoView === 'function') {
            node.scrollIntoView({block: 'nearest'});
        }
    }, [activeIndex, results]);

    const pick = useCallback(item => {
        if (!item) return;
        if (item.kind === 'block') {
            revealBlock(item.blockId);
            closeSelf();
            return;
        }
        if (item.kind === 'sprite') {
            if (item.targetId && onOpenSprite) onOpenSprite(item.targetId);
            closeSelf();
            return;
        }
        if (item.kind === 'image') {
            if (onOpenImage) {
                onOpenImage({
                    targetId: item.targetId,
                    assetIndex: item.assetIndex,
                    fileName: item.fileName
                });
            }
            closeSelf();
            return;
        }
        if (item.kind === 'audio') {
            if (item.targetId && onOpenAudio) onOpenAudio(item.targetId);
            closeSelf();
            return;
        }
        if (item.kind === 'setting') {
            if (onOpenSetting) onOpenSetting(item.tab);
            closeSelf();
            return;
        }
        if (item.kind === 'code' && item.projectId && onOpenProjectCode) {
            onOpenProjectCode(item);
            closeSelf();
            return;
        }
        if (item.nodeId && onOpenFile) onOpenFile(item.nodeId);
        closeSelf();
    }, [closeSelf, onOpenAudio, onOpenFile, onOpenImage, onOpenProjectCode, onOpenSetting, onOpenSprite]);

    useEffect(() => {
        const handleKeyDown = e => {
            if (e.isComposing || e.keyCode === 229) return;
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                closeSelf();
                return;
            }
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                e.stopPropagation();
                setActiveIndex(index => {
                    if (!results.length) return null;
                    if (index === null) return 0;
                    return (index + 1) % results.length;
                });
                return;
            }
            if (e.key === 'ArrowUp') {
                e.preventDefault();
                e.stopPropagation();
                setActiveIndex(index => {
                    if (!results.length) return null;
                    if (index === null) return results.length - 1;
                    return (index - 1 + results.length) % results.length;
                });
                return;
            }
            if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                // 没有默认选中项时，Enter 不替用户擅自打开第一条结果。
                if (activeIndex !== null && results[activeIndex]) pick(results[activeIndex]);
            }
        };
        window.addEventListener('keydown', handleKeyDown, true);
        return () => window.removeEventListener('keydown', handleKeyDown, true);
    }, [activeIndex, closeSelf, pick, results]);

    const readIndexFromEvent = event => {
        const target = event.target && event.target.closest ?
            event.target.closest('[data-index]') :
            null;
        if (!target) return -1;
        const index = Number(target.getAttribute('data-index'));
        return Number.isNaN(index) ? -1 : index;
    };

    const handleListClick = useCallback(event => {
        const index = readIndexFromEvent(event);
        if (index < 0) return;
        const item = resultsRef.current[index];
        if (item) pick(item);
    }, [pick]);

    const handleListHover = useCallback(event => {
        const index = readIndexFromEvent(event);
        if (index < 0) return;
        setActiveIndex(index);
    }, []);

    // 鼠标离开某一项后立即撤销该项的高亮；键盘选中的项不受鼠标移入移出影响。
    const handleItemLeave = useCallback(event => {
        const index = readIndexFromEvent(event);
        if (index < 0) return;
        setActiveIndex(current => (current === index ? null : current));
    }, []);

    const handleInputChange = useCallback(event => {
        setQuery(event.target.value);
    }, []);

    const handleStopMouseDown = useCallback(event => {
        event.stopPropagation();
    }, []);

    const handleClear = useCallback(() => {
        setQuery('');
        if (inputRef.current) inputRef.current.focus();
    }, []);

    const handleScopeClick = useCallback(event => {
        const button = event.currentTarget;
        const nextScope = button && button.getAttribute('data-scope');
        if (nextScope) setScope(nextScope);
    }, []);

    const handleCustomChange = useCallback(event => {
        const type = event.target.value;
        const checked = event.target.checked;
        setCustomTypes(previous => {
            if (checked) {
                if (previous.indexOf(type) !== -1) return previous;
                return previous.concat(type);
            }
            return previous.filter(item => item !== type);
        });
    }, []);

    const handleCustomToggleAll = useCallback(() => {
        setCustomTypes(previous => (
            previous.length === ALL_CUSTOM_TYPES.length ? [] : ALL_CUSTOM_TYPES.slice()
        ));
    }, []);

    resultsRef.current = results;

    const panelClass = [
        styles.panel,
        entered && !closing ? styles.panelOpen : '',
        closing ? styles.panelClosing : ''
    ].filter(Boolean).join(' ');

    let emptyNode = null;
    if (searchState === null) {
        emptyNode = intl.formatMessage(messages.loading);
    } else if (scope === 'custom' && customTypes.length === 0) {
        emptyNode = intl.formatMessage(messages.noCustomScope);
    } else if (!results.length) {
        emptyNode = query.trim() ?
            intl.formatMessage(messages.noMatch) :
            intl.formatMessage(messages.noContent);
    }

    const allCustomSelected = customTypes.length === ALL_CUSTOM_TYPES.length;

    return ReactDOM.createPortal((
        <div
            className={`${styles.overlay} ${closing ? styles.overlayClosing : ''}`}
            onMouseDown={closeSelf}
            role="presentation"
        >
            <div
                aria-label={intl.formatMessage(messages.placeholder)}
                aria-modal="true"
                className={panelClass}
                onMouseDown={handleStopMouseDown}
                role="dialog"
            >
                <div className={styles.searchRow}>
                    <img
                        alt=""
                        className={styles.searchIcon}
                        draggable={false}
                        src={searchIcon}
                    />
                    <input
                        autoComplete="off"
                        className={styles.searchInput}
                        onChange={handleInputChange}
                        placeholder={intl.formatMessage(messages.placeholder)}
                        ref={inputRef}
                        spellCheck={false}
                        type="text"
                        value={query}
                    />
                    {query ? (
                        <button
                            aria-label={intl.formatMessage(messages.clear)}
                            className={styles.clearButton}
                            onClick={handleClear}
                            title={intl.formatMessage(messages.clear)}
                            type="button"
                        >
                            {'\u00d7'}
                        </button>
                    ) : (
                        <span className={styles.escHint}>{'Esc'}</span>
                    )}
                </div>

                <div className={styles.scopeRow}>
                    {SCOPES.map(option => (
                        <button
                            aria-selected={scope === option.id}
                            className={`${styles.scopeButton} ${
                                scope === option.id ? styles.scopeButtonActive : ''
                            }`}
                            data-scope={option.id}
                            key={option.id}
                            onClick={handleScopeClick}
                            role="tab"
                            type="button"
                        >
                            {option.label}
                        </button>
                    ))}
                </div>

                {scope === 'custom' ? (
                    <div className={styles.customPanel}>
                        <div className={styles.customHeader}>
                            <span>{intl.formatMessage(messages.customTitle)}</span>
                            <button
                                className={styles.customToggle}
                                onClick={handleCustomToggleAll}
                                type="button"
                            >
                                {allCustomSelected ?
                                    intl.formatMessage(messages.customNone) :
                                    intl.formatMessage(messages.customAll)}
                            </button>
                        </div>
                        <div className={styles.customGrid}>
                            {CUSTOM_TYPES.map(option => (
                                <label
                                    className={`${styles.customOption} ${
                                        customTypes.indexOf(option.id) !== -1 ?
                                            styles.customOptionChecked : ''
                                    }`}
                                    key={option.id}
                                >
                                    <input
                                        checked={customTypes.indexOf(option.id) !== -1}
                                        className={styles.customCheckbox}
                                        onChange={handleCustomChange}
                                        type="checkbox"
                                        value={option.id}
                                    />
                                    <span>{option.label}</span>
                                </label>
                            ))}
                        </div>
                    </div>
                ) : null}

                <div
                    className={styles.results}
                    onClick={handleListClick}
                    onMouseOver={handleListHover}
                    ref={listRef}
                    role="presentation"
                >
                    {groups.length ? groups.map(group => (
                        <div
                            className={styles.resultGroup}
                            key={group.kind}
                        >
                            <div className={styles.groupHeader}>
                                <span>{group.label}</span>
                                <span className={styles.groupCount}>{group.items.length}</span>
                            </div>
                            {group.items.map(({item, index}) => (
                                <button
                                    className={`${styles.resultItem} ${
                                        index === activeIndex ? styles.resultItemActive : ''
                                    }`}
                                    data-index={index}
                                    key={item.id}
                                    onMouseLeave={handleItemLeave}
                                    type="button"
                                >
                                    <span className={styles.resultIcon}>
                                        {item.thumbnail ? (
                                            <img
                                                alt=""
                                                className={styles.resultThumbnail}
                                                draggable={false}
                                                src={item.thumbnail}
                                            />
                                        ) : item.kind === 'block' ? (
                                            <span
                                                className={styles.blockSwatch}
                                                style={{backgroundColor: item.colour}}
                                            />
                                        ) : (
                                            <img
                                                alt=""
                                                className={styles.kindIcon}
                                                draggable={false}
                                                src={KIND_ICONS[item.kind] || filesIcon}
                                            />
                                        )}
                                    </span>
                                    <span className={styles.resultMain}>
                                        <span className={styles.resultTitle}>
                                            {renderHighlighted(item.title, query)}
                                        </span>
                                        <span className={styles.resultSubtitle}>
                                            {item.subtitle}
                                        </span>
                                    </span>
                                    <span className={styles.resultKind}>
                                        {KIND_LABELS[item.kind] || '结果'}
                                    </span>
                                </button>
                            ))}
                        </div>
                    )) : (
                        <div className={styles.empty}>{emptyNode}</div>
                    )}
                </div>

                <div className={styles.footer}>
                    <span className={styles.footerKeys}>
                        <span className={styles.footerKey}>{'\u2191'}</span>
                        <span className={styles.footerKey}>{'\u2193'}</span>
                        {' 选择'}
                        <span className={styles.footerKey}>{'Enter'}</span>
                        {' 打开'}
                        <span className={styles.footerKey}>{'Esc'}</span>
                        {' 关闭'}
                    </span>
                    <span>
                        {results.length >= MAX_RESULTS ? `${MAX_RESULTS}+` : results.length}
                        {' '}
                        {intl.formatMessage(messages.resultCount)}
                    </span>
                </div>
            </div>
        </div>
    ), document.body);
};

SkySpotlightSearch.propTypes = {
    intl: intlShape.isRequired,
    vm: PropTypes.shape({
        runtime: PropTypes.shape({
            targets: PropTypes.array
        })
    }),
    projectTitle: PropTypes.string,
    isHome: PropTypes.bool,
    onClose: PropTypes.func.isRequired,
    onOpenSprite: PropTypes.func,
    onOpenImage: PropTypes.func,
    onOpenAudio: PropTypes.func,
    onOpenFile: PropTypes.func,
    onOpenProjectCode: PropTypes.func,
    onOpenSetting: PropTypes.func
};

SkySpotlightSearch.defaultProps = {
    vm: null,
    projectTitle: '',
    isHome: false,
    onOpenSprite: null,
    onOpenImage: null,
    onOpenAudio: null,
    onOpenFile: null,
    onOpenProjectCode: null,
    onOpenSetting: null
};

export default injectIntl(SkySpotlightSearch);
