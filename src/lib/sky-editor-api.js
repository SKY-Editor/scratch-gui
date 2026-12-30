/**
 * SKYEditor 编辑器 API 注册表（供 SKY Agent 与对话内功能卡片调用）
 * ---------------------------------------------------------------------------
 * 设计目标：
 *   - 编辑器内可被 AI 发现、被功能卡片执行的「功能 / 设置项」都注册在这里；
 *   - Agent 通过 editor.listActions 查询真实动作与当前值，回答里输出 ```skycard``` 功能卡片；
 *   - 卡片按钮点击后走 editor.invoke 真正执行，设置类动作自动附带「在设置中打开」定位按钮；
 *   - 不限制动作数量 / 卡片数量 / 每张卡片按钮数量；新增功能只需 registerSkyEditorAction()。
 *
 * 与 Redux / localStorage 的交互沿用设置窗口同一套 action 与 persist 函数，
 * 不另起第二套设置存储。
 */

import {BLOCKS_DARK, BLOCKS_HIGH_CONTRAST, BLOCKS_THREE, GUI_DARK, GUI_LIGHT, Theme} from './themes/index.js';
import {persistTheme} from './themes/themePersistance.js';
import {THEME_PRESETS} from './themes/presets.js';
import {selectLocale} from '../reducers/locales.js';
import {setTheme} from '../reducers/theme.js';
import {setUiTheme} from '../Theme/public/ui-theme-reducer.js';
import {persistUiTheme} from '../Theme/public/uiThemePersistance.js';
import {setMenuBarPosition} from '../reducers/menu-bar-position.js';
import {setTabLayout} from '../reducers/tab-layout.js';
import {setSpritePaneStyle} from '../reducers/sprite-pane-style.js';
import {setCostumePaneStyle} from '../reducers/costume-pane-style.js';
import {setContextMenuStyle} from '../reducers/context-menu-style.js';
import {setAudioEditorStyle} from '../reducers/audio-editor-style.js';
import {setPaintEngine} from '../reducers/paint-engine.js';
import {applyUiThemeChrome} from '../editor-framework-core/theme-registry';
import {DIRECT_CONTROL_IDS} from '../components/gui/sky-agent-control-bus.js';
import {
    getOpenProjects,
    requestActivateOpenProject,
    requestCreateOpenProject,
    subscribeOpenProjects
} from './sky-open-projects.js';
import {
    MENU_BAR_THEME_PLAIN,
    MENU_BAR_THEME_THEMED,
    WINDOW_TAB_BAR_THEME_THEMED,
    WINDOW_TAB_BAR_THEME_WHITE,
    detectAudioEditorStyle,
    detectContextMenuStyle,
    detectCostumePaneStyle,
    detectMenuBarPosition,
    detectMenuBarTheme,
    detectPaintEngine,
    detectSpritePaneStyle,
    detectTabLayout,
    detectWindowTabBarTheme,
    persistAudioEditorStyle,
    persistContextMenuStyle,
    applyContextMenuStyle,
    persistCostumePaneStyle,
    persistMenuBarPosition,
    persistMenuBarTheme,
    persistPaintEngine,
    persistSpritePaneStyle,
    persistTabLayout,
    persistWindowTabBarTheme
} from './sky-settings-store.js';

const ACCENT_OPTIONS = [
    {value: 'sky-editor', label: 'SKYEditor'},
    {value: 'o2engine', label: '02Engine'},
    {value: 'bilup', label: 'Bilup'},
    {value: 'astraeditor', label: 'AstraEditor'},
    {value: 'frost-editor', label: 'FrostEditor'},
    {value: 'cyber-cat-pink', label: '赛博猫猫粉'},
    {value: 'miku-green', label: '初音绿'},
    {value: 'tianyi-blue', label: '天依蓝'},
    {value: 'red', label: '红色'},
    {value: 'purple', label: '紫色'},
    {value: 'blue', label: '蓝色'},
    {value: 'rainbow', label: '彩虹'}
];

const UI_THEME_OPTIONS = THEME_PRESETS.map(preset => ({value: preset.id, label: preset.name}));

const LOCALE_OPTIONS = [
    {value: 'zh-cn', label: '简体中文'},
    {value: 'en', label: 'English'},
    {value: 'zh-tw', label: '繁體中文'},
    {value: 'ja', label: '日本語'}
];

const optionValues = options => options.map(option => option.value);
const labelOf = (options, value) => {
    const hit = options.find(option => option.value === value);
    return hit ? hit.label : String(value);
};

/* ── R39：功能索引检索增强（口语化 / 同义词 / 部分匹配 + 相关度排序） ───────── */
const SETTINGS_TAB_LABELS = {
    account: '账号',
    about: '关于',
    advanced: 'General / 通用',
    desktop: '桌面设置',
    language: '语言',
    keyboard: '快捷键',
    theme: '主题',
    layout: '布局',
    wallpaper: '壁纸',
    font: '字体',
    loading: '加载动画',
    'sky-appearance': 'SKYEditor 外观',
    'advanced-features': '高级功能',
    'cloud-server': '云变量服务器'
};

const normalizeSearchText = value => String(value == null ? '' : value)
    .toLowerCase()
    .replace(/[，。、？！?!,.;；:："'“”‘’（）()【】\[\]{}<>《》/\\|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const SEARCH_TINY_WORDS = new Set([
    'the', 'a', 'an', 'to', 'is', 'of', 'for', 'in', 'on', 'at', 'and', 'or', 'with',
    'how', 'where', 'what', 'which', 'please', 'can', 'could', 'would', 'i', 'me', 'my', 'we', 'it'
]);

// 口语化停用词：去掉“在哪 / 怎么 / 打开 / 设置 / 帮我把…改成”等外壳，只留核心功能名词
// 注意：不在这里删“功能 / 按钮 / 位置 / 页面”等可能本身就是功能名的词（高级功能、窗口按钮、菜单栏位置）
const SEARCH_STOP_PHRASES = [
    '在什么地方', '在什么位置', '在哪个位置', '在哪个页面', '在哪里', '在哪儿', '在哪个', '在哪', '哪里', '哪儿',
    '怎么设置', '怎么调整', '怎么修改', '怎么更改', '怎么切换', '怎么打开', '怎么弄', '怎么用', '怎么样', '怎样', '怎么', '如何',
    '帮我', '帮忙', '请问', '我想', '我要', '想要', '需要', '能不能', '可不可以', '麻烦', '可以',
    '打开', '进入', '设置成', '设置', '一下',
    '调整', '修改', '更改', '切换', '选择', '改变', '设为', '改成', '换成', '变成', '调成', '调为', '改为', '换为',
    '关掉', '开启', '关闭', '启用', '禁用', '查看', '显示', '隐藏', '里面', '里', '把', '将', '让', '的'
].sort((a, b) => b.length - a.length);

const GENERIC_SETTINGS_QUERY = /^(?:(?:打开|进入|显示|查看)|open\s+)?(?:设置|设置窗口|设置页面|设置页|设置面板|偏好设置|首选项|settings?)$/;

const getSearchFields = definition => {
    const keywords = Array.isArray(definition.keywords) ? definition.keywords : [];
    const options = Array.isArray(definition.options)
        ? definition.options.map(option => `${option.label || ''} ${option.value || ''}`).join(' ')
        : '';
    const settings = definition.settings && typeof definition.settings === 'object'
        ? `${definition.settings.tab || ''} ${definition.settings.anchor || ''}`
        : '';
    const title = normalizeSearchText(definition.title);
    const description = normalizeSearchText(definition.description);
    const category = normalizeSearchText(definition.category);
    const id = normalizeSearchText(definition.id);
    const keywordText = normalizeSearchText(keywords.join(' '));
    const optionText = normalizeSearchText(options);
    const settingsText = normalizeSearchText(settings);
    const all = [id, title, description, category, keywordText, optionText, settingsText].join(' ');
    return {
        title, description, category, id, keywords: keywordText, options: optionText, settings: settingsText,
        titleCompact: title.replace(/\s+/g, ''),
        all, compact: all.replace(/\s+/g, '')
    };
};

const getRawQueryTerms = normalized => normalized.split(/\s+/)
    .map(token => token.trim())
    .filter(token => token && !SEARCH_TINY_WORDS.has(token) && !(token.length === 1 && /[\u4e00-\u9fff]/.test(token)))
    .filter(token => token.length >= 2 || /\d/.test(token));

// 原始 query 命中不到时，再剥离“在哪 / 怎么 / 打开 / 设置 / 帮我改成”等口语外壳后重试
const SETTINGS_ENTRY_PLACEHOLDER = '__sky_settings_entry__';
const getCleanedQueryTerms = normalized => {
    // 先把“设置窗口 / 设置页面 / 偏好设置”等整体替换成不包含停用词的占位符，
    // 否则后续删“设置”时会把“设置入口”又拆成“入口”，误命中所有分类为“功能入口”的动作。
    const protectedText = normalized
        .replace(/设置窗口|设置页面|设置页|设置面板|偏好设置|首选项/g, ` ${SETTINGS_ENTRY_PLACEHOLDER} `);
    let cleaned = ` ${protectedText} `;
    SEARCH_STOP_PHRASES.forEach(phrase => {
        cleaned = cleaned.split(phrase).join(' ');
    });
    const tokens = cleaned.split(/\s+/)
        .map(token => token.split(SETTINGS_ENTRY_PLACEHOLDER).join('设置入口'))
        .map(token => token.replace(/^改/, '').replace(/[的了吗呢吧啊呀嘛]+$/g, ''))
        .filter(token => token && !(token.length === 1 && /[\u4e00-\u9fff]/.test(token)))
        .filter(token => token.length >= 2 || /\d/.test(token));
    return Array.from(new Set(tokens));
};

const tokenMatchesHaystack = (token, haystack) => {
    if (haystack.includes(token)) return {matched: true, partial: false, matchedCount: token.length};
    if (token.length < 3 || !/[\u4e00-\u9fff]/.test(token)) return {matched: false, partial: false, matchedCount: 0};
    // 中文长词用二元组兜底：如“主题颜色”可命中“主题色 … 颜色”，“菜单栏主题色”可拆分命中
    const grams = [];
    for (let i = 0; i < token.length - 1; i++) grams.push(token.slice(i, i + 2));
    const unique = Array.from(new Set(grams));
    const hits = unique.filter(gram => haystack.includes(gram));
    // 2 个二元组（如“主题色”）必须全部命中，避免“主题设置”误伤；3 个及以上至少命中 60%
    const needed = unique.length <= 2 ? unique.length : Math.ceil(unique.length * 0.6);
    if (hits.length >= needed) return {matched: true, partial: true, matchedCount: hits.length};
    return {matched: false, partial: false, matchedCount: 0};
};

const scoreActionForTerms = (definition, terms, rawCompact) => {
    const fields = getSearchFields(definition);
    let score = 0;
    let matchedTerms = 0;
    let directMatches = 0;
    terms.forEach(term => {
        const match = tokenMatchesHaystack(term, fields.all);
        if (!match.matched) return;
        matchedTerms += 1;
        if (match.partial) {
            score += 6 + (match.matchedCount * 3);
            return;
        }
        directMatches += 1;
        score += 10;
        if (fields.title.includes(term)) score += 26 + (fields.title === term ? 18 : 0);
        if (fields.keywords.includes(term)) score += 22;
        if (fields.options.includes(term)) score += 14;
        if (fields.category.includes(term)) score += 8;
        if (fields.description.includes(term)) score += 7;
        if (fields.id.includes(term)) score += 6;
    });
    if (matchedTerms === 0) return {score: 0, matchedTerms: 0, directMatches: 0, fields};
    if (rawCompact.length >= 2 && rawCompact.length <= 24 && fields.compact.includes(rawCompact)) {
        score += 45;
    }
    return {score, matchedTerms, directMatches, fields};
};

/** 运行期由其它模块追加注册的动作（不限制数量） */
const extraActions = new Map();

/**
 * 追加注册一个编辑器动作。definition 结构与本文件 BUILTIN_ACTIONS 相同。
 * @param {object} definition
 */
export const registerSkyEditorAction = definition => {
    if (!definition || !definition.id) throw new Error('registerSkyEditorAction 需要 id');
    extraActions.set(definition.id, definition);
    return definition;
};

export const unregisterSkyEditorAction = id => extraActions.delete(id);

const toSnapshot = (definition, state) => {
    const snapshot = {
        id: definition.id,
        title: definition.title,
        description: definition.description || '',
        category: definition.category || '编辑器',
        control: definition.control || 'button'
    };
    if (Array.isArray(definition.options) && definition.options.length > 0) {
        snapshot.options = definition.options.map(option => ({
            value: option.value,
            label: option.label,
            ...(option.description ? {description: option.description} : {})
        }));
    }
    if (typeof definition.getValue === 'function') {
        try {
            snapshot.value = definition.getValue(state);
        } catch (error) {
            // 读取当前值失败时不阻塞目录展示
        }
    }
    if (definition.settings && typeof definition.settings === 'object') {
        const tab = definition.settings.tab || 'settings';
        snapshot.settings = {
            tab,
            ...(SETTINGS_TAB_LABELS[tab] ? {label: SETTINGS_TAB_LABELS[tab]} : {}),
            ...(definition.settings.anchor ? {anchor: definition.settings.anchor} : {})
        };
    }
    if (definition.param) snapshot.param = definition.param;
    if (definition.risk) snapshot.risk = definition.risk;
    if (definition.actionLabel) snapshot.actionLabel = definition.actionLabel;
    // R21：直接按钮呈现元数据（前端按 controlId 把设置窗口 / 菜单栏里的真实控件
// 直接挂载进 Agent 功能卡片；location 描述「在 XXX 中打开」的原位置）
    if (definition.presentation && typeof definition.presentation === 'object') {
        snapshot.presentation = {...definition.presentation};
    } else if (definition.settings && typeof definition.settings === 'object' &&
        DIRECT_CONTROL_IDS.includes(definition.id)) {
        snapshot.presentation = {
            mode: 'direct',
            controlId: definition.id,
            location: {
                kind: 'settings',
                label: '设置',
                tab: definition.settings.tab || 'theme',
                anchor: definition.settings.anchor || ''
            }
        };
    }
    return snapshot;
};

/**
 * R39：按相关度检索功能索引
 * - 先按“核心名词全部命中”过滤，再按分数排序（标题 > 关键词 > 可选项 > 分类 > 说明 > id）；
 * - 全部命中为空时退回“任一词命中”，避免口语化 query 返回 0 条；
 * - 纯“设置 / 打开设置 / 偏好设置”查询只返回 editor.openSettings，不再把全部 settings.* 倒出来。
 */
const searchActions = (definitions, query, category) => {
    const normalizedQuery = normalizeSearchText(query);
    const normalizedCategory = normalizeSearchText(category);
    const categoryFiltered = definitions.filter(definition => {
        if (!normalizedCategory) return true;
        const actionCategory = normalizeSearchText(definition.category);
        if (actionCategory.includes(normalizedCategory)) return true;
        return normalizedCategory === '设置' && String(definition.id || '').startsWith('settings.');
    });
    if (!normalizedQuery) return categoryFiltered;
    if (!normalizedCategory && GENERIC_SETTINGS_QUERY.test(normalizedQuery)) {
        return categoryFiltered.filter(definition => definition.id === 'editor.openSettings');
    }
    const rawCompact = normalizedQuery.replace(/\s+/g, '');
    const evaluate = terms => {
        if (!terms.length) return {pool: [], indexed: []};
        const indexed = categoryFiltered.map((definition, order) => {
            const scored = scoreActionForTerms(definition, terms, rawCompact);
            return {
                definition,
                order,
                score: scored.score,
                matchedTerms: scored.matchedTerms,
                directMatches: scored.directMatches,
                titleCompact: scored.fields ? scored.fields.titleCompact : ''
            };
        });
        const allMatched = indexed.filter(item => item.matchedTerms === terms.length);
        if (allMatched.length > 0) {
            allMatched.sort((a, b) => (b.score - a.score) || (a.order - b.order));
            // 若 query 与某个动作标题完全同名（如“主题色 / 字体 / 快捷键”），只保留同名动作，
            // 避免“编辑器菜单栏使用主题色”“主题色窗口标签栏”这类包含该词的其它动作陪跑。
            const exactTitlePool = allMatched.filter(item => item.titleCompact && item.titleCompact === rawCompact);
            if (exactTitlePool.length > 0) return {pool: exactTitlePool, indexed};
            // 单目标强命中（直接包含完整 query 且分数明显领先）：剪掉低相关模糊匹配，减少 AI 猜多个。
            const top = allMatched[0];
            if (allMatched.length > 1 && top.directMatches === terms.length) {
                const next = allMatched[1];
                const nextIsWeakFuzzy = next.directMatches < terms.length && next.score <= 30;
                if ((nextIsWeakFuzzy && top.score >= 20) || (top.score >= 40 && next.score * 1.5 <= top.score)) {
                    return {pool: [top], indexed};
                }
            }
            return {pool: allMatched, indexed};
        }
        return {pool: [], indexed};
    };

    // 1) 先直接用原始关键词（保留“窗口按钮 / 菜单栏位置 / 高级功能 / 语言设置”等完整名词）
    const rawTerms = getRawQueryTerms(normalizedQuery);
    let outcome = evaluate(rawTerms);
    let usedTerms = rawTerms;
    // 2) 原始词全部落空时，再剥离口语外壳重试
    if (outcome.pool.length === 0) {
        const cleanedTerms = getCleanedQueryTerms(normalizedQuery);
        if (cleanedTerms.length > 0 && cleanedTerms.join(' ') !== rawTerms.join(' ')) {
            const cleanedOutcome = evaluate(cleanedTerms);
            if (cleanedOutcome.pool.length > 0 || cleanedOutcome.indexed.some(item => item.matchedTerms > 0)) {
                outcome = cleanedOutcome;
                usedTerms = cleanedTerms;
            }
        }
    }
    if (outcome.pool.length > 0) return outcome.pool.map(item => item.definition);
    // 3) 多词仍无“全部命中”时退回“任一词命中”，按命中词数与相关度排序（至少给 AI 最接近的候选）
    if (usedTerms.length > 1) {
        const partialPool = outcome.indexed
            .filter(item => item.matchedTerms > 0)
            .sort((a, b) => (
                (b.matchedTerms - a.matchedTerms) ||
                (b.score - a.score) ||
                (a.order - b.order)
            ));
        if (partialPool.length > 0) return partialPool.map(item => item.definition);
    }
    // 最后再用清理后的词尝试 OR 兜底
    const fallbackTerms = getCleanedQueryTerms(normalizedQuery);
    if (fallbackTerms.length > 0 && fallbackTerms.join(' ') !== usedTerms.join(' ')) {
        const fallbackIndexed = categoryFiltered.map((definition, order) => {
            const scored = scoreActionForTerms(definition, fallbackTerms, rawCompact);
            return {definition, order, score: scored.score, matchedTerms: scored.matchedTerms};
        }).filter(item => item.matchedTerms > 0)
            .sort((a, b) => (
                (b.matchedTerms - a.matchedTerms) ||
                (b.score - a.score) ||
                (a.order - b.order)
            ));
        return fallbackIndexed.map(item => item.definition);
    }
    return [];
};

/**
 * 创建绑定到当前编辑器的 API 实例
 * @param {object} options
 * @param {object} options.vm scratch-vm 实例
 * @param {Function} options.dispatch Redux dispatch
 * @param {Function} options.getState 返回当前设置状态快照 {theme, uiTheme, menuBarPosition, ...}
 * @returns {{listActions: Function, getAction: Function, invoke: Function, openSettings: Function}}
 */
export const createSkyEditorApi = ({vm, dispatch, getState} = {}) => {
    const readState = () => (typeof getState === 'function' ? (getState() || {}) : {});
    const doDispatch = action => {
        if (typeof dispatch === 'function') dispatch(action);
    };
    const applyTheme = theme => {
        doDispatch(setTheme(theme));
        persistTheme(theme);
    };
    const readTheme = () => readState().theme || Theme.light;

    // R39：设置页 / 设置项快捷入口（间接按钮，点击后打开设置窗口并定位到对应 tab / anchor）
    const settingsShortcut = ({id, title, description, category, keywords, tab, anchor = '', targetLabel = ''}) => ({
        id,
        title,
        description,
        category,
        keywords,
        control: 'button',
        actionLabel: '打开',
        settings: {tab, ...(anchor ? {anchor} : {})},
        invoke: () => {
            if (typeof document === 'undefined') {
                return {ok: false, error: '当前环境无法打开设置窗口'};
            }
            document.dispatchEvent(new CustomEvent('sky-open-settings', {
                detail: {tab, anchor}
            }));
            return {ok: true, message: `已打开设置中的「${targetLabel || title}」`};
        }
    });

    const builtinActions = [
        /* ── 主题 / 外观 ─────────────────────────────────────────── */
        {
            id: 'settings.theme.accent',
            title: '主题色',
            description: '切换 SKYEditor 的主题色（强调色），立即生效并持久化保存。',
            category: '外观 / 主题',
            keywords: ['主题色', '主题色设置', '主题色按钮', '强调色', '强调色设置', '配色', '颜色', '换主题色', '改主题色', '换颜色', 'accent', 'accent color', 'theme color', '主色'],
            control: 'options',
            options: ACCENT_OPTIONS,
            param: 'value',
            settings: {tab: 'theme', anchor: 'theme-accent'},
            getValue: () => readTheme().accent || 'sky-editor',
            invoke: ({value} = {}) => {
                if (!optionValues(ACCENT_OPTIONS).includes(value)) {
                    return {ok: false, error: `不支持的主题色：${value}`};
                }
                const theme = readTheme();
                const next = typeof theme.set === 'function'
                    ? theme.set('accent', value)
                    : new Theme(value, GUI_LIGHT, BLOCKS_THREE);
                applyTheme(next);
                return {ok: true, value, message: `主题色已切换为「${labelOf(ACCENT_OPTIONS, value)}」`};
            }
        },
        {
            id: 'settings.theme.guiMode',
            title: '深浅模式',
            description: '切换编辑器的浅色模式 / 深色模式。',
            category: '外观 / 主题',
            keywords: ['深色', '浅色', '暗色', '暗黑模式', '亮色', '夜间', '夜间模式', '白天模式', '深色模式', '浅色模式', '切换深浅', '外观模式', 'dark', 'light', 'dark mode', 'light mode', 'mode'],
            control: 'options',
            options: [
                {value: GUI_LIGHT, label: '浅色模式'},
                {value: GUI_DARK, label: '深色模式'}
            ],
            param: 'value',
            settings: {tab: 'theme', anchor: 'theme-mode'},
            getValue: () => readTheme().gui || GUI_LIGHT,
            invoke: ({value} = {}) => {
                if (value !== GUI_LIGHT && value !== GUI_DARK) {
                    return {ok: false, error: `不支持的深浅模式：${value}`};
                }
                const theme = readTheme();
                applyTheme(typeof theme.set === 'function' ? theme.set('gui', value) : theme);
                return {ok: true, value, message: `已切换为${value === GUI_DARK ? '深色' : '浅色'}模式`};
            }
        },
        {
            id: 'settings.theme.preset',
            title: '界面主题',
            description: '切换 SKYEditor 的界面主题预设（经典 / SKYEditor / Azure Demo / Bilup）。',
            category: '外观 / 主题',
            keywords: ['界面主题', '主题预设', '皮肤', '换肤', '界面风格', '界面皮肤', '经典主题', 'ui 皮肤', 'ui theme', 'preset', 'appearance', 'azure demo', 'bilup'],
            control: 'options',
            options: UI_THEME_OPTIONS,
            param: 'value',
            settings: {tab: 'theme', anchor: 'theme-mode'},
            getValue: state => state.uiTheme || 'sky-editor',
            invoke: ({value} = {}) => {
                if (!optionValues(UI_THEME_OPTIONS).includes(value)) {
                    return {ok: false, error: `不支持的界面主题：${value}`};
                }
                doDispatch(setUiTheme(value));
                persistUiTheme(value);
                applyUiThemeChrome(value);
                return {ok: true, value, message: `界面主题已切换为「${labelOf(UI_THEME_OPTIONS, value)}」`};
            }
        },
        {
            id: 'settings.theme.blocks',
            title: '积木颜色',
            description: '切换积木配色：原版三色 / 高对比度 / 深色（Beta）。',
            category: '外观 / 主题',
            keywords: ['积木颜色', '积木颜色设置', '积木配色', '高对比度', '高对比', '深色积木', '积木主题', 'blocks', 'block colors'],
            control: 'options',
            options: [
                {value: BLOCKS_THREE, label: '原版'},
                {value: BLOCKS_HIGH_CONTRAST, label: '高对比度'},
                {value: BLOCKS_DARK, label: '深色（Beta）'}
            ],
            param: 'value',
            settings: {tab: 'theme', anchor: 'theme-block-colors'},
            getValue: () => readTheme().blocks || BLOCKS_THREE,
            invoke: ({value} = {}) => {
                if (![BLOCKS_THREE, BLOCKS_HIGH_CONTRAST, BLOCKS_DARK].includes(value)) {
                    return {ok: false, error: `不支持的积木配色：${value}`};
                }
                const theme = readTheme();
                applyTheme(typeof theme.set === 'function' ? theme.set('blocks', value) : theme);
                return {ok: true, value, message: '积木颜色已更新'};
            }
        },
        {
            id: 'settings.theme.menuBar',
            title: '编辑器菜单栏使用主题色',
            description: '开关编辑器顶部菜单栏是否跟随主题色。',
            category: '外观 / 主题',
            keywords: ['菜单栏', '菜单栏主题色', '菜单栏颜色', '顶栏', '顶栏主题色', '顶栏颜色', '顶部菜单栏', 'menubar theme', 'menu bar theme'],
            control: 'options',
            options: [
                {value: MENU_BAR_THEME_THEMED, label: '启用'},
                {value: MENU_BAR_THEME_PLAIN, label: '关闭'}
            ],
            param: 'value',
            settings: {tab: 'theme', anchor: 'theme-menubar'},
            getValue: () => detectMenuBarTheme(),
            invoke: ({value} = {}) => {
                if (value !== MENU_BAR_THEME_THEMED && value !== MENU_BAR_THEME_PLAIN) {
                    return {ok: false, error: `不支持的取值：${value}`};
                }
                persistMenuBarTheme(value);
                return {ok: true, value, message: `编辑器菜单栏主题色已${value === 'themed' ? '启用' : '关闭'}`};
            }
        },
        {
            id: 'settings.theme.windowTabBar',
            title: '主题色窗口标签栏',
            description: '开关窗口标签栏是否使用主题色。',
            category: '外观 / 主题',
            keywords: ['窗口标签栏', '标签栏', '标签栏主题色', '标签栏颜色', '窗口标签栏主题色', '窗口栏颜色', 'window tab bar'],
            control: 'options',
            options: [
                {value: WINDOW_TAB_BAR_THEME_THEMED, label: '启用'},
                {value: WINDOW_TAB_BAR_THEME_WHITE, label: '关闭'}
            ],
            param: 'value',
            settings: {tab: 'theme', anchor: 'theme-window-tabs'},
            getValue: () => detectWindowTabBarTheme(),
            invoke: ({value} = {}) => {
                if (value !== WINDOW_TAB_BAR_THEME_THEMED && value !== WINDOW_TAB_BAR_THEME_WHITE) {
                    return {ok: false, error: `不支持的取值：${value}`};
                }
                persistWindowTabBarTheme(value);
                return {ok: true, value, message: `窗口标签栏主题色已${value === 'themed' ? '启用' : '关闭'}`};
            }
        },

        /* ── 布局 ──────────────────────────────────────────────── */
        {
            id: 'settings.layout.menuBarPosition',
            title: '菜单栏位置',
            description: '设置编辑器菜单栏靠左还是居中。',
            category: '外观 / 布局',
            keywords: ['菜单栏位置', '菜单栏靠左', '菜单栏居中', '菜单栏对齐', '顶栏位置', '顶栏靠左', '顶栏居中', '靠左', '居中', 'menu bar position'],
            control: 'options',
            options: [
                {value: 'left', label: '靠左'},
                {value: 'center', label: '居中'}
            ],
            param: 'value',
            settings: {tab: 'layout', anchor: 'layout-menubar-position'},
            getValue: state => state.menuBarPosition || detectMenuBarPosition(),
            invoke: ({value} = {}) => {
                if (value !== 'left' && value !== 'center') return {ok: false, error: `不支持的位置：${value}`};
                doDispatch(setMenuBarPosition(value));
                persistMenuBarPosition(value);
                return {ok: true, value, message: `菜单栏已${value === 'left' ? '靠左' : '居中'}`};
            }
        },
        {
            id: 'settings.layout.tabLayout',
            title: '标签栏布局',
            description: '设置编辑器标签栏为竖向或横向。',
            category: '外观 / 布局',
            keywords: ['标签栏', '标签栏布局', '标签栏位置', '标签栏方向', '竖向', '横向', '纵向', '垂直标签', '水平标签', 'tabs layout', 'tab layout'],
            control: 'options',
            options: [
                {value: 'vertical', label: '竖向'},
                {value: 'horizontal', label: '横向'}
            ],
            param: 'value',
            settings: {tab: 'layout', anchor: 'layout-tab-layout'},
            getValue: state => state.tabLayout || detectTabLayout(),
            invoke: ({value} = {}) => {
                if (value !== 'vertical' && value !== 'horizontal') return {ok: false, error: `不支持的布局：${value}`};
                doDispatch(setTabLayout(value));
                persistTabLayout(value);
                return {ok: true, value, message: `标签栏布局已改为${value === 'vertical' ? '竖向' : '横向'}`};
            }
        },
        {
            id: 'settings.layout.spritePaneStyle',
            title: '角色区设置',
            description: '切换角色区（角色列表）为 Scratch 原版或 SKYEditor 版。',
            category: '外观 / 布局',
            keywords: ['角色区', '角色区设置', '角色区样式', '角色列表', '角色列表样式', '角色面板', '角色面板样式', 'sprite pane'],
            control: 'options',
            options: [
                {value: 'scratch', label: 'Scratch 原版'},
                {value: 'se', label: 'SKYEditor 版'}
            ],
            param: 'value',
            settings: {tab: 'layout', anchor: 'layout-sprite-pane'},
            getValue: state => state.spritePaneStyle || detectSpritePaneStyle(),
            invoke: ({value} = {}) => {
                if (value !== 'scratch' && value !== 'se') return {ok: false, error: `不支持的样式：${value}`};
                doDispatch(setSpritePaneStyle(value));
                persistSpritePaneStyle(value);
                return {ok: true, value, message: '角色区样式已更新'};
            }
        },
        {
            id: 'settings.layout.costumePaneStyle',
            title: '造型区设置',
            description: '切换造型区为 Scratch 原版或 SKYEditor 版。',
            category: '外观 / 布局',
            keywords: ['造型区', '造型区设置', '造型区样式', '造型面板', '造型面板样式', '造型列表', 'costume pane'],
            control: 'options',
            options: [
                {value: 'scratch', label: 'Scratch 原版'},
                {value: 'se', label: 'SKYEditor 版'}
            ],
            param: 'value',
            settings: {tab: 'layout', anchor: 'layout-costume-pane'},
            getValue: state => state.costumePaneStyle || detectCostumePaneStyle(),
            invoke: ({value} = {}) => {
                if (value !== 'scratch' && value !== 'se') return {ok: false, error: `不支持的样式：${value}`};
                doDispatch(setCostumePaneStyle(value));
                persistCostumePaneStyle(value);
                return {ok: true, value, message: '造型区样式已更新'};
            }
        },
        {
            id: 'settings.layout.contextMenuStyle',
            title: '右键菜单样式',
            description: '切换右键菜单为经典样式或 SKYEditor 样式。',
            category: '外观 / 布局',
            keywords: ['右键菜单', '右键菜单样式', '右键菜单外观', '右键菜单主题', '右键', '上下文菜单', 'context menu'],
            control: 'options',
            options: [
                {value: 'tw', label: '经典样式'},
                {value: 'se', label: 'SKYEditor 样式'}
            ],
            param: 'value',
            settings: {tab: 'layout', anchor: 'layout-context-menu'},
            getValue: state => state.contextMenuStyle || detectContextMenuStyle(),
            invoke: ({value} = {}) => {
                if (value !== 'tw' && value !== 'se') return {ok: false, error: `不支持的样式：${value}`};
                doDispatch(setContextMenuStyle(value));
                persistContextMenuStyle(value);
                applyContextMenuStyle(value);
                return {ok: true, value, message: '右键菜单样式已更新'};
            }
        },

        /* ── 高级功能 ──────────────────────────────────────────── */
        {
            id: 'settings.advancedFeatures.audioEditorStyle',
            title: '音频编辑器样式',
            description: '切换声音编辑器的界面样式（Scratch 原版 / 高级版本）。',
            category: '高级功能',
            keywords: ['音频编辑器', '音频编辑器样式', '声音编辑器', '声音编辑器样式', '高级声音编辑器', '音频', 'audio editor'],
            control: 'options',
            options: [
                {value: 'scratch', label: 'Scratch 原版'},
                {value: 'advanced', label: '高级版本'}
            ],
            param: 'value',
            settings: {tab: 'advanced-features', anchor: 'advanced-audio-editor'},
            getValue: state => state.audioEditorStyle || detectAudioEditorStyle(),
            invoke: ({value} = {}) => {
                if (value !== 'scratch' && value !== 'advanced') return {ok: false, error: `不支持的样式：${value}`};
                doDispatch(setAudioEditorStyle(value));
                persistAudioEditorStyle(value);
                return {ok: true, value, message: '音频编辑器样式已更新'};
            }
        },
        {
            id: 'settings.advancedFeatures.paintEngine',
            title: '绘图引擎',
            description: '切换造型编辑器的绘图引擎（Scratch 原版 / SKYEditor 专业绘图）。',
            category: '高级功能',
            keywords: ['绘图引擎', '绘图引擎样式', '画笔引擎', '专业绘图', '画笔', '绘图', '造型编辑器', 'paint engine'],
            control: 'options',
            options: [
                {value: 'scratch', label: 'Scratch 原版'},
                {value: 'sky', label: 'SKYEditor 专业绘图'}
            ],
            param: 'value',
            settings: {tab: 'advanced-features', anchor: 'advanced-paint-engine'},
            getValue: state => state.paintEngine || detectPaintEngine(),
            invoke: ({value} = {}) => {
                if (value !== 'scratch' && value !== 'sky') return {ok: false, error: `不支持的引擎：${value}`};
                doDispatch(setPaintEngine(value));
                persistPaintEngine(value);
                return {ok: true, value, message: '绘图引擎已更新'};
            }
        },

        /* ── 语言 ──────────────────────────────────────────────── */
        {
            id: 'settings.language.locale',
            title: '界面语言',
            description: '切换编辑器的界面语言，在「设置 › 语言」中同样可调。',
            category: '通用',
            keywords: ['语言', '语言设置', '界面语言', '界面语言设置', '切换语言', '中英文', '中英切换', '中文', '英文', '简体中文', '繁體中文', '日本語', 'language', 'locale'],
            control: 'select',
            options: LOCALE_OPTIONS,
            param: 'value',
            settings: {tab: 'language', anchor: 'language'},
            getValue: state => state.locale || 'zh-cn',
            invoke: ({value} = {}) => {
                if (!optionValues(LOCALE_OPTIONS).includes(value)) return {ok: false, error: `不支持的语言：${value}`};
                doDispatch(selectLocale(value));
                return {ok: true, value, message: `界面语言已切换为「${labelOf(LOCALE_OPTIONS, value)}」`};
            }
        },

        /* ── R39：更多设置页 / 设置项快捷入口（完善功能索引覆盖） ──────── */
        settingsShortcut({
            id: 'settings.page.theme',
            title: '主题设置',
            description: '打开 设置 › 主题页，集中管理编辑器的外观与配色选项。',
            category: '外观 / 主题',
            keywords: ['主题设置', '主题设置页', '打开主题设置', '主题页', '外观设置', '换主题', '界面外观设置', 'theme settings', 'theme page'],
            tab: 'theme',
            targetLabel: '主题设置'
        }),
        settingsShortcut({
            id: 'settings.page.layout',
            title: '布局设置',
            description: '打开 设置 › 布局页，集中管理编辑器界面的布局相关选项。',
            category: '外观 / 布局',
            keywords: ['布局设置', '布局设置页', '打开布局设置', '布局页', '界面布局设置', 'layout settings', 'layout page'],
            tab: 'layout',
            targetLabel: '布局设置'
        }),
        settingsShortcut({
            id: 'settings.layout.startupPage',
            title: '默认启动页',
            description: '打开 设置 › 布局 › 默认启动页，选择编辑器启动后进入首页、新项目或上次打开的项目。',
            category: '外观 / 布局',
            keywords: ['默认启动页', '启动页', '启动页面', '默认页面', '起始页', '首页', '新项目', '上次打开的项目', 'startup page', 'homepage'],
            tab: 'layout',
            anchor: 'layout-startup-page',
            targetLabel: '默认启动页'
        }),
        settingsShortcut({
            id: 'settings.layout.windowButtonStyle',
            title: '窗口按钮样式',
            description: '打开 设置 › 布局 › 窗口按钮样式，切换窗口控制按钮为 Windows 或 Mac 风格。',
            category: '外观 / 布局',
            keywords: ['窗口按钮', '窗口按钮样式', '最小化', '最大化', '关闭按钮', '标题栏按钮', 'windows 风格', 'mac 风格', 'window buttons'],
            tab: 'layout',
            anchor: 'layout-window-buttons',
            targetLabel: '窗口按钮样式'
        }),
        settingsShortcut({
            id: 'settings.theme.wallpaper',
            title: '壁纸',
            description: '打开 设置 › 壁纸，更换或管理编辑器背景壁纸。',
            category: '外观 / 主题',
            keywords: ['壁纸', '壁纸设置', '背景', '背景图', '背景壁纸', '更换壁纸', '换背景', 'wallpaper', 'background'],
            tab: 'wallpaper',
            targetLabel: '壁纸'
        }),
        settingsShortcut({
            id: 'settings.theme.font',
            title: '字体',
            description: '打开 设置 › 字体，调整编辑器界面字体与字号。',
            category: '外观 / 主题',
            keywords: ['字体', '字体设置', '界面字体', '字号', '字体大小', '字形', 'font', 'typeface'],
            tab: 'font',
            targetLabel: '字体'
        }),
        settingsShortcut({
            id: 'settings.theme.loading',
            title: '加载动画',
            description: '打开 设置 › 加载动画，调整编辑器加载动画样式。',
            category: '外观 / 主题',
            keywords: ['加载动画', '加载动画设置', '启动动画', '加载画面', '启动画面', 'loading animation', 'loading'],
            tab: 'loading',
            targetLabel: '加载动画'
        }),
        settingsShortcut({
            id: 'settings.theme.skyAppearance',
            title: 'SKYEditor 外观',
            description: '打开 设置 › SKYEditor 外观，调整 SKYEditor 专属界面外观。',
            category: '外观 / 主题',
            keywords: ['skyeditor 外观', 'sky 外观', 'skyeditor外观', '外观', '界面外观', '皮肤', '界面风格', 'sky appearance', 'appearance'],
            tab: 'sky-appearance',
            targetLabel: 'SKYEditor 外观'
        }),
        settingsShortcut({
            id: 'settings.general.advanced',
            title: '通用与高级设置',
            description: '打开 设置 › General，调整帧率（FPS）、高画质画笔、插值、无限克隆、移除围栏/限制、Warp 计时器、编译器、舞台尺寸等通用选项。',
            category: '通用',
            keywords: ['通用', '通用设置', '常规', '常规设置', '高级设置', 'general', 'advanced', '帧率', 'fps', '30 帧', '60 帧', '自定义帧率', '高画质画笔', '画笔清晰度', '插值', '补帧', '无限克隆', '移除围栏', '舞台边界', '移除限制', '数值限制', 'warp 计时器', '编译器', '舞台尺寸', '舞台分辨率', '分辨率'],
            tab: 'advanced',
            targetLabel: '通用与高级设置'
        }),
        settingsShortcut({
            id: 'settings.desktop',
            title: '桌面设置',
            description: '打开 设置 › 桌面设置，管理更新检查、麦克风/摄像头权限、硬件加速、后台节流、CORS、拼写检查、全屏、Rich Presence 与崩溃转储。',
            category: '通用',
            keywords: ['桌面', '桌面设置', '更新检查', '检查更新', '麦克风', '摄像头', '硬件加速', '后台节流', 'cors', '拼写检查', '全屏', 'rich presence', '崩溃转储', 'desktop'],
            tab: 'desktop',
            targetLabel: '桌面设置'
        }),
        settingsShortcut({
            id: 'settings.keyboard',
            title: '快捷键',
            description: '打开 设置 › 快捷键，查看或搜索编辑器键盘快捷键列表。',
            category: '通用',
            keywords: ['快捷键', '快捷键设置', '快捷键列表', '键盘', '热键', '按键', 'alt+r', 'alt+d', 'ctrl+f', 'ctrl+s', 'ctrl+o', 'keyboard', 'shortcut', 'shortcuts', 'hotkey'],
            tab: 'keyboard',
            targetLabel: '快捷键'
        }),
        settingsShortcut({
            id: 'settings.account',
            title: '账号',
            description: '打开 设置 › 账号，登录或管理创客次元账号、绑定与个人资料。',
            category: '通用',
            keywords: ['账号', '账号设置', '登录', '注册', '退出登录', '绑定', '创客次元', '个人资料', '头像', '密码', '邮箱', 'account', 'login', 'sign in'],
            tab: 'account',
            targetLabel: '账号'
        }),
        settingsShortcut({
            id: 'settings.about',
            title: '关于 SKYEditor',
            description: '打开 设置 › 关于，查看 SKYEditor 版本号、更新信息与开源协议。',
            category: '通用',
            keywords: ['关于', '关于我们', '关于页面', '版本', '版本号', '编辑器版本', '开源协议', 'gpl', 'about', 'version'],
            tab: 'about',
            targetLabel: '关于'
        }),
        settingsShortcut({
            id: 'settings.cloudServer',
            title: '云变量服务器',
            description: '打开 设置 › 云变量服务器，配置云变量服务器地址、显示名称与连通性。',
            category: '通用',
            keywords: ['云变量', '云变量服务器', '云变量设置', '服务器地址', '显示名称', '连通性', 'cloud server', 'cloud variables'],
            tab: 'cloud-server',
            targetLabel: '云变量服务器'
        }),
        settingsShortcut({
            id: 'settings.advancedFeatures.page',
            title: '高级功能',
            description: '打开 设置 › 高级功能，查看并进入进阶与实验功能相关设置。',
            category: '高级功能',
            keywords: ['高级功能', '高级功能设置', '高级功能页', '实验功能', '实验特性', '进阶功能', 'advanced features', 'tools'],
            tab: 'advanced-features',
            targetLabel: '高级功能'
        }),

        /* ── 非设置类：编辑器功能入口 ──────────────────────────── */
        {
            id: 'editor.openSettings',
            title: '设置',
            description: '打开 SKYEditor 设置窗口（与编辑器顶部菜单栏的真实「设置」按钮功能一致）。',
            category: '功能入口',
            keywords: ['设置', '设置入口', '设置窗口', '打开设置', '进入设置', '显示设置', '偏好', '偏好设置', '首选项', 'settings', 'open settings', 'preferences'],
            control: 'button',
            // 直接按钮呈现：卡片里直接挂载编辑器顶部真实「设置」按钮（SettingsMenu）
            presentation: {
                mode: 'direct',
                appearance: 'menubar-settings',
                controlId: 'editor.openSettings',
                label: '设置',
                location: {
                    kind: 'menubar',
                    label: '菜单栏',
                    controlId: 'editor.openSettings'
                }
            },
            invoke: ({tab = 'account', anchor = ''} = {}) => {
                document.dispatchEvent(new CustomEvent('sky-open-settings', {
                    detail: {tab: tab || 'account', anchor: anchor || ''}
                }));
                return {ok: true, message: '已打开设置窗口'};
            }
        },
        {
            id: 'editor.openFileManager',
            title: '打开项目管理器',
            description: '打开项目资源文件管理器窗口，查看项目中的角色、造型、声音等文件。',
            category: '功能入口',
            keywords: ['文件管理器', '文件管理', '项目管理器', '项目文件', '资源管理', '资源管理器', '打开文件', '文件', 'files', 'file manager'],
            control: 'button',
            invoke: () => {
                document.dispatchEvent(new CustomEvent('sky-agent-open-panel', {detail: {panel: 'files'}}));
                return {ok: true, message: '已打开项目管理器'};
            }
        },
        {
            id: 'editor.openTerminal',
            title: '打开终端',
            description: '打开 SKYEditor 内置终端窗口。',
            category: '功能入口',
            keywords: ['终端', '终端面板', '命令行', '控制台', 'terminal', 'cmd', 'console'],
            control: 'button',
            invoke: () => {
                document.dispatchEvent(new CustomEvent('sky-agent-open-panel', {detail: {panel: 'terminal'}}));
                return {ok: true, message: '已打开终端'};
            }
        },
        {
            id: 'editor.openGlobalSearch',
            title: '打开全局搜索',
            description: '打开 SKYEditor 的全局搜索弹窗（搜索积木、文件、设置等）。',
            category: '功能入口',
            keywords: ['搜索', '搜索窗口', '全局搜索', '全局查找', '搜索设置', '搜索积木', '查找', 'search', 'ctrl+f'],
            control: 'button',
            invoke: () => {
                document.dispatchEvent(new CustomEvent('sky-open-search-window'));
                return {ok: true, message: '已打开全局搜索'};
            }
        },
        {
            id: 'project.start',
            title: '运行项目',
            description: '点击绿旗运行当前 Scratch 项目。',
            category: '运行控制',
            keywords: ['运行', '运行项目', '开始运行', '绿旗', '开始', '执行项目', 'start', 'green flag', 'play'],
            control: 'button',
            invoke: () => {
                if (!vm || typeof vm.greenFlag !== 'function') return {ok: false, error: '当前宿主没有可运行的 vm'};
                vm.greenFlag();
                return {ok: true, message: '项目已开始运行'};
            }
        },
        {
            id: 'project.stop',
            title: '停止项目',
            description: '停止当前运行中的 Scratch 项目。',
            category: '运行控制',
            keywords: ['停止', '停止运行', '停止项目', '停止按钮', '红点', 'stop'],
            control: 'button',
            invoke: () => {
                if (!vm || typeof vm.stopAll !== 'function') return {ok: false, error: '当前宿主没有可停止的 vm'};
                vm.stopAll();
                return {ok: true, message: '项目已停止'};
            }
        }
    ];

    const allActions = () => [...builtinActions, ...Array.from(extraActions.values())];

    const findAction = id => allActions().find(action => action.id === id) || null;

    return {
        listActions: ({query = '', category = ''} = {}) => {
            const state = readState();
            const list = searchActions(allActions(), query, category)
                .map(action => toSnapshot(action, state));
            return {actions: list, total: list.length};
        },

        getAction: id => {
            const action = findAction(id);
            return action ? toSnapshot(action, readState()) : null;
        },

        invoke: async (id, params = {}) => {
            const action = findAction(id);
            if (!action) {
                return {ok: false, error: `未注册的编辑器动作：${id}`};
            }
            try {
                const result = await action.invoke(params || {}, {dispatch: doDispatch, getState: readState, vm});
                if (!result || result.ok === false) {
                    return {
                        ok: false,
                        error: (result && result.error) || `动作执行失败：${id}`
                    };
                }
                return {
                    ok: true,
                    value: result.value,
                    message: result.message || '已完成',
                    action: toSnapshot(action, readState())
                };
            } catch (error) {
                return {ok: false, error: error && error.message ? error.message : String(error)};
            }
        },

        openSettings: ({tab = 'theme', anchor = ''} = {}) => {
            if (typeof document === 'undefined') {
                return {ok: false, error: '当前环境无法打开设置窗口'};
            }
            document.dispatchEvent(new CustomEvent('sky-open-settings', {
                detail: {tab: tab || 'theme', anchor: anchor || ''}
            }));
            return {ok: true, message: '已打开设置并定位到对应设置项'};
        },

        /* ── 已打开 Scratch 项目（供 Agent 工作区项目绑定 / 权限校验） ── */
        getOpenProjects: () => {
            const snap = getOpenProjects() || {};
            const projects = Array.isArray(snap.projects)
                ? snap.projects.map(project => ({...project}))
                : [];
            const activeProjectId = snap.activeProjectId || null;
            return {projects, activeProjectId, busy: !!snap.busy};
        },

        getActiveProject: () => {
            const snap = getOpenProjects() || {};
            const activeId = snap.activeProjectId || '';
            const list = Array.isArray(snap.projects) ? snap.projects : [];
            const active = list.find(project => project && project.id === activeId) || null;
            return active ? {...active} : null;
        },

        activateProject: id => {
            const snap = getOpenProjects() || {};
            const list = Array.isArray(snap.projects) ? snap.projects : [];
            const target = list.find(project => project && project.id === id) || null;
            if (!target) return {ok: false, error: '该项目当前未在 SKYEditor 中打开'};
            requestActivateOpenProject(id);
            return {ok: true, value: id, message: `已切换到项目「${target.title || id}」`};
        },

        /* ── R18：新建项目 / 在文件管理器中定位项目文件 ── */
        createProject: async ({name = '', type = '2d'} = {}) => {
            try {
                const result = await requestCreateOpenProject({name, type});
                if (!result || result.ok === false) {
                    return {ok: false, error: (result && result.error) || '新建项目失败'};
                }
                return {ok: true, value: result, data: result};
            } catch (error) {
                return {ok: false, error: error && error.message ? error.message : String(error)};
            }
        },

        revealProjectInFileManager: async ({projectId, nodeId = ''} = {}) => {
            const snap = getOpenProjects() || {};
            const list = Array.isArray(snap.projects) ? snap.projects : [];
            const target = list.find(project => project && project.id === projectId) || null;
            if (!target) {
                return {ok: false, error: '该项目当前未在 SKYEditor 中打开，无法在文件管理器中定位'};
            }
            if (snap.activeProjectId !== projectId) {
                requestActivateOpenProject(projectId);
                const activated = await new Promise(resolve => {
                    let settled = false;
                    let off = null;
                    const timer = setTimeout(() => {
                        if (settled) return;
                        settled = true;
                        if (typeof off === 'function') off();
                        resolve(false);
                    }, 4000);
                    off = subscribeOpenProjects(next => {
                        if (settled) return;
                        if (next && next.activeProjectId === projectId) {
                            settled = true;
                            clearTimeout(timer);
                            if (typeof off === 'function') off();
                            resolve(true);
                        }
                    });
                });
                if (!activated) {
                    return {ok: false, error: `切换到项目「${target.title || projectId}」超时，暂时无法定位文件`};
                }
            }
            const rawTitle = String(target.title || '').trim().replace(/\.sb3$/i, '') || '未命名项目';
            const targetNodeId = nodeId || `/${rawTitle}.js`;
            if (typeof document === 'undefined') {
                return {ok: false, error: '当前环境无法打开文件管理器'};
            }
            // 等切标签后的新 VM 树被文件管理器渲染后再定位；文件管理器对未命中的定位请求
            // 会在树重建时重试（revealTokenRef 仅在 findNode 成功后才记录）。
            await new Promise(resolve => setTimeout(resolve, 120));
            document.dispatchEvent(new CustomEvent('sky-agent-open-panel', {
                detail: {panel: 'files', nodeId: targetNodeId}
            }));
            return {
                ok: true,
                value: {projectId, nodeId: targetNodeId},
                message: `已在文件管理器中定位项目文件「${rawTitle}.js」`
            };
        },

        subscribeOpenProjects: listener => subscribeOpenProjects(listener)
    };
};