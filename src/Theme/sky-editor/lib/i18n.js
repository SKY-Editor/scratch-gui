/**
 * 主题组件的中文原文直查翻译。
 * 词条 id 与中文的对应关系在 lib/tw-translations/theme-zh.json，
 * 译文复用 sky-i18n 的 80 语言包，未覆盖时回退英文、再回退中文。
 */
import packs from '../../../lib/tw-translations/sky-i18n/index.js';
import zhIndex from '../../../lib/tw-translations/theme-zh.json';

const REVERSE = {};
for (const [id, zh] of Object.entries(zhIndex)) {
    if (zh && REVERSE[zh] === undefined) REVERSE[zh] = id;
}

const cache = {locale: null, map: null};

const currentLocale = () => {
    if (typeof document === 'undefined') return 'zh-cn';
    let raw = document.documentElement.lang;
    if (!raw && typeof location !== 'undefined') {
        try {
            raw = new URLSearchParams(location.search).get('locale') || '';
        } catch (e) {
            raw = '';
        }
    }
    if (!raw && typeof navigator !== 'undefined') raw = navigator.language;
    return String(raw || 'zh-cn').toLowerCase();
};

const isSimplifiedChinese = locale => (
    locale === 'zh' || locale === 'zh-cn' || locale.startsWith('zh-hans')
);

const buildMap = locale => {
    if (isSimplifiedChinese(locale)) return null;
    const pack = packs[locale] || packs.en || {};
    const map = {};
    for (const [zh, id] of Object.entries(REVERSE)) {
        map[zh] = pack[id] || zh;
    }
    return map;
};

const interpolate = (text, vars) => {
    if (!vars) return text;
    return String(text).replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : m));
};

export const t = (zh, vars) => {
    if (!zh) return zh;
    const locale = currentLocale();
    if (isSimplifiedChinese(locale)) return interpolate(zh, vars);
    if (cache.locale !== locale) {
        cache.locale = locale;
        cache.map = buildMap(locale);
    }
    const text = (cache.map && cache.map[zh]) || zh;
    return interpolate(text, vars);
};

export const getThemeLocale = currentLocale;
