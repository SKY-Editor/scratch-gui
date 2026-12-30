import classNames from 'classnames';
import PropTypes from 'prop-types';
import React from 'react';
import {unstable_batchedUpdates} from 'react-dom';

import styles from './project-tabs.css';
import {t as skyT} from '../../Theme/sky-editor/lib/i18n.js';

/**
 * 标签栏 FLIP 只需要在标签顺序、标题或未保存圆点变化时触发；
 * 切换标签时容器仅更新快照 / 元数据（tabs 数组是新的但布局完全没变），
 * 不应为这些更新强制读取布局。
 */
const getTabLayoutKey = tabs => (tabs || []).map(tab => (
    `${tab.id}\u0001${tab.kind}\u0001${tab.title || ''}\u0001${tab.dirty ? 1 : 0}`
)).join('\u0002');

/**
 * 编辑器项目标签栏（SKY 皮肤）。
 *
 * 纯展示组件：只负责把 tabs / activeId 画出来，并把「切换、关闭、新建、排序」四种意图抛给容器。
 * 「+」直接新建一个标签页（等价于文件 → 新建 → 新建到新标签页）；
 * 新建到当前标签页、打开首页走菜单栏的「文件」菜单。
 *
 * 标签页支持拖动排序：首页与项目标签完全同级，可自由排序，落点用一根竖线提示。
 */
class ProjectTabs extends React.Component {
    constructor (props) {
        super(props);
        this.state = {
            contextMenu: null,
            draggingId: null,
            dropLiftId: null,
            dropIndex: null,
            dragX: 0
        };
        this.closingTabs = new Set();
        this.duplicatePending = false;
        this.dropLiftTimer = null;
        this.dropSnapshot = null;
        this.handleNewTab = this.handleNewTab.bind(this);
        this.handleDocumentMouseDown = this.handleDocumentMouseDown.bind(this);
        this.handleTabContextMenu = this.handleTabContextMenu.bind(this);
        this.handleCloseContextMenu = this.handleCloseContextMenu.bind(this);
        this.handleContextRename = this.handleContextRename.bind(this);
        this.handleContextDuplicate = this.handleContextDuplicate.bind(this);
        this.handleContextSave = this.handleContextSave.bind(this);
        this.handleContextClose = this.handleContextClose.bind(this);
        this.handleKeyDown = this.handleKeyDown.bind(this);
        this.handleTabClick = this.handleTabClick.bind(this);
        this.handleCloseClick = this.handleCloseClick.bind(this);
        this.handleTabMouseDown = this.handleTabMouseDown.bind(this);
        this.handleDocumentMouseMove = this.handleDocumentMouseMove.bind(this);
        this.handleDocumentMouseUp = this.handleDocumentMouseUp.bind(this);
        this.cancelDrag = this.cancelDrag.bind(this);
    }

    componentDidMount () {
        document.addEventListener('mousedown', this.handleDocumentMouseDown);
        document.addEventListener('keydown', this.handleKeyDown);
        document.addEventListener('mousemove', this.handleDocumentMouseMove);
        document.addEventListener('mouseup', this.handleDocumentMouseUp);
        document.documentElement.addEventListener('mouseleave', this.cancelDrag);
        window.addEventListener('blur', this.cancelDrag);
    }

    componentWillUnmount () {
        document.removeEventListener('mousedown', this.handleDocumentMouseDown);
        document.removeEventListener('keydown', this.handleKeyDown);
        document.removeEventListener('mousemove', this.handleDocumentMouseMove);
        document.removeEventListener('mouseup', this.handleDocumentMouseUp);
        document.documentElement.removeEventListener('mouseleave', this.cancelDrag);
        window.removeEventListener('blur', this.cancelDrag);
        if (this.dropLiftTimer) {
            window.clearTimeout(this.dropLiftTimer);
            this.dropLiftTimer = null;
        }
        this.cancelDrag();
    }

    /**
     * FLIP 动画的「before」：任何 tabs 变化（新建 / 关闭 / 拖完排序）之前，
     * 记下每个标签此刻的横坐标；更新后按差值反推动画，让其它标签滑过去让位。
     */
    getSnapshotBeforeUpdate (prevProps) {
        if (!this.root || getTabLayoutKey(prevProps.tabs) === getTabLayoutKey(this.props.tabs)) return null;
        const rects = {};
        const nodes = this.root.querySelectorAll('[data-tab-id]');
        nodes.forEach(node => {
            rects[node.getAttribute('data-tab-id')] = node.getBoundingClientRect().left;
        });
        return rects;
    }

    componentDidUpdate (prevProps, prevState, snapshot) {
        // 拖动松手时，子组件状态清空可能先于父组件重排提交，React 的
        // getSnapshotBeforeUpdate 会读到已经回到原位的位置；这里使用松手前
        // 主动记录的视觉坐标，并且只在 tabs 真正变化（重排提交）时消费它。
        const tabsChanged = getTabLayoutKey(prevProps.tabs) !== getTabLayoutKey(this.props.tabs);
        const dropUpdate = tabsChanged && !!this.dropSnapshot;
        const positions = dropUpdate ? this.dropSnapshot : snapshot;
        if (tabsChanged) this.dropSnapshot = null;
        if (positions) {
            const nodes = this.root ? this.root.querySelectorAll('[data-tab-id]') : [];
            nodes.forEach(node => {
                const id = node.getAttribute('data-tab-id');
                const before = positions[id];
                if (before === undefined) {
                    // 新标签只做纵向入场；复制标签由 startDuplicateAnimation 单独处理
                    if (!this.duplicatePending) this.playTabEnter(node);
                    return;
                }
                const style = window.getComputedStyle(node);
                let translateX = 0;
                if (style.transform && style.transform !== 'none') {
                    const matrix = new DOMMatrixReadOnly(style.transform);
                    translateX = matrix.m41 || 0;
                }
                // transform 可能还是拖动/让位留下的值，先还原成布局位置再算差值
                const afterLayoutLeft = node.getBoundingClientRect().left - translateX;
                const delta = before - afterLayoutLeft;
                if (!dropUpdate && Math.abs(delta) < 0.5) return;
                node.style.transition = 'none';
                node.style.transform = `translateX(${delta}px)`;
                // 强制提交一次布局，下一帧恢复 transition 时才会真正产生补位动画
                void node.offsetWidth;
                requestAnimationFrame(() => {
                    node.style.transition = '';
                    node.style.transform = '';
                });
            });
        }
    }

    /** 新建标签：只做很轻的纵向入场，不改变拖动结束后的最终位置 */
    playTabEnter (node) {
        if (!node.animate) return;
        if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        const animation = node.animate(
            [
                {transform: 'translateY(9px)'},
                {transform: 'translateY(0)'}
            ],
            {
                duration: 160,
                easing: 'cubic-bezier(0.22, 0.72, 0.28, 1)',
                fill: 'both'
            }
        );
        window.setTimeout(() => {
            try {
                animation.cancel();
            } catch (e) {
                // 已经结束
            }
            node.style.transform = '';
        }, 210);
    }

    /** 复制标签：监听新标签插入，从来源标签底部滑到它右侧的新位置 */
    startDuplicateAnimation (fromId) {
        const root = this.root || document;
        const source = root.querySelector(`[data-tab-id="${fromId}"]`);
        const container = this.tabsScroll || (source && source.parentElement);
        if (!source || !container) {
            this.duplicatePending = false;
            return;
        }
        const sourceRect = source.getBoundingClientRect();
        let timer = null;
        const observer = new MutationObserver(mutations => {
            for (const mutation of mutations) {
                for (const node of mutation.addedNodes) {
                    if (!(node instanceof HTMLElement)) continue;
                    const target = node.matches('[data-tab-id]') ?
                        node :
                        node.querySelector('[data-tab-id]');
                    if (!target || target.getAttribute('data-tab-id') === fromId) continue;
                    observer.disconnect();
                    if (timer) window.clearTimeout(timer);
                    this.playDuplicateAnimation(sourceRect, target);
                    return;
                }
            }
        });
        observer.observe(container, {childList: true, subtree: true});
        timer = window.setTimeout(() => {
            observer.disconnect();
            this.duplicatePending = false;
        }, 8000);
    }

    playDuplicateAnimation (sourceRect, target) {
        this.duplicatePending = false;
        if (!target.animate) return;
        if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

        const targetRect = target.getBoundingClientRect();
        const dx = sourceRect.left - targetRect.left;
        // 复制出的标签与源标签同宽：长出的“副本”文字用省略号收掉
        target.style.width = `${sourceRect.width}px`;
        target.style.zIndex = '2';
        const animation = target.animate(
            [
                {transform: `translateX(${dx}px)`},
                {transform: 'translateX(0)'}
            ],
            {
                duration: 220,
                easing: 'cubic-bezier(0.22, 0.72, 0.28, 1)',
                fill: 'both'
            }
        );
        const cleanup = () => {
            target.style.zIndex = '';
            target.style.transform = '';
            try {
                animation.cancel();
            } catch (e) {
                // 动画已结束时 cancel 可能抛错，忽略
            }
        };
        // 后台窗口里 Web Animations 可能被暂停，用超时兜底保证新标签不会停在位移状态
        window.setTimeout(cleanup, 300);
        if (animation.finished) {
            animation.finished.catch(() => {});
        }
    }

    handleDocumentMouseDown (event) {
        if (!this.state.contextMenu) return;
        if (this.root && this.root.contains(event.target)) return;
        this.handleCloseContextMenu();
    }

    handleKeyDown (event) {
        if (event.key === 'Escape') {
            this.cancelDrag();
            this.handleCloseContextMenu();
        }
    }

    /** 右键标签页：在鼠标处弹出标签页菜单（复制 / 重命名 / 保存 / 关闭） */
    handleTabContextMenu (event, tab) {
        event.preventDefault();
        event.stopPropagation();
        if (this.props.busy || this.props.navigationOnly) return;
        const isHome = tab.kind === 'home';
        // 首页是当前页面时，整个标签栏菜单都不提供保存入口，
        // 即使右键的是另一个项目标签也不应绕过首页的保存限制。
        const showSave = this.props.activePage !== 'home' && !isHome;
        const menuWidth = 186;
        const menuHeight = showSave ? 164 : 88;
        const x = Math.max(6, Math.min(event.clientX, window.innerWidth - menuWidth - 8));
        const y = Math.max(6, Math.min(event.clientY, window.innerHeight - menuHeight - 8));
        this.setState({
            contextMenu: {tabId: tab.id, kind: tab.kind, x, y}
        });
    }

    handleCloseContextMenu () {
        if (this.state.contextMenu) this.setState({contextMenu: null});
    }

    handleContextRename () {
        const menu = this.state.contextMenu;
        this.handleCloseContextMenu();
        if (menu && this.props.onRenameTab) this.props.onRenameTab(menu.tabId);
    }

    /** 复制标签页：复制一份独立副本插在原标签右侧（不动当前编辑器内容） */
    handleContextDuplicate () {
        const menu = this.state.contextMenu;
        this.handleCloseContextMenu();
        if (menu && this.props.onDuplicateTab) {
            this.duplicatePending = true;
            this.startDuplicateAnimation(menu.tabId);
            this.props.onDuplicateTab(menu.tabId);
        }
    }

    handleContextSave () {
        const menu = this.state.contextMenu;
        this.handleCloseContextMenu();
        if (menu && this.props.onSaveTab) this.props.onSaveTab(menu.tabId);
    }

    handleContextClose () {
        const menu = this.state.contextMenu;
        this.handleCloseContextMenu();
        if (menu && this.props.onCloseTab) this.closeTabWithAnimation(menu.tabId);
    }

    /** 「+」：默认直接新建标签页 */
    handleNewTab () {
        if (this.props.busy) return;
        this.props.onRequestNewInNewTab();
    }

    /* ---------------- 标签切换（拖动结束后不误触） ---------------- */

    handleTabClick (tab, isActive) {
        if (this.dragEndedAt && Date.now() - this.dragEndedAt < 220) return;
        if (this.props.busy || isActive) return;
        this.props.onSelectTab(tab.id);
    }

    /** 关闭：标签向下滑出并淡出，再交回容器；后面的标签由 FLIP 滑动补位 */
    handleCloseClick (event, tab) {
        event.stopPropagation();
        if (this.props.busy) return;
        this.closeTabWithAnimation(tab.id);
    }

    closeTabWithAnimation (tabId) {
        if (!this.props.onCloseTab || this.closingTabs.has(tabId)) return;
        // 唯一剩下的首页不能真的关掉；直接忽略，避免播完关闭动画后页面变空
        if (this.props.tabs.length === 1 && this.props.tabs[0].kind === 'home') return;
        this.closingTabs.add(tabId);
        const node = this.root && this.root.querySelector(`[data-tab-id="${tabId}"]`);
        let done = false;
        let animation = null;
        const restoreNode = () => {
            if (node && node.isConnected) {
                // 关闭请求可能被容器拒绝（例如最后一枚首页）；取消 fill 动画，
                // 否则元素会一直停在 opacity:0，看起来像整页空了
                try {
                    if (animation) animation.cancel();
                } catch (e) {
                    // 动画已经结束
                }
                node.style.opacity = '';
                node.style.transform = '';
                node.style.pointerEvents = '';
                node.style.zIndex = '';
            }
            this.closingTabs.delete(tabId);
        };
        const finish = () => {
            if (done) return;
            done = true;
            this.props.onCloseTab(tabId);
            // 容器确认关闭后节点会被移除；若仍在 DOM 中说明关闭被拒绝，立即恢复
            window.setTimeout(restoreNode, 0);
        };
        const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (!node || !node.animate || reduceMotion) {
            this.closingTabs.delete(tabId);
            finish();
            return;
        }

        node.style.pointerEvents = 'none';
        node.style.zIndex = '7';
        animation = node.animate(
            [
                {opacity: 1, transform: 'translateY(0)'},
                {opacity: 0, transform: 'translateY(6px)'}
            ],
            {
                duration: 150,
                easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
                fill: 'both'
            }
        );
        // 后台窗口动画可能暂停，超时后照常关闭，避免标签关不掉
        window.setTimeout(finish, 190);
        if (animation.finished) animation.finished.catch(() => {});
        window.setTimeout(restoreNode, 320);
    }

    /* ---------------- 拖动排序（指针拖动，单行只算横向） ---------------- */

    /**
     * 首页与项目标签同级：任何标签都可以从第 0 位开始落点。
     * @returns {number} 最小落点索引
     */
    getMinDropIndex () {
        return 0;
    }

    /**
     * 按下标签：只记录起点和「此刻的静态布局快照」，等指针真的横向移动后再真正开始拖。
     * 快照用布局坐标（rect - 容器 rect + scrollLeft），不含 transform，
     * 因此让位动画不会反过来改变判定结果，避免标签位置闪烁。
     */
    handleTabMouseDown (event, tab) {
        if (event.button !== 0) return;
        if (this.props.busy || this.props.navigationOnly) return;
        // 关闭按钮、右键菜单等交互不进入拖动
        if (event.target && event.target.closest && event.target.closest('button')) return;
        const {tabs} = this.props;
        const fromIndex = tabs.findIndex(item => item.id === tab.id);
        const container = this.tabsScroll;
        if (fromIndex === -1 || !container) return;
        const scrollRect = container.getBoundingClientRect();
        const scrollLeft = container.scrollLeft;
        const layouts = [];
        container.querySelectorAll('[data-tab-id]').forEach(node => {
            const id = node.getAttribute('data-tab-id');
            const index = tabs.findIndex(item => item.id === id);
            if (index === -1) return;
            layouts.push({
                index,
                left: (node.getBoundingClientRect().left - scrollRect.left) + scrollLeft,
                width: node.offsetWidth
            });
        });
        layouts.sort((a, b) => a.index - b.index);
        if (layouts.length !== tabs.length) return;
        this.pendingDrag = {
            tabId: tab.id,
            fromIndex,
            startX: event.clientX,
            startY: event.clientY,
            originX: scrollRect.left - scrollLeft,
            originLeft: layouts[fromIndex].left,
            width: event.currentTarget.offsetWidth || 0,
            // 标签宽 + 标签间距，与 project-tabs.css 中 .tabs-scroll 的 gap 保持一致
            slot: (event.currentTarget.offsetWidth || 0) + 10,
            layouts
        };
    }

    /** 被拖标签的横向位移：夹在第一个标签和最后一个标签右缘之间 */
    clampDragX (drag, dx) {
        const {layouts} = drag;
        const minLeft = layouts[this.getMinDropIndex()].left;
        const last = layouts[layouts.length - 1];
        const maxLeft = last.left + last.width - drag.width;
        const min = minLeft - drag.originLeft;
        const max = Math.max(min, maxLeft - drag.originLeft);
        return Math.max(min, Math.min(dx, max));
    }

    /** 落点索引：鼠标横向位置落在哪个标签中线之前；带 3px 回滞，避免边界抖动 */
    computeDropIndex (contentX) {
        const drag = this.activeDrag;
        if (!drag) return null;
        const {layouts} = drag;
        const {tabs} = this.props;
        let next = this.state.dropIndex;
        if (next === null || next === undefined) {
            next = 0;
            while (next < layouts.length && contentX > layouts[next].left + (layouts[next].width / 2)) next++;
        } else {
            while (next < layouts.length && contentX > layouts[next].left + (layouts[next].width / 2) + 3) next++;
            while (next > 0 && contentX < layouts[next - 1].left + (layouts[next - 1].width / 2) - 3) next--;
        }
        return Math.max(this.getMinDropIndex(), Math.min(next, tabs.length));
    }

    handleDocumentMouseMove (event) {
        const drag = this.pendingDrag;
        if (!drag) return;
        const rawDx = event.clientX - drag.startX;
        if (!this.activeDrag) {
            // 只有横向移动超过 4px 才开始拖（标签只能左右移动，竖向不算）
            if (Math.abs(rawDx) < 4) return;
            this.activeDrag = drag;
            this.dragEndedAt = null;
            if (this.dropLiftTimer) {
                window.clearTimeout(this.dropLiftTimer);
                this.dropLiftTimer = null;
            }
            this.setState({
                draggingId: drag.tabId,
                dropLiftId: null,
                dragX: this.clampDragX(drag, rawDx),
                dropIndex: null,
                contextMenu: null
            });
        }
        const dx = this.clampDragX(drag, rawDx);
        const contentX = event.clientX - drag.originX;
        const dropIndex = this.computeDropIndex(contentX);
        if (dx !== this.state.dragX || dropIndex !== this.state.dropIndex) {
            this.setState({dragX: dx, dropIndex});
        }
    }

    handleDocumentMouseUp () {
        const drag = this.pendingDrag;
        this.pendingDrag = null;
        if (!this.activeDrag) {
            this.activeDrag = null;
            return;
        }
        this.activeDrag = null;
        this.dropSnapshot = null;
        const fromId = this.state.draggingId;
        const toIndex = this.state.dropIndex;
        this.dragEndedAt = Date.now();

        const {tabs} = this.props;
        const fromIndex = fromId ? tabs.findIndex(tab => tab.id === fromId) : -1;
        // 只有真正改变顺序才让容器重排；落在原位/原位后面不算移动
        const willReorder = !!fromId && fromIndex !== -1 &&
            toIndex !== null && toIndex !== undefined &&
            toIndex !== fromIndex && toIndex !== fromIndex + 1;

        // 先记录松手瞬间每枚标签的视觉位置（含拖动 transform 和让位 transform），
        // 批次提交后再用这份坐标做 FLIP，避免回到原位的中间帧。
        if (willReorder && this.root) {
            this.dropSnapshot = {};
            this.root.querySelectorAll('[data-tab-id]').forEach(node => {
                this.dropSnapshot[node.getAttribute('data-tab-id')] =
                    node.getBoundingClientRect().left;
            });
        }

        const clearDrag = {
            draggingId: null,
            dropIndex: null,
            dragX: 0,
            // 松手后短暂保留被拖标签的实心抬起视觉，止住文字穿透和瞬间闪动
            dropLiftId: fromId
        };

        if (willReorder && this.props.onReorderTab) {
            // 关键：父组件重排与子组件清空拖动状态放在同一个 React 批次里，
            // 避免先回原位、再被 FLIP 拉回目标位置造成左右闪动。
            unstable_batchedUpdates(() => {
                this.props.onReorderTab(fromId, toIndex);
                this.setState(clearDrag);
            });
        } else {
            this.setState(clearDrag);
        }

        if (this.dropLiftTimer) window.clearTimeout(this.dropLiftTimer);
        this.dropLiftTimer = window.setTimeout(() => {
            this.dropLiftTimer = null;
            this.setState({dropLiftId: null});
        }, 240);
    }

    /** Esc 或组件卸载：放弃这次拖动 */
    cancelDrag () {
        this.pendingDrag = null;
        this.activeDrag = null;
        this.dropSnapshot = null;
        if (this.dropLiftTimer) {
            window.clearTimeout(this.dropLiftTimer);
            this.dropLiftTimer = null;
        }
        if (this.state.draggingId || this.state.dropLiftId) {
            this.dragEndedAt = Date.now();
            this.setState({draggingId: null, dropLiftId: null, dropIndex: null, dragX: 0});
        }
    }

    render () {
        const {tabs, activeId, busy} = this.props;
        const {draggingId, dropLiftId, dropIndex, dragX} = this.state;
        const lastIndex = tabs.length - 1;
        const dragIndex = draggingId ? tabs.findIndex(tab => tab.id === draggingId) : -1;
        const dragSpan = (this.activeDrag ? this.activeDrag.slot : 0) || 0; // 标签宽 + 标签间距
        // 落点和原位置重合（插在自己前后）时没有实际移动，不画提示线也不让位
        const dropActive = dropIndex !== null && dragIndex !== -1 &&
            dropIndex !== dragIndex && dropIndex !== dragIndex + 1;

        /** 拖动中：落在拖拽位置和落点之间的标签，整段让出/缩回被拖标签的宽度 */
        const getShift = index => {
            if (!dropActive || index === dragIndex) return 0;
            if (dragIndex < dropIndex && index > dragIndex && index < dropIndex) return -dragSpan;
            if (dragIndex > dropIndex && index >= dropIndex && index < dragIndex) return dragSpan;
            return 0;
        };
        return (
            <div
                className={classNames(styles.tabBar, {
                    [styles.tabBarDragging]: !!draggingId,
                    [styles.tabBarWithDock]: this.props.hasDock
                })}
                ref={node => {
                    this.root = node;
                }}
                data-sky-project-tabs=""
            >
                <div
                    className={styles.tabsScroll}
                    ref={node => {
                        this.tabsScroll = node;
                    }}
                >
                    {tabs.map((tab, index) => {
                        const isActive = tab.id === activeId;
                        const isHome = tab.kind === 'home';
                        const title = isHome ? skyT('首页') : (tab.title || '未命名作品');
                        const isDragging = draggingId === tab.id;
                        const isDropLift = dropLiftId === tab.id;
                        const showDropBefore = dropActive && dropIndex === index;
                        const showDropAfter = dropActive && dropIndex === tabs.length && index === lastIndex;
                        const shift = getShift(index);
                        const tabTransform = isDragging ?
                            `translateX(${dragX}px)` :
                            (shift ? `translateX(${shift}px)` : undefined);
                        return (
                            <div
                                key={tab.id}
                                data-tab-id={tab.id}
                                className={classNames(styles.tab, {
                                    [styles.tabHome]: isHome,
                                    [styles.tabActive]: isActive,
                                    [styles.tabDragging]: isDragging,
                                    [styles.tabDropLift]: isDropLift,
                                    [styles.tabShiftRight]: shift > 0,
                                    [styles.tabShiftLeft]: shift < 0,
                                    [styles.tabDropBefore]: showDropBefore,
                                    [styles.tabDropAfter]: showDropAfter
                                })}
                                style={tabTransform ? {transform: tabTransform} : undefined}
                                role="tab"
                                aria-selected={isActive}
                                aria-grabbed={isDragging}
                                tabIndex={0}
                                title={title}
                                onClick={() => this.handleTabClick(tab, isActive)}
                                onMouseDown={this.props.navigationOnly ? null :
                                    (event => this.handleTabMouseDown(event, tab))}
                                onContextMenu={this.props.navigationOnly ? null :
                                    (event => this.handleTabContextMenu(event, tab))}
                                onKeyDown={event => {
                                    if (event.key === 'Enter' || event.key === ' ') {
                                        event.preventDefault();
                                        this.handleTabClick(tab, isActive);
                                    }
                                }}
                            >
                                {isHome ? (
                                    <span className={styles.tabIcon} aria-hidden="true">
                                        <svg width="12" height="12" viewBox="0 0 16 16">
                                            <path
                                                d="M8 1.6 1.6 6.9h1.7v6.6h3.5V9.6h2.4v3.9h3.5V6.9h1.7z"
                                                fill="currentColor"
                                            />
                                        </svg>
                                    </span>
                                ) : (
                                    <span className={styles.tabIcon} aria-hidden="true">
                                        <svg
                                            width="12"
                                            height="12"
                                            viewBox="0 0 16 16"
                                            fill="none"
                                        >
                                            <path
                                                d="M4 1.6h5.1l3.3 3.3v9.5H4z"
                                                stroke="currentColor"
                                                strokeWidth="1.2"
                                                strokeLinejoin="round"
                                            />
                                            <path
                                                d="M9.1 1.8v3.2h3.1"
                                                stroke="currentColor"
                                                strokeWidth="1.2"
                                                strokeLinejoin="round"
                                            />
                                        </svg>
                                    </span>
                                )}
                                <span className={styles.tabTitle}>{title}</span>
                                {tab.dirty ? (
                                    <span className={styles.dirtyDot} title={'有未保存的修改'} />
                                ) : null}
                                {this.props.navigationOnly ? null : (
                                    <button
                                        type="button"
                                        className={styles.closeButton}
                                        title={'关闭标签页'}
                                        aria-label={'关闭标签页'}
                                        onClick={event => this.handleCloseClick(event, tab)}
                                    >
                                        <svg
                                            width="8"
                                            height="8"
                                            viewBox="0 0 8 8"
                                            aria-hidden="true"
                                        >
                                            <path
                                                d="M1 1l6 6M7 1L1 7"
                                                fill="none"
                                                stroke="currentColor"
                                                strokeWidth="1.4"
                                                strokeLinecap="round"
                                            />
                                        </svg>
                                    </button>
                                )}
                            </div>
                        );
                    })}
                </div>

                <div className={styles.actions}>
                    <button
                        type="button"
                        className={styles.newButton}
                        title={skyT('新建作品')}
                        aria-label={skyT('新建作品')}
                        disabled={busy}
                        onClick={this.handleNewTab}
                    >
                        <svg width="11" height="11" viewBox="0 0 11 11" aria-hidden="true">
                            <path
                                d="M5.5 1v9M1 5.5h9"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.5"
                                strokeLinecap="round"
                            />
                        </svg>
                    </button>
                </div>

                {!this.props.navigationOnly && this.state.contextMenu ? (
                    <div
                        className={styles.contextMenu}
                        style={{
                            left: this.state.contextMenu.x,
                            top: this.state.contextMenu.y
                        }}
                        role="menu"
                    >
                        <button
                            type="button"
                            className={styles.contextMenuItem}
                            role="menuitem"
                            onClick={this.handleContextDuplicate}
                        >
                            {'复制标签页'}
                        </button>
                        {this.state.contextMenu.kind === 'home' || this.props.activePage === 'home' ? null : (
                            <React.Fragment>
                                <button
                                    type="button"
                                    className={styles.contextMenuItem}
                                    role="menuitem"
                                    onClick={this.handleContextRename}
                                >
                                    {'重命名'}
                                </button>
                                <button
                                    type="button"
                                    className={styles.contextMenuItem}
                                    role="menuitem"
                                    onClick={this.handleContextSave}
                                >
                                    {'保存标签页项目'}
                                </button>
                            </React.Fragment>
                        )}
                        <div className={styles.contextMenuDivider} />
                        <button
                            type="button"
                            className={styles.contextMenuItem}
                            role="menuitem"
                            onClick={this.handleContextClose}
                        >
                            {'关闭标签页'}
                        </button>
                    </div>
                ) : null}
            </div>
        );
    }
}

ProjectTabs.propTypes = {
    activeId: PropTypes.string,
    activePage: PropTypes.oneOf(['home', 'project']),
    busy: PropTypes.bool,
    hasDock: PropTypes.bool,
    navigationOnly: PropTypes.bool,
    onCloseTab: PropTypes.func,
    onDuplicateTab: PropTypes.func,
    onRenameTab: PropTypes.func,
    onReorderTab: PropTypes.func,
    onRequestNewInNewTab: PropTypes.func,
    onSaveTab: PropTypes.func,
    onSelectTab: PropTypes.func,
    tabs: PropTypes.arrayOf(PropTypes.shape({
        id: PropTypes.string,
        kind: PropTypes.oneOf(['home', 'project']),
        title: PropTypes.string,
        dirty: PropTypes.bool
    }))
};

ProjectTabs.defaultProps = {
    activePage: 'project',
    hasDock: false,
    navigationOnly: false,
    tabs: [],
    busy: false
};

export default ProjectTabs;

