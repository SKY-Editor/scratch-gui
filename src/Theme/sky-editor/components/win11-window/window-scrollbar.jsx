import SkyScrollbar from '../../../../components/sky-scrollbar/sky-scrollbar.jsx';
import {
    ensureContentGap,
    isCodeArea,
    isScrollableElement,
    releaseContentGap
} from '../../../../components/sky-scrollbar/sky-scrollbar-utils.js';
import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react';
import styles from './window-scrollbar.css';

/*
 * 窗口内滚动条 —— 与窗口同一个组件、同一棵 DOM、同一个层叠上下文。
 *
 * 为什么不用「轨道挂 body、逐帧追赶窗口」的全局挂载器方案（该方案已归档至 归档-20261118/）：
 *   旧方案把轨道 createElement 到 body，再每帧 getBoundingClientRect 去追赶窗口。
 *   窗口拖动是「窗口自身 CSS 布局变化」，浏览器在渲染阶段同帧完成；
 *   而挂到 body 的轨道必须等下一帧 rAF 才读到新的窗口坐标，
 *   于是永远慢一帧、且多帧合并时出现拖影（用户看到的「延迟拖尾」）。
 *   同时 body 下的独立节点无法与某个窗口共用 z-index，只能被顶到全局最高层，
 *   于是「滚动条压在所有窗口之上」。
 *
 * 外观与交互一律复用统一组件 <SkyScrollbar>：
 *   轨道宽度、thumb 粗细、悬停变深、按下变粗、淡入淡出、内缩全部由 props 下发，
 *   本文件不画 thumb、不自建颜色、不写死任何几何数值。
 *
 * 现在的做法：轨道作为 .win11-window 的绝对定位子节点，
 *   - 坐标是「相对窗口」的常量，窗口平移/缩放时无需任何 JS 参与 → 零延迟；
 *   - 层叠跟随窗口自身 z-index（510+），不会再压过别的窗口；
 *   - 超出窗口的部分被 .win11-window 的 overflow:hidden + 圆角自然裁掉。
 */

// 仅 class/style 变化走此防抖；结构变化走下一帧立即重测（scheduleMeasureRaf）
const SCAN_DEBOUNCE = 30;
// 窗口连续缩放时只做轻量的几何同步；等缩放停下来再做一次全量重扫，
// 避免每帧遍历整棵窗口 DOM 造成拖拽缩放严重卡顿。
const RESIZE_SCAN_DELAY = 160;

/**
 * 窗口内自绘滚动条。
 * @param {object} props 组件属性
 * @param {object} props.hostRef 窗口根节点 ref（.win11-window）
 * @returns {React.ReactElement|null} 滚动条层
 */
const WindowScrollbar = ({
    hostRef,
    light,
    mode,
    insetX,
    insetY,
    contentGap,
    fadeDuration,
    hideDelay,
    revision
}) => {
    const [bars, setBars] = useState([]);
    const barsRef = useRef([]);
    const scanTimerRef = useRef(0);
    const measureRafRef = useRef(0);
    const geometryRafRef = useRef(0);
    const resizeScanTimerRef = useRef(0);
    const modeRef = useRef(null);
    const containerObserverRef = useRef(null);
    // 每个滚动容器分配一个稳定 key（由 DOM 节点身份决定）：窗口移动/缩放/跨列导致
    // scrollHeight、坐标变化时不再换 key，避免把 SkyScrollbar 卸载重挂；重挂会在
    // 窗口 DOM 里插入新节点并在 mount 时同步布局，造成松手后 60ms+ 的长任务。
    const barKeyMapRef = useRef(null);
    if (!barKeyMapRef.current) barKeyMapRef.current = new WeakMap();
    const barKeySeqRef = useRef(0);
    const getBarKey = el => {
        const map = barKeyMapRef.current;
        let key = map.get(el);
        if (!key) {
            barKeySeqRef.current += 1;
            key = `bar-${barKeySeqRef.current}`;
            map.set(el, key);
        }
        return key;
    };

    const measure = useCallback(() => {
        const host = hostRef && hostRef.current;
        if (!host) return;
        const hostRect = host.getBoundingClientRect();
        // 开窗动画（win11-open：scale 0.88→1）期间 getBoundingClientRect 会被 transform
        // 缩放：直接相减会把槽位记成「缩放后坐标」，动画结束后若无人重测，槽位就永久
        // 偏移 (1-s)×距离（远端容器可达几十 px，即用户反馈的「滚动条错位 / 图层显示错误」）。
        // 宿主 rect ÷ 自身布局宽求出当前缩放、换算回布局坐标 → 平移与缩放都免疫，
        // 动画期间测得的坐标也正确，不再依赖「动画结束后补测」这种碰运气的时序。
        const hostScale = host.offsetWidth > 0 ? hostRect.width / host.offsetWidth : 1;
        const next = [];
        // 手动遍历并支持 data-sky-scrollbar-ignore-subtree：列表卡片等「内部不可能再有
        // 滚动容器」的大子树直接跳过，避免每次全量扫描对上千个卡片子节点做布局读取
        // （60 张扩展卡片时一次扫描约 70ms，会造成窗口缩放结束后的长任务卡顿）。
        const visit = el => {
            if (el.hasAttribute('data-sky-window-bar-root') ||
                el.hasAttribute('data-sky-scrollbar-ignore-subtree')) return;
            // 回收：补过 contentGap、现在可见却不再溢出的容器 → 撤掉内边距。
            // 不回收会留下「滚动条没了、白边还在」的凭空留白（规范 2.4 禁止的事故）。
            // 只有真正补过 padding 的容器才需要读布局，避免每次全扫对全部节点调用 getClientRects。
            if (el.hasAttribute('data-sky-sb-pad') && el.getClientRects().length) releaseContentGap(el);
            if (isScrollableElement(el)) {
                // 内容与滚动条分离（规范 §2.4 L2 场景）
                ensureContentGap(el, contentGap);
                const rect = el.getBoundingClientRect();
                // 尺寸取布局值（不随 transform 缩放）；坐标用缩放校正后的布局值：
                // 动画期间与动画结束后测得的槽位一致，key 因此稳定，不会逐帧重挂载。
                // 取整：拖窗时 rect 的亚像素抖动会变成槽位 style 每帧重写，
                // 表现为「拖动窗口时滚动条闪一下」；整数让 key 与 style 双双稳定。
                const top = Math.round((rect.top - hostRect.top) / hostScale);
                const rawLeft = Math.round((rect.left - hostRect.left) / hostScale);
                const bar = {
                    el,
                    key: getBarKey(el),
                    top,
                    height: el.offsetHeight,
                    width: el.offsetWidth,
                    rawLeft,
                    tag: `${(el.className || '').toString().split(' ')[0]}|${el.clientWidth}x${el.clientHeight}`
                };
                next.push(bar);
                // 每轮都把容器交给 ResizeObserver：只监听窗口根节点会漏掉
                // 「容器在窗口内变高变矮」（切 Tab、内容撑开、窗口缩放）的情况，
                // 轨道高度会停在旧值，thumb 位置与拖动比例全部算错。
                if (containerObserverRef.current) containerObserverRef.current.observe(el);
            }
            const children = el.children;
            for (let i = 0; i < children.length; i++) visit(children[i]);
        };
        const hostChildren = host.children;
        for (let i = 0; i < hostChildren.length; i++) visit(hostChildren[i]);
        const prev = barsRef.current;
        const same = prev.length === next.length && next.every((bar, i) => {
            const old = prev[i];
            return old.el === bar.el && old.key === bar.key && old.top === bar.top &&
                old.rawLeft === bar.rawLeft && old.height === bar.height &&
                old.width === bar.width && old.tag === bar.tag;
        });
        if (same) return;
        barsRef.current = next;
        setBars(next);
    }, [hostRef, contentGap]);

    // 轻量几何同步：窗口连续缩放时只更新「已经接管」的少量滚动容器，
    // 不再遍历整棵窗口 DOM，也不触发 React 子树的额外重排。
    const updateGeometry = useCallback(() => {
        const host = hostRef && hostRef.current;
        if (!host) return;
        const prev = barsRef.current;
        if (!prev.length) return;
        const hostRect = host.getBoundingClientRect();
        const hostScale = host.offsetWidth > 0 ? hostRect.width / host.offsetWidth : 1;
        let changed = false;
        const next = [];
        prev.forEach(bar => {
            const el = bar.el;
            if (!el || !el.isConnected || !isScrollableElement(el)) {
                changed = true;
                return;
            }
            const rect = el.getBoundingClientRect();
            const top = Math.round((rect.top - hostRect.top) / hostScale);
            const rawLeft = Math.round((rect.left - hostRect.left) / hostScale);
            const height = el.offsetHeight;
            const width = el.offsetWidth;
            const key = bar.key;
            const tag = `${(el.className || '').toString().split(' ')[0]}|${el.clientWidth}x${el.clientHeight}`;
            if (top !== bar.top || rawLeft !== bar.rawLeft ||
                height !== bar.height || width !== bar.width || tag !== bar.tag) changed = true;
            next.push({el, key, top, height, width, rawLeft, tag});
        });
        if (!changed) return;
        barsRef.current = next;
        setBars(next);
    }, [hostRef]);

    const remeasureSoon = useCallback(() => {
        window.clearTimeout(scanTimerRef.current);
        scanTimerRef.current = window.setTimeout(measure, SCAN_DEBOUNCE);
    }, [measure]);

    // 内容结构变化（子节点增删：切 Tab / 列表刷新 / 面板展开）→ 下一帧立即重测。
    // 这是「滚动条显示隐藏、位置慢半拍」的主要来源；rAF 合并保证每帧至多一次
    // measure（布局过滤前置后单次很便宜），既不掉帧也不空转。
    const scheduleMeasureRaf = useCallback(() => {
        if (measureRafRef.current) return;
        measureRafRef.current = window.requestAnimationFrame(() => {
            measureRafRef.current = 0;
            measure();
        });
    }, [measure]);

    const scheduleGeometryRaf = useCallback(() => {
        if (geometryRafRef.current) return;
        geometryRafRef.current = window.requestAnimationFrame(() => {
            geometryRafRef.current = 0;
            updateGeometry();
        });
    }, [updateGeometry]);

    const scheduleResizeScan = useCallback(() => {
        window.clearTimeout(resizeScanTimerRef.current);
        resizeScanTimerRef.current = window.setTimeout(() => {
            resizeScanTimerRef.current = 0;
            measure();
        }, RESIZE_SCAN_DELAY);
    }, [measure]);

    // 首帧同步测量（useLayoutEffect：首帧绘制前完成 → 开窗第一帧滚动条就位，不"闪现"）
    // + revision（最大化/尺寸）变化：模式切换做全量重扫，连续尺寸变化只做轻量几何同步。
    useLayoutEffect(() => {
        const mode = typeof revision === 'string' ? revision.split(':')[0] : '';
        if (!barsRef.current.length || modeRef.current !== mode) {
            modeRef.current = mode;
            measure();
        } else {
            updateGeometry();
        }
        const raf = window.requestAnimationFrame(updateGeometry);
        return () => window.cancelAnimationFrame(raf);
    }, [measure, updateGeometry, revision]);

    // 内部结构变化（切 Tab、列表增删、折叠面板展开）→ 防抖重扫
    useEffect(() => {
        const host = hostRef && hostRef.current;
        if (!host || typeof MutationObserver === 'undefined') return undefined;
        const observer = new MutationObserver(records => {
            // 缩放期间窗口每帧都在变尺寸，此时任何重扫都会在拖拽中强制同步布局；
            // 等松手后的 sky-window-resize-end 统一重扫即可。
            if (typeof window !== 'undefined' && window.__skyWindowResizing) return;
            // 跳过自绘槽/条内部的样式回写（thumb 每次滚动都改 style，不跳过会形成
            // 「滚动 → thumb 更新 → 全量重测 → 重渲染」的空转循环）。
            // 宿主窗口自身的 style（拖动/缩放每帧改 left/top/width/height）也不代表内容结构变化。
            let structural = false;
            let useful = false;
            let ignoreChanged = false;
            for (let i = 0; i < records.length; i++) {
                const t = records[i].target;
                if (t === host) continue;
                if (t && t.nodeType === 1 && t.closest && t.closest('[data-sky-window-bar]')) {
                    continue;
                }
                useful = true;
                if (records[i].type === 'childList') structural = true;
                // 全屏浮层（如歌词页）打开/关闭时，正文子树被标记 ignore-subtree：
                // 立即重测，避免被覆盖页面的滚动条继续压在浮层之上。
                if (records[i].type === 'attributes' &&
                    records[i].attributeName === 'data-sky-scrollbar-ignore-subtree') {
                    ignoreChanged = true;
                }
            }
            if (!useful) return;
            if (ignoreChanged) {
                measure();
                return;
            }
            // 结构变化 → 下一帧立即重测（显示/隐藏延迟主源）；仅 class/style → 短防抖
            if (structural) scheduleMeasureRaf();
            else remeasureSoon();
        });
        observer.observe(host, {childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'hidden', 'data-sky-scrollbar-ignore-subtree']});
        return () => observer.disconnect();
    }, [hostRef, measure, remeasureSoon, scheduleMeasureRaf]);

    // 窗口尺寸变化（缩放/最大化/内容撑开）→ 现有滚动条只做轻量几何同步；
    // 等缩放停稳后再全量重扫一次，补上因尺寸变化而新增/消失的可滚动容器。
    useEffect(() => {
        const host = hostRef && hostRef.current;
        if (!host) return undefined;
        if (typeof ResizeObserver === 'undefined') {
            window.addEventListener('resize', scheduleGeometryRaf);
            return () => window.removeEventListener('resize', scheduleGeometryRaf);
        }
        const onResize = () => {
            // 窗口缩放期间由窗口组件直接改 DOM 尺寸，滚动条整体先不动：
            // 缩放的每一帧都同步槽位会触发 SkyScrollbar 重渲染与悬停判定，
            // 造成整窗样式重算；等松手时由 sky-window-resize-end 统一刷新一次。
            if (typeof window !== 'undefined' && window.__skyWindowResizing) return;
            scheduleGeometryRaf();
            scheduleResizeScan();
        };
        const onResizeEnd = () => {
            scheduleGeometryRaf();
            scheduleResizeScan();
        };
        // 布局尺寸变了要重测每个滚动框的坐标（不只是 thumb），否则轨道会停在旧位置
        const observer = new ResizeObserver(onResize);
        observer.observe(host);
        containerObserverRef.current = observer;
        barsRef.current.forEach(bar => bar.el && observer.observe(bar.el));
        window.addEventListener('sky-window-resize-end', onResizeEnd);
        return () => {
            containerObserverRef.current = null;
            observer.disconnect();
            window.removeEventListener('sky-window-resize-end', onResizeEnd);
            window.clearTimeout(resizeScanTimerRef.current);
            resizeScanTimerRef.current = 0;
        };
    }, [hostRef, scheduleGeometryRaf, scheduleResizeScan]);

    useEffect(() => () => {
        window.clearTimeout(scanTimerRef.current);
        window.clearTimeout(resizeScanTimerRef.current);
        window.cancelAnimationFrame(measureRafRef.current);
        window.cancelAnimationFrame(geometryRafRef.current);
    }, []);

    if (!bars.length) return null;

    /* 视觉与行为完全复用 SkyScrollbar —— 设置窗口左侧栏用的就是这个组件。
       每个可滚动框套一个等尺寸定位槽，槽内直接挂 SkyScrollbar，
       几何、动效、显示模式全部由 props 下发，本文件不写死任何数值。 */
    return (
        <div
            className={styles.windowScrollLayer}
            data-sky-window-bar-root=""
        >
            {bars.map(bar => (
                <div
                    key={bar.key}
                    className={styles.windowScrollSlot}
                    data-sky-window-bar=""
                    data-sky-window-bar-target={bar.tag}
                    style={{
                        top: bar.top,
                        left: bar.rawLeft,
                        width: bar.width || 0,
                        height: bar.height
                    }}
                    role="presentation"
                >
                    <SkyScrollbar
                        fadeDuration={fadeDuration}
                        hideDelay={hideDelay}
                        insetX={insetX}
                        insetY={insetY}
                        light={light}
                        mode={isCodeArea(bar.el) ? 'always' : mode}
                        target={bar.el}
                    />
                </div>
            ))}
        </div>
    );
};

WindowScrollbar.propTypes = {
    contentGap: PropTypes.number,
    fadeDuration: PropTypes.number,
    hideDelay: PropTypes.number,
    hostRef: PropTypes.shape({current: PropTypes.any}),
    insetX: PropTypes.number,
    insetY: PropTypes.number,
    light: PropTypes.bool,
    mode: PropTypes.oneOf(['always', 'hover']),
    revision: PropTypes.string
};

WindowScrollbar.defaultProps = {
    contentGap: 20,
    fadeDuration: 180,
    hideDelay: 120,
    hostRef: null,
    insetX: 6,
    insetY: 6,
    light: false,
    // 全局策略：默认「碰到才显示」，代码区由 isCodeArea 强制 always
    mode: 'hover',
    revision: ''
};

export default WindowScrollbar;
