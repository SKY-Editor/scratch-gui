/* eslint-disable no-console */
/**
 * 积木多选选择模式（R47 / R49 / R58）
 * - 右键积木「选择」进入时默认选中该积木；
 * - 按住 Ctrl 在积木区空白处拖动可框选积木（从空白的积木/代码框/控件上起拖不会抢走原有拖动）；
 * - 选择模式激活后，左键单击积木区空白处直接关闭选择；空白处不再提供「选择/取消选择」菜单项；
 * - 取消最后一个已选积木时仍自动退出选择模式；
 * 已选积木的复制/剪切/删除/导出/创建代码框均作为整体执行。
 */

const SVG_NS = 'http://www.w3.org/2000/svg';
const CHECKBOX_SIZE = 18;
// R66：选择框相对积木左缘再左移 4px，避免与积木外侧描边贴在一起。
const CHECKBOX_GAP = 10;
const CHECKBOX_TOP_OFFSET = 4;
const CHECKBOX_CHECK_PATH = 'M4.4 9.2 L7.4 12.2 L13.6 5.8';
// R63 选中描边：与积木轮廓之间留透明空隙，再在外侧画一圈描边（屏幕像素，按画布缩放换算）
// R66：透明空隙与描边同为 2px（整体外扩 4px，约为原先 4px 空隙 + 2px 描边总宽度的三分之二）
// R123：改为「圆角描边 + 遮罩」几何外扩，替代方形核 feMorphology，避免外框圆角过小及猫耳等尖角被平切
const OUTLINE_GAP = 2;
const OUTLINE_WIDTH = 2;
const OUTLINE_DEFS_ID = 'sky-block-select-outline-defs';
const OUTLINE_MASK_ID_PREFIX = 'sky-block-select-outline-mask-';
const OUTLINE_MASK_OUTER_CLASS = 'sky-block-select-mask-outer';
const OUTLINE_MASK_INNER_CLASS = 'sky-block-select-mask-inner';
const EXPORT_PADDING = 16;
const MARQUEE_DRAG_THRESHOLD = 4;
// R67：积木拖到积木栏删除成功后，垃圾桶开盖/合盖 + 冒烟粒子的收尾动画时长
const TRASH_DELETE_ANIMATION_MS = 760;
const BLANK_NON_WORKSPACE_SELECTOR = [
    '.blocklyDraggable',
    '.blocklyFlyout',
    '.blocklyToolboxDiv',
    '.blocklyWidgetDiv',
    '.blocklyBubbleCanvas',
    '.blocklyScrollbarHorizontal',
    '.blocklyScrollbarVertical',
    '.blocklyScrollbarHandle',
    '.blocklyZoom',
    '.blocklyTrash',
    '.blocklyResizeSE',
    '.sky-codeframe-layer',
    '.sky-codeframe-color-popover',
    '.sky-block-select-box',
    '.sky-block-marquee',
    '.goog-menu'
].join(', ');

const isEditableElement = target => {
    if (!target) return false;
    const tagName = target.tagName ? target.tagName.toUpperCase() : '';
    if (tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT') return true;
    return Boolean(target.isContentEditable);
};

const removeDirectNextElement = blockXml => {
    for (const child of Array.from(blockXml.children)) {
        if (child.tagName && child.tagName.toLowerCase() === 'next') {
            blockXml.removeChild(child);
            break;
        }
    }
};

class BlockSelectionController {
    constructor (Blockly) {
        this.Blockly = Blockly;
        this.workspace = null;
        // 选择模式是否启用（与已选数量解耦：空白处启用时允许 0 个已选且保持激活）
        this.active = false;
        this.selectedIds = new Set();
        this.checkboxes = new Map();
        this.outlines = new Map();
        this.outlineDefs = null;
        this.outlineMaskSeq = 0;
        this.marqueeHighlightIds = new Set();
        this.marqueeWorkspace = null;
        this.rafId = 0;
        this.pendingFullRefresh = false;
        this.listeningWorkspace = null;
        this.pastePatched = false;
        this.toastEl = null;
        this.toastTimer = null;
        this.marqueeEl = null;
        this.marqueeState = null;
        this.blankClickState = null;
        this.pointerDownCtrl = false;
        this.pointerDownAlt = false;
        this.ctrlClickState = null;
        this.ctrlClickConsume = null;
        this.pendingGroupDrag = null;
        this.pendingFlyoutDrag = false;
        this.groupDragOverlay = null;
        this.trashOverlay = null;
        this.trashOverlayTimer = null;
        this.trashOverlayHideTimer = null;

        this.tick = this.tick.bind(this);
        this.handleWorkspaceChange = this.handleWorkspaceChange.bind(this);
        this.handleKeyDown = this.handleKeyDown.bind(this);
        this.handleDocumentPointerDown = this.handleDocumentPointerDown.bind(this);
        this.handleDocumentMouseDown = this.handleDocumentMouseDown.bind(this);
        this.handleWindowPointerMove = this.handleWindowPointerMove.bind(this);
        this.handleWindowPointerUp = this.handleWindowPointerUp.bind(this);
        this.handleWindowBlur = this.handleWindowBlur.bind(this);
        this.patchPaste();
        this.patchGroupDrag();
        this.patchBlockRender();
        this.patchWorkspaceScale();
        // 在 window 捕获阶段先处理多选快捷键，避免编辑器自带 Ctrl+V 等监听再拖动一次新粘贴的积木。
        window.addEventListener('keydown', this.handleKeyDown, true);
        document.addEventListener('pointerdown', this.handleDocumentPointerDown, true);
        document.addEventListener('mousedown', this.handleDocumentMouseDown, true);
        window.addEventListener('pointermove', this.handleWindowPointerMove, true);
        window.addEventListener('pointerup', this.handleWindowPointerUp, true);
        window.addEventListener('pointercancel', this.handleWindowPointerUp, true);
        window.addEventListener('blur', this.handleWindowBlur);
    }

    isActiveOnWorkspace (workspace) {
        return Boolean(this.isActive() && workspace && this.workspace === workspace);
    }

    isActive () {
        return Boolean(this.active && this.workspace && !this.workspace.isDisposed);
    }

    isSelected (block) {
        return Boolean(
            block &&
            this.isActive() &&
            this.workspace === block.workspace &&
            this.selectedIds.has(block.id)
        );
    }

    // 当前处于“已选”或框选预览高亮的全部积木；嵌套积木只让最外层根积木显示选择框和描边。
    getActiveDecorationIds () {
        const activeIds = new Set(this.selectedIds);
        for (const id of this.marqueeHighlightIds) {
            activeIds.add(id);
        }
        return activeIds;
    }

    // 正常纵向拼接（parent.next → child）不算嵌套：拼接链上的每个积木都要显示自己的选中装饰。
    isNextChainChild (parent, child) {
        if (!parent || !child) return false;
        try {
            if (typeof parent.getNextBlock === 'function' && parent.getNextBlock() === child) {
                return true;
            }
        } catch (err) {
            // ignore
        }
        try {
            if (child.previousConnection && parent.nextConnection &&
                child.previousConnection.targetConnection === parent.nextConnection) {
                return true;
            }
        } catch (err) {
            // ignore
        }
        return false;
    }

    // 只有真正嵌在输入槽/子栈里的积木才被外层覆盖；沿父链向上时跳过普通 next 拼接。
    hasActiveAncestor (block, activeIds = null) {
        if (!block || typeof block.getParent !== 'function') return false;
        const ids = activeIds || this.getActiveDecorationIds();
        let child = block;
        let parent = null;
        try {
            parent = block.getParent();
        } catch (err) {
            parent = null;
        }
        while (parent) {
            if (!this.isNextChainChild(parent, child) && ids.has(parent.id)) return true;
            child = parent;
            try {
                parent = typeof parent.getParent === 'function' ? parent.getParent() : null;
            } catch (err) {
                parent = null;
            }
        }
        return false;
    }

    canSelectBlock (block) {
        return Boolean(
            block &&
            block.workspace &&
            !block.workspace.isDisposed &&
            !block.isInFlyout &&
            !block.isShadow() &&
            !block.isInsertionMarker()
        );
    }

    canSelectWorkspace (workspace) {
        return Boolean(workspace && !workspace.isDisposed && !workspace.isFlyout);
    }

    enter (block) {
        if (!this.canSelectBlock(block)) return;
        if (this.workspace && this.workspace !== block.workspace) {
            this.exit();
        }
        this.active = true;
        this.workspace = block.workspace;
        this.selectedIds.add(block.id);
        this.attachWorkspaceListener();
        this.refreshAll();
    }

    exit () {
        this.clearMarquee();
        this.removeGroupDragOverlay();
        this.cancelScheduledUpdate();
        this.detachWorkspaceListener();
        this.active = false;
        this.selectedIds.clear();
        this.marqueeHighlightIds.clear();
        this.removeAllDecorations();
        this.workspace = null;
        this.marqueeWorkspace = null;
        this.hideTrashOverlay();
        this.blankClickState = null;
        this.ctrlClickState = null;
        this.ctrlClickConsume = null;
    }

    select (block) {
        if (!this.isActive()) {
            this.enter(block);
            return;
        }
        if (this.canSelectBlock(block) && block.workspace === this.workspace &&
            !this.selectedIds.has(block.id)) {
            this.selectedIds.add(block.id);
            this.syncSubtreeDecorations(block);
        }
    }

    deselect (block) {
        if (!this.isActive() || !block) return;
        if (!this.selectedIds.has(block.id)) return;
        this.selectedIds.delete(block.id);
        if (this.selectedIds.size === 0) {
            this.exit();
            return;
        }
        this.syncSubtreeDecorations(block);
    }

    toggle (block) {
        if (!this.canSelectBlock(block)) return;
        if (!this.isActive() || this.workspace !== block.workspace) {
            this.enter(block);
            return;
        }
        if (this.selectedIds.has(block.id)) {
            this.deselect(block);
        } else {
            this.select(block);
        }
    }

    toggleById (blockId) {
        if (!this.workspace) return;
        const block = this.workspace.getBlockById(blockId);
        if (block) this.toggle(block);
    }

    prune () {
        if (!this.workspace || this.workspace.isDisposed) {
            this.exit();
            return;
        }
        let removed = false;
        for (const id of Array.from(this.selectedIds)) {
            const block = this.workspace.getBlockById(id);
            if (!block || !this.canSelectBlock(block) || block.workspace !== this.workspace) {
                this.selectedIds.delete(id);
                removed = true;
            }
        }
        // 仅当原本有已选积木被移除且已选数归零时才自动退出；
        // 空白处启用后的初始零选状态（removed=false）必须保持激活。
        if (removed && this.selectedIds.size === 0) {
            this.exit();
        }
    }

    getSelectedBlocks () {
        if (!this.workspace) return [];
        const result = [];
        for (const id of this.selectedIds) {
            const block = this.workspace.getBlockById(id);
            if (block && this.canSelectBlock(block) && block.workspace === this.workspace) {
                result.push(block);
            }
        }
        return result;
    }

    // 把被选中且已被另一个被选积木包含的子积木去重，避免重复复制/删除/导出。
    getOperationRoots (blocks = this.getSelectedBlocks()) {
        const covered = new Set();
        for (const block of blocks) {
            let descendants = [];
            try {
                descendants = block.getDescendants(false, true);
            } catch (err) {
                descendants = [];
            }
            for (const child of descendants) {
                if (child !== block) covered.add(child);
            }
        }
        return blocks.filter(block => !covered.has(block));
    }

    getAffectedBlockCount (roots = this.getOperationRoots()) {
        const affected = new Set();
        for (const root of roots) {
            let descendants = [root];
            try {
                descendants = root.getDescendants(false, true);
            } catch (err) {
                descendants = [root];
            }
            for (const block of descendants) {
                if (block && !block.isShadow()) affected.add(block);
            }
        }
        return affected.size;
    }

    // ---------- R60：选择模式下拖动已选积木时整体移动 ----------

    collectBlockIconData (block) {
        const result = [];
        if (!block) return result;
        let descendants = [block];
        try {
            descendants = block.getDescendants(false) || [block];
        } catch (err) {
            descendants = [block];
        }
        for (const item of descendants) {
            if (!item || typeof item.getIcons !== 'function') continue;
            let icons = [];
            try {
                icons = item.getIcons() || [];
            } catch (err) {
                icons = [];
            }
            for (const icon of icons) {
                if (!icon || typeof icon.getIconLocation !== 'function') continue;
                try {
                    const location = icon.getIconLocation();
                    result.push({
                        icon,
                        location: {x: location.x, y: location.y}
                    });
                } catch (err) {
                    // 忽略尚未完成布局的图标
                }
            }
        }
        return result;
    }

    createGroupDragPlan (gesture) {
        if (!this.isActive() || !gesture || gesture.flyout_) return null;
        const event = gesture.mostRecentEvent_;
        if (typeof MouseEvent !== 'undefined' && !(event instanceof MouseEvent)) return null;
        // 保留既有「按住 Ctrl 拖单个积木（cherry-picking）」与 Alt 复制拖动。
        if (this.pointerDownCtrl || this.pointerDownAlt) return null;
        if (event && (event.ctrlKey || event.metaKey || event.altKey)) return null;

        const clicked = gesture.targetBlock_;
        if (!clicked || clicked.workspace !== this.workspace || clicked.isInFlyout) return null;
        if (!this.isSelected(clicked)) return null;
        if (clicked.isInsertionMarker && clicked.isInsertionMarker()) return null;

        let roots = this.getOperationRoots();
        roots = roots.filter(block => (
            block &&
            block.workspace === this.workspace &&
            this.canSelectBlock(block) &&
            (!block.isMovable || block.isMovable())
        ));
        if (!roots.length) return null;

        let primary = clicked;
        if (!roots.includes(clicked)) {
            primary = roots.find(root => {
                try {
                    return root.getDescendants(false, true).includes(clicked);
                } catch (err) {
                    return false;
                }
            }) || null;
        }
        if (!primary) return null;

        // 只选了一组（例如通过框选选中了同一脚本的父块和子块）时，
        // 把拖动目标切换为这组的最上层根积木，沿用正常单组拖动。
        if (roots.length === 1) {
            if (primary === clicked) return null;
            return {swapTo: primary, group: null};
        }

        if (primary.isInFlyout) return null;
        if (primary.isMovable && !primary.isMovable()) return null;

        const entries = [];
        for (const block of roots) {
            const xy = block.getRelativeToSurfaceXY();
            entries.push({
                block,
                startXY: {x: xy.x, y: xy.y},
                icons: this.collectBlockIconData(block)
            });
        }
        const allDeletable = roots.every(block => (
            !block.isDeletable || block.isDeletable()
        ));
        const group = {
            controller: this,
            workspace: this.workspace,
            primary,
            entries,
            secondaries: [],
            allDeletable,
            delta: {x: 0, y: 0},
            movesFinalized: false,
            deleted: false,
            finished: false
        };
        return {swapTo: primary, group};
    }

    clearPendingGroupDrag (group) {
        if (group && this.pendingGroupDrag === group) {
            this.pendingGroupDrag = null;
        }
    }

    startGroupDrag (dragger) {
        const group = dragger && dragger.__skyGroupDrag;
        if (!group) return;
        const primary = dragger.draggingBlock_;
        group.primary = primary;
        group.secondaries = [];
        for (const entry of group.entries || []) {
            const block = entry.block;
            if (!block || block === primary || !block.workspace || block.workspace !== dragger.workspace_) {
                continue;
            }
            if (entry.startXY) {
                // 已选中的子积木如果父积木未选中，整体拖动时也要先从原父积木上脱离。
                try {
                    if (block.getParent && block.getParent()) {
                        block.unplug();
                    }
                } catch (err) {
                    // 忽略已脱离或不可脱离的积木
                }
                try {
                    if (typeof block.setDragging === 'function') block.setDragging(true);
                } catch (err) {
                    // 忽略样式异常，不影响拖动位置
                }
                try {
                    block.translate(entry.startXY.x, entry.startXY.y);
                } catch (err) {
                    // 忽略尚未完成渲染的积木
                }
                this.bringBlockRootToFront(block, dragger.workspace_);
            }
            group.secondaries.push(entry);
        }
        group.delta = {x: 0, y: 0};
        group.movesFinalized = false;
        group.deleted = false;
        group.finished = false;
        this.createGroupDragOverlay(group, dragger.workspace_);
    }

    updateGroupDrag (dragger, delta) {
        const group = dragger && dragger.__skyGroupDrag;
        if (!group || !delta) return;
        group.delta = {x: delta.x, y: delta.y};
        for (const entry of group.secondaries || []) {
            const block = entry.block;
            if (!block || !block.workspace || !entry.startXY) continue;
            try {
                block.translate(entry.startXY.x + delta.x, entry.startXY.y + delta.y);
            } catch (err) {
                // 忽略已移除的积木
            }
            for (const iconData of entry.icons || []) {
                try {
                    iconData.icon.setIconLocation({
                        x: iconData.location.x + delta.x,
                        y: iconData.location.y + delta.y
                    });
                } catch (err) {
                    // 忽略已释放的图标
                }
            }
        }
        this.updateGroupDragOverlay(delta);
    }

    finalizeGroupDragMoves (dragger, delta) {
        const group = dragger && dragger.__skyGroupDrag;
        if (!group || group.movesFinalized) return;
        group.movesFinalized = true;
        const d = delta || group.delta || {x: 0, y: 0};
        const Blockly = this.Blockly;
        for (const entry of group.secondaries || []) {
            const block = entry.block;
            if (!block || !block.workspace || !entry.startXY) continue;
            const finalX = entry.startXY.x + d.x;
            const finalY = entry.startXY.y + d.y;
            try {
                block.translate(finalX, finalY);
                if (typeof block.moveConnections_ === 'function') {
                    block.moveConnections_(d.x, d.y);
                }
            } catch (err) {
                // 忽略连接/图标更新异常
            }
            try {
                const moveEvent = new Blockly.Events.BlockMove(block);
                moveEvent.oldCoordinate = entry.startXY;
                moveEvent.recordNew();
                Blockly.Events.fire(moveEvent);
            } catch (err) {
                // 事件发送失败不影响积木最终位置
            }
        }
    }

    disposeGroupSecondaries (group) {
        if (!group) return;
        for (const entry of group.secondaries || []) {
            const block = entry.block;
            if (!block || !block.workspace) continue;
            try {
                if (typeof block.setDragging === 'function') block.setDragging(false);
            } catch (err) {
                // ignore
            }
            try {
                block.dispose(false, true);
            } catch (err) {
                console.error('Failed to dispose grouped block:', err);
            }
        }
    }

    finishGroupDrag (dragger, group) {
        if (!group || group.finished) return;
        group.finished = true;
        this.removeGroupDragOverlay(group);
        for (const entry of group.secondaries || []) {
            const block = entry.block;
            if (!block || !block.workspace) continue;
            try {
                if (typeof block.setDragging === 'function') block.setDragging(false);
            } catch (err) {
                // ignore
            }
            try {
                if (typeof block.setDeleteStyle === 'function') block.setDeleteStyle(false);
            } catch (err) {
                // ignore
            }
            try {
                if (typeof block.setMouseThroughStyle === 'function') block.setMouseThroughStyle(false);
            } catch (err) {
                // ignore
            }
        }
        if (dragger && dragger.__skyGroupDrag === group) {
            dragger.__skyGroupDrag = null;
        }
    }

    // ---------- R61：拖动整体置顶 + 拖到积木栏删除提示 ----------

    bringBlockRootToFront (block, workspace) {
        if (!block || block.isInFlyout) return;
        const ws = workspace || block.workspace;
        if (!ws || block.workspace !== ws) return;
        try {
            const root = typeof block.getSvgRoot === 'function' ? block.getSvgRoot() : null;
            if (!root || !root.parentNode) return;
            root.parentNode.appendChild(root);
        } catch (err) {
            // 忽略尚未渲染或已移除的积木
        }
    }

    // ---------- R133：多选整体拖动时，全部已选内容一起置顶 ----------
    createGroupDragOverlay (group, workspace) {
        this.removeGroupDragOverlay();
        if (!group || !workspace || workspace.isDisposed) return null;
        if (typeof document === 'undefined') return null;
        let host = null;
        try {
            host = typeof workspace.getInjectionDiv === 'function' ? workspace.getInjectionDiv() : null;
        } catch (err) {
            host = null;
        }
        if (!host) {
            host = document.querySelector('.blocks .injectionDiv') || document.querySelector('.injectionDiv');
        }
        if (!host) return null;
        const svgNs = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(svgNs, 'svg');
        svg.setAttribute('class', 'sky-group-drag-overlay');
        svg.setAttribute('aria-hidden', 'true');
        const world = document.createElementNS(svgNs, 'g');
        world.setAttribute('class', 'sky-group-drag-world');
        const mover = document.createElementNS(svgNs, 'g');
        mover.setAttribute('class', 'sky-group-drag-mover');
        world.appendChild(mover);
        svg.appendChild(world);
        host.appendChild(svg);
        const overlay = {
            group,
            workspace,
            svg,
            world,
            mover,
            hiddenRoots: []
        };
        this.syncGroupDragOverlayWorld(overlay);
        let cloneCount = 0;
        for (const entry of group.secondaries || []) {
            const block = entry && entry.block;
            if (!block || block === group.primary) continue;
            const root = typeof block.getSvgRoot === 'function' ? block.getSvgRoot() : null;
            if (!root || !root.parentNode) continue;
            let clone = null;
            try {
                clone = root.cloneNode(true);
            } catch (err) {
                clone = null;
            }
            if (!clone) continue;
            // 克隆层只负责拖动过程的置顶展示，不承载交互事件，也不重复占用 DOM id。
            try {
                const idNodes = clone.querySelectorAll ? clone.querySelectorAll('[id]') : [];
                for (const el of idNodes) el.removeAttribute('id');
                clone.removeAttribute('id');
            } catch (err) {
                // 忽略清理 id 异常
            }
            mover.appendChild(clone);
            cloneCount++;
            const previousVisibility = root.style ? root.style.visibility : '';
            if (root.style) root.style.visibility = 'hidden';
            overlay.hiddenRoots.push({root, previousVisibility});
        }
        if (!cloneCount) {
            for (const item of overlay.hiddenRoots) {
                if (item.root && item.root.style) item.root.style.visibility = item.previousVisibility || '';
            }
            if (svg.parentNode) svg.parentNode.removeChild(svg);
            return null;
        }
        this.groupDragOverlay = overlay;
        this.updateGroupDragOverlay(group.delta || {x: 0, y: 0});
        return overlay;
    }

    syncGroupDragOverlayWorld (overlay) {
        if (!overlay || !overlay.world) return;
        try {
            const workspace = overlay.workspace;
            if (!workspace || workspace.isDisposed) return;
            const canvas = typeof workspace.getCanvas === 'function' ? workspace.getCanvas() : null;
            const transform = canvas && canvas.getAttribute ? canvas.getAttribute('transform') : null;
            if (transform && overlay.world.getAttribute('transform') !== transform) {
                overlay.world.setAttribute('transform', transform);
            }
        } catch (err) {
            // 忽略同步异常，克隆层仍保持相对位置
        }
    }

    updateGroupDragOverlay (delta) {
        const overlay = this.groupDragOverlay;
        if (!overlay) return;
        const d = delta || {x: 0, y: 0};
        if (overlay.mover) {
            overlay.mover.setAttribute('transform', `translate(${d.x}, ${d.y})`);
        }
        this.syncGroupDragOverlayWorld(overlay);
    }

    removeGroupDragOverlay (group) {
        const overlay = this.groupDragOverlay;
        if (!overlay) return;
        if (group && overlay.group && overlay.group !== group) return;
        for (const item of overlay.hiddenRoots || []) {
            if (item && item.root && item.root.style) {
                item.root.style.visibility = item.previousVisibility || '';
            }
        }
        if (overlay.svg && overlay.svg.parentNode) {
            overlay.svg.parentNode.removeChild(overlay.svg);
        }
        this.groupDragOverlay = null;
    }

    getPaletteClientRect (workspace = this.workspace) {
        if (!workspace || workspace.isDisposed) return null;
        let toolboxEl = null;
        try {
            toolboxEl = workspace.toolbox_ && workspace.toolbox_.HtmlDiv ? workspace.toolbox_.HtmlDiv : null;
        } catch (err) {
            toolboxEl = null;
        }
        if (!toolboxEl) toolboxEl = document.querySelector('.blocklyToolboxDiv');
        if (!toolboxEl) return null;
        const tr = toolboxEl.getBoundingClientRect();
        if (!(tr.width > 2 && tr.height > 2)) return null;
        let left = tr.left;
        let top = tr.top;
        let right = tr.right;
        let bottom = tr.bottom;
        const scope = toolboxEl.closest ? (toolboxEl.closest('.injectionDiv') || document) : document;
        const flyouts = scope.querySelectorAll('.blocklyFlyout');
        for (const el of flyouts) {
            const r = el.getBoundingClientRect();
            if (!(r.width > 20 && r.height > 20)) continue;
            if (r.left >= tr.left - 2 && r.left <= tr.right + 12 && r.right > tr.right + 8) {
                left = Math.min(left, r.left);
                top = Math.min(top, r.top);
                right = Math.max(right, r.right);
                bottom = Math.max(bottom, r.bottom);
            }
        }
        let maxLeft = Math.max(0, left);
        let maxTop = Math.max(0, top);
        let minRight = Math.min(window.innerWidth, right);
        let minBottom = Math.min(window.innerHeight, bottom);
        // R73：flyout 的 SVG 实际高度可能比注入区高出一截（实测约 26px），
        // 拖拽态下它已被 CSS 裁回注入区，但这里的原始 rect 仍会把删除提示
        // 向下撑出积木栏底部一截。按注入区可见边界收口，保证提示范围与
        // 积木栏可见区域完全一致，命中判定也不会落到积木栏之外。
        const clipRect = scope && typeof scope.getBoundingClientRect === 'function' ?
            scope.getBoundingClientRect() : null;
        if (clipRect && clipRect.width > 2 && clipRect.height > 2) {
            maxLeft = Math.max(maxLeft, clipRect.left);
            maxTop = Math.max(maxTop, clipRect.top);
            minRight = Math.min(minRight, clipRect.right);
            minBottom = Math.min(minBottom, clipRect.bottom);
        }
        if (minRight - maxLeft < 2 || minBottom - maxTop < 2) return null;
        return {
            left: maxLeft,
            top: maxTop,
            right: minRight,
            bottom: minBottom,
            width: minRight - maxLeft,
            height: minBottom - maxTop
        };
    }

    isPointerOverPalette (clientX, clientY, workspace = this.workspace) {
        if (typeof clientX !== 'number' || typeof clientY !== 'number') return false;
        const rect = this.getPaletteClientRect(workspace);
        if (!rect) return false;
        return clientX >= rect.left && clientX <= rect.right &&
            clientY >= rect.top && clientY <= rect.bottom;
    }

    createTrashOverlay () {
        const overlay = document.createElement('div');
        overlay.className = 'sky-block-trash-overlay';
        overlay.setAttribute('aria-hidden', 'true');

        const iconWrap = document.createElement('span');
        iconWrap.className = 'sky-block-trash-icon-wrap';

        const icon = document.createElementNS(SVG_NS, 'svg');
        icon.setAttribute('class', 'sky-block-trash-icon');
        icon.setAttribute('viewBox', '0 0 24 24');
        icon.setAttribute('width', '30');
        icon.setAttribute('height', '30');
        icon.setAttribute('fill', 'none');
        icon.setAttribute('stroke', 'currentColor');
        icon.setAttribute('stroke-width', '1.8');
        icon.setAttribute('stroke-linecap', 'round');
        icon.setAttribute('stroke-linejoin', 'round');

        const body = document.createElementNS(SVG_NS, 'path');
        body.setAttribute('d', 'M6 7l1 13h10l1-13M10 11v6M14 11v6');
        const lid = document.createElementNS(SVG_NS, 'g');
        lid.setAttribute('class', 'sky-block-trash-lid');
        const lidPath = document.createElementNS(SVG_NS, 'path');
        lidPath.setAttribute('d', 'M4 7h16M9 7V4h6v3');
        lid.appendChild(lidPath);
        icon.appendChild(body);
        icon.appendChild(lid);
        iconWrap.appendChild(icon);

        const smokeSpecs = [
            {left: 10, top: 5, dx: -8, dy: -16, size: 5, delay: 40},
            {left: 13, top: 3, dx: 3, dy: -20, size: 6, delay: 95},
            {left: 16, top: 5, dx: 8, dy: -14, size: 4, delay: 135},
            {left: 12, top: 6, dx: -4, dy: -21, size: 4, delay: 165},
            {left: 15, top: 4, dx: 2, dy: -23, size: 5, delay: 75}
        ];
        smokeSpecs.forEach((spec, index) => {
            const smoke = document.createElement('span');
            smoke.className = `sky-block-trash-smoke sky-block-trash-smoke-${index + 1}`;
            smoke.style.left = `${spec.left}px`;
            smoke.style.top = `${spec.top}px`;
            smoke.style.width = `${spec.size}px`;
            smoke.style.height = `${spec.size}px`;
            smoke.style.setProperty('--sky-smoke-x', `${spec.dx}px`);
            smoke.style.setProperty('--sky-smoke-y', `${spec.dy}px`);
            smoke.style.setProperty('--sky-smoke-delay', `${spec.delay}ms`);
            iconWrap.appendChild(smoke);
        });

        overlay.appendChild(iconWrap);
        const label = document.createElement('span');
        label.className = 'sky-block-trash-label';
        label.textContent = '松开删除积木';
        overlay.appendChild(label);
        return overlay;
    }

    getTrashOverlayHost (workspace) {
        try {
            // 优先挂到拥有积木栏（toolbox）的主积木区 injectionDiv；
            // 分割窗格里的第二 workspace 没有积木栏，若挂到它内部会受窗格层级/裁剪影响。
            const toolbox = workspace && workspace.toolbox_;
            const toolboxDiv = toolbox && (toolbox.HtmlDiv || toolbox.HtmlDiv_);
            const toolboxHost = toolboxDiv && typeof toolboxDiv.closest === 'function'
                ? toolboxDiv.closest('.injectionDiv')
                : null;
            if (toolboxHost) return toolboxHost;
        } catch (err) {
            // ignore
        }
        const mainHost = document.querySelector('.blocks .injectionDiv');
        if (mainHost) return mainHost;
        try {
            if (workspace && typeof workspace.getInjectionDiv === 'function') {
                const injectionDiv = workspace.getInjectionDiv();
                if (injectionDiv) return injectionDiv;
            }
        } catch (err) {
            // ignore
        }
        return document.body;
    }

    clearTrashOverlayTimers () {
        if (this.trashOverlayTimer) {
            clearTimeout(this.trashOverlayTimer);
            this.trashOverlayTimer = null;
        }
        if (this.trashOverlayHideTimer) {
            clearTimeout(this.trashOverlayHideTimer);
            this.trashOverlayHideTimer = null;
        }
    }

    updateTrashOverlay (visible, workspace) {
        if (!visible) {
            this.clearTrashOverlayTimers();
            if (this.trashOverlay && this.trashOverlay.parentNode) {
                this.trashOverlay.parentNode.removeChild(this.trashOverlay);
            }
            this.trashOverlay = null;
            return null;
        }
        const rect = this.getPaletteClientRect(workspace);
        if (!rect) {
            this.clearTrashOverlayTimers();
            if (this.trashOverlay && this.trashOverlay.parentNode) {
                this.trashOverlay.parentNode.removeChild(this.trashOverlay);
            }
            this.trashOverlay = null;
            return null;
        }
        if (!this.trashOverlay || !this.trashOverlay.isConnected ||
            this.trashOverlay.classList.contains('is-deleting')) {
            this.clearTrashOverlayTimers();
            if (this.trashOverlay && this.trashOverlay.parentNode) {
                this.trashOverlay.parentNode.removeChild(this.trashOverlay);
            }
            const overlay = this.createTrashOverlay();
            // R67：挂在积木区 injectionDiv 内，层级高于工具箱(40)/flyout(20)、
            // 低于拖动层 blocklyBlockDragSurface(1000)，保证提示不遮挡正在拖动的积木。
            this.getTrashOverlayHost(workspace).appendChild(overlay);
            this.trashOverlay = overlay;
        }
        this.trashOverlay.style.left = `${Math.round(rect.left)}px`;
        this.trashOverlay.style.top = `${Math.round(rect.top)}px`;
        this.trashOverlay.style.width = `${Math.round(rect.width)}px`;
        this.trashOverlay.style.height = `${Math.round(rect.height)}px`;
        return this.trashOverlay;
    }

    hideTrashOverlay () {
        this.clearTrashOverlayTimers();
        if (this.trashOverlay) this.updateTrashOverlay(false);
    }

    playTrashDeleteAnimation () {
        const overlay = this.trashOverlay;
        if (!overlay || !overlay.isConnected) return;
        if (this.trashOverlayTimer) {
            clearTimeout(this.trashOverlayTimer);
            this.trashOverlayTimer = null;
        }
        const label = overlay.querySelector('.sky-block-trash-label');
        if (label) label.textContent = '已删除积木';
        overlay.classList.remove('is-deleting');
        // 强制回流，确保连续删除时 CSS 动画都能从头播放
        void overlay.offsetWidth;
        overlay.classList.add('is-deleting');
        this.trashOverlayTimer = setTimeout(() => {
            this.trashOverlayTimer = null;
            if (this.trashOverlay === overlay) this.updateTrashOverlay(false);
        }, TRASH_DELETE_ANIMATION_MS);
    }

    syncBlockDeleteOverlay (dragger, event) {
        const block = dragger && dragger.draggingBlock_;
        const workspace = dragger && dragger.workspace_;
        const fromFlyout = Boolean(dragger && dragger.__skyOriginFlyout);
        if (!block || !workspace || !event || fromFlyout ||
            typeof event.clientX !== 'number' || typeof event.clientY !== 'number' ||
            block.isInFlyout || block.workspace !== workspace || !dragger.wouldDeleteBlock_) {
            // 从积木栏（flyout）拖出的积木不在积木栏上显示删除提示，避免每次拖出都闪一下
            if (!this.trashOverlay || !this.trashOverlay.classList.contains('is-deleting')) {
                this.hideTrashOverlay();
            }
            return;
        }
        if (!this.isPointerOverPalette(event.clientX, event.clientY, workspace)) {
            this.hideTrashOverlay();
            return;
        }
        this.updateTrashOverlay(true, workspace);
    }

    patchGroupDrag () {
        const Blockly = this.Blockly;
        if (!Blockly || Blockly.__skyGroupDragPatched) return;
        const Gesture = Blockly.Gesture;
        const BlockDragger = Blockly.BlockDragger;
        if (!Gesture || !Gesture.prototype || !BlockDragger || !BlockDragger.prototype) return;
        Blockly.__skyGroupDragPatched = true;
        const controller = this;

        const originalStartDraggingBlock = Gesture.prototype.startDraggingBlock_;
        Gesture.prototype.startDraggingBlock_ = function (...args) {
            const fromFlyout = Boolean(this.flyout_);
            const plan = controller.createGroupDragPlan(this);
            controller.pendingFlyoutDrag = fromFlyout;
            try {
                if (!plan) {
                    return originalStartDraggingBlock.apply(this, args);
                }
                const previousTarget = this.targetBlock_;
                if (plan.swapTo) this.targetBlock_ = plan.swapTo;
                if (plan.group) controller.pendingGroupDrag = plan.group;
                try {
                    return originalStartDraggingBlock.apply(this, args);
                } catch (err) {
                    if (plan.swapTo) this.targetBlock_ = previousTarget;
                    controller.clearPendingGroupDrag(plan.group);
                    throw err;
                }
            } finally {
                controller.pendingFlyoutDrag = false;
                if (plan && plan.group) controller.clearPendingGroupDrag(plan.group);
            }
        };

        // R64：Ctrl+点击积木/字段切换选择后，吞掉这次 Blockly 点击手势，避免字段编辑器被同时打开。
        const originalHandleUp = Gesture.prototype.handleUp;
        if (typeof originalHandleUp === 'function' && !Blockly.__skyCtrlClickGesturePatched) {
            Gesture.prototype.handleUp = function (e) {
                const consume = controller.ctrlClickConsume;
                if (consume && (Date.now() - consume.at) < 800 &&
                    !this.isDraggingBlock_ && !this.isDraggingWorkspace_ && !this.isDraggingBubble_) {
                    const matchesTarget = candidate => {
                        let cur = candidate;
                        for (let depth = 0; cur && depth < 12; depth++) {
                            if (cur.id === consume.blockId) return true;
                            if (typeof cur.getParent !== 'function') break;
                            cur = cur.getParent();
                        }
                        return false;
                    };
                    const matched = matchesTarget(this.startBlock_) || matchesTarget(this.targetBlock_) ||
                        (this.startField_ && typeof this.startField_.getSourceBlock === 'function' &&
                            matchesTarget(this.startField_.getSourceBlock()));
                    if (matched) {
                        controller.ctrlClickConsume = null;
                        try { if (Blockly.longStop_) Blockly.longStop_(); } catch (err) {}
                        if (e && e.preventDefault) e.preventDefault();
                        if (e && e.stopPropagation) e.stopPropagation();
                        try {
                            if (typeof this.dispose === 'function') this.dispose();
                        } catch (err) {}
                        return;
                    }
                }
                return originalHandleUp.apply(this, arguments);
            };
            Blockly.__skyCtrlClickGesturePatched = true;
        }

        const originalStartBlockDrag = BlockDragger.prototype.startBlockDrag;
        BlockDragger.prototype.startBlockDrag = function (...args) {
            controller.hideTrashOverlay();
            this.__skyOriginFlyout = Boolean(controller.pendingFlyoutDrag);
            this.__skyDidDeleteBlock = false;
            const pending = controller.pendingGroupDrag;
            if (pending && pending.workspace === this.workspace_ && pending.primary === this.draggingBlock_) {
                this.__skyGroupDrag = pending;
                controller.pendingGroupDrag = null;
            }
            try {
                const result = originalStartBlockDrag.apply(this, args);
                controller.bringBlockRootToFront(this.draggingBlock_, this.workspace_);
                if (this.__skyGroupDrag) controller.startGroupDrag(this);
                return result;
            } catch (err) {
                controller.hideTrashOverlay();
                if (this.__skyGroupDrag) controller.finishGroupDrag(this, this.__skyGroupDrag);
                throw err;
            }
        };

        const originalDragBlock = BlockDragger.prototype.dragBlock;
        BlockDragger.prototype.dragBlock = function (e, currentDragDeltaXY) {
            const group = this.__skyGroupDrag;
            if (!group) {
                const result = originalDragBlock.apply(this, arguments);
                controller.syncBlockDeleteOverlay(this, e);
                return result;
            }
            const delta = this.pixelsToWorkspaceUnits_(currentDragDeltaXY);
            const newLoc = {
                x: this.startXY_.x + delta.x,
                y: this.startXY_.y + delta.y
            };
            this.draggingBlock_.moveDuringDrag(newLoc);
            this.dragIcons_(delta);
            controller.updateGroupDrag(this, delta);

            this.deleteArea_ = this.workspace_.isDeleteArea(e);
            const isOutside = !this.workspace_.isInsideBlocksArea(e);
            const canDelete = Boolean(
                this.deleteArea_ &&
                !this.draggingBlock_.getParent() &&
                this.draggingBlock_.isDeletable() &&
                group.allDeletable
            );
            this.wouldDeleteBlock_ = canDelete;
            if (isOutside !== this.wasOutside_) {
                this.fireDragOutsideEvent_(isOutside);
                this.wasOutside_ = isOutside;
            }

            this.draggingBlock_.setDeleteStyle(this.wouldDeleteBlock_);
            const trashcan = this.workspace_.trashcan;
            if (this.wouldDeleteBlock_ && this.deleteArea_ === Blockly.DELETE_AREA_TRASH && trashcan) {
                trashcan.setOpen_(true);
            } else if (trashcan) {
                trashcan.setOpen_(false);
            }
            this.draggingBlock_.setMouseThroughStyle(isOutside);
            for (const entry of group.secondaries || []) {
                const block = entry.block;
                if (!block || !block.workspace) continue;
                try {
                    if (typeof block.setDeleteStyle === 'function') {
                        block.setDeleteStyle(this.wouldDeleteBlock_);
                    }
                } catch (err) {
                    // ignore
                }
                try {
                    if (typeof block.setMouseThroughStyle === 'function') {
                        block.setMouseThroughStyle(isOutside);
                    }
                } catch (err) {
                    // ignore
                }
            }
            controller.syncBlockDeleteOverlay(this, e);
            return isOutside;
        };

        const originalFireMoveEvent = BlockDragger.prototype.fireMoveEvent_;
        BlockDragger.prototype.fireMoveEvent_ = function (...args) {
            const result = originalFireMoveEvent.apply(this, args);
            if (this.__skyGroupDrag) {
                controller.finalizeGroupDragMoves(this, this.__skyGroupDrag.delta);
            }
            return result;
        };

        const originalMaybeDeleteBlock = BlockDragger.prototype.maybeDeleteBlock_;
        BlockDragger.prototype.maybeDeleteBlock_ = function (...args) {
            const group = this.__skyGroupDrag;
            let deleted = false;
            if (!group) {
                deleted = originalMaybeDeleteBlock.apply(this, args);
            } else if (!this.wouldDeleteBlock_ || !group.allDeletable) {
                const trashcan = this.workspace_.trashcan;
                if (trashcan) trashcan.close();
                deleted = false;
            } else {
                deleted = originalMaybeDeleteBlock.apply(this, args);
                if (deleted) {
                    group.deleted = true;
                    controller.disposeGroupSecondaries(group);
                }
            }
            this.__skyDidDeleteBlock = Boolean(deleted);
            return deleted;
        };

        const originalEndBlockDrag = BlockDragger.prototype.endBlockDrag;
        BlockDragger.prototype.endBlockDrag = function (...args) {
            const group = this.__skyGroupDrag;
            let result;
            try {
                result = originalEndBlockDrag.apply(this, args);
            } finally {
                const deleted = Boolean(this.__skyDidDeleteBlock);
                const overlay = controller.trashOverlay;
                const hasHint = Boolean(overlay && overlay.isConnected &&
                    !overlay.classList.contains('is-deleting'));
                if (deleted && hasHint) {
                    controller.playTrashDeleteAnimation();
                } else {
                    controller.hideTrashOverlay();
                }
                if (group) controller.finishGroupDrag(this, group);
            }
            return result;
        };
    }

    // ---------- R62：选择框/描边与积木同层 + 事件驱动更新 ----------

    patchBlockRender () {
        const Blockly = this.Blockly;
        const BlockSvg = Blockly && Blockly.BlockSvg;
        if (!BlockSvg || !BlockSvg.prototype || Blockly.__skySelectionRenderPatched) return;
        const originalRender = BlockSvg.prototype.render;
        if (typeof originalRender !== 'function') return;
        const controller = this;
        BlockSvg.prototype.render = function (...args) {
            const result = originalRender.apply(this, args);
            const activeController = Blockly.__skyBlockSelection || controller;
            if (activeController && typeof activeController.syncOutlineGeometry === 'function') {
                activeController.syncOutlineGeometry(this, result);
            }
            if (activeController && typeof activeController.syncCheckboxGeometry === 'function') {
                activeController.syncCheckboxGeometry(this);
            }
            return result;
        };
        Blockly.__skySelectionRenderPatched = true;
    }

    patchWorkspaceScale () {
        const Blockly = this.Blockly;
        const WorkspaceSvg = Blockly && Blockly.WorkspaceSvg;
        if (!WorkspaceSvg || !WorkspaceSvg.prototype || Blockly.__skySelectionScalePatched) return;
        const originalSetScale = WorkspaceSvg.prototype.setScale;
        if (typeof originalSetScale !== 'function') return;
        const controller = this;
        WorkspaceSvg.prototype.setScale = function (...args) {
            const result = originalSetScale.apply(this, args);
            const activeController = Blockly.__skyBlockSelection || controller;
            if (activeController && typeof activeController.onWorkspaceScaleChanged === 'function') {
                activeController.onWorkspaceScaleChanged(this);
            }
            return result;
        };
        Blockly.__skySelectionScalePatched = true;
    }

    getWorkspaceScale (workspace = this.workspace) {
        let scale = 1;
        try {
            const ws = workspace || this.workspace;
            if (ws) {
                scale = typeof ws.getScale === 'function' ? ws.getScale() : ws.scale;
            }
        } catch (err) {
            scale = 1;
        }
        const numeric = Number(scale);
        return Number.isFinite(numeric) && numeric > 0 ? numeric : 1;
    }

    getBlockPath (block) {
        if (!block) return null;
        try {
            if (block.svgPath_) return block.svgPath_;
            const root = block.getSvgRoot && block.getSvgRoot();
            return root ? root.querySelector('path.blocklyPath') : null;
        } catch (err) {
            return null;
        }
    }

    ensureOutlineDefs () {
        let hostSvg = null;
        try {
            if (this.workspace && typeof this.workspace.getParentSvg === 'function') {
                hostSvg = this.workspace.getParentSvg();
            }
        } catch (err) {
            hostSvg = null;
        }
        if (!hostSvg) hostSvg = document.querySelector('svg.blocklySvg');
        let defsRoot = null;
        if (this.outlineDefs && this.outlineDefs.svg && this.outlineDefs.svg.isConnected &&
            (!hostSvg || this.outlineDefs.hostSvg === hostSvg)) {
            defsRoot = this.outlineDefs.svg;
        } else {
            defsRoot = document.getElementById(OUTLINE_DEFS_ID);
        }
        if (!defsRoot || !defsRoot.isConnected) {
            defsRoot = document.createElementNS(SVG_NS, 'defs');
            defsRoot.setAttribute('id', OUTLINE_DEFS_ID);
            if (hostSvg) {
                hostSvg.insertBefore(defsRoot, hostSvg.firstChild);
            } else if (document.body) {
                const holder = document.createElementNS(SVG_NS, 'svg');
                holder.setAttribute('width', '0');
                holder.setAttribute('height', '0');
                holder.setAttribute('aria-hidden', 'true');
                holder.style.position = 'absolute';
                holder.style.width = '0';
                holder.style.height = '0';
                holder.style.overflow = 'hidden';
                holder.style.pointerEvents = 'none';
                holder.appendChild(defsRoot);
                document.body.appendChild(holder);
            }
        } else if (hostSvg && defsRoot.parentNode !== hostSvg) {
            hostSvg.insertBefore(defsRoot, hostSvg.firstChild);
        }
        this.outlineDefs = {svg: defsRoot, hostSvg};
        return this.outlineDefs;
    }

    updateOutlineFilter () {
        const info = this.ensureOutlineDefs();
        if (!info || !info.hostSvg) return;
        const scale = this.getWorkspaceScale();
        // 描边以路径为中心向两侧各扩展 outerUser / gapUser，外半侧可见即 2px 外圈 + 2px 透明空隙
        const gapStroke = `${((OUTLINE_GAP * 2) / scale).toFixed(3)}px`;
        const outerStroke = `${(((OUTLINE_GAP + OUTLINE_WIDTH) * 2) / scale).toFixed(3)}px`;
        const style = info.hostSvg.style;
        if (style.getPropertyValue('--sky-block-select-outer-stroke') !== outerStroke) {
            style.setProperty('--sky-block-select-outer-stroke', outerStroke);
        }
        if (style.getPropertyValue('--sky-block-select-gap-stroke') !== gapStroke) {
            style.setProperty('--sky-block-select-gap-stroke', gapStroke);
        }
        for (const outline of this.outlines.values()) {
            this.updateOutlineMaskRegion(outline, outline.__skySelectMask);
        }
    }

    computeOutlineMaskBounds (block, outline) {
        if (block) {
            const width = Number(block.width);
            const height = Number(block.height);
            if (Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0) {
                // 复用积木渲染缓存的宽高，顶部预留帽子/猫耳等负坐标装饰空间；避免批量选择时逐块 getBBox 触发布局抖动
                return {x: -4, y: -48, width: width + 8, height: height + 56};
            }
        }
        try {
            const measured = outline && outline.getBBox();
            if (measured && (measured.width > 0 || measured.height > 0)) {
                return {
                    x: measured.x,
                    y: measured.y,
                    width: measured.width,
                    height: measured.height
                };
            }
        } catch (err) {
            // fall through
        }
        return {x: -4, y: -48, width: 1, height: 56};
    }

    updateOutlineMaskRegion (outline, maskInfo = null) {
        if (!outline) return;
        const info = maskInfo || outline.__skySelectMask;
        if (!info || !info.mask) return;
        let bounds = info.bounds;
        if (!bounds) {
            bounds = this.computeOutlineMaskBounds(null, outline);
            info.bounds = bounds;
        }
        // R123：遮罩区域随画布缩放和积木尺寸更新，完整包住外圈描边，深度缩放也不裁切
        const scale = this.getWorkspaceScale();
        const pad = ((OUTLINE_GAP + OUTLINE_WIDTH) + 2) / scale;
        info.mask.setAttribute('maskUnits', 'userSpaceOnUse');
        info.mask.setAttribute('x', (bounds.x - pad).toFixed(3));
        info.mask.setAttribute('y', (bounds.y - pad).toFixed(3));
        info.mask.setAttribute('width', (bounds.width + (pad * 2)).toFixed(3));
        info.mask.setAttribute('height', (bounds.height + (pad * 2)).toFixed(3));
    }

    createOutlineMask (outline, info = null, block = null) {
        const defsInfo = info || this.ensureOutlineDefs();
        if (!defsInfo || !defsInfo.svg) return null;
        this.outlineMaskSeq = (this.outlineMaskSeq || 0) + 1;
        const maskId = `${OUTLINE_MASK_ID_PREFIX}${this.outlineMaskSeq}`;
        const mask = document.createElementNS(SVG_NS, 'mask');
        mask.setAttribute('id', maskId);
        mask.setAttribute('maskUnits', 'userSpaceOnUse');
        const createStrokePath = (className, color) => {
            const p = document.createElementNS(SVG_NS, 'path');
            p.setAttribute('class', className);
            p.setAttribute('fill', 'none');
            p.setAttribute('stroke', color);
            p.setAttribute('stroke-linejoin', 'round');
            p.setAttribute('stroke-linecap', 'round');
            return p;
        };
        // 遮罩：白色宽描边保留圆角外扩范围，黑色内描边挖掉积木轮廓及透明空隙
        const outer = createStrokePath(OUTLINE_MASK_OUTER_CLASS, '#ffffff');
        const inner = createStrokePath(OUTLINE_MASK_INNER_CLASS, '#000000');
        const d = outline && outline.getAttribute('d');
        if (d) {
            outer.setAttribute('d', d);
            inner.setAttribute('d', d);
        }
        mask.appendChild(outer);
        mask.appendChild(inner);
        defsInfo.svg.appendChild(mask);
        const maskInfo = {
            id: maskId,
            mask,
            outer,
            inner,
            bounds: this.computeOutlineMaskBounds(block, outline)
        };
        if (outline) {
            outline.__skySelectMask = maskInfo;
            this.updateOutlineMaskRegion(outline, maskInfo);
        }
        return maskInfo;
    }

    ensureOutlineMask (outline, block = null) {
        if (!outline) return null;
        let maskInfo = outline.__skySelectMask;
        if (maskInfo && maskInfo.mask && maskInfo.mask.isConnected &&
            maskInfo.mask.parentNode &&
            maskInfo.mask.parentNode.getAttribute('id') === OUTLINE_DEFS_ID &&
            outline.getAttribute('mask') === `url(#${maskInfo.id})`) {
            return maskInfo;
        }
        const info = this.ensureOutlineDefs();
        if (!info || !info.svg) return null;
        if (maskInfo && maskInfo.mask && maskInfo.mask.parentNode) {
            maskInfo.mask.parentNode.removeChild(maskInfo.mask);
        }
        maskInfo = this.createOutlineMask(outline, info, block);
        if (maskInfo) outline.setAttribute('mask', `url(#${maskInfo.id})`);
        return maskInfo;
    }

    removeOutlineMask (outline) {
        const maskInfo = outline && outline.__skySelectMask;
        if (!maskInfo) return;
        if (maskInfo.mask && maskInfo.mask.parentNode) {
            maskInfo.mask.parentNode.removeChild(maskInfo.mask);
        }
        try {
            delete outline.__skySelectMask;
        } catch (err) {
            outline.__skySelectMask = null;
        }
    }

    getTranslateYFromTransform (transform) {
        if (!transform) return 0;
        const translate = /translate\(\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(?:(?:\s*,\s*|\s+)([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?))?\s*\)/i.exec(transform);
        if (translate) {
            if (translate[2] === undefined) return 0;
            const y = Number(translate[2]);
            return Number.isFinite(y) ? y : 0;
        }
        const matrix = /matrix\(\s*([^)]+)\)/i.exec(transform);
        if (matrix) {
            const parts = matrix[1].trim().split(/[\s,]+/).map(Number);
            if (parts.length === 6 && Number.isFinite(parts[5])) return parts[5];
        }
        return 0;
    }

    // R65：取积木首行文字在积木 svgRoot 局部坐标系中的垂直中心。
    // 勾选框必须跟随不同积木形状（帽子积木 / 普通命令积木 / 布尔或报告积木等）与当前缩放的文字位置，
    // 不能再用固定屏幕偏移，否则缩放后勾选框会与文字错位。
    // 性能：热路径只读 SVG 属性与 transform（不调用 getBBox/getCTM），仅首次用一次 getBBox 标定字体基线偏移，
    // 避免 300 块进入选择时逐块触发布局计算造成卡顿。
    getBlockTextCenterLocalY (block) {
        if (!block || typeof block.getSvgRoot !== 'function') return null;
        const svgRoot = block.getSvgRoot();
        if (!svgRoot || typeof svgRoot.querySelectorAll !== 'function') return null;
        let texts = [];
        try {
            texts = Array.from(svgRoot.querySelectorAll('.blocklyText'));
        } catch (err) {
            return null;
        }
        if (!texts.length) return null;
        const ownTexts = [];
        for (const text of texts) {
            if (!text || !text.textContent || !text.textContent.trim()) continue;
            if (text.getAttribute && text.getAttribute('display') === 'none') continue;
            let owner = null;
            try {
                owner = typeof text.closest === 'function' ? text.closest('.blocklyDraggable') : null;
            } catch (err) {
                owner = null;
            }
            const ownerId = owner && owner.getAttribute &&
                (owner.getAttribute('data-id') || (owner.dataset && owner.dataset.id));
            // 只取属于当前积木自身的文字，排除相连下一块 / 内嵌子积木 / shadow 子块的文字。
            if (ownerId !== block.id) continue;
            ownTexts.push(text);
        }
        if (!ownTexts.length) return null;

        let baselineOffset = this.textBaselineCenterOffset;
        if (!Number.isFinite(baselineOffset)) {
            for (const sample of ownTexts) {
                try {
                    const bbox = sample.getBBox();
                    if (!bbox || !(bbox.height > 0)) continue;
                    const baseY = Number(sample.getAttribute('y') || 0) + Number(sample.getAttribute('dy') || 0);
                    const measured = (bbox.y + (bbox.height / 2)) - (Number.isFinite(baseY) ? baseY : 0);
                    if (Number.isFinite(measured) && Math.abs(measured) < 32) {
                        baselineOffset = measured;
                        this.textBaselineCenterOffset = measured;
                        break;
                    }
                } catch (err) {
                    // try next own text
                }
            }
        }
        if (!Number.isFinite(baselineOffset)) baselineOffset = -0.81;

        let bestCenter = null;
        for (const text of ownTexts) {
            const yAttr = Number(text.getAttribute('y') || 0);
            const dyAttr = Number(text.getAttribute('dy') || 0);
            let localY = (Number.isFinite(yAttr) ? yAttr : 0) + (Number.isFinite(dyAttr) ? dyAttr : 0);
            let node = text;
            let depth = 0;
            while (node && node !== svgRoot && depth < 48) {
                const transform = node.getAttribute && node.getAttribute('transform');
                if (transform) localY += this.getTranslateYFromTransform(transform);
                node = node.parentNode;
                depth += 1;
            }
            const center = localY + baselineOffset;
            if (!Number.isFinite(center)) continue;
            // 只取最上方一行文字：C 型积木的内嵌子积木、下方输入槽文字都不参与。
            if (bestCenter === null || center < bestCenter) bestCenter = center;
        }
        return bestCenter;
    }

    updateCheckboxTransform (box, block = null) {
        if (!box) return;
        if (!block) {
            const blockId = box.getAttribute && box.getAttribute('data-block-id');
            if (blockId && this.workspace && !this.workspace.isDisposed &&
                typeof this.workspace.getBlockById === 'function') {
                try {
                    block = this.workspace.getBlockById(blockId);
                } catch (err) {
                    block = null;
                }
            }
        }
        const workspace = block && block.workspace ? block.workspace : this.workspace;
        const scale = this.getWorkspaceScale(workspace);
        const inverse = 1 / scale;
        const tx = -(CHECKBOX_SIZE + CHECKBOX_GAP) * inverse;
        let centerLocal = box.__skySelectTextCenterY;
        if (block && !Number.isFinite(centerLocal)) {
            const computed = this.getBlockTextCenterLocalY(block);
            if (Number.isFinite(computed)) {
                centerLocal = computed;
                box.__skySelectTextCenterY = computed;
            }
        }
        let ty;
        if (Number.isFinite(centerLocal)) {
            // 勾选框屏幕中心对齐首行文字中心，同时保持 18×18px 固定屏幕尺寸。
            ty = centerLocal - ((CHECKBOX_SIZE / 2) * inverse);
        } else {
            // 极端兜底：找不到文字时沿用旧版顶部 4px 屏幕偏移。
            ty = CHECKBOX_TOP_OFFSET * inverse;
        }
        const key = `${scale.toFixed(4)}|${tx.toFixed(3)}|${ty.toFixed(3)}`;
        if (box.__skySelectTransformKey === key) return;
        box.__skySelectTransformKey = key;
        box.setAttribute('transform', `translate(${tx},${ty}) scale(${inverse})`);
    }

    syncCheckboxGeometry (block) {
        if (!block || !block.id) return;
        const box = this.checkboxes.get(block.id);
        if (!box || !box.isConnected) return;
        const svgRoot = block.getSvgRoot && block.getSvgRoot();
        if (!svgRoot || box.parentNode !== svgRoot) return;
        const center = this.getBlockTextCenterLocalY(block);
        if (Number.isFinite(center)) box.__skySelectTextCenterY = center;
        this.updateCheckboxTransform(box, block);
    }

    createCheckbox (block) {
        const blockId = block.id;
        const box = document.createElementNS(SVG_NS, 'g');
        box.setAttribute('class', 'sky-block-select-box');
        box.setAttribute('data-block-id', blockId);
        box.setAttribute('role', 'checkbox');
        box.setAttribute('aria-checked', 'false');
        box.setAttribute('aria-label', '选择积木');

        const bg = document.createElementNS(SVG_NS, 'rect');
        bg.setAttribute('class', 'sky-block-select-box-bg');
        bg.setAttribute('x', '0');
        bg.setAttribute('y', '0');
        bg.setAttribute('width', String(CHECKBOX_SIZE));
        bg.setAttribute('height', String(CHECKBOX_SIZE));
        bg.setAttribute('rx', '4');
        bg.setAttribute('ry', '4');

        const check = document.createElementNS(SVG_NS, 'path');
        check.setAttribute('class', 'sky-block-select-box-check');
        check.setAttribute('d', CHECKBOX_CHECK_PATH);
        check.setAttribute('pointer-events', 'none');

        box.appendChild(bg);
        box.appendChild(check);

        const stop = event => {
            event.preventDefault();
            event.stopPropagation();
        };
        box.addEventListener('pointerdown', event => {
            event.stopPropagation();
        });
        box.addEventListener('pointerup', event => {
            event.stopPropagation();
        });
        box.addEventListener('mousedown', stop);
        box.addEventListener('mouseup', event => {
            event.stopPropagation();
        });
        box.addEventListener('contextmenu', stop);
        box.addEventListener('click', event => {
            stop(event);
            this.toggleById(blockId);
        });
        return box;
    }

    ensureCheckbox (block, activeIds = null) {
        if (!block) return null;
        const svgRoot = block.getSvgRoot && block.getSvgRoot();
        if (!svgRoot) return null;
        let box = this.checkboxes.get(block.id);
        if (box && (!box.isConnected || box.parentNode !== svgRoot)) {
            if (box.parentNode) box.parentNode.removeChild(box);
            this.checkboxes.delete(block.id);
            box = null;
        }
        if (!box) {
            box = this.createCheckbox(block);
            this.checkboxes.set(block.id, box);
            const path = this.getBlockPath(block);
            if (path && path.parentNode === svgRoot) {
                svgRoot.insertBefore(box, path);
            } else {
                svgRoot.appendChild(box);
            }
            const center = this.getBlockTextCenterLocalY(block);
            if (Number.isFinite(center)) box.__skySelectTextCenterY = center;
        }
        this.updateCheckboxTransform(box, block);
        const checked = this.selectedIds.has(block.id);
        if (box.classList.contains('sky-block-select-box-checked') !== checked) {
            box.classList.toggle('sky-block-select-box-checked', checked);
        }
        const covered = checked && this.hasActiveAncestor(block, activeIds);
        if (box.classList.contains('sky-block-select-box-covered') !== covered) {
            box.classList.toggle('sky-block-select-box-covered', covered);
        }
        const ariaChecked = checked ? 'true' : 'false';
        if (box.getAttribute('aria-checked') !== ariaChecked) {
            box.setAttribute('aria-checked', ariaChecked);
        }
        return box;
    }

    ensureOutline (block, marquee) {
        if (!block) return null;
        const svgRoot = block.getSvgRoot && block.getSvgRoot();
        if (!svgRoot) return null;
        let outline = this.outlines.get(block.id);
        if (!outline || !outline.isConnected || outline.parentNode !== svgRoot) {
            if (outline) {
                this.removeOutlineMask(outline);
                if (outline.parentNode) outline.parentNode.removeChild(outline);
            }
            outline = document.createElementNS(SVG_NS, 'path');
            outline.setAttribute('class', 'sky-block-select-outline');
            outline.setAttribute('aria-hidden', 'true');
            outline.setAttribute('data-sky-block-select-outline', '1');
            outline.setAttribute('pointer-events', 'none');
            const path = this.getBlockPath(block);
            const d = path && path.getAttribute('d');
            if (d) outline.setAttribute('d', d);
            svgRoot.insertBefore(outline, svgRoot.firstChild);
            this.outlines.set(block.id, outline);
            this.ensureOutlineMask(outline, block);
        } else {
            const maskInfo = outline.__skySelectMask;
            if (!maskInfo || !maskInfo.mask || !maskInfo.mask.isConnected) {
                this.ensureOutlineMask(outline, block);
            }
        }
        const isMarquee = Boolean(marquee);
        if (outline.classList.contains('sky-block-select-outline-marquee') !== isMarquee) {
            outline.classList.toggle('sky-block-select-outline-marquee', isMarquee);
        }
        if (!outline.getAttribute('d')) this.syncOutlineGeometry(block);
        return outline;
    }

    removeOutline (blockId) {
        const outline = this.outlines.get(blockId);
        if (outline) {
            this.removeOutlineMask(outline);
            if (outline.parentNode) outline.parentNode.removeChild(outline);
        }
        this.outlines.delete(blockId);
    }

    syncOutlineGeometry (block) {
        if (!block || !block.id) return;
        const outline = this.outlines.get(block.id);
        if (!outline) return;
        const path = this.getBlockPath(block);
        if (!path) return;
        const d = path.getAttribute('d');
        if (!d) return;
        const dChanged = outline.getAttribute('d') !== d;
        if (dChanged) outline.setAttribute('d', d);
        const maskInfo = this.ensureOutlineMask(outline, block);
        if (maskInfo) {
            if (maskInfo.outer.getAttribute('d') !== d) maskInfo.outer.setAttribute('d', d);
            if (maskInfo.inner.getAttribute('d') !== d) maskInfo.inner.setAttribute('d', d);
            if (dChanged) {
                maskInfo.bounds = this.computeOutlineMaskBounds(block, outline);
                this.updateOutlineMaskRegion(outline, maskInfo);
            }
        }
        const svgRoot = block.getSvgRoot && block.getSvgRoot();
        if (svgRoot && outline.parentNode !== svgRoot) {
            svgRoot.insertBefore(outline, svgRoot.firstChild);
        }
    }

    syncOutline (block, activeIds = null) {
        if (!block || !block.id) return;
        const ids = activeIds || this.getActiveDecorationIds();
        if (!ids.has(block.id) || this.hasActiveAncestor(block, ids)) {
            this.removeOutline(block.id);
        } else {
            this.ensureOutline(block, this.marqueeHighlightIds.has(block.id));
        }
    }

    syncBlockDecoration (block, activeIds = null) {
        if (!block || !block.id) return;
        const ids = activeIds || this.getActiveDecorationIds();
        const box = this.checkboxes.get(block.id);
        if (box) {
            const checked = this.selectedIds.has(block.id);
            if (box.classList.contains('sky-block-select-box-checked') !== checked) {
                box.classList.toggle('sky-block-select-box-checked', checked);
            }
            const covered = checked && this.hasActiveAncestor(block, ids);
            if (box.classList.contains('sky-block-select-box-covered') !== covered) {
                box.classList.toggle('sky-block-select-box-covered', covered);
            }
            const ariaChecked = checked ? 'true' : 'false';
            if (box.getAttribute('aria-checked') !== ariaChecked) {
                box.setAttribute('aria-checked', ariaChecked);
            }
        }
        this.syncOutline(block, ids);
    }

    // 选中/取消嵌套父积木时，子积木会随之成为/不再是最外层，需要同步整棵子树。
    syncSubtreeDecorations (block, activeIds = null) {
        if (!block) return;
        const ids = activeIds || this.getActiveDecorationIds();
        let descendants = [block];
        try {
            descendants = block.getDescendants(false, true) || [block];
        } catch (err) {
            descendants = [block];
        }
        const seen = new Set();
        for (const item of descendants) {
            if (!item || !item.id || seen.has(item.id)) continue;
            seen.add(item.id);
            if (item !== block && !this.canSelectBlock(item)) continue;
            this.syncBlockDecoration(item, ids);
        }
        if (!seen.has(block.id)) {
            this.syncBlockDecoration(block, ids);
        }
    }

    removeAllDecorations () {
        for (const box of this.checkboxes.values()) {
            if (box.parentNode) box.parentNode.removeChild(box);
        }
        this.checkboxes.clear();
        for (const outline of this.outlines.values()) {
            this.removeOutlineMask(outline);
            if (outline.parentNode) outline.parentNode.removeChild(outline);
        }
        this.outlines.clear();
    }

    attachWorkspaceListener () {
        const ws = this.workspace;
        if (!ws || ws.isDisposed || this.listeningWorkspace === ws) return;
        this.detachWorkspaceListener();
        if (typeof ws.addChangeListener === 'function') {
            ws.addChangeListener(this.handleWorkspaceChange);
            this.listeningWorkspace = ws;
        }
    }

    detachWorkspaceListener () {
        const ws = this.listeningWorkspace;
        if (ws && typeof ws.removeChangeListener === 'function') {
            try {
                ws.removeChangeListener(this.handleWorkspaceChange);
            } catch (err) {
                // ignore
            }
        }
        this.listeningWorkspace = null;
    }

    handleWorkspaceChange (event) {
        if (!this.isActive() || !this.workspace) return;
        const Events = this.Blockly && this.Blockly.Events;
        if (event && Events && Events.UI && event.type === Events.UI) return;
        this.scheduleUpdate(true);
    }

    scheduleUpdate (full = true) {
        if (!this.isActive()) return;
        if (full !== false) this.pendingFullRefresh = true;
        if (this.rafId) return;
        this.rafId = window.requestAnimationFrame(this.tick);
    }

    cancelScheduledUpdate () {
        if (!this.rafId) return;
        window.cancelAnimationFrame(this.rafId);
        this.rafId = 0;
        this.pendingFullRefresh = false;
    }

    tick () {
        this.rafId = 0;
        if (!this.isActive()) return;
        const full = this.pendingFullRefresh;
        this.pendingFullRefresh = false;
        if (full) {
            this.refreshAll();
        } else if (this.workspace && !this.workspace.isDisposed) {
            this.updateCheckboxScales();
        }
    }

    onWorkspaceScaleChanged (workspace) {
        if (!this.isActiveOnWorkspace(workspace)) return;
        this.updateOutlineFilter();
        this.scheduleUpdate(false);
    }

    updateCheckboxScales () {
        this.updateOutlineFilter();
        for (const box of this.checkboxes.values()) {
            this.updateCheckboxTransform(box);
        }
    }

    refreshAll () {
        if (!this.isActive()) {
            if (this.active) this.exit();
            return;
        }
        this.updateOutlineFilter();
        this.prune();
        if (!this.isActive()) return;
        const ws = this.workspace;
        let blocks = [];
        try {
            blocks = ws.getAllBlocks(false) || [];
        } catch (err) {
            blocks = [];
        }
        const seen = new Set();
        const activeIds = this.getActiveDecorationIds();
        for (const block of blocks) {
            if (!this.canSelectBlock(block) || block.workspace !== ws) continue;
            const svgRoot = block.getSvgRoot && block.getSvgRoot();
            if (!svgRoot || !svgRoot.isConnected) continue;
            if (!this.ensureCheckbox(block, activeIds)) continue;
            seen.add(block.id);
            if (activeIds.has(block.id)) {
                this.syncOutline(block, activeIds);
            } else {
                this.removeOutline(block.id);
            }
        }
        for (const [blockId, box] of Array.from(this.checkboxes.entries())) {
            if (!seen.has(blockId)) {
                if (box.parentNode) box.parentNode.removeChild(box);
                this.checkboxes.delete(blockId);
            }
        }
        for (const blockId of Array.from(this.outlines.keys())) {
            if (!seen.has(blockId) || !activeIds.has(blockId)) {
                this.removeOutline(blockId);
            }
        }
    }

    update () {
        this.refreshAll();
    }

    // ---------- R58：Ctrl + 空白拖动框选 & 空白单击关闭 ----------

    getWorkspaceClientRect (workspace) {
        const fallback = {
            left: 0,
            top: 0,
            right: window.innerWidth || 0,
            bottom: window.innerHeight || 0
        };
        if (!workspace || workspace.isDisposed) return fallback;
        try {
            let rect = null;
            if (workspace.getParentSvg) {
                const svg = workspace.getParentSvg();
                if (svg) rect = svg.getBoundingClientRect();
            }
            if (!rect || !(rect.width > 0 && rect.height > 0)) {
                const injectionDiv = workspace.getInjectionDiv && workspace.getInjectionDiv();
                if (injectionDiv) rect = injectionDiv.getBoundingClientRect();
            }
            if (rect && rect.width > 0 && rect.height > 0) {
                return {
                    left: Math.max(0, rect.left),
                    top: Math.max(0, rect.top),
                    right: Math.min(window.innerWidth, rect.right),
                    bottom: Math.min(window.innerHeight, rect.bottom)
                };
            }
        } catch (err) {
            // ignore
        }
        return fallback;
    }

    resolveBlankWorkspace (target) {
        if (!target || typeof target.closest !== 'function') return null;
        if (target.closest(BLANK_NON_WORKSPACE_SELECTOR)) return null;
        const candidates = [];
        if (this.isActive()) candidates.push(this.workspace);
        try {
            if (this.Blockly && typeof this.Blockly.getMainWorkspace === 'function') {
                const main = this.Blockly.getMainWorkspace();
                if (main && !candidates.includes(main)) candidates.push(main);
            }
        } catch (err) {
            // ignore
        }
        for (const workspace of candidates) {
            if (!workspace || workspace.isDisposed || workspace.isFlyout) continue;
            const svg = workspace.getParentSvg ? workspace.getParentSvg() : null;
            if (svg && svg.contains(target)) return workspace;
            const injectionDiv = workspace.getInjectionDiv ? workspace.getInjectionDiv() : null;
            if (!svg && injectionDiv && injectionDiv.contains(target)) return workspace;
        }
        return null;
    }

    isSamePointer (state, event) {
        if (!state || !event) return false;
        if (state.pointerId === undefined || event.pointerId === undefined) return true;
        return state.pointerId === event.pointerId;
    }

    getMarqueeBounds (state, clientX, clientY) {
        const area = state.workspaceRect || this.getWorkspaceClientRect(state.workspace);
        const rawLeft = Math.min(state.startX, clientX);
        const rawRight = Math.max(state.startX, clientX);
        const rawTop = Math.min(state.startY, clientY);
        const rawBottom = Math.max(state.startY, clientY);
        const left = Math.max(area.left, rawLeft);
        const right = Math.min(area.right, rawRight);
        const top = Math.max(area.top, rawTop);
        const bottom = Math.min(area.bottom, rawBottom);
        if (right <= left || bottom <= top) {
            return {left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0};
        }
        return {left, top, right, bottom, width: right - left, height: bottom - top};
    }

    ensureMarqueeElement () {
        if (this.marqueeEl && this.marqueeEl.isConnected) return this.marqueeEl;
        const el = document.createElement('div');
        el.className = 'sky-block-marquee';
        el.setAttribute('aria-hidden', 'true');
        document.body.appendChild(el);
        this.marqueeEl = el;
        return el;
    }

    updateMarqueeElement (bounds) {
        const el = this.ensureMarqueeElement();
        if (!bounds || bounds.width <= 0 || bounds.height <= 0) {
            el.style.display = 'none';
            return;
        }
        el.style.display = 'block';
        el.style.transform = `translate3d(${Math.round(bounds.left)}px, ${Math.round(bounds.top)}px, 0)`;
        el.style.width = `${Math.max(1, Math.round(bounds.width))}px`;
        el.style.height = `${Math.max(1, Math.round(bounds.height))}px`;
    }

    clearMarqueeElement () {
        if (this.marqueeEl && this.marqueeEl.parentNode) {
            this.marqueeEl.parentNode.removeChild(this.marqueeEl);
        }
        this.marqueeEl = null;
    }

    clearMarquee () {
        this.marqueeState = null;
        this.clearMarqueeElement();
        this.clearMarqueeHighlights();
        this.marqueeWorkspace = null;
    }

    setMarqueeHits (workspace, hits) {
        const list = hits || [];
        const nextIds = new Set(list.map(block => block.id));
        const prevIds = this.marqueeHighlightIds;
        if (nextIds.size === prevIds.size) {
            let same = true;
            for (const id of nextIds) {
                if (!prevIds.has(id)) {
                    same = false;
                    break;
                }
            }
            if (same) return;
        }
        const touched = new Set([...prevIds, ...nextIds]);
        this.marqueeHighlightIds = nextIds;
        const activeIds = this.getActiveDecorationIds();
        for (const id of touched) {
            let block = null;
            try {
                block = workspace && !workspace.isDisposed ? workspace.getBlockById(id) : null;
            } catch (err) {
                block = null;
            }
            if (block) {
                this.syncSubtreeDecorations(block, activeIds);
            } else {
                this.removeOutline(id);
            }
        }
    }

    clearMarqueeHighlights () {
        if (!this.marqueeHighlightIds.size) return;
        const ids = Array.from(this.marqueeHighlightIds);
        this.marqueeHighlightIds.clear();
        const activeIds = this.getActiveDecorationIds();
        const ws = this.marqueeWorkspace || this.workspace;
        for (const id of ids) {
            let block = null;
            try {
                block = ws && !ws.isDisposed && typeof ws.getBlockById === 'function' ?
                    ws.getBlockById(id) : null;
            } catch (err) {
                block = null;
            }
            if (block) {
                this.syncSubtreeDecorations(block, activeIds);
            } else {
                this.removeOutline(id);
            }
        }
    }

    buildMarqueeCandidates (workspace) {
        if (!workspace || workspace.isDisposed) return [];
        let blocks = [];
        try {
            blocks = workspace.getAllBlocks(false) || [];
        } catch (err) {
            blocks = [];
        }
        let ctm = null;
        try {
            const canvas = workspace.getCanvas && workspace.getCanvas();
            if (canvas && typeof canvas.getScreenCTM === 'function') {
                ctm = canvas.getScreenCTM();
            }
        } catch (err) {
            ctm = null;
        }
        const mapPoint = (x, y) => {
            if (!ctm) return {x, y};
            return {
                x: (ctm.a * x) + (ctm.c * y) + ctm.e,
                y: (ctm.b * x) + (ctm.d * y) + ctm.f
            };
        };
        const candidates = [];
        for (const block of blocks) {
            if (!this.canSelectBlock(block) || block.workspace !== workspace) continue;
            let p1 = null;
            let p2 = null;
            try {
                if (typeof block.getBoundingRectangle === 'function') {
                    const bounds = block.getBoundingRectangle();
                    if (bounds && bounds.topLeft && bounds.bottomRight) {
                        p1 = mapPoint(bounds.topLeft.x, bounds.topLeft.y);
                        p2 = mapPoint(bounds.bottomRight.x, bounds.bottomRight.y);
                    }
                }
            } catch (err) {
                p1 = null;
                p2 = null;
            }
            if (!p1 || !p2) {
                const svgRoot = block.getSvgRoot && block.getSvgRoot();
                if (!svgRoot || !svgRoot.isConnected) continue;
                let r = null;
                try {
                    r = svgRoot.getBoundingClientRect();
                } catch (err) {
                    r = null;
                }
                if (!r || !(r.width > 0 && r.height > 0)) continue;
                p1 = {x: r.left, y: r.top};
                p2 = {x: r.right, y: r.bottom};
            }
            const left = Math.min(p1.x, p2.x);
            const right = Math.max(p1.x, p2.x);
            const top = Math.min(p1.y, p2.y);
            const bottom = Math.max(p1.y, p2.y);
            if (!(right > left && bottom > top)) continue;
            candidates.push({block, left, right, top, bottom});
        }
        return candidates;
    }

    getBlocksInClientRect (workspace, rect, candidates) {
        if (!workspace || workspace.isDisposed || !rect || rect.width <= 0 || rect.height <= 0) return [];
        const list = Array.isArray(candidates) ? candidates : this.buildMarqueeCandidates(workspace);
        const hits = [];
        for (const item of list) {
            if (!item || !item.block) continue;
            if (!this.canSelectBlock(item.block) || item.block.workspace !== workspace) continue;
            if (item.right <= rect.left || item.left >= rect.right ||
                item.bottom <= rect.top || item.top >= rect.bottom) continue;
            hits.push(item.block);
        }
        return hits;
    }

    applyMarqueeSelection (workspace, hits, options) {
        if (!workspace || workspace.isDisposed) return;
        const opts = options && typeof options === 'object' ? options : {};
        const toggle = Boolean(opts.toggle);
        const wasActiveOnWorkspace = this.isActiveOnWorkspace(workspace);
        const list = Array.isArray(hits) ? hits : [];
        const hitIds = new Set();
        for (const block of list) {
            if (block && block.workspace === workspace) hitIds.add(block.id);
        }
        let baseIds = new Set();
        if (toggle) {
            if (opts.baseSelectedIds instanceof Set) {
                baseIds = new Set(opts.baseSelectedIds);
            } else if (wasActiveOnWorkspace) {
                baseIds = new Set(this.selectedIds);
            }
        }
        // R132：Ctrl 框选为异或叠加语义——以框选开始时的已选集合为基准，
        // 命中块“已选→取消、未选→选中”，未命中的既有选择保持不变，多次框选可叠加。
        const nextIds = new Set();
        if (toggle) {
            for (const id of baseIds) nextIds.add(id);
            for (const id of hitIds) {
                if (nextIds.has(id)) nextIds.delete(id);
                else nextIds.add(id);
            }
        } else {
            for (const id of hitIds) nextIds.add(id);
        }
        this.marqueeHighlightIds = new Set();
        this.marqueeWorkspace = null;
        if (!nextIds.size) {
            if (toggle) {
                // 空框选不改变既有状态；仅当原本有选中项且被框选全部取消时退出。
                if (wasActiveOnWorkspace && baseIds.size > 0) {
                    this.exit();
                } else if (wasActiveOnWorkspace) {
                    this.refreshAll();
                }
            } else if (wasActiveOnWorkspace) {
                this.exit();
            }
            return;
        }
        if (this.active && this.workspace !== workspace) this.exit();
        this.active = true;
        this.workspace = workspace;
        this.selectedIds = nextIds;
        this.attachWorkspaceListener();
        this.refreshAll();
    }

    handleDocumentPointerDown (event) {
        if (!event || event.button !== 0) {
            if (event) {
                this.pointerDownCtrl = false;
                this.pointerDownAlt = false;
            }
            this.ctrlClickState = null;
            return;
        }
        this.pointerDownCtrl = Boolean(event.ctrlKey || event.metaKey);
        this.pointerDownAlt = Boolean(event.altKey);
        this.ctrlClickState = null;
        this.ctrlClickConsume = null;
        const target = event.target;
        if (!target || typeof target.closest !== 'function') return;

        // R64：按住 Ctrl 点击积木切换该积木的选择状态（含数值/下拉区域；不拖动时生效，Ctrl 拖动单个积木保持不变）
        if (this.pointerDownCtrl && !event.altKey && !event.shiftKey &&
            !target.closest('.sky-block-select-box, .blocklyIconGroup, .blocklyIconGroupContainer')) {
            const draggable = target.closest('.blocklyDraggable');
            const blockId = draggable && (draggable.getAttribute('data-id') || (draggable.dataset && draggable.dataset.id));
            if (blockId) {
                const candidates = [];
                if (this.workspace) candidates.push(this.workspace);
                try {
                    const mainWorkspace = this.Blockly && this.Blockly.getMainWorkspace && this.Blockly.getMainWorkspace();
                    if (mainWorkspace && !candidates.includes(mainWorkspace)) candidates.push(mainWorkspace);
                } catch (err) {
                    // ignore
                }
                for (const ws of candidates) {
                    if (!ws || ws.isDisposed) continue;
                    let block = null;
                    try {
                        block = ws.getBlockById(blockId);
                        // 数值/文本字段属于积木内嵌的 shadow 块，点击时应归属到它所在的主积木。
                        while (block && (block.isShadow() || block.isInsertionMarker()) &&
                            typeof block.getParent === 'function' && block.getParent()) {
                            block = block.getParent();
                        }
                    } catch (err) {
                        block = null;
                    }
                    if (block && this.canSelectBlock(block) && block.workspace === ws) {
                        this.ctrlClickState = {
                            pointerId: event.pointerId,
                            startX: event.clientX,
                            startY: event.clientY,
                            blockId: block.id,
                            workspace: ws,
                            moved: false
                        };
                        break;
                    }
                }
            }
        }

        const workspace = this.resolveBlankWorkspace(target);
        if (!workspace) return;
        const withCtrl = event.ctrlKey || event.metaKey;
        if (withCtrl) {
            if (event.altKey || event.shiftKey) return;
            // 空白处 Ctrl + 拖动：启动框选；不进入 Blockly 的拖动画布手势。
            event.preventDefault();
            event.stopPropagation();
            if (event.stopImmediatePropagation) event.stopImmediatePropagation();
            this.clearMarquee();
            this.blankClickState = null;
            const baseSelectedIds = this.isActiveOnWorkspace(workspace) ?
                new Set(this.selectedIds) : new Set();
            this.marqueeWorkspace = workspace;
            this.marqueeState = {
                pointerId: event.pointerId,
                startX: event.clientX,
                startY: event.clientY,
                lastX: event.clientX,
                lastY: event.clientY,
                workspace,
                workspaceRect: this.getWorkspaceClientRect(workspace),
                candidates: null,
                started: false,
                baseSelectedIds
            };
            return;
        }
        if (this.isActiveOnWorkspace(workspace)) {
            // 记录普通空白左键点击；未拖动则在抬起时退出选择模式。
            this.blankClickState = {
                pointerId: event.pointerId,
                startX: event.clientX,
                startY: event.clientY,
                workspace
            };
        }
    }

    handleDocumentMouseDown (event) {
        if (event) {
            this.pointerDownCtrl = Boolean(event.ctrlKey || event.metaKey);
            this.pointerDownAlt = Boolean(event.altKey);
        }
        if (!this.marqueeState) return;
        // 双保险：兼容某些浏览器在 pointerdown 被取消后仍派发兼容 mousedown 的情况。
        event.preventDefault();
        event.stopPropagation();
        if (event.stopImmediatePropagation) event.stopImmediatePropagation();
    }

    handleWindowPointerMove (event) {
        const state = this.marqueeState;
        if (state && this.isSamePointer(state, event)) {
            const dx = event.clientX - state.startX;
            const dy = event.clientY - state.startY;
            state.lastX = event.clientX;
            state.lastY = event.clientY;
            if (!state.started && Math.hypot(dx, dy) >= MARQUEE_DRAG_THRESHOLD) {
                state.started = true;
                this.ensureMarqueeElement();
                if (!state.candidates) {
                    state.candidates = this.buildMarqueeCandidates(state.workspace);
                }
            }
            if (state.started) {
                event.preventDefault();
                event.stopPropagation();
                const bounds = this.getMarqueeBounds(state, event.clientX, event.clientY);
                state.bounds = bounds;
                this.updateMarqueeElement(bounds);
                if (!state.candidates) {
                    state.candidates = this.buildMarqueeCandidates(state.workspace);
                }
                const hits = this.getBlocksInClientRect(state.workspace, bounds, state.candidates);
                this.setMarqueeHits(state.workspace, hits);
            }
        }
        const click = this.blankClickState;
        if (click && this.isSamePointer(click, event)) {
            if (Math.abs(event.clientX - click.startX) > MARQUEE_DRAG_THRESHOLD ||
                Math.abs(event.clientY - click.startY) > MARQUEE_DRAG_THRESHOLD) {
                click.moved = true;
            }
        }
        const ctrlClick = this.ctrlClickState;
        if (ctrlClick && this.isSamePointer(ctrlClick, event)) {
            if (Math.abs(event.clientX - ctrlClick.startX) > MARQUEE_DRAG_THRESHOLD ||
                Math.abs(event.clientY - ctrlClick.startY) > MARQUEE_DRAG_THRESHOLD) {
                ctrlClick.moved = true;
            }
        }
    }

    handleWindowPointerUp (event) {
        if (!event || event.type === 'pointercancel') {
            this.hideTrashOverlay();
        } else if (this.trashOverlay && !this.trashOverlay.classList.contains('is-deleting')) {
            // pointerup 捕获先于 Blockly 的 mouseup 确认删除：延后一小段再收掉提示，
            // 让 Blockly 的 endBlockDrag 有机会把删除成功切换成收尾动画。
            if (this.trashOverlayHideTimer) clearTimeout(this.trashOverlayHideTimer);
            this.trashOverlayHideTimer = setTimeout(() => {
                this.trashOverlayHideTimer = null;
                if (this.trashOverlay && !this.trashOverlay.classList.contains('is-deleting')) {
                    this.hideTrashOverlay();
                }
            }, 80);
        }
        const ctrlClick = this.ctrlClickState;
        if (ctrlClick && this.isSamePointer(ctrlClick, event)) {
            this.ctrlClickState = null;
            const moved = ctrlClick.moved ||
                Math.abs(event.clientX - ctrlClick.startX) > MARQUEE_DRAG_THRESHOLD ||
                Math.abs(event.clientY - ctrlClick.startY) > MARQUEE_DRAG_THRESHOLD;
            if (event.type !== 'pointercancel' && !moved && ctrlClick.workspace && !ctrlClick.workspace.isDisposed) {
                const block = ctrlClick.workspace.getBlockById(ctrlClick.blockId);
                if (block && this.canSelectBlock(block) && block.workspace === ctrlClick.workspace) {
                    // 标记消费本次 Blockly Gesture 的 mouseup，避免 Ctrl+点击数值/下拉区域时同时打开字段编辑器
                    this.ctrlClickConsume = {blockId: block.id, at: Date.now()};
                    this.toggle(block);
                }
            }
        }
        const state = this.marqueeState;
        if (state && this.isSamePointer(state, event)) {
            const started = state.started;
            const bounds = started ? this.getMarqueeBounds(state, event.clientX, event.clientY) : null;
            this.marqueeState = null;
            this.clearMarqueeElement();
            this.clearMarqueeHighlights();
            this.marqueeWorkspace = null;
            if (started) {
                event.preventDefault();
                event.stopPropagation();
                const hits = this.getBlocksInClientRect(state.workspace, bounds, state.candidates);
                this.applyMarqueeSelection(state.workspace, hits, {
                    toggle: true,
                    baseSelectedIds: state.baseSelectedIds
                });
            } else if (this.isActiveOnWorkspace(state.workspace)) {
                // Ctrl + 单击空白且没有拖动，同样视为点击空白关闭选择。
                this.exit();
            }
            return;
        }
        const click = this.blankClickState;
        if (click && this.isSamePointer(click, event)) {
            this.blankClickState = null;
            if (!click.moved && this.isActiveOnWorkspace(click.workspace)) {
                this.exit();
            }
        }
    }

    handleWindowBlur () {
        this.blankClickState = null;
        this.ctrlClickState = null;
        this.ctrlClickConsume = null;
        this.clearMarquee();
        this.hideTrashOverlay();
    }

    
    createSelectItem (block) {
        const selected = this.isSelected(block);
        return {
            text: selected ? '取消选择' : '选择',
            enabled: true,
            separator: false,
            callback: () => {
                if (this.isActive() && this.workspace === block.workspace) {
                    if (this.selectedIds.has(block.id)) {
                        this.deselect(block);
                    } else {
                        this.select(block);
                    }
                } else {
                    this.enter(block);
                }
            }
        };
    }

    // 仅在多选（至少 2 个勾选积木）时提供：把已选积木整体创建为一个代码框。
    createFrameFromSelectionItem (block) {
        if (!this.isActive() || !block || this.workspace !== block.workspace ||
            !this.selectedIds.has(block.id) || this.selectedIds.size <= 1) {
            return null;
        }
        const selected = this.getSelectedBlocks();
        if (selected.length <= 1) return null;
        return {
            text: '创建代码框',
            enabled: true,
            separator: false,
            _skyMenuId: 'create-codeframe-from-selection',
            callback: () => {
                const manager = this.Blockly && this.Blockly.__skyCodeFrames;
                if (!manager || typeof manager.createFromSelection !== 'function') return;
                const frame = manager.createFromSelection(this.workspace, selected);
                if (frame && this.isActive()) this.exit();
            }
        };
    }

    // 仅在多选（至少 2 个勾选积木）且右键的积木本身处于已选状态时接管菜单操作。
    decorateBlockMenu (items, block) {
        if (!this.isActive() || !block || this.workspace !== block.workspace ||
            !this.selectedIds.has(block.id) || this.selectedIds.size <= 1) {
            return;
        }
        const roots = this.getOperationRoots();
        if (!roots.length) return;
        const canDelete = roots.some(item => item.isDeletable && item.isDeletable());
        const canMove = roots.some(item => !item.isMovable || item.isMovable());
        const totalCount = this.getAffectedBlockCount(roots);

        const visit = menuItems => {
            if (!Array.isArray(menuItems)) return;
            for (const item of menuItems) {
                if (!item) continue;
                if (Array.isArray(item._skySubmenu)) {
                    visit(item._skySubmenu);
                }
                switch (item._skyMenuId) {
                case 'native-delete':
                    item.text = `删除已选 ${totalCount} 个积木`;
                    item.enabled = canDelete;
                    item.callback = () => this.deleteSelection();
                    break;
                case 'native-duplicate':
                    item.enabled = canMove;
                    item.callback = () => this.duplicateSelection();
                    break;
                case 'export-block-svg':
                    if (typeof item.callback === 'function') {
                        item.callback = () => {
                            this.exportSelection(false).catch(error => {
                                console.error('Failed to export selected blocks as SVG:', error);
                            });
                        };
                    }
                    break;
                case 'export-block-png':
                    if (typeof item.callback === 'function') {
                        item.callback = () => {
                            this.exportSelection(true).catch(error => {
                                console.error('Failed to export selected blocks as PNG:', error);
                            });
                        };
                    }
                    break;
                case 'copy-stack':
                    item.enabled = canMove;
                    item.callback = () => this.copySelection('stack');
                    break;
                case 'copy-block':
                    item.enabled = canMove;
                    item.callback = () => this.copySelection('block');
                    break;
                case 'copy-block-svg':
                    item.enabled = roots.length > 0;
                    item.callback = () => {
                        this.copySelectionAs(false).catch(error => {
                            console.error('Failed to copy selected blocks as SVG:', error);
                        });
                    };
                    break;
                case 'copy-block-png':
                    item.enabled = roots.length > 0;
                    item.callback = () => {
                        this.copySelectionAs(true).catch(error => {
                            console.error('Failed to copy selected blocks as PNG:', error);
                        });
                    };
                    break;
                case 'cut-block':
                    item.enabled = canMove && canDelete;
                    item.callback = () => this.copySelection('cut');
                    break;
                default:
                    break;
                }
            }
        };
        visit(items);
    }

    disposeRoots (roots) {
        const Blockly = this.Blockly;
        const targets = roots.filter(block => (
            block && block.workspace === this.workspace && block.isDeletable && block.isDeletable()
        ));
        if (!targets.length) return;
        const previousGroup = Blockly.Events.getGroup();
        const ownGroup = !previousGroup;
        if (ownGroup) Blockly.Events.setGroup(true);
        try {
            for (const block of targets) {
                if (block.workspace === this.workspace && block.isDeletable()) {
                    // healStack=false：连同下方整串积木一起删除，避免留下被拆散的后续积木。
                    block.dispose(false, true);
                }
            }
        } finally {
            if (ownGroup) Blockly.Events.setGroup(false);
        }
    }

    deleteSelection () {
        if (!this.isActive()) return;
        const roots = this.getOperationRoots();
        this.disposeRoots(roots);
        this.prune();
        if (this.isActive()) this.update();
    }

    serializeBlock (block, withNext) {
        const blockXml = this.Blockly.Xml.blockToDom(block);
        if (!withNext) {
            removeDirectNextElement(blockXml);
        }
        const xy = block.getRelativeToSurfaceXY();
        const rawX = this.workspace && this.workspace.RTL ? -xy.x : xy.x;
        blockXml.setAttribute('x', String(Math.round(rawX)));
        blockXml.setAttribute('y', String(Math.round(xy.y)));
        return blockXml;
    }

    createBlocksFromEntries (entries, workspace) {
        if (!entries.length) return [];
        const Blockly = this.Blockly;
        const snap = Blockly.SNAP_RADIUS || 24;
        const existingPositions = () => {
            const positions = [];
            for (const other of workspace.getAllBlocks(false) || []) {
                if (other && !other.isShadow()) {
                    positions.push(other.getRelativeToSurfaceXY());
                }
            }
            return positions;
        };
        let offsetX = workspace.RTL ? -snap : snap;
        let offsetY = snap * 2;
        const positions = existingPositions();
        for (let attempt = 0; attempt < 80; attempt++) {
            let collide = false;
            for (const entry of entries) {
                const rawX = parseFloat(entry.getAttribute('x')) || 0;
                const rawY = parseFloat(entry.getAttribute('y')) || 0;
                const targetX = (workspace.RTL ? -rawX : rawX) + offsetX;
                const targetY = rawY + offsetY;
                for (const xy of positions) {
                    if (Math.abs(xy.x - targetX) <= 1 && Math.abs(xy.y - targetY) <= 1) {
                        collide = true;
                        break;
                    }
                }
                if (collide) break;
            }
            if (!collide) break;
            offsetX += workspace.RTL ? -snap : snap;
            offsetY += snap * 2;
        }

        const created = [];
        const previousGroup = Blockly.Events.getGroup();
        const ownGroup = !previousGroup;
        if (ownGroup) Blockly.Events.setGroup(true);
        try {
            Blockly.Events.disable();
            try {
                for (const entry of entries) {
                    const node = entry.cloneNode(true);
                    Blockly.scratchBlocksUtils.changeCopiedBlockIds(node);
                    const block = Blockly.Xml.domToBlock(node, workspace);
                    Blockly.scratchBlocksUtils.changeObscuredShadowIds(block);
                    const rawX = parseFloat(entry.getAttribute('x')) || 0;
                    const rawY = parseFloat(entry.getAttribute('y')) || 0;
                    const targetX = (workspace.RTL ? -rawX : rawX) + offsetX;
                    const targetY = rawY + offsetY;
                    block.moveBy(targetX, targetY);
                    created.push(block);
                }
            } finally {
                Blockly.Events.enable();
            }
            for (const block of created) {
                if (Blockly.Events.isEnabled() && !block.isShadow()) {
                    Blockly.Events.fire(new Blockly.Events.BlockCreate(block));
                }
            }
        } finally {
            if (ownGroup) Blockly.Events.setGroup(false);
        }
        workspace.resizeContents();
        return created;
    }

    duplicateSelection () {
        if (!this.isActive()) return;
        const roots = this.getOperationRoots().filter(block => (
            !block.isMovable || block.isMovable()
        ));
        if (!roots.length) return;
        const entries = roots.map(block => this.serializeBlock(block, true));
        this.createBlocksFromEntries(entries, this.workspace);
        this.update();
    }

    buildClipboardXml (roots, withNext = true) {
        if (!roots || !roots.length) return null;
        const wrapper = document.createElement('xml');
        wrapper.setAttribute('data-sky-multi', '1');
        for (const block of roots) {
            if (!block || !block.workspace) continue;
            try {
                wrapper.appendChild(this.serializeBlock(block, withNext));
            } catch (err) {
                console.error('Failed to serialize block for clipboard:', err);
            }
        }
        return wrapper.children.length ? wrapper : null;
    }

    rememberClipboard (wrapper, workspace) {
        if (!wrapper) return;
        this.Blockly.clipboardXml_ = wrapper;
        const source = workspace || this.workspace;
        if (source) this.Blockly.clipboardSource_ = source;
    }

    copySelection (mode) {
        if (!this.isActive()) return;
        const withNext = mode !== 'block';
        const roots = this.getOperationRoots().filter(block => {
            if (block.isMovable && !block.isMovable()) return false;
            if (mode === 'cut' && block.isDeletable && !block.isDeletable()) return false;
            return true;
        });
        if (!roots.length) return;
        const wrapper = this.buildClipboardXml(roots, withNext);
        if (!wrapper) return;
        this.rememberClipboard(wrapper, this.workspace);
        if (mode === 'cut') {
            this.disposeRoots(roots);
            this.prune();
            if (this.isActive()) this.update();
        }
    }

    patchPaste () {
        const proto = this.Blockly.WorkspaceSvg && this.Blockly.WorkspaceSvg.prototype;
        if (this.pastePatched || !proto || typeof proto.paste !== 'function' ||
            proto.paste.__skyBlockSelectionPatched) {
            return;
        }
        const oldPaste = proto.paste;
        const controller = this;
        /* eslint-disable no-invalid-this */
        const patchedPaste = function (...args) {
            const xmlBlock = args[0];
            if (xmlBlock && xmlBlock.getAttribute &&
                xmlBlock.getAttribute('data-sky-multi') === '1') {
                if (!this.rendered) return;
                if (this.currentGesture_) this.currentGesture_.cancel();
                const childNodes = Array.from(xmlBlock.children);
                const entries = childNodes
                    .filter(node => node.tagName && node.tagName.toLowerCase() === 'block')
                    .map(node => node.cloneNode(true));
                controller.createBlocksFromEntries(entries, this);
                return;
            }
            return oldPaste.apply(this, args);
        };
        /* eslint-enable no-invalid-this */
        patchedPaste.__skyBlockSelectionPatched = true;
        proto.paste = patchedPaste;
        this.pastePatched = true;
    }

    pasteFromClipboard (workspace) {
        const clipboardXml = this.Blockly.clipboardXml_;
        if (!clipboardXml || !workspace || workspace.isDisposed) return;
        workspace.paste(clipboardXml.cloneNode(true));
    }

    handleKeyDown (event) {
        if (!event || !this.isActive() || isEditableElement(event.target)) return;
        const workspace = this.workspace;
        if (!workspace || workspace.isDisposed) return;
        if (workspace.currentGesture_ && workspace.isDragging && workspace.isDragging()) return;
        const key = event.key ? event.key.toLowerCase() : '';
        const hasModifier = event.ctrlKey || event.metaKey;
        const isDeleteKey = event.key === 'Delete' || event.key === 'Backspace' ||
            event.keyCode === 46 || event.keyCode === 8;
        const consume = () => {
            event.preventDefault();
            event.stopPropagation();
            if (event.stopImmediatePropagation) event.stopImmediatePropagation();
        };
        if (isDeleteKey) {
            consume();
            this.deleteSelection();
            return;
        }
        if (!hasModifier || event.altKey) return;
        if (key === 'c') {
            consume();
            this.copySelection('stack');
            return;
        }
        if (key === 'x') {
            consume();
            this.copySelection('cut');
            return;
        }
        if (key === 'v') {
            if (!this.Blockly.clipboardXml_) return;
            consume();
            this.pasteFromClipboard(workspace);
            this.update();
        }
    }

    makeExportStyle () {
        const Blockly = this.Blockly;
        const style = document.createElementNS(SVG_NS, 'style');
        style.textContent = `
    .blocklyText {
        fill: ${Blockly.Colours.text};
        font-family: "Helvetica Neue", Helvetica, sans-serif;
        font-size: 12pt;
        font-weight: 500;
    }
    .blocklyNonEditableText>text, .blocklyEditableText>text {
        fill: ${Blockly.Colours.textFieldText};
    }
    .blocklyDropdownText {
        fill: ${Blockly.Colours.text} !important;
    }
    `;
        for (const userstyle of document.querySelectorAll(
            ".scratch-addons-style[data-addons*='editor-theme3']"
        )) {
            if (userstyle.disabled) continue;
            style.textContent += userstyle.textContent;
        }
        return style;
    }

    copyEditorThemeVars (svg) {
        for (const property of document.documentElement.style) {
            if (property.startsWith('--editorTheme3-')) {
                svg.style.setProperty(property, document.documentElement.style.getPropertyValue(property));
            }
        }
    }

    createExportSvg (isPng, rootsOverride) {
        const roots = (Array.isArray(rootsOverride) ? rootsOverride.filter(Boolean) : this.getOperationRoots());
        if (!roots.length) return null;
        const entries = [];
        let minX = Infinity;
        let minY = Infinity;
        for (const block of roots) {
            const svgRoot = block.getSvgRoot && block.getSvgRoot();
            if (!svgRoot) continue;
            const xy = block.getRelativeToSurfaceXY();
            minX = Math.min(minX, xy.x);
            minY = Math.min(minY, xy.y);
            entries.push({block, svgRoot, x: xy.x, y: xy.y});
        }
        if (!entries.length) return null;

        const svg = document.createElementNS(SVG_NS, 'svg');
        svg.setAttribute('xmlns', SVG_NS);
        svg.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
        svg.setAttribute('version', '1.1');
        this.copyEditorThemeVars(svg);
        svg.appendChild(this.makeExportStyle());

        const group = document.createElementNS(SVG_NS, 'g');
        for (const entry of entries) {
            const clone = entry.svgRoot.cloneNode(true);
            if (clone.classList) clone.classList.remove('blocklySelected');
            for (const selectedNode of clone.querySelectorAll('.blocklySelected')) {
                selectedNode.classList.remove('blocklySelected');
            }
            for (const decor of clone.querySelectorAll(
                '.sky-block-select-outline, .sky-block-select-box'
            )) {
                if (decor.parentNode) decor.parentNode.removeChild(decor);
            }
            if (clone.style) clone.style.display = '';
            const tx = entry.x - minX + EXPORT_PADDING;
            const ty = entry.y - minY + EXPORT_PADDING;
            clone.setAttribute('transform', `translate(${tx},${ty})`);
            group.appendChild(clone);
        }
        svg.appendChild(group);

        // 用浏览器真实渲染边界计算 bbox，确保特殊帽子积木/猫耳不被裁切。
        svg.style.cssText = 'position:fixed;left:-10000px;top:0;visibility:hidden;pointer-events:none;';
        document.body.appendChild(svg);
        let bbox;
        try {
            bbox = group.getBBox();
        } catch (err) {
            bbox = {x: 0, y: 0, width: 1, height: 1};
        }
        document.body.removeChild(svg);
        svg.style.cssText = '';

        const pad = EXPORT_PADDING;
        const viewX = bbox.x - pad;
        const viewY = bbox.y - pad;
        const viewW = Math.max(1, bbox.width + (pad * 2));
        const viewH = Math.max(1, bbox.height + (pad * 2));
        const scale = isPng ? Math.min(2, 8192 / Math.max(viewW, viewH)) : 1;
        const pixelScale = Math.max(0.25, scale);
        const outputW = Math.max(1, Math.round(viewW * pixelScale));
        const outputH = Math.max(1, Math.round(viewH * pixelScale));
        svg.setAttribute('width', String(outputW));
        svg.setAttribute('height', String(outputH));
        svg.setAttribute('viewBox', `${viewX} ${viewY} ${viewW} ${viewH}`);
        return {svg, width: outputW, height: outputH};
    }

    async inlineExternalImages (svg) {
        const images = Array.from(svg.querySelectorAll('image'));
        await Promise.all(images.map(async item => {
            const href = item.getAttribute('xlink:href') || item.getAttribute('href');
            if (!href || href.startsWith('data:')) return;
            try {
                const blob = await (await fetch(href)).blob();
                const reader = new FileReader();
                const dataUri = await new Promise((resolve, reject) => {
                    reader.addEventListener('load', () => resolve(reader.result));
                    reader.addEventListener('error', () => reject(reader.error));
                    reader.readAsDataURL(blob);
                });
                item.setAttribute('xlink:href', dataUri);
                item.setAttribute('href', dataUri);
            } catch (err) {
                console.error('Failed to inline image in block export:', err);
            }
        }));
    }

    downloadBlob (filename, blob) {
        const url = window.URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        window.setTimeout(() => window.URL.revokeObjectURL(url), 1000);
    }

    showToast (message, duration = 1800) {
        if (!message || typeof document === 'undefined') return;
        if (this.toastEl && this.toastEl.parentNode) {
            this.toastEl.parentNode.removeChild(this.toastEl);
        }
        if (this.toastTimer) {
            clearTimeout(this.toastTimer);
            this.toastTimer = null;
        }
        // 统一清理其它控制器遗留的提示，避免两层提示叠在一起。
        document.querySelectorAll('.sky-codeframe-toast').forEach(el => {
            if (el.parentNode) el.parentNode.removeChild(el);
        });
        const toast = document.createElement('div');
        toast.className = 'sky-codeframe-toast';
        toast.setAttribute('role', 'status');
        toast.setAttribute('aria-live', 'polite');
        toast.textContent = message;
        document.body.appendChild(toast);
        this.toastEl = toast;
        const timeout = duration > 0 ? duration : 1800;
        this.toastTimer = window.setTimeout(() => {
            if (toast.parentNode) toast.parentNode.removeChild(toast);
            if (this.toastEl === toast) this.toastEl = null;
            this.toastTimer = null;
        }, timeout);
    }

    async copyTextToClipboard (text) {
        try {
            if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
                await navigator.clipboard.writeText(text);
                return true;
            }
        } catch (err) {
            // 继续尝试 execCommand 兜底
        }
        try {
            const textarea = document.createElement('textarea');
            textarea.value = text;
            textarea.setAttribute('readonly', '');
            textarea.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
            document.body.appendChild(textarea);
            textarea.select();
            const ok = document.execCommand('copy');
            document.body.removeChild(textarea);
            return Boolean(ok);
        } catch (err) {
            return false;
        }
    }

    async copyPngBlob (blob) {
        if (!blob) return false;
        if (!navigator.clipboard || typeof navigator.clipboard.write !== 'function' ||
            typeof ClipboardItem === 'undefined') {
            return false;
        }
        try {
            // eslint-disable-next-line no-undef
            await navigator.clipboard.write([new ClipboardItem({'image/png': blob})]);
            return true;
        } catch (err) {
            console.error('Failed to copy PNG to clipboard:', err);
            return false;
        }
    }

    async svgToPngBlob (serialized, width, height) {
        const img = new Image();
        await new Promise((resolve, reject) => {
            img.onload = resolve;
            img.onerror = () => reject(new Error('Failed to load SVG for PNG rasterization'));
            img.src = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(serialized)))}`;
        });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(width));
        canvas.height = Math.max(1, Math.round(height));
        const context = canvas.getContext('2d');
        context.drawImage(img, 0, 0, canvas.width, canvas.height);
        return await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    }

    async prepareExport (isPng, rootsOverride) {
        const result = this.createExportSvg(isPng, rootsOverride);
        if (!result) return null;
        const {svg, width, height} = result;
        svg.querySelectorAll('text').forEach(text => {
            if (text.innerHTML) text.innerHTML = text.innerHTML.replace(/&nbsp;/g, ' ');
        });
        await this.inlineExternalImages(svg);
        return {
            serialized: new XMLSerializer().serializeToString(svg),
            width,
            height
        };
    }

    async exportRoots (roots, isPng) {
        const prepared = await this.prepareExport(isPng, roots);
        if (!prepared) return;
        const timestamp = Date.now();
        if (!isPng) {
            this.downloadBlob(
                `blocks_${timestamp}.svg`,
                new Blob([prepared.serialized], {type: 'image/svg+xml;charset=utf-8'})
            );
            return;
        }
        const blob = await this.svgToPngBlob(prepared.serialized, prepared.width, prepared.height);
        if (blob) this.downloadBlob(`blocks_${timestamp}.png`, blob);
    }

    async exportSelection (isPng) {
        await this.exportRoots(this.getOperationRoots(), isPng);
    }

    async copyRootsAs (roots, isPng) {
        const list = (roots || []).filter(block => block && block.workspace);
        if (!list.length) {
            this.showToast('没有可复制的积木');
            return false;
        }
        const sourceWorkspace = list[0].workspace || this.workspace;
        // 在异步导出前同步快照内部剪贴板：复制为 SVG / PNG 成功后，
        // 编辑器内 Ctrl+V 仍能像普通复制一样粘贴这些积木。
        const clipboardXml = this.buildClipboardXml(list, true);
        let prepared = null;
        try {
            prepared = await this.prepareExport(isPng, list);
        } catch (err) {
            console.error('Failed to prepare blocks export:', err);
        }
        if (!prepared) {
            if (!isPng) this.showToast('复制 SVG 失败');
            return false;
        }
        if (!isPng) {
            const ok = await this.copyTextToClipboard(prepared.serialized);
            if (ok) this.rememberClipboard(clipboardXml, sourceWorkspace);
            this.showToast(ok ? '已复制 SVG' : '复制 SVG 失败');
            return ok;
        }
        let blob = null;
        try {
            blob = await this.svgToPngBlob(prepared.serialized, prepared.width, prepared.height);
        } catch (err) {
            console.error('Failed to rasterize blocks as PNG:', err);
        }
        const ok = await this.copyPngBlob(blob);
        if (ok) this.rememberClipboard(clipboardXml, sourceWorkspace);
        return ok;
    }

    async copySelectionAs (isPng) {
        return this.copyRootsAs(this.getOperationRoots(), isPng);
    }

    async copyBlockAs (block, isPng) {
        if (!block) return false;
        return this.copyRootsAs([block], isPng);
    }

    async copyWorkspaceAs (workspace, isPng) {
        let roots = [];
        if (workspace && typeof workspace.getTopBlocks === 'function') {
            roots = (workspace.getTopBlocks(false) || []).filter(block => (
                block && !block.isInFlyout && !(block.isInsertionMarker && block.isInsertionMarker())
            ));
        }
        return this.copyRootsAs(roots, isPng);
    }
}

export const installBlockSelection = ScratchBlocks => {
    if (!ScratchBlocks) return null;
    if (ScratchBlocks.__skyBlockSelection) return ScratchBlocks.__skyBlockSelection;
    const controller = new BlockSelectionController(ScratchBlocks);
    ScratchBlocks.__skyBlockSelection = controller;
    return controller;
};

export default installBlockSelection;
