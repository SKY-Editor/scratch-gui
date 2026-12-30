/**
 * KeyboardTab —— 设置窗口 · 快捷键页。
 *
 * 列出 SKYEditor 当前实际绑定的快捷键，并提供本页搜索过滤。
 * 快捷键数据只收录已在源码中确认的入口，不把底层浏览器的默认行为
 * 或未启用的插件快捷键写进列表。
 */
import bowser from 'bowser';
import classNames from 'classnames';
import React, {useCallback, useMemo, useRef, useState} from 'react';
import {FormattedMessage} from 'react-intl';

import pageStyles from '../../../../components/menu-bar/settings-menu.css';
import keyboardIcon from '../../../../components/menu-bar/tw-keyboard.svg';
import {messages} from './settings-messages';
import styles from './keyboard-tab.css';
import {t as skyT} from '../../lib/i18n.js';

const IS_MAC = bowser.mac;

const SHORTCUT_GROUPS = [
    {
        id: 'window',
        title: '窗口与导航',
        description: '无需先打开菜单',
        items: [
            {
                id: 'run',
                action: '打开运行窗口',
                combos: [['Alt', 'R']],
                note: '打开 SKYEditor 运行窗口',
                keywords: '运行 测试 预览 run preview'
            },
            {
                id: 'minimize-all',
                action: '全部最小化 / 恢复',
                combos: [['Alt', 'D']],
                note: '再次按下恢复上一次收起的一批窗口',
                keywords: '最小化 恢复 桌面 窗口 minimize restore'
            },
            {
                id: 'switcher',
                action: '切换已打开的窗口',
                combos: [['Shift', 'Tab']],
                note: '打开后可用 Tab 或方向键切换，Enter 确认',
                keywords: '窗口切换器 切换 窗口 switch tab'
            },
            {
                id: 'search',
                action: '搜索积木',
                combos: [['Ctrl', 'F']],
                note: '打开顶部的积木搜索面板',
                keywords: '查找 搜索 积木 find search'
            },
            {
                id: 'escape',
                action: '关闭菜单 / 退出当前操作',
                combos: [['Esc']],
                note: '退出舞台全屏、取消移动或缩放；最小化窗口不响应',
                keywords: '关闭 取消 退出 全屏 escape'
            }
        ]
    },
    {
        id: 'file',
        title: '文件',
        description: '在编辑器中随时可用',
        items: [
            {
                id: 'save',
                action: '保存项目',
                combos: [['Ctrl', 'S']],
                note: '未绑定本地文件时打开保存窗口',
                keywords: '保存 另存 导出 save'
            },
            {
                id: 'open',
                action: '打开本地项目',
                combos: [['Ctrl', 'O']],
                note: '从电脑选择项目文件',
                keywords: '打开 本地 文件 加载 open'
            }
        ]
    },
    {
        id: 'blocks',
        title: '积木编辑',
        description: '选中积木或积木区获得焦点时生效',
        items: [
            {
                id: 'undo',
                action: '撤销',
                combos: [['Ctrl', 'Z']],
                keywords: '撤销 回退 undo'
            },
            {
                id: 'redo',
                action: '重做',
                combos: [['Ctrl', 'Shift', 'Z'], ['Ctrl', 'Y']],
                keywords: '重做 恢复 redo'
            },
            {
                id: 'copy',
                action: '复制积木',
                combos: [['Ctrl', 'C']],
                keywords: '复制 copy'
            },
            {
                id: 'cut',
                action: '剪切积木',
                combos: [['Ctrl', 'X']],
                keywords: '剪切 cut'
            },
            {
                id: 'paste',
                action: '粘贴积木',
                combos: [['Ctrl', 'V']],
                keywords: '粘贴 paste'
            },
            {
                id: 'delete',
                action: '删除积木',
                combos: [['Delete'], ['Backspace']],
                keywords: '删除 移除 delete backspace'
            }
        ]
    }
];

const TOTAL_SHORTCUT_COUNT = SHORTCUT_GROUPS.reduce(
    (count, group) => count + group.items.length,
    0
);

const MAC_KEY_LABELS = {
    Alt: '⌥',
    Ctrl: '⌘',
    Shift: '⇧'
};

const formatKey = key => (
    IS_MAC && MAC_KEY_LABELS[key] ? MAC_KEY_LABELS[key] : key
);

// 搜索时忽略空格和加号，输入 "ctrl+s" 与 "ctrl s" 都能命中。
const normalizeSearch = value => String(value || '')
    .toLowerCase()
    .replace(/[\s+]/g, '');

const getItemSearchText = item => normalizeSearch([
    item.action,
    item.note,
    item.keywords,
    ...item.combos.flatMap(combo => combo.flatMap(key => [key, formatKey(key)]))
].join(' '));

const filterShortcutGroups = query => {
    const needle = normalizeSearch(query);
    if (!needle) return SHORTCUT_GROUPS;
    return SHORTCUT_GROUPS
        .map(group => ({
            ...group,
            items: group.items.filter(item => (
                normalizeSearch(`${group.title} ${group.description} ${getItemSearchText(item)}`)
                    .indexOf(needle) !== -1
            ))
        }))
        .filter(group => group.items.length > 0);
};

const clearIcon = (
    <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
    >
        <path
            d="M4.5 4.5 11.5 11.5M11.5 4.5 4.5 11.5"
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
            strokeWidth="1.5"
        />
    </svg>
);

const searchIcon = (
    <svg
        aria-hidden="true"
        className={styles.searchIcon}
        viewBox="0 0 20 20"
    >
        <circle
            cx="8.5"
            cy="8.5"
            fill="none"
            r="5.1"
            stroke="currentColor"
            strokeWidth="1.6"
        />
        <path
            d="M12.4 12.4 16.4 16.4"
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
            strokeWidth="1.6"
        />
    </svg>
);

const highlightMatch = (text, query) => {
    const needle = query.trim();
    if (!needle) return text;
    const index = text.toLowerCase().indexOf(needle.toLowerCase());
    if (index === -1) return text;
    return (
        <React.Fragment>
            {text.slice(0, index)}
            <mark className={styles.mark}>
                {text.slice(index, index + needle.length)}
            </mark>
            {text.slice(index + needle.length)}
        </React.Fragment>
    );
};

const KeyboardTab = () => {
    const [query, setQuery] = useState('');
    const inputRef = useRef(null);
    const filteredGroups = useMemo(() => filterShortcutGroups(query), [query]);
    const resultCount = filteredGroups.reduce((count, group) => count + group.items.length, 0);
    const isSearching = query.trim().length > 0;

    const clearSearch = useCallback(() => {
        setQuery('');
        if (inputRef.current) inputRef.current.focus();
    }, []);

    const handleQueryChange = useCallback(event => {
        setQuery(event.target.value);
    }, []);

    const handleSearchKeyDown = useCallback(event => {
        // 有搜索词时 Esc 只清空搜索，不把按键交给窗口层。
        if (event.key === 'Escape' && isSearching) {
            event.preventDefault();
            event.stopPropagation();
            setQuery('');
        }
    }, [isSearching]);

    return (
        <div className={classNames(pageStyles.windowSettings, styles.keyboardPage)}>
            <div className={pageStyles.windowSectionHeader}>
                <img
                    className={pageStyles.windowTabIcon}
                    src={keyboardIcon}
                    draggable={false}
                    width={16}
                    height={16}
                    alt=""
                />
                <FormattedMessage {...messages.keyboardTab} />
                <div className={pageStyles.windowSectionDivider} />
            </div>

            <p className={styles.intro}>
                {skyT("这里列出 SKYEditor 当前已支持的快捷键，输入操作或按键即可快速筛选。")}
            </p>

            <div className={styles.searchField}>
                {searchIcon}
                <input
                    className={styles.searchInput}
                    type="text"
                    value={query}
                    placeholder={skyT("搜索操作或按键…")}
                    aria-label={skyT("搜索快捷键")}
                    autoComplete="off"
                    spellCheck={false}
                    ref={inputRef}
                    onChange={handleQueryChange}
                    onKeyDown={handleSearchKeyDown}
                />
                <span
                    aria-live="polite"
                    className={styles.searchCount}
                >
                    {isSearching ? skyT("{p0} 个结果", {p0: resultCount}) : skyT("{p0} 个快捷键", {p0: TOTAL_SHORTCUT_COUNT})}
                </span>
                {isSearching ? (
                    <button
                        aria-label={skyT("清空搜索")}
                        className={styles.clearButton}
                        title={skyT("清空搜索")}
                        type="button"
                        onClick={clearSearch}
                    >
                        {clearIcon}
                    </button>
                ) : null}
            </div>

            {filteredGroups.length === 0 ? (
                <div className={styles.emptyState}>
                    <span className={styles.emptyTitle}>{skyT("没有找到匹配的快捷键")}</span>
                    <span className={styles.emptyHint}>
                        {skyT("换个关键词试试，例如“窗口”“保存”或“Ctrl+S”。")}
                    </span>
                </div>
            ) : (
                filteredGroups.map(group => (
                    <section
                        className={styles.group}
                        key={group.id}
                    >
                        <div className={styles.groupHead}>
                            <h3 className={styles.groupTitle}>{group.title}</h3>
                            <span className={styles.groupDescription}>{group.description}</span>
                        </div>
                        <div className={styles.groupCard}>
                            {group.items.map(item => (
                                <div
                                    className={styles.shortcutRow}
                                    key={item.id}
                                >
                                    <div className={styles.shortcutText}>
                                        <span className={styles.action}>
                                            {highlightMatch(item.action, query)}
                                        </span>
                                        {item.note ? (
                                            <span className={styles.note}>{item.note}</span>
                                        ) : null}
                                    </div>
                                    <div className={styles.keys}>
                                        {item.combos.map((combo, comboIndex) => (
                                            <React.Fragment key={combo.join('-')}>
                                                {comboIndex > 0 ? (
                                                    <span className={styles.or}>{skyT("或")}</span>
                                                ) : null}
                                                <span className={styles.combo}>
                                                    {combo.map((key, keyIndex) => (
                                                        <React.Fragment key={`${key}-${keyIndex}`}>
                                                            {keyIndex > 0 ? (
                                                                <span
                                                                    aria-hidden="true"
                                                                    className={styles.plus}
                                                                >
                                                                    {'+'}
                                                                </span>
                                                            ) : null}
                                                            <kbd className={styles.key}>
                                                                {formatKey(key)}
                                                            </kbd>
                                                        </React.Fragment>
                                                    ))}
                                                </span>
                                            </React.Fragment>
                                        ))}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </section>
                ))
            )}

            <p className={styles.footerNote}>
                {skyT("提示：在文本输入框中，部分单键快捷键不会触发。")}
            </p>
        </div>
    );
};

export {KeyboardTab};
