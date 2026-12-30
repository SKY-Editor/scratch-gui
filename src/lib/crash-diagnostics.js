/**
 * SKYEditor 崩溃诊断系统（运行层）
 *
 * 这个文件只负责"跑"：采集日志、分类错误、生成报告、把错误送到崩溃页或浮条。
 * 错误代码、原因、检查步骤本身在 `error-codes.js`，那是唯一真源。
 *
 * 三条原则（这一轮重构的重点）：
 *   1. 不允许静默失败：任何一处失败都要带代码、能查到原因；
 *   2. 不允许"规律性误判"：自动分类只在**脱敏后**的文本上匹配，
 *      构建产物里的 chunk 名（例如 vendors~addon-settings~xxx.js）会被剔除，
 *      否则任何报错都会掉进"扩展与插件"；
 *   3. 代码优先：调用方能给出明确代码时一律用明确代码，不靠猜。
 */

import notificationCenter from './sky-notification-center.js';
import {ERROR_CATALOG, ERROR_CODE_ORDER, groupOf} from './error-codes.js';

const MAX_RECENT_LOGS = 120;
const MAX_RECENT_SKY_ERRORS = 40;
const NON_FATAL_DEDUPE_MS = 4000;

const hashString = value => {
    let hash = 2166136261;
    const text = String(value || '');
    for (let index = 0; index < text.length; index++) {
        hash ^= text.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0)
        .toString(16)
        .toUpperCase()
        .padStart(8, '0');
};

const truncate = (value, maxLength) => {
    const text = String(value || '');
    return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text;
};

const formatValue = value => {
    if (value instanceof Error) {
        return `${value.name}: ${value.message}\n${value.stack || ''}`;
    }
    if (typeof value === 'string') return value;
    if (typeof value === 'undefined') return 'undefined';
    try {
        return JSON.stringify(value);
    } catch (error) {
        return String(value);
    }
};

/**
 * 脱敏：把 URL、文件名和行号从文本里剔除。
 *
 * 为什么必须做：打包后的堆栈长这样
 *   at RenderWebGL.getBounds (http://localhost/js/vendors~addon-settings~xxx.js:196046:18)
 * 其中 "addon" 会让 /扩展|插件|addon/ 命中，把一次渲染崩溃误判成扩展崩溃。
 * 剔除之后只剩 "at RenderWebGL.getBounds ()"，分类才可信。
 * @param {string} text 原始文本
 * @returns {string} 脱敏后的文本
 */
const sanitizeForMatch = text => String(text || '')
    .replace(/https?:\/\/[^\s)'"]+/gi, ' ')
    .replace(/[\w~$.\-/]+\.[cm]?js(?::\d+(?::\d+)?)?/gi, ' ')
    .replace(/blob:[^\s)'"]+/gi, ' ')
    .replace(/\s+/g, ' ');

const recentLogs = [];
let diagnosticsInstalled = false;
let originalConsoleError = null;
let originalConsoleWarn = null;
const crashHandlers = new Set();
const errorSubscribers = new Set();
const recentSkyErrors = [];
const fingerprintCounts = new Map();
const nonFatalThrottle = new Map();
const reportedOnce = new Set();
let pendingCrash = null;
let runtimeCrashInProgress = false;
let lastRuntimeCrashKey = '';
let lastRuntimeCrashAt = 0;

const pushLog = (level, values) => {
    try {
        const text = truncate(values.map(formatValue).join(' '), 6000);
        if (!text) return;
        recentLogs.push({
            time: new Date().toISOString(),
            level,
            text
        });
        if (recentLogs.length > MAX_RECENT_LOGS) recentLogs.shift();
    } catch (error) {
        // 日志采集本身不能影响编辑器。
    }
};

const normalizeRuntimeError = reason => {
    if (reason instanceof Error) return reason;
    if (typeof reason === 'string') return new Error(reason);
    if (reason && typeof reason === 'object') {
        const message = reason.message || reason.error || reason.reason || '';
        const error = new Error(message ? String(message) : '未处理的运行时异常');
        if (reason.name) error.name = String(reason.name);
        if (reason.stack) error.stack = String(reason.stack);
        return error;
    }
    return new Error(`未处理的运行时异常：${String(reason)}`);
};

const IGNORED_RUNTIME_ERRORS = [
    /^Script error\.?$/i,
    /ResizeObserver loop/i,
    /AbortError/i,
    /The operation was aborted/i,
    /signal is aborted/i
];

const isIgnorableRuntimeError = (error, event) => {
    const message = String((error && error.message) || '').trim();
    if (!message) return true;
    if (error && error.name === 'AbortError') return true;
    if (IGNORED_RUNTIME_ERRORS.some(pattern => pattern.test(message))) return true;
    // 扩展/插件 chunk 是可选能力；动态加载失败不应让整个编辑器进入崩溃页。
    // 具体错误仍会由 pushLog 记录，扩展面板会显示“协作面板没有出现”等降级提示。
    if (/addon-entry-[\w-]+\.js/i.test(message) &&
        /ChunkLoadError|Loading chunk/i.test(`${error.name || ''} ${message}`)) {
        return true;
    }
    if (event && typeof event.filename === 'string' &&
        /^(chrome|moz|safari|ms-browser)-extension:/i.test(event.filename)) return true;
    return false;
};

const shouldSkipRuntimeCrash = (error, action, source) => {
    const key = [
        source,
        action,
        String(error.name || ''),
        String(error.message || ''),
        String(error.stack || '').split('\n')[0]
    ].join('|');
    const now = Date.now();
    if (key === lastRuntimeCrashKey && now - lastRuntimeCrashAt < 1200) return true;
    lastRuntimeCrashKey = key;
    lastRuntimeCrashAt = now;
    return false;
};

const shouldSkipNonFatal = (code, dedupeKey) => {
    const key = `${code}|${dedupeKey || ''}`;
    const now = Date.now();
    const last = nonFatalThrottle.get(key) || 0;
    if (now - last < NON_FATAL_DEDUPE_MS) return true;
    nonFatalThrottle.set(key, now);
    // 简单的清理，避免长时间运行后 Map 无限增长
    if (nonFatalThrottle.size > 300) {
        Array.from(nonFatalThrottle.keys())
            .slice(0, 100)
            .forEach(item => {
                nonFatalThrottle.delete(item);
            });
    }
    return false;
};

export const installCrashDiagnostics = () => {
    if (diagnosticsInstalled || typeof window === 'undefined') return;
    diagnosticsInstalled = true;

    try {
        originalConsoleError = console.error;
        originalConsoleWarn = console.warn;
        console.error = (...args) => {
            pushLog('console.error', args);
            originalConsoleError.apply(console, args);
        };
        console.warn = (...args) => {
            pushLog('console.warn', args);
            originalConsoleWarn.apply(console, args);
        };

        window.addEventListener('error', event => {
            // 资源加载失败（img/script/link）没有 error 对象，也不是可渲染的
            // 运行时异常；真正的脚本加载失败会以动态 import 的 Promise
            // 拒绝进入下面的 unhandledrejection。
            if (event.target && event.target !== window && !event.error) return;
            if (!event.error && !event.message) return;

            const error = normalizeRuntimeError(
                event.error || event.message || '未捕获的运行时异常'
            );
            pushLog('window.error', [
                event.message,
                event.error && event.error.stack
            ]);
            if (event.defaultPrevented) return;
            if (isIgnorableRuntimeError(error, event)) return;

            // eslint-disable-next-line no-use-before-define
            reportRuntimeError({
                error,
                action: '未捕获的运行时异常',
                source: 'window',
                componentStack:
                    `window error @ ${event.filename || 'unknown'}:` +
                    `${event.lineno || 0}:${event.colno || 0}`,
                details: {
                    filename: event.filename,
                    lineno: event.lineno,
                    colno: event.colno
                }
            });
        });
        window.addEventListener('unhandledrejection', event => {
            const error = normalizeRuntimeError(event.reason);
            pushLog('unhandledrejection', [
                event.reason && event.reason.message,
                event.reason && event.reason.stack
            ]);
            if (event.defaultPrevented) return;
            if (isIgnorableRuntimeError(error, event)) return;

            // eslint-disable-next-line no-use-before-define
            reportRuntimeError({
                error,
                action: '未处理的 Promise 拒绝',
                source: 'promise',
                componentStack: `Promise rejection @ ${window.location.href}`,
                details: {
                    href: window.location.href
                }
            });
        });
    } catch (error) {
        // 某些嵌入式浏览器不允许改写 console，忽略即可。
    }
};

export const recordCrashBreadcrumb = (category, message) => {
    pushLog('breadcrumb', [`[${category}] ${message}`]);
};

export const getRecentCrashLogs = () => recentLogs.slice();

export const getRecentSkyErrors = () => recentSkyErrors.slice();

export const getErrorCodeInfo = code => {
    if (!code) return null;
    const normalized = String(code)
        .trim()
        .toUpperCase();
    const info = ERROR_CATALOG[normalized];
    return info ? {code: normalized, ...info} : null;
};

const normalizeErrorSearch = value => String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_/\\\-.:]+/g, '');

/**
 * 把终端里输入的错误名称、别名或错误代码解析成错误目录里的项。
 * 支持 exact、包含关系和反向包含，例如“项目保存”“仓库”“SKY-3D-0010”
 * 都能落到对应错误；找不到时返回 null。
 * @param {string} query 终端输入的错误名称、别名或错误代码
 * @returns {object|null} 匹配到的错误目录项，未匹配时为 null
 */
export const resolveErrorCodeQuery = query => {
    const raw = String(query || '').trim();
    if (!raw) return null;
    const normalized = normalizeErrorSearch(raw);
    if (!normalized) return null;

    let best = null;
    ERROR_CODE_ORDER.forEach(code => {
        const info = ERROR_CATALOG[code];
        const terms = [
            code,
            info.title,
            info.category,
            ...(info.aliases || [])
        ];
        terms.forEach(term => {
            const normalizedTerm = normalizeErrorSearch(term);
            if (!normalizedTerm) return;
            // 短英文别名（ui / vm / git / net / end）只做精确匹配，
            // 避免 build、digital、planet 这类普通单词被误判成错误名称。
            const isLatinTerm = /^[a-z0-9-]+$/i.test(term);
            const allowPartial = !isLatinTerm || normalizedTerm.length >= 4;
            let score = 0;
            if (normalized === normalizedTerm) {
                score = 1000 + normalizedTerm.length;
            } else if (allowPartial && normalized.includes(normalizedTerm)) {
                score = 500 + normalizedTerm.length;
            } else if (allowPartial && normalizedTerm.includes(normalized)) {
                score = 300 + normalized.length;
            }
            if (score > 0 && (!best || score > best.score)) {
                best = {code, score};
            }
        });
    });

    return best ? getErrorCodeInfo(best.code) : null;
};

export const listErrorCodes = () => ERROR_CODE_ORDER.map(code => ({
    code,
    group: groupOf(code),
    ...ERROR_CATALOG[code]
}));

/**
 * 错误分类。
 *
 * 规则：给的代码优先；否则在每个代码声明的 match 上打分（head 4 分 / action 3 分 /
 * stack 2 分 / source 3 分 / module 5 分），最高分胜出；声明了 minScore 的规则
 * 总分不足时不会被采纳，避免单个通用词直接定类。全为 0 时走带上下文的兜底：
 * React 渲染期异常归入 SKY-UI-0001，其余走保守正则。
 * 所有文本都先脱敏，因此构建产物的 chunk 名不会参与匹配。
 * @param {object} options 分类输入
 * @returns {object} 错误目录项
 */
export const classifyCrash = ({
    error,
    action,
    source,
    code,
    module: moduleName,
    componentStack
} = {}) => {
    const explicit = getErrorCodeInfo(code);
    if (explicit) return explicit;
    if (source === 'manual') return getErrorCodeInfo('SKY-MANUAL-0001');

    const errorName = String((error && error.name) || '');
    const errorMessage = String(
        (error && error.message) || (typeof error === 'string' ? error : '') || ''
    );
    const head = sanitizeForMatch(`${errorName} ${errorMessage}`);
    const actionText = sanitizeForMatch(action);
    const errorStackText = sanitizeForMatch(error && error.stack);
    const componentStackText = sanitizeForMatch(componentStack);
    const stackText = `${errorStackText} ${componentStackText}`.trim();
    const sourceText = sanitizeForMatch(source);
    const reactStackA = /\b(?:renderWithHooks|mountIndeterminateComponent|beginWork)\b/;
    const reactStackB = /\b(?:performUnitOfWork|commitRoot|updateFunctionComponent|updateClassComponent)\b/;
    const reactContext =
        /^react$/i.test(sourceText) ||
        reactStackA.test(errorStackText) ||
        reactStackB.test(errorStackText) ||
        /\bcreated by\b/.test(componentStackText);
    const matchSourceText = reactContext ? 'react' : sourceText;

    let best = null;
    ERROR_CODE_ORDER.forEach(candidateCode => {
        const entry = ERROR_CATALOG[candidateCode];
        const match = entry.match;
        if (!match) return;
        let score = 0;
        let headMatched = false;
        if (match.head) {
            match.head.forEach(pattern => {
                if (pattern.test(head)) {
                    score += 4;
                    headMatched = true;
                }
            });
        }
        if (match.action && match.action.forEach) {
            match.action.forEach(pattern => {
                if (pattern.test(actionText)) score += 3;
            });
        }
        if (match.stack) {
            match.stack.forEach(pattern => {
                if (pattern.test(stackText)) score += 2;
            });
        }
        if (match.source) {
            match.source.forEach(pattern => {
                if (pattern.test(matchSourceText)) score += 3;
            });
        }
        if (entry.module && moduleName && entry.module === moduleName) score += 5;
        // 声明了 head 的规则必须命中错误本身；action / stack 只能作为佐证，
        // 否则“操作叫模型导出/渲染”之类无关错误会被错误归进某个具体错误码。
        if (match.head && !headMatched) return;
        if (typeof match.minScore === 'number' && score < match.minScore) return;
        if (score > 0 && (!best || score > best.score)) {
            best = {code: candidateCode, score};
        }
    });

    if (best) return getErrorCodeInfo(best.code);

    // React 错误边界捕获到的未匹配渲染异常，至少应归入界面渲染而不是 3D/未知。
    if (reactContext) return getErrorCodeInfo('SKY-UI-0001');

    // 兜底：只在脱敏后的 head / action 上判断，绝不看堆栈里的文件名。
    const fallbackText = `${head} ${actionText}`.toLowerCase();
    const fallbacks = [
        [/blockly|scratch-blocks|积木引擎/, 'SKY-BLOCKS-0001'],
        [/toolbox|工具箱/, 'SKY-BLOCKS-0002'],
        [/paint|canvas|造型编辑器|绘图/, 'SKY-PAINT-0001'],
        [/terminal|just-bash|shell|终端/, 'SKY-TERM-0001'],
        [/quota|indexeddb|localstorage|存储配额/, 'SKY-STORAGE-0001'],
        [/fetch|network|cors|failed to fetch|网络请求/, 'SKY-NET-0001'],
        [/skye3d|sky\.json|3d 项目/, 'SKY-3D-0050'],
        [/webgl|webgl2/, 'SKY-3D-0001'],
        [/scratch-vm|runtime|虚拟机体|target\./, 'SKY-VM-0001'],
        [/componentdidmount|componentdidupdate|useeffect|生命周期/, 'SKY-UI-0002'],
        [/cannot update during an existing state transition|状态更新/, 'SKY-UI-0003'],
        [/unmounted component|组件卸载/, 'SKY-UI-0004'],
        [/render|element type is invalid|渲染/, 'SKY-UI-0001']
    ];
    for (let index = 0; index < fallbacks.length; index++) {
        if (fallbacks[index][0].test(fallbackText)) {
            return getErrorCodeInfo(fallbacks[index][1]);
        }
    }

    return getErrorCodeInfo('SKY-UNKNOWN-0001');
};

const bumpFingerprint = fingerprint => {
    const count = (fingerprintCounts.get(fingerprint) || 0) + 1;
    fingerprintCounts.set(fingerprint, count);
    return count;
};

export const getCrashDiagnostic = ({
    code,
    error,
    action,
    source,
    details,
    module: moduleName,
    componentStack
} = {}) => {
    const resolvedComponentStack = componentStack ||
        (details && details.componentStack) ||
        '';
    const info = classifyCrash({
        error,
        action,
        source,
        code,
        module: moduleName,
        componentStack: resolvedComponentStack
    });
    const resolvedCode = info.code || 'SKY-UNKNOWN-0001';
    const fingerprint = hashString([
        resolvedCode,
        action,
        error && error.name,
        error && error.message,
        error && error.stack,
        details && details.message
    ].join('|'));
    const repeatCount = bumpFingerprint(fingerprint);

    return {
        ...info,
        code: resolvedCode,
        group: groupOf(resolvedCode),
        fingerprint,
        repeatCount,
        detectedAt: new Date().toISOString(),
        action: action || 'unknown',
        source: source || 'error-boundary'
    };
};

const formatList = (items = [], prefix = '') => (
    items.map((item, index) => `${prefix}${index + 1}. ${item}`)
);

/**
 * 3D 场景快照：崩溃时最需要知道的是"3D 那边到底处于什么状态"。
 * 全部使用 try 包住，任何一项读不到都不能影响报告生成。
 * @returns {Array<string>} 直接写进日志的行
 */
export const getSkyDiagnosticSnapshot = () => {
    const lines = [];
    try {
        const vm = window.vm;
        const runtime = vm && vm.runtime;
        if (!runtime) {
            return ['3D 诊断：VM 未加载'];
        }
        const scene = runtime.sky3d || {};
        const targets = runtime.targets || [];
        let twoD = 0;
        let threeD = 0;
        let noDrawable = 0;
        let thumbOk = 0;
        let thumbFail = 0;
        let modelCount = 0;
        let textureCount = 0;

        targets.forEach(target => {
            if (!target || target.isStage) return;
            const kind = target.kind || (target.space === 'content' ? '3d' : '2d');
            if (kind === '3d') {
                threeD += 1;
            } else {
                twoD += 1;
            }
            if (target.drawableID === null || typeof target.drawableID === 'undefined') {
                noDrawable += 1;
            }
            if (target.thumbnail) {
                thumbOk += 1;
            }
            if (target.thumbnailError) {
                thumbFail += 1;
            }
            modelCount += (target.models || []).length;
            textureCount += (target.textures || []).length;
        });

        const editing = runtime.getEditingTarget ? runtime.getEditingTarget() : null;
        lines.push(
            `3D 场景：${scene.enabled ? '启用' : '未启用'}    模式：${scene.mode || '未设置'}`,
            `角色构成：2D ${twoD} / 3D ${threeD} / 舞台 1`,
            `没有 2D 绘制对象的角色：${noDrawable}（3D 角色应当全部没有）`,
            `模型条目：${modelCount}    贴图条目：${textureCount}`,
            `缩略图：成功 ${thumbOk} / 失败 ${thumbFail}`,
            `渲染器：${vm.renderer ? '可用' : '不可用'}`
        );
        if (editing) {
            const kind = editing.kind || (editing.space === 'content' ? '3d' : '2d');
            lines.push(
                `当前编辑角色：${editing.getName ? editing.getName() : 'unknown'}`,
                `当前角色类型：${kind}    drawableID：${editing.drawableID}`
            );
        }
    } catch (error) {
        lines.push(`3D 诊断：读取失败（${error.message}）`);
    }
    return lines;
};

const getRuntimeSnapshot = () => {
    if (typeof window === 'undefined') {
        return ['运行环境：不可用'];
    }

    const lines = [
        `页面：${window.location.href}`,
        `页面标题：${document.title || '未命名'}`,
        `浏览器：${typeof navigator === 'undefined' ? 'unknown' : navigator.userAgent}`,
        `语言：${typeof navigator === 'undefined' ? 'unknown' : navigator.language}`,
        `平台：${typeof navigator === 'undefined' ? 'unknown' : navigator.platform}`,
        `窗口：${window.innerWidth}x${window.innerHeight}`,
        `屏幕：${window.screen ? `${window.screen.width}x${window.screen.height}` : 'unknown'}`,
        `时区：${Intl.DateTimeFormat().resolvedOptions().timeZone || 'unknown'}`
    ];

    try {
        if (navigator.hardwareConcurrency) {
            lines.push(`CPU 逻辑核心：${navigator.hardwareConcurrency}`);
        }
        if (navigator.deviceMemory) {
            lines.push(`设备内存：${navigator.deviceMemory} GB`);
        }
        if (window.performance && window.performance.memory) {
            const memory = window.performance.memory;
            lines.push(`JS 堆内存：${Math.round(memory.usedJSHeapSize / 1024 / 1024)} MB`);
        }
    } catch (error) {
        // 某些浏览器不提供这些指标。
    }

    try {
        const vm = window.vm;
        const runtime = vm && vm.runtime;
        const target = runtime && runtime.getEditingTarget ? runtime.getEditingTarget() : null;
        lines.push(`VM：${vm ? '已加载' : '未加载'}`);
        if (target) {
            lines.push(`当前编辑角色：${target.getName ? target.getName() : 'unknown'}`);
            lines.push(`角色数量：${runtime.targets ? runtime.targets.length : 'unknown'}`);
        }
    } catch (error) {
        lines.push(`VM 状态：读取失败（${error.message}）`);
    }

    return lines;
};

export const buildCrashReport = ({
    diagnostic,
    error,
    errorInfo,
    action,
    errorMessage,
    details
} = {}) => {
    const report = diagnostic || getCrashDiagnostic({error, action, details});
    const runtime = getRuntimeSnapshot();
    const skySnapshot = typeof window === 'undefined' ? [] : getSkyDiagnosticSnapshot();
    const logs = getRecentCrashLogs();
    const skyErrors = getRecentSkyErrors();
    const related = (report.related || []).map(code => {
        const info = getErrorCodeInfo(code);
        return info ? `${info.code} · ${info.title}` : code;
    });
    const lines = [
        'SKYEditor 崩溃诊断报告',
        '============================================================',
        `生成时间：${new Date().toISOString()}`,
        `终止代码：${report.code}`,
        `错误标识：${report.fingerprint}`,
        `同类次数：${report.repeatCount || 1}`,
        `错误类别：${report.category}`,
        `错误名称：${report.title}`,
        `严重程度：${report.severity}`,
        `触发位置：${action || report.action || 'unknown'}`,
        `触发来源：${report.source}`,
        '',
        '【错误原因】',
        report.summary,
        '',
        '【可能原因】',
        ...formatList(report.causes, '  '),
        '',
        '【建议检查】',
        ...formatList(report.checks, '  '),
        '',
        '【相关错误代码】',
        ...(related.length ? formatList(related, '  ') : ['  无']),
        '',
        '【错误信息】',
        errorMessage || (error && `${error.name}: ${error.message}`) || 'Unknown error',
        '',
        '【错误堆栈】',
        (error && error.stack) || '无可用堆栈',
        '',
        '【组件堆栈】',
        (errorInfo && errorInfo.componentStack) || '无可用组件堆栈',
        '',
        '【运行环境】',
        ...runtime,
        '',
        '【3D 与渲染状态】',
        ...(skySnapshot.length ? skySnapshot : ['  无可用快照']),
        ''
    ];

    if (details && details.reason) {
        lines.splice(lines.indexOf('【错误信息】'), 0, '【手动触发原因】', details.reason, '');
    }

    if (skyErrors.length) {
        lines.push(
            '【最近错误记录】',
            ...skyErrors.slice(-12).map(item => (
                `[${item.time}] [${item.code}] ${item.title} — ${item.message}`
            )),
            ''
        );
    }

    lines.push(
        '【最近日志】',
        ...(logs.length ? logs.map(item => (
            `[${item.time}] [${item.level}] ${item.text}`
        )) : ['无最近日志']),
        '',
        '【机器可读摘要】',
        JSON.stringify({
            code: report.code,
            fingerprint: report.fingerprint,
            repeatCount: report.repeatCount || 1,
            category: report.category,
            group: report.group || groupOf(report.code),
            title: report.title,
            severity: report.severity,
            related: report.related || [],
            action: action || report.action || 'unknown',
            source: report.source,
            detectedAt: report.detectedAt,
            errorName: (error && error.name) || 'UnknownError',
            errorMessage: (error && error.message) || errorMessage || 'Unknown error'
        }, null, 2),
        '',
        '日志结束。'
    );

    return lines.join('\n');
};

export const formatErrorCodeForTerminal = code => {
    // 先按代码精确查；查不到再按名称 / 别名解析（与 execute/editor end-<名称> 同一套），
    // 这样 execute/error library-icon 也能直接看到原因和检查步骤。
    const info = getErrorCodeInfo(code) || resolveErrorCodeQuery(code);
    if (!info) {
        return [
            `未知错误代码：${code}`,
            '执行 execute/error list 查看全部代码。'
        ].join('\n');
    }
    const matchedByAlias = info.code.toLowerCase() !== String(code || '').trim().toLowerCase();
    const related = (info.related || [])
        .map(item => getErrorCodeInfo(item))
        .filter(Boolean)
        .map(item => `${item.code} · ${item.title}`);
    return [
        `${info.code} · ${info.title}${matchedByAlias ? `（按「${code}」匹配）` : ''}`,
        `类别：${info.category}（${groupOf(info.code)}）    严重程度：${info.severity}`,
        '',
        '原因：',
        info.summary,
        '',
        '可能原因：',
        ...formatList(info.causes, '  '),
        '',
        '建议检查：',
        ...formatList(info.checks, '  '),
        ...(related.length ? ['', '相关代码：', ...formatList(related, '  ')] : [])
    ].join('\n');
};

export const formatErrorNameListForTerminal = filter => {
    const keyword = String(filter || '')
        .trim()
        .toLowerCase();
    const codes = ERROR_CODE_ORDER.filter(code => {
        if (!keyword) return true;
        const info = ERROR_CATALOG[code];
        const text = `${code} ${info.title} ${info.category} ${(info.aliases || []).join(' ')}`.toLowerCase();
        return text.indexOf(keyword) !== -1;
    });
    return [
        `SKYEditor 可触发错误名称${keyword ? `（筛选：${filter}）` : ''}`,
        '------------------------------------------------------------',
        ...codes.map(code => {
            const info = ERROR_CATALOG[code];
            return [
                `${code.padEnd(17)} ${info.title}`,
                `                 别名：${(info.aliases || []).join(' / ')}`
            ].join('\n');
        }),
        '',
        '用法：',
        '  execute/editor end-<名称或代码>   触发对应蓝屏',
        '  execute/editor end-               默认手动终止',
        '  execute/editor end list           查看这份列表',
        '  execute/editor end list 3d        只看 3D 相关'
    ].join('\n');
};

export const formatErrorCodeListForTerminal = filter => {
    const keyword = String(filter || '')
        .trim()
        .toLowerCase();
    const codes = ERROR_CODE_ORDER.filter(code => {
        if (!keyword) return true;
        const info = ERROR_CATALOG[code];
        const text = `${code} ${info.title} ${info.category} ${groupOf(code)}`.toLowerCase();
        return text.indexOf(keyword) !== -1;
    });
    const groups = [];
    const byGroup = new Map();
    codes.forEach(code => {
        const group = groupOf(code);
        if (!byGroup.has(group)) {
            byGroup.set(group, []);
            groups.push(group);
        }
        byGroup.get(group).push(code);
    });

    const lines = [
        `SKYEditor 错误代码表${keyword ? `（筛选：${filter}）` : ''}`,
        '------------------------------------------------------------'
    ];
    groups.forEach(group => {
        lines.push(`[${group}]`);
        byGroup.get(group).forEach(code => {
            const info = ERROR_CATALOG[code];
            lines.push(`  ${code.padEnd(17)} ${info.title}`);
        });
    });
    lines.push(
        '',
        `共 ${codes.length} 条。执行 execute/error <代码> 查看详细原因和检查步骤。`,
        '执行 execute/error recent 查看本次会话最近发生过的错误。'
    );
    return lines.join('\n');
};

export const formatErrorRecentForTerminal = () => {
    const items = getRecentSkyErrors();
    return [
        '本次会话最近的错误记录',
        '------------------------------------------------------------',
        ...(items.length ? items.slice(-12).map(item => (
            `[${item.time.slice(11, 19)}] ${item.code}  ${item.title}\n            ${item.message}`
        )) : ['本会话还没有记录到错误。']),
        '',
        `共记录 ${items.length} 条。执行 execute/error <代码> 查看原因，`
    ].join('\n');
};

/**
 * 上报一条带代码的错误（非崩溃页路径）。
 *
 * 与 reportRuntimeError 的区别：这是"3D 模型没加载出来""缩略图拍失败"这类
 * 局部失败，不该把整个编辑器送进蓝屏，但**必须留下痕迹**：
 * 日志、最近错误记录、右下角浮条三处都能看到代码。
 * @param {object} options 上报参数
 * @returns {object|null} 上报记录，被节流时为 null
 */
export const reportSkyError = ({
    code,
    error,
    action,
    source = 'sky',
    module: moduleName,
    details,
    fatal = false,
    silent = false,
    dedupeKey,
    once = false
} = {}) => {
    const info = getErrorCodeInfo(code);
    const resolvedCode = info ? info.code : classifyCrash({
        error, action, source, code, module: moduleName
    }).code;
    const resolvedInfo = getErrorCodeInfo(resolvedCode) || getErrorCodeInfo('SKY-UNKNOWN-0001');
    const normalized = normalizeRuntimeError(
        error || resolvedInfo.title || '未分类错误'
    );

    const key = `${resolvedCode}|${dedupeKey || normalized.message}`;
    if (!fatal) {
        if (once) {
            if (reportedOnce.has(key)) return null;
            reportedOnce.add(key);
        }
        if (shouldSkipNonFatal(resolvedCode, dedupeKey || normalized.message)) return null;
    }

    const record = {
        time: new Date().toISOString(),
        code: resolvedCode,
        title: resolvedInfo.title,
        category: resolvedInfo.category,
        message: truncate(normalized.message, 400),
        action: action || resolvedInfo.title,
        module: moduleName || resolvedInfo.module || '',
        detail: details ? truncate(formatValue(details), 400) : ''
    };

    pushLog('sky-error', [`[${resolvedCode}] ${normalized.name}: ${normalized.message}`]);
    recentSkyErrors.push(record);
    if (recentSkyErrors.length > MAX_RECENT_SKY_ERRORS) recentSkyErrors.shift();

    const payload = {
        ...record,
        error: normalized,
        details: details || null,
        info: resolvedInfo
    };

    if (fatal) {
        // reportRuntimeError 定义在本文件靠后位置；这里只做转交，不会递归。
        // eslint-disable-next-line no-use-before-define
        reportRuntimeError({
            error: normalized,
            action: action || resolvedInfo.title,
            source,
            code: resolvedCode,
            details,
            componentStack: details && details.componentStack
        });
        return payload;
    }

    errorSubscribers.forEach(handler => {
        try {
            handler(payload);
        } catch (listenerError) {
            pushLog('subscriber.error', [listenerError]);
        }
    });

    if (!silent) {
        notificationCenter.error(
            truncate(`${resolvedCode} · ${resolvedInfo.title}：${normalized.message}`, 220),
            {
                title: resolvedInfo.title,
                key: `sky-error-${resolvedCode}`,
                duration: 6000
            }
        );
    }

    return payload;
};

/**
 * 订阅非致命错误，供界面或控制台侧做一些额外展示。
 * @param {function(object):void} handler 订阅函数
 * @returns {function():void} 取消订阅
 */
export const subscribeSkyErrors = handler => {
    if (typeof handler !== 'function') return () => {};
    errorSubscribers.add(handler);
    return () => {
        errorSubscribers.delete(handler);
    };
};

export const registerCrashHandler = handler => {
    if (typeof handler !== 'function') return () => {};
    crashHandlers.add(handler);
    if (pendingCrash) {
        const pending = pendingCrash;
        pendingCrash = null;
        window.setTimeout(() => {
            if (crashHandlers.has(handler)) handler(pending);
        }, 0);
    }
    return () => {
        crashHandlers.delete(handler);
    };
};

export const triggerCrash = detail => {
    const payload = {
        code: 'SKY-UNKNOWN-0001',
        message: '编辑器发生未知异常',
        source: 'manual',
        ...detail
    };

    if (crashHandlers.size === 0) {
        pendingCrash = payload;
        return true;
    }

    crashHandlers.forEach(handler => {
        try {
            handler(payload);
        } catch (error) {
            // 某个边界处理失败时，不影响其他边界。
        }
    });
    return true;
};

/**
 * 把真实的运行时错误送进统一崩溃页。
 *
 * 与终端手动触发不同，这里会根据错误消息、action 和**脱敏后的**堆栈自动匹配
 * 错误代码；调用方能给明确 code 时优先使用，找不到时落到 SKY-UNKNOWN。
 * @param {object} detail 真实错误及上下文
 * @returns {boolean} 是否已提交崩溃
 */
export const reportRuntimeError = ({
    error,
    action,
    source,
    componentStack,
    details,
    code,
    module: moduleName
} = {}) => {
    if (runtimeCrashInProgress) return false;

    const normalizedError = normalizeRuntimeError(error);
    const message = String(normalizedError.message || '').trim();
    if (!message) return false;

    const crashAction = action || '运行时异常';
    const crashSource = source || 'runtime';
    if (shouldSkipRuntimeCrash(normalizedError, crashAction, crashSource)) return false;

    runtimeCrashInProgress = true;
    try {
        const diagnostic = getCrashDiagnostic({
            error: normalizedError,
            action: crashAction,
            source: crashSource,
            code,
            module: moduleName,
            details,
            componentStack
        });
        return triggerCrash({
            code: diagnostic.code,
            name: normalizedError.name,
            stack: normalizedError.stack,
            action: crashAction,
            source: crashSource,
            message,
            componentStack: componentStack ||
                `${crashAction}（${crashSource}）`,
            details
        });
    } catch (caughtError) {
        // 错误上报本身失败时不能再次抛错，否则会把编辑器拖入循环。
        return false;
    } finally {
        runtimeCrashInProgress = false;
    }
};

export {ERROR_CATALOG};

// 高级排查入口：在浏览器控制台执行 SKYEditorDiagnostics.getErrorCode('SKY-3D-0010')
// 可查看错误代码；buildReport 可在不触发崩溃的情况下生成一份完整诊断文本。
if (typeof window !== 'undefined') {
    window.SKYEditorDiagnostics = {
        version: 3,
        listErrorCodes,
        getErrorCode: getErrorCodeInfo,
        createDiagnostic: getCrashDiagnostic,
        buildReport: buildCrashReport,
        getRecentLogs: getRecentCrashLogs,
        getRecentErrors: getRecentSkyErrors,
        getSnapshot: getSkyDiagnosticSnapshot,
        reportError: reportRuntimeError,
        reportCode: reportSkyError,
        triggerCrash,
        // 终端里那几张表也挂出来，便于自动化脚本核对，不用真的去敲 xterm
        formatCodeList: formatErrorCodeListForTerminal,
        formatNameList: formatErrorNameListForTerminal,
        formatRecent: formatErrorRecentForTerminal
    };
}
