/**
 * R138: runtime integration of Gandi advanced comments into SKYEditor.
 *
 * scratch-blocks is loaded from a prebuilt bundle, so instead of editing the
 * generated file we install the same hooks Gandi 3.0 adds to its scratch-blocks
 * fork (Blockly.CommentContent) on the live prototypes here.
 */
import {summarise} from './content';
import {createCommentBody} from './comment-body';
import {blockToGandiDsl, printBlockDsl} from './dsl-printer';
import './comments.css';

const installWorkspaceCommentPatches = (Blockly, ctx) => {
    const WorkspaceCommentSvg = Blockly.WorkspaceCommentSvg;
    const WorkspaceComment = Blockly.WorkspaceComment;
    if (!WorkspaceCommentSvg || !WorkspaceComment) return;

    const proto = WorkspaceCommentSvg.prototype;
    const original = {
        createEditor_: proto.createEditor_,
        render: proto.render,
        setText: proto.setText,
        disposeInternal_: proto.disposeInternal_,
        resizeComment_: proto.resizeComment_,
        setFocus: proto.setFocus,
        blurFocus: proto.blurFocus,
        getLabelText: WorkspaceComment.prototype.getLabelText
    };

    proto.createEditor_ = function() {
        const custom = Blockly.CommentContent && Blockly.CommentContent.render;
        if (!custom) {
            return original.createEditor_.call(this);
        }
        this.foreignObject_ = Blockly.utils.createSvgElement('foreignObject', {
            x: WorkspaceCommentSvg.BORDER_WIDTH,
            y: WorkspaceCommentSvg.BORDER_WIDTH + WorkspaceCommentSvg.TOP_BAR_HEIGHT,
            'class': 'scratchCommentForeignObject'
        }, null);
        const body = document.createElementNS(Blockly.HTML_NS, 'body');
        body.setAttribute('xmlns', Blockly.HTML_NS);
        body.className = 'blocklyMinimalBody scratchCommentBody';
        this.customContent_ = custom(this, body) || null;
        this.textarea_ = null;
        this.foreignObject_.appendChild(body);
        this.labelText_ = this.getLabelText();
        return this.foreignObject_;
    };

    proto.render = function() {
        if (this.rendered_) return;
        const size = this.getHeightWidth();
        this.commentEditor_ = this.createEditor_();
        this.svgGroup_.appendChild(this.commentEditor_);
        this.createCommentTopBar_();
        this.addResizeDom_();

        if (this.isMinimized()) {
            this.minimizeArrow_.setAttributeNS('http://www.w3.org/1999/xlink',
                'xlink:href', Blockly.mainWorkspace.options.pathToMedia + 'comment-arrow-up.svg');
            this.commentEditor_.setAttribute('display', 'none');
            this.resizeGroup_.setAttribute('display', 'none');
        } else {
            this.minimizeArrow_.setAttributeNS('http://www.w3.org/1999/xlink',
                'xlink:href', Blockly.mainWorkspace.options.pathToMedia + 'comment-arrow-down.svg');
            this.topBarLabel_.setAttribute('display', 'none');
        }

        this.setSize(size.width, size.height);

        if (this.textarea_) {
            this.textarea_.value = this.content_;
        } else if (this.customContent_ && this.customContent_.setText) {
            this.customContent_.setText(this.content_);
        }

        this.rendered_ = true;

        if (this.resizeGroup_) {
            Blockly.bindEventWithChecks_(this.resizeGroup_, 'mousedown', this, this.resizeMouseDown_);
            Blockly.bindEventWithChecks_(this.resizeGroup_, 'mouseup', this, this.resizeMouseUp_);
        }
        Blockly.bindEventWithChecks_(this.minimizeArrow_, 'mousedown', this, this.minimizeArrowMouseDown_, true);
        Blockly.bindEventWithChecks_(this.minimizeArrow_, 'mouseout', this, this.minimizeArrowMouseOut_, true);
        Blockly.bindEventWithChecks_(this.minimizeArrow_, 'mouseup', this, this.minimizeArrowMouseUp_, true);
        Blockly.bindEventWithChecks_(this.deleteIcon_, 'mousedown', this, this.deleteMouseDown_, true);
        Blockly.bindEventWithChecks_(this.deleteIcon_, 'mouseout', this, this.deleteMouseOut_, true);
        Blockly.bindEventWithChecks_(this.deleteIcon_, 'mouseup', this, this.deleteMouseUp_, true);
    };

    proto.setText = function(text) {
        original.setText.call(this, text);
        if (!this.textarea_ && this.customContent_ && this.customContent_.setText) {
            this.customContent_.setText(text);
        }
    };

    proto.resizeComment_ = function() {
        const doubleBorderWidth = 2 * WorkspaceCommentSvg.BORDER_WIDTH;
        const topOffset = WorkspaceCommentSvg.TOP_BAR_HEIGHT;
        const textOffset = WorkspaceCommentSvg.TEXTAREA_OFFSET * 2;
        if (this.foreignObject_) {
            this.foreignObject_.setAttribute('width', this.width_ - doubleBorderWidth);
            this.foreignObject_.setAttribute('height', this.height_ - doubleBorderWidth - topOffset);
            if (this.RTL) this.foreignObject_.setAttribute('x', -this.width_);
        }
        if (this.textarea_) {
            this.textarea_.style.width = (this.width_ - textOffset) + 'px';
            this.textarea_.style.height = (this.height_ - doubleBorderWidth - textOffset - topOffset) + 'px';
        }
    };

    proto.disposeInternal_ = function() {
        if (this.customContent_ && this.customContent_.dispose) {
            try { this.customContent_.dispose(); } catch (e) { /* ignore */ }
        }
        this.customContent_ = null;
        original.disposeInternal_.call(this);
    };

    proto.setFocus = function() {
        const comment = this;
        this.focused_ = true;
        if (comment.textarea_) comment.textarea_.focus();
        else if (comment.customContent_ && comment.customContent_.focus) comment.customContent_.focus();
        setTimeout(function() {
            if (!comment.svgHandleTarget_) return;
            comment.addFocus();
            Blockly.utils.addClass(comment.svgHandleTarget_, 'scratchCommentHandleTargetFocused');
        }, 0);
    };

    proto.blurFocus = function() {
        const comment = this;
        this.focused_ = false;
        if (comment.textarea_) comment.textarea_.blur();
        else if (comment.customContent_ && comment.customContent_.blur) comment.customContent_.blur();
        setTimeout(function() {
            if (comment.svgHandleTarget_) {
                comment.removeFocus();
                Blockly.utils.removeClass(comment.svgHandleTarget_, 'scratchCommentHandleTargetFocused');
            }
        }, 0);
    };

    WorkspaceComment.prototype.getLabelText = function() {
        if (Blockly.CommentContent && Blockly.CommentContent.summarise) {
            return Blockly.CommentContent.summarise(this.content_ ?? '');
        }
        return original.getLabelText.call(this);
    };
};

const installBlockCommentPatches = (Blockly, ctx) => {
    const BlockComment = Blockly.ScratchBlockComment;
    if (!BlockComment) return;
    const proto = BlockComment.prototype;
    const original = {
        createEditor_: proto.createEditor_,
        resizeBubble_: proto.resizeBubble_,
        setVisible: proto.setVisible,
        setText: proto.setText,
        getLabelText: proto.getLabelText,
        focus: proto.focus
    };

    proto.createEditor_ = function() {
        const custom = Blockly.CommentContent && Blockly.CommentContent.render;
        if (!custom) return original.createEditor_.call(this);
        this.foreignObject_ = Blockly.utils.createSvgElement('foreignObject', {
            x: Blockly.ScratchBubble.BORDER_WIDTH,
            y: Blockly.ScratchBubble.BORDER_WIDTH + Blockly.ScratchBubble.TOP_BAR_HEIGHT,
            'class': 'scratchCommentForeignObject'
        }, null);
        const body = document.createElementNS(Blockly.HTML_NS, 'body');
        body.setAttribute('xmlns', Blockly.HTML_NS);
        body.className = 'blocklyMinimalBody scratchCommentBody';
        this.customContent_ = custom(this, body) || null;
        this.textarea_ = null;
        this.foreignObject_.appendChild(body);
        this.label_ = this.getLabelText();
        return {commentEditor: this.foreignObject_, labelText: this.label_};
    };

    proto.resizeBubble_ = function() {
        if (this.isVisible() && !this.isMinimized_) {
            const size = this.bubble_.getBubbleSize();
            const doubleBorderWidth = 2 * Blockly.ScratchBubble.BORDER_WIDTH;
            const textOffset = BlockComment.TEXTAREA_OFFSET * 2;
            if (this.foreignObject_) {
                this.foreignObject_.setAttribute('width', size.width - doubleBorderWidth);
                this.foreignObject_.setAttribute('height', size.height - doubleBorderWidth -
                    Blockly.ScratchBubble.TOP_BAR_HEIGHT);
            }
            if (this.textarea_) {
                this.textarea_.style.width = (size.width - textOffset) + 'px';
                this.textarea_.style.height = (size.height - doubleBorderWidth -
                    Blockly.ScratchBubble.TOP_BAR_HEIGHT - textOffset) + 'px';
            }
            this.width_ = size.width;
            this.height_ = size.height;
        }
    };

    proto.setVisible = function(visible) {
        if (visible === this.isVisible()) return;
        if (!visible && this.customContent_) {
            try { this.customContent_.dispose(); } catch (e) { /* ignore */ }
            this.customContent_ = null;
        }
        return original.setVisible.call(this, visible);
    };

    proto.setText = function(text) {
        original.setText.call(this, text);
        if (!this.textarea_ && this.customContent_ && this.customContent_.setText) {
            this.customContent_.setText(text);
        }
    };

    proto.getLabelText = function() {
        if (Blockly.CommentContent && Blockly.CommentContent.summarise) {
            return Blockly.CommentContent.summarise(this.text_ ?? '');
        }
        return original.getLabelText.call(this);
    };

    proto.focus = function() {
        if (this.textarea_) this.textarea_.focus();
        else if (this.customContent_ && this.customContent_.focus) this.customContent_.focus();
    };
};

/** Build variable maps for the editing target so previews can show variables. */
const buildDslOptions = (Blockly, vm) => {
    const vars = {};
    try {
        const ws = Blockly.getMainWorkspace?.();
        const runtime = vm?.runtime;
        if (!runtime) return {variables: vars};
        const target = (ws?.documentId && runtime.getTargetById?.(ws.documentId)) ||
            vm.editingTarget || runtime.getEditingTarget?.();
        const stage = runtime.getStageForTarget?.(target) || runtime.getTargetForStage?.();
        for (const owner of [stage, target]) {
            if (!owner || !owner.variables) continue;
            for (const variable of Object.values(owner.variables)) {
                if (variable && (variable.type === '' || variable.type === 'list')) {
                    vars[String(variable.name)] = String(variable.id);
                }
            }
        }
    } catch (e) { /* ignore */ }
    return {variables: vars};
};

export const installGandiComments = (Blockly, vm) => {
    if (!Blockly || Blockly.__skyGandiCommentsInstalled) return;
    Blockly.__skyGandiCommentsInstalled = true;

    const ctx = {
        Blockly,
        vm,
        notify: message => {
            try {
                // SKYEditor's toast helper (if present) is preferred; fall back to a console note.
                if (typeof window !== 'undefined' && typeof window.skyToast === 'function') {
                    window.skyToast(message);
                } else {
                    console.info('[SKYEditor]', message);
                }
            } catch (e) { /* ignore */ }
        },
        dslOptions: () => buildDslOptions(Blockly, vm)
    };

    // CommentBody instances currently mounted (body element -> handle).
    const records = new Map();
    const liveRecords = () => {
        for (const [bodyEl, rec] of records) {
            if (!bodyEl.isConnected) records.delete(bodyEl);
        }
        return Array.from(records.values());
    };
    const hostForPoint = (x, y) => {
        try {
            const stack = document.elementsFromPoint ? document.elementsFromPoint(x, y) : [];
            for (const el of stack) {
                const host = el.closest && el.closest('.scratchCommentForeignObject');
                if (host) return host;
            }
        } catch (e) { /* ignore */ }
        const hit = document.elementFromPoint?.(x, y);
        return hit?.closest?.('.scratchCommentForeignObject') || null;
    };
    const recordForHost = host => {
        if (!host) return null;
        for (const rec of liveRecords()) {
            if (host.contains(rec.body) || rec.body.contains(host)) return rec;
        }
        return null;
    };
    const clearHoverAll = () => {
        for (const rec of liveRecords()) rec.handle.clearHover?.();
    };

    const render = (comment, body) => {
        comment.__skyCommentCtx = ctx;
        const handle = createCommentBody(comment, body, ctx);
        comment.__skyCommentHandle = handle;
        records.set(body, {comment, body, handle});
        return handle;
    };

    Blockly.CommentContent = {
        summarise,
        render,
        hover(x, y) {
            if (!(x >= 0) || !(y >= 0)) {
                clearHoverAll();
                return;
            }
            const rec = recordForHost(hostForPoint(x, y));
            for (const other of liveRecords()) {
                if (other === rec) other.handle.hoverAt?.(x, y);
                else other.handle.clearHover?.();
            }
        },
        acceptBlock(host, block, x, y) {
            const rec = recordForHost(host);
            if (!rec) return false;
            let dsl = null;
            try {
                dsl = blockToGandiDsl(block, Blockly, ctx.dslOptions());
            } catch (e) {
                dsl = null;
            }
            if (!dsl) {
                ctx.notify('这段积木暂时无法转换成注释里的 Gandi 积木');
                return false;
            }
            const replaceAt = rec.handle.snippetIndexAt ? rec.handle.snippetIndexAt(x, y) : -1;
            rec.handle.acceptDsl(dsl, replaceAt);
            return true;
        }
    };

    // scratch-blocks' stock BlockDragger has no CommentContent hooks, so patch
    // endBlockDrag to hand the dragged stack to a comment and bounce it back.
    const installDraggerPatches = () => {
        const Dragger = Blockly.BlockDragger;
        if (!Dragger || !Dragger.prototype || !Dragger.prototype.endBlockDrag ||
            Dragger.prototype.__skyGandiCommentDragger) return;
        const originalEnd = Dragger.prototype.endBlockDrag;
        Dragger.prototype.endBlockDrag = function(e, delta) {
            clearHoverAll();
            if (e && typeof e.clientX === 'number' && this.draggingBlock_ &&
                Blockly.CommentContent && Blockly.CommentContent.acceptBlock) {
                const host = hostForPoint(e.clientX, e.clientY);
                if (host) {
                    let accepted = false;
                    try {
                        accepted = Blockly.CommentContent.acceptBlock(host, this.draggingBlock_,
                            e.clientX, e.clientY);
                    } catch (err) {
                        accepted = false;
                        console.warn('[SKYEditor] 拖动积木到注释失败', err);
                    }
                    if (accepted) {
                        const fromFlyout = !!(this.draggingBlock_ &&
                            this.draggingBlock_.__skyGandiFromFlyout);
                        try {
                            this.dragIconData_ = [];
                            this.draggingBlock_.moveOffDragSurface_?.(this.startXY_);
                            this.draggingBlock_.setDragging?.(false);
                            this.draggingBlock_.setMouseThroughStyle?.(false);
                            Blockly.BlockAnimations?.disconnectUiStop?.();
                            this.draggedConnectionManager_?.dispose?.();
                            if (typeof this.fireEndDragEvent_ === 'function') this.fireEndDragEvent_(false);
                            this.workspace_?.setResizesEnabled?.(true);
                            const toolbox = this.workspace_?.getToolbox?.();
                            if (toolbox?.removeStyle) {
                                toolbox.removeStyle(this.draggingBlock_.isDeletable?.() ?
                                    'blocklyToolboxDelete' : 'blocklyToolboxGrab');
                            }
                            // A block dragged out of the toolbox/flyout was freshly
                            // created in the main workspace. Once its content has been
                            // copied into the comment, remove that copy so the drag
                            // behaves as "move into comment" instead of leaving a
                            // stray block next to the palette.
                            if (fromFlyout) {
                                this.draggingBlock_.dispose(false, false);
                            }
                            Blockly.Events?.setGroup?.(false);
                        } catch (err) {
                            console.warn('[SKYEditor] 取消积木拖动失败', err);
                        }
                        return;
                    }
                }
            }
            return originalEnd.call(this, e, delta);
        };
        Dragger.prototype.__skyGandiCommentDragger = true;
    };
    // Mark blocks freshly created by dragging out of the toolbox flyout, so
    // the comment-drop handler can dispose that copy instead of leaving it in
    // the workspace.
    const installFlyoutPatches = () => {
        const Flyout = Blockly.Flyout;
        if (!Flyout || !Flyout.prototype ||
            typeof Flyout.prototype.createBlock !== 'function' ||
            Flyout.prototype.__skyGandiCommentFlyout) return;
        const originalCreateBlock = Flyout.prototype.createBlock;
        Flyout.prototype.createBlock = function(originalBlock) {
            const created = originalCreateBlock.call(this, originalBlock);
            if (created) created.__skyGandiFromFlyout = true;
            return created;
        };
        Flyout.prototype.__skyGandiCommentFlyout = true;
    };
    installFlyoutPatches();
    installDraggerPatches();

    // While a block is being dragged, light up the comment (and the snippet
    // under the pointer) so the user can see what releasing will do.
    if (typeof window !== 'undefined' && !window.__skyGandiCommentHover) {
        window.__skyGandiCommentHover = true;
        const onPointerMove = e => {
            if (!e.buttons) return;
            if (!document.querySelector('.blocklyDragging')) return;
            Blockly.CommentContent?.hover?.(e.clientX, e.clientY);
        };
        const onPointerUp = () => {
            setTimeout(() => Blockly.CommentContent?.hover?.(-1, -1), 0);
        };
        window.addEventListener('pointermove', onPointerMove, true);
        window.addEventListener('pointerup', onPointerUp, true);
        window.addEventListener('pointercancel', onPointerUp, true);
    }

    installWorkspaceCommentPatches(Blockly, ctx);
    installBlockCommentPatches(Blockly, ctx);

    // Expose helpers for SKYEditor code/tests.
    Blockly.skyGandiComments = {
        ctx,
        summarise,
        printBlock: block => blockToGandiDsl(block, Blockly, ctx.dslOptions()),
        printBlockDsl,
        refreshTheme: () => {
            for (const rec of liveRecords()) {
                try { rec.handle.refreshTheme?.(); } catch (e) { /* ignore */ }
            }
        }
    };
};