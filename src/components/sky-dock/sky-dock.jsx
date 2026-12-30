import PropTypes from 'prop-types';
import React from 'react';
import {createPortal} from 'react-dom';

/**
 * SKYEditor 全局 Dock。
 *
 * Dock 的条目仍由 GUI 生成：代码 / 造型 / 声音 / 变量直接复用 react-tabs 的
 * Tab 语义，窗口入口复用原来的点击、右键和状态处理。本组件只负责把这一整条
 * TabList 从编辑器 DOM 中移出去，挂到 document.body：
 * - 首页激活时 Dock 仍显示，不依赖编辑器布局；
 * - 项目页仍按原布局给 Dock 预留 68px；
 * - React 上下文不丢，所以 Tab 切换和窗口行为保持原样。
 *
 * 首页与项目页切换时，Dock 的布局占位直接切换到终态（见 gui.css），
 * 这里用 FLIP（只动 transform / opacity）完成项目图标展开和固定图标让位，
 * 避免逐帧过渡 height / margin 导致整个 Dock 反复重排。
 */
class SkyDock extends React.Component {
    constructor (props) {
        super(props);
        this.dockMotionAnimations = [];
    }
    getSnapshotBeforeUpdate (prevProps) {
        if (!prevProps.active || !this.props.active) return null;
        if (prevProps.isHome === this.props.isHome) return null;
        if (typeof document === 'undefined') return null;
        const root = this.getDockRoot();
        if (!root) return null;
        const tabs = this.getTabs(root);
        if (!tabs.length) return null;
        return {
            fromHome: prevProps.isHome,
            tabs: tabs.map(tab => {
                const rect = tab.getBoundingClientRect();
                return {
                    projectOnly: tab.classList.contains('sky-project-only'),
                    rect: {left: rect.left, top: rect.top}
                };
            })
        };
    }
    componentDidUpdate (prevProps, prevState, snapshot) {
        if (snapshot) this.playDockMotion(snapshot);
    }
    componentWillUnmount () {
        this.cancelDockMotion();
    }
    getDockRoot () {
        // CSS Modules 会给 .tab-list-sky-dock 追加哈希后缀（如
        // gui_tab-list-sky-dock_3o71V），精确类名选择器永远匹配不到，
        // 会导致切换首页/项目时整段 Dock FLIP 动画静默失效。
        return document.querySelector('[class*="tab-list-sky-dock"]');
    }
    getTabs (root) {
        return Array.from(root.children).filter(child =>
            child.classList && child.classList.contains('sky-tab'));
    }
    cancelDockMotion () {
        if (!this.dockMotionAnimations) return;
        this.dockMotionAnimations.forEach(animation => {
            try {
                animation.cancel();
            } catch (e) {
                // 已结束的动画取消失败可以忽略
            }
        });
        this.dockMotionAnimations = [];
    }
    addDockAnimation (animation) {
        if (animation) this.dockMotionAnimations.push(animation);
    }
    playDockMotion (snapshot) {
        if (typeof window === 'undefined') return;
        if (typeof window.matchMedia === 'function' &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        this.cancelDockMotion();
        const root = this.getDockRoot();
        if (!root) return;
        const tabs = this.getTabs(root);
        const enteringProject = snapshot.fromHome && !this.props.isHome;
        tabs.forEach((tab, index) => {
            const oldTab = snapshot.tabs[index];
            if (!oldTab) return;
            const rect = tab.getBoundingClientRect();
            const isProjectOnly = tab.classList.contains('sky-project-only');
            if (isProjectOnly) {
                if (!enteringProject) return;
                const isTrash = String(tab.className).includes('skyTrashTab');
                const deltaY = isTrash ? 0 : (oldTab.rect.top - rect.top);
                const fromTransform = isTrash ?
                    'translate3d(0, 10px, 0) scale(0.86)' :
                    `translate3d(0, ${deltaY}px, 0) scale(0.82)`;
                this.addDockAnimation(tab.animate([
                    {transform: fromTransform},
                    {transform: 'translate3d(0, 0, 0) scale(1)'}
                ], {
                    duration: 200,
                    easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)'
                }));
                this.addDockAnimation(tab.animate([
                    {opacity: 0},
                    {opacity: 1}
                ], {
                    duration: 140,
                    delay: isTrash ? 20 : 40,
                    easing: 'ease',
                    fill: 'backwards'
                }));
                return;
            }
            const dx = oldTab.rect.left - rect.left;
            const dy = oldTab.rect.top - rect.top;
            if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
            this.addDockAnimation(tab.animate([
                {transform: `translate3d(${dx}px, ${dy}px, 0)`},
                {transform: 'translate3d(0, 0, 0)'}
            ], {
                duration: 220,
                easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)'
            }));
        });
    }
    render () {
        const {active, children} = this.props;
        if (!active || typeof document === 'undefined' || !document.body) {
            return children;
        }
        return createPortal(children, document.body);
    }
}

SkyDock.propTypes = {
    active: PropTypes.bool,
    isHome: PropTypes.bool,
    children: PropTypes.node.isRequired
};

SkyDock.defaultProps = {
    active: false,
    isHome: false
};

export default SkyDock;