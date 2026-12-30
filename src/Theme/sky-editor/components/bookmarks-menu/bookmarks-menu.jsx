/**
 * 书签菜单（SKYEditor 风格）
 * ---------------------------------------------------------------------------
 * 书签记录的是「工作区视角」而不是项目快照：
 *   {scrollX, scrollY, scale, targetId} —— 当前角色 + 画布平移 + 缩放。
 * 所以点击书签只是把视角切回去，不会改动任何积木内容。
 *
 * 数据存放：写进舞台的 comments（一条以 WORKSPACE_BOOKMARKS: 开头的隐藏注释），
 * 随 sb3 一起保存，换电脑打开项目书签还在。持久化逻辑在 lib/workspace-bookmarks。
 *
 * 交互：
 *   - 搜索、按分类分组、分类可折叠；
 *   - 单条书签可改名/改分类/删除；
 *   - 导出 JSON / 导入合并 / 全部清除（两步确认）；
 *   - 快捷键 Ctrl+Alt+T 添加，Ctrl+Alt+1..9 / 0 切换前 10 个书签。
 * ---------------------------------------------------------------------------
 */
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import PropTypes from 'prop-types';
import classNames from 'classnames';

import MenuComponent from '../../../../components/menu/menu.jsx';
import {MenuItem, MenuSection} from '../../../../components/menu/menu.jsx';
import {SkyPopover} from '../../../../components/sky-popover/sky-popover.jsx';
import menuStyles from '../../../../components/menu-bar/menu-bar-menu.css';
import menuBarStyles from '../../../../components/menu-bar/menu-bar.css';
import LazyScratchBlocks from '../../../../lib/tw-lazy-scratch-blocks.js';
import downloadBlob from '../../../../lib/download-blob.js';
import {
    WORKSPACE_BOOKMARKS_DEFAULT_CATEGORY,
    createWorkspaceBookmarksExportData,
    getDefaultWorkspaceBookmarksPayload,
    mergeWorkspaceBookmarksPayload,
    readWorkspaceBookmarksFromStage,
    writeWorkspaceBookmarksToStage
} from '../../../../lib/workspace-bookmarks.js';

import styles from './bookmarks-menu.css';
import {t as skyT} from '../../lib/i18n.js';

const MAX_BOOKMARKS = 20;
const DEFAULT_CATEGORY = WORKSPACE_BOOKMARKS_DEFAULT_CATEGORY;

const BookmarkIcon = () => (
    <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
    >
        <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
    </svg>
);

const CaretIcon = () => (
    <svg
        width="10"
        height="10"
        viewBox="0 0 12 12"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
    >
        <path d="M2.5 4.5L6 8l3.5-3.5" />
    </svg>
);

const BookmarkMenu = ({vm, uiTheme, menuBarPosition}) => {
    const [open, setOpen] = useState(false);
    const anchorRef = useRef(null);
    const [payload, setPayload] = useState(getDefaultWorkspaceBookmarksPayload());
    const [search, setSearch] = useState('');
    const [editingIndex, setEditingIndex] = useState(-1);
    const [editName, setEditName] = useState('');
    const [editCategory, setEditCategory] = useState('');
    const [hint, setHint] = useState('');
    const [confirmClear, setConfirmClear] = useState(false);
    const fileInputRef = useRef(null);

    const stage = useMemo(() => {
        if (!vm || !vm.runtime) return null;
        return vm.runtime.getTargetForStage();
    }, [vm]);

    const load = useCallback(() => {
        if (!stage || !stage.comments) {
            setPayload(getDefaultWorkspaceBookmarksPayload());
            return;
        }
        const stored = readWorkspaceBookmarksFromStage(stage);
        setPayload(stored || getDefaultWorkspaceBookmarksPayload());
    }, [stage]);

    useEffect(() => {
        load();
    }, [load]);

    useEffect(() => {
        if (!vm || !vm.runtime) return undefined;
        const handler = () => load();
        vm.runtime.on('PROJECT_LOADED', handler);
        return () => {
            vm.runtime.off('PROJECT_LOADED', handler);
        };
    }, [vm, load]);

    const persist = useCallback(next => {
        setPayload(next);
        if (!stage || !stage.comments) return;
        writeWorkspaceBookmarksToStage(stage, next);
        if (vm && vm.runtime && vm.runtime.emitProjectChanged) {
            vm.runtime.emitProjectChanged();
        }
    }, [stage, vm]);

    const ensureScratchBlocks = useCallback(() => {
        if (LazyScratchBlocks.isLoaded()) {
            return Promise.resolve(LazyScratchBlocks.get());
        }
        return LazyScratchBlocks.load().then(() => LazyScratchBlocks.get());
    }, []);

    const getCurrentState = useCallback(async () => {
        const ScratchBlocks = await ensureScratchBlocks();
        const workspace = ScratchBlocks.getMainWorkspace();
        if (!workspace) return null;
        const metrics = workspace.getMetrics();
        const target = vm && vm.editingTarget ? vm.editingTarget : null;
        return {
            scrollX: metrics.viewLeft,
            scrollY: metrics.viewTop,
            scale: workspace.scale,
            targetId: target ? target.id : null
        };
    }, [ensureScratchBlocks, vm]);

    const applyState = useCallback(async bookmarkState => {
        if (!bookmarkState || !vm || !vm.runtime) return;
        if (bookmarkState.targetId && bookmarkState.targetId !== (vm.editingTarget && vm.editingTarget.id)) {
            const target = vm.runtime.getTargetById(bookmarkState.targetId);
            if (target) vm.setEditingTarget(bookmarkState.targetId);
        }
        const ScratchBlocks = await ensureScratchBlocks();
        const workspace = ScratchBlocks.getMainWorkspace();
        if (workspace && workspace.scrollbar) {
            workspace.setScale(bookmarkState.scale);
            const metrics = workspace.getMetrics();
            workspace.scrollbar.set(
                bookmarkState.scrollX - metrics.contentLeft,
                bookmarkState.scrollY - metrics.contentTop
            );
        }
    }, [ensureScratchBlocks, vm]);

    const addBookmark = useCallback(async () => {
        if (payload.bookmarks.length >= MAX_BOOKMARKS) {
            setHint(skyT("最多 {p0} 个书签，先删掉一个再添加。", {p0: MAX_BOOKMARKS}));
            return;
        }
        const bookmarkState = await getCurrentState();
        if (!bookmarkState) {
            setHint(skyT("当前没有可记录的工作区。"));
            return;
        }
        const next = {
            bookmarks: payload.bookmarks.concat([{
                name: skyT("书签 {p0}", {p0: payload.bookmarks.length + 1}),
                category: DEFAULT_CATEGORY,
                state: bookmarkState,
                timestamp: Date.now()
            }]),
            categories: payload.categories.length ? payload.categories : [DEFAULT_CATEGORY],
            collapsedCategories: payload.collapsedCategories
        };
        persist(next);
        setHint('');
        setEditingIndex(next.bookmarks.length - 1);
        setEditName(next.bookmarks[next.bookmarks.length - 1].name);
        setEditCategory(DEFAULT_CATEGORY);
    }, [payload, getCurrentState, persist]);

    const switchTo = useCallback(index => {
        const bookmark = payload.bookmarks[index];
        if (!bookmark) return;
        void applyState(bookmark.state);
        setOpen(false);
    }, [payload, applyState]);

    const startEdit = useCallback((index, event) => {
        event.stopPropagation();
        const bookmark = payload.bookmarks[index];
        if (!bookmark) return;
        setEditingIndex(index);
        setEditName(bookmark.name || '');
        setEditCategory(bookmark.category || DEFAULT_CATEGORY);
    }, [payload]);

    const saveEdit = useCallback(event => {
        if (event) event.stopPropagation();
        if (editingIndex < 0) return;
        const name = editName.trim();
        if (!name) return;
        const category = editCategory.trim() || DEFAULT_CATEGORY;
        const bookmarks = payload.bookmarks.map((item, index) => (
            index === editingIndex ? Object.assign({}, item, {name, category}) : item
        ));
        const categories = payload.categories.indexOf(category) === -1 ?
            payload.categories.concat([category]) : payload.categories;
        persist({
            bookmarks,
            categories,
            collapsedCategories: payload.collapsedCategories
        });
        setEditingIndex(-1);
    }, [editingIndex, editName, editCategory, payload, persist]);

    const deleteBookmark = useCallback((index, event) => {
        event.stopPropagation();
        const bookmarks = payload.bookmarks.filter((item, i) => i !== index);
        persist({
            bookmarks,
            categories: payload.categories,
            collapsedCategories: payload.collapsedCategories
        });
        if (editingIndex === index) setEditingIndex(-1);
    }, [payload, persist, editingIndex]);

    const toggleCategory = useCallback(category => {
        const collapsed = payload.collapsedCategories.indexOf(category) === -1 ?
            payload.collapsedCategories.concat([category]) :
            payload.collapsedCategories.filter(item => item !== category);
        persist({
            bookmarks: payload.bookmarks,
            categories: payload.categories,
            collapsedCategories: collapsed
        });
    }, [payload, persist]);

    const exportBookmarks = useCallback(() => {
        const data = createWorkspaceBookmarksExportData(payload);
        downloadBlob('skyeditor-bookmarks.json', new Blob(
            [JSON.stringify(data, null, 2)],
            {type: 'application/json'}
        ));
    }, [payload]);

    const importBookmarks = useCallback(event => {
        const file = event.target.files && event.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
            try {
                const data = JSON.parse(String(reader.result));
                const merged = mergeWorkspaceBookmarksPayload(payload, data);
                persist(merged);
                setHint(skyT("已合并导入的书签。"));
            } catch (e) {
                setHint(skyT("导入失败：文件不是有效的书签 JSON。"));
            }
        };
        reader.readAsText(file);
        event.target.value = '';
    }, [payload, persist]);

    const clearAll = useCallback(event => {
        event.stopPropagation();
        if (!confirmClear) {
            setConfirmClear(true);
            return;
        }
        setConfirmClear(false);
        persist({
            bookmarks: [],
            categories: [DEFAULT_CATEGORY],
            collapsedCategories: []
        });
    }, [confirmClear, persist]);

    // 点击面板外部才收起。面板被 Portal 到 body，不能用 MenuLabel 的
    // 「是否在 label DOM 内」判定，否则搜索框一按下菜单就没了。
    useEffect(() => {
        if (!open) return undefined;
        const handlePointerDown = event => {
            if (anchorRef.current && anchorRef.current.contains(event.target)) return;
            const panel = document.querySelector('[data-sky-bookmarks-popover]');
            if (panel && panel.contains(event.target)) return;
            setOpen(false);
        };
        document.addEventListener('mousedown', handlePointerDown, true);
        return () => document.removeEventListener('mousedown', handlePointerDown, true);
    }, [open]);

    // 快捷键：Ctrl+Alt+T 添加；Ctrl+Alt+1..9 / 0 切换
    useEffect(() => {
        const handler = event => {
            if (!event.ctrlKey || !event.altKey) return;
            if (event.key === 't' || event.key === 'T') {
                event.preventDefault();
                void addBookmark();
                return;
            }
            if (/^[0-9]$/.test(event.key)) {
                event.preventDefault();
                const index = event.key === '0' ? 9 : parseInt(event.key, 10) - 1;
                if (payload.bookmarks[index]) switchTo(index);
            }
        };
        document.addEventListener('keydown', handler);
        return () => document.removeEventListener('keydown', handler);
    }, [addBookmark, payload, switchTo]);

    const filtered = useMemo(() => {
        const term = search.trim().toLowerCase();
        if (!term) return payload.bookmarks;
        return payload.bookmarks.filter(item => (
            (item.name || '').toLowerCase().indexOf(term) !== -1 ||
            (item.category || '').toLowerCase().indexOf(term) !== -1
        ));
    }, [payload, search]);

    const grouped = useMemo(() => {
        const map = new Map();
        filtered.forEach(item => {
            const category = item.category || DEFAULT_CATEGORY;
            if (!map.has(category)) map.set(category, []);
            map.get(category).push(item);
        });
        const categories = payload.categories.slice().sort((a, b) => a.localeCompare(b));
        filtered.forEach(item => {
            const category = item.category || DEFAULT_CATEGORY;
            if (categories.indexOf(category) === -1) categories.push(category);
        });
        return {map, categories};
    }, [filtered, payload.categories]);

    const renderRow = (bookmark, index) => {
        if (editingIndex === index) {
            return (
                <li
                    className={styles.editRow}
                    key={`edit-${index}`}
                    onClick={e => e.stopPropagation()}
                >
                    <input
                        className={styles.editInput}
                        value={editName}
                        onChange={e => setEditName(e.target.value)}
                        onKeyDown={e => {
                            if (e.key === 'Enter') saveEdit(e);
                            if (e.key === 'Escape') setEditingIndex(-1);
                        }}
                        autoFocus
                    />
                    <input
                        className={classNames(styles.editInput, styles.categoryInput)}
                        placeholder={skyT("分类")}
                        value={editCategory}
                        onChange={e => setEditCategory(e.target.value)}
                    />
                    <div className={styles.editActions}>
                        <button
                            className={styles.miniButton}
                            type="button"
                            onClick={saveEdit}
                        >{skyT("保存")}</button>
                        <button
                            className={styles.miniButton}
                            type="button"
                            onClick={e => {
                                e.stopPropagation();
                                setEditingIndex(-1);
                            }}
                        >{skyT("取消")}</button>
                    </div>
                </li>
            );
        }
        const date = bookmark.timestamp ? new Date(bookmark.timestamp).toLocaleDateString() : '';
        return (
            <MenuItem
                className={styles.bookmarkItem}
                key={`bm-${index}-${bookmark.timestamp || 0}`}
                onClick={() => switchTo(index)}
            >
                <div className={styles.bookmarkRow}>
                    <span
                        className={styles.bookmarkName}
                        title={bookmark.name}
                    >{bookmark.name}</span>
                    {date ? <span className={styles.bookmarkDate}>{date}</span> : null}
                    <span className={styles.rowActions}>
                        <button
                            className={styles.iconButton}
                            type="button"
                            title={skyT("改名 / 改分类")}
                            onClick={e => startEdit(index, e)}
                        >{'✎'}</button>
                        <button
                            className={styles.iconButton}
                            type="button"
                            title={skyT("删除书签")}
                            onClick={e => deleteBookmark(index, e)}
                        >{'×'}</button>
                    </span>
                </div>
            </MenuItem>
        );
    };

    return (
        <div
            className={classNames(menuBarStyles.menuBarItem, menuBarStyles.hoverable, {
                [menuBarStyles.active]: open
            })}
            ref={anchorRef}
            role="button"
            tabIndex={0}
            onClick={() => setOpen(prev => !prev)}
            onKeyDown={e => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setOpen(prev => !prev);
                }
            }}
        >
            <span className={styles.labelIcon}><BookmarkIcon /></span>
            <span className={styles.labelText}>{skyT("书签")}</span>
            <span className={styles.labelCaret}><CaretIcon /></span>
            <SkyPopover
                align={menuBarPosition === 'center' ? 'left' : 'right'}
                anchorRef={anchorRef}
                className={menuStyles.menuPopover}
                entrance="menu"
                open={open}
            >
                {/* Portal 内的 click 仍会沿 React 树冒泡到外层书签按钮：
                    在这里截断，避免点击「添加当前位置」等面板内操作把下拉菜单切换关闭。 */}
                <div
                    data-sky-bookmarks-popover=""
                    onClick={e => e.stopPropagation()}
                >
                    <MenuComponent className={menuStyles.menuInPopover}>
                        <li
                            className={styles.searchRow}
                            onClick={e => e.stopPropagation()}
                        >
                            <input
                                className={styles.searchInput}
                                placeholder={skyT("搜索书签…")}
                                value={search}
                                onChange={e => setSearch(e.target.value)}
                            />
                        </li>

                        <MenuItem onClick={() => { void addBookmark(); }}>
                            <span className={styles.addRow}>
                                <span className={styles.plus}>{'＋'}</span>
                                {skyT("添加当前位置")}
                            </span>
                        </MenuItem>

                        {hint ? (
                            <li className={styles.hintRow}>{hint}</li>
                        ) : null}

                        <MenuSection>
                            {filtered.length === 0 ? (
                                <li className={styles.emptyRow}>{
                                    search ? skyT("没有匹配的书签") : skyT("还没有书签：在工作区摆好视角后点「添加当前位置」")
                                }</li>
                            ) : grouped.categories.map(category => {
                                const list = grouped.map.get(category) || [];
                                if (list.length === 0) return null;
                                const collapsed = payload.collapsedCategories.indexOf(category) !== -1;
                                return (
                                    <React.Fragment key={`cat-${category}`}>
                                        <li
                                            className={styles.categoryRow}
                                            onClick={e => {
                                                e.stopPropagation();
                                                toggleCategory(category);
                                            }}
                                        >
                                            <span className={classNames(styles.categoryCaret, {
                                                [styles.categoryCaretCollapsed]: collapsed
                                            })}
                                            ><CaretIcon /></span>
                                            <span className={styles.categoryName}>{category}</span>
                                            <span className={styles.categoryCount}>{list.length}</span>
                                        </li>
                                        {collapsed ? null : list.map(bookmark => (
                                            renderRow(bookmark, payload.bookmarks.indexOf(bookmark))
                                        ))}
                                    </React.Fragment>
                                );
                            })}
                        </MenuSection>

                        <MenuSection>
                            <MenuItem onClick={exportBookmarks}>{skyT("导出书签")}</MenuItem>
                            <MenuItem onClick={() => fileInputRef.current && fileInputRef.current.click()}>
                                {skyT("导入书签")}
                            </MenuItem>
                            <MenuItem onClick={clearAll}>
                                {confirmClear ? skyT("再次点击确认清除") : skyT("清除全部书签")}
                            </MenuItem>
                        </MenuSection>

                        <input
                            accept="application/json,.json"
                            className={styles.hiddenInput}
                            ref={fileInputRef}
                            type="file"
                            onChange={importBookmarks}
                        />
                    </MenuComponent>
                </div>
            </SkyPopover>
        </div>
    );
};

BookmarkMenu.propTypes = {
    vm: PropTypes.object,
    uiTheme: PropTypes.string,
    menuBarPosition: PropTypes.string
};

export default BookmarkMenu;
