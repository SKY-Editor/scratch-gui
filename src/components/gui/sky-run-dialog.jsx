import PropTypes from 'prop-types';
import React, {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState
} from 'react';
import {createPortal} from 'react-dom';

import ThemedWindow from '../tw-themed-window/themed-window.jsx';
import runIcon from './icon--sky-run.svg';
import {
    SKY_RUN_COMMANDS,
    findRunCommand,
    getRunCommandAliasLabel,
    normalizeRunCommand
} from './run-commands.js';
import styles from './sky-run-dialog.css';

export const SKY_RUN_WINDOW_ID = 'skyRunWindow';

const SUGGESTIONS_GAP = 6;
const SUGGESTIONS_VIEWPORT_GAP = 12;
const SUGGESTIONS_MAX_HEIGHT = 214;

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

const SkyRunDialog = ({
    focusRequest,
    onClose,
    onOpenFiles,
    onOpenSettings,
    onOpenTerminal
}) => {
    const contentRef = useRef(null);
    const inputRef = useRef(null);
    const suggestionsRef = useRef(null);

    const [value, setValue] = useState('');
    const [error, setError] = useState('');
    const [suggestionsOpen, setSuggestionsOpen] = useState(false);
    const [activeIndex, setActiveIndex] = useState(-1);
    const [suggestionStyle, setSuggestionStyle] = useState(null);

    const focusInput = useCallback(() => {
        const input = inputRef.current;
        if (input) input.focus({preventScroll: true});
    }, []);

    // 窗口打开或再次被 Alt+R 唤起时，自动把焦点放进输入框，用户可直接输入。
    // 用 rAF 等待窗口完成挂载与首帧布局后再聚焦。
    useEffect(() => {
        let cancelled = false;
        const frame = window.requestAnimationFrame(() => {
            if (!cancelled) focusInput();
        });
        return () => {
            cancelled = true;
            window.cancelAnimationFrame(frame);
        };
    }, [focusInput, focusRequest]);

    // 通过 Dock、窗口切换器或点击标题栏把已打开的运行窗口唤到前台时，
    // 同样把焦点放回输入框；只在“被其它窗口压住 → 成为前台”时触发。
    useEffect(() => {
        const content = contentRef.current;
        const shell = content && content.closest('[data-sky-popover-boundary]');
        if (!shell || typeof MutationObserver === 'undefined') return undefined;
        let wasUnfocused = shell.className.indexOf('win11-unfocused') !== -1;
        const observer = new MutationObserver(() => {
            const isUnfocused = shell.className.indexOf('win11-unfocused') !== -1;
            if (wasUnfocused && !isUnfocused) focusInput();
            wasUnfocused = isUnfocused;
        });
        observer.observe(shell, {attributes: true, attributeFilter: ['class']});
        return () => observer.disconnect();
    }, [focusInput]);

    // 下拉层是窗口的兄弟浮层：位置跟随输入框，但不参与窗口高度计算。
    // 运行窗口变小后仍优先把列表放在窗口外侧，空间不足时向上展开。
    // contentRef 指向窗口内容区，top/bottom 必须取整个 Win11 窗口，
    // 否则向上展开会压住 40px 标题栏。
    const positionSuggestions = useCallback(() => {
        const input = inputRef.current;
        const content = contentRef.current;
        if (!input || !content) return;
        const inputRect = input.getBoundingClientRect();
        const windowNode = content.closest('[data-sky-popover-boundary]');
        const windowRect = (windowNode || content).getBoundingClientRect();
        const viewportWidth = window.innerWidth;
        const viewportHeight = window.innerHeight;
        const width = Math.min(
            inputRect.width,
            Math.max(0, viewportWidth - (SUGGESTIONS_VIEWPORT_GAP * 2))
        );
        const left = clamp(
            inputRect.left,
            SUGGESTIONS_VIEWPORT_GAP,
            Math.max(SUGGESTIONS_VIEWPORT_GAP, viewportWidth - width - SUGGESTIONS_VIEWPORT_GAP)
        );
        const spaceAbove = Math.max(
            0,
            windowRect.top - SUGGESTIONS_GAP - SUGGESTIONS_VIEWPORT_GAP
        );
        const spaceBelow = Math.max(
            0,
            viewportHeight - windowRect.bottom - SUGGESTIONS_GAP - SUGGESTIONS_VIEWPORT_GAP
        );
        const openAbove = spaceAbove >= 160 || spaceAbove >= spaceBelow;
        const available = openAbove ? spaceAbove : spaceBelow;
        const maxHeight = Math.min(
            SUGGESTIONS_MAX_HEIGHT,
            Math.max(96, available)
        );
        const nextStyle = {
            left: `${left}px`,
            width: `${width}px`,
            maxHeight: `${maxHeight}px`
        };
        if (openAbove) {
            nextStyle.bottom = `${viewportHeight - windowRect.top + SUGGESTIONS_GAP}px`;
        } else {
            nextStyle.top = `${windowRect.bottom + SUGGESTIONS_GAP}px`;
        }
        setSuggestionStyle(nextStyle);
    }, []);

    useEffect(() => {
        if (!suggestionsOpen) {
            setSuggestionStyle(null);
            return () => {};
        }

        positionSuggestions();
        window.addEventListener('resize', positionSuggestions);
        window.addEventListener('pointerup', positionSuggestions, true);
        document.addEventListener('scroll', positionSuggestions, true);

        let resizeObserver;
        if (typeof ResizeObserver !== 'undefined' && contentRef.current) {
            resizeObserver = new ResizeObserver(positionSuggestions);
            resizeObserver.observe(contentRef.current);
        }

        return () => {
            window.removeEventListener('resize', positionSuggestions);
            window.removeEventListener('pointerup', positionSuggestions, true);
            document.removeEventListener('scroll', positionSuggestions, true);
            if (resizeObserver) resizeObserver.disconnect();
        };
    }, [positionSuggestions, suggestionsOpen]);

    // 点击窗口以外区域收起命令建议，但不关闭运行窗口本身。
    useEffect(() => {
        if (!suggestionsOpen) return;
        const handlePointerDown = event => {
            const node = contentRef.current;
            const suggestions = suggestionsRef.current;
            if (
                !node ||
                node.contains(event.target) ||
                (suggestions && suggestions.contains(event.target))
            ) return;
            setSuggestionsOpen(false);
            setActiveIndex(-1);
        };
        document.addEventListener('mousedown', handlePointerDown, true);
        return () => document.removeEventListener('mousedown', handlePointerDown, true);
    }, [suggestionsOpen]);

    // Esc：优先收起建议列表，再关闭运行窗口；只在窗口自身有焦点时响应，
    // 避免其他窗口里的 Esc 误关运行窗口。
    useEffect(() => {
        const handleKeyDown = event => {
            if (event.key !== 'Escape' || event.defaultPrevented) return;
            const node = contentRef.current;
            const shell = node && node.closest('[data-sky-popover-boundary]');
            // 运行窗口被其它窗口压住时，Esc 不应越过顶层窗口关闭它。
            if (shell && shell.className.indexOf('win11-unfocused') !== -1) return;
            const active = document.activeElement;
            const target = event.target;
            const activeInside = !!node && !!active && node.contains(active);
            const targetInside = !!node && !!target && node.contains(target);
            const bodyFallback = target === document.body && (!active || active === document.body);
            if (!activeInside && !targetInside && !bodyFallback) return;
            event.preventDefault();
            event.stopPropagation();
            if (suggestionsOpen) {
                setSuggestionsOpen(false);
                setActiveIndex(-1);
                return;
            }
            onClose();
        };
        document.addEventListener('keydown', handleKeyDown);
        return () => document.removeEventListener('keydown', handleKeyDown);
    }, [onClose, suggestionsOpen]);

    const visibleCommands = useMemo(() => {
        const query = normalizeRunCommand(value);
        if (!query) return SKY_RUN_COMMANDS;
        return SKY_RUN_COMMANDS.filter(command => {
            const haystack = [
                command.display,
                command.label,
                ...command.aliases
            ].join(' ').toLowerCase();
            return haystack.indexOf(query) !== -1;
        });
    }, [value]);

    useEffect(() => {
        setActiveIndex(-1);
    }, [value]);

    useEffect(() => {
        setActiveIndex(index => {
            if (!visibleCommands.length) return -1;
            if (index < 0) return index;
            return Math.min(index, visibleCommands.length - 1);
        });
    }, [visibleCommands.length]);

    const executeCommand = useCallback(command => {
        if (!command) return;
        setError('');
        setSuggestionsOpen(false);
        setActiveIndex(-1);
        try {
            switch (command.id) {
            case 'terminal':
                onOpenTerminal();
                break;
            case 'settings':
                onOpenSettings('settings');
                break;
            case 'files':
                onOpenFiles();
                break;
            case 'about':
                onOpenSettings('about');
                break;
            case 'account':
                onOpenSettings('account');
                break;
            default:
                setError('这个功能还没有接入运行窗口。');
                return;
            }
            onClose();
        } catch (actionError) {
            setError(actionError && actionError.message ?
                actionError.message :
                '打开功能失败，请稍后重试。');
        }
    }, [onClose, onOpenFiles, onOpenSettings, onOpenTerminal]);

    const submitCurrent = useCallback(() => {
        const raw = value.trim();
        if (!raw) {
            setError('请输入要打开的功能名称。');
            if (inputRef.current) inputRef.current.focus();
            return;
        }
        const command = findRunCommand(raw);
        if (!command) {
            setError(`找不到“${raw}”。可输入 cmd、settings、file、about 或 account。`);
            if (inputRef.current) inputRef.current.select();
            return;
        }
        executeCommand(command);
    }, [executeCommand, value]);

    const handleSubmit = useCallback(event => {
        event.preventDefault();
        if (suggestionsOpen && activeIndex >= 0 && visibleCommands[activeIndex]) {
            executeCommand(visibleCommands[activeIndex]);
            return;
        }
        submitCurrent();
    }, [activeIndex, executeCommand, submitCurrent, suggestionsOpen, visibleCommands]);

    const handleInputKeyDown = useCallback(event => {
        if (event.isComposing || event.keyCode === 229) return;
        if (event.key === 'ArrowDown') {
            event.preventDefault();
            setSuggestionsOpen(true);
            setActiveIndex(index => (
                visibleCommands.length ? (index + 1) % visibleCommands.length : -1
            ));
            return;
        }
        if (event.key === 'ArrowUp') {
            event.preventDefault();
            setSuggestionsOpen(true);
            setActiveIndex(index => {
                if (!visibleCommands.length) return -1;
                if (index <= 0) return visibleCommands.length - 1;
                return index - 1;
            });
        }
    }, [visibleCommands.length]);

    const handleInputChange = useCallback(event => {
        setValue(event.target.value);
        setError('');
    }, []);

    const handleChevronClick = useCallback(event => {
        event.preventDefault();
        setSuggestionsOpen(open => !open);
        setActiveIndex(-1);
        if (inputRef.current) inputRef.current.focus();
    }, []);

    const handleSuggestionMouseDown = useCallback(event => {
        // 保持输入框焦点，点击后直接执行命令。
        event.preventDefault();
    }, []);

    const handleSuggestionListClick = useCallback(event => {
        const target = event.target && event.target.closest ?
            event.target.closest('[data-run-command-id]') :
            null;
        if (!target) return;
        const command = SKY_RUN_COMMANDS.find(item => (
            item.id === target.getAttribute('data-run-command-id')
        ));
        if (command) executeCommand(command);
    }, [executeCommand]);

    return (
        <>
            <ThemedWindow
                defaultHeight={240}
                defaultWidth={430}
                disableMaximize
                disableMinimize
                disableResize
                disabledMaximizeMode="disabled"
                flushBody
                icon={runIcon}
                id={SKY_RUN_WINDOW_ID}
                initialPlacement="bottom-left"
                neutralTitlebar
                onClose={onClose}
                title="运行"
                windowId={SKY_RUN_WINDOW_ID}
            >
                <div
                    className={styles.window}
                    ref={contentRef}
                >
                    <form
                        aria-label="运行"
                        className={styles.body}
                        onSubmit={handleSubmit}
                    >
                        <div className={styles.intro}>
                            <span className={styles.introIconTile}>
                                <img
                                    alt=""
                                    className={styles.introIcon}
                                    draggable={false}
                                    src={runIcon}
                                />
                            </span>
                            <p
                                className={styles.description}
                                id="sky-run-description"
                            >
                                {'SKYEditor 将根据你输入的名称，为你打开相应的窗口或设置页。'}
                            </p>
                        </div>
                        <div className={styles.fieldRow}>
                            <label
                                className={styles.fieldLabel}
                                htmlFor="sky-run-input"
                            >
                                {'打开('}
                                <span className={styles.accessKey}>{'O'}</span>
                                {'):'}
                            </label>
                            <div className={styles.inputWrap}>
                                <input
                                    accessKey="o"
                                    aria-activedescendant={
                                        activeIndex >= 0 && visibleCommands[activeIndex] ?
                                            `sky-run-option-${visibleCommands[activeIndex].id}` :
                                            null
                                    }
                                    aria-autocomplete="list"
                                    aria-controls="sky-run-suggestions"
                                    aria-describedby={
                                        error ? 'sky-run-error' : 'sky-run-description sky-run-hint'
                                    }
                                    aria-expanded={suggestionsOpen}
                                    aria-haspopup="listbox"
                                    aria-label="打开"
                                    autoComplete="off"
                                    className={styles.input}
                                    data-sky-run-input="true"
                                    id="sky-run-input"
                                    onChange={handleInputChange}
                                    onKeyDown={handleInputKeyDown}
                                    placeholder="输入功能名称，例如 cmd"
                                    ref={inputRef}
                                    spellCheck={false}
                                    type="text"
                                    value={value}
                                />
                                <button
                                    aria-expanded={suggestionsOpen}
                                    aria-label="查看可用命令"
                                    className={styles.comboButton}
                                    data-sky-run-combo="true"
                                    onClick={handleChevronClick}
                                    tabIndex={-1}
                                    title="查看可用命令"
                                    type="button"
                                >
                                    <svg
                                        aria-hidden="true"
                                        height="10"
                                        viewBox="0 0 10 10"
                                        width="10"
                                    >
                                        <path
                                            d="M1.5 3.5 L5 7 L8.5 3.5"
                                            fill="none"
                                            stroke="currentColor"
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            strokeWidth="1.2"
                                        />
                                    </svg>
                                </button>
                            </div>
                        </div>
                        {error ? (
                            <div
                                className={styles.error}
                                data-sky-run-error="true"
                                id="sky-run-error"
                                role="alert"
                            >
                                {error}
                            </div>
                        ) : (
                            <div
                                className={styles.hint}
                                id="sky-run-hint"
                            >
                                {'支持：cmd / settings / file / about / account'}
                            </div>
                        )}
                        <div className={styles.footer}>
                            <span className={styles.footerHint}>
                                {'Enter 执行 · Esc 关闭'}
                            </span>
                            <button
                                className={`${styles.button} ${styles.primaryButton}`}
                                data-sky-run-confirm="true"
                                type="submit"
                            >
                                {'确定'}
                            </button>
                            <button
                                className={styles.button}
                                data-sky-run-cancel="true"
                                onClick={onClose}
                                type="button"
                            >
                                {'取消'}
                            </button>
                        </div>
                    </form>
                </div>
            </ThemedWindow>
            {suggestionsOpen && createPortal((
                <div className={styles.layer}>
                    <div
                        className={styles.suggestions}
                        data-sky-run-suggestions="true"
                        id="sky-run-suggestions"
                        onClick={handleSuggestionListClick}
                        ref={suggestionsRef}
                        role="listbox"
                        style={suggestionStyle || {visibility: 'hidden'}}
                    >
                        {visibleCommands.length === 0 && (
                            <div className={styles.suggestionEmpty}>
                                {'没有匹配的命令'}
                            </div>
                        )}
                        {visibleCommands.map((command, index) => (
                            <button
                                aria-selected={index === activeIndex}
                                className={`${styles.suggestion} ${
                                    index === activeIndex ? styles.suggestionActive : ''
                                }`}
                                data-run-command={command.id}
                                data-run-command-id={command.id}
                                id={`sky-run-option-${command.id}`}
                                key={command.id}
                                onMouseDown={handleSuggestionMouseDown}
                                role="option"
                                type="button"
                            >
                                <span className={styles.suggestionAlias}>
                                    {getRunCommandAliasLabel(command)}
                                </span>
                                <span className={styles.suggestionLabel}>{command.label}</span>
                                <span className={styles.suggestionDescription}>
                                    {command.description}
                                </span>
                            </button>
                        ))}
                    </div>
                </div>
            ), document.body)}
        </>
    );
};

SkyRunDialog.propTypes = {
    focusRequest: PropTypes.number,
    onClose: PropTypes.func.isRequired,
    onOpenFiles: PropTypes.func.isRequired,
    onOpenSettings: PropTypes.func.isRequired,
    onOpenTerminal: PropTypes.func.isRequired
};

SkyRunDialog.defaultProps = {
    focusRequest: 0
};

export default SkyRunDialog;
