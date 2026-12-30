import {Theme} from '.';
import AddonHooks from '../../addons/hooks';
import './global-styles.css';

const BLOCK_COLOR_NAMES = [
    // Corresponds to the name of the object in blockColors
    'motion',
    'looks',
    'sounds',
    'control',
    'event',
    'sensing',
    'pen',
    'operators',
    'data',
    'data_lists',
    'more',
    'addons'
];

let activeThemeViewTransition = null;
// 每次主题应用递增；View Transition 的异步回调只允许应用自己这一代主题，
// 防止快速连续切换时旧回调晚到，把新主题的 CSS 变量覆盖回旧值。
let guiThemeApplyGeneration = 0;

/**
 * 明暗 / 主题色切换时用浏览器原生 View Transition 做整页交叉淡入。
 * 旧实现给所有后代元素加 200ms color/background/filter 过渡，一万多个节点
 * （尤其是 Blockly SVG）会在切换时反复样式重算和重绘，造成秒级卡顿。
 * View Transition 由合成器处理整页快照，不参与逐元素布局；不支持时直接切换。
 */
/**
 * 是否启用了减少动效偏好。
 * @returns {boolean} 是否应跳过主题过渡动画
 */
const prefersReducedMotion = () => (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
);

/**
 * @param {string} css CSS color or var(--...)
 * @returns {string} evaluated CSS
 */
const evaluateCSS = css => {
    const variableMatch = css.match(/^var\(([\w-]+)\)$/);
    if (variableMatch) {
        return document.documentElement.style.getPropertyValue(variableMatch[1]);
    }
    return css;
};

/**
 * 把 CSS 颜色转成 [r, g, b]（支持 #hex / rgb() / hsl()，供亮度判定使用）
 * @param {string} color CSS 颜色
 * @returns {Array<number>|null} 0-255 的 RGB 三元组
 */
const parseColor = color => {
    if (!color) return null;
    const value = String(color).trim();

    const hex = value.match(/^#([0-9a-f]{3,8})$/i);
    if (hex) {
        let raw = hex[1];
        if (raw.length === 3 || raw.length === 4) {
            raw = raw
                .split('')
                .map(c => c + c)
                .join('');
        }
        return [
            parseInt(raw.slice(0, 2), 16),
            parseInt(raw.slice(2, 4), 16),
            parseInt(raw.slice(4, 6), 16)
        ];
    }

    const rgb = value.match(/^rgba?\(([^)]+)\)$/i);
    if (rgb) {
        const parts = rgb[1].split(/[\s,/]+/).filter(Boolean);
        if (parts.length < 3) return null;
        return parts.slice(0, 3).map(part => (
            part.endsWith('%') ? (parseFloat(part) / 100) * 255 : parseFloat(part)
        ));
    }

    const hsl = value.match(/^hsla?\(([^)]+)\)$/i);
    if (hsl) {
        const parts = hsl[1].split(/[\s,/]+/).filter(Boolean);
        if (parts.length < 3) return null;
        const h = ((parseFloat(parts[0]) % 360) + 360) % 360;
        const s = parseFloat(parts[1]) / 100;
        const l = parseFloat(parts[2]) / 100;
        const c = (1 - Math.abs((2 * l) - 1)) * s;
        const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
        const m = l - (c / 2);
        const seg = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][
            Math.min(Math.floor(h / 60), 5)
        ];
        return seg.map(channel => (channel + m) * 255);
    }

    return null;
};

/**
 * RGB 三元组的 WCAG 相对亮度（0 = 纯黑，1 = 纯白）
 * @param {Array<number>} rgb 0-255 的 RGB 三元组
 * @returns {number} 相对亮度
 */
const luminanceFromRgb = rgb => {
    if (!rgb) return 0;
    const [r, g, b] = rgb.map(channel => {
        const v = Math.min(Math.max(channel, 0), 255) / 255;
        return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return (0.2126 * r) + (0.7152 * g) + (0.0722 * b);
};

/**
 * WCAG 相对亮度（0 = 纯黑，1 = 纯白）
 * @param {string} color CSS 颜色
 * @returns {number} 相对亮度
 */
const relativeLuminance = color => luminanceFromRgb(parseColor(color));

/**
 * RGB 三元组 → CSS rgb() 字符串
 * @param {Array<number>} rgb 0-255 的 RGB 三元组
 * @returns {string} CSS rgb()
 */
const rgbToCss = rgb => `rgb(${rgb.map(channel => Math.round(channel)).join(', ')})`;

/**
 * 按比例混合两个 RGB 颜色
 * @param {Array<number>} from 起始色
 * @param {Array<number>} to 目标色
 * @param {number} amount 目标色占比（0-1）
 * @returns {Array<number>} 混合后的 RGB
 */
const mixRgb = (from, to, amount) => from.map((channel, index) => (
    channel + ((to[index] - channel) * amount)
));

/**
 * RGB 三元组 → CSS rgba()
 * @param {Array<number>} rgb 0-255 的 RGB 三元组
 * @param {number} alpha 透明度
 * @returns {string} CSS rgba()
 */
const rgbaFromRgb = (rgb, alpha) => (
    `rgba(${rgb.map(channel => Math.round(channel)).join(', ')}, ${alpha})`
);

/**
 * 在保持色相的前提下逐步压暗，直到在白底上的对比度达到目标值。
 * 用于浅色主题色（粉 / 青 / 浅蓝）作为白底按钮文字时仍然清晰可读。
 * @param {Array<number>} rgb 原始 RGB
 * @param {number} target 对白底的目标对比度
 * @returns {Array<number>} 压暗后的 RGB
 */
const darkenForWhiteContrast = (rgb, target = 4.5) => {
    let result = rgb.slice();
    let amount = 0;
    while (amount < 0.9 && (1.05 / (luminanceFromRgb(result) + 0.05)) < target) {
        amount += 0.02;
        result = mixRgb(rgb, [0, 0, 0], amount);
    }
    return result;
};

/**
 * 强调色底上的文字：偏亮的底色（浅青 / 粉 / 浅蓝）用深色字，中等及深色底用白字。
 * 不做严格 WCAG 4.5 判定，避免把品牌蓝也判成深色字。
 * @param {Array<number>} rgb 底色
 * @returns {string} #ffffff 或 #1e2430
 */
const textOnAccentRgb = rgb => (luminanceFromRgb(rgb) <= 0.35 ? '#ffffff' : '#1e2430');

/**
 * 读取用户「菜单栏文字颜色」偏好（mw:menu-bar-text）
 * @returns {string} 'auto' | 'light' | 'dark'
 */
const getMenuBarTextPreference = () => {
    try {
        const stored = window.localStorage.getItem('mw:menu-bar-text');
        return stored === 'light' || stored === 'dark' ? stored : 'auto';
    } catch (e) {
        return 'auto';
    }
};

/**
 * 实际写入所有 GUI 颜色变量。调用方负责在合适时机触发。
 * @param {Theme} theme the theme
 */
const applyGuiColorsNow = theme => {
    const doc = document.documentElement;

    const defaultGuiColors = Theme.light.getGuiColors();
    for (const [name, value] of Object.entries(defaultGuiColors)) {
        doc.style.setProperty(`--${name}-default`, value);
    }

    const guiColors = theme.getGuiColors();
    for (const [name, value] of Object.entries(guiColors)) {
        doc.style.setProperty(`--${name}`, value);
    }

    // SKYEditor 专属主色令牌：不再写死品牌蓝，而是从当前 accent（looks-secondary）
    // 实时派生。所有使用 --sky-accent* 的 SE 按钮 / 窗口 / 标签栏因此随主题色切换。
    const accentRgb = parseColor(guiColors['looks-secondary']);
    if (accentRgb) {
        const isDark = guiColors['color-scheme'] === 'dark';
        // 深色界面上的强调色比原色亮一档，保证暗底可读；浅色界面保持原色。
        const uiRgb = isDark ? mixRgb(accentRgb, [255, 255, 255], 0.22) : accentRgb;
        // strong 用于 hover 实心底与浅色底上的强调文字：浅色界面压暗到白底可读，
        // 深色界面继续提亮，保证暗底文字清晰。
        const strongRgb = isDark ?
            mixRgb(accentRgb, [255, 255, 255], 0.48) :
            darkenForWhiteContrast(accentRgb);
        const uiColor = rgbToCss(uiRgb);
        // 白底控件（如反馈按钮）上的主题色文字：按白底对比度压暗，
        // 浅色的粉 / 青 / 浅蓝也能保持可读，而不是只压暗固定 12%。
        const onLightRgb = darkenForWhiteContrast(accentRgb);

        doc.style.setProperty('--sky-accent', uiColor);
        doc.style.setProperty('--sky-accent-strong', rgbToCss(strongRgb));
        doc.style.setProperty('--sky-accent-on-light', rgbToCss(onLightRgb));
        doc.style.setProperty('--sky-accent-soft', rgbaFromRgb(uiRgb, isDark ? 0.20 : 0.12));
        doc.style.setProperty('--sky-theme-surface', rgbaFromRgb(uiRgb, isDark ? 0.14 : 0.05));
        doc.style.setProperty('--sky-theme-border', rgbaFromRgb(uiRgb, isDark ? 0.45 : 0.25));
        // 深色顶栏「项目名称」输入框底色：由当前 accent 压暗成同色系深色块，
        // 不再固定深蓝，否则切到粉 / 绿主题时顶栏中间会出现一块蓝。
        doc.style.setProperty(
            '--sky-project-title-bg',
            rgbToCss(mixRgb(accentRgb, [17, 24, 39], isDark ? 0.62 : 0.75))
        );
        // 内容区图标：浅色界面用压暗后的主题色，暗色界面用提亮后的主题色，
        // 纯色 SVG 通过 currentColor 取这一对颜色，实现深浅两套图标色。
        doc.style.setProperty('--sky-icon-color', rgbToCss(isDark ? uiRgb : strongRgb));
        // 内容区文字：浅色不再使用纯黑，改用略带灰的深色；暗色同步降一档亮度，
        // 避免大面积正文对比过强。
        doc.style.setProperty('--sky-content-text', isDark ? '#c9c9c9' : '#41464d');
        doc.style.setProperty('--sky-content-text-strong', isDark ? '#d8d8d8' : '#30353b');
        doc.style.setProperty('--sky-content-text-secondary', isDark ? '#a3a3a3' : '#5f656d');

        // 强调色底 / strong 底上的文字按底色亮度自动取黑或白。
        doc.style.setProperty('--sky-text-on-accent', textOnAccentRgb(uiRgb));
        doc.style.setProperty('--sky-text-on-accent-strong', textOnAccentRgb(strongRgb));
    }

    const blockColors = theme.getBlockColors();
    doc.style.setProperty('--editorTheme3-blockText', blockColors.text);
    doc.style.setProperty('--editorTheme3-inputColor', blockColors.textField);
    doc.style.setProperty('--editorTheme3-inputColor-text', blockColors.textFieldText);
    for (const color of BLOCK_COLOR_NAMES) {
        doc.style.setProperty(`--editorTheme3-${color}-primary`, blockColors[color].primary);
        doc.style.setProperty(`--editorTheme3-${color}-secondary`, blockColors[color].secondary);
        doc.style.setProperty(`--editorTheme3-${color}-tertiary`, blockColors[color].tertiary);
        doc.style.setProperty(`--editorTheme3-${color}-field-background`, blockColors[color].quaternary);
    }

    // Some browsers will color their interfaces to match theme-color, so if we make it the same color as our
    // menu bar, it'll look pretty cool.
    let metaThemeColor = document.head.querySelector('meta[name=theme-color]');
    if (!metaThemeColor) {
        metaThemeColor = document.createElement('meta');
        metaThemeColor.setAttribute('name', 'theme-color');
        document.head.appendChild(metaThemeColor);
    }
    metaThemeColor.setAttribute('content', evaluateCSS(guiColors['menu-bar-background']));

    // 顶栏文字/图标颜色：按顶栏实际底色亮度自动取黑或白。
    // 原因：不同主题色（accent）明暗差异极大（黄色、浅蓝偏亮，紫、绿偏深），
    // 固定白字会在浅色 accent 上完全看不见。用户手动指定 light/dark 时优先尊重。
    const menuBarBackground = evaluateCSS(guiColors['menu-bar-background'] || '');
    if (menuBarBackground) {
        const preference = getMenuBarTextPreference();
        let menuBarForeground = '#ffffff';
        if (preference === 'light') {
            menuBarForeground = '#ffffff';
        } else if (preference === 'dark') {
            menuBarForeground = '#000000';
        } else if (relativeLuminance(menuBarBackground) > 0.42) {
            // 阈值 0.42：yellow(#ffcc00) / pale-blue(#75C1C4) 这类浅色主题色转近黑文字，
            // blue / green / red / purple 等深一些的主题色仍保持白字。
            menuBarForeground = '#000000';
        }
        doc.style.setProperty('--menu-bar-foreground', menuBarForeground);
    }

    // 主题色 / 明暗切换后，顶栏单色图标需要按新底色重新反色，
    // 通知 lib/iconContrast.js 重算（该模块监听 sky:theme-change）。
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new CustomEvent('sky:theme-change'));
    }

    // a horrible hack for icons...
    window.Recolor = {
        primary: guiColors['looks-secondary']
    };
    AddonHooks.recolorCallbacks.forEach(i => i());
};

/**
 * 主题切换入口：已有颜色变量时用 View Transition 整页淡入；首屏或降级时直接写。
 * @param {Theme} theme the theme
 */
const applyGuiColors = theme => {
    const doc = document.documentElement;
    const canAnimate = (
        doc.style.getPropertyValue('--sky-accent') &&
        typeof document.startViewTransition === 'function' &&
        document.visibilityState === 'visible' &&
        !prefersReducedMotion()
    );

    const generation = ++guiThemeApplyGeneration;

    const cancelActiveTransition = () => {
        const active = activeThemeViewTransition;
        activeThemeViewTransition = null;
        if (!active) return;
        try {
            if (typeof active.skipTransition === 'function') {
                active.skipTransition();
            }
        } catch (e) {
            // 忽略：过渡已结束时 skip 可能抛错
        }
    };

    if (!canAnimate || activeThemeViewTransition) {
        cancelActiveTransition();
        applyGuiColorsNow(theme);
        return;
    }

    let applied = false;
    try {
        const transition = document.startViewTransition(() => {
            // 在真正执行更新前再检查一次：如果期间已经有更新的一次主题应用，
            // 这里绝不能用过期的 theme 覆盖最新变量。
            if (generation !== guiThemeApplyGeneration) return;
            applied = true;
            applyGuiColorsNow(theme);
        });
        activeThemeViewTransition = transition;
        const clear = () => {
            if (activeThemeViewTransition === transition) {
                activeThemeViewTransition = null;
            }
        };
        // Electron 首屏可能把 transition abort，ready 拒绝时不会抛到 finished。
        // 这里兜底应用一次颜色，避免未处理 rejection 被崩溃处理器接住。
        if (transition.ready && typeof transition.ready.catch === 'function') {
            transition.ready.catch(() => {
                if (!applied && generation === guiThemeApplyGeneration) {
                    applied = true;
                    applyGuiColorsNow(theme);
                }
                clear();
            });
        }
        transition.finished.then(clear, clear);
    } catch (e) {
        if (activeThemeViewTransition) {
            activeThemeViewTransition = null;
        }
        if (generation === guiThemeApplyGeneration) {
            applyGuiColorsNow(theme);
        }
    }
};

export {
    applyGuiColors
};
