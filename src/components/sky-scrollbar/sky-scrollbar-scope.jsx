import PropTypes from 'prop-types';
import React from 'react';

import SkyScrollbar from './sky-scrollbar.jsx';
import {
    ensureContentGap,
    isCodeArea,
    isScrollableElement,
    releaseContentGap
} from './sky-scrollbar-utils.js';

import styles from './sky-scrollbar-scope.css';

/*
 * SkyScrollScope —— 页面级自动接管层
 * ------------------------------------------------------------
 * 作用：把「当前页面里所有可滚动容器」统一挂上 SKYEditor 自绘滚动条，
 *       不需要逐个容器改 JSX，也不需要维护第二套外观。
 *
 * 为什么需要它：
 *   只靠原生 ::-webkit-scrollbar 皮肤时，滚动条做不到「按下变粗 / 淡入淡出 /
 *   距边内缩 / 零占位」，全站会同时存在「带动效」和「不带动效」两种行为。
 *   本组件把页面层容器一次性收编，行为与窗口内、组件态完全一致。
 *
 * 主题隔离（硬约束）：
 *   只有 <html data-ui-theme="sky-editor"> 时才接管；TurboWarp / Bilup 主题下
 *   整层不渲染、不监听、不改任何容器样式，浏览器默认滚动条原样保留。
 *   判定读 DOM 属性而不是 redux：CSS 的作用域也是这个属性，两者必须同源。
 *
 * 定位策略：fixed 悬浮层（不参与被接管容器的布局，零占位）。
 *   - 坐标每次滚动 / 尺寸变化时重算，避免内容滚动后条停留在旧位置；
 *   - 窗口内（.win11-window）由窗口自己的滚动条层负责，这里明确排除，
 *     避免同一个容器出现两条轨道；
 *   - 所有几何与显示模式均由 props 下发，写进 CSS 变量。
 */

const SCAN_DEBOUNCE = 80;
// Blockly / Monaco / 自绘条自身的 DOM 会高频变化（拖动、滚动、flyout 切换）。
// 这些区域本来就被 isScrollableElement 排除，没必要因为它们的 mutation
// 反复触发整页扫描——那是编辑器拖动时“整体卡顿”的主要来源之一。
const MUTATION_SKIP_SELECTOR = [
    '.blocklySvg',
    '.blocklyFlyout',
    '.blocklyToolboxDiv',
    '.blocklyWidgetDiv',
    '.blocklyTooltipDiv',
    '.monaco-editor',
    '[data-sky-scroll-scope]',
    '[data-sky-auto-skip]'
].join(', ');

const isSkyTheme = () => {
    if (typeof document === 'undefined' || !document.documentElement) return false;
    return document.documentElement.getAttribute('data-ui-theme') === 'sky-editor';
};

class SkyScrollScope extends React.Component {
    constructor (props) {
        super(props);
        this.state = {active: false, bars: []};
        this.started = false;
        this.barsRef = [];
        this.scanTimer = 0;
        this.initialScanHandle = 0;
        this.initialScanType = '';
        this.scanPaused = false;
        this.frame = 0;
        this.observers = [];
        this.handleScroll = this.handleScroll.bind(this);
        this.handleMutations = this.handleMutations.bind(this);
        this.handleResize = this.scheduleScan.bind(this);
        this.scheduleScan = this.scheduleScan.bind(this);
        this.scan = this.scan.bind(this);
        this.scheduleUpdate = this.scheduleUpdate.bind(this);
        this.updatePositions = this.updatePositions.bind(this);
        this.syncTheme = this.syncTheme.bind(this);
    }

    componentDidMount () {
        if (typeof MutationObserver !== 'undefined' && document.documentElement) {
            // 主题切换时（设置面板里改主题）立即接入 / 退出
            this.themeObserver = new MutationObserver(this.syncTheme);
            this.themeObserver.observe(document.documentElement, {
                attributes: true,
                attributeFilter: ['data-ui-theme']
            });
        }
        this.syncTheme();
    }

    componentDidUpdate (prevProps) {
        if (prevProps.enabled !== this.props.enabled) this.syncTheme();
    }

    componentWillUnmount () {
        this.teardown();
        if (this.themeObserver) {
            this.themeObserver.disconnect();
            this.themeObserver = null;
        }
    }

    syncTheme () {
        const shouldStart = this.props.enabled && isSkyTheme();
        if (shouldStart && !this.started) {
            this.start();
        } else if (!shouldStart && this.started) {
            this.teardown();
            this.setState({active: false, bars: []});
        }
    }

    start () {
        if (this.started) return;
        this.started = true;
        this.setState({active: true});
        // 首屏 DOM 刚提交时全量扫描会迫使其同步布局；先让页面完成首帧，
        // 再在浏览器空闲时扫描，避免启动阶段被滚动条接管抢占主线程。
        this.scheduleInitialScan();
        window.addEventListener('resize', this.handleResize);
        // 捕获阶段：任意内层容器滚动都要重算 fixed 坐标
        window.addEventListener('scroll', this.handleScroll, true);
        if (typeof MutationObserver !== 'undefined') {
            this.mutationObserver = new MutationObserver(this.handleMutations);
            this.mutationObserver.observe(document.body, {
                childList: true,
                subtree: true,
                attributes: true,
                attributeFilter: ['class', 'style', 'hidden']
            });
        }
        if (typeof ResizeObserver !== 'undefined') {
            this.layoutObserver = new ResizeObserver(this.scheduleUpdate);
            this.layoutObserver.observe(document.body);
        }
    }

    scheduleInitialScan () {
        if (this.initialScanHandle) return;
        this.scanPaused = true;
        const run = () => {
            this.initialScanHandle = 0;
            this.initialScanType = '';
            this.scanPaused = false;
            if (this.started) this.scan();
        };
        if (typeof window.requestIdleCallback === 'function') {
            this.initialScanType = 'idle';
            this.initialScanHandle = window.requestIdleCallback(run, {timeout: 700});
        } else {
            this.initialScanType = 'timeout';
            this.initialScanHandle = window.setTimeout(run, 150);
        }
    }

    cancelInitialScan () {
        if (!this.initialScanHandle) return;
        if (this.initialScanType === 'idle' && typeof window.cancelIdleCallback === 'function') {
            window.cancelIdleCallback(this.initialScanHandle);
        } else {
            window.clearTimeout(this.initialScanHandle);
        }
        this.initialScanHandle = 0;
        this.initialScanType = '';
        this.scanPaused = false;
    }

    teardown () {
        if (!this.started) return;
        this.started = false;
        this.cancelInitialScan();
        window.clearTimeout(this.scanTimer);
        window.cancelAnimationFrame(this.frame);
        this.frame = 0;
        window.removeEventListener('resize', this.handleResize);
        window.removeEventListener('scroll', this.handleScroll, true);
        if (this.mutationObserver) {
            this.mutationObserver.disconnect();
            this.mutationObserver = null;
        }
        if (this.layoutObserver) {
            this.layoutObserver.disconnect();
            this.layoutObserver = null;
        }
        this.observers.forEach(ob => ob.disconnect());
        this.observers = [];
        // 摘标：原生皮肤立即接回，避免退出主题后容器变成"没有滚动条"
        this.barsRef.forEach(bar => {
            if (bar.el) bar.el.removeAttribute('data-sky-sb-managed');
        });
        this.barsRef = [];
    }

    handleScroll () {
        this.scheduleUpdate();
    }

    scheduleUpdate () {
        if (this.frame) return;
        this.frame = window.requestAnimationFrame(this.updatePositions);
    }

    handleMutations (records) {
        if (!this.started) return;
        for (let i = 0; i < records.length; i++) {
            const target = records[i].target;
            if (target && target.nodeType === 1 && target.closest(MUTATION_SKIP_SELECTOR)) {
                continue;
            }
            this.scheduleScan();
            return;
        }
    }

    scheduleScan () {
        if (!this.started || this.scanPaused) return;
        window.clearTimeout(this.scanTimer);
        this.scanTimer = window.setTimeout(this.scan, SCAN_DEBOUNCE);
    }

    /* 全量重扫：判定哪些容器需要挂条，并同步回收已失效的留白 */
    scan () {
        if (!this.started) return;
        const {contentGap, excludeSelector} = this.props;
        const root = document.body;
        if (!root) return;
        const found = [];
        const nodes = root.querySelectorAll('*');
        for (let i = 0; i < nodes.length; i++) {
            const el = nodes[i];
            try {
                releaseContentGap(el);
            } catch (e) {
                // 单个容器异常不影响整体扫描
            }
            if (!isScrollableElement(el, {excludeSelector})) continue;
            // 页面级默认不补内边距（fixed 条零占位）：补了会改变全站容器布局。
            // 需要「内容与条留白」的场景，把 contentGap 显式传 > 0。
            if (contentGap > 0) ensureContentGap(el, contentGap);
            found.push(el);
        }
        // 绝大多数页面（首页 / 仅窗口内滚动）没有任何页面级滚动容器。
        // 此时不要 setState，避免每次 mutation 都让整个 scope 重渲染。
        if (!found.length && !this.barsRef.length) return;
        // 复用已有条对象：同一元素不重建组件，避免拖动中被打断
        const prev = new Map(this.barsRef.map(bar => [bar.el, bar]));
        const bars = found.map((el, index) => {
            const old = prev.get(el);
            const rect = el.getBoundingClientRect();
            return {
                el,
                key: old ? old.key : `sb:${index}:${el.tagName}`,
                top: Math.round(rect.top),
                left: Math.round(rect.left),
                width: el.offsetWidth,
                height: el.offsetHeight
            };
        });
        const sameElements = bars.length === this.barsRef.length &&
            bars.every((bar, index) => bar.el === this.barsRef[index].el);
        const sameGeometry = sameElements && bars.every((bar, index) => (
            bar.top === this.barsRef[index].top &&
            bar.left === this.barsRef[index].left &&
            bar.width === this.barsRef[index].width &&
            bar.height === this.barsRef[index].height
        ));
        if (sameGeometry) return;
        this.barsRef = bars;
        this.setState({bars});
        // ResizeObserver 只在容器集合真正变化时重建；位置变化不需要重挂。
        if (!sameElements) this.observeBars(found);
    }

    observeBars (elements) {
        if (typeof ResizeObserver === 'undefined') return;
        this.observers.forEach(ob => ob.disconnect());
        this.observers = [];
        if (!elements.length) return;
        const observer = new ResizeObserver(this.scheduleUpdate);
        elements.forEach(el => observer.observe(el));
        this.observers.push(observer);
    }

    /* 位置更新：fixed 坐标随滚动变化，必须重算；不可见（视口外）的条直接不下发 */
    updatePositions () {
        this.frame = 0;
        if (!this.started || !this.barsRef.length) return;
        const vh = window.innerHeight;
        const vw = window.innerWidth;
        let changed = false;
        const bars = this.barsRef.map(bar => {
            const rect = bar.el.getBoundingClientRect();
            const visible = rect.bottom > 0 && rect.top < vh && rect.right > 0 && rect.left < vw;
            const next = {
                top: Math.round(rect.top),
                left: Math.round(rect.left),
                width: bar.el.offsetWidth,
                height: bar.el.offsetHeight,
                visible
            };
            if (
                bar.top !== next.top ||
                bar.left !== next.left ||
                bar.width !== next.width ||
                bar.height !== next.height ||
                bar.visible !== next.visible
            ) {
                changed = true;
            }
            return Object.assign({}, bar, next);
        });
        if (!changed) return;
        this.barsRef = bars;
        this.setState({bars});
    }

    render () {
        const {mode, insetX, insetY, fadeDuration, hideDelay, zIndex} = this.props;
        const {active, bars} = this.state;
        // 非 SKY 主题整层不渲染：TW / Bilup 保持浏览器默认滚动条
        if (!active) return null;
        return (
            <div
                className={styles.scopeLayer}
                data-sky-scroll-scope=""
                data-sky-scope-count={bars.length}
                style={{'--sky-scope-z': zIndex}}
            >
                {bars.map(bar => {
                    if (bar.visible === false) return null;
                    return (
                        <div
                            className={styles.scopeSlot}
                            key={bar.key}
                            style={{
                                top: bar.top,
                                left: bar.left,
                                width: bar.width,
                                height: bar.height
                            }}
                        >
                            <SkyScrollbar
                                fadeDuration={fadeDuration}
                                hideDelay={hideDelay}
                                insetX={insetX}
                                insetY={insetY}
                                mode={isCodeArea(bar.el) ? 'always' : mode}
                                target={bar.el}
                                zIndex={1}
                            />
                        </div>
                    );
                })}
            </div>
        );
    }
}

SkyScrollScope.propTypes = {
    // 页面级自绘层的层级：必须低于窗口（窗口从 510 起），否则会压在弹窗上
    zIndex: PropTypes.number,
    contentGap: PropTypes.number,
    enabled: PropTypes.bool,
    excludeSelector: PropTypes.string,
    fadeDuration: PropTypes.number,
    hideDelay: PropTypes.number,
    insetX: PropTypes.number,
    insetY: PropTypes.number,
    mode: PropTypes.oneOf(['always', 'hover'])
};

SkyScrollScope.defaultProps = {
    zIndex: 300,
    // 页面级默认 0：不补内边距，避免改变全站容器布局（fixed 条零占位）
    contentGap: 0,
    enabled: true,
    // 窗口内由 win11-window 自己的滚动条层负责，这里排除，避免两条轨道叠在一起
    excludeSelector: '.win11-window, [data-sky-window-bar-root]',
    fadeDuration: 180,
    hideDelay: 120,
    insetX: 6,
    insetY: 6,
    mode: 'hover'
};

export default SkyScrollScope;
