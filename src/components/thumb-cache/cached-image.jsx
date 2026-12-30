import React from 'react';
import PropTypes from 'prop-types';

import {getCachedThumb, isCacheableThumb, isThumbHostBlocked} from './thumbnail-cache';

/* SKY Editor：带本地缓存的 <img>
   状态机：idle → loading → ready（缓存命中）/ native（退回原生 img）
                              native → ready / failed（才允许显示首字占位）

   要点：
   1) 屏外卡片（提前 240px 才触发）不取缓存、不发请求；
   2) deferNative：素材库用。缓存成功前不设原生 src，先显示骨架占位，
      不会一上来就掉进「首字母」失败态；缓存取不到时退回原生 <img> 再给机会；
   3) 失败要「真的加载过」才显示：缓存失败 + 原生图报错/超时才算失败，
      并且保证骨架至少显示一小段时间，避免闪一下字母又变图；
   4) 非 http(s)（data: / 本地 import 的图标）原样直出。
*/
const MIN_LOADING_MS = 400;
const NATIVE_TIMEOUT_MS = 5000;

class CachedImage extends React.Component {
    constructor (props) {
        super(props);
        this.state = {cachedSrc: '', status: 'idle'};
        this.node = null;
        this.observer = null;
        this.nativeTimer = 0;
        this.failTimer = 0;
        this.loadingAt = 0;
    }
    componentDidMount () {
        this.observe();
    }
    componentDidUpdate (prevProps) {
        if (prevProps.src !== this.props.src) {
            this.clearTimers();
            this.loadingAt = 0;
            if (this.state.cachedSrc || this.state.status !== 'idle') {
                this.setState({cachedSrc: '', status: 'idle'});
            }
            this.observe();
        }
    }
    componentWillUnmount () {
        this.unmounted = true;
        if (this.observer) {
            this.observer.disconnect();
            this.observer = null;
        }
        this.clearTimers();
    }
    clearTimers () {
        if (this.nativeTimer) {
            clearTimeout(this.nativeTimer);
            this.nativeTimer = 0;
        }
        if (this.failTimer) {
            clearTimeout(this.failTimer);
            this.failTimer = 0;
        }
    }
    observe () {
        const src = this.props.src;
        if (!isCacheableThumb(src)) return;
        if (this.observer) {
            this.observer.disconnect();
            this.observer = null;
        }
        if (isThumbHostBlocked(src)) {
            // 这台机器到 CDN 已经熔断：不再排 6 秒超时的 fetch，直接给原生 img 一次机会
            this.useNative();
            return;
        }
        if (typeof IntersectionObserver === 'undefined' || !this.node) {
            this.resolve();
            return;
        }
        this.observer = new IntersectionObserver(entries => {
            if (!entries.some(entry => entry.isIntersecting)) return;
            this.observer.disconnect();
            this.observer = null;
            this.resolve();
        }, {rootMargin: '240px 0px'});
        this.observer.observe(this.node);
    }
    resolve () {
        const src = this.props.src;
        if (!isCacheableThumb(src)) return;
        if (this.state.status !== 'idle' && this.state.status !== 'loading') return;
        this.loadingAt = this.loadingAt || Date.now();
        getCachedThumb(src).then(cached => {
            if (this.unmounted || this.props.src !== src) return;
            if (!cached || cached === src) {
                // 缓存取不到 / 环境不支持 CacheStorage：退回原生 img，浏览器也许能显示
                this.useNative();
                return;
            }
            this.setState({cachedSrc: cached, status: 'ready'});
        }).catch(() => {
            if (!this.unmounted && this.props.src === src) this.useNative();
        });
    }
    useNative () {
        if (this.unmounted) return;
        if (this.state.status === 'ready' || this.state.status === 'native') return;
        this.setState({status: 'native'});
        if (this.nativeTimer) clearTimeout(this.nativeTimer);
        this.nativeTimer = setTimeout(() => {
            this.nativeTimer = 0;
            if (this.unmounted) return;
            if (this.state.status === 'native') this.fail();
        }, NATIVE_TIMEOUT_MS);
    }
    fail () {
        if (this.unmounted || this.state.status === 'failed') return;
        // 骨架至少露一下脸，避免「先闪字母、再开始加载」的错觉
        const elapsed = this.loadingAt ? Date.now() - this.loadingAt : MIN_LOADING_MS;
        const delay = Math.max(0, MIN_LOADING_MS - elapsed);
        if (this.failTimer) clearTimeout(this.failTimer);
        this.failTimer = setTimeout(() => {
            this.failTimer = 0;
            if (this.unmounted) return;
            // 素材库靠 status=failed 切到首字占位；扩展库直接留在 <img> 上，
            // 由 onError 换成兜底图，避免 setState 又把刚换好的 src 覆盖回去。
            if (this.props.deferNative) this.setState({status: 'failed'});
            if (typeof this.props.onError === 'function') {
                // 交给调用方的必须是「像事件一样」的对象：既带 target（真实节点），
                // 也带 currentTarget。扩展卡片的 handleIconError 读的是 currentTarget，
                // 只传 target 会让它读到 undefined 并在图片错误回调里再抛一次错。
                this.props.onError({target: this.node, currentTarget: this.node});
            }
        }, delay);
    }
    handleLoad () {
        if (this.nativeTimer) {
            clearTimeout(this.nativeTimer);
            this.nativeTimer = 0;
        }
        if (this.state.status !== 'ready') this.setState({status: 'ready'});
    }
    handleError () {
        if (this.nativeTimer) {
            clearTimeout(this.nativeTimer);
            this.nativeTimer = 0;
        }
        this.fail();
    }
    render () {
        const {src, className, deferNative, loading, placeholderClassName, onError, ...rest} = this.props;
        const cacheable = isCacheableThumb(src);
        const status = this.state.status;
        // 素材库（deferNative）：始终挂同一个 <img>，只切换 src 和内联样式。
        // 原来在骨架 <span> / 图片 <img> 之间来回换节点，缩放窗口时若图片刚好加载/失败，
        // 新插入带 class 的节点会让浏览器做一次整页样式重算（约 50ms），拖拽直接掉帧。
        if (cacheable && deferNative) {
            const waiting = !this.state.cachedSrc &&
                (status === 'idle' || status === 'loading' || status === 'failed');
            return (
                <img
                    {...rest}
                    className={placeholderClassName ? `${className} ${placeholderClassName}` : className}
                    ref={node => {
                        this.node = node;
                    }}
                    decoding="async"
                    loading={loading || 'lazy'}
                    src={waiting ? undefined : (this.state.cachedSrc || src)}
                    style={waiting ? undefined : {background: 'transparent', borderRadius: 0}}
                    onLoad={() => this.handleLoad()}
                    onError={() => this.handleError()}
                />
            );
        }
        const waiting = cacheable && deferNative && !this.state.cachedSrc &&
            (status === 'idle' || status === 'loading');
        // 只有素材库（deferNative）才把失败态收成骨架/首字占位；
        // 扩展库等直接出图的场景保留 <img>，交给调用方的 onError 换成兜底图。
        if (waiting || (cacheable && deferNative && status === 'failed')) {
            return (
                <span
                    className={waiting && placeholderClassName ? `${className} ${placeholderClassName}` : className}
                    ref={node => {
                        this.node = node;
                    }}
                />
            );
        }
        return (
            <img
                {...rest}
                className={className}
                ref={node => {
                    this.node = node;
                }}
                decoding="async"
                // 默认懒加载：屏外卡片不发请求（调用方显式传 loading 时以调用方为准）
                loading={loading || 'lazy'}
                src={this.state.cachedSrc || src}
                onLoad={() => this.handleLoad()}
                onError={() => this.handleError()}
            />
        );
    }
}

CachedImage.propTypes = {
    className: PropTypes.string,
    // true：缓存成功前不设原生 src，先显示骨架（素材库用；扩展库图标保持 false）
    deferNative: PropTypes.bool,
    loading: PropTypes.string,
    onError: PropTypes.func,
    placeholderClassName: PropTypes.string,
    src: PropTypes.string
};

export default CachedImage;
