import React, {useCallback, useEffect, useRef, useState} from 'react';
import PropTypes from 'prop-types';
import '!!style-loader!css-loader!@xterm/xterm/css/xterm.css';

import ThemedWindow from '../../../../components/tw-themed-window/themed-window.jsx';
import {
    formatErrorCodeForTerminal,
    formatErrorCodeListForTerminal,
    formatErrorNameListForTerminal,
    formatErrorRecentForTerminal,
    getErrorCodeInfo,
    recordCrashBreadcrumb,
    reportSkyError,
    resolveErrorCodeQuery,
    subscribeSkyErrors,
    triggerCrash
} from '../../../../lib/crash-diagnostics.js';
import terminalIcon from './icon--sky-terminal.svg';
import styles from './terminal-window.css';
import {t as skyT} from '../../lib/i18n.js';

const WINDOW_ID = 'skyTerminalWindow';

// ANSI 颜色只用于终端语义（错误、路径、弱化提示），不把蓝色主题色带进窗口 UI。
const ANSI_RESET = '\x1b[0m';
const ANSI_DIM = '\x1b[90m';
const ANSI_RED = '\x1b[91m';
const ANSI_PATH = '\x1b[38;5;250m';
const ANSI_BOLD = '\x1b[1m';

const HELP_TEXT = [
    'SKY Terminal 版本 v1.0',
    '',
    '  help                 显示这份帮助',
    '  clear                清空终端显示（也可按 Ctrl+L）',
    '  info                 显示当前作品与工作区信息',
    '  pwd / ls / cd        目录与文件浏览',
    '  cat / touch / rm     读取、创建、删除文件',
    '  mkdir / mv / cp      目录与文件操作',
    '  echo / date / whoami 基础命令',
    '  git ...              Git 操作（输入 git help 查看）',
    '  execute/editor end-          触发蓝屏（- 后接错误名称或代码）',
    '  execute/editor end list      列出所有可用的错误名称',
    '  execute/editor end list 3d   只列出 3D 相关的错误名称',
    '  execute/error list           列出全部错误代码（可加关键字筛选）',
    '  execute/error <代码>         查看某条错误的原因和检查步骤',
    '  execute/error recent         查看本次会话最近发生过的错误',
    '',
    '终端运行在编辑器内置的 workspace 虚拟工作区，目录结构与文件管理器一致：',
    '  workspace/<项目名>/<项目名>.js、背景板、角色.sprite3 ...',
    '已打开作品时，改动工作区的命令执行后会同步回当前作品；',
    '未打开作品时，改动只保留在本次终端会话。',
    '浏览器内没有 curl、python3、tar 等宿主命令。'
].join('\n');

const TERMINAL_THEME = {
    background: '#141619',
    foreground: '#e4e6e9',
    cursor: '#f3f4f5',
    cursorAccent: '#141619',
    selectionBackground: 'rgba(230, 232, 235, 0.22)',
    black: '#1b1e23',
    red: '#d97a7a',
    green: '#9fbf9f',
    yellow: '#d6c08a',
    blue: '#9daebd',
    magenta: '#c0a3bd',
    cyan: '#9dbfbd',
    white: '#d9dce0',
    brightBlack: '#6f767f',
    brightRed: '#e69a9a',
    brightGreen: '#b7d2b7',
    brightYellow: '#e4d3a7',
    brightBlue: '#b4c2cf',
    brightMagenta: '#d4bcd2',
    brightCyan: '#b7d3d1',
    brightWhite: '#f3f4f5'
};

const errorMessage = error => (error && error.message ? error.message : String(error));

// 中文/全角/emoji 在终端里占两列；中间插入、退格、方向键移动都要按显示宽度算列数。
const charWidth = ch => {
    if (!ch) return 0;
    const code = ch.codePointAt(0);
    if (code === 0) return 0;
    if (code < 32 || (code >= 0x7f && code < 0xa0)) return 0;
    if (
        (code >= 0x1100 && code <= 0x115f) ||
        (code >= 0x2e80 && code <= 0xa4cf) ||
        (code >= 0xac00 && code <= 0xd7a3) ||
        (code >= 0xf900 && code <= 0xfaff) ||
        (code >= 0xfe10 && code <= 0xfe6f) ||
        (code >= 0xff00 && code <= 0xff60) ||
        (code >= 0xffe0 && code <= 0xffe6) ||
        (code >= 0x1f300 && code <= 0x1faff) ||
        (code >= 0x20000 && code <= 0x3fffd)
    ) {
        return 2;
    }
    return 1;
};

const displayWidth = text => {
    let width = 0;
    for (const ch of String(text || '')) width += charWidth(ch);
    return width;
};

const statusLabel = status => {
    switch (status) {
    case 'ready':
        return skyT("就绪");
    case 'preparing':
        return skyT("准备中");
    case 'error':
        return skyT("不可用");
    default:
        return skyT("加载中");
    }
};

const parseEditorEnd = command => {
    const trimmed = command.trim();
    // execute/editor end list 3d —— list 后面可以带一个筛选词
    const listMatch = trimmed.match(/^execute\s*\/\s*editor\s+end\s+list(?:\s+(.*))?$/i);
    if (listMatch) {
        return {type: 'list', filter: (listMatch[1] || '').trim()};
    }
    const match = trimmed.match(/^execute\s*\/\s*editor\s+end(?:\s*-\s*(.*)|\s+(.*))?$/i);
    if (!match) return null;
    const query = (match[1] || match[2] || '').trim();
    if (/^list$/i.test(query)) return {type: 'list', filter: ''};
    return {type: 'crash', query};
};

const parseErrorQuery = command => {
    const match = command.match(/^execute\s*\/\s*(?:error|code)(?:\s+(.*))?$/i);
    return match ? (match[1] || '').trim() : null;
};

const SkyTerminalWindow = ({vm, projectTitle, onClose}) => {
    const hostRef = useRef(null);
    const terminalRef = useRef(null);
    const actionsRef = useRef({clear: () => {}});
    const sessionRef = useRef(null);
    // 标题可能因重命名而变化，但终端会话不应该因为重命名被销毁重建。
    const projectTitleRef = useRef(projectTitle);
    projectTitleRef.current = projectTitle;
    const [status, setStatus] = useState('loading');
    const [engineError, setEngineError] = useState('');

    const handleClear = useCallback(() => {
        actionsRef.current.clear();
    }, []);

    // 把键盘焦点交给 xterm 的输入区（隐藏的 helper textarea）。
    // 只有终端窗口本身处于前台时才聚焦，避免异步加载完成时抢走其它窗口的焦点。
    const focusTerminal = useCallback(() => {
        const terminal = terminalRef.current;
        if (!terminal) return;
        const host = hostRef.current;
        const shell = host && host.closest('[data-sky-popover-boundary]');
        if (shell && shell.className.indexOf('win11-unfocused') !== -1) return;
        try {
            terminal.focus();
        } catch (e) {
            // 终端已销毁时忽略。
        }
    }, []);

    // 终端窗口从后台被恢复 / 置顶时，重新把焦点放回终端输入区。
    useEffect(() => {
        const host = hostRef.current;
        const shell = host && host.closest('[data-sky-popover-boundary]');
        if (!shell || typeof MutationObserver === 'undefined') return undefined;
        let wasUnfocused = shell.className.indexOf('win11-unfocused') !== -1;
        const observer = new MutationObserver(() => {
            const isUnfocused = shell.className.indexOf('win11-unfocused') !== -1;
            if (wasUnfocused && !isUnfocused) focusTerminal();
            wasUnfocused = isUnfocused;
        });
        observer.observe(shell, {attributes: true, attributeFilter: ['class']});
        return () => observer.disconnect();
    }, [focusTerminal]);

    useEffect(() => {
        if (sessionRef.current) sessionRef.current.setProjectTitle(projectTitle || '');
    }, [projectTitle]);

    useEffect(() => {
        let disposed = false;
        let terminal = null;
        let fitAddon = null;
        let inputListener = null;
        let resizeObserver = null;
        let errorSubscription = null;

        const disposeTerminal = () => {
            if (resizeObserver) {
                resizeObserver.disconnect();
                resizeObserver = null;
            }
            if (errorSubscription) {
                errorSubscription();
                errorSubscription = null;
            }
            if (inputListener) {
                inputListener.dispose();
                inputListener = null;
            }
            if (terminal) {
                if (terminalRef.current === terminal) terminalRef.current = null;
                try {
                    terminal.dispose();
                } catch (e) {
                    // xterm 已经随窗口卸载时，dispose 可能重复执行；忽略即可。
                }
                terminal = null;
            }
            if (sessionRef.current) {
                try {
                    sessionRef.current.dispose();
                } catch (e) {
                    // ignore
                }
                sessionRef.current = null;
            }
            fitAddon = null;
        };

        actionsRef.current.clear = () => {};

        const boot = async () => {
            try {
                const [xtermModule, fitModule, shellModule] = await Promise.all([
                    import('@xterm/xterm'),
                    import('@xterm/addon-fit'),
                    import('../../../../lib/git/browser-terminal.js')
                ]);
                if (disposed || !hostRef.current) return;

                const {Terminal} = xtermModule;
                const {FitAddon} = fitModule;
                const {createTerminalSession, setShellUser, WORKSPACE_ROOT} = shellModule;

                setStatus('preparing');
                try {
                    const username = vm &&
                        vm.runtime &&
                        vm.runtime.ioDevices &&
                        vm.runtime.ioDevices.userData &&
                        vm.runtime.ioDevices.userData.getUsername ?
                        vm.runtime.ioDevices.userData.getUsername() :
                        '';
                    if (username) setShellUser({local: username});
                } catch (e) {
                    // VM 尚未就绪时保留 shell-user 的 player 兜底。
                }

                const session = createTerminalSession({
                    vm,
                    projectTitle: projectTitleRef.current
                });
                sessionRef.current = session;

                hostRef.current.innerHTML = '';
                terminal = new Terminal({
                    allowTransparency: false,
                    convertEol: true,
                    cursorBlink: true,
                    cursorStyle: 'bar',
                    fontFamily: '"Cascadia Mono", "JetBrains Mono", Consolas, "SFMono-Regular", Menlo, monospace',
                    fontSize: 12,
                    fontWeight: '400',
                    letterSpacing: 0,
                    lineHeight: 1.25,
                    scrollback: 5000,
                    tabStopWidth: 4,
                    theme: TERMINAL_THEME
                });
                fitAddon = new FitAddon();
                terminal.loadAddon(fitAddon);
                terminal.open(hostRef.current);
                terminalRef.current = terminal;
                // 先按真实窗口尺寸 fit，再写入 banner：xterm 的默认 80x24 画布
                // 如果先绘制再缩放，会在顶部残留一行旧画布的字符。
                try {
                    fitAddon.fit();
                } catch (e) {
                    // 窗口尚未完成布局时等下面的 requestAnimationFrame 再 fit。
                }

                let ready = false;
                let commandBusy = false;
                let lineChars = [];
                let cursor = 0;
                let currentDirectory = WORKSPACE_ROOT || '/workspace';
                const commandHistory = [];
                let historyIndex = 0;

                const fit = () => {
                    if (!fitAddon || disposed || !terminal) return;
                    const host = hostRef.current;
                    if (!host || host.clientWidth < 1 || host.clientHeight < 1) return;
                    try {
                        fitAddon.fit();
                        if (terminal.rows > 0) terminal.refresh(0, terminal.rows - 1);
                    } catch (e) {
                        // 窗口正在缩放/隐藏时 fit 可能拿不到尺寸，等下一次 ResizeObserver。
                    }
                };

                const promptAnsi = () => {
                    const label = `${session.getPromptPath(currentDirectory)}>`;
                    return `${ANSI_PATH}${label}${ANSI_RESET} `;
                };

                const prompt = () => {
                    if (!terminal) return;
                    terminal.write(promptAnsi());
                };

                // 整行重绘只用于历史记录、Ctrl+U 等整行替换场景；普通输入/退格走增量写入，
                // 不再每敲一个字就清行重画（之前逐字闪烁的根因）。
                const redraw = () => {
                    if (!terminal) return;
                    const line = lineChars.join('');
                    const suffix = lineChars.slice(cursor).join('');
                    const moveLeft = displayWidth(suffix);
                    terminal.write(
                        `\r\x1b[2K${promptAnsi()}${line}${moveLeft > 0 ? `\x1b[${moveLeft}D` : ''}`
                    );
                };

                const replaceCommandLine = value => {
                    lineChars = Array.from(String(value || ''));
                    cursor = lineChars.length;
                    redraw();
                };

                const moveCursorTo = nextCursor => {
                    if (!terminal || nextCursor < 0 || nextCursor > lineChars.length) return;
                    const oldCol = displayWidth(lineChars.slice(0, cursor).join(''));
                    const newCol = displayWidth(lineChars.slice(0, nextCursor).join(''));
                    const delta = newCol - oldCol;
                    cursor = nextCursor;
                    if (delta > 0) terminal.write(delta === 1 ? '\x1b[C' : `\x1b[${delta}C`);
                    else if (delta < 0) terminal.write(delta === -1 ? '\x1b[D' : `\x1b[${-delta}D`);
                };

                const writeBlock = text => {
                    if (!terminal || !text) return;
                    terminal.write(text);
                    if (!/\n$/.test(text)) terminal.write('\r\n');
                };

                const writeError = message => {
                    if (!terminal || !message) return;
                    terminal.write(`${ANSI_RED}${String(message).replace(/\s+$/, '')}${ANSI_RESET}\r\n`);
                };

                const writeDim = message => {
                    if (!terminal || !message) return;
                    terminal.write(`${ANSI_DIM}${message}${ANSI_RESET}\r\n`);
                };

                // 运行时非致命错误实时同步到终端；不再只能手动 execute/error recent 才看见。
                // 终端命令自身的失败已经由 execute() 打印，不重复刷一遍。
                errorSubscription = subscribeSkyErrors(record => {
                    if (disposed || !terminal || !ready || record.code === 'SKY-TERM-0003') return;
                    const severity = record.info && record.info.severity ? ` · ${record.info.severity}` : '';
                    terminal.write(
                        `\r\n${ANSI_RED}[${record.code}${severity}] ${record.title}${ANSI_RESET}\r\n`
                    );
                    terminal.write(`${ANSI_DIM}${record.message}${ANSI_RESET}\r\n`);
                    if (!commandBusy) redraw();
                });

                const hasLoadedProject = () => {
                    try {
                        return !!(vm && vm.runtime && vm.runtime.getEditingTarget &&
                            vm.runtime.getEditingTarget());
                    } catch (e) {
                        return false;
                    }
                };

                const execute = async () => {
                    if (!terminal) return;
                    const command = lineChars.join('').trim();
                    lineChars = [];
                    cursor = 0;
                    terminal.write('\r\n');
                    if (!command) {
                        prompt();
                        return;
                    }

                    commandHistory.push(command);
                    historyIndex = commandHistory.length;
                    recordCrashBreadcrumb('terminal', command);
                    commandBusy = true;

                    try {
                        const errorQuery = parseErrorQuery(command);
                        if (errorQuery !== null) {
                            const words = errorQuery.split(/\s+/).filter(Boolean);
                            if (!words.length) {
                                writeBlock(formatErrorCodeListForTerminal());
                            } else if (/^list$/i.test(words[0])) {
                                writeBlock(formatErrorCodeListForTerminal(words[1] || ''));
                            } else if (/^recent$/i.test(words[0])) {
                                writeBlock(formatErrorRecentForTerminal());
                            } else {
                                writeBlock(formatErrorCodeForTerminal(errorQuery));
                            }
                            return;
                        }

                        const editorEnd = parseEditorEnd(command);
                        if (editorEnd) {
                            if (editorEnd.type === 'list') {
                                writeBlock(formatErrorNameListForTerminal(editorEnd.filter));
                                return;
                            }
                            const diagnostic = editorEnd.query ?
                                resolveErrorCodeQuery(editorEnd.query) :
                                getErrorCodeInfo('SKY-MANUAL-0001');
                            if (!diagnostic) {
                                writeError(skyT("未找到可触发的错误名称：{p0}", {p0: editorEnd.query}));
                                const suggestion = resolveErrorCodeQuery(
                                    String(editorEnd.query).slice(0, 4)
                                );
                                if (suggestion) {
                                    terminal.write(
                                        skyT("{p0}你是不是要找：{p1} · {p2}{p3}\r\n", {p0: ANSI_DIM, p1: suggestion.code, p2: suggestion.title, p3: ANSI_RESET})
                                    );
                                }
                                writeDim(skyT("执行 execute/editor end list 查看全部可用名称。"));
                                return;
                            }
                            // 蓝屏测试命令也要把"这条错误是什么、为什么、该查什么"先打出来，
                            // 否则测试者只看到屏幕崩了，事后无法回查是哪条代码。
                            writeBlock(formatErrorCodeForTerminal(diagnostic.code));
                            terminal.write(skyT("{p0}正在终止编辑器并生成崩溃日志…{p1}\r\n", {p0: ANSI_RED, p1: ANSI_RESET}));
                            // xterm 的写入是异步刷新的；立刻 triggerCrash 会把整棵界面树换掉，
                            // 上面两行根本来不及显示。留一小段时间让终端先刷出来。
                            setTimeout(() => {
                                triggerCrash({
                                    code: diagnostic.code,
                                    action: 'SKY Terminal',
                                    source: 'terminal',
                                    message: editorEnd.query ?
                                        skyT("终端命令 execute/editor end-{p0} 模拟错误：{p1}", {p0: editorEnd.query, p1: diagnostic.title}) :
                                        skyT("终端命令 execute/editor end- 手动终止编辑器"),
                                    componentStack: skyT("终端命令：{p0}", {p0: command})
                                });
                            }, 1000);
                            return;
                        }

                        if (command === 'clear') {
                            terminal.clear();
                            return;
                        }
                        if (command === 'help') {
                            writeBlock(HELP_TEXT);
                            return;
                        }
                        if (command === 'info') {
                            writeBlock(session.getInfoText(currentDirectory));
                            return;
                        }

                        const result = await session.run(command, currentDirectory);
                        if (disposed || !terminal) return;
                        currentDirectory = result.cwd || currentDirectory;
                        if (result.stdout) writeBlock(result.stdout);
                        if (result.stderr) writeError(result.stderr);
                        if (result.worktreeChanged) {
                            const loaded = hasLoadedProject();
                            if (loaded) {
                                writeDim(skyT("正在同步工作区到当前作品…"));
                            }
                            try {
                                const syncResult = await session.syncPending();
                                if (!disposed && terminal) {
                                    if (syncResult && syncResult.noProject) {
                                        writeDim(skyT("当前没有打开作品，改动只保留在本次终端会话。"));
                                    } else {
                                        if (syncResult && Array.isArray(syncResult.warnings)) {
                                            syncResult.warnings.forEach(warning => writeDim(warning));
                                        }
                                        if (loaded && (!syncResult || syncResult.changed)) {
                                            writeDim(skyT("工作区已同步。"));
                                        }
                                    }
                                }
                            } catch (syncError) {
                                writeError(
                                    skyT("工作区已修改，但同步回当前作品失败（SKY-TERM-0004）：{p0}", {p0: errorMessage(syncError)})
                                );
                                reportSkyError({
                                    code: 'SKY-TERM-0004',
                                    error: syncError instanceof Error ?
                                        syncError : new Error(String(syncError)),
                                    action: `${command}`,
                                    source: 'terminal',
                                    module: 'terminal',
                                    dedupeKey: 'workspace-sync',
                                    silent: true,
                                    details: {command}
                                });
                            }
                        }
                    } catch (error) {
                        // 终端里一条命令失败不该进蓝屏，但必须带代码，方便回查。
                        writeError(errorMessage(error));
                        if (terminal) {
                            writeDim(skyT("错误代码：SKY-TERM-0003"));
                        }
                        reportSkyError({
                            code: 'SKY-TERM-0003',
                            error: error instanceof Error ? error : new Error(String(error)),
                            action: command,
                            source: 'terminal',
                            module: 'terminal',
                            dedupeKey: `cmd:${command}`,
                            silent: true,
                            details: {command, cwd: currentDirectory}
                        });
                    } finally {
                        commandBusy = false;
                        if (!disposed && terminal) {
                            prompt();
                            terminal.focus();
                        }
                    }
                };

                inputListener = terminal.onData(data => {
                    if (!ready || commandBusy || disposed || !terminal) return;
                    if (data === '\r') {
                        const suffixWidth = displayWidth(lineChars.slice(cursor).join(''));
                        if (suffixWidth > 0) terminal.write(suffixWidth === 1 ? '\x1b[C' : `\x1b[${suffixWidth}C`);
                        execute();
                        return;
                    }
                    if (data === '\u0003') {
                        lineChars = [];
                        cursor = 0;
                        terminal.write('^C\r\n');
                        prompt();
                        return;
                    }
                    if (data === '\u000c') {
                        terminal.clear();
                        lineChars = [];
                        cursor = 0;
                        prompt();
                        return;
                    }
                    if (data === '\u0015') {
                        lineChars = [];
                        cursor = 0;
                        redraw();
                        return;
                    }
                    if (data === '\u007f' || data === '\b') {
                        if (!cursor) return;
                        const removed = lineChars[cursor - 1];
                        const width = displayWidth(removed) || 1;
                        const suffixChars = lineChars.slice(cursor);
                        lineChars.splice(cursor - 1, 1);
                        cursor -= 1;
                        const suffix = suffixChars.join('');
                        const suffixWidth = displayWidth(suffix);
                        const colsBack = width + suffixWidth;
                        // 只重写被删字符及其后的内容，并在同一次 write 里把光标移回原位。
                        terminal.write(
                            `\x1b[${width}D${suffix}${' '.repeat(width)}${colsBack > 0 ? `\x1b[${colsBack}D` : ''}`
                        );
                        return;
                    }
                    if (data === '\x1b[3~') {
                        if (cursor >= lineChars.length) return;
                        const removed = lineChars[cursor];
                        const width = displayWidth(removed) || 1;
                        const suffix = lineChars.slice(cursor + 1).join('');
                        const suffixWidth = displayWidth(suffix);
                        lineChars.splice(cursor, 1);
                        const colsBack = suffixWidth + width;
                        terminal.write(
                            `${suffix}${' '.repeat(width)}${colsBack > 0 ? `\x1b[${colsBack}D` : ''}`
                        );
                        return;
                    }
                    if (data === '\x1b[D' || data === '\x1bOD') {
                        if (!cursor) return;
                        const width = displayWidth(lineChars[cursor - 1]) || 1;
                        cursor -= 1;
                        terminal.write(width === 1 ? '\x1b[D' : `\x1b[${width}D`);
                        return;
                    }
                    if (data === '\x1b[C' || data === '\x1bOC') {
                        if (cursor >= lineChars.length) return;
                        const width = displayWidth(lineChars[cursor]) || 1;
                        cursor += 1;
                        terminal.write(width === 1 ? '\x1b[C' : `\x1b[${width}C`);
                        return;
                    }
                    if (data === '\x1b[A' || data === '\x1bOA') {
                        historyIndex = Math.max(0, historyIndex - 1);
                        replaceCommandLine(commandHistory[historyIndex] || '');
                        return;
                    }
                    if (data === '\x1b[B' || data === '\x1bOB') {
                        historyIndex = Math.min(commandHistory.length, historyIndex + 1);
                        replaceCommandLine(commandHistory[historyIndex] || '');
                        return;
                    }
                    if (data === '\x1b[H' || data === '\x1b[1~' || data === '\x1bOH' || data === '\u0001') {
                        moveCursorTo(0);
                        return;
                    }
                    if (data === '\x1b[F' || data === '\x1b[4~' || data === '\x1bOF' || data === '\u0005') {
                        moveCursorTo(lineChars.length);
                        return;
                    }
                    // 普通可打印字符（含粘贴的一整段文本）。末尾追加直接 write(data)，
                    // 中间插入则只重写插入点之后的后缀，不清整行。
                    if (!data.startsWith('\x1b') && !/[\u0000-\u001f\u007f]/.test(data)) {
                        const inserted = Array.from(data);
                        if (cursor === lineChars.length) {
                            lineChars.push(...inserted);
                            cursor = lineChars.length;
                            terminal.write(data);
                            return;
                        }
                        const suffixChars = lineChars.slice(cursor);
                        lineChars = lineChars.slice(0, cursor).concat(inserted, suffixChars);
                        cursor += inserted.length;
                        const suffix = suffixChars.join('');
                        const back = displayWidth(suffix);
                        terminal.write(`${data}${suffix}${back > 0 ? `\x1b[${back}D` : ''}`);
                    }
                });

                resizeObserver = new ResizeObserver(entries => {
                    const rect = entries[0] && entries[0].contentRect;
                    if (rect && rect.width > 0 && rect.height > 0) fit();
                });
                resizeObserver.observe(hostRef.current);

                await new Promise(resolve => requestAnimationFrame(resolve));
                if (disposed || !terminal) return;
                fit();

                terminal.writeln(`${ANSI_BOLD}SKY Terminal 版本 v1.0${ANSI_RESET}`);
                terminal.writeln('SKY Studio 保留所有权利');
                terminal.writeln(`${ANSI_DIM}输入 help 查看可用命令${ANSI_RESET}`);
                terminal.writeln('');
                terminal.writeln(`${ANSI_DIM}工作区已就绪，可执行 ls 查看工作区文件${ANSI_RESET}`);

                if (disposed) return;
                prompt();
                ready = true;
                setStatus('ready');
                fit();
                // 打开终端窗口后默认把键盘焦点放进终端输入区，可直接输入命令。
                focusTerminal();
                requestAnimationFrame(() => {
                    if (!disposed && terminal) {
                        fit();
                        focusTerminal();
                    }
                });
                actionsRef.current.clear = () => {
                    if (!terminal) return;
                    terminal.clear();
                    lineChars = [];
                    cursor = 0;
                    prompt();
                    terminal.focus();
                };

                if (document.fonts && document.fonts.ready) {
                    document.fonts.ready.then(() => {
                        if (!disposed) fit();
                    }).catch(() => {});
                }
            } catch (error) {
                if (!disposed) {
                    setEngineError(`SKY-TERM-0002：${errorMessage(error)}`);
                    setStatus('error');
                    reportSkyError({
                        code: 'SKY-TERM-0002',
                        error: error instanceof Error ? error : new Error(String(error)),
                        action: skyT("终端引擎初始化"),
                        source: 'terminal',
                        module: 'terminal',
                        dedupeKey: 'term-init'
                    });
                }
            }
        };

        boot();

        return () => {
            disposed = true;
            actionsRef.current.clear = () => {};
            disposeTerminal();
        };
    }, [vm, focusTerminal]);

    return (
        <ThemedWindow
            defaultHeight={480}
            defaultWidth={760}
            flushBody
            icon={terminalIcon}
            id={WINDOW_ID}
            onClose={onClose}
            title={skyT("终端")}
            windowId={WINDOW_ID}
        >
            <div
                className={styles.window}
                data-sky-terminal="true"
                data-terminal-status={status}
            >
                <div className={styles.toolbar}>
                    <div className={styles.brand}>
                        <span className={styles.brandTitle}>Terminal</span>
                        <span className={styles.brandTag}>workspace</span>
                    </div>
                    <div className={styles.toolbarActions}>
                        <span className={styles.statusLabel}>
                            <span
                                aria-hidden="true"
                                className={styles.statusDot}
                                data-status={status}
                            />
                            {statusLabel(status)}
                        </span>
                        <button
                            className={styles.clearButton}
                            data-terminal-clear="true"
                            onClick={handleClear}
                            type="button"
                        >
                            {skyT("清屏")}
                        </button>
                    </div>
                </div>
                <div className={styles.terminalArea}>
                    <div className={styles.terminalHost} ref={hostRef}/>
                    {(status === 'loading' || status === 'preparing') ? (
                        <div aria-live="polite" className={styles.overlay}>
                            <span aria-hidden="true" className={styles.overlayDot}/>
                            {status === 'loading' ? skyT("正在加载终端引擎…") : skyT("正在准备工作区…")}
                        </div>
                    ) : null}
                    {status === 'error' ? (
                        <div className={styles.overlay} role="alert">
                            <span className={styles.errorTitle}>{skyT("终端引擎加载失败")}</span>
                            <span className={styles.errorText}>{engineError}</span>
                        </div>
                    ) : null}
                </div>
                <div className={styles.statusBar}>
                    <span className={styles.statusPath}>{skyT("workspace/ · 编辑器工作区")}</span>
                    <span className={styles.statusHint}>{skyT("Enter 执行 · ↑↓ 历史 · Ctrl+C 取消")}</span>
                </div>
            </div>
        </ThemedWindow>
    );
};

SkyTerminalWindow.propTypes = {
    vm: PropTypes.shape({
        runtime: PropTypes.object
    }),
    projectTitle: PropTypes.string,
    onClose: PropTypes.func
};

export default SkyTerminalWindow;