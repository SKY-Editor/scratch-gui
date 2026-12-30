import PropTypes from 'prop-types';
import React from 'react';
import classNames from 'classnames';
import bindAll from 'lodash.bindall';

import styles from './sky-scrollbar.css';

const MIN_THUMB_HEIGHT = 32;
const DEFAULT_FADE = 180;
const DEFAULT_HIDE_DELAY = 120;

/**
 * SKYEditor 统一滚动条组件（全项目唯一模板）
 *
 * 全项目只允许两种滚动条：
 *   - SKYEditor 主题：本组件自绘的圆角细线条（悬停加深、按下变粗、可淡入淡出）；
 *   - TurboWarp / Bilup 主题：浏览器默认滚动条（本组件不挂载、不改样式）。
 *
 * 三种接入方式：
 *   1) <SkyScrollContainer>：自带 wrap + 滚动区，开箱即用；
 *   2) <SkyScrollbar target={el} />：接管已有滚动容器；
 *   3) <SkyScrollScope>：自动扫描子树内所有可滚动容器并统一挂条。
 *
 * 所有几何（轨道宽度、thumb 粗细、内缩、内容留白）与行为（显示模式、动画时长、
 * 层级）均由 props 传入并写入 CSS 变量，CSS 里不写死数值。
 *
 * 规范文档：docs/SKY-SCROLLBAR-SPEC.md
 */
class SkyScrollbar extends React.Component {
    constructor (props) {
        super(props);
        this.state = {
            active: false,
            hovering: false,
            onBar: false,
            scrollable: false,
            thumbHeight: 0,
            thumbTop: 0
        };
        this.trackRef = React.createRef();
        this.frame = null;
        this.hideTimer = 0;
        this.dragState = null;
        this.pointerFrame = 0;
        this.pointerX = 0;
        this.pointerY = 0;
        this.resizeObserver = null;
        this.mutationObserver = null;
        bindAll(this, [
            'attach',
            'detach',
            'scheduleSync',
            'sync',
            'handleScroll',
            'handleResize',
            'handleDocumentPointerMove',
            'checkPointer',
            'hitTest',
            'handleBarEnter',
            'handleBarLeave',
            'clearHideTimer',
            'handleThumbPointerDown',
            'handlePointerMove',
            'handlePointerUp',
            'handleTrackPointerDown'
        ]);
    }

    componentDidMount () {
        this.attach();
    }

    componentDidUpdate (prevProps) {
        if (prevProps.target !== this.props.target) {
            this.detach(prevProps.target);
            this.attach();
        }
    }

    componentWillUnmount () {
        this.detach();
        this.clearHideTimer();
        if (this.frame) {
            cancelAnimationFrame(this.frame);
            this.frame = null;
        }
    }

    attach () {
        const {target} = this.props;
        if (!target) return;
        // 打标：本容器原生 thumb 退回透明（保留占位），视觉交给自绘条，避免双条同框
        target.setAttribute('data-sky-sb-managed', '1');
        target.addEventListener('scroll', this.handleScroll, {passive: true});
        // 悬停显示：不监听容器 / 条自身的 pointerenter、pointerleave。
        // 条是独立浮层（fixed 或窗口内绝对定位），DOM 上不属于容器；
        // 监听容器 leave 会在「指针移到条上」时立刻判定离开，条随即淡出
        // —— 也就是「鼠标放进滚动条上，条自己消失」。
        // 改为全局 pointermove + 矩形判定：容器矩形与条矩形任一命中就算「在组件上」，
        // 条被算作组件的一部分，指针停条上不会误判离开。
        if (this.props.mode === 'hover') {
            document.addEventListener('pointermove', this.handleDocumentPointerMove, {passive: true});
        }
        window.addEventListener('resize', this.handleResize);
        // 窗口缩放拖拽期间滚动条暂缓自身同步（由窗口松手后的统一事件刷新一次），
        // 避免每帧重渲染与指针悬停判定引发整窗样式重算。
        window.addEventListener('sky-window-resize-end', this.handleResize);
        if (typeof ResizeObserver !== 'undefined') {
            this.resizeObserver = new ResizeObserver(() => {
                if (typeof window !== 'undefined' && window.__skyWindowResizing) return;
                this.scheduleSync();
            });
            this.resizeObserver.observe(target);
        }
        if (typeof MutationObserver !== 'undefined') {
            this.mutationObserver = new MutationObserver(this.scheduleSync);
            this.mutationObserver.observe(target, {
                attributes: true,
                attributeFilter: ['class', 'style', 'hidden'],
                childList: true,
                subtree: true
            });
        }
        // 滚动条挂在容器上时，容器初始就可能已经溢出，首帧同步一次；
        // 窗口缩放拖拽期间挂载的先跳过，由松手后的 sky-window-resize-end 统一同步。
        if (typeof window === 'undefined' || !window.__skyWindowResizing) this.sync();
    }

    detach (target = this.props.target) {
        if (target) {
            target.removeAttribute('data-sky-sb-managed');
            target.removeEventListener('scroll', this.handleScroll);
        }
        document.removeEventListener('pointermove', this.handleDocumentPointerMove);
        if (this.pointerFrame) {
            cancelAnimationFrame(this.pointerFrame);
            this.pointerFrame = 0;
        }
        window.removeEventListener('resize', this.handleResize);
        window.removeEventListener('sky-window-resize-end', this.handleResize);
        if (this.resizeObserver) {
            this.resizeObserver.disconnect();
            this.resizeObserver = null;
        }
        if (this.mutationObserver) {
            this.mutationObserver.disconnect();
            this.mutationObserver = null;
        }
        window.removeEventListener('pointermove', this.handlePointerMove);
        window.removeEventListener('pointerup', this.handlePointerUp);
        window.removeEventListener('pointercancel', this.handlePointerUp);
        this.dragState = null;
    }

    clearHideTimer () {
        if (this.hideTimer) {
            window.clearTimeout(this.hideTimer);
            this.hideTimer = 0;
        }
    }

    /* 悬停判定的唯一入口：指针是否落在「滚动容器 ∪ 滚动条」矩形内。
     * 条是组件的一部分，指针停在条上不会被判定为「离开容器」。 */
    handleDocumentPointerMove (e) {
        // 拖动窗口边框缩放时指针贴着窗口外缘，布局尚未提交前会被误判成落在滚动容器内，
        // 导致缩放中滚动条突然亮起并触发整窗样式重算；缩放期间直接忽略指针悬停判定。
        if (typeof window !== 'undefined' && window.__skyWindowResizing) return;
        this.pointerX = e.clientX;
        this.pointerY = e.clientY;
        // 节流：全站可能有十几个条同时挂监听，逐条每帧量矩形会拖慢指针跟随。
        // 40ms 一次（25Hz）对「碰到才显示」的观感完全够，且不会在快速划过时抖动。
        const now = Date.now();
        if (now - (this.lastCheckAt || 0) < 40) return;
        this.lastCheckAt = now;
        this.checkPointer();
    }

    checkPointer () {
        if (this.props.mode !== 'hover' || this.dragState) return;
        if (this.pointerFrame) return;
        this.pointerFrame = requestAnimationFrame(() => {
            this.pointerFrame = 0;
            if (typeof window !== 'undefined' && window.__skyWindowResizing) return;
            const hit = this.hitTest(this.pointerX, this.pointerY);
            if (hit.inHost || hit.onBar) {
                this.handleBarEnter();
            } else if (this.state.hovering) {
                this.handleBarLeave();
            }
            // 粗细由状态驱动，不依赖 CSS :hover —— 条是浮层（fixed / 窗口内绝对定位），
            // 在部分层叠环境里 :hover 命不中，指针放到条上时粗细不会变化。
            if (hit.onBar !== this.state.onBar) this.setState({onBar: hit.onBar});
        });
    }

    hitTest (x, y) {
        const {target} = this.props;
        const track = this.trackRef.current;
        const tol = 2;
        let inHost = false;
        let onBar = false;
        if (target) {
            const r = target.getBoundingClientRect();
            if (x >= r.left - tol && x <= r.right + tol && y >= r.top - tol && y <= r.bottom + tol) {
                inHost = true;
            }
        }
        if (track) {
            // 条自身命中区：横向不放宽（轨道本身已有 10px），纵向给 2px 容差
            const t = track.getBoundingClientRect();
            if (x >= t.left && x <= t.right && y >= t.top - tol && y <= t.bottom + tol) {
                onBar = true;
            }
        }
        return {inHost, onBar};
    }

    handleBarEnter () {
        this.clearHideTimer();
        if (!this.state.hovering) this.setState({hovering: true});
    }

    handleBarLeave () {
        // 拖动中不允许因指针离开而隐藏
        if (this.state.active) return;
        this.clearHideTimer();
        this.hideTimer = window.setTimeout(() => {
            this.hideTimer = 0;
            this.setState({hovering: false});
        }, this.props.hideDelay);
    }

    handleScroll () {
        this.sync();
    }

    handleResize () {
        this.sync();
    }

    /* 合并同一帧内的多次同步请求，避免内容变化时反复重排 */
    scheduleSync () {
        if (typeof window !== 'undefined' && window.__skyWindowResizing) return;
        if (this.frame) return;
        this.frame = requestAnimationFrame(() => {
            this.frame = null;
            if (typeof window !== 'undefined' && window.__skyWindowResizing) return;
            this.sync();
        });
    }

    sync () {
        const {target, minThumbHeight} = this.props;
        const track = this.trackRef.current;
        if (!track) return;
        if (!target) {
            if (this.state.scrollable) this.setState({scrollable: false, active: false});
            return;
        }
        const trackHeight = track.clientHeight;
        const scrollable = target.scrollHeight - target.clientHeight;
        if (trackHeight <= 0 || scrollable <= 1) {
            if (this.state.scrollable) {
                this.setState({scrollable: false, active: false});
            }
            return;
        }
        const ratio = target.clientHeight / target.scrollHeight;
        const thumbHeight = Math.max(
            Math.min(minThumbHeight, trackHeight),
            Math.min(trackHeight, Math.round(trackHeight * ratio))
        );
        const maxTop = Math.max(0, trackHeight - thumbHeight);
        const progress = target.scrollTop / Math.max(1, scrollable);
        const thumbTop = Math.round(maxTop * Math.min(1, Math.max(0, progress)));
        if (
            this.state.scrollable === true &&
            this.state.thumbHeight === thumbHeight &&
            this.state.thumbTop === thumbTop
        ) {
            return;
        }
        this.setState({scrollable: true, thumbHeight, thumbTop});
    }

    handleThumbPointerDown (e) {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        const {target} = this.props;
        if (!target) return;
        this.clearHideTimer();
        this.dragState = {
            startY: e.clientY,
            startScrollTop: target.scrollTop
        };
        this.setState({active: true, hovering: true});
        window.addEventListener('pointermove', this.handlePointerMove);
        window.addEventListener('pointerup', this.handlePointerUp);
        window.addEventListener('pointercancel', this.handlePointerUp);
    }

    handlePointerMove (e) {
        const {target} = this.props;
        const track = this.trackRef.current;
        if (!target || !track || !this.dragState) return;
        const maxTop = Math.max(0, track.clientHeight - this.state.thumbHeight);
        if (maxTop <= 0) return;
        const scrollable = target.scrollHeight - target.clientHeight;
        const delta = e.clientY - this.dragState.startY;
        target.scrollTop = this.dragState.startScrollTop + ((delta / maxTop) * scrollable);
    }

    handlePointerUp () {
        this.dragState = null;
        this.setState({active: false});
        window.removeEventListener('pointermove', this.handlePointerMove);
        window.removeEventListener('pointerup', this.handlePointerUp);
        window.removeEventListener('pointercancel', this.handlePointerUp);
        // 松开后按指针真实位置重新判定：仍停在条上就不该收起
        if (this.props.mode === 'hover') this.checkPointer();
    }

    handleTrackPointerDown (e) {
        if (e.button !== 0) return;
        const {target} = this.props;
        const track = this.trackRef.current;
        if (!target || !track) return;
        e.preventDefault();
        const rect = track.getBoundingClientRect();
        const usable = Math.max(1, rect.height - this.state.thumbHeight);
        const ratio = (e.clientY - rect.top - (this.state.thumbHeight / 2)) / usable;
        const scrollable = target.scrollHeight - target.clientHeight;
        target.scrollTop = Math.max(0, Math.min(scrollable, ratio * scrollable));
        this.setState({active: true, hovering: true});
        window.addEventListener('pointerup', this.handlePointerUp);
        window.addEventListener('pointercancel', this.handlePointerUp);
    }

    /* 几何 / 行为参数统一写进 CSS 变量：调用方传什么就是什么，样式层不写死 */
    buildStyle () {
        const {
            insetX,
            insetY,
            trackWidth,
            thumbWidth,
            thumbWidthHover,
            thumbWidthActive,
            fadeDuration,
            zIndex,
            style
        } = this.props;
        const vars = {
            '--sky-scrollbar-fade': `${fadeDuration}ms`
        };
        if (typeof insetX === 'number') vars['--sky-scrollbar-inset-x'] = `${insetX}px`;
        if (typeof insetY === 'number') vars['--sky-scrollbar-inset-y'] = `${insetY}px`;
        if (typeof trackWidth === 'number') vars['--sky-scrollbar-track-width'] = `${trackWidth}px`;
        if (typeof thumbWidth === 'number') vars['--sky-scrollbar-thumb-width'] = `${thumbWidth}px`;
        if (typeof thumbWidthHover === 'number') {
            vars['--sky-scrollbar-thumb-width-hover'] = `${thumbWidthHover}px`;
        }
        if (typeof thumbWidthActive === 'number') {
            vars['--sky-scrollbar-thumb-width-active'] = `${thumbWidthActive}px`;
        }
        if (typeof zIndex === 'number') vars['--sky-scrollbar-z'] = zIndex;
        return Object.assign(vars, style);
    }

    render () {
        const {className, light, mode} = this.props;
        const {active, hovering, onBar, scrollable, thumbHeight, thumbTop} = this.state;
        // 始终显示：只要内容溢出就亮；碰触显示：容器悬停或拖动时亮
        const shown = scrollable && (mode === 'always' || hovering || active);
        return (
            <div
                className={classNames(styles.skyScrollbar, className, {
                    [styles.skyScrollbarHidden]: !shown
                })}
                data-shown={shown ? '1' : '0'}
                data-on-bar={onBar ? '1' : '0'}
                data-mode={mode}
                style={this.buildStyle()}
                onPointerDown={this.handleTrackPointerDown}
                ref={this.trackRef}
            >
                <div
                    className={classNames(styles.skyScrollbarThumb, {
                        [styles.skyScrollbarThumbLight]: light,
                        [styles.skyScrollbarThumbActive]: active
                    })}
                    style={{
                        height: `${thumbHeight}px`,
                        top: `${thumbTop}px`
                    }}
                    onPointerDown={this.handleThumbPointerDown}
                />
            </div>
        );
    }
}

SkyScrollbar.propTypes = {
    className: PropTypes.string,
    // 淡出延迟：鼠标离开后多久收起（毫秒），避免从容器移到条上时闪烁
    hideDelay: PropTypes.number,
    // 淡入淡出时长（毫秒）
    fadeDuration: PropTypes.number,
    // 滚动条距容器右 / 上下边缘的内缩（px）
    insetX: PropTypes.number,
    insetY: PropTypes.number,
    // 兼容旧调用：浅色容器标记（当前视觉已统一中性灰，保留 API 不报错）
    light: PropTypes.bool,
    // 内容与滚动条之间的留白（px），仅 SkyScrollContainer / Scope 生效
    contentGap: PropTypes.number,
    minThumbHeight: PropTypes.number,
    // 显示模式：always = 始终显示；hover = 鼠标碰到滚动容器才显示
    mode: PropTypes.oneOf(['always', 'hover']),
    style: PropTypes.object,
    target: PropTypes.object,
    // 轨道宽度 / thumb 常态宽度 / 悬停宽度 / 按下宽度（px）
    thumbWidth: PropTypes.number,
    thumbWidthHover: PropTypes.number,
    thumbWidthActive: PropTypes.number,
    trackWidth: PropTypes.number,
    // 滚动条层级（默认 3，窗口内 / 全局层由调用方按需抬高）
    zIndex: PropTypes.number
};

SkyScrollbar.defaultProps = {
    className: '',
    hideDelay: DEFAULT_HIDE_DELAY,
    fadeDuration: DEFAULT_FADE,
    insetX: 6,
    insetY: 6,
    light: false,
    contentGap: 20,
    minThumbHeight: MIN_THUMB_HEIGHT,
    mode: 'always',
    style: null,
    target: null,
    thumbWidth: 4,
    // 缺省不传：悬停宽度回落到按下宽度（保持「碰条变粗」的观感）
    thumbWidthHover: undefined,
    thumbWidthActive: 8,
    trackWidth: 10,
    zIndex: 3
};

export default SkyScrollbar;
export {SkyScrollbar};
