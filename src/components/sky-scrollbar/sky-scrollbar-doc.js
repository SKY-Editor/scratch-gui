/*
 * SKYEditor 统一滚动条 —— 文档级（整页）自绘接管
 * ------------------------------------------------------------
 * 为什么需要这个文件：
 *   1. 窗口内 / 组件态滚动条都只管自己的容器，整页滚动一直没有统一外观
 *      （原容器级 body 挂载器方案已归档，见 归档-20261118/）；
 *   2. Chromium / Edge 的文档级滚动条走 overlay 渲染，::-webkit-scrollbar
 *      的透明 border 裁切与 transition 在文档级不生效 ——
 *      页面滚动条会紧贴右边缘、首尾顶到屏幕上下边、按下也不会变粗，
 *      看起来就是「没有 6px 间距、没有 180ms 动效」的旧版。
 *
 * 做法：隐藏原生文档滚动条 + 用与容器级完全相同的一套
 *      [data-sky-sb='track'|'thumb'] 自绘条接管（视觉/交互 100% 一致）。
 *      隐藏前先测量原生滚动条占位，用 padding-right 补偿，
 *      保证任何环境下内容宽度零变化。
 */

/* 默认几何：可在 initSkyDocScrollbar(options) 里逐项覆盖，调用方传什么就是什么 */
const DEFAULTS = {
    trackWidth: 10, // 轨道宽，与全局皮肤 --sky-scrollbar-track-width 一致
    insetRight: 6, // 轨道距视口右边缘
    padY: 6, // 轨道上下留白
    minThumb: 32, // thumb 最小长度
    fadeDuration: 180, // 淡入淡出时长
    // 显示模式：always = 页面可滚动就常显；hover = 滚动中或指针停在条上才显示
    mode: 'hover',
    hoverHold: 900, // hover 模式下停止滚动后保持显示的时长（毫秒）
    lightLum: 0.62 // 背景亮度高于此值用浅色 tone
};

const STATE = {
    started: false,
    track: null,
    thumb: null,
    paintRaf: 0,
    timer: 0,
    ro: null,
    travel: 0,
    maxScroll: 0,
    hovering: false,
    lastScrollAt: 0,
    cfg: Object.assign({}, DEFAULTS)
};

function parseRgba(value) {
    const m = /rgba?\(([^)]+)\)/.exec(value || '');
    if (!m) return null;
    const parts = m[1].split(',').map(v => parseFloat(v));
    if (parts.length < 3 || parts.some(v => isNaN(v))) return null;
    const a = parts.length > 3 ? parts[3] : 1;
    return {r: parts[0], g: parts[1], b: parts[2], a};
}

// 判断视口背景是深还是浅，决定 thumb 用中性灰还是黑色半透明
function resolveTone() {
    const cands = [document.body, document.documentElement];
    for (const el of cands) {
        if (!el) continue;
        const c = parseRgba(getComputedStyle(el).backgroundColor);
        if (!c || c.a <= 0.05) continue;
        const lum = (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255;
        return lum > STATE.cfg.lightLum ? 'light' : '';
    }
    return '';
}

function maxScrollOf() {
    const de = document.documentElement;
    const body = document.body;
    const sh = Math.max(
        de.scrollHeight,
        de.offsetHeight,
        body ? body.scrollHeight : 0,
        body ? body.offsetHeight : 0
    );
    return Math.max(0, sh - window.innerHeight);
}

function setHidden() {
    if (STATE.track) STATE.track.setAttribute('data-visible', '0');
}

function paint() {
    STATE.paintRaf = 0;
    // 窗口缩放拖拽中勿读 scrollHeight/getComputedStyle：会强制同步整窗样式重算。
    if (typeof window !== 'undefined' && window.__skyWindowResizing) return;
    const track = STATE.track;
    const thumb = STATE.thumb;
    if (!track || !thumb) return;

    const vh = window.innerHeight;
    const cfg = STATE.cfg;
    const trackH = vh - cfg.padY * 2;
    track.style.top = cfg.padY + 'px';
    track.style.height = trackH + 'px';
    track.style.right = cfg.insetRight + 'px';

    const maxScroll = maxScrollOf();
    if (maxScroll <= 1 || trackH <= 0) {
        STATE.maxScroll = 0;
        setHidden();
        return;
    }

    const sh = maxScroll + vh;
    const ratio = vh / sh;
    let thumbH = Math.round(trackH * ratio);
    if (thumbH < cfg.minThumb) thumbH = cfg.minThumb;
    if (thumbH > trackH) thumbH = trackH;

    const travel = Math.max(0, trackH - thumbH);
    const st = Math.min(Math.max(window.scrollY || window.pageYOffset || 0, 0), maxScroll);
    const y = travel > 0 ? (travel * st) / maxScroll : 0;

    STATE.travel = travel;
    STATE.maxScroll = maxScroll;

    const tone = resolveTone();
    if (tone) thumb.setAttribute('data-tone', tone);
    else thumb.removeAttribute('data-tone');

    thumb.style.top = '0px';
    thumb.style.height = thumbH + 'px';
    thumb.style.transform = `translate(-50%, ${y}px)`;
    // 显示状态：always 常显；hover 只在一段时间内滚动过、或指针停在条上时显示
    const recentlyScrolled = (Date.now() - STATE.lastScrollAt) < cfg.hoverHold;
    const visible = cfg.mode === 'always' || STATE.hovering || recentlyScrolled;
    track.setAttribute('data-visible', visible ? '1' : '0');
}

function markDirty() {
    if (typeof window !== 'undefined' && window.__skyWindowResizing) return;
    if (STATE.paintRaf) return;
    STATE.paintRaf = window.requestAnimationFrame(paint);
}

function handleWindowResizeEnd() {
    window.clearTimeout(STATE.resizeEndTimer);
    // 等最后一帧窗口尺寸提交、浏览器在普通渲染帧里清掉脏样式后再量，避免松手瞬间卡一下
    STATE.resizeEndTimer = window.setTimeout(markDirty, 60);
}

function onThumbDown(e) {
    if (STATE.maxScroll <= 0 || STATE.travel <= 0) return;
    e.preventDefault();
    e.stopPropagation();

    const startY = e.clientY;
    const startScroll = window.scrollY || window.pageYOffset || 0;
    const perPx = STATE.maxScroll / STATE.travel;
    const thumb = STATE.thumb;

    thumb.setAttribute('data-active', '1');
    document.body.style.userSelect = 'none';

    const onMove = ev => {
        const delta = ev.clientY - startY;
        let next = startScroll + delta * perPx;
        if (next < 0) next = 0;
        if (next > STATE.maxScroll) next = STATE.maxScroll;
        window.scrollTo(0, next);
    };
    const onUp = () => {
        thumb.removeAttribute('data-active');
        document.body.style.userSelect = '';
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        markDirty();
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
}

// 隐藏原生文档滚动条前先测占位，用 padding 补偿，保证内容宽度不变
function reserveGutter() {
    const de = document.documentElement;
    const sbw = de.offsetWidth - de.clientWidth;
    if (sbw > 0) {
        de.style.setProperty('--sky-doc-sbw', sbw + 'px');
        de.setAttribute('data-sky-doc-pad', '1');
    }
    de.setAttribute('data-sky-doc-sb', '1');
}

function start() {
    if (STATE.started) return;
    if (!document.body) {
        // body 还没解析出来：等 DOMContentLoaded 再来，避免静默失败
        document.addEventListener('DOMContentLoaded', start, {once: true});
        return;
    }
    STATE.started = true;

    const cfg = STATE.cfg;
    const track = document.createElement('div');
    track.setAttribute('data-sky-sb', 'track');
    track.setAttribute('data-sky-doc-track', '1');
    track.setAttribute('data-visible', '0');
    // 几何与动画时长下发为 CSS 变量：global.css 只读变量，不写死数值
    track.style.setProperty('--sky-scrollbar-track-width', `${cfg.trackWidth}px`);
    track.style.setProperty('--sky-scrollbar-inset-x', `${cfg.insetRight}px`);
    track.style.setProperty('--sky-scrollbar-inset-y', `${cfg.padY}px`);
    track.style.setProperty('--sky-scrollbar-fade', `${cfg.fadeDuration}ms`);

    const thumb = document.createElement('div');
    thumb.setAttribute('data-sky-sb', 'thumb');
    thumb.setAttribute('data-sky-doc-thumb', '1');
    thumb.setAttribute('aria-hidden', 'true');

    track.appendChild(thumb);
    document.body.appendChild(track);
    STATE.track = track;
    STATE.thumb = thumb;

    // 顺序很重要：先量原生占位，再隐藏原生条
    reserveGutter();

    thumb.addEventListener('pointerdown', onThumbDown);

    window.addEventListener('scroll', markDirty, {passive: true});
    window.addEventListener('resize', markDirty, {passive: true});
    window.addEventListener('sky-window-resize-end', handleWindowResizeEnd);
    // hover 模式的时间基准：任何滚动都刷新"最近滚动"时间
    window.addEventListener('scroll', () => {
        STATE.lastScrollAt = Date.now();
    }, {passive: true});
    // 指针停在条上时保持显示（否则 hover 模式无法按住拖动）
    track.addEventListener('pointerenter', () => {
        STATE.hovering = true;
        markDirty();
    });
    track.addEventListener('pointerleave', () => {
        STATE.hovering = false;
        markDirty();
    });

    if (typeof ResizeObserver === 'function') {
        STATE.ro = new ResizeObserver(markDirty);
        STATE.ro.observe(document.body);
    }

    // 低频兜底：内容异步变化（图片/远程数据/lazy 渲染）时保证长度正确
    STATE.timer = window.setInterval(markDirty, 400);

    markDirty();
}

function stop() {
    if (!STATE.started) return;
    STATE.started = false;

    window.removeEventListener('scroll', markDirty);
    window.removeEventListener('resize', markDirty);
    window.removeEventListener('sky-window-resize-end', handleWindowResizeEnd);
    if (STATE.resizeEndTimer) {
        window.clearTimeout(STATE.resizeEndTimer);
        STATE.resizeEndTimer = 0;
    }
    if (STATE.ro) {
        STATE.ro.disconnect();
        STATE.ro = null;
    }
    if (STATE.timer) {
        window.clearInterval(STATE.timer);
        STATE.timer = 0;
    }
    if (STATE.paintRaf) {
        window.cancelAnimationFrame(STATE.paintRaf);
        STATE.paintRaf = 0;
    }
    if (STATE.thumb) STATE.thumb.removeEventListener('pointerdown', onThumbDown);
    if (STATE.track && STATE.track.parentNode) STATE.track.parentNode.removeChild(STATE.track);
    STATE.track = null;
    STATE.thumb = null;

    const de = document.documentElement;
    de.removeAttribute('data-sky-doc-sb');
    de.removeAttribute('data-sky-doc-pad');
    de.style.removeProperty('--sky-doc-sbw');
}

/**
 * 启动整页滚动条接管。
 * @param {object} [options] 几何与动画覆盖项（trackWidth / insetRight / padY /
 *                           minThumb / fadeDuration / lightLum），不传则用 DEFAULTS
 * @returns {function} dispose：卸载自绘条与全部监听
 */
function initSkyDocScrollbar(options) {
    STATE.cfg = Object.assign({}, DEFAULTS, options || {});
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', start, {once: true});
    } else {
        start();
    }
    return stop;
}

export {initSkyDocScrollbar};
export default initSkyDocScrollbar;
