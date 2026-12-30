import classNames from 'classnames';
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {t as skyT} from '../../../Theme/sky-editor/lib/i18n.js';
import {normalizeProjectName} from '../project-fs/project-fs-tree.js';
import {cacheRuntimeAssets} from '../project-fs/project-fs-assets.js';
import styles from './project-code-view.css';

const REFRESH_DEBOUNCE_MS = 160;
const INDENT_UNIT = '  ';

// 逐行匹配 JSON/JS 里需要着色的片段：属性名、字符串、数字、布尔、null、标点。
// 属性名是后面紧跟冒号的字符串；其余字符串按普通字符串着色。
const TOKEN_PATTERN = /("(?:\\.|[^"\\])*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false)\b|\b(null)\b|([{}[\],:])/g;

const TOKEN_CLASS_NAMES = {
    key: styles.tokenKey,
    string: styles.tokenString,
    number: styles.tokenNumber,
    boolean: styles.tokenBoolean,
    null: styles.tokenNull,
    punctuation: styles.tokenPunctuation
};

/**
 * 把一行文本切成带类型的着色片段；不命中的文本保持纯文本节点。
 * @param {string} line 单行文本
 * @returns {Array<{type: string, text: string}>} 片段列表
 */
const tokenizeLine = line => {
    const tokens = [];
    if (!line) return tokens;
    TOKEN_PATTERN.lastIndex = 0;
    let cursor = 0;
    let match = TOKEN_PATTERN.exec(line);
    while (match !== null) {
        if (match[0].length === 0) {
            TOKEN_PATTERN.lastIndex += 1;
        } else {
            if (match.index > cursor) {
                tokens.push({
                    type: 'plain',
                    text: line.slice(cursor, match.index)
                });
            }
            if (match[1] !== undefined) {
                if (match[2] !== undefined) {
                    tokens.push({type: 'key', text: match[1]});
                    tokens.push({type: 'punctuation', text: match[2]});
                } else {
                    tokens.push({type: 'string', text: match[1]});
                }
            } else if (match[3] !== undefined) {
                tokens.push({type: 'number', text: match[3]});
            } else if (match[4] !== undefined) {
                tokens.push({type: 'boolean', text: match[4]});
            } else if (match[5] !== undefined) {
                tokens.push({type: 'null', text: match[5]});
            } else if (match[6] !== undefined) {
                tokens.push({type: 'punctuation', text: match[6]});
            }
            cursor = match.index + match[0].length;
        }
        match = TOKEN_PATTERN.exec(line);
    }
    if (cursor < line.length) {
        tokens.push({
            type: 'plain',
            text: line.slice(cursor)
        });
    }
    return tokens;
};

/**
 * 读取当前虚拟机的工程 JSON，整理为 2 空格缩进的文本。
 * 解析失败时保留原始文本，保证任何项目都能看到内容。
 * @param {object} vm Scratch 虚拟机实例
 * @returns {{raw: string, formatted: string, error: ?string, notice: ?string}}
 */
const buildSnapshot = vm => {
    if (!vm || typeof vm.toJSON !== 'function') {
        return {
            raw: '',
            formatted: '',
            error: skyT('未连接到项目，暂时无法读取代码。'),
            notice: null
        };
    }

    let raw;
    try {
        const value = vm.toJSON();
        raw = typeof value === 'string' ? value : JSON.stringify(value);
    } catch (error) {
        return {
            raw: '',
            formatted: '',
            error: skyT('读取项目代码失败：{p0}', {p0: error && error.message ? error.message : String(error)}),
            notice: null
        };
    }

    if (typeof raw !== 'string' || !raw.trim()) {
        return {
            raw: '',
            formatted: '',
            error: skyT('当前项目暂无可显示的代码。'),
            notice: null
        };
    }

    let formatted = raw;
    let notice = null;
    try {
        formatted = JSON.stringify(JSON.parse(raw), null, 2);
    } catch (error) {
        notice = skyT('项目代码不是标准 JSON，已按纯文本显示。');
    }

    return {
        raw,
        formatted,
        error: null,
        notice
    };
};

const getErrorMessage = error => {
    if (typeof error === 'string') return error;
    if (error && error.message) return error.message;
    try {
        return JSON.stringify(error);
    } catch (jsonError) {
        return '';
    }
};

/**
 * 左侧 Dock「代码」标签页内容：编辑当前项目的 .js 文件（与文件管理器同源）。
 *
 * 底层仍是 Scratch 工程 JSON：默认按 2 空格缩进展示并着色；支持直接编辑、
 * Tab / Shift+Tab 缩进、Ctrl+S 或按钮保存（校验 JSON 后重新加载工程）。
 * 切换标签页时保持挂载，未保存草稿不会因为切换标签而丢失。
 * @param {object} props 组件属性
 * @param {object} props.vm Scratch 虚拟机实例
 * @param {string} props.projectTitle 当前项目名称
 * @param {boolean} props.active 当前标签页是否处于激活状态
 * @returns {React.ReactElement} 代码编辑视图
 */
const ProjectCodeView = ({vm, projectTitle, active}) => {
    const [snapshot, setSnapshot] = useState(() => buildSnapshot(vm));
    const [draft, setDraft] = useState(() => snapshot.formatted);
    const [savedText, setSavedText] = useState(() => snapshot.formatted);
    const [saveError, setSaveError] = useState(null);
    const [externalNotice, setExternalNotice] = useState(null);
    const [saving, setSaving] = useState(false);
    const [composing, setComposing] = useState(false);

    const snapshotRef = useRef(snapshot);
    const draftRef = useRef(draft);
    const savedTextRef = useRef(savedText);
    const baselineRawRef = useRef(snapshot.raw);
    const lastTitleRef = useRef(projectTitle);
    const activeRef = useRef(active);
    const savingRef = useRef(false);
    const timerRef = useRef(null);
    const textareaRef = useRef(null);
    const highlightRef = useRef(null);
    const gutterInnerRef = useRef(null);
    const pendingSelectionRef = useRef(null);

    snapshotRef.current = snapshot;
    draftRef.current = draft;
    savedTextRef.current = savedText;
    activeRef.current = active;

    const syncScroll = useCallback(() => {
        const textarea = textareaRef.current;
        if (!textarea) return;
        if (highlightRef.current) {
            highlightRef.current.style.transform =
                `translate(${-textarea.scrollLeft}px, ${-textarea.scrollTop}px)`;
        }
        if (gutterInnerRef.current) {
            gutterInnerRef.current.style.transform = `translateY(${-textarea.scrollTop}px)`;
        }
    }, []);

    const applySnapshot = useCallback((next, {force = false, resetDraft = false} = {}) => {
        const previous = snapshotRef.current;
        if (!force && next.raw === previous.raw && next.error === previous.error) return false;
        snapshotRef.current = next;
        setSnapshot(next);
        const isDirty = draftRef.current !== savedTextRef.current;
        if (!isDirty || resetDraft) {
            baselineRawRef.current = next.raw;
            draftRef.current = next.formatted;
            savedTextRef.current = next.formatted;
            setDraft(next.formatted);
            setSavedText(next.formatted);
            setSaveError(null);
            setExternalNotice(null);
        } else if (next.raw !== previous.raw) {
            setExternalNotice(skyT('项目内容已在其他位置更新；当前草稿尚未保存，保存会覆盖最新内容。'));
        }
        return true;
    }, []);

    const refreshFromVm = useCallback(() => {
        const next = buildSnapshot(vm);
        return applySnapshot(next);
    }, [vm, applySnapshot]);

    const scheduleRefresh = useCallback(() => {
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => {
            timerRef.current = null;
            if (!activeRef.current) return;
            refreshFromVm();
        }, REFRESH_DEBOUNCE_MS);
    }, [refreshFromVm]);

    // 监听工程变化：空闲时自动同步最新内容；有未保存草稿时保留草稿并提示外部更新。
    useEffect(() => {
        const handleProjectChange = () => {
            if (!activeRef.current) return;
            scheduleRefresh();
        };
        if (!vm || typeof vm.on !== 'function') return undefined;
        vm.on('PROJECT_CHANGED', handleProjectChange);
        vm.on('workspaceUpdate', handleProjectChange);
        vm.on('targetsUpdate', handleProjectChange);
        return () => {
            if (timerRef.current) {
                clearTimeout(timerRef.current);
                timerRef.current = null;
            }
            if (typeof vm.removeListener === 'function') {
                vm.removeListener('PROJECT_CHANGED', handleProjectChange);
                vm.removeListener('workspaceUpdate', handleProjectChange);
                vm.removeListener('targetsUpdate', handleProjectChange);
            }
        };
    }, [vm, scheduleRefresh]);

    // 重新激活时同步一次，并让高亮层与输入层滚动位置重新对齐。
    useEffect(() => {
        if (!active) return undefined;
        refreshFromVm();
        const frame = requestAnimationFrame(syncScroll);
        return () => cancelAnimationFrame(frame);
    }, [active, refreshFromVm, syncScroll]);

    // 项目标题变化：若只是重命名则保留草稿；若内容也已切换（切到另一个项目）则丢弃旧草稿。
    useEffect(() => {
        if (lastTitleRef.current === projectTitle) return;
        lastTitleRef.current = projectTitle;
        const next = buildSnapshot(vm);
        const isDirty = draftRef.current !== savedTextRef.current;
        if (isDirty && next.raw !== baselineRawRef.current) {
            applySnapshot(next, {force: true, resetDraft: true});
        } else {
            applySnapshot(next);
        }
    }, [projectTitle, vm, applySnapshot]);

    // 中文草稿更新后恢复待设置的选区/光标（Tab 缩进等程序化编辑），
    // 并在每次内容/输入法状态变化后重新同步高亮层与行号层滚动偏移。
    useEffect(() => {
        const pending = pendingSelectionRef.current;
        const textarea = textareaRef.current;
        if (pending && textarea) {
            pendingSelectionRef.current = null;
            textarea.setSelectionRange(pending.start, pending.end);
        }
        syncScroll();
    }, [draft, composing, syncScroll]);

    const handleDraftChange = useCallback(event => {
        const next = event.target.value;
        draftRef.current = next;
        setDraft(next);
        setSaveError(null);
    }, []);

    const handleCompositionStart = useCallback(() => {
        setComposing(true);
    }, []);

    const handleCompositionEnd = useCallback(() => {
        setComposing(false);
    }, []);

    const handleScroll = useCallback(() => {
        syncScroll();
    }, [syncScroll]);

    const handleSave = useCallback(async () => {
        if (savingRef.current) return;
        const source = draftRef.current;
        if (source === savedTextRef.current) return;
        setSaveError(null);

        let parsed = null;
        try {
            parsed = JSON.parse(source);
        } catch (error) {
            setSaveError(skyT('项目 JSON 解析失败：{p0}', {
                p0: (error && error.message) || skyT('格式不正确')
            }));
            return;
        }
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !Array.isArray(parsed.targets)) {
            setSaveError(skyT('项目 JSON 缺少 targets 数组，无法保存。'));
            return;
        }
        if (!vm || typeof vm.loadProject !== 'function') {
            setSaveError(skyT('当前编辑器版本不支持重新加载项目。'));
            return;
        }

        savingRef.current = true;
        setSaving(true);
        try {
            if (vm.runtime) cacheRuntimeAssets(vm.runtime);
            await vm.loadProject(source);
            const next = buildSnapshot(vm);
            const formatted = next.error ? source : next.formatted;
            const settled = {
                raw: next.raw,
                formatted,
                error: next.error,
                notice: next.notice
            };
            snapshotRef.current = settled;
            baselineRawRef.current = next.raw;
            draftRef.current = formatted;
            savedTextRef.current = formatted;
            setSnapshot(settled);
            setDraft(formatted);
            setSavedText(formatted);
            setSaveError(null);
            setExternalNotice(null);
        } catch (error) {
            setSaveError(skyT('项目 JSON 加载失败：{p0}', {
                p0: getErrorMessage(error) || skyT('未知错误')
            }));
        } finally {
            savingRef.current = false;
            setSaving(false);
        }
    }, [vm]);

    // Ctrl/Cmd+S 保存：必须在原生 keydown 阶段拦截并阻止继续冒泡，
    // 否则菜单栏绑定在 document 上的 Ctrl+S（导出作品窗口）也会被触发。
    useEffect(() => {
        const textarea = textareaRef.current;
        if (!textarea) return undefined;
        const handleSaveShortcut = event => {
            const isModKey = event.ctrlKey || event.metaKey;
            if (isModKey && !event.altKey && typeof event.key === 'string' &&
                event.key.toLowerCase() === 's') {
                event.preventDefault();
                event.stopPropagation();
                handleSave();
            }
        };
        textarea.addEventListener('keydown', handleSaveShortcut, true);
        return () => textarea.removeEventListener('keydown', handleSaveShortcut, true);
    }, [handleSave, snapshot]);

    const handleRevert = useCallback(() => {
        if (savingRef.current) return;
        setSaveError(null);
        const latest = buildSnapshot(vm);
        if (!latest.error) {
            snapshotRef.current = latest;
            baselineRawRef.current = latest.raw;
            draftRef.current = latest.formatted;
            savedTextRef.current = latest.formatted;
            setSnapshot(latest);
            setDraft(latest.formatted);
            setSavedText(latest.formatted);
            setExternalNotice(null);
            return;
        }
        draftRef.current = savedTextRef.current;
        setDraft(savedTextRef.current);
        setExternalNotice(null);
    }, [vm]);

    const handleKeyDown = useCallback(event => {
        const isModKey = event.ctrlKey || event.metaKey;
        if (isModKey && !event.altKey && typeof event.key === 'string' && event.key.toLowerCase() === 's') {
            event.preventDefault();
            event.stopPropagation();
            handleSave();
            return;
        }
        if (event.key !== 'Tab' || event.ctrlKey || event.metaKey || event.altKey) return;
        event.preventDefault();
        const textarea = event.currentTarget;
        const value = draftRef.current;
        const start = textarea.selectionStart;
        const end = textarea.selectionEnd;
        const applyIndent = (nextValue, selectionStart, selectionEnd) => {
            pendingSelectionRef.current = {start: selectionStart, end: selectionEnd};
            draftRef.current = nextValue;
            setDraft(nextValue);
            setSaveError(null);
        };

        if (!event.shiftKey && start === end) {
            const next = value.slice(0, start) + INDENT_UNIT + value.slice(end);
            applyIndent(next, start + INDENT_UNIT.length, start + INDENT_UNIT.length);
            return;
        }

        const lineStart = value.lastIndexOf('\n', start - 1) + 1;
        const endProbe = end > start ? end - 1 : end;
        const nextNewline = value.indexOf('\n', endProbe);
        const blockEnd = nextNewline === -1 ? value.length : nextNewline;
        const block = value.slice(lineStart, blockEnd);
        const lines = block.split('\n');

        if (!event.shiftKey) {
            const nextBlock = lines.map(line => INDENT_UNIT + line).join('\n');
            const next = value.slice(0, lineStart) + nextBlock + value.slice(blockEnd);
            applyIndent(
                next,
                start + INDENT_UNIT.length,
                end + (INDENT_UNIT.length * lines.length)
            );
            return;
        }

        const nextLines = lines.map(line => line.replace(/^ {1,2}/, ''));
        const nextBlock = nextLines.join('\n');
        const next = value.slice(0, lineStart) + nextBlock + value.slice(blockEnd);
        if (lines.length === 1) {
            const removed = lines[0].length - nextLines[0].length;
            applyIndent(
                next,
                Math.max(lineStart, start - removed),
                Math.max(lineStart, end - removed)
            );
        } else {
            applyIndent(next, lineStart, lineStart + nextBlock.length);
        }
    }, [handleSave]);

    const fileName = `${normalizeProjectName(projectTitle)}.js`;
    const dirty = draft !== savedText;
    const hasSource = draft.length > 0 || !snapshot.error;
    const lines = useMemo(
        () => (draft.length > 0 ? draft.split('\n') : ['']).map(tokenizeLine),
        [draft]
    );
    const lineNumbers = useMemo(
        () => Array.from({length: lines.length}, (_, index) => index + 1),
        [lines.length]
    );

    let statusLabel = skyT('已同步');
    let statusClassName = styles.statusPill;
    if (saving) {
        statusLabel = skyT('保存中…');
        statusClassName = classNames(styles.statusPill, styles.statusBusy);
    } else if (saveError) {
        statusLabel = skyT('保存失败');
        statusClassName = classNames(styles.statusPill, styles.statusError);
    } else if (dirty) {
        statusLabel = skyT('未保存');
        statusClassName = classNames(styles.statusPill, styles.statusDirty);
    }

    const headerNode = (
        <div className={styles.header}>
            <div className={styles.fileGroup}>
                <span className={styles.fileBadge} aria-hidden="true">JS</span>
                <span className={styles.fileName} title={fileName}>{fileName}</span>
                {hasSource ? (
                    <span className={statusClassName} data-sky-code-status="true">{statusLabel}</span>
                ) : null}
            </div>
            <div className={styles.actions}>
                {hasSource ? (
                    <span className={styles.lineCount} data-sky-code-lines="true">
                        {skyT('{p0} 行', {p0: lines.length})}
                    </span>
                ) : null}
                {hasSource ? (
                    <button
                        type="button"
                        className={classNames(styles.button, styles.saveButton)}
                        onClick={handleSave}
                        disabled={!dirty || saving}
                        data-sky-code-save="true"
                    >{saving ? skyT('保存中…') : skyT('保存')}</button>
                ) : null}
                {hasSource && dirty ? (
                    <button
                        type="button"
                        className={styles.button}
                        onClick={handleRevert}
                        disabled={saving}
                        data-sky-code-revert="true"
                    >{skyT('还原')}</button>
                ) : null}
            </div>
        </div>
    );

    if (!hasSource) {
        return (
            <section
                className={styles.view}
                aria-label={skyT('项目代码')}
                data-sky-project-code="true"
            >
                {headerNode}
                <div className={styles.empty}>
                    <span className={styles.emptyTitle}>{skyT('代码')}</span>
                    <span>{snapshot.error}</span>
                </div>
            </section>
        );
    }

    return (
        <section
            className={styles.view}
            aria-label={skyT('项目代码')}
            data-sky-project-code="true"
        >
            {headerNode}
            {snapshot.notice ? (
                <div className={classNames(styles.notice, styles.noticeWarn)} role="status">{snapshot.notice}</div>
            ) : null}
            {externalNotice ? (
                <div className={classNames(styles.notice, styles.noticeWarn)} role="status">{externalNotice}</div>
            ) : null}
            {saveError ? (
                <div className={classNames(styles.notice, styles.noticeError)} role="alert">{saveError}</div>
            ) : null}
            <div className={styles.editorShell} data-sky-code-editor="true">
                <div className={styles.gutter} aria-hidden="true">
                    <div ref={gutterInnerRef} className={styles.gutterInner}>
                        {lineNumbers.map(number => (
                            <span key={number} className={styles.lineNumber}>{number}</span>
                        ))}
                    </div>
                </div>
                <div className={styles.codeLayer} aria-hidden="true">
                    <pre
                        ref={highlightRef}
                        className={classNames(styles.highlight, composing ? styles.highlightComposing : null)}
                    ><code>{lines.map((line, lineIndex) => (
                                <span
                                    key={lineIndex}
                                    className={styles.line}
                                    data-line-number={lineIndex + 1}
                                >{line.map((token, tokenIndex) => (
                                        token.type === 'plain' ? token.text : (
                                            <span
                                                key={tokenIndex}
                                                className={TOKEN_CLASS_NAMES[token.type]}
                                                data-token={token.type}
                                            >{token.text}</span>
                                        )
                                    ))}</span>
                            ))}</code></pre>
                </div>
                <textarea
                    ref={textareaRef}
                    className={classNames(styles.editorInput, composing ? styles.editorInputComposing : null)}
                    value={draft}
                    onChange={handleDraftChange}
                    onScroll={handleScroll}
                    onKeyDown={handleKeyDown}
                    onCompositionStart={handleCompositionStart}
                    onCompositionEnd={handleCompositionEnd}
                    spellCheck={false}
                    wrap="off"
                    autoCapitalize="off"
                    autoCorrect="off"
                    autoComplete="off"
                    aria-label={skyT('{p0} 源码', {p0: fileName})}
                    data-sky-code-input="true"
                />
            </div>
        </section>
    );
};

export default ProjectCodeView;