/**
 * 还原点窗口（SKYEditor 风格）
 * ---------------------------------------------------------------------------
 * 数据仍由 containers/tw-restore-point-manager.jsx 提供（IndexedDB：TW_RestorePoints v2），
 * 这个文件只做展示与交互，不直接访问数据库。
 *
 * 视觉口径与「文件管理」「SKY Mods」保持一致：纯色中性底、主题变量、
 * 34px 图标块 + 作品名/摘要头部、30px 行高、扁平操作按钮、细滚动条。
 *
 * 交互要点：
 *   - 手动「立即创建」与「刷新」；
 *   - 顶部摘要：条数 + 估算占用；
 *   - 列表带类型徽标（自动 / 手动）、创建时间、大小；
 *   - 逐条「恢复 / 下载 / 删除」，下载先选格式（sb3 / star / rj），
 *     再由容器调用统一的 exportProjectArchive 转写，和「导出作品」完全同源；
 *   - 删除、全部删除、覆盖未保存项目改为窗口内确认条，不弹浏览器原生 confirm；
 *   - 加载中 / 出错（可重试）/ 空列表三种状态都有明确交代。
 * ---------------------------------------------------------------------------
 */
import classNames from 'classnames';
import PropTypes from 'prop-types';
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {defineMessages, injectIntl, intlShape} from 'react-intl';
import {
    AlertTriangle,
    Bookmark,
    Check,
    ChevronDown,
    Clock,
    Download,
    History,
    Info,
    Plus,
    RefreshCw,
    RotateCcw,
    Trash2
} from 'lucide-react';

import ThemedWindow from '../../../../components/tw-themed-window/themed-window.jsx';
import {formatBytes} from '../../../../lib/tw-bytes-utils';
import {
    PROJECT_KIND,
    PROJECT_KIND_LABELS,
    getExportOptionsForProjectKind,
    normalizeProjectKind
} from '../../../../lib/project-formats/export-options';

import restoreIcon from './restore-icon.svg';
import styles from './restore-point-window.css';
import {t as skyT} from '../../lib/i18n.js';

const MINUTE = 1000 * 60;
const INTERVAL_OPTIONS = [MINUTE, MINUTE * 5, MINUTE * 10, MINUTE * 15, MINUTE * 30, -1];
const NOTICE_DURATION = 3200;
const FORMAT_MENU_WIDTH = 312;
const FORMAT_MENU_BASE_HEIGHT = 64;
const FORMAT_MENU_ITEM_HEIGHT = 50;

const messages = defineMessages({
    title: {
        defaultMessage: 'Restore Points',
        description: 'Title of restore point management modal',
        id: 'tw.restorePoints.title'
    }
});

const formatInterval = (intl, interval) => {
    if (interval < 0) return skyT("从不");
    if (interval === MINUTE) return skyT("每分钟");
    if (interval % MINUTE === 0) return skyT("每 {p0} 分钟", {p0: Math.round(interval / MINUTE)});
    return skyT("每 {p0} 毫秒", {p0: interval});
};

const formatTime = created => {
    if (!created) return '—';
    const date = new Date(created * 1000);
    if (Number.isNaN(date.getTime())) return '—';
    const pad = value => String(value).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
        `${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

// formatBytes 是全局工具（返回 1.15KB）；这里补一个空格，和文件管理窗口的
// 「4.2 KB」写法保持一致。
const formatSize = bytes => formatBytes(bytes).replace('KB', ' KB').replace('MB', ' MB');

const resolveProjectKind = kind => normalizeProjectKind(kind) || PROJECT_KIND.TWO_D;

const projectKindLongLabel = kind => skyT(PROJECT_KIND_LABELS[resolveProjectKind(kind)]);

const projectKindShortLabel = kind => {
    const resolved = resolveProjectKind(kind);
    if (resolved === PROJECT_KIND.HYBRID) return skyT("混合");
    if (resolved === PROJECT_KIND.THREE_D) return skyT("3D");
    return skyT("2D");
};

const estimateFormatMenuHeight = projectKind => (
    FORMAT_MENU_BASE_HEIGHT +
    (getExportOptionsForProjectKind(projectKind).length * FORMAT_MENU_ITEM_HEIGHT)
);

const RestorePointWindow = ({
    intl,
    onClose,
    projectTitle,
    interval,
    onChangeInterval,
    onClickCreate,
    onClickRefresh,
    onClickDelete,
    onClickDeleteAll,
    onClickExport,
    onClickLoad,
    isExporting,
    isLoading,
    totalSize,
    restorePoints,
    projectChanged,
    currentProjectKind,
    error
}) => {
    // 窗口内确认条：{kind, id, message}
    const [confirmState, setConfirmState] = useState(null);
    // 下载格式浮层：{id, left, top}
    const [formatMenu, setFormatMenu] = useState(null);
    const [notice, setNotice] = useState(null);
    const formatMenuRef = useRef(null);
    const mountedRef = useRef(true);

    // 自绘自动保存间隔下拉框
    const [intervalMenuOpen, setIntervalMenuOpen] = useState(false);
    const [intervalActiveIndex, setIntervalActiveIndex] = useState(0);
    const intervalFieldRef = useRef(null);
    const intervalButtonRef = useRef(null);

    const intervalOptions = useMemo(() => {
        if (INTERVAL_OPTIONS.indexOf(interval) !== -1) return INTERVAL_OPTIONS;
        // 兼容旧设置中不在预设里的间隔值，保留原值作为末尾选项。
        return [...INTERVAL_OPTIONS, interval];
    }, [interval]);

    const title = projectTitle || skyT("未命名作品");
    const currentKind = resolveProjectKind(currentProjectKind);
    const currentKindLabel = projectKindLongLabel(currentKind);
    const currentKindShort = projectKindShortLabel(currentKind);
    const getKindMismatchText = targetKind => {
        const targetLabel = projectKindLongLabel(targetKind);
        if (targetKind === PROJECT_KIND.HYBRID) {
            return skyT("该还原点为混合项目，当前项目为 {p0}。", {p0: currentKindLabel});
        }
        if (currentKind === PROJECT_KIND.HYBRID) {
            return skyT("该还原点为 {p0}，当前项目为混合项目。", {p0: targetLabel});
        }
        return skyT("该还原点为 {p0}，当前项目为 {p1}。", {
            p0: targetLabel,
            p1: currentKindLabel
        });
    };
    // 默认高度固定为绝对像素；不跟随当前编辑器视口缩放，保证全屏与非全屏
    // 打开还原点窗口时尺寸一致。内容超出时由窗口内部滚动。
    const windowHeight = 620;

    const summary = useMemo(() => {
        const sizeLabel = totalSize > 0 ?
            skyT("占用 {p0}", {p0: formatSize(totalSize)}) :
            skyT("尚未占用空间");
        return skyT("{p0} 个还原点 · {p1}", {p0: restorePoints.length, p1: sizeLabel});
    }, [restorePoints.length, totalSize]);

    useEffect(() => () => {
        mountedRef.current = false;
    }, []);

    useEffect(() => {
        if (!notice) return undefined;
        const timer = window.setTimeout(() => setNotice(null), NOTICE_DURATION);
        return () => window.clearTimeout(timer);
    }, [notice]);

    useEffect(() => {
        if (!formatMenu) return undefined;
        const handleMouseDown = event => {
            // 点「下载」按钮自身不算外部点击，交给 onClick 做开关切换；
            // 否则 mousedown 先关、click 又开，按钮永远合不上。
            if (event.target && event.target.closest &&
                event.target.closest('[data-sky-restore-download]')) {
                return;
            }
            if (formatMenuRef.current && !formatMenuRef.current.contains(event.target)) {
                setFormatMenu(null);
            }
        };
        const closeMenu = () => setFormatMenu(null);
        document.addEventListener('mousedown', handleMouseDown, true);
        window.addEventListener('scroll', closeMenu, true);
        window.addEventListener('resize', closeMenu);
        return () => {
            document.removeEventListener('mousedown', handleMouseDown, true);
            window.removeEventListener('scroll', closeMenu, true);
            window.removeEventListener('resize', closeMenu);
        };
    }, [formatMenu]);

    // 点下拉框外部时收起菜单
    useEffect(() => {
        if (!intervalMenuOpen) return undefined;
        const handleMouseDown = event => {
            if (intervalFieldRef.current && !intervalFieldRef.current.contains(event.target)) {
                setIntervalMenuOpen(false);
            }
        };
        document.addEventListener('mousedown', handleMouseDown, true);
        return () => document.removeEventListener('mousedown', handleMouseDown, true);
    }, [intervalMenuOpen]);

    // 浮层/确认条打开时，Esc 只关最上层，不把整个窗口关掉。
    useEffect(() => {
        if (!formatMenu && !confirmState && !intervalMenuOpen) return undefined;
        const handleKeyDown = event => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            if (confirmState) {
                setConfirmState(null);
            } else if (formatMenu) {
                setFormatMenu(null);
            } else if (intervalMenuOpen) {
                setIntervalMenuOpen(false);
            }
        };
        window.addEventListener('keydown', handleKeyDown, true);
        return () => window.removeEventListener('keydown', handleKeyDown, true);
    }, [formatMenu, confirmState, intervalMenuOpen]);

    const openIntervalMenu = () => {
        const selectedIndex = intervalOptions.indexOf(interval);
        setIntervalActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);
        setIntervalMenuOpen(true);
    };

    const toggleIntervalMenu = () => {
        if (intervalMenuOpen) {
            setIntervalMenuOpen(false);
        } else {
            openIntervalMenu();
        }
    };

    const chooseInterval = value => {
        setIntervalMenuOpen(false);
        if (value !== interval) {
            // 沿用容器现有事件入参形状，避免改动数据层。
            onChangeInterval({target: {value: String(value)}});
        }
        if (intervalButtonRef.current) intervalButtonRef.current.focus();
    };

    const handleIntervalKeyDown = event => {
        const optionCount = intervalOptions.length;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (!intervalMenuOpen) {
                openIntervalMenu();
                return;
            }
            const delta = event.key === 'ArrowDown' ? 1 : -1;
            setIntervalActiveIndex(index => (index + delta + optionCount) % optionCount);
            return;
        }
        if ((event.key === 'Home' || event.key === 'End') && intervalMenuOpen) {
            event.preventDefault();
            setIntervalActiveIndex(event.key === 'Home' ? 0 : optionCount - 1);
            return;
        }
        if ((event.key === 'Enter' || event.key === ' ') && intervalMenuOpen) {
            event.preventDefault();
            const activeValue = intervalOptions[intervalActiveIndex];
            if (typeof activeValue === 'number') chooseInterval(activeValue);
            return;
        }
        if (event.key === 'Tab' && intervalMenuOpen) {
            setIntervalMenuOpen(false);
        }
    };

    const requestDelete = id => {
        const target = restorePoints.find(item => item.id === id);
        const targetTitle = target && target.title ? target.title : skyT("这个还原点");
        setConfirmState({
            kind: 'delete',
            id,
            message: skyT("删除「{p0}」？删除后无法恢复。", {p0: targetTitle})
        });
    };

    const requestDeleteAll = () => {
        setConfirmState({
            kind: 'deleteAll',
            message: skyT("删除全部还原点？这会清空本机保存的所有快照，无法恢复。")
        });
    };

    const requestLoad = id => {
        const target = restorePoints.find(item => item.id === id);
        const targetKind = resolveProjectKind(target && target.projectKind);
        if (targetKind !== currentKind) {
            setNotice(skyT("无法恢复：{p0}", {p0: getKindMismatchText(targetKind)}));
            return;
        }
        if (projectChanged) {
            setConfirmState({
                kind: 'load',
                id,
                message: skyT("当前项目有未保存的修改，载入还原点会覆盖它们。继续？")
            });
            return;
        }
        onClickLoad(id);
    };

    const runConfirm = () => {
        if (!confirmState) return;
        const {kind, id} = confirmState;
        setConfirmState(null);
        if (kind === 'delete') onClickDelete(id);
        else if (kind === 'deleteAll') onClickDeleteAll();
        else if (kind === 'load') onClickLoad(id);
    };

    const openFormatMenu = (event, id) => {
        const rect = event.currentTarget.getBoundingClientRect();
        const target = restorePoints.find(item => item.id === id);
        const menuHeight = estimateFormatMenuHeight(target && target.projectKind);
        const maxLeft = window.innerWidth - FORMAT_MENU_WIDTH - 8;
        let left = Math.min(Math.max(8, rect.right - FORMAT_MENU_WIDTH), Math.max(8, maxLeft));
        let top = rect.bottom + 4;
        if (top + menuHeight > window.innerHeight - 8) {
            top = Math.max(8, rect.top - menuHeight - 4);
        }
        setNotice(null);
        setFormatMenu(state => (
            state && state.id === id ? null : {id, left, top}
        ));
    };

    const handlePickFormat = option => {
        if (!formatMenu) return;
        const {id} = formatMenu;
        const target = restorePoints.find(item => item.id === id);
        const targetKind = resolveProjectKind(target && target.projectKind);
        if (!getExportOptionsForProjectKind(targetKind).some(item => item.value === option.value)) {
            setFormatMenu(null);
            setNotice(skyT("无法下载：{p0}不支持 {p1} 格式。", {
                p0: projectKindLongLabel(targetKind),
                p1: option.badge
            }));
            return;
        }
        const baseTitle = target && target.title ? target.title : skyT("还原点");
        const filename = `${baseTitle}${option.extension}`;
        setFormatMenu(null);
        setNotice(skyT("正在导出 {p0}…", {p0: filename}));
        Promise.resolve(onClickExport(id, option.value))
            .then(() => {
                if (mountedRef.current) setNotice(skyT("已下载 {p0}", {p0: filename}));
            })
            .catch(exportError => {
                if (mountedRef.current) {
                    setNotice(skyT("下载失败：{p0}", {p0: exportError && exportError.message ? exportError.message : exportError}));
                }
            });
    };

    const renderState = (stateTitle, stateDetail, action, variant) => (
        <div className={styles.state}>
            <span className={classNames(styles.stateIcon, {
                [styles.stateIconError]: variant === 'error'
            })}>
                {variant === 'error' ? (
                    <AlertTriangle
                        size={24}
                        strokeWidth={1.7}
                        aria-hidden
                        focusable={false}
                    />
                ) : (
                    <History
                        size={24}
                        strokeWidth={1.7}
                        aria-hidden
                        focusable={false}
                    />
                )}
            </span>
            <div className={styles.stateTitle}>{stateTitle}</div>
            {stateDetail && <div className={styles.stateDetail}>{stateDetail}</div>}
            {action}
        </div>
    );

    const renderRows = () => {
        if (error) {
            return renderState(
                skyT("还原点读取失败"),
                error,
                <button
                    className={styles.secondaryButton}
                    type="button"
                    onClick={onClickRefresh}
                >{skyT("重试")}</button>,
                'error'
            );
        }
        if (isLoading) {
            return renderState(skyT("正在读取还原点…"), skyT("列表会在读取完成后自动出现。"));
        }
        if (restorePoints.length === 0) {
            return renderState(
                skyT("还没有还原点"),
                skyT("可以先存一个快照，之后编辑过程中也会按间隔自动保存。"),
                <button
                    className={styles.primaryButton}
                    type="button"
                    onClick={onClickCreate}
                >
                    <Plus
                        size={14}
                        aria-hidden
                        focusable={false}
                    />
                    {skyT("立即创建")}
                </button>
            );
        }
        return restorePoints.map(restorePoint => {
            const isAuto = restorePoint.type === 0;
            const exporting = isExporting(restorePoint.id);
            const menuOpen = Boolean(formatMenu && formatMenu.id === restorePoint.id);
            const pointKind = resolveProjectKind(restorePoint.projectKind);
            const canRestore = pointKind === currentKind;
            const restoreBlockedText = canRestore ? '' :
                skyT("无法恢复：{p0}", {p0: getKindMismatchText(pointKind)});
            return (
                <div
                    className={styles.row}
                    data-sky-restore-row={restorePoint.id}
                    data-sky-restore-kind={pointKind}
                    key={restorePoint.id}
                >
                    <span className={classNames(styles.rowIcon, {
                        [styles.rowIconAuto]: isAuto,
                        [styles.rowIconManual]: !isAuto
                    })}>
                        {isAuto ? (
                            <Clock
                                size={15}
                                strokeWidth={1.8}
                                aria-hidden
                                focusable={false}
                            />
                        ) : (
                            <Bookmark
                                size={15}
                                strokeWidth={1.8}
                                aria-hidden
                                focusable={false}
                            />
                        )}
                    </span>
                    <div className={styles.rowMain}>
                        <div className={styles.rowTitleLine}>
                            <span
                                className={styles.rowTitle}
                                title={restorePoint.title || skyT("未命名作品")}
                            >{restorePoint.title || skyT("未命名项目")}</span>
                            <span className={isAuto ? styles.badgeAuto : styles.badgeManual}>
                                {isAuto ? skyT("自动") : skyT("手动")}
                            </span>
                            <span
                                className={styles.badgeKind}
                                title={projectKindLongLabel(pointKind)}
                            >{projectKindShortLabel(pointKind)}</span>
                        </div>
                        <div className={styles.rowMeta}>
                            <span>{formatTime(restorePoint.created)}</span>
                            <span className={styles.metaDot}>{'·'}</span>
                            <span className={styles.metaSize} title={skyT("项目文件大小（不含共用的造型与声音）")}>
                                {formatSize(restorePoint.projectSize || 0)}
                            </span>
                        </div>
                    </div>
                    <div className={styles.rowActions}>
                        <button
                            className={classNames(styles.actionButton, styles.restoreButton, {
                                [styles.restoreButtonBlocked]: !canRestore
                            })}
                            type="button"
                            title={canRestore ? skyT("恢复到这个版本") : restoreBlockedText}
                            aria-disabled={!canRestore}
                            data-sky-restore-restore=""
                            onClick={() => requestLoad(restorePoint.id)}
                        >
                            <RotateCcw
                                size={14}
                                aria-hidden
                                focusable={false}
                            />
                            {skyT("恢复")}
                        </button>
                        <button
                            className={classNames(styles.actionButton, styles.downloadButton)}
                            type="button"
                            title={skyT("选择格式并下载这个还原点")}
                            data-sky-restore-download=""
                            aria-haspopup="menu"
                            aria-expanded={menuOpen}
                            disabled={exporting}
                            onClick={event => openFormatMenu(event, restorePoint.id)}
                        >
                            <Download
                                size={14}
                                aria-hidden
                                focusable={false}
                            />
                            {exporting ? skyT("处理中…") : skyT("下载")}
                            <ChevronDown
                                size={13}
                                className={classNames(styles.downloadCaret, {
                                    [styles.downloadCaretOpen]: menuOpen
                                })}
                                aria-hidden
                                focusable={false}
                            />
                        </button>
                        <button
                            className={styles.deleteButton}
                            type="button"
                            title={skyT("删除这个还原点")}
                            aria-label={skyT("删除这个还原点")}
                            onClick={() => requestDelete(restorePoint.id)}
                        >
                            <Trash2
                                size={15}
                                strokeWidth={1.8}
                                aria-hidden
                                focusable={false}
                            />
                        </button>
                    </div>
                </div>
            );
        });
    };

    const selectedRestorePoint = formatMenu ?
        restorePoints.find(item => item.id === formatMenu.id) : null;
    const menuKind = resolveProjectKind(selectedRestorePoint && selectedRestorePoint.projectKind);
    const menuOptions = getExportOptionsForProjectKind(menuKind);
    const menuScopeText = menuKind === PROJECT_KIND.HYBRID ?
        skyT("仅显示混合项目可用的格式") :
        skyT("仅显示 {p0}可用的格式", {p0: projectKindLongLabel(menuKind)});
    const menuTitle = selectedRestorePoint && selectedRestorePoint.title ?
        selectedRestorePoint.title : skyT("还原点");
    const noticeIsError = Boolean(notice) && (
        notice.indexOf(skyT("下载失败")) === 0 ||
        notice.indexOf(skyT("无法下载")) === 0 ||
        notice.indexOf(skyT("无法恢复")) === 0
    );

    return (
        <ThemedWindow
            flushBody
            height={windowHeight}
            id="restorePointWindow"
            windowId="restore-points"
            icon={restoreIcon}
            onClose={onClose}
            title={intl.formatMessage(messages.title)}
            width={720}
        >
            <div
                className={styles.window}
                data-sky-restore-points=""
            >
                <div className={styles.header}>
                    <div className={styles.headerIdentity}>
                        <span className={styles.headerIcon}>
                            <History
                                size={20}
                                strokeWidth={1.9}
                                aria-hidden
                                focusable={false}
                            />
                        </span>
                        <div className={styles.headerText}>
                            <div
                                className={styles.projectName}
                                title={title}
                            >{title}</div>
                            <div
                                className={styles.headerMeta}
                                title={skyT("包含缩略图与去重后的造型、声音素材")}
                            >
                                {summary}
                                {' · '}
                                {skyT("当前：{p0}", {p0: currentKindShort})}
                                {interval < 0 ? skyT(" · 自动保存已关闭") : ''}
                            </div>
                        </div>
                    </div>
                    <div className={styles.headerActions}>
                        <button
                            className={styles.iconButton}
                            type="button"
                            title={skyT("刷新列表")}
                            aria-label={skyT("刷新列表")}
                            disabled={isLoading}
                            onClick={onClickRefresh}
                        >
                            <RefreshCw
                                size={15}
                                className={isLoading ? styles.spinning : undefined}
                                aria-hidden
                                focusable={false}
                            />
                        </button>
                        <button
                            className={styles.primaryButton}
                            type="button"
                            disabled={isLoading}
                            onClick={onClickCreate}
                        >
                            <Plus
                                size={15}
                                aria-hidden
                                focusable={false}
                            />
                            {skyT("立即创建")}
                        </button>
                    </div>
                </div>

                <div className={styles.toolbar}>
                    <div className={styles.autosaveControl}>
                        <span
                            className={styles.toolbarLabel}
                            id="sky-restore-interval-label"
                        >{skyT("自动保存")}</span>
                        <div
                            ref={intervalFieldRef}
                            className={styles.selectWrap}
                        >
                            <button
                                ref={intervalButtonRef}
                                type="button"
                                className={classNames(styles.intervalTrigger, {
                                    [styles.intervalTriggerOpen]: intervalMenuOpen
                                })}
                                aria-labelledby="sky-restore-interval-label sky-restore-interval-value"
                                aria-haspopup="listbox"
                                aria-expanded={intervalMenuOpen}
                                aria-controls="sky-restore-interval-menu"
                                aria-activedescendant={intervalMenuOpen ?
                                    `sky-restore-interval-option-${intervalActiveIndex}` : undefined}
                                onClick={toggleIntervalMenu}
                                onKeyDown={handleIntervalKeyDown}
                            >
                                <span
                                    className={styles.intervalValue}
                                    id="sky-restore-interval-value"
                                >{formatInterval(intl, interval)}</span>
                                <ChevronDown
                                    size={13}
                                    className={classNames(styles.selectChevron, {
                                        [styles.selectChevronOpen]: intervalMenuOpen
                                    })}
                                    aria-hidden
                                    focusable={false}
                                />
                            </button>
                            {intervalMenuOpen && (
                                <div
                                    className={styles.intervalMenu}
                                    id="sky-restore-interval-menu"
                                    role="listbox"
                                    aria-labelledby="sky-restore-interval-label"
                                    data-sky-restore-interval-menu=""
                                >
                                    {intervalOptions.map((option, index) => {
                                        const selected = option === interval;
                                        return (
                                            <button
                                                key={option}
                                                id={`sky-restore-interval-option-${index}`}
                                                type="button"
                                                role="option"
                                                tabIndex={-1}
                                                aria-selected={selected}
                                                className={classNames(styles.intervalOption, {
                                                    [styles.intervalOptionActive]: index === intervalActiveIndex,
                                                    [styles.intervalOptionSelected]: selected
                                                })}
                                                onMouseDown={event => event.preventDefault()}
                                                onMouseEnter={() => setIntervalActiveIndex(index)}
                                                onClick={() => chooseInterval(option)}
                                            >
                                                <span className={styles.intervalOptionLabel}>
                                                    {formatInterval(intl, option)}
                                                </span>
                                                {selected && (
                                                    <Check
                                                        size={14}
                                                        strokeWidth={2.4}
                                                        className={styles.intervalOptionCheck}
                                                        aria-hidden
                                                        focusable={false}
                                                    />
                                                )}
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    </div>
                    <span className={classNames(styles.toolbarNote, {
                        [styles.toolbarNoteWarn]: interval < 0
                    })}>
                        {interval < 0 ? (
                            <AlertTriangle
                                size={13}
                                aria-hidden
                                focusable={false}
                            />
                        ) : (
                            <Info
                                size={13}
                                aria-hidden
                                focusable={false}
                            />
                        )}
                        <span>
                            {interval < 0 ?
                                skyT("自动还原点已关闭，只有手动创建的快照可用。") :
                                skyT("只存在本机，随时可能被系统清理，不能当正式备份。")}
                        </span>
                    </span>
                </div>

                <div className={styles.listHeader}>
                    <span className={styles.listTitle}>{skyT("已保存的版本")}</span>
                    {!isLoading && !error && (
                        <span className={styles.listCount}>{skyT("{p0} 个", {p0: restorePoints.length})}</span>
                    )}
                </div>

                <div className={styles.listScroll}>
                    {renderRows()}
                </div>

                <div className={styles.footer}>
                    <span
                        className={classNames(styles.footerText, {
                            [styles.footerNotice]: Boolean(notice),
                            [styles.footerError]: noticeIsError
                        })}
                        title={notice || ''}
                    >
                        {notice ? (
                            <span className={styles.footerMessage}>{notice}</span>
                        ) : (
                            <React.Fragment>
                                <Info
                                    size={13}
                                    aria-hidden
                                    focusable={false}
                                />
                                <span className={styles.footerMessage}>
                                    {skyT("多个还原点共用的造型与声音只存一份，总占用会小于各版本之和。")}
                                </span>
                            </React.Fragment>
                        )}
                    </span>
                    <button
                        className={styles.dangerTextButton}
                        type="button"
                        disabled={isLoading || restorePoints.length === 0}
                        onClick={requestDeleteAll}
                    >
                        <Trash2
                            size={13}
                            aria-hidden
                            focusable={false}
                        />
                        {skyT("全部删除")}
                    </button>
                </div>

                {confirmState && (
                    <div
                        className={styles.confirmOverlay}
                        onMouseDown={event => {
                            if (event.target === event.currentTarget) setConfirmState(null);
                        }}
                    >
                        <div
                            className={styles.confirmCard}
                            role="dialog"
                            aria-modal="true"
                        >
                            <div className={styles.confirmTop}>
                                <span className={classNames(styles.confirmIcon, {
                                    [styles.confirmIconAccent]: confirmState.kind === 'load',
                                    [styles.confirmIconDanger]: confirmState.kind !== 'load'
                                })}>
                                    {confirmState.kind === 'load' ? (
                                        <RotateCcw
                                            size={18}
                                            aria-hidden
                                            focusable={false}
                                        />
                                    ) : (
                                        <AlertTriangle
                                            size={18}
                                            aria-hidden
                                            focusable={false}
                                        />
                                    )}
                                </span>
                                <div className={styles.confirmTitle}>{skyT("请确认")}</div>
                            </div>
                            <div className={styles.confirmMessage}>{confirmState.message}</div>
                            <div className={styles.confirmActions}>
                                <button
                                    className={styles.secondaryButton}
                                    type="button"
                                    onClick={() => setConfirmState(null)}
                                >{skyT("取消")}</button>
                                <button
                                    className={confirmState.kind === 'load' ?
                                        styles.primaryButton : styles.dangerButton}
                                    type="button"
                                    onClick={runConfirm}
                                >{skyT("确认")}</button>
                            </div>
                        </div>
                    </div>
                )}

                {formatMenu && createPortal(
                    <div
                        ref={formatMenuRef}
                        className={styles.formatMenuLayer}
                        style={{left: formatMenu.left, top: formatMenu.top}}
                        data-sky-restore-format-menu=""
                    >
                        <div
                            className={styles.formatMenu}
                            role="menu"
                        >
                            <div className={styles.formatMenuHeader}>
                                <div className={styles.formatMenuHeaderRow}>
                                    <span className={styles.formatMenuTitle}>{skyT("下载格式")}</span>
                                    <span
                                        className={styles.formatMenuTarget}
                                        title={menuTitle}
                                    >{menuTitle}</span>
                                </div>
                                <span className={styles.formatMenuScope}>{menuScopeText}</span>
                            </div>
                            {menuOptions.map(option => (
                                <button
                                    className={styles.formatItem}
                                    key={option.value}
                                    type="button"
                                    role="menuitem"
                                    onClick={() => handlePickFormat(option)}
                                >
                                    <span className={styles.formatBadge}>{option.badge}</span>
                                    <span className={styles.formatText}>
                                        <span className={styles.formatTitle}>{option.title}</span>
                                        <span className={styles.formatDesc}>
                                            {`${option.extension} · ${option.description}`}
                                        </span>
                                    </span>
                                    {option.recommended && (
                                        <span className={styles.recommendTag}>{skyT("推荐")}</span>
                                    )}
                                </button>
                            ))}
                        </div>
                    </div>,
                    document.body
                )}
            </div>
        </ThemedWindow>
    );
};

RestorePointWindow.propTypes = {
    intl: intlShape,
    onClose: PropTypes.func.isRequired,
    projectTitle: PropTypes.string,
    interval: PropTypes.number.isRequired,
    onChangeInterval: PropTypes.func.isRequired,
    onClickCreate: PropTypes.func,
    onClickRefresh: PropTypes.func,
    onClickDelete: PropTypes.func.isRequired,
    onClickDeleteAll: PropTypes.func.isRequired,
    onClickExport: PropTypes.func.isRequired,
    onClickLoad: PropTypes.func.isRequired,
    isExporting: PropTypes.func.isRequired,
    isLoading: PropTypes.bool.isRequired,
    totalSize: PropTypes.number.isRequired,
    restorePoints: PropTypes.arrayOf(PropTypes.shape({
        id: PropTypes.number,
        title: PropTypes.string,
        created: PropTypes.number,
        type: PropTypes.number,
        projectSize: PropTypes.number,
        projectKind: PropTypes.oneOf(['2d', '3d', 'hybrid', ''])
    })),
    projectChanged: PropTypes.bool,
    currentProjectKind: PropTypes.oneOf(['2d', '3d', 'hybrid']),
    error: PropTypes.string
};

RestorePointWindow.defaultProps = {
    onClickCreate: null,
    onClickRefresh: null,
    projectTitle: '',
    restorePoints: [],
    projectChanged: false,
    currentProjectKind: '2d'
};

export default injectIntl(RestorePointWindow);
