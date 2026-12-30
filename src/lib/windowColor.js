/* 窗口配色工具（纯计算，无状态、无持久化）

   设计约定（2026-11 修订）：
   - 窗口配色是**开发期行为**：调用方写 <Win11Window windowColor="#1f2430"> 指定，
     或干脆不传，由样式表按「主题色窗口标签栏」开关决定主题色/纯白。
   - 已废除面向终端用户的逐窗口配色（右键色板 + localStorage），
     因此本模块不再读写任何存储，也不再广播配色变更事件。
*/

export const TITLEBAR_FOREGROUND_DARK = '#ffffff';
export const TITLEBAR_FOREGROUND_LIGHT = '#1f2430';

/* ── 颜色计算工具 ────────────────────────────────────────────── */

/**
 * 把任意常见颜色写法规范化为 #rrggbb；无法解析返回空字符串
 * @param {string} value
 * @returns {string}
 */
export const normalizeHexColor = value => {
    if (typeof value !== 'string') return '';
    const raw = value.trim();
    if (!raw) return '';
    const short = /^#?([0-9a-f]{3})$/i.exec(raw);
    if (short) {
        const [r, g, b] = short[1].split('');
        return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
    }
    const long = /^#?([0-9a-f]{6})$/i.exec(raw);
    if (long) return `#${long[1].toLowerCase()}`;
    return '';
};

/**
 * 解析颜色为 {r, g, b}（0-255）；支持 #rgb / #rrggbb / rgb(a)()
 * @param {string} value
 * @returns {{r: number, g: number, b: number}|null}
 */
export const parseColor = value => {
    if (typeof value !== 'string') return null;
    const raw = value.trim();
    const hex = normalizeHexColor(raw);
    if (hex) {
        return {
            r: parseInt(hex.slice(1, 3), 16),
            g: parseInt(hex.slice(3, 5), 16),
            b: parseInt(hex.slice(5, 7), 16)
        };
    }
    const rgb = /^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)/i.exec(raw);
    if (rgb) {
        return {r: Math.round(+rgb[1]), g: Math.round(+rgb[2]), b: Math.round(+rgb[3])};
    }
    // 主题色里有 hsla()（如 blue / purple），标题栏明暗判断也要能解析
    const hsl = /^hsla?\(\s*([\d.]+)(?:deg)?\s*[,\s]\s*([\d.]+)%\s*[,\s]\s*([\d.]+)%/i.exec(raw);
    if (hsl) {
        const h = ((+hsl[1] % 360) + 360) % 360 / 360;
        const s = Math.min(Math.max(+hsl[2], 0), 100) / 100;
        const l = Math.min(Math.max(+hsl[3], 0), 100) / 100;
        if (s === 0) {
            const value = Math.round(l * 255);
            return {r: value, g: value, b: value};
        }
        const q = l < 0.5 ? l * (1 + s) : (l + s) - (l * s);
        const p = (2 * l) - q;
        const hueToRgb = t => {
            let value = t;
            if (value < 0) value += 1;
            if (value > 1) value -= 1;
            if (value < 1 / 6) return p + ((q - p) * 6 * value);
            if (value < 1 / 2) return q;
            if (value < 2 / 3) return p + ((q - p) * ((2 / 3) - value) * 6);
            return p;
        };
        return {
            r: Math.round(hueToRgb(h + (1 / 3)) * 255),
            g: Math.round(hueToRgb(h) * 255),
            b: Math.round(hueToRgb(h - (1 / 3)) * 255)
        };
    }
    return null;
};

/**
 * WCAG 相对亮度（0=纯黑，1=纯白）
 * @param {string} value
 * @returns {number}
 */
export const relativeLuminance = value => {
    const rgb = parseColor(value);
    if (!rgb) return 1;
    const channel = c => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return (0.2126 * channel(rgb.r)) + (0.7152 * channel(rgb.g)) + (0.0722 * channel(rgb.b));
};

/**
 * 判断背景是否为深色（深色背景需要白色前景，浅色背景需要黑色前景）
 * 0.30 为标题栏/图标的实用分界：品牌蓝、红、紫、深绿仍取白字；
 * 浅粉、浅青、浅蓝等 pastel 背景改用近黑字/黑图标，保证可读。
 * @param {string} value
 * @returns {boolean}
 */
export const isDarkColor = value => relativeLuminance(value) < 0.30;

/**
 * 取与给定背景对比度最高的前景色（仅黑白两档，符合"深底转白、浅底转黑"）
 * @param {string} value
 * @returns {string}
 */
export const oppositeForeground = value => (isDarkColor(value) ?
    TITLEBAR_FOREGROUND_DARK :
    TITLEBAR_FOREGROUND_LIGHT);

/**
 * 计算窗口标题栏最终配色
 * 优先级：窗口自定义色 > 主题色（仅"主题色窗口标签栏"开启时）> 白色
 * @param {object} options
 * @param {string} [options.customColor] 该窗口自己的配色
 * @param {string} [options.accentColor] 主题色模式下的主题色（可能是渐变）
 * @param {string} [options.accentBaseColor] 主题色的纯色基准（用于判断明暗，渐变无法直接测亮度）
 * @param {boolean} [options.useAccent] 是否允许回退到主题色
 * @returns {{background: string, foreground: string, tone: string, source: string}}
 */
export const resolveTitlebarTheme = ({customColor, accentColor, accentBaseColor, useAccent}) => {
    const custom = normalizeHexColor(customColor);
    if (custom) {
        return {
            background: custom,
            foreground: oppositeForeground(custom),
            tone: isDarkColor(custom) ? 'dark' : 'light',
            source: 'window'
        };
    }
    if (useAccent && accentColor) {
        // 主题色可能是渐变（menu-bar-background-image），不能直接按整串算亮度；
        // 用同一个 accent 的纯色基准判断明暗，浅色主题（粉 / 青 / 浅蓝）改用深色字，
        // 否则白字压在浅粉标题栏上几乎不可读。
        const base = parseColor(accentBaseColor) || parseColor(accentColor);
        const tone = base && !isDarkColor(accentBaseColor || accentColor) ? 'light' : 'dark';
        return {
            background: accentColor,
            foreground: tone === 'dark' ? TITLEBAR_FOREGROUND_DARK : TITLEBAR_FOREGROUND_LIGHT,
            tone,
            source: 'accent'
        };
    }
    return {
        background: '',
        foreground: TITLEBAR_FOREGROUND_LIGHT,
        tone: 'light',
        source: 'default'
    };
};
