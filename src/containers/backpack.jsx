import React from 'react';
import PropTypes from 'prop-types';
import bindAll from 'lodash.bindall';
import {injectIntl} from 'react-intl';
import BackpackComponent from '../components/backpack/backpack.jsx';
import {BackpackDialogHost} from '../components/backpack/backpack-dialogs.jsx';
import {
    soundPayload,
    costumePayload,
    spritePayload,
    codePayload,
    LOCAL_API
} from '../lib/backpack-api';
import {
    addBackpackItems,
    configureBackpack,
    deleteBackpackItem,
    ensureBackpackLoaded,
    getBackpackState,
    loadBackpackContents,
    loadMoreBackpack,
    refreshBackpack,
    renameBackpackItem,
    saveBackpackPayload,
    subscribeBackpack
} from '../lib/backpack/backpack-store.js';
import DragConstants from '../lib/drag-constants';
import DropAreaHOC from '../lib/drop-area-hoc.jsx';

import {connect} from 'react-redux';
import storage from '../lib/storage';
import VM from 'scratch-vm';

const dragTypes = [DragConstants.COSTUME, DragConstants.SOUND, DragConstants.SPRITE];
const DroppableBackpack = DropAreaHOC(dragTypes)(BackpackComponent);

const getPointFromEvent = event => {
    if (!event) return null;
    const touch = event.changedTouches && event.changedTouches[0] ?
        event.changedTouches[0] :
        (event.touches && event.touches[0] ? event.touches[0] : null);
    if (touch && typeof touch.clientX === 'number' && typeof touch.clientY === 'number') {
        return {x: touch.clientX, y: touch.clientY};
    }
    if (typeof event.clientX === 'number' && typeof event.clientY === 'number') {
        return {x: event.clientX, y: event.clientY};
    }
    return null;
};

class Backpack extends React.Component {
    constructor (props) {
        super(props);
        bindAll(this, [
            'handleDrop',
            'handleToggle',
            'handleDeleteRequest',
            'handleDeleteClose',
            'handleDeleteConfirm',
            'handleRenameRequest',
            'handleRenameClose',
            'handleRenameSubmit',
            'getBackpackAssetURL',
            'getContents',
            'handleRefresh',
            'handleMouseEnter',
            'handleMouseLeave',
            'handleWindowPointerMove',
            'handleWindowPointerRelease',
            'handleBlockDragEnd',
            'handleBlockDragUpdate',
            'handleBackpackItemsAdded',
            'handleRenameRequestEvent',
            'handleDeleteRequestEvent',
            'handleMore',
            'handleOpenWindow',
            'setBackpackRootRef',
            'syncStoreState',
            'isPointerInsideBackpack'
        ]);

        configureBackpack({
            host: props.host,
            token: props.token,
            username: props.username
        });
        const storeState = getBackpackState();

        this.state = {
            // While the DroppableHOC manages drop interactions for asset tiles,
            // we still need to micromanage drops coming from the block workspace.
            blockDragOutsideWorkspace: false,
            blockDragOverBackpack: false,
            error: storeState.error,
            moreToLoad: storeState.moreToLoad,
            loading: storeState.loading,
            loaded: storeState.loaded,
            expanded: false,
            renameItem: null,
            deleteItem: null,
            contents: storeState.contents
        };

        this.pointerRef = null;
        this.backpackRootEl = null;
        this.mounted = false;

        // If a host is given, add it as a web source to the storage module
        // TODO remove the hacky flag that prevents double adding
        if (props.host && !storage._hasAddedBackpackSource && props.host !== LOCAL_API) {
            storage.addWebSource(
                [storage.AssetType.ImageVector, storage.AssetType.ImageBitmap, storage.AssetType.Sound],
                this.getBackpackAssetURL
            );
            storage._hasAddedBackpackSource = true;
        }
    }
    componentDidMount () {
        this.mounted = true;
        this.unsubscribeBackpack = subscribeBackpack(this.syncStoreState);
        this.syncStoreState(getBackpackState());
        this.props.vm.addListener('BLOCK_DRAG_END', this.handleBlockDragEnd);
        this.props.vm.addListener('BLOCK_DRAG_UPDATE', this.handleBlockDragUpdate);
        window.addEventListener('sky-backpack-items-added', this.handleBackpackItemsAdded);
        window.addEventListener('sky-backpack-request-rename', this.handleRenameRequestEvent);
        window.addEventListener('sky-backpack-request-delete', this.handleDeleteRequestEvent);
        // 捕获阶段记录指针：Blockly 的拖拽处理可能 stopPropagation，且快速拖入时
        // 松手事件本身才是最终坐标，不能只依赖冒泡阶段的 mousemove。
        window.addEventListener('pointermove', this.handleWindowPointerMove, {capture: true, passive: true});
        window.addEventListener('mousemove', this.handleWindowPointerMove, {capture: true, passive: true});
        window.addEventListener('touchmove', this.handleWindowPointerMove, {capture: true, passive: true});
        window.addEventListener('pointerup', this.handleWindowPointerRelease, true);
        window.addEventListener('mouseup', this.handleWindowPointerRelease, true);
        window.addEventListener('touchend', this.handleWindowPointerRelease, {capture: true, passive: true});
        window.addEventListener('touchcancel', this.handleWindowPointerRelease, {capture: true, passive: true});
        // 底部栏默认折叠，但文件管理器与底部栏共用数据；后台预取一次，保证
        // 文件管理器打开「背包」分类与分类计数时内容完整。
        ensureBackpackLoaded({loadAll: true});
    }
    componentDidUpdate (prevProps) {
        if (
            prevProps.host !== this.props.host ||
            prevProps.token !== this.props.token ||
            prevProps.username !== this.props.username
        ) {
            configureBackpack({
                host: this.props.host,
                token: this.props.token,
                username: this.props.username
            });
            this.syncStoreState(getBackpackState());
        }
    }
    componentWillUnmount () {
        this.mounted = false;
        if (this.unsubscribeBackpack) this.unsubscribeBackpack();
        this.props.vm.removeListener('BLOCK_DRAG_END', this.handleBlockDragEnd);
        this.props.vm.removeListener('BLOCK_DRAG_UPDATE', this.handleBlockDragUpdate);
        window.removeEventListener('sky-backpack-items-added', this.handleBackpackItemsAdded);
        window.removeEventListener('sky-backpack-request-rename', this.handleRenameRequestEvent);
        window.removeEventListener('sky-backpack-request-delete', this.handleDeleteRequestEvent);
        window.removeEventListener('pointermove', this.handleWindowPointerMove, true);
        window.removeEventListener('mousemove', this.handleWindowPointerMove, true);
        window.removeEventListener('touchmove', this.handleWindowPointerMove, true);
        window.removeEventListener('pointerup', this.handleWindowPointerRelease, true);
        window.removeEventListener('mouseup', this.handleWindowPointerRelease, true);
        window.removeEventListener('touchend', this.handleWindowPointerRelease, true);
        window.removeEventListener('touchcancel', this.handleWindowPointerRelease, true);
    }
    syncStoreState (storeState) {
        if (!this.mounted && this.state) {
            // constructor 里直接调用时 mounted 还是 false，但 state 已存在
        }
        if (!this.mounted && !this.unsubscribeBackpack) return;
        if (!storeState) return;
        const next = {
            contents: storeState.contents,
            loading: storeState.loading,
            loaded: storeState.loaded,
            error: storeState.error,
            moreToLoad: storeState.moreToLoad
        };
        // 只在确实变化时 setState，避免拖拽过程中无意义重渲染
        const prev = this.state;
        if (
            prev.contents === next.contents &&
            prev.loading === next.loading &&
            prev.loaded === next.loaded &&
            prev.error === next.error &&
            prev.moreToLoad === next.moreToLoad
        ) {
            return;
        }
        this.setState(next);
    }
    setBackpackRootRef (element) {
        this.backpackRootEl = element;
    }
    getBackpackAssetURL (asset) {
        return `${this.props.host}/${asset.assetId}.${asset.dataFormat}`;
    }
    handleToggle () {
        const newState = !this.state.expanded;
        this.setState({expanded: newState}, () => {
            this.resizeBlocksDuringTransition();
        });
        if (newState && !this.state.loaded && !this.state.loading) {
            this.getContents(true);
        }
    }
    resizeBlocksDuringTransition () {
        // 背包列表的收起/展开走 0.3s CSS 高度过渡，积木区高度在这段时间里
        // 每帧都在变。原实现只在 setState 回调里 dispatch 一次 resize，
        // 此时过渡还没开始，Blockly 量到的是旧尺寸，动画过程中和结束后
        // canvas 与容器高度对不上，表现为积木区出现空洞、布局不刷新。
        // 这里在过渡时长内逐帧派发 window resize（inject.js 里绑定的
        // workspaceResizeHandler 会执行 Blockly.svgResize 重新测量画布），
        // 过渡结束后再补最后一帧，保证终点尺寸精确。
        const duration = 380; // 略长于 CSS 的 0.3s，覆盖缓动尾巴
        const start = Date.now();
        const tick = () => {
            window.dispatchEvent(new Event('resize'));
            if (Date.now() - start < duration) {
                window.requestAnimationFrame(tick);
            }
        };
        window.requestAnimationFrame(tick);
    }
    handleError (error) {
        if (!this.mounted) return;
        this.setState({
            error: `${error && error.message ? error.message : error}`,
            loading: false
        });
    }
    handleDrop (dragInfo) {
        let payloader = null;
        let presaveAsset = null;
        switch (dragInfo.dragType) {
        case DragConstants.COSTUME:
            payloader = costumePayload;
            presaveAsset = dragInfo.payload.asset;
            break;
        case DragConstants.SOUND:
            payloader = soundPayload;
            presaveAsset = dragInfo.payload.asset;
            break;
        case DragConstants.SPRITE:
            payloader = spritePayload;
            break;
        case DragConstants.CODE:
            payloader = codePayload;
            break;
        }
        if (!payloader) return;

        // Creating the payload is async, so set loading before starting
        this.setState({loading: true, error: false}, () => {
            payloader(dragInfo.payload, this.props.vm)
                .then(payload => {
                    // Force the asset to save to the asset server before storing in backpack
                    // Ensures any asset present in the backpack is also on the asset server
                    if (presaveAsset && !presaveAsset.clean && this.props.host !== LOCAL_API) {
                        return storage.store(
                            presaveAsset.assetType,
                            presaveAsset.dataFormat,
                            presaveAsset.data,
                            presaveAsset.assetId
                        ).then(() => payload);
                    }
                    return payload;
                })
                .then(payload => saveBackpackPayload(payload))
                .then(item => {
                    if (!item) {
                        const storeState = getBackpackState();
                        if (storeState.error) this.handleError(storeState.error);
                    }
                })
                .catch(error => {
                    this.handleError(error);
                });
        });
    }
    findItemById (id) {
        return this.state.contents.find(item => String(item.id) === String(id));
    }
    handleDeleteRequest (id) {
        const item = this.findItemById(id);
        if (item) this.setState({deleteItem: item});
    }
    handleDeleteRequestEvent (event) {
        const id = event && event.detail && event.detail.id;
        if (id !== undefined && id !== null) this.handleDeleteRequest(id);
    }
    handleDeleteClose () {
        if (this.state.loading) return;
        this.setState({deleteItem: null});
    }
    handleDeleteConfirm () {
        const item = this.state.deleteItem;
        if (!item) return;
        deleteBackpackItem(item.id).then(ok => {
            if (!this.mounted) return;
            if (ok) {
                this.setState({deleteItem: null});
            } else {
                const storeState = getBackpackState();
                if (storeState.error) this.handleError(storeState.error);
            }
        });
    }
    handleRenameRequest (id) {
        const item = this.findItemById(id);
        if (item) this.setState({renameItem: item});
    }
    handleRenameRequestEvent (event) {
        const id = event && event.detail && event.detail.id;
        if (id !== undefined && id !== null) this.handleRenameRequest(id);
    }
    handleRenameClose () {
        if (this.state.loading) return;
        this.setState({renameItem: null});
    }
    handleRenameSubmit (newName) {
        const item = this.state.renameItem;
        const name = typeof newName === 'string' ? newName.trim() : '';
        if (!item) return;
        if (!name) {
            this.setState({renameItem: null});
            return;
        }
        renameBackpackItem(item.id, name).then(ok => {
            if (!this.mounted) return;
            if (ok) {
                this.setState({renameItem: null});
            } else {
                const storeState = getBackpackState();
                if (storeState.error) this.handleError(storeState.error);
            }
        });
    }
    getContents (reset = true) {
        if (reset) {
            return loadBackpackContents({reset: true, loadAll: true});
        }
        return loadMoreBackpack();
    }
    handleRefresh () {
        refreshBackpack();
    }
    handleOpenWindow () {
        // 背包已合并进文件管理器：入口改为打开文件管理器并定位到「背包」分类
        if (typeof this.props.onOpenBackpackWindow === 'function') {
            this.props.onOpenBackpackWindow();
            return;
        }
        window.dispatchEvent(new CustomEvent('sky-open-backpack-in-file-manager'));
    }
    isPointerInsideBackpack (point) {
        const element = this.backpackRootEl;
        if (!element || !point || typeof point.x !== 'number' || typeof point.y !== 'number') {
            return false;
        }
        const rect = element.getBoundingClientRect();
        if (!rect || rect.width <= 0 || rect.height <= 0) return false;
        // 给 2px 容差，避免边缘松手恰好差 1px 被判丢
        return point.x >= rect.left - 2 && point.x <= rect.right + 2 &&
            point.y >= rect.top - 2 && point.y <= rect.bottom + 2;
    }
    isBlockDragActive () {
        if (typeof document === 'undefined') return false;
        return !!document.querySelector('.blocklyDragging');
    }
    handleWindowPointerMove (event) {
        const point = getPointFromEvent(event);
        if (!point) return;
        this.pointerRef = point;
        const inside = this.isPointerInsideBackpack(point);
        if (!inside) {
            if (this.state.blockDragOverBackpack) {
                this.setState({blockDragOverBackpack: false});
            }
            return;
        }
        // 只有指针进入/停留在背包范围内时才查 DOM 拖动状态，避免平时移动鼠标
        // 也频繁查询；同时不依赖可能晚一帧的 BLOCK_DRAG_UPDATE。
        const isDragging = this.state.blockDragOutsideWorkspace || this.isBlockDragActive();
        if (isDragging !== this.state.blockDragOverBackpack) {
            this.setState({blockDragOverBackpack: isDragging});
        }
    }
    handleWindowPointerRelease (event) {
        const point = getPointFromEvent(event);
        if (!point) return;
        this.pointerRef = point;
        // 松手立即收起提示，不等 Blockly 的异步 endDrag 事件；真正的落点判断
        // 仍在 handleBlockDragEnd 中用 pointerRef 完成。
        if (this.state.blockDragOverBackpack) {
            this.setState({blockDragOverBackpack: false});
        }
    }
    handleBlockDragUpdate (isOutsideWorkspace) {
        if (!this.mounted) return;
        const outside = !!isOutsideWorkspace;
        const inside = outside && this.isPointerInsideBackpack(this.pointerRef);
        if (
            this.state.blockDragOutsideWorkspace !== outside ||
            this.state.blockDragOverBackpack !== inside
        ) {
            this.setState({
                blockDragOutsideWorkspace: outside,
                blockDragOverBackpack: inside
            });
        }
    }
    handleMouseEnter (event) {
        const point = getPointFromEvent(event) || this.pointerRef;
        if (point) this.pointerRef = point;
        const inside = this.isPointerInsideBackpack(this.pointerRef);
        if (!inside) return;
        const isDragging = this.state.blockDragOutsideWorkspace || this.isBlockDragActive();
        if (isDragging !== this.state.blockDragOverBackpack) {
            this.setState({blockDragOverBackpack: isDragging});
        }
    }
    handleMouseLeave (event) {
        const point = getPointFromEvent(event);
        if (point) {
            this.pointerRef = point;
            if (this.isPointerInsideBackpack(point)) return;
        }
        if (this.state.blockDragOverBackpack) {
            this.setState({blockDragOverBackpack: false});
        }
    }
    handleBlockDragEnd (blocks, topBlockId) {
        if (!this.mounted) return;
        // 以真实松手位置为准：捕获阶段的 mouseup/touchend 已更新 pointerRef。
        // 只有在完全没有指针数据时才退回状态判断，避免“曾悬停但松手在栏外”误存入。
        const hasPointer = !!(this.pointerRef &&
            typeof this.pointerRef.x === 'number' && typeof this.pointerRef.y === 'number');
        const pointerInside = hasPointer && this.isPointerInsideBackpack(this.pointerRef);
        const shouldSave = hasPointer ? pointerInside : this.state.blockDragOverBackpack;
        if (shouldSave && Array.isArray(blocks) && blocks.length > 0) {
            this.handleDrop({
                dragType: DragConstants.CODE,
                payload: {
                    blockObjects: this.props.vm.exportStandaloneBlocks(blocks),
                    topBlockId: topBlockId
                }
            });
        }
        if (this.state.blockDragOverBackpack || this.state.blockDragOutsideWorkspace) {
            this.setState({
                blockDragOverBackpack: false,
                blockDragOutsideWorkspace: false
            });
        }
        this.pointerRef = null;
    }
    handleBackpackItemsAdded (event) {
        const items = event && event.detail && event.detail.items;
        addBackpackItems(items);
    }
    handleMore () {
        loadMoreBackpack();
    }
    render () {
        const canOpenWindow = !!this.props.host || !!this.props.onOpenBackpackWindow;
        return (
            <React.Fragment>
                <DroppableBackpack
                    blockDragOver={this.state.blockDragOverBackpack}
                    componentRef={this.setBackpackRootRef}
                    contents={this.state.contents}
                    error={this.state.error}
                    expanded={this.state.expanded}
                    loading={this.state.loading}
                    onDelete={this.handleDeleteRequest}
                    onRename={this.handleRenameRequest}
                    onDrop={this.handleDrop}
                    onMore={this.handleMore}
                    onMouseEnter={this.handleMouseEnter}
                    onMouseLeave={this.handleMouseLeave}
                    onOpenWindow={canOpenWindow ? this.handleOpenWindow : null}
                    onToggle={this.props.host ? this.handleToggle : null}
                    showMore={this.state.moreToLoad}
                />
                <BackpackDialogHost
                    busy={this.state.loading}
                    deleteItem={this.state.deleteItem}
                    onDeleteClose={this.handleDeleteClose}
                    onDeleteConfirm={this.handleDeleteConfirm}
                    onRenameClose={this.handleRenameClose}
                    onRenameSubmit={this.handleRenameSubmit}
                    renameItem={this.state.renameItem}
                />
            </React.Fragment>
        );
    }
}

Backpack.propTypes = {
    host: PropTypes.string,
    token: PropTypes.string,
    username: PropTypes.string,
    vm: PropTypes.instanceOf(VM),
    onOpenBackpackWindow: PropTypes.func
};

const getTokenAndUsername = state => {
    // Look for the session state provided by scratch-www
    if (state.session && state.session.session && state.session.session.user) {
        return {
            token: state.session.session.user.token,
            username: state.session.session.user.username
        };
    }
    // Otherwise try to pull testing params out of the URL, or return nulls
    // TODO a hack for testing the backpack
    const tokenMatches = window.location.href.match(/[?&]token=([^&]*)&?/);
    const usernameMatches = window.location.href.match(/[?&]username=([^&]*)&?/);
    return {
        token: tokenMatches ? tokenMatches[1] : null,
        username: usernameMatches ? usernameMatches[1] : null
    };
};

const mapStateToProps = state => Object.assign(
    {
        dragInfo: state.scratchGui.assetDrag,
        vm: state.scratchGui.vm,
        blockDrag: state.scratchGui.blockDrag
    },
    getTokenAndUsername(state)
);

const mapDispatchToProps = () => ({});

export default injectIntl(connect(mapStateToProps, mapDispatchToProps)(Backpack));