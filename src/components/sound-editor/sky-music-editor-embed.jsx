import PropTypes from 'prop-types';
import React from 'react';
import bindAll from 'lodash.bindall';
import classNames from 'classnames';

import styles from './sky-music-editor-embed.css';

/*
 * SKY 声音 / MIDI 音乐编辑器嵌入组件
 *
 * sky-sound-editor 是移植自 Gandi3 sound2 的独立应用（Vite 构建，源码在
 * ../sky-sound-editor），webpack 会把它的 dist 整包拷到 build/static/sky-sound-editor
 * （见 webpack.config.js 的 CopyWebpackPlugin），这里用同源 iframe 加载它的独立页面：
 *   - 初始深浅色走 URL 参数 ?theme=dark|light；
 *   - 加载完成后通过 postMessage 实时同步深浅色与 --sky-accent；
 *   - 对方挂载完成后会回一条 sky-music-editor-ready，用来收起加载遮罩。
 * 使用位置：
 *   - 「声音」标签页（SKYEditor 主题，gui.jsx）：面板的整体内容，flush 无边框铺满；
 *   - 其它主题下旧声音页的高级样式编辑区（sound-editor.jsx）：保留外框描边与圆角。
 */

const APP_PATH = 'static/sky-sound-editor/index.html';
const THEME_MESSAGE_TYPE = 'sky-music-editor-theme';
const READY_MESSAGE_TYPE = 'sky-music-editor-ready';
const LOAD_TIMEOUT_MS = 12000;

// 读取 SKYEditor 当前的深浅色（与 theme-registry 写入的 data-ui-dark 对齐）
const getHostTheme = () => {
    if (typeof document === 'undefined') return 'light';
    const attr = document.documentElement.getAttribute('data-ui-dark');
    if (attr === 'true') return 'dark';
    if (attr === 'false') return 'light';
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-color-scheme: dark)').matches) {
        return 'dark';
    }
    return 'light';
};

// 读取 SKYEditor 当前的主题强调色（--sky-accent）
const getHostAccent = () => {
    if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') return null;
    const value = window.getComputedStyle(document.documentElement).getPropertyValue('--sky-accent');
    return (value && value.trim()) || null;
};

class SkyMusicEditorEmbed extends React.Component {
    constructor (props) {
        super(props);
        bindAll(this, [
            'setFrameRef',
            'handleFrameLoad',
            'handleWindowMessage',
            'handleHostThemeChange',
            'handleRetry',
            'markReady',
            'pushTheme',
            'startLoadTimer',
            'clearLoadTimer'
        ]);
        this.frame = null;
        this.observer = null;
        this.mediaQuery = null;
        this.loadTimer = 0;
        this.lastThemeKey = '';
        this.state = {
            status: 'loading', // 'loading' | 'ready' | 'error'
            reloadSeed: 0
        };
    }
    componentDidMount () {
        window.addEventListener('message', this.handleWindowMessage);
        if (typeof MutationObserver === 'function') {
            this.observer = new MutationObserver(this.handleHostThemeChange);
            this.observer.observe(document.documentElement, {
                attributes: true,
                attributeFilter: ['class', 'style', 'data-ui-dark', 'data-ui-theme', 'data-sky-theme']
            });
        }
        if (typeof window.matchMedia === 'function') {
            this.mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
            if (this.mediaQuery.addEventListener) {
                this.mediaQuery.addEventListener('change', this.handleHostThemeChange);
            } else if (this.mediaQuery.addListener) {
                this.mediaQuery.addListener(this.handleHostThemeChange);
            }
        }
        this.startLoadTimer();
    }
    componentWillUnmount () {
        this.cleared = true;
        this.clearLoadTimer();
        window.removeEventListener('message', this.handleWindowMessage);
        if (this.observer) {
            this.observer.disconnect();
            this.observer = null;
        }
        if (this.mediaQuery) {
            if (this.mediaQuery.removeEventListener) {
                this.mediaQuery.removeEventListener('change', this.handleHostThemeChange);
            } else if (this.mediaQuery.removeListener) {
                this.mediaQuery.removeListener(this.handleHostThemeChange);
            }
            this.mediaQuery = null;
        }
    }
    setFrameRef (element) {
        this.frame = element;
    }
    startLoadTimer () {
        this.clearLoadTimer();
        this.loadTimer = window.setTimeout(() => {
            this.loadTimer = 0;
            if (this.state.status !== 'ready') {
                this.setState({status: 'error'});
            }
        }, LOAD_TIMEOUT_MS);
    }
    clearLoadTimer () {
        if (this.loadTimer) {
            window.clearTimeout(this.loadTimer);
            this.loadTimer = 0;
        }
    }
    handleFrameLoad () {
        // 有些情况下 load 事件早于模块脚本执行完，所以能直接确认就确认，否则继续等 ready 消息
        let ready = false;
        try {
            const doc = this.frame && this.frame.contentDocument;
            const root = doc && doc.getElementById('root');
            ready = !!(root && root.querySelector('.s2'));
        } catch (error) {
            ready = false;
        }
        if (ready) {
            this.markReady();
        } else {
            this.startLoadTimer();
        }
    }
    handleWindowMessage (event) {
        if (event.origin !== window.location.origin) return;
        if (this.frame && event.source && event.source !== this.frame.contentWindow) return;
        const data = event.data;
        if (!data || data.type !== READY_MESSAGE_TYPE) return;
        this.markReady();
    }
    markReady () {
        if (this.cleared) return;
        this.clearLoadTimer();
        if (this.state.status !== 'ready') {
            this.setState({status: 'ready'});
        }
        this.pushTheme(true);
    }
    handleHostThemeChange () {
        if (this.cleared || this.state.status !== 'ready') return;
        this.pushTheme(false);
    }
    pushTheme (force) {
        const win = this.frame && this.frame.contentWindow;
        if (!win) return;
        const theme = getHostTheme();
        const accent = getHostAccent();
        const key = `${theme}|${accent || ''}`;
        if (!force && key === this.lastThemeKey) return;
        this.lastThemeKey = key;
        try {
            win.postMessage({
                type: THEME_MESSAGE_TYPE,
                theme,
                accent
            }, window.location.origin);
        } catch (error) { /* 忽略 iframe 尚未就绪时的发送失败 */ }
    }
    handleRetry () {
        this.lastThemeKey = '';
        this.setState(prevState => ({
            status: 'loading',
            reloadSeed: prevState.reloadSeed + 1
        }));
        this.startLoadTimer();
    }
    render () {
        const {status, reloadSeed} = this.state;
        const {flush} = this.props;
        const retry = reloadSeed ? `&retry=${reloadSeed}` : '';
        const src = `${APP_PATH}?theme=${getHostTheme()}&embed=1${retry}`;
        return (
            <div className={classNames(styles.wrapper, flush ? styles.wrapperFlush : null)}>
                <iframe
                    ref={this.setFrameRef}
                    allow="autoplay; clipboard-read; clipboard-write"
                    className={styles.frame}
                    data-sky-music-editor="frame"
                    src={src}
                    title="SKY 声音编辑器"
                    onLoad={this.handleFrameLoad}
                />
                {status === 'loading' && (
                    <div className={styles.overlay}>
                        <span>{'正在加载 SKY 音乐编辑器…'}</span>
                    </div>
                )}
                {status === 'error' && (
                    <div className={styles.overlay}>
                        <span>
                            {'音乐编辑器加载失败：未找到 static/sky-sound-editor 资源。' +
                                '请重新构建（或重启开发服务器）后重试。'}
                        </span>
                        <button
                            className={styles.retryButton}
                            type="button"
                            onClick={this.handleRetry}
                        >
                            {'重新加载'}
                        </button>
                    </div>
                )}
            </div>
        );
    }
}

SkyMusicEditorEmbed.propTypes = {
    // 铺满无边框容器（音乐编辑器窗口）时去掉外框描边与圆角
    flush: PropTypes.bool
};

SkyMusicEditorEmbed.defaultProps = {
    flush: false
};

export default SkyMusicEditorEmbed;
