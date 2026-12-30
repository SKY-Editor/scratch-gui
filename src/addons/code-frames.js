/* eslint-disable no-console */
/**
 * Gandi3 代码框兼容（R50）
 *
 * 在 SKYEditor 的 Blockly 工作区上叠加一层 SVG/DOM 控制器，不修改 scratch-blocks 核心：
 * - 导入 Gandi3 作品时渲染 target.frames，并把归属的顶层积木脚本画在框内；
 * - 支持创建、选中、拖动整框（连同内部脚本）、缩放、折叠、贴合内容、改名、颜色、锁定、复制、删除；
 * - 改动写回 target.frames；若原作品带 gandi.codeFiles，同步更新 assign，保存时随 sb3 写回。
 */

const SVG_NS = 'http://www.w3.org/2000/svg';
const DEFAULT_TITLE = '代码框';
// 与 Gandi3 Blockly.Frame.DEFAULT_COLOR 一致，格式为 "r, g, b"。
const DEFAULT_COLOR = '45, 140, 255';
// 与 Gandi3 Blockly.ColorSelector.colors 一致的九种预设颜色。
const FRAME_COLORS = [
    '57, 198, 108',
    '45, 140, 255',
    '255, 199, 0',
    '250, 89, 76',
    '111, 86, 249',
    '64, 242, 199',
    '49, 181, 255',
    '238, 70, 211',
    '234, 105, 47'
];
const COLOR_NAMES = ['绿', '蓝', '黄', '红', '紫', '青', '天蓝', '粉紫', '橙'];
const HEADER_H = 28; // 屏幕像素（反向缩放，不随工作区缩放变化）
const COLLAPSED_H = 36;
const MIN_FRAME_SIZE = 20;
const HANDLE_SIZE = 8;
const DRAG_THRESHOLD = 3;
const AUTO_PAD = 24;
// 与 Gandi3 Blockly.Frame.CONTENT_PADDING 一致：贴合内容时框四周保留的余量（工作区单位）。
const FIT_PADDING = 32;
const FOCUS_BORDER_COLOR = '#4083fb';
// 代码框「整理积木」：沿用 Gandi3 Blockly.Frame.cleanUp 的间距（工作区单位）。
const ARRANGE_PADDING = 50;
const ARRANGE_GAP_Y = 72;
const ARRANGE_GAP_X = 96;
// 工作区右键「整理积木」：同一列判定容差与列间距。
const CLEANUP_COLUMN_TOLERANCE = 256;
const CLEANUP_GAP_Y = 72;
const CLEANUP_GAP_X = 96;
const HISTORY_EVENT_TYPE = 'skyCodeFrameChange';

const normalizeColor = value => {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    if (!trimmed) return null;
    const rgbMatch = trimmed.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/i);
    if (rgbMatch) {
        const rgb = [Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3])];
        if (rgb.every(n => n >= 0 && n <= 255)) return rgb.join(', ');
        return null;
    }
    const hexMatch = trimmed.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (hexMatch) {
        let hex = hexMatch[1];
        if (hex.length === 3) {
            hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
        }
        const r = parseInt(hex.slice(0, 2), 16);
        const g = parseInt(hex.slice(2, 4), 16);
        const b = parseInt(hex.slice(4, 6), 16);
        return `${r}, ${g}, ${b}`;
    }
    const parts = trimmed.split(',').map(part => Number(part.trim()));
    if (parts.length === 3 && parts.every(n => Number.isFinite(n) && n >= 0 && n <= 255)) {
        return parts.map(n => Math.round(n)).join(', ');
    }
    return null;
};

const colorToRgb = color => {
    const normalized = normalizeColor(color) || DEFAULT_COLOR;
    const parts = normalized.split(',').map(n => Number(n.trim()));
    return {r: parts[0], g: parts[1], b: parts[2], triple: normalized};
};

const rgbTripleToHex = triple => {
    const {r, g, b} = colorToRgb(triple);
    const toHex = n => n.toString(16).padStart(2, '0');
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
};

const clampNumber = (value, min, max) => Math.min(max, Math.max(min, value));

const rgbToHsv = ({r, g, b}) => {
    const red = r / 255;
    const green = g / 255;
    const blue = b / 255;
    const max = Math.max(red, green, blue);
    const min = Math.min(red, green, blue);
    const delta = max - min;
    let hue = 0;
    if (delta) {
        if (max === red) hue = ((green - blue) / delta) % 6;
        else if (max === green) hue = (blue - red) / delta + 2;
        else hue = (red - green) / delta + 4;
        hue *= 60;
        if (hue < 0) hue += 360;
    }
    return {
        h: hue,
        s: max === 0 ? 0 : delta / max,
        v: max
    };
};

const hsvToRgb = (hue, saturation, value) => {
    const h = ((hue % 360) + 360) % 360;
    const c = value * saturation;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = value - c;
    let red = 0;
    let green = 0;
    let blue = 0;
    if (h < 60) {
        red = c; green = x; blue = 0;
    } else if (h < 120) {
        red = x; green = c; blue = 0;
    } else if (h < 180) {
        red = 0; green = c; blue = x;
    } else if (h < 240) {
        red = 0; green = x; blue = c;
    } else if (h < 300) {
        red = x; green = 0; blue = c;
    } else {
        red = c; green = 0; blue = x;
    }
    return {
        r: Math.round((red + m) * 255),
        g: Math.round((green + m) * 255),
        b: Math.round((blue + m) * 255)
    };
};

const rgbToHex = ({r, g, b}) => {
    const toHex = n => clampNumber(Math.round(n), 0, 255).toString(16).padStart(2, '0');
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
};

const truncateTitle = (title, maxWidthPx, fontPx) => {
    const text = typeof title === 'string' ? title : '';
    if (!text) return '';
    if (!(maxWidthPx > 0)) return '';
    const measure = char => {
        if (char === ' ') return fontPx * 0.32;
        if (char.charCodeAt(0) > 255) return fontPx;
        if (/[A-Z0-9]/.test(char)) return fontPx * 0.64;
        return fontPx * 0.56;
    };
    let width = 0;
    let result = '';
    for (const char of Array.from(text)) {
        const charWidth = measure(char);
        if (width + charWidth > maxWidthPx) {
            let cut = '';
            let cutWidth = 0;
            const ellipsisWidth = fontPx;
            for (const cutChar of Array.from(result)) {
                const w = measure(cutChar);
                if (cutWidth + w > maxWidthPx - ellipsisWidth) break;
                cut += cutChar;
                cutWidth += w;
            }
            return `${cut}…`;
        }
        result += char;
        width += charWidth;
    }
    return result;
};

const makeFrameId = existing => {
    const nextId = () => `skyframe_${Date.now().toString(36)}_${Math.random().toString(36)
        .slice(2, 8)}`;
    const isTaken = id => Boolean(existing && existing[id]);
    let id = nextId();
    for (let attempt = 0; isTaken(id) && attempt < 20; attempt++) {
        id = nextId();
    }
    return id;
};

const normalizeFrame = (raw, fallbackId) => {
    const source = raw && typeof raw === 'object' ? raw : {};
    const id = typeof source.id === 'string' && source.id ? source.id : fallbackId;
    const x = Number(source.x);
    const y = Number(source.y);
    const width = Number(source.width);
    const height = Number(source.height);
    return {
        id,
        title: typeof source.title === 'string' ? source.title : DEFAULT_TITLE,
        color: normalizeColor(source.color) || DEFAULT_COLOR,
        locked: Boolean(source.locked),
        collapsed: Boolean(source.collapsed),
        blocks: Array.isArray(source.blocks) ?
            source.blocks.filter(blockId => typeof blockId === 'string' && blockId) : [],
        x: Number.isFinite(x) ? x : 0,
        y: Number.isFinite(y) ? y : 0,
        width: Number.isFinite(width) && width >= MIN_FRAME_SIZE ? width : 320,
        height: Number.isFinite(height) && height >= MIN_FRAME_SIZE ? height : 200
    };
};

const createSvgElement = (tag, attrs) => {
    const el = document.createElementNS(SVG_NS, tag);
    if (attrs) {
        for (const key of Object.keys(attrs)) {
            if (typeof attrs[key] === 'undefined' || attrs[key] === null) continue;
            el.setAttribute(key, String(attrs[key]));
        }
    }
    return el;
};

const findFrameElement = target => {
    let node = target;
    while (node) {
        if (node.classList && node.classList.contains('sky-codeframe')) return node;
        node = node.parentNode;
    }
    return null;
};

const removeAssignments = (target, ids) => {
    const codeFiles = target && target.gandi && target.gandi.codeFiles;
    if (!codeFiles || !codeFiles.assign || typeof codeFiles.assign !== 'object') return;
    for (const id of ids) {
        if (!id) continue;
        delete codeFiles.assign[id];
    }
};

const cloneFrameData = frame => {
    if (!frame || typeof frame !== 'object') return null;
    const copy = Object.assign({}, frame);
    copy.blocks = Array.isArray(frame.blocks) ? frame.blocks.filter(Boolean).slice() : [];
    return copy;
};

const clonePlainData = value => {
    if (value === null || typeof value === 'undefined') return null;
    try {
        return JSON.parse(JSON.stringify(value));
    } catch (err) {
        return null;
    }
};

class CodeFrameController {
    constructor (Blockly, workspace, vm) {
        this.Blockly = Blockly;
        this.vm = vm || null;
        this.ws = workspace;
        this.target = null;
        this.targetId = null;
        this.frames = {};
        this.framesOwner = false;

        this.layer = null;
        this.frameElements = new Map();
        this.overlaySvg = null;
        this.overlayLayer = null;
        this.overlayFrameElements = new Map();
        this.selectedFrameId = null;
        this.editingFrameId = null;
        this.lastSignature = '';
        this.lastScale = 1;
        this.renderedCount = 0;

        this.menuEl = null;
        this.colorPopover = null;
        this.renameInput = null;
        this.trashOverlay = null;
        this.toastEl = null;
        this.toastTimer = null;
        this.dragState = null;
        this.createState = null;
        this.lastHeaderClick = null;

        this.hiddenDisplay = new Map();
        this.lockedPointer = new Map();
        this.reconcilePending = false;
        this.reconcileAsap = true;
        this.reconcileAt = 0;
        // R59：归属自动维护状态（不写入 target.frames，保持与 Gandi3 数据兼容）。
        this.internalMutationDepth = 0;
        this.applyingHistory = false;
        this.pendingMovedIds = new Set();
        this.pendingCandidateIds = new Set();
        this.activeDragBlockId = null;
        this.dropHighlightFrameId = null;

        this.destroyed = false;

        this.handleWorkspaceChange = this.handleWorkspaceChange.bind(this);
        this.handleSvgPointerDown = this.handleSvgPointerDown.bind(this);
        this.handleSvgMouseDown = this.handleSvgMouseDown.bind(this);
        this.handleWindowPointerMove = this.handleWindowPointerMove.bind(this);
        this.handleWindowPointerUp = this.handleWindowPointerUp.bind(this);
        this.handleKeyDown = this.handleKeyDown.bind(this);
        this.handleDocumentPointerDown = this.handleDocumentPointerDown.bind(this);

        if (this.ws && typeof this.ws.addChangeListener === 'function') {
            this.ws.addChangeListener(this.handleWorkspaceChange);
        }
        const svg = this.getSvgRoot();
        if (svg) {
            svg.addEventListener('pointerdown', this.handleSvgPointerDown, true);
            svg.addEventListener('mousedown', this.handleSvgMouseDown, true);
        }
        window.addEventListener('pointermove', this.handleWindowPointerMove, true);
        window.addEventListener('pointerup', this.handleWindowPointerUp, true);
        window.addEventListener('pointercancel', this.handleWindowPointerUp, true);
        document.addEventListener('keydown', this.handleKeyDown, true);
        document.addEventListener('pointerdown', this.handleDocumentPointerDown, true);
    }

    getSvgRoot () {
        if (!this.ws || this.ws.isDisposed) return null;
        try {
            return (this.ws.getParentSvg && this.ws.getParentSvg()) || null;
        } catch (err) {
            return null;
        }
    }

    getCanvas () {
        if (!this.ws || this.ws.isDisposed) return null;
        try {
            return (this.ws.getCanvas && this.ws.getCanvas()) || this.ws.svgBlockCanvas_ || null;
        } catch (err) {
            return null;
        }
    }

    getScale () {
        const scale = this.ws ? Number(this.ws.scale) : 1;
        return Number.isFinite(scale) && scale > 0 ? scale : 1;
    }

    getTopBlock (blockId) {
        if (!blockId || !this.ws || this.ws.isDisposed) return null;
        const block = this.ws.blockDB_ ? this.ws.blockDB_[blockId] : null;
        if (!block || block.workspace !== this.ws || block.isInFlyout) return null;
        if (block.parentBlock_ || (block.getParent && block.getParent())) return null;
        if (block.isInsertionMarker && block.isInsertionMarker()) return null;
        return block;
    }

    getBlockRect (block) {
        if (!block) return null;
        try {
            if (typeof block.getBoundingRectangle === 'function') {
                const rect = block.getBoundingRectangle();
                if (rect && rect.topLeft && rect.bottomRight) {
                    return {
                        x: rect.topLeft.x,
                        y: rect.topLeft.y,
                        width: rect.bottomRight.x - rect.topLeft.x,
                        height: rect.bottomRight.y - rect.topLeft.y
                    };
                }
            }
            const xy = block.getRelativeToSurfaceXY();
            const size = block.getHeightWidth ? block.getHeightWidth() : {width: 100, height: 40};
            return {x: xy.x, y: xy.y, width: size.width, height: size.height};
        } catch (err) {
            return null;
        }
    }

    getBlockCenter (block) {
        const rect = this.getBlockRect(block);
        if (!rect) return {x: 0, y: 0};
        return {x: rect.x + (rect.width / 2), y: rect.y + (rect.height / 2)};
    }

    pointInFrame (x, y, frame) {
        return x >= frame.x && x <= frame.x + frame.width &&
            y >= frame.y && y <= frame.y + frame.height;
    }

    getCodeFiles () {
        const codeFiles = this.target && this.target.gandi && this.target.gandi.codeFiles;
        if (!codeFiles || !Array.isArray(codeFiles.files) || !codeFiles.files.length) return null;
        return codeFiles;
    }

    getFileIdForFrame (target, frame) {
        const codeFiles = target && target.gandi && target.gandi.codeFiles;
        if (!codeFiles || !Array.isArray(codeFiles.files) || !codeFiles.files.length) return null;
        const assign = codeFiles.assign && typeof codeFiles.assign === 'object' ? codeFiles.assign : {};
        const known = new Set(codeFiles.files.map(file => file.id));
        if (frame && frame.id && known.has(assign[frame.id])) return assign[frame.id];
        if (frame && Array.isArray(frame.blocks)) {
            for (const blockId of frame.blocks) {
                if (known.has(assign[blockId])) return assign[blockId];
            }
        }
        return codeFiles.files[0].id;
    }

    assignBlockToFrameFile (frame, blockId) {
        const codeFiles = this.getCodeFiles();
        if (!codeFiles) return;
        if (!codeFiles.assign || typeof codeFiles.assign !== 'object') codeFiles.assign = {};
        const fileId = this.getFileIdForFrame(this.target, frame) || codeFiles.files[0].id;
        if (!fileId) return;
        codeFiles.assign[frame.id] = fileId;
        if (blockId) codeFiles.assign[blockId] = fileId;
    }

    ensureTargetFrames () {
        if (!this.target) return null;
        if (this.target.frames !== this.frames) {
            this.target.frames = this.frames;
        }
        return this.frames;
    }

    markDirty () {
        if (!this.target) return;
        this.ensureTargetFrames();
        const runtime = this.vm && this.vm.runtime;
        if (runtime && typeof runtime.emitProjectChanged === 'function') {
            try {
                runtime.emitProjectChanged();
            } catch (err) {
                // ignore
            }
        }
    }

    // ---------- 完整撤销 / 重做（代码框操作） ----------

    getBlocklyEvents () {
        return this.Blockly && this.Blockly.Events;
    }

    getCodeFilesSnapshot () {
        const codeFiles = this.target && this.target.gandi && this.target.gandi.codeFiles;
        return codeFiles ? clonePlainData(codeFiles) : null;
    }

    restoreCodeFilesSnapshot (snapshot) {
        if (!this.target) return;
        if (snapshot === null || typeof snapshot === 'undefined') {
            if (this.target.gandi && Object.prototype.hasOwnProperty.call(this.target.gandi, 'codeFiles')) {
                try {
                    delete this.target.gandi.codeFiles;
                } catch (err) {
                    this.target.gandi.codeFiles = undefined;
                }
            }
            return;
        }
        if (!this.target.gandi || typeof this.target.gandi !== 'object') {
            this.target.gandi = {};
        }
        this.target.gandi.codeFiles = clonePlainData(snapshot);
    }

    serializeBlockRoot (block) {
        if (!block) return null;
        const Xml = this.Blockly && this.Blockly.Xml;
        if (!Xml || typeof Xml.blockToDomWithXY !== 'function') return null;
        try {
            const dom = Xml.blockToDomWithXY(block);
            return new XMLSerializer().serializeToString(dom);
        } catch (err) {
            try {
                const dom = Xml.blockToDomWithXY(block, false);
                return new XMLSerializer().serializeToString(dom);
            } catch (innerErr) {
                return null;
            }
        }
    }

    parseBlockXmlWrapper (xmlText) {
        if (!xmlText) return null;
        try {
            const doc = new DOMParser().parseFromString(xmlText, 'text/xml');
            const root = doc && doc.documentElement;
            if (!root || root.nodeName.toLowerCase() === 'parsererror') return null;
            const wrapper = document.createElement('xml');
            wrapper.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
            wrapper.appendChild(document.importNode(root, true));
            return wrapper;
        } catch (err) {
            return null;
        }
    }

    makeHistoryState (options) {
        const opts = options || {};
        const state = {
            frames: {},
            order: this.frames ? Object.keys(this.frames) : [],
            codeFiles: this.getCodeFilesSnapshot(),
            positions: {},
            ownedBlockIds: [],
            blockXml: {}
        };
        const frameIds = Array.isArray(opts.frameIds) ? opts.frameIds : [];
        // 快照所有框：撤销/重做时按事件发生时的完整框布局回放，
        // 避免单框操作（复制、删除、移动等）在恢复时误删其它未涉及的框。
        const allFrameIds = new Set();
        if (this.frames) {
            for (const id of Object.keys(this.frames)) {
                if (this.frames[id]) allFrameIds.add(id);
            }
        }
        for (const frameId of frameIds) {
            if (frameId) allFrameIds.add(frameId);
        }
        for (const frameId of allFrameIds) {
            state.frames[frameId] = this.frames && this.frames[frameId] ?
                cloneFrameData(this.frames[frameId]) : null;
        }
        const moveIds = Array.isArray(opts.moveBlockIds) ? opts.moveBlockIds : [];
        for (const blockId of moveIds) {
            const block = this.getTopBlock(blockId);
            if (!block) continue;
            try {
                const xy = block.getRelativeToSurfaceXY();
                state.positions[blockId] = {x: xy.x, y: xy.y};
            } catch (err) {
                // ignore
            }
        }
        const xmlIds = Array.isArray(opts.xmlBlockIds) ? opts.xmlBlockIds : [];
        const seen = new Set();
        for (const blockId of xmlIds) {
            if (!blockId || seen.has(blockId)) continue;
            const block = this.getTopBlock(blockId);
            if (!block) continue;
            const xml = this.serializeBlockRoot(block);
            if (!xml) continue;
            seen.add(blockId);
            state.ownedBlockIds.push(blockId);
            state.blockXml[blockId] = xml;
        }
        return state;
    }

    fireFrameHistory (kind, before, after) {
        if (!this.ws || this.ws.isDisposed || !before || !after) return;
        const controller = this;
        const event = {
            type: HISTORY_EVENT_TYPE,
            kind: kind || 'frame',
            workspaceId: this.ws.id,
            group: '',
            recordUndo: true,
            before,
            after,
            isNull () {
                return false;
            },
            run (forward) {
                controller.applyFrameHistoryEvent(event, forward);
            },
            toJson () {
                return {
                    type: event.type,
                    kind: event.kind,
                    workspaceId: event.workspaceId,
                    group: event.group
                };
            }
        };
        try {
            if (typeof this.ws.fireChangeListener === 'function') {
                // 直接入栈，避免与同一轮 recordUndo=false 的积木同步事件抢队列；
                // fireChangeListener 会按 recordUndo 标记入撤销栈并清空重做栈。
                this.ws.fireChangeListener(event);
            } else {
                const Events = this.getBlocklyEvents();
                if (Events && typeof Events.fire === 'function') Events.fire(event);
            }
        } catch (err) {
            console.warn('记录代码框撤销历史失败', err);
        }
    }

    applyFrameHistoryEvent (event, forward) {
        if (this.destroyed || !this.ws || this.ws.isDisposed) return;
        const targetState = forward ? event.after : event.before;
        const oppositeState = forward ? event.before : event.after;
        if (!targetState || !oppositeState) return;
        this.closeMenu();
        if (this.renameInput) this.endRename(false);
        if (this.dragState) this.cancelDrag();
        if (this.createState) this.cancelCreate();
        this.applyingHistory = true;

        const targetOwned = new Set(targetState.ownedBlockIds || []);
        const oppositeOwned = new Set(oppositeState.ownedBlockIds || []);
        // 1. 撤销“新增积木/复制”或重做“删除”：先卸掉目标状态里不存在的根积木。
        for (const blockId of oppositeOwned) {
            if (targetOwned.has(blockId)) continue;
            const block = this.getTopBlock(blockId);
            if (!block) continue;
            try {
                block.dispose(false, false);
            } catch (err) {
                console.warn('撤销代码框时移除积木失败', err);
            }
        }
        // 2. 撤销“删除”或重做“复制”：按历史快照重建积木（XML 保留原 id 与坐标）。
        const Xml = this.Blockly && this.Blockly.Xml;
        if (Xml && typeof Xml.domToWorkspace === 'function') {
            for (const blockId of targetOwned) {
                if (this.getTopBlock(blockId)) continue;
                const xmlText = targetState.blockXml && targetState.blockXml[blockId];
                if (!xmlText) continue;
                const wrapper = this.parseBlockXmlWrapper(xmlText);
                if (!wrapper) continue;
                try {
                    Xml.domToWorkspace(wrapper, this.ws);
                } catch (err) {
                    console.warn('撤销代码框时恢复积木失败', err);
                }
            }
        }
        // 3. 恢复被整理/拖动/贴合等改变位置的积木坐标。
        const positions = targetState.positions || {};
        for (const blockId of Object.keys(positions)) {
            const block = this.getTopBlock(blockId);
            if (!block) continue;
            const target = positions[blockId];
            if (!target || !Number.isFinite(target.x) || !Number.isFinite(target.y)) continue;
            try {
                const xy = block.getRelativeToSurfaceXY();
                const dx = target.x - xy.x;
                const dy = target.y - xy.y;
                if (dx || dy) block.moveBy(dx, dy);
            } catch (err) {
                // ignore
            }
        }
        // 4. 恢复框数据与先后顺序。
        const nextFrames = {};
        const snapshotFrames = targetState.frames || {};
        for (const frameId of Object.keys(snapshotFrames)) {
            if (snapshotFrames[frameId]) nextFrames[frameId] = cloneFrameData(snapshotFrames[frameId]);
        }
        const order = Array.isArray(targetState.order) ? targetState.order : Object.keys(nextFrames);
        const orderedFrames = {};
        for (const frameId of order) {
            if (nextFrames[frameId]) orderedFrames[frameId] = nextFrames[frameId];
        }
        for (const frameId of Object.keys(nextFrames)) {
            if (!orderedFrames[frameId]) orderedFrames[frameId] = nextFrames[frameId];
        }
        this.frames = orderedFrames;
        this.restoreCodeFilesSnapshot(targetState.codeFiles);
        this.applyingHistory = false;
        this.pendingMovedIds.clear();
        this.pendingCandidateIds.clear();
        this.activeDragBlockId = null;
        this.dropHighlightFrameId = null;
        if (this.selectedFrameId && !this.frames[this.selectedFrameId]) this.selectedFrameId = null;
        if (this.editingFrameId && !this.frames[this.editingFrameId]) this.editingFrameId = null;
        this.reconcilePending = false;
        this.ensureTargetFrames();
        this.markDirty();
        this.lastSignature = '';
        this.render(true);
    }

    loadFrames (target) {
        const raw = target && target.frames;
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
            this.frames = {};
            this.framesOwner = false;
            return;
        }
        const normalized = {};
        let needsReplace = false;
        const rawKeys = Object.keys(raw);
        for (const key of rawKeys) {
            const existing = raw[key];
            const frame = normalizeFrame(existing, key);
            if (!frame.id || frame.id !== key) needsReplace = true;
            if (existing && typeof existing === 'object' && !Array.isArray(existing) &&
                existing.id === key) {
                // 保留原 frame 对象引用，多窗格或其它控制器共享同一 target.frames 时不会互相覆盖失稳。
                Object.assign(existing, frame);
                normalized[key] = existing;
            } else {
                needsReplace = true;
                normalized[frame.id] = frame;
            }
        }
        if (needsReplace) {
            target.frames = normalized;
            this.frames = normalized;
        } else {
            this.frames = raw;
        }
        this.framesOwner = true;
    }

    setTarget (targetId, vm, forceReload) {
        if (this.destroyed) return;
        if (vm) this.vm = vm;
        const runtime = this.vm && this.vm.runtime;
        let target = null;
        if (targetId && runtime && typeof runtime.getTargetById === 'function') {
            target = runtime.getTargetById(targetId);
        }
        if (!target && this.vm && this.vm.editingTarget) target = this.vm.editingTarget;
        const changed = target !== this.target || (target && target.id !== this.targetId);
        if (changed) {
            this.cancelInteractions();
            this.restoreBlockEffects();
            this.selectedFrameId = null;
            this.editingFrameId = null;
            this.closeMenu();
            this.endRename(false);
            this.frames = {};
            this.target = null;
            this.targetId = null;
            this.lastSignature = '';
            this.activeDragBlockId = null;
            this.dropHighlightFrameId = null;
            this.pendingMovedIds.clear();
            this.pendingCandidateIds.clear();
        }
        if (!target) {
            this.frames = {};
            this.lastSignature = '';
            this.render(true);
            return;
        }
        const firstLoad = !this.target;
        this.target = target;
        this.targetId = target.id || targetId || null;
        if (firstLoad || forceReload || changed || target.frames !== this.frames) {
            this.loadFrames(target);
        }
        if (this.selectedFrameId && !this.frames[this.selectedFrameId]) {
            this.selectedFrameId = null;
        }
        this.reconcilePending = true;
        this.reconcileAsap = true;
        this.reconcileAt = 0;
        if (forceReload) this.lastSignature = '';
        this.render(true);
    }

    notify (targetId, vm) {
        this.setTarget(targetId, vm, true);
    }

    handleWorkspaceChange (event) {
        if (this.destroyed || !event || this.dragState || this.applyingHistory ||
            this.internalMutationDepth > 0) return;
        if (event.workspaceId && this.ws && this.ws.id && event.workspaceId !== this.ws.id) return;
        if (event.type === 'create') {
            if (event.blockId) this.pendingCandidateIds.add(event.blockId);
        } else if (event.type === 'move') {
            if (event.blockId) {
                this.pendingMovedIds.add(event.blockId);
                this.pendingCandidateIds.add(event.blockId);
            }
        }
        if (event.type === 'create' || event.type === 'delete' || event.type === 'move') {
            this.reconcilePending = true;
            this.reconcileAsap = true;
            this.reconcileAt = performance.now() + 40;
        }
    }

    isWorkspaceBusyForReconcile () {
        try {
            const gesture = this.ws && this.ws.currentGesture_;
            if (gesture && typeof gesture.isDragging === 'function' && gesture.isDragging()) return true;
        } catch (err) {
            // ignore
        }
        return false;
    }

    // Gandi3 规则：脚本的锚点是头块自身的中心（不是整段脚本包围盒的中心）。
    getBlockAnchor (block) {
        if (!block) return {x: 0, y: 0};
        let xy = null;
        try {
            xy = block.getRelativeToSurfaceXY();
        } catch (err) {
            xy = null;
        }
        const width = Number(block.width);
        const height = Number(block.height);
        if (xy && Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0) {
            return {x: xy.x + (width / 2), y: xy.y + (height / 2)};
        }
        const rect = this.getBlockRect(block);
        if (rect) {
            return {x: rect.x + (rect.width / 2), y: rect.y + (rect.height / 2)};
        }
        return {x: xy ? xy.x : 0, y: xy ? xy.y : 0};
    }

    findOwnerFrameId (blockId) {
        if (!blockId || !this.frames) return null;
        for (const id of Object.keys(this.frames)) {
            const frame = this.frames[id];
            if (frame && Array.isArray(frame.blocks) && frame.blocks.includes(blockId)) {
                return frame.id;
            }
        }
        return null;
    }

    // 拖放目标：已被某框拥有且头块中心仍在其中则归原框；否则挑包含头块中心的后建框。
    getDropTargetFrameForBlock (block) {
        if (!block || !this.frames) return null;
        const anchor = this.getBlockAnchor(block);
        const ownerId = this.findOwnerFrameId(block.id);
        if (ownerId) {
            const owner = this.frames[ownerId];
            if (owner && !owner.locked && !owner.collapsed &&
                this.pointInFrame(anchor.x, anchor.y, owner)) {
                return owner;
            }
        }
        const ids = Object.keys(this.frames);
        for (let i = ids.length - 1; i >= 0; i--) {
            const frame = this.frames[ids[i]];
            if (frame && this.pointInFrame(anchor.x, anchor.y, frame)) return frame;
        }
        return null;
    }

    getActiveDraggedBlock () {
        try {
            const gesture = this.ws && this.ws.currentGesture_;
            if (!gesture || !gesture.isDraggingBlock_ || !gesture.blockDragger_) return null;
            const block = gesture.blockDragger_.draggingBlock_;
            if (!block || !block.workspace || block.workspace !== this.ws) return null;
            if (block.isInFlyout) return null;
            if (block.isInsertionMarker && block.isInsertionMarker()) return null;
            if (block.isShadow && block.isShadow()) return null;
            return block;
        } catch (err) {
            return null;
        }
    }

    setDropHighlightFrame (frameId) {
        const nextId = frameId || null;
        if (this.dropHighlightFrameId === nextId) return;
        const prevId = this.dropHighlightFrameId;
        this.dropHighlightFrameId = nextId;
        for (const id of [prevId, nextId]) {
            if (!id) continue;
            const frame = this.frames && this.frames[id];
            if (frame) {
                this.forEachFrameElement(id, group => this.layoutFrameElement(frame, group, this.getScale()));
            }
        }
    }

    updateDragDropState () {
        const dragged = this.getActiveDraggedBlock();
        if (dragged) {
            this.activeDragBlockId = dragged.id;
            const target = this.getDropTargetFrameForBlock(dragged);
            this.setDropHighlightFrame(target ? target.id : null);
            return;
        }
        if (this.activeDragBlockId) {
            const droppedId = this.activeDragBlockId;
            this.activeDragBlockId = null;
            this.setDropHighlightFrame(null);
            this.pendingMovedIds.add(droppedId);
            this.pendingCandidateIds.add(droppedId);
            this.reconcilePending = true;
            this.reconcileAsap = true;
            this.reconcileAt = performance.now();
        }
    }

    reconcileMembership () {
        if (this.destroyed || !this.ws || this.ws.isDisposed || !this.target) return;
        const frames = this.frames || {};
        const frameList = Object.keys(frames).map(id => frames[id]).filter(Boolean);
        const topBlocks = this.ws.getTopBlocks(true).filter(block => (
            block && !block.isInFlyout &&
            !(block.isInsertionMarker && block.isInsertionMarker()) &&
            !(block.isShadow && block.isShadow())
        ));
        const topById = new Map(topBlocks.map(block => [block.id, block]));
        let changed = false;
        const ownerById = new Map();

        // 1. 结构维护：清理已删除/不再是顶层/重复归属的积木 id（一个脚本只属于一个框）。
        for (const frame of frameList) {
            const stored = frames[frame.id] || frame;
            const oldBlocks = Array.isArray(stored.blocks) ? stored.blocks : [];
            const nextBlocks = [];
            for (const blockId of oldBlocks) {
                if (!topById.has(blockId)) continue;
                if (ownerById.has(blockId)) continue;
                if (nextBlocks.includes(blockId)) continue;
                nextBlocks.push(blockId);
                ownerById.set(blockId, stored.id);
            }
            if (nextBlocks.length !== oldBlocks.length ||
                nextBlocks.some((id, index) => id !== oldBlocks[index])) {
                stored.blocks = nextBlocks;
                const removed = oldBlocks.filter(id => !nextBlocks.includes(id));
                if (removed.length) removeAssignments(this.target, removed);
                changed = true;
            }
        }

        // 2. 被拖动的已归属脚本：若头块中心已经离开原框（未锁定/未折叠），就放它走。
        for (const blockId of Array.from(this.pendingMovedIds)) {
            const block = topById.get(blockId);
            if (!block) continue;
            const frameId = ownerById.get(blockId);
            if (!frameId) continue;
            const owner = frames[frameId];
            if (!owner || owner.locked || owner.collapsed) continue;
            const anchor = this.getBlockAnchor(block);
            if (this.pointInFrame(anchor.x, anchor.y, owner)) continue;
            owner.blocks = (owner.blocks || []).filter(id => id !== blockId);
            ownerById.delete(blockId);
            removeAssignments(this.target, [blockId]);
            changed = true;
        }

        // 3. 新创建/粘贴/拖放的未归属脚本：头块中心落在哪个框里就归哪个；
        //    多个框重叠时归后建的那个（与绘制层级无关），锁定/折叠的框同样会收。
        for (const blockId of Array.from(this.pendingCandidateIds)) {
            const block = topById.get(blockId);
            if (!block || ownerById.has(blockId)) continue;
            const anchor = this.getBlockAnchor(block);
            let chosen = null;
            for (let i = frameList.length - 1; i >= 0; i--) {
                const frame = frames[frameList[i].id];
                if (frame && this.pointInFrame(anchor.x, anchor.y, frame)) {
                    chosen = frame;
                    break;
                }
            }
            if (!chosen) continue;
            if (!Array.isArray(chosen.blocks)) chosen.blocks = [];
            chosen.blocks.push(blockId);
            ownerById.set(blockId, chosen.id);
            this.assignBlockToFrameFile(chosen, blockId);
            changed = true;
        }

        // 4. 只长不缩：任何框（含锁定/折叠）只要内部脚本超出当前矩形，就往外长并保留内容余量；
        //    已经装得下的框保持用户手绘/手拉的尺寸不被改动。
        for (const frame of frameList) {
            const stored = frames[frame.id];
            if (!stored) continue;
            if (this.fitFrameToMembersGrowOnly(stored)) changed = true;
        }

        this.pendingMovedIds.clear();
        this.pendingCandidateIds.clear();
        if (this.dropHighlightFrameId && !frames[this.dropHighlightFrameId]) {
            this.dropHighlightFrameId = null;
        }

        if (changed) {
            this.markDirty();
            this.lastSignature = '';
            this.render(true);
        }
    }

    fitFrameToMembersGrowOnly (frame) {
        if (!frame || !this.ws || this.ws.isDisposed) return false;
        let left = Infinity;
        let top = Infinity;
        let right = -Infinity;
        let bottom = -Infinity;
        let count = 0;
        for (const blockId of (frame.blocks || [])) {
            const block = this.getTopBlock(blockId);
            if (!block) continue;
            const rect = this.getBlockRect(block);
            if (!rect) continue;
            left = Math.min(left, rect.x);
            top = Math.min(top, rect.y);
            right = Math.max(right, rect.x + rect.width);
            bottom = Math.max(bottom, rect.y + rect.height);
            count++;
        }
        if (!count) return false;
        const frameRight = frame.x + frame.width;
        const frameBottom = frame.y + frame.height;
        if (left >= frame.x - 0.5 && top >= frame.y - 0.5 &&
            right <= frameRight + 0.5 && bottom <= frameBottom + 0.5) {
            return false;
        }
        const padding = FIT_PADDING;
        const nextLeft = Math.min(left - padding, frame.x);
        const nextTop = Math.min(top - padding, frame.y);
        const nextRight = Math.max(right + padding, frameRight);
        const nextBottom = Math.max(bottom + padding, frameBottom);
        const nextWidth = nextRight - nextLeft;
        const nextHeight = nextBottom - nextTop;
        if (Math.abs(nextLeft - frame.x) < 1 && Math.abs(nextTop - frame.y) < 1 &&
            Math.abs(nextWidth - frame.width) < 1 && Math.abs(nextHeight - frame.height) < 1) {
            return false;
        }
        frame.x = nextLeft;
        frame.y = nextTop;
        frame.width = nextWidth;
        frame.height = nextHeight;
        return true;
    }

    fitFrameToContents (frame) {
        if (!frame || frame.locked || frame.collapsed || !this.frames || !this.ws) return false;
        let left = Infinity;
        let top = Infinity;
        let right = -Infinity;
        let bottom = -Infinity;
        let count = 0;
        for (const blockId of (frame.blocks || [])) {
            const block = this.getTopBlock(blockId);
            if (!block) continue;
            const rect = this.getBlockRect(block);
            if (!rect) continue;
            left = Math.min(left, rect.x);
            top = Math.min(top, rect.y);
            right = Math.max(right, rect.x + rect.width);
            bottom = Math.max(bottom, rect.y + rect.height);
            count++;
        }
        if (!count) return false;
        left -= FIT_PADDING;
        top -= FIT_PADDING;
        right += FIT_PADDING;
        bottom += FIT_PADDING;
        const width = Math.max(MIN_FRAME_SIZE, right - left);
        const height = Math.max(MIN_FRAME_SIZE, bottom - top);
        if (Math.abs(left - frame.x) < 1 && Math.abs(top - frame.y) < 1 &&
            Math.abs(width - frame.width) < 1 && Math.abs(height - frame.height) < 1) {
            return false;
        }
        const before = this.makeHistoryState({frameIds: [frame.id]});
        frame.x = left;
        frame.y = top;
        frame.width = width;
        frame.height = height;
        this.markDirty();
        this.lastSignature = '';
        this.render(true);
        const after = this.makeHistoryState({frameIds: [frame.id]});
        this.fireFrameHistory('fit', before, after);
        return true;
    }

    // 按当前横坐标分列（容差同 Gandi3），列内按从上到下排序，并在 frame 内重排。
    // 只负责移动积木与更新 frame 尺寸，不写历史；由调用方合并为单条撤销记录。
    layoutFrameBlocks (frame) {
        const result = {changed: false, blockIds: []};
        if (!frame || !this.frames || !this.ws) return result;
        const blocks = [];
        for (const blockId of (frame.blocks || [])) {
            const block = this.getTopBlock(blockId);
            if (block) blocks.push(block);
        }
        result.blockIds = blocks.map(block => block.id);
        if (!blocks.length) return result;
        let changed = false;
        const columns = [];
        for (const block of blocks) {
            let xy;
            try {
                xy = block.getRelativeToSurfaceXY();
            } catch (err) {
                continue;
            }
            let bestCol = null;
            let bestError = CLEANUP_COLUMN_TOLERANCE;
            for (const col of columns) {
                const err = Math.abs(xy.x - col.x);
                if (err < bestError) {
                    bestError = err;
                    bestCol = col;
                }
            }
            if (bestCol) {
                bestCol.x = ((bestCol.x * bestCol.count) + xy.x) / (bestCol.count + 1);
                bestCol.count += 1;
                bestCol.blocks.push(block);
            } else {
                columns.push({x: xy.x, count: 1, blocks: [block]});
            }
        }
        columns.sort((a, b) => a.x - b.x);
        for (const col of columns) {
            col.blocks.sort((a, b) => {
                const ax = a.getRelativeToSurfaceXY();
                const bx = b.getRelativeToSurfaceXY();
                return (ax.y - bx.y) || (ax.x - bx.x);
            });
        }
        let cursorX = ARRANGE_PADDING;
        let width = 0;
        let height = ARRANGE_PADDING;
        for (const col of columns) {
            let cursorY = ARRANGE_PADDING;
            let maxWidth = 0;
            for (const block of col.blocks) {
                const xy = block.getRelativeToSurfaceXY();
                const targetX = frame.x + cursorX;
                const targetY = frame.y + cursorY;
                const dx = targetX - xy.x;
                const dy = targetY - xy.y;
                if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) {
                    try {
                        block.moveBy(dx, dy);
                        changed = true;
                    } catch (err) {
                        // ignore
                    }
                }
                let size = {width: 0, height: 0};
                try {
                    size = block.getHeightWidth();
                } catch (err) {
                    // ignore
                }
                cursorY += size.height + ARRANGE_GAP_Y;
                maxWidth = Math.max(maxWidth, size.width);
            }
            width = Math.max(width, cursorX + maxWidth + ARRANGE_PADDING);
            height = Math.max(height, cursorY - ARRANGE_GAP_Y + ARRANGE_PADDING);
            cursorX += maxWidth + ARRANGE_GAP_X;
        }
        const nextWidth = Math.max(MIN_FRAME_SIZE, width);
        const nextHeight = Math.max(MIN_FRAME_SIZE, height);
        if (Math.abs(nextWidth - frame.width) > 0.01 || Math.abs(nextHeight - frame.height) > 0.01) {
            frame.width = nextWidth;
            frame.height = nextHeight;
            changed = true;
        }
        result.changed = changed;
        return result;
    }

    arrangeFrame (frame) {
        if (!frame || frame.locked || frame.collapsed || !this.frames || !this.ws) return false;
        this.closeMenu();
        const blockIds = [];
        for (const blockId of (frame.blocks || [])) {
            const block = this.getTopBlock(blockId);
            if (block) blockIds.push(block.id);
        }
        if (!blockIds.length) return false;
        const before = this.makeHistoryState({frameIds: [frame.id], moveBlockIds: blockIds});
        const Events = this.getBlocklyEvents();
        const previousRecordUndo = Events ? Events.recordUndo : true;
        let changed = false;
        try {
            if (Events) Events.recordUndo = false;
            this.internalMutationDepth += 1;
            try {
                changed = this.layoutFrameBlocks(frame).changed;
            } finally {
                this.internalMutationDepth -= 1;
            }
        } finally {
            if (Events) Events.recordUndo = previousRecordUndo;
        }
        if (!changed) return false;
        this.markDirty();
        this.lastSignature = '';
        this.render(true);
        const after = this.makeHistoryState({frameIds: [frame.id], moveBlockIds: blockIds});
        this.fireFrameHistory('arrange', before, after);
        return true;
    }

    hasFrames () {
        return Boolean(this.frames && Object.keys(this.frames).some(id => Boolean(this.frames[id])));
    }

    cleanUpWorkspace () {
        if (!this.ws || this.ws.isDisposed || !this.target || this.destroyed) return false;
        if (!this.hasFrames()) return false;
        this.closeMenu();
        if (this.renameInput) this.endRename(true);
        if (this.createState) this.cancelCreate();
        const scale = this.getScale();
        const headerUnit = HEADER_H / scale;
        const collapsedUnit = COLLAPSED_H / scale;
        const frames = this.frames || {};
        const frameList = Object.keys(frames).map(id => frames[id]).filter(Boolean);
        const owned = new Set();
        for (const frame of frameList) {
            for (const blockId of (frame.blocks || [])) owned.add(blockId);
        }
        const topBlocks = this.ws.getTopBlocks(true).filter(block => (
            block && !block.isInFlyout &&
            !(block.isInsertionMarker && block.isInsertionMarker()) &&
            !(block.isShadow && block.isShadow())
        ));
        const items = [];
        for (const frame of frameList) {
            const collapsed = Boolean(frame.collapsed);
            const visualHeight = collapsed ?
                (headerUnit + collapsedUnit) :
                (frame.height + headerUnit);
            items.push({
                type: 'frame',
                frame,
                x: frame.x,
                top: frame.y - headerUnit,
                width: frame.width,
                height: visualHeight
            });
        }
        for (const block of topBlocks) {
            if (owned.has(block.id)) continue;
            let xy;
            let size;
            try {
                xy = block.getRelativeToSurfaceXY();
                size = block.getHeightWidth();
            } catch (err) {
                continue;
            }
            items.push({
                type: 'block',
                block,
                x: xy.x,
                top: xy.y,
                width: size.width || 0,
                height: size.height || 0
            });
        }
        if (!items.length) return false;
        // 横坐标相近的框和独立脚本归为一列，列内按当前上下顺序排列。
        const columns = [];
        for (const item of items) {
            let bestCol = null;
            let bestError = CLEANUP_COLUMN_TOLERANCE;
            for (const col of columns) {
                const err = Math.abs(item.x - col.x);
                if (err < bestError) {
                    bestError = err;
                    bestCol = col;
                }
            }
            if (bestCol) {
                bestCol.x = ((bestCol.x * bestCol.count) + item.x) / (bestCol.count + 1);
                bestCol.count += 1;
                bestCol.items.push(item);
            } else {
                columns.push({x: item.x, count: 1, items: [item]});
            }
        }
        columns.sort((a, b) => a.x - b.x);
        for (const col of columns) {
            col.items.sort((a, b) => (a.top - b.top) || (a.x - b.x));
        }
        const frameIds = frameList.map(frame => frame.id);
        const moveBlockIds = topBlocks.map(block => block.id);
        const before = this.makeHistoryState({frameIds, moveBlockIds});
        const Events = this.getBlocklyEvents();
        const previousRecordUndo = Events ? Events.recordUndo : true;
        let changed = false;
        try {
            if (Events) Events.recordUndo = false;
            this.internalMutationDepth += 1;
            try {
                let cursorX = 0;
            for (const col of columns) {
                let cursorY = 0;
                let maxWidth = 0;
                for (const item of col.items) {
                    if (item.type === 'frame') {
                        const frame = item.frame;
                        const targetY = cursorY + headerUnit;
                        const dx = cursorX - frame.x;
                        const dy = targetY - frame.y;
                        if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) {
                            frame.x = cursorX;
                            frame.y = targetY;
                            changed = true;
                            for (const blockId of (frame.blocks || [])) {
                                const block = this.getTopBlock(blockId);
                                if (!block) continue;
                                try {
                                    block.moveBy(dx, dy);
                                } catch (err) {
                                    // ignore
                                }
                            }
                        }
                    } else if (item.type === 'block') {
                        const block = item.block;
                        if (!block || !block.workspace) continue;
                        let xy;
                        try {
                            xy = block.getRelativeToSurfaceXY();
                        } catch (err) {
                            continue;
                        }
                        const dx = cursorX - xy.x;
                        const dy = cursorY - xy.y;
                        if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) {
                            try {
                                block.moveBy(dx, dy);
                                changed = true;
                            } catch (err) {
                                // ignore
                            }
                        }
                    }
                    cursorY += item.height + CLEANUP_GAP_Y;
                    maxWidth = Math.max(maxWidth, item.width);
                }
                cursorX += maxWidth + CLEANUP_GAP_X;
            }
            } finally {
                this.internalMutationDepth -= 1;
            }
        } finally {
            if (Events) Events.recordUndo = previousRecordUndo;
        }
        if (!changed) return false;
        this.markDirty();
        this.lastSignature = '';
        this.render(true);
        const after = this.makeHistoryState({frameIds, moveBlockIds});
        this.fireFrameHistory('workspace-cleanup', before, after);
        return true;
    }

    // ---------- DOM 渲染 ----------

    ensureLayer () {
        const canvas = this.getCanvas();
        if (!canvas) return null;
        if (!this.layer || !this.layer.isConnected || this.layer.parentNode !== canvas) {
            if (this.layer && this.layer.parentNode) {
                this.layer.parentNode.removeChild(this.layer);
            }
            this.layer = createSvgElement('g', {class: 'sky-codeframe-layer'});
            canvas.insertBefore(this.layer, canvas.firstChild);
        }
        return this.layer;
    }

    isMainWorkspaceSvg (svg) {
        const injectionDiv = svg && svg.parentNode;
        if (!injectionDiv || !injectionDiv.classList ||
            !injectionDiv.classList.contains('injectionDiv')) return false;
        return Array.from(injectionDiv.children || []).some(child =>
            child && child.classList && child.classList.contains('blocklyToolboxDiv'));
    }

    // R131：积木栏区域（分类栏 + flyout 卡片）之上的镜像层。
    // 原层仍在工作区 SVG 内承担工作区内的层级（积木覆盖在代码框之上、可正常交互），
    // 这里只绘制落在左侧积木栏区域的代码框部分，并接管这块区域的点击/拖拽/右键/按钮事件。
    ensureOverlay () {
        const svg = this.getSvgRoot();
        const injectionDiv = svg && svg.parentNode;
        if (!injectionDiv || !this.isMainWorkspaceSvg(svg)) {
            this.removeOverlay();
            return null;
        }
        if (!this.overlaySvg || !this.overlaySvg.isConnected ||
            this.overlaySvg.parentNode !== injectionDiv) {
            if (this.overlaySvg && this.overlaySvg.parentNode) {
                this.overlaySvg.parentNode.removeChild(this.overlaySvg);
            }
            this.overlaySvg = createSvgElement('svg', {
                'class': 'sky-codeframe-overlay',
                'aria-hidden': 'true'
            });
            injectionDiv.appendChild(this.overlaySvg);
            this.overlayLayer = createSvgElement('g', {class: 'sky-codeframe-overlay-world'});
            this.overlaySvg.appendChild(this.overlayLayer);
            this.overlayFrameElements = new Map();
        }
        this.syncOverlayTransform();
        return this.overlayLayer;
    }

    syncOverlayTransform () {
        if (!this.overlayLayer) return;
        const canvas = this.getCanvas();
        const transform = canvas ? (canvas.getAttribute('transform') || '') : '';
        if (this.overlayLayer.getAttribute('transform') !== transform) {
            if (transform) this.overlayLayer.setAttribute('transform', transform);
            else this.overlayLayer.removeAttribute('transform');
        }
    }

    removeOverlay () {
        if (this.overlaySvg && this.overlaySvg.parentNode) {
            this.overlaySvg.parentNode.removeChild(this.overlaySvg);
        }
        this.overlaySvg = null;
        this.overlayLayer = null;
        this.overlayFrameElements = new Map();
    }

    forEachFrameElement (frameId, callback) {
        if (typeof callback !== 'function') return;
        const primary = this.frameElements.get(frameId);
        if (primary) callback(primary);
        const mirror = this.overlayFrameElements && this.overlayFrameElements.get(frameId);
        if (mirror) callback(mirror);
    }

    setLayerStateClass (className, active) {
        for (const layer of [this.layer, this.overlayLayer]) {
            if (layer && layer.classList) layer.classList.toggle(className, Boolean(active));
        }
    }

    computeSignature () {
        const scale = this.getScale();
        const parts = [
            `s:${scale.toFixed(4)}`,
            `sel:${this.selectedFrameId || ''}`,
            `edit:${this.editingFrameId || ''}`,
            `t:${this.targetId || ''}`
        ];
        if (this.frames) {
            for (const id of Object.keys(this.frames)) {
                const frame = this.frames[id];
                if (!frame) continue;
                parts.push(JSON.stringify([
                    frame.id, frame.title, frame.color, frame.locked ? 1 : 0,
                    frame.collapsed ? 1 : 0, frame.x, frame.y, frame.width, frame.height,
                    Array.isArray(frame.blocks) ? frame.blocks : []
                ]));
            }
        }
        return parts.join('\u0002');
    }

    render (force) {
        if (this.destroyed || !this.ws || this.ws.isDisposed) return;
        const layer = this.ensureLayer();
        if (!layer) return;
        const overlayLayer = this.ensureOverlay();
        this.syncOverlayTransform();
        const signature = this.computeSignature();
        const mirrorReady = !overlayLayer || overlayLayer.childElementCount === this.renderedCount;
        if (!force && signature === this.lastSignature &&
            layer.childElementCount === this.renderedCount && mirrorReady) {
            return;
        }
        this.lastSignature = signature;
        this.lastScale = this.getScale();
        const scale = this.lastScale;

        while (layer.firstChild) layer.removeChild(layer.firstChild);
        if (overlayLayer) {
            while (overlayLayer.firstChild) overlayLayer.removeChild(overlayLayer.firstChild);
        }
        this.frameElements = new Map();
        this.overlayFrameElements = new Map();

        if (this.frames) {
            const ids = Object.keys(this.frames).filter(id => this.frames[id]);
            if (this.selectedFrameId && ids.includes(this.selectedFrameId)) {
                const index = ids.indexOf(this.selectedFrameId);
                ids.splice(index, 1);
                ids.push(this.selectedFrameId);
            }
            for (const id of ids) {
                const frame = this.frames[id];
                const group = this.createFrameElement(frame, scale);
                layer.appendChild(group);
                this.frameElements.set(frame.id, group);
                if (overlayLayer) {
                    const mirror = this.createFrameElement(frame, scale, true);
                    overlayLayer.appendChild(mirror);
                    this.overlayFrameElements.set(frame.id, mirror);
                }
            }
        }

        if (this.createState && this.createState.previewRect) {
            this.updateCreatePreview(this.createState.previewRect);
        }

        this.renderedCount = layer.childElementCount;
        this.syncBlockEffects();
    }

    createFrameElement (frame, scale, isMirror = false) {
        const selected = this.selectedFrameId === frame.id;
        const collapsed = Boolean(frame.collapsed);
        const locked = Boolean(frame.locked);
        const rgb = colorToRgb(frame.color);
        const group = createSvgElement('g', {
            'class': `${isMirror ? 'sky-codeframe-mirror' : 'sky-codeframe'}${selected ? ' sky-codeframe-selected' : ''}` +
                `${locked ? ' sky-codeframe-locked' : ''}` +
                `${collapsed ? ' sky-codeframe-collapsed' : ''}` +
                `${this.dropHighlightFrameId === frame.id ? ' sky-codeframe-drop-target' : ''}`,
            'data-frame-id': frame.id,
            ...(isMirror ? {'data-sky-codeframe-mirror': '1'} : {})
        });

        const body = createSvgElement('rect', {'class': 'sky-codeframe-body', 'data-role': 'body'});
        body.addEventListener('pointerdown', event => {
            if (event.button !== 0) return;
            event.stopPropagation();
            event.preventDefault();
            this.closeMenu();
            if (locked) {
                this.selectFrame(frame.id);
                return;
            }
            this.selectFrame(frame.id);
            this.startFrameMove(event, frame, collapsed ? 'expand' : null);
        });
        body.addEventListener('dblclick', event => {
            event.stopPropagation();
            event.preventDefault();
        });
        body.addEventListener('contextmenu', event => this.handleFrameContextMenu(event, frame));
        group.appendChild(body);

        // 顶部标题栏（使用反向缩放组，尺寸保持屏幕像素恒定，不随工作区缩放）。
        const headerUI = createSvgElement('g', {'class': 'sky-codeframe-header-ui', 'data-role': 'header-ui'});
        const headerHit = createSvgElement('rect', {
            'class': 'sky-codeframe-header-hit', 'data-role': 'header-hit', 'fill': 'transparent'
        });
        headerHit.addEventListener('pointerdown', event => {
            if (event.button !== 0) return;
            event.stopPropagation();
            event.preventDefault();
            this.closeMenu();
            const now = performance.now();
            const lastClick = this.lastHeaderClick;
            if (!locked && lastClick && lastClick.frameId === frame.id &&
                (now - lastClick.time) < 360) {
                this.lastHeaderClick = null;
                this.startRename(frame);
                return;
            }
            this.lastHeaderClick = {frameId: frame.id, time: now};
            if (locked) {
                this.selectFrame(frame.id);
                return;
            }
            this.selectFrame(frame.id);
            this.startFrameMove(event, frame, null);
        });
        headerHit.addEventListener('contextmenu', event => this.handleFrameContextMenu(event, frame));
        headerUI.appendChild(headerHit);

        // 折叠三角
        const collapseBtn = createSvgElement('g', {
            'class': 'sky-codeframe-btn sky-codeframe-collapse-btn', 'data-role': 'collapse'
        });
        const collapseBg = createSvgElement('rect', {
            'class': 'sky-codeframe-btn-bg', 'data-role': 'collapse-bg'
        });
        const collapseIcon = createSvgElement('polygon', {
            'class': 'sky-codeframe-btn-icon', 'data-role': 'collapse-icon'
        });
        collapseIcon.style.pointerEvents = 'none';
        collapseBtn.appendChild(collapseBg);
        collapseBtn.appendChild(collapseIcon);
        const collapseTitle = createSvgElement('title');
        collapseTitle.textContent = collapsed ? '展开' : '折叠';
        collapseBtn.appendChild(collapseTitle);
        collapseBtn.addEventListener('pointerdown', event => {
            if (event.button !== 0) return;
            event.stopPropagation();
            event.preventDefault();
        });
        collapseBtn.addEventListener('click', event => {
            event.stopPropagation();
            event.preventDefault();
            if (locked) return;
            this.toggleCollapsed(frame);
        });
        headerUI.appendChild(collapseBtn);

        const title = createSvgElement('text', {
            'class': 'sky-codeframe-title', 'data-role': 'title', 'dominant-baseline': 'central'
        });
        title.style.pointerEvents = 'none';
        headerUI.appendChild(title);

        // 右侧动作按钮：锁与 ⋯
        const actions = createSvgElement('g', {'class': 'sky-codeframe-actions', 'data-role': 'actions'});
        const lockBtn = createSvgElement('g', {
            'class': 'sky-codeframe-btn sky-codeframe-lock-btn', 'data-role': 'lock'
        });
        const lockBg = createSvgElement('rect', {class: 'sky-codeframe-btn-bg'});
        lockBtn.appendChild(lockBg);
        if (locked) {
            const lockIcon = createSvgElement('path', {
                class: 'sky-codeframe-btn-icon',
                d: 'M5 7V5a3 3 0 0 1 6 0v2 M4 7h8v6H4z',
                fill: 'none'
            });
            lockIcon.style.pointerEvents = 'none';
            lockBtn.appendChild(lockIcon);
            const lockTitle = createSvgElement('title');
            lockTitle.textContent = '解锁';
            lockBtn.appendChild(lockTitle);
        } else {
            const unlockIcon = createSvgElement('path', {
                class: 'sky-codeframe-btn-icon',
                d: 'M5 7V5a3 3 0 0 1 5.5-1.6 M4 7h8v6H4z',
                fill: 'none'
            });
            unlockIcon.style.pointerEvents = 'none';
            lockBtn.appendChild(unlockIcon);
            const lockTitle = createSvgElement('title');
            lockTitle.textContent = '锁定';
            lockBtn.appendChild(lockTitle);
        }
        lockBtn.addEventListener('pointerdown', event => {
            if (event.button !== 0) return;
            event.stopPropagation();
            event.preventDefault();
        });
        lockBtn.addEventListener('click', event => {
            event.stopPropagation();
            event.preventDefault();
            this.toggleLocked(frame);
        });
        actions.appendChild(lockBtn);

        if (!locked) {
            const menuBtn = createSvgElement('g', {
                'class': 'sky-codeframe-btn sky-codeframe-menu-btn', 'data-role': 'menu'
            });
            const menuBg = createSvgElement('rect', {class: 'sky-codeframe-btn-bg'});
            menuBtn.appendChild(menuBg);
            for (const cx of [5.5, 11, 16.5]) {
                const dot = createSvgElement('circle', {
                    class: 'sky-codeframe-btn-icon sky-codeframe-menu-dot', cx, cy: 10, r: 1.4
                });
                dot.style.pointerEvents = 'none';
                menuBtn.appendChild(dot);
            }
            const menuTitle = createSvgElement('title');
            menuTitle.textContent = '更多';
            menuBtn.appendChild(menuTitle);
            menuBtn.addEventListener('pointerdown', event => {
                if (event.button !== 0) return;
                event.stopPropagation();
                event.preventDefault();
            });
            menuBtn.addEventListener('click', event => {
                event.stopPropagation();
                event.preventDefault();
                const rect = menuBtn.getBoundingClientRect();
                this.openFrameMenu(frame, rect.left, rect.bottom + 4);
            });
            actions.appendChild(menuBtn);
        }
        headerUI.appendChild(actions);
        group.appendChild(headerUI);

        if (collapsed) {
            const collapsedUI = createSvgElement('g', {
                'class': 'sky-codeframe-collapsed-ui', 'data-role': 'collapsed-ui'
            });
            const dot = createSvgElement('circle', {
                'class': 'sky-codeframe-collapsed-dot', 'data-role': 'collapsed-dot', 'r': 4
            });
            dot.style.pointerEvents = 'none';
            const text = createSvgElement('text', {
                'class': 'sky-codeframe-collapsed-text',
                'data-role': 'collapsed-text',
                'dominant-baseline': 'central'
            });
            text.style.pointerEvents = 'none';
            collapsedUI.appendChild(dot);
            collapsedUI.appendChild(text);
            group.appendChild(collapsedUI);
        }

        if (selected && !locked && !collapsed) {
            const handles = createSvgElement('g', {'class': 'sky-codeframe-handles', 'data-role': 'handles'});
            for (const handle of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) {
                const rect = createSvgElement('rect', {
                    'class': `sky-codeframe-handle sky-codeframe-handle-${handle}`,
                    'data-role': `handle-${handle}`,
                    'width': HANDLE_SIZE,
                    'height': HANDLE_SIZE,
                    'rx': 2
                });
                rect.addEventListener('pointerdown', event => {
                    if (event.button !== 0) return;
                    event.stopPropagation();
                    event.preventDefault();
                    this.closeMenu();
                    this.startFrameResize(event, frame, handle);
                });
                handles.appendChild(rect);
            }
            group.appendChild(handles);
        }

        this.layoutFrameElement(frame, group, scale, rgb);
        return group;
    }

    layoutFrameElement (frame, group, scale, rgbValue) {
        if (!frame || !group) return;
        const s = scale || this.getScale();
        const selected = this.selectedFrameId === frame.id;
        const collapsed = Boolean(frame.collapsed);
        const locked = Boolean(frame.locked);
        const dropTarget = Boolean(this.dropHighlightFrameId && this.dropHighlightFrameId === frame.id);
        const rgb = rgbValue || colorToRgb(frame.color);

        group.setAttribute('transform', `translate(${frame.x},${frame.y})`);
        group.classList.toggle('sky-codeframe-selected', selected);
        group.classList.toggle('sky-codeframe-locked', locked);
        group.classList.toggle('sky-codeframe-collapsed', collapsed);
        group.classList.toggle('sky-codeframe-drop-target', dropTarget);

        const body = group.querySelector('[data-role="body"]');
        const bodyHeight = collapsed ? COLLAPSED_H / s : frame.height;
        if (body) {
            body.setAttribute('x', '0');
            body.setAttribute('y', '0');
            body.setAttribute('width', String(Math.max(1, frame.width)));
            body.setAttribute('height', String(Math.max(1, bodyHeight)));
            body.setAttribute('rx', String((collapsed ? 8 : 10) / s));
            if (dropTarget) {
                body.setAttribute('fill', `rgba(${rgb.triple}, 0.20)`);
                body.setAttribute('stroke', FOCUS_BORDER_COLOR);
                body.setAttribute('stroke-width', String(2.25 / s));
            } else {
                body.setAttribute('fill', `rgba(${rgb.triple}, 0.12)`);
                body.setAttribute('stroke', selected ? FOCUS_BORDER_COLOR : `rgba(${rgb.triple}, 0.42)`);
                body.setAttribute('stroke-width', String((selected ? 2 : 1.25) / s));
            }
            if (locked) body.setAttribute('stroke-dasharray', `${4 / s} ${3 / s}`);
            else body.removeAttribute('stroke-dasharray');
        }

        const widthPx = Math.max(1, frame.width * s);
        const headerUI = group.querySelector('[data-role="header-ui"]');
        if (headerUI) {
            headerUI.setAttribute('transform', `translate(0,${-HEADER_H / s}) scale(${1 / s})`);
            const headerHit = headerUI.querySelector('[data-role="header-hit"]');
            if (headerHit) {
                headerHit.setAttribute('x', '0');
                headerHit.setAttribute('y', '0');
                headerHit.setAttribute('width', String(widthPx));
                headerHit.setAttribute('height', String(HEADER_H));
            }
            const collapseBtn = headerUI.querySelector('[data-role="collapse"]');
            const collapseBg = headerUI.querySelector('[data-role="collapse-bg"]');
            if (collapseBtn && collapseBg) {
                collapseBtn.setAttribute('transform', 'translate(0,0)');
                collapseBg.setAttribute('x', '1');
                collapseBg.setAttribute('y', '3');
                collapseBg.setAttribute('width', '22');
                collapseBg.setAttribute('height', '22');
                collapseBg.setAttribute('rx', '5');
            }
            const collapseIcon = headerUI.querySelector('[data-role="collapse-icon"]');
            if (collapseIcon) {
                const cx = 12;
                const cy = 14;
                const r = 4.2;
                if (collapsed) {
                    collapseIcon.setAttribute('points',
                        `${cx - (r * 0.7)},${cy - r} ${cx + r},${cy} ` +
                        `${cx - (r * 0.7)},${cy + r}`);
                } else {
                    collapseIcon.setAttribute('points',
                        `${cx - r},${cy - (r * 0.65)} ${cx + r},${cy - (r * 0.65)} ` +
                        `${cx},${cy + r}`);
                }
                collapseIcon.setAttribute('fill', `rgb(${rgb.triple})`);
            }
            const title = headerUI.querySelector('[data-role="title"]');
            if (title) {
                const titleX = 25;
                const titleY = HEADER_H / 2;
                title.setAttribute('x', String(titleX));
                title.setAttribute('y', String(titleY));
                title.setAttribute('font-size', '13');
                title.setAttribute('font-weight', '500');
                const reserve = 54;
                const maxTextWidth = Math.max(18, widthPx - titleX - reserve);
                const displayTitle = truncateTitle(frame.title || DEFAULT_TITLE, maxTextWidth, 13);
                if (title.textContent !== displayTitle) title.textContent = displayTitle;
                const fullTitle = frame.title || DEFAULT_TITLE;
                if (title.getAttribute('aria-label') !== fullTitle) {
                    title.setAttribute('aria-label', fullTitle);
                }
            }
            const actions = headerUI.querySelector('[data-role="actions"]');
            if (actions) {
                const actionsWidth = locked ? 24 : 48;
                actions.setAttribute('transform', `translate(${Math.max(22, widthPx - actionsWidth)},0)`);
                const lockBtn = actions.querySelector('[data-role="lock"]');
                if (lockBtn) {
                    const bg = lockBtn.querySelector('.sky-codeframe-btn-bg');
                    if (bg) {
                        bg.setAttribute('x', '0');
                        bg.setAttribute('y', '3');
                        bg.setAttribute('width', '22');
                        bg.setAttribute('height', '22');
                        bg.setAttribute('rx', '5');
                    }
                    const icon = lockBtn.querySelector('.sky-codeframe-btn-icon');
                    if (icon) {
                        icon.setAttribute('transform', 'translate(4,7)');
                        icon.setAttribute('stroke-width', '1.5');
                        icon.setAttribute('stroke-linecap', 'round');
                        icon.setAttribute('stroke-linejoin', 'round');
                        icon.setAttribute('stroke', 'currentColor');
                    }
                }
                const menuBtn = actions.querySelector('[data-role="menu"]');
                if (menuBtn) {
                    const lockedActionsWidth = locked ? 24 : 48;
                    const menuOffset = Math.max(0, lockedActionsWidth - 48) + 22;
                    menuBtn.setAttribute('transform', `translate(${locked ? 22 : menuOffset},0)`);
                    const bg = menuBtn.querySelector('.sky-codeframe-btn-bg');
                    if (bg) {
                        bg.setAttribute('x', '0');
                        bg.setAttribute('y', '3');
                        bg.setAttribute('width', '22');
                        bg.setAttribute('height', '22');
                        bg.setAttribute('rx', '5');
                    }
                    const dots = menuBtn.querySelectorAll('.sky-codeframe-menu-dot');
                    for (const dot of dots) {
                        dot.setAttribute('cy', '14');
                        dot.setAttribute('fill', 'currentColor');
                    }
                }
            }
        }

        const collapsedUI = group.querySelector('[data-role="collapsed-ui"]');
        if (collapsedUI) {
            collapsedUI.setAttribute('transform', `scale(${1 / s})`);
            const dot = collapsedUI.querySelector('[data-role="collapsed-dot"]');
            if (dot) {
                dot.setAttribute('cx', '15');
                dot.setAttribute('cy', String(COLLAPSED_H / 2));
                dot.setAttribute('fill', `rgb(${rgb.triple})`);
            }
            const text = collapsedUI.querySelector('[data-role="collapsed-text"]');
            if (text) {
                let blockCount = 0;
                let scriptCount = 0;
                for (const blockId of (frame.blocks || [])) {
                    const block = this.getTopBlock(blockId);
                    if (!block) continue;
                    scriptCount++;
                    try {
                        const descendants = block.getDescendants ? block.getDescendants(false) : [block];
                        blockCount += descendants.filter(item => (
                            item && !(item.isShadow && item.isShadow()) &&
                            !(item.isInsertionMarker && item.isInsertionMarker())
                        )).length;
                    } catch (err) {
                        blockCount += 1;
                    }
                }
                const summary = scriptCount > 1 ?
                    `${blockCount} 块积木 · ${scriptCount} 段脚本` : `${blockCount} 块积木`;
                const displaySummary = truncateTitle(summary, Math.max(20, widthPx - 36), 12);
                if (text.textContent !== displaySummary) text.textContent = displaySummary;
                text.setAttribute('x', '26');
                text.setAttribute('y', String(COLLAPSED_H / 2));
                text.setAttribute('font-size', '12');
            }
        }

        const handles = group.querySelector('[data-role="handles"]');
        if (handles) {
            handles.setAttribute('transform', `scale(${1 / s})`);
            const wPx = Math.max(1, frame.width * s);
            const hPx = Math.max(1, bodyHeight * s);
            const half = HANDLE_SIZE / 2;
            const positions = {
                nw: [-half, -half],
                n: [(wPx / 2) - half, -half],
                ne: [wPx - half, -half],
                e: [wPx - half, (hPx / 2) - half],
                se: [wPx - half, hPx - half],
                s: [(wPx / 2) - half, hPx - half],
                sw: [-half, hPx - half],
                w: [-half, (hPx / 2) - half]
            };
            for (const key of Object.keys(positions)) {
                const rect = handles.querySelector(`[data-role="handle-${key}"]`);
                if (!rect) continue;
                rect.setAttribute('x', String(positions[key][0]));
                rect.setAttribute('y', String(positions[key][1]));
                rect.setAttribute('width', String(HANDLE_SIZE));
                rect.setAttribute('height', String(HANDLE_SIZE));
            }
        }
    }

    syncBlockEffects () {
        const desiredHidden = new Set();
        const desiredLocked = new Set();
        if (this.frames) {
            for (const id of Object.keys(this.frames)) {
                const frame = this.frames[id];
                if (!frame) continue;
                for (const blockId of (frame.blocks || [])) {
                    const block = this.getTopBlock(blockId);
                    const root = block && block.getSvgRoot ? block.getSvgRoot() : null;
                    if (!root) continue;
                    if (frame.collapsed) desiredHidden.add(root);
                    else if (frame.locked) desiredLocked.add(root);
                }
            }
        }
        for (const [root, original] of Array.from(this.hiddenDisplay.entries())) {
            if (!root.isConnected || !desiredHidden.has(root)) {
                if (root.isConnected) root.style.display = original;
                this.hiddenDisplay.delete(root);
            }
        }
        for (const root of desiredHidden) {
            if (!this.hiddenDisplay.has(root)) {
                this.hiddenDisplay.set(root, root.style.display || '');
            }
            if (root.style.display !== 'none') root.style.display = 'none';
        }
        for (const [root, original] of Array.from(this.lockedPointer.entries())) {
            if (!root.isConnected || !desiredLocked.has(root)) {
                if (root.isConnected) root.style.pointerEvents = original;
                this.lockedPointer.delete(root);
            }
        }
        for (const root of desiredLocked) {
            if (!this.lockedPointer.has(root)) {
                this.lockedPointer.set(root, root.style.pointerEvents || '');
            }
            if (root.style.pointerEvents !== 'none') root.style.pointerEvents = 'none';
        }
    }

    restoreBlockEffects () {
        for (const [root, original] of this.hiddenDisplay.entries()) {
            if (root && root.isConnected) root.style.display = original;
        }
        this.hiddenDisplay.clear();
        for (const [root, original] of this.lockedPointer.entries()) {
            if (root && root.isConnected) root.style.pointerEvents = original;
        }
        this.lockedPointer.clear();
    }

    cleanupDisconnectedEffects () {
        for (const root of Array.from(this.hiddenDisplay.keys())) {
            if (!root.isConnected) this.hiddenDisplay.delete(root);
        }
        for (const root of Array.from(this.lockedPointer.keys())) {
            if (!root.isConnected) this.lockedPointer.delete(root);
        }
    }

    getFrameElement (frameId) {
        const el = this.frameElements.get(frameId);
        return el && el.isConnected ? el : null;
    }

    selectFrame (frameId) {
        if (this.editingFrameId && this.editingFrameId !== frameId) {
            this.endRename(true);
        }
        if (this.selectedFrameId === frameId) return;
        this.selectedFrameId = frameId;
        this.lastSignature = '';
        this.render(true);
    }

    deselectFrame () {
        if (!this.selectedFrameId) return;
        if (this.editingFrameId) this.endRename(true);
        this.selectedFrameId = null;
        this.lastSignature = '';
        this.render(true);
    }

    // ---------- 交互：移动 / 缩放 / 创建 / 菜单 / 重命名 ----------

    isPointInsideSvg (clientX, clientY) {
        const svg = this.getSvgRoot();
        if (!svg) return false;
        const rect = svg.getBoundingClientRect();
        return clientX >= rect.left && clientX <= rect.right &&
            clientY >= rect.top && clientY <= rect.bottom;
    }

    clientToWorkspace (clientX, clientY) {
        const canvas = this.getCanvas();
        const svg = this.getSvgRoot();
        if (canvas && svg && typeof canvas.getScreenCTM === 'function' &&
            typeof svg.createSVGPoint === 'function') {
            try {
                const ctm = canvas.getScreenCTM();
                if (ctm) {
                    const point = svg.createSVGPoint();
                    point.x = clientX;
                    point.y = clientY;
                    const transformed = point.matrixTransform(ctm.inverse());
                    return {x: transformed.x, y: transformed.y};
                }
            } catch (err) {
                // ignore
            }
        }
        const scale = this.getScale();
        const rect = svg ? svg.getBoundingClientRect() : {left: 0, top: 0};
        const scrollX = Number(this.ws.scrollX) || 0;
        const scrollY = Number(this.ws.scrollY) || 0;
        return {
            x: ((clientX - rect.left) / scale) + scrollX,
            y: ((clientY - rect.top) / scale) + scrollY
        };
    }

    startFrameMove (event, frame, clickAction) {
        if (!frame || frame.locked || this.dragState) return;
        const moveBlockIds = (frame.blocks || []).slice();
        this.dragState = {
            kind: 'move',
            frameId: frame.id,
            startClientX: event.clientX,
            startClientY: event.clientY,
            origX: frame.x,
            origY: frame.y,
            lastDx: 0,
            lastDy: 0,
            moved: false,
            clickAction: clickAction || null,
            scale: this.getScale(),
            blocks: [],
            blockEvents: [],
            eventsWasEnabled: false,
            overDeleteArea: false,
            historyBefore: this.makeHistoryState({frameIds: [frame.id], moveBlockIds})
        };
    }

    beginMoveDrag (state) {
        const Events = this.Blockly && this.Blockly.Events;
        const frame = this.frames && this.frames[state.frameId];
        if (!frame) return;
        const wasEnabled = Boolean(Events && typeof Events.isEnabled === 'function' && Events.isEnabled());
        state.eventsWasEnabled = wasEnabled;
        if (wasEnabled) {
            for (const blockId of (frame.blocks || [])) {
                const block = this.getTopBlock(blockId);
                if (!block) continue;
                let blockEvent = null;
                try {
                    blockEvent = new Events.BlockMove(block);
                } catch (err) {
                    blockEvent = null;
                }
                state.blocks.push(block);
                state.blockEvents.push(blockEvent);
            }
            try {
                Events.disable();
            } catch (err) {
                // ignore
            }
        } else {
            for (const blockId of (frame.blocks || [])) {
                const block = this.getTopBlock(blockId);
                if (block) state.blocks.push(block);
            }
        }
        this.setLayerStateClass('sky-codeframe-moving', true);
    }

    moveBlocksStep (state, dx, dy) {
        if (!state.blocks.length || (!dx && !dy)) return;
        this.internalMutationDepth += 1;
        try {
            for (const block of state.blocks) {
                if (!block || !block.workspace) continue;
                try {
                    block.moveBy(dx, dy);
                } catch (err) {
                    // ignore
                }
            }
        } finally {
            this.internalMutationDepth -= 1;
        }
    }

    startFrameResize (event, frame, handle) {
        if (!frame || frame.locked || frame.collapsed || this.dragState) return;
        this.selectedFrameId = frame.id;
        this.dragState = {
            kind: 'resize',
            frameId: frame.id,
            handle,
            startClientX: event.clientX,
            startClientY: event.clientY,
            origX: frame.x,
            origY: frame.y,
            origWidth: frame.width,
            origHeight: frame.height,
            moved: false,
            scale: this.getScale(),
            historyBefore: this.makeHistoryState({frameIds: [frame.id]})
        };
    }

    getPaletteClientRect () {
        if (!this.ws || this.ws.isDisposed) return null;
        let toolboxEl = null;
        try {
            toolboxEl = this.ws.toolbox_ && this.ws.toolbox_.HtmlDiv ? this.ws.toolbox_.HtmlDiv : null;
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
            // 只纳入展开状态、紧贴分类栏右侧的积木栏浮层；收起/隐藏时它被平移到左侧。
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
        // R73：与积木删除提示一致，按注入区可见边界收口，避免 flyout 原始
        // 高度把删除提示推过积木栏底部。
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

    isPointerOverPalette (clientX, clientY) {
        const rect = this.getPaletteClientRect();
        if (!rect) return false;
        return clientX >= rect.left && clientX <= rect.right &&
            clientY >= rect.top && clientY <= rect.bottom;
    }

    updateTrashOverlay (visible) {
        if (!visible) {
            if (this.trashOverlay && this.trashOverlay.parentNode) {
                this.trashOverlay.parentNode.removeChild(this.trashOverlay);
            }
            this.trashOverlay = null;
            return null;
        }
        const rect = this.getPaletteClientRect();
        if (!rect) return null;
        if (!this.trashOverlay) {
            const overlay = document.createElement('div');
            overlay.className = 'sky-codeframe-trash-overlay';
            overlay.setAttribute('aria-hidden', 'true');
            const icon = createSvgElement('svg', {
                'class': 'sky-codeframe-trash-icon',
                viewBox: '0 0 24 24',
                width: '30',
                height: '30',
                fill: 'none',
                stroke: 'currentColor',
                'stroke-width': '1.8',
                'stroke-linecap': 'round',
                'stroke-linejoin': 'round'
            });
            const path = createSvgElement('path', {
                d: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6'
            });
            icon.appendChild(path);
            overlay.appendChild(icon);
            const label = document.createElement('span');
            label.className = 'sky-codeframe-trash-label';
            label.textContent = '松开删除代码框';
            overlay.appendChild(label);
            document.body.appendChild(overlay);
            this.trashOverlay = overlay;
        }
        this.trashOverlay.style.left = `${Math.round(rect.left)}px`;
        this.trashOverlay.style.top = `${Math.round(rect.top)}px`;
        this.trashOverlay.style.width = `${Math.round(rect.width)}px`;
        this.trashOverlay.style.height = `${Math.round(rect.height)}px`;
        return this.trashOverlay;
    }

    hideTrashOverlay () {
        if (this.trashOverlay) this.updateTrashOverlay(false);
    }

    updateDeleteHover (state, clientX, clientY) {
        if (!state || state.kind !== 'move') return;
        const over = this.isPointerOverPalette(clientX, clientY);
        if (over === state.overDeleteArea) {
            if (over) this.updateTrashOverlay(true);
            return;
        }
        state.overDeleteArea = over;
        if (over) {
            this.updateTrashOverlay(true);
            this.setLayerStateClass('sky-codeframe-delete-ready', true);
        } else {
            this.hideTrashOverlay();
            this.setLayerStateClass('sky-codeframe-delete-ready', false);
        }
    }

    handleSvgPointerDown (event) {
        if (this.destroyed) return;
        if (this.createState) {
            if (event.button !== 0) return;
            const svg = this.getSvgRoot();
            if (!svg || !svg.contains(event.target)) return;
            event.stopPropagation();
            event.preventDefault();
            const point = this.clientToWorkspace(event.clientX, event.clientY);
            this.createState.phase = 'drag';
            this.createState.start = point;
            this.createState.current = point;
            this.createState.previewRect = {x: point.x, y: point.y, width: 0, height: 0};
            this.updateCreatePreview(this.createState.previewRect);
            return;
        }
        if (event.button !== 0) return;
        const frameEl = findFrameElement(event.target);
        if (!frameEl) {
            if (this.selectedFrameId) this.deselectFrame();
        }
    }

    handleSvgMouseDown (event) {
        if (this.destroyed) return;
        // 右键落在代码框上时只走代码框自己的菜单，不让 Blockly 手势再弹出工作区菜单。
        const frameEl = findFrameElement(event.target);
        if (!frameEl) return;
        if (event.button === 2) {
            event.stopPropagation();
            if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();
        }
    }

    handleWindowPointerMove (event) {
        if (this.destroyed) return;
        if (this.dragState) {
            const state = this.dragState;
            const dxPx = event.clientX - state.startClientX;
            const dyPx = event.clientY - state.startClientY;
            if (state.kind === 'move') {
                if (!state.moved && Math.hypot(dxPx, dyPx) < DRAG_THRESHOLD) return;
                const frame = this.frames && this.frames[state.frameId];
                if (!frame || frame.locked) {
                    this.cancelDrag();
                    return;
                }
                if (!state.moved) {
                    state.moved = true;
                    this.beginMoveDrag(state);
                }
                event.preventDefault();
                event.stopPropagation();
                const totalDx = dxPx / state.scale;
                const totalDy = dyPx / state.scale;
                const stepDx = totalDx - state.lastDx;
                const stepDy = totalDy - state.lastDy;
                state.lastDx = totalDx;
                state.lastDy = totalDy;
                frame.x = state.origX + totalDx;
                frame.y = state.origY + totalDy;
                this.moveBlocksStep(state, stepDx, stepDy);
                const transform = `translate(${frame.x},${frame.y})`;
                this.forEachFrameElement(frame.id, group => group.setAttribute('transform', transform));
                this.updateDeleteHover(state, event.clientX, event.clientY);
                return;
            }
            if (state.kind === 'resize') {
                if (!state.moved && Math.hypot(dxPx, dyPx) < DRAG_THRESHOLD) return;
                const frame = this.frames && this.frames[state.frameId];
                if (!frame || frame.locked) {
                    this.cancelDrag();
                    return;
                }
                state.moved = true;
                event.preventDefault();
                event.stopPropagation();
                const dx = dxPx / state.scale;
                const dy = dyPx / state.scale;
                let x = state.origX;
                let y = state.origY;
                let width = state.origWidth;
                let height = state.origHeight;
                if (state.handle.includes('e')) width = state.origWidth + dx;
                if (state.handle.includes('w')) {
                    width = state.origWidth - dx;
                    x = state.origX + dx;
                }
                if (state.handle.includes('s')) height = state.origHeight + dy;
                if (state.handle.includes('n')) {
                    height = state.origHeight - dy;
                    y = state.origY + dy;
                }
                if (width < MIN_FRAME_SIZE) {
                    if (state.handle.includes('w')) x = state.origX + state.origWidth - MIN_FRAME_SIZE;
                    width = MIN_FRAME_SIZE;
                }
                if (height < MIN_FRAME_SIZE) {
                    if (state.handle.includes('n')) y = state.origY + state.origHeight - MIN_FRAME_SIZE;
                    height = MIN_FRAME_SIZE;
                }
                frame.x = x;
                frame.y = y;
                frame.width = width;
                frame.height = height;
                this.forEachFrameElement(frame.id, group => this.layoutFrameElement(frame, group, this.getScale()));
                return;
            }
        }
        if (this.createState && this.createState.phase === 'drag') {
            event.preventDefault();
            event.stopPropagation();
            const point = this.clientToWorkspace(event.clientX, event.clientY);
            this.createState.current = point;
            const start = this.createState.start;
            const rect = {
                x: Math.min(start.x, point.x),
                y: Math.min(start.y, point.y),
                width: Math.abs(point.x - start.x),
                height: Math.abs(point.y - start.y)
            };
            this.createState.previewRect = rect;
            this.updateCreatePreview(rect);
        }
    }

    handleWindowPointerUp (event) {
        if (this.destroyed) return;
        if (event.type === 'pointercancel') {
            if (this.dragState) this.cancelDrag();
            return;
        }
        if (this.dragState) {
            const state = this.dragState;
            this.dragState = null;
            this.setLayerStateClass('sky-codeframe-moving', false);
            this.setLayerStateClass('sky-codeframe-delete-ready', false);
            this.hideTrashOverlay();
            if (state.kind === 'move') {
                const frame = this.frames && this.frames[state.frameId];
                if (!state.moved) {
                    if (state.clickAction === 'expand' && frame && !frame.locked && frame.collapsed) {
                        event.preventDefault();
                        event.stopPropagation();
                        this.toggleCollapsed(frame);
                    }
                    return;
                }
                event.preventDefault();
                event.stopPropagation();
                const Events = this.getBlocklyEvents();
                if (state.overDeleteArea && frame && !frame.locked) {
                    // 拖到积木栏松手：先在积木同步事件仍关闭时把拖动还原，
                    // 再按原坐标删除框与内部积木，Ctrl+Z 一次即可原样恢复。
                    frame.x = state.origX;
                    frame.y = state.origY;
                    this.moveBlocksStep(state, -state.lastDx, -state.lastDy);
                    if (state.eventsWasEnabled && Events) {
                        try {
                            Events.enable();
                        } catch (err) {
                            // ignore
                        }
                    }
                    this.lastSignature = '';
                    this.deleteFrame(frame);
                    return;
                }
                if (state.eventsWasEnabled && Events) {
                    try {
                        Events.enable();
                    } catch (err) {
                        // ignore
                    }
                }
                if (state.eventsWasEnabled && Events) {
                    const previousRecordUndo = Events.recordUndo;
                    this.internalMutationDepth += 1;
                    try {
                        Events.recordUndo = false;
                        for (const blockEvent of state.blockEvents) {
                            if (!blockEvent) continue;
                            try {
                                // BlockMove 在开始拖动时构造，recordUndo 已捕获为 true；
                                // 这里只用于同步 VM，不能再进原生撤销栈（框移动由下面的自定义事件统一记录）。
                                blockEvent.recordUndo = false;
                                blockEvent.recordNew();
                                Events.fire(blockEvent);
                            } catch (err) {
                                // ignore
                            }
                        }
                    } finally {
                        this.internalMutationDepth -= 1;
                        Events.recordUndo = previousRecordUndo;
                    }
                }
                this.markDirty();
                this.lastSignature = '';
                this.render(true);
                if (frame && state.historyBefore) {
                    const moveBlockIds = (frame.blocks || []).slice();
                    const after = this.makeHistoryState({frameIds: [frame.id], moveBlockIds});
                    this.fireFrameHistory('move', state.historyBefore, after);
                }
                return;
            }
            if (state.kind === 'resize') {
                if (!state.moved) return;
                event.preventDefault();
                event.stopPropagation();
                const frame = this.frames && this.frames[state.frameId];
                if (frame) this.reconcileResizeMembership(frame);
                this.markDirty();
                this.lastSignature = '';
                this.render(true);
                if (frame && state.historyBefore) {
                    const after = this.makeHistoryState({frameIds: [frame.id]});
                    this.fireFrameHistory('resize', state.historyBefore, after);
                }
            }
            return;
        }
        if (this.createState && this.createState.phase === 'drag') {
            const state = this.createState;
            this.createState = null;
            event.preventDefault();
            event.stopPropagation();
            const rect = state.previewRect;
            this.removeCreatePreview();
            this.setCreatingCursor(false);
            if (rect && rect.width >= MIN_FRAME_SIZE && rect.height >= MIN_FRAME_SIZE) {
                this.createFrameFromRect(rect);
            } else {
                this.lastSignature = '';
                this.render(true);
            }
        }
    }

    cancelDrag () {
        const state = this.dragState;
        if (!state) return;
        this.dragState = null;
        this.setLayerStateClass('sky-codeframe-moving', false);
        this.setLayerStateClass('sky-codeframe-delete-ready', false);
        this.hideTrashOverlay();
        const frame = this.frames && this.frames[state.frameId];
        if (state.kind === 'move' && state.moved && frame) {
            frame.x = state.origX;
            frame.y = state.origY;
            // 积木同步事件仍关闭时先还原内部积木，避免在撤销栈里留下多余移动。
            this.moveBlocksStep(state, -state.lastDx, -state.lastDy);
            if (state.eventsWasEnabled) {
                try {
                    this.Blockly.Events.enable();
                } catch (err) {
                    // ignore
                }
            }
        } else if (state.kind === 'resize' && state.moved && frame) {
            frame.x = state.origX;
            frame.y = state.origY;
            frame.width = state.origWidth;
            frame.height = state.origHeight;
        }
        this.lastSignature = '';
        this.render(true);
    }

    beginCreate () {
        if (this.destroyed || !this.ws || !this.target) return;
        this.closeMenu();
        this.cancelDrag();
        this.endRename(false);
        this.createState = {
            phase: 'waiting',
            start: null,
            current: null,
            previewRect: null
        };
        this.setCreatingCursor(true);
    }

    setCreatingCursor (enabled) {
        const injectionDiv = this.ws && this.ws.getInjectionDiv && this.ws.getInjectionDiv();
        if (injectionDiv && injectionDiv.classList) {
            injectionDiv.classList.toggle('sky-codeframe-creating', Boolean(enabled));
        }
    }

    cancelCreate () {
        if (!this.createState) return;
        this.createState = null;
        this.removeCreatePreview();
        this.setCreatingCursor(false);
        this.lastSignature = '';
        this.render(true);
    }

    renderPreviewLayers () {
        return [this.layer, this.overlayLayer].filter(Boolean);
    }

    updateCreatePreview (rect) {
        if (!this.layer) return;
        const layers = this.renderPreviewLayers();
        if (!layers.length) return;
        let preview = null;
        for (const layer of layers) {
            let item = layer.querySelector('.sky-codeframe-create-preview');
            if (!item) {
                item = createSvgElement('rect', {class: 'sky-codeframe-create-preview'});
                layer.appendChild(item);
            }
            preview = item;
        }
        if (!preview) return;
        const s = this.getScale();
        for (const layer of layers) {
            const item = layer.querySelector('.sky-codeframe-create-preview');
            if (!item) continue;
            item.setAttribute('x', String(rect.x));
            item.setAttribute('y', String(rect.y));
            item.setAttribute('width', String(Math.max(0, rect.width)));
            item.setAttribute('height', String(Math.max(0, rect.height)));
            item.setAttribute('rx', String(8 / s));
            item.setAttribute('stroke-width', String(1.5 / s));
            item.setAttribute('stroke-dasharray', `${5 / s} ${4 / s}`);
        }
        this.renderedCount = this.layer.childElementCount;
    }

    removeCreatePreview () {
        if (!this.layer) return;
        for (const layer of this.renderPreviewLayers()) {
            const preview = layer.querySelector('.sky-codeframe-create-preview');
            if (preview && preview.parentNode) {
                preview.parentNode.removeChild(preview);
            }
        }
        this.renderedCount = this.layer.childElementCount;
    }

    blockStackOverlapsRect (block, rect, minRatio) {
        if (!block) return false;
        const ratio = typeof minRatio === 'number' ? minRatio : 0.1;
        const blocks = block.getDescendants ? block.getDescendants(false) : [block];
        for (const item of blocks) {
            if (!item || (item.isShadow && item.isShadow()) ||
                (item.isInsertionMarker && item.isInsertionMarker())) continue;
            const blockRect = this.getBlockRect(item);
            if (!blockRect) continue;
            const left = Math.max(rect.x, blockRect.x);
            const top = Math.max(rect.y, blockRect.y);
            const right = Math.min(rect.x + rect.width, blockRect.x + blockRect.width);
            const bottom = Math.min(rect.y + rect.height, blockRect.y + blockRect.height);
            if (right <= left || bottom <= top) continue;
            if (ratio <= 0) return true;
            const intersection = (right - left) * (bottom - top);
            const blockArea = Math.max(1, blockRect.width * blockRect.height);
            if (intersection / blockArea >= ratio) return true;
        }
        return false;
    }

    reconcileResizeMembership (frame) {
        if (!frame || frame.locked || frame.collapsed || !this.ws || this.ws.isDisposed) return;
        const frames = this.frames || {};
        const ownerById = new Map();
        for (const id of Object.keys(frames)) {
            const other = frames[id];
            if (!other || other === frame) continue;
            for (const blockId of (other.blocks || [])) ownerById.set(blockId, other.id);
        }
        let changed = false;
        const oldBlocks = Array.isArray(frame.blocks) ? frame.blocks.slice() : [];
        const kept = [];
        const evicted = [];
        for (const blockId of oldBlocks) {
            const block = this.getTopBlock(blockId);
            if (block && this.blockStackOverlapsRect(block, frame, 0)) {
                kept.push(blockId);
                ownerById.set(blockId, frame.id);
            } else {
                evicted.push(blockId);
            }
        }
        if (evicted.length) {
            removeAssignments(this.target, evicted);
            changed = true;
        }
        frame.blocks = kept;
        const topBlocks = this.ws.getTopBlocks(true).filter(block => (
            block && !block.isInFlyout &&
            !(block.isInsertionMarker && block.isInsertionMarker()) &&
            !(block.isShadow && block.isShadow())
        ));
        for (const block of topBlocks) {
            if (ownerById.has(block.id)) continue;
            if (!this.blockStackOverlapsRect(block, frame, 0)) continue;
            frame.blocks.push(block.id);
            ownerById.set(block.id, frame.id);
            this.assignBlockToFrameFile(frame, block.id);
            changed = true;
        }
        if (changed) {
            this.markDirty();
            this.lastSignature = '';
        }
    }

    createFrameFromRect (rect) {
        if (!this.target) return;
        const frames = this.frames || (this.frames = {});
        const owned = new Set();
        for (const id of Object.keys(frames)) {
            const frame = frames[id];
            if (!frame) continue;
            for (const blockId of (frame.blocks || [])) owned.add(blockId);
        }
        const claimedBlocks = [];
        const topBlocks = this.ws.getTopBlocks(true).filter(block => (
            block && !block.isInFlyout &&
            !(block.isInsertionMarker && block.isInsertionMarker()) &&
            !(block.isShadow && block.isShadow())
        ));
        for (const block of topBlocks) {
            if (owned.has(block.id)) continue;
            if (this.blockStackOverlapsRect(block, rect)) claimedBlocks.push(block);
        }
        const frame = {
            id: makeFrameId(frames),
            title: DEFAULT_TITLE,
            color: DEFAULT_COLOR,
            locked: false,
            collapsed: false,
            blocks: claimedBlocks.map(block => block.id),
            x: rect.x,
            y: rect.y,
            width: Math.max(MIN_FRAME_SIZE, rect.width),
            height: Math.max(MIN_FRAME_SIZE, rect.height)
        };
        if (claimedBlocks.length) {
            this.fitFrameToMembersGrowOnly(frame);
        }
        const before = this.makeHistoryState({frameIds: [frame.id]});
        const codeFiles = this.getCodeFiles();
        if (codeFiles) {
            if (!codeFiles.assign || typeof codeFiles.assign !== 'object') codeFiles.assign = {};
            const fileId = this.getFileIdForFrame(this.target, frame) || codeFiles.files[0].id;
            if (fileId) {
                codeFiles.assign[frame.id] = fileId;
                for (const blockId of frame.blocks) {
                    codeFiles.assign[blockId] = fileId;
                }
            }
        }
        frames[frame.id] = frame;
        this.selectedFrameId = frame.id;
        this.markDirty();
        this.lastSignature = '';
        this.render(true);
        const after = this.makeHistoryState({frameIds: [frame.id]});
        this.fireFrameHistory('create', before, after);
    }

    // R58：把多选中的积木整体创建为一个代码框，自动排版并调整框尺寸（单条撤销记录）。
    createFrameForBlocks (blocks) {
        if (!this.target || !this.ws || this.ws.isDisposed) return null;
        const selectedBlocks = Array.isArray(blocks) ? blocks : [];
        if (!selectedBlocks.length) return null;
        const frames = this.frames || (this.frames = {});
        const owned = new Set();
        for (const id of Object.keys(frames)) {
            const frame = frames[id];
            if (!frame) continue;
            for (const blockId of (frame.blocks || [])) owned.add(blockId);
        }
        const roots = [];
        const seen = new Set();
        for (const block of selectedBlocks) {
            if (!block || block.workspace !== this.ws) continue;
            if (block.isInFlyout) continue;
            if (block.isShadow && block.isShadow()) continue;
            if (block.isInsertionMarker && block.isInsertionMarker()) continue;
            let root = block;
            try {
                while (root && typeof root.getParent === 'function' && root.getParent()) {
                    root = root.getParent();
                }
            } catch (err) {
                root = block;
            }
            if (!root || root.workspace !== this.ws || root.isInFlyout) continue;
            if ((root.isShadow && root.isShadow()) ||
                (root.isInsertionMarker && root.isInsertionMarker())) continue;
            if (owned.has(root.id) || seen.has(root.id)) continue;
            seen.add(root.id);
            roots.push(root);
        }
        if (!roots.length) return null;

        let left = Infinity;
        let top = Infinity;
        let right = -Infinity;
        let bottom = -Infinity;
        for (const root of roots) {
            const rect = this.getBlockRect(root);
            if (!rect) continue;
            left = Math.min(left, rect.x);
            top = Math.min(top, rect.y);
            right = Math.max(right, rect.x + rect.width);
            bottom = Math.max(bottom, rect.y + rect.height);
        }
        if (!Number.isFinite(left) || !Number.isFinite(top) ||
            !Number.isFinite(right) || !Number.isFinite(bottom)) {
            return null;
        }

        const rootIds = roots.map(block => block.id);
        const before = this.makeHistoryState({moveBlockIds: rootIds});
        const frame = {
            id: makeFrameId(frames),
            title: DEFAULT_TITLE,
            color: DEFAULT_COLOR,
            locked: false,
            collapsed: false,
            blocks: rootIds.slice(),
            x: left - ARRANGE_PADDING,
            y: top - ARRANGE_PADDING,
            width: Math.max(MIN_FRAME_SIZE, right - left + (ARRANGE_PADDING * 2)),
            height: Math.max(MIN_FRAME_SIZE, bottom - top + (ARRANGE_PADDING * 2))
        };

        const Events = this.getBlocklyEvents();
        const previousRecordUndo = Events ? Events.recordUndo : true;
        try {
            if (Events) Events.recordUndo = false;
            this.internalMutationDepth += 1;
            try {
                this.layoutFrameBlocks(frame);
            } finally {
                this.internalMutationDepth -= 1;
            }
        } finally {
            if (Events) Events.recordUndo = previousRecordUndo;
        }

        const codeFiles = this.getCodeFiles();
        if (codeFiles) {
            if (!codeFiles.assign || typeof codeFiles.assign !== 'object') codeFiles.assign = {};
            const fileId = this.getFileIdForFrame(this.target, frame) || codeFiles.files[0].id;
            if (fileId) {
                codeFiles.assign[frame.id] = fileId;
                for (const blockId of frame.blocks) {
                    codeFiles.assign[blockId] = fileId;
                }
            }
        }
        frames[frame.id] = frame;
        this.selectedFrameId = frame.id;
        this.markDirty();
        this.lastSignature = '';
        this.render(true);
        const after = this.makeHistoryState({frameIds: [frame.id], moveBlockIds: rootIds});
        this.fireFrameHistory('create', before, after);
        return frame;
    }

    handleFrameContextMenu (event, frame) {
        if (!frame || this.destroyed) return;
        event.preventDefault();
        event.stopPropagation();
        this.selectFrame(frame.id);
        this.openFrameMenu(frame, event.clientX, event.clientY, event);
    }

    getFrameMenuElement () {
        const widgetDiv = this.Blockly && this.Blockly.WidgetDiv && this.Blockly.WidgetDiv.DIV;
        if (!widgetDiv) return null;
        const menus = widgetDiv.querySelectorAll('.blocklyContextMenu');
        for (const menu of menus) {
            if (menu.getAttribute('data-sky-codeframe-menu') === '1') return menu;
        }
        return null;
    }

    closeMenu () {
        this.closeColorPicker();
        if (!this.getFrameMenuElement()) return;
        try {
            if (this.Blockly.ContextMenu && typeof this.Blockly.ContextMenu.hide === 'function') {
                this.Blockly.ContextMenu.hide();
            }
        } catch (err) {
            try {
                if (this.Blockly.WidgetDiv && typeof this.Blockly.WidgetDiv.hide === 'function') {
                    this.Blockly.WidgetDiv.hide();
                }
            } catch (innerErr) {
                // ignore
            }
        }
    }

    showToast (message, duration = 1800) {
        if (!message) return;
        const bs = this.Blockly && this.Blockly.__skyBlockSelection;
        if (bs && typeof bs.showToast === 'function') {
            bs.showToast(message, duration);
            return;
        }
        document.querySelectorAll('.sky-codeframe-toast').forEach(el => {
            if (el.parentNode) el.parentNode.removeChild(el);
        });
        if (this.toastEl && this.toastEl.parentNode) {
            this.toastEl.parentNode.removeChild(this.toastEl);
        }
        const toast = document.createElement('div');
        toast.className = 'sky-codeframe-toast';
        toast.setAttribute('role', 'status');
        toast.setAttribute('aria-live', 'polite');
        toast.textContent = message;
        document.body.appendChild(toast);
        this.toastEl = toast;
        if (this.toastTimer) clearTimeout(this.toastTimer);
        const timeout = duration > 0 ? duration : 1800;
        this.toastTimer = window.setTimeout(() => {
            this.toastTimer = null;
            if (this.toastEl === toast && toast.parentNode) {
                toast.parentNode.removeChild(toast);
            }
            if (this.toastEl === toast) this.toastEl = null;
        }, timeout);
    }

    buildFrameExportSvg (frame) {
        if (!frame || !this.ws) return null;
        const svg = createSvgElement('svg', {
            xmlns: SVG_NS,
            'xmlns:xlink': 'http://www.w3.org/1999/xlink',
            version: '1.1'
        });
        const bs = this.Blockly && this.Blockly.__skyBlockSelection;
        if (bs && typeof bs.copyEditorThemeVars === 'function') {
            try {
                bs.copyEditorThemeVars(svg);
            } catch (err) {
                // ignore
            }
        }
        let exportStyle = null;
        if (bs && typeof bs.makeExportStyle === 'function') {
            try {
                exportStyle = bs.makeExportStyle();
            } catch (err) {
                exportStyle = null;
            }
        }
        if (!exportStyle) {
            exportStyle = createSvgElement('style');
            exportStyle.textContent =
                '.blocklyText{font-family:"Helvetica Neue",Helvetica,"PingFang SC","Microsoft YaHei",sans-serif;font-size:11pt;font-weight:bold;fill:#ffffff;} ' +
                '.blocklyDropdownText{fill:#ffffff !important;}';
        }
        svg.appendChild(exportStyle);

        const rgb = colorToRgb(frame.color);
        const headerH = HEADER_H;
        const width = Math.max(MIN_FRAME_SIZE, Number(frame.width) || MIN_FRAME_SIZE);
        const height = Math.max(MIN_FRAME_SIZE, Number(frame.height) || MIN_FRAME_SIZE);
        const root = createSvgElement('g');

        const chrome = createSvgElement('g', {class: 'sky-codeframe-export-chrome'});
        const body = createSvgElement('rect', {
            x: '0',
            y: String(headerH),
            width: String(width),
            height: String(height),
            rx: '10',
            fill: `rgb(${rgb.triple})`,
            'fill-opacity': '0.12',
            stroke: `rgb(${rgb.triple})`,
            'stroke-opacity': '0.42',
            'stroke-width': '1.25'
        });
        if (frame.locked) {
            body.setAttribute('stroke-dasharray', '4 3');
        }
        chrome.appendChild(body);
        const triangle = createSvgElement('polygon', {
            points: '8,11 17,11 12.5,18',
            fill: `rgb(${rgb.triple})`
        });
        chrome.appendChild(triangle);
        const title = createSvgElement('text', {
            x: '24',
            y: '14',
            'dominant-baseline': 'central',
            fill: '#4b5059',
            'font-family': '"Helvetica Neue", Helvetica, "PingFang SC", "Microsoft YaHei", sans-serif',
            'font-size': '13',
            'font-weight': '600'
        });
        title.textContent = frame.title || DEFAULT_TITLE;
        chrome.appendChild(title);
        if (frame.locked) {
            const lockIcon = createSvgElement('path', {
                d: 'M5 7V5a3 3 0 0 1 6 0v2 M4 7h8v6H4z',
                transform: `translate(${Math.max(4, width - 26)},5)`,
                fill: 'none',
                stroke: '#6b7280',
                'stroke-width': '1.4',
                'stroke-linecap': 'round',
                'stroke-linejoin': 'round'
            });
            chrome.appendChild(lockIcon);
        }
        root.appendChild(chrome);

        const blocksGroup = createSvgElement('g', {class: 'sky-codeframe-export-blocks'});
        const originX = Number(frame.x) || 0;
        const originY = (Number(frame.y) || 0) - headerH;
        for (const blockId of (frame.blocks || [])) {
            const block = this.getTopBlock(blockId);
            if (!block) continue;
            const svgRoot = block.getSvgRoot && block.getSvgRoot();
            if (!svgRoot) continue;
            let xy;
            try {
                xy = block.getRelativeToSurfaceXY();
            } catch (err) {
                continue;
            }
            const clone = svgRoot.cloneNode(true);
            if (clone.classList) {
                clone.classList.remove('blocklySelected');
                clone.classList.remove('blocklyDragging');
            }
            for (const selectedNode of clone.querySelectorAll('.blocklySelected, .blocklyDragging')) {
                selectedNode.classList.remove('blocklySelected');
                selectedNode.classList.remove('blocklyDragging');
            }
            for (const decorNode of clone.querySelectorAll(
                '.sky-block-select-outline, .sky-block-select-box'
            )) {
                if (decorNode.parentNode) decorNode.parentNode.removeChild(decorNode);
            }
            if (clone.style) {
                clone.style.display = '';
                clone.style.pointerEvents = '';
            }
            for (const node of clone.querySelectorAll('*')) {
                if (node.style && node.style.display === 'none') node.style.display = '';
                if (node.style) node.style.pointerEvents = '';
            }
            clone.setAttribute('transform',
                `translate(${xy.x - originX}, ${xy.y - originY})`);
            blocksGroup.appendChild(clone);
        }
        root.appendChild(blocksGroup);
        svg.appendChild(root);

        svg.style.cssText = 'position:fixed;left:-10000px;top:0;visibility:hidden;pointer-events:none;';
        document.body.appendChild(svg);
        let bbox;
        try {
            bbox = root.getBBox();
        } catch (err) {
            bbox = {x: 0, y: 0, width, height: height + headerH};
        }
        document.body.removeChild(svg);
        svg.style.cssText = '';
        if (!bbox || !(bbox.width > 0) || !(bbox.height > 0)) {
            bbox = {x: 0, y: 0, width, height: height + headerH};
        }
        const pad = 24;
        const viewX = Math.floor(bbox.x - pad);
        const viewY = Math.floor(bbox.y - pad);
        const viewW = Math.max(1, Math.ceil(bbox.width + (pad * 2)));
        const viewH = Math.max(1, Math.ceil(bbox.height + (pad * 2)));
        const bg = createSvgElement('rect', {
            x: String(viewX),
            y: String(viewY),
            width: String(viewW),
            height: String(viewH),
            fill: '#ffffff'
        });
        svg.insertBefore(bg, root);
        svg.setAttribute('width', String(viewW));
        svg.setAttribute('height', String(viewH));
        svg.setAttribute('viewBox', `${viewX} ${viewY} ${viewW} ${viewH}`);
        return {svg, width: viewW, height: viewH};
    }

    async buildFrameSvgResult (frame, isPng) {
        const result = this.buildFrameExportSvg(frame);
        if (!result) return null;
        const {svg} = result;
        let width = Math.max(1, result.width);
        let height = Math.max(1, result.height);
        if (isPng) {
            const scale = Math.min(2, 8192 / Math.max(width, height));
            width = Math.max(1, Math.round(width * scale));
            height = Math.max(1, Math.round(height * scale));
            svg.setAttribute('width', String(width));
            svg.setAttribute('height', String(height));
        }
        const bs = this.Blockly && this.Blockly.__skyBlockSelection;
        if (bs && typeof bs.inlineExternalImages === 'function') {
            try {
                await bs.inlineExternalImages(svg);
            } catch (err) {
                // ignore
            }
        }
        try {
            svg.querySelectorAll('text').forEach(text => {
                if (text.innerHTML) text.innerHTML = text.innerHTML.replace(/&nbsp;/g, ' ');
            });
        } catch (err) {
            // ignore
        }
        return {
            svg,
            width,
            height,
            svgText: new XMLSerializer().serializeToString(svg)
        };
    }

    async buildFrameSvgString (frame, isPng = false) {
        const result = await this.buildFrameSvgResult(frame, isPng);
        return result ? result.svgText : null;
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

    downloadFrameBlob (filename, blob) {
        const bs = this.Blockly && this.Blockly.__skyBlockSelection;
        if (bs && typeof bs.downloadBlob === 'function') {
            bs.downloadBlob(filename, blob);
            return;
        }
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

    buildFrameClipboardXml (frame) {
        if (!frame || !this.ws) return null;
        const Xml = this.Blockly && this.Blockly.Xml;
        if (!Xml || typeof Xml.blockToDomWithXY !== 'function') return null;
        const wrapper = document.createElement('xml');
        wrapper.setAttribute('data-sky-codeframe', '1');
        wrapper.setAttribute('data-title', String(frame.title || DEFAULT_TITLE));
        wrapper.setAttribute('data-color', String(frame.color || DEFAULT_COLOR));
        wrapper.setAttribute('data-x', String(Math.round(Number(frame.x) || 0)));
        wrapper.setAttribute('data-y', String(Math.round(Number(frame.y) || 0)));
        wrapper.setAttribute('data-width', String(Math.max(MIN_FRAME_SIZE, Number(frame.width) || MIN_FRAME_SIZE)));
        wrapper.setAttribute('data-height', String(Math.max(MIN_FRAME_SIZE, Number(frame.height) || MIN_FRAME_SIZE)));
        wrapper.setAttribute('data-collapsed', frame.collapsed ? '1' : '0');
        const sourceFileId = this.getFileIdForFrame(this.target, frame);
        if (sourceFileId) wrapper.setAttribute('data-file-id', String(sourceFileId));
        for (const blockId of (frame.blocks || [])) {
            const block = this.getTopBlock(blockId);
            if (!block) continue;
            try {
                const dom = Xml.blockToDomWithXY(block, true);
                dom.removeAttribute('id');
                for (const child of Array.from(dom.querySelectorAll('block, shadow'))) {
                    child.removeAttribute('id');
                }
                wrapper.appendChild(dom);
            } catch (err) {
                console.warn('序列化代码框内积木失败', err);
            }
        }
        return wrapper;
    }

    rememberFrameClipboard (wrapper) {
        if (!wrapper) return;
        this.Blockly.clipboardXml_ = wrapper;
        this.Blockly.clipboardSource_ = this.ws;
    }

    async exportFrame (frame, format, asCopy) {
        this.closeMenu();
        if (!frame) return;
        const isPng = format === 'png';
        // 在异步导出前同步快照代码框（元数据 + 内部积木），复制成功后同步到 Blockly 内部剪贴板，
        // 保证「复制为 SVG / PNG」后仍可在编辑器内 Ctrl+V 粘贴出代码框。
        const frameClipboardXml = asCopy ? this.buildFrameClipboardXml(frame) : null;
        let result = null;
        try {
            result = await this.buildFrameSvgResult(frame, isPng);
        } catch (err) {
            console.error('Failed to prepare code frame export:', err);
        }
        if (!result) {
            if (!asCopy) this.showToast(isPng ? '导出 PNG 失败' : '导出 SVG 失败');
            return;
        }
        if (asCopy) {
            if (!isPng) {
                const ok = await this.copyTextToClipboard(result.svgText);
                if (ok) this.rememberFrameClipboard(frameClipboardXml);
                this.showToast(ok ? '已复制 SVG' : '复制 SVG 失败');
                return;
            }
            let blob = null;
            try {
                blob = await this.svgToPngBlob(result.svgText, result.width, result.height);
            } catch (err) {
                console.error('Failed to rasterize code frame as PNG:', err);
            }
            const ok = await this.copyPngBlob(blob);
            if (ok) this.rememberFrameClipboard(frameClipboardXml);
            return;
        }
        const safeTitle = String(frame.title || DEFAULT_TITLE)
            .replace(/[\\/:*?"<>|\s]+/g, '_')
            .replace(/^_+|_+$/g, '')
            .slice(0, 60) || '代码框';
        if (!isPng) {
            const blob = new Blob([result.svgText], {type: 'image/svg+xml;charset=utf-8'});
            this.downloadFrameBlob(`${safeTitle}.svg`, blob);
            this.showToast('已导出 SVG');
            return;
        }
        let blob = null;
        try {
            blob = await this.svgToPngBlob(result.svgText, result.width, result.height);
        } catch (err) {
            console.error('Failed to rasterize code frame as PNG:', err);
        }
        if (!blob) {
            this.showToast('导出 PNG 失败');
            return;
        }
        this.downloadFrameBlob(`${safeTitle}.png`, blob);
        this.showToast('已导出 PNG');
    }

    async exportFrameSvg (frame, asCopy) {
        return this.exportFrame(frame, 'svg', asCopy);
    }

    openFrameMenu (frame, clientX, clientY, sourceEvent) {
        this.closeMenu();
        if (!frame || this.destroyed) return;
        const ContextMenu = this.Blockly && this.Blockly.ContextMenu;
        if (!ContextMenu || typeof ContextMenu.show !== 'function') return;

        const items = [];
        const pushSection = sectionItems => {
            const clean = sectionItems.filter(Boolean);
            if (!clean.length) return;
            if (items.length) clean[0] = {...clean[0], separator: true};
            items.push(...clean);
        };
        const runAction = action => () => {
            this.closeMenu();
            try {
                action();
            } catch (err) {
                console.error('Code frame menu action error:', err);
            }
        };
        const createExportSubmenu = () => ({
            text: '导出',
            enabled: false,
            separator: false,
            _skySubmenu: [
                {
                    text: '导出为 SVG',
                    enabled: true,
                    separator: false,
                    callback: runAction(() => { this.exportFrame(frame, 'svg', false); })
                },
                {
                    text: '导出为 PNG',
                    enabled: true,
                    separator: false,
                    callback: runAction(() => { this.exportFrame(frame, 'png', false); })
                },
                {
                    text: '复制为 SVG',
                    enabled: true,
                    separator: false,
                    callback: runAction(() => { this.exportFrame(frame, 'svg', true); })
                },
                {
                    text: '复制为 PNG',
                    enabled: true,
                    separator: false,
                    callback: runAction(() => { this.exportFrame(frame, 'png', true); })
                }
            ]
        });

        if (frame.locked) {
            pushSection([{
                text: '解锁',
                enabled: true,
                separator: false,
                callback: runAction(() => this.toggleLocked(frame))
            }]);
        } else {
            const hasBlocks = (frame.blocks || []).some(blockId => !!this.getTopBlock(blockId));
            const canArrange = !frame.collapsed && hasBlocks;
            const canFit = !frame.collapsed && hasBlocks;
            pushSection([
                {
                    text: '复制',
                    enabled: true,
                    separator: false,
                    callback: runAction(() => this.duplicateFrame(frame))
                },
                {
                    text: frame.collapsed ? '展开' : '折叠',
                    enabled: true,
                    separator: false,
                    callback: runAction(() => this.toggleCollapsed(frame))
                },
                {
                    text: '整理积木',
                    enabled: canArrange,
                    separator: false,
                    callback: runAction(() => this.arrangeFrame(frame))
                },
                {
                    text: '贴合内容',
                    enabled: canFit,
                    separator: false,
                    callback: runAction(() => this.fitFrameToContents(frame))
                }
            ]);
            pushSection([{
                text: '颜色',
                enabled: false,
                separator: false,
                _skyCustomRender: itemElt => this.renderColorPickerItem(itemElt, frame)
            }]);
            pushSection([
                {
                    text: '锁定',
                    enabled: true,
                    separator: false,
                    callback: runAction(() => this.toggleLocked(frame))
                },
                {
                    text: '删除',
                    enabled: true,
                    separator: false,
                    _skyDanger: true,
                    callback: runAction(() => this.deleteFrame(frame))
                }
            ]);
        }
        // R58：唯一「导出」二级菜单（导出/复制 SVG、PNG），固定在菜单最后。
        pushSection([createExportSubmenu()]);

        const menuEvent = (
            sourceEvent &&
            typeof sourceEvent.clientX === 'number' &&
            typeof sourceEvent.clientY === 'number'
        ) ? sourceEvent : {
            clientX,
            clientY,
            target: document.body,
            preventDefault () {},
            stopPropagation () {}
        };
        ContextMenu.show(menuEvent, items, false, {skipInjections: true});
        let menuEl = null;
        if (this.Blockly.WidgetDiv && this.Blockly.WidgetDiv.DIV) {
            menuEl = this.Blockly.WidgetDiv.DIV.querySelector('.blocklyContextMenu');
        }
        if (menuEl) {
            menuEl.setAttribute('data-sky-codeframe-menu', '1');
            menuEl.setAttribute('data-frame-id', frame.id);
        }
    }

    renderColorPickerItem (itemElt, frame) {
        if (!itemElt) return;
        itemElt.innerHTML = '';
        itemElt.classList.remove('goog-menuitem-disabled');
        itemElt.classList.add('sky-codeframe-color-item');
        itemElt.removeAttribute('aria-disabled');
        itemElt.setAttribute('role', 'presentation');

        const row = document.createElement('div');
        row.className = 'sky-codeframe-color-row';
        const stop = event => event.stopPropagation();
        row.addEventListener('pointerdown', stop);
        row.addEventListener('mousedown', stop);
        row.addEventListener('click', stop);
        row.addEventListener('contextmenu', event => {
            event.preventDefault();
            event.stopPropagation();
        });

        const label = document.createElement('span');
        label.className = 'sky-codeframe-color-label';
        label.textContent = '颜色';
        row.appendChild(label);

        const currentColor = colorToRgb(frame.color).triple;
        FRAME_COLORS.forEach((color, index) => {
            const swatch = document.createElement('button');
            swatch.type = 'button';
            swatch.className = `sky-codeframe-swatch${
                currentColor === color ? ' sky-codeframe-swatch-active' : ''}`;
            swatch.style.backgroundColor = `rgb(${color})`;
            swatch.title = COLOR_NAMES[index] || color;
            swatch.setAttribute('aria-label', `颜色：${COLOR_NAMES[index] || color}`);
            swatch.addEventListener('click', event => {
                event.preventDefault();
                event.stopPropagation();
                this.closeMenu();
                this.setFrameColor(frame, color);
            });
            row.appendChild(swatch);
        });

        const customSwatch = document.createElement('button');
        customSwatch.type = 'button';
        customSwatch.className = 'sky-codeframe-swatch sky-codeframe-swatch-custom';
        customSwatch.title = '自定义颜色';
        customSwatch.setAttribute('aria-label', '自定义颜色');
        customSwatch.textContent = '+';
        customSwatch.addEventListener('click', event => {
            event.preventDefault();
            event.stopPropagation();
            if (this.colorPopover && this.colorPopover.anchor === customSwatch) {
                this.closeColorPicker();
                return;
            }
            this.openColorPicker(frame, customSwatch);
        });
        row.appendChild(customSwatch);

        itemElt.appendChild(row);
    }

    openColorPicker (frame, anchorEl) {
        if (!frame || !anchorEl || this.destroyed) return;
        this.closeColorPicker();

        const initial = colorToRgb(frame.color);
        const initialHsv = rgbToHsv(initial);
        let hue = initialHsv.h;
        let sat = initialHsv.s;
        let val = initialHsv.v;

        const popover = document.createElement('div');
        popover.className = 'sky-codeframe-color-popover';
        popover.setAttribute('role', 'dialog');
        popover.setAttribute('aria-label', '自定义颜色');
        popover.setAttribute('data-frame-id', frame.id);
        ['pointerdown', 'mousedown', 'click', 'contextmenu'].forEach(type => {
            popover.addEventListener(type, event => event.stopPropagation());
        });

        const head = document.createElement('div');
        head.className = 'sky-codeframe-cp-head';
        const title = document.createElement('span');
        title.className = 'sky-codeframe-cp-title';
        title.textContent = '自定义颜色';
        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'sky-codeframe-cp-close';
        closeBtn.setAttribute('aria-label', '关闭');
        closeBtn.innerHTML =
            '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" ' +
            'fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
        head.appendChild(title);
        head.appendChild(closeBtn);
        popover.appendChild(head);

        const svArea = document.createElement('div');
        svArea.className = 'sky-codeframe-cp-sv';
        const svThumb = document.createElement('div');
        svThumb.className = 'sky-codeframe-cp-thumb';
        svArea.appendChild(svThumb);
        popover.appendChild(svArea);

        const hueBar = document.createElement('div');
        hueBar.className = 'sky-codeframe-cp-hue';
        const hueThumb = document.createElement('div');
        hueThumb.className = 'sky-codeframe-cp-thumb sky-codeframe-cp-hue-thumb';
        hueBar.appendChild(hueThumb);
        popover.appendChild(hueBar);

        const previewRow = document.createElement('div');
        previewRow.className = 'sky-codeframe-cp-preview-row';
        const preview = document.createElement('span');
        preview.className = 'sky-codeframe-cp-preview';
        preview.setAttribute('aria-hidden', 'true');
        const hexInput = document.createElement('input');
        hexInput.type = 'text';
        hexInput.className = 'sky-codeframe-cp-hex';
        hexInput.maxLength = 7;
        hexInput.spellcheck = false;
        hexInput.autocomplete = 'off';
        hexInput.setAttribute('aria-label', '十六进制颜色');
        previewRow.appendChild(preview);
        previewRow.appendChild(hexInput);
        popover.appendChild(previewRow);

        const actions = document.createElement('div');
        actions.className = 'sky-codeframe-cp-actions';
        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'sky-codeframe-cp-btn';
        cancelBtn.textContent = '取消';
        const applyBtn = document.createElement('button');
        applyBtn.type = 'button';
        applyBtn.className = 'sky-codeframe-cp-btn sky-codeframe-cp-btn-primary';
        applyBtn.textContent = '应用';
        actions.appendChild(cancelBtn);
        actions.appendChild(applyBtn);
        popover.appendChild(actions);

        const sync = (updateInput = true) => {
            const rgb = hsvToRgb(hue, sat, val);
            const pure = hsvToRgb(hue, 1, 1);
            svArea.style.background = [
                'linear-gradient(to top, #000, rgba(0, 0, 0, 0))',
                `linear-gradient(to right, #fff, rgb(${pure.r}, ${pure.g}, ${pure.b}))`
            ].join(', ');
            svThumb.style.left = `${sat * 100}%`;
            svThumb.style.top = `${(1 - val) * 100}%`;
            hueThumb.style.left = `${(hue / 360) * 100}%`;
            preview.style.backgroundColor = `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`;
            if (updateInput && document.activeElement !== hexInput) {
                hexInput.value = rgbToHex(rgb);
            }
        };

        const applyColor = () => {
            const rgb = hsvToRgb(hue, sat, val);
            const normalized = `${rgb.r}, ${rgb.g}, ${rgb.b}`;
            this.closeColorPicker();
            this.closeMenu();
            this.setFrameColor(frame, normalized);
        };

        const startDrag = (event, moveHandler) => {
            if (event.button !== 0) return;
            event.preventDefault();
            event.stopPropagation();
            const onMove = evt => {
                evt.preventDefault();
                moveHandler(evt);
            };
            const onUp = () => {
                window.removeEventListener('pointermove', onMove, true);
                window.removeEventListener('pointerup', onUp, true);
                window.removeEventListener('pointercancel', onUp, true);
            };
            window.addEventListener('pointermove', onMove, true);
            window.addEventListener('pointerup', onUp, true);
            window.addEventListener('pointercancel', onUp, true);
            moveHandler(event);
        };

        svArea.addEventListener('pointerdown', event => {
            startDrag(event, evt => {
                const rect = svArea.getBoundingClientRect();
                sat = clampNumber((evt.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
                val = clampNumber(1 - ((evt.clientY - rect.top) / Math.max(1, rect.height)), 0, 1);
                sync();
            });
        });

        hueBar.addEventListener('pointerdown', event => {
            startDrag(event, evt => {
                const rect = hueBar.getBoundingClientRect();
                const ratio = clampNumber((evt.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
                hue = ratio >= 1 ? 359.999 : ratio * 360;
                sync();
            });
        });

        hexInput.addEventListener('input', () => {
            const normalized = normalizeColor(hexInput.value);
            if (!normalized) return;
            const parts = normalized.split(',').map(Number);
            const next = rgbToHsv({r: parts[0], g: parts[1], b: parts[2]});
            hue = next.h;
            sat = next.s;
            val = next.v;
            sync(false);
        });
        hexInput.addEventListener('blur', () => sync(true));
        hexInput.addEventListener('keydown', event => {
            event.stopPropagation();
            if (event.key === 'Enter') {
                event.preventDefault();
                applyColor();
            }
        });

        closeBtn.addEventListener('click', event => {
            event.preventDefault();
            event.stopPropagation();
            this.closeColorPicker();
        });
        cancelBtn.addEventListener('click', event => {
            event.preventDefault();
            event.stopPropagation();
            this.closeColorPicker();
        });
        applyBtn.addEventListener('click', event => {
            event.preventDefault();
            event.stopPropagation();
            applyColor();
        });

        sync(true);
        document.body.appendChild(popover);

        const panelRect = popover.getBoundingClientRect();
        const menuEl = anchorEl.closest('.blocklyContextMenu') || anchorEl;
        const menuRect = menuEl.getBoundingClientRect();
        const anchorRect = anchorEl.getBoundingClientRect();
        const gap = 8;
        const margin = 8;
        let left = menuRect.right + gap;
        if (left + panelRect.width > window.innerWidth - margin) {
            left = menuRect.left - gap - panelRect.width;
        }
        if (left < margin) {
            left = Math.max(margin, window.innerWidth - margin - panelRect.width);
        }
        let top = anchorRect.top - 24;
        if (top + panelRect.height > window.innerHeight - margin) {
            top = window.innerHeight - margin - panelRect.height;
        }
        if (top < margin) top = margin;
        popover.style.left = `${Math.round(left)}px`;
        popover.style.top = `${Math.round(top)}px`;

        const onViewportChange = () => {
            if (this.colorPopover && this.colorPopover.el === popover) {
                this.closeColorPicker();
            }
        };
        window.addEventListener('resize', onViewportChange);
        window.addEventListener('blur', onViewportChange);
        this.colorPopover = {
            el: popover,
            anchor: anchorEl,
            frameId: frame.id,
            cleanup: () => {
                window.removeEventListener('resize', onViewportChange);
                window.removeEventListener('blur', onViewportChange);
            }
        };
    }

    closeColorPicker () {
        if (!this.colorPopover) return;
        const {el, cleanup} = this.colorPopover;
        this.colorPopover = null;
        if (cleanup) {
            try {
                cleanup();
            } catch (err) {
                // ignore
            }
        }
        if (el && el.parentNode) el.parentNode.removeChild(el);
    }

    handleDocumentPointerDown (event) {
        if (!this.colorPopover) return;
        const {el, anchor} = this.colorPopover;
        const target = event && event.target;
        if (el && el.contains(target)) return;
        if (anchor && anchor.contains && anchor.contains(target)) return;
        this.closeColorPicker();
    }

    startRename (frame) {
        if (!frame || frame.locked) return;
        this.closeMenu();
        this.endRename(true);
        this.selectedFrameId = frame.id;
        this.editingFrameId = frame.id;
        this.lastSignature = '';
        this.render(true);
        const group = this.getFrameElement(frame.id);
        if (!group) {
            this.editingFrameId = null;
            return;
        }
        const titleEl = group.querySelector('[data-role="title"]');
        const rect = titleEl ? titleEl.getBoundingClientRect() : group.getBoundingClientRect();
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'sky-codeframe-rename-input';
        input.value = frame.title;
        input.maxLength = 200;
        input.setAttribute('aria-label', '代码框标题');
        const left = Math.max(4, rect.left - 4);
        const top = Math.max(4, rect.top - 3);
        const maxWidth = Math.max(120, window.innerWidth - left - 12);
        input.style.position = 'fixed';
        input.style.left = `${Math.round(left)}px`;
        input.style.top = `${Math.round(top)}px`;
        input.style.width = `${Math.round(Math.min(Math.max(120, rect.width + 56), maxWidth))}px`;
        input.style.zIndex = '10085';
        document.body.appendChild(input);
        if (titleEl) titleEl.style.opacity = '0';
        this.renameInput = {input, frameId: frame.id, titleEl};
        input.focus();
        input.select();
        input.addEventListener('keydown', event => {
            event.stopPropagation();
            if (event.key === 'Enter') {
                event.preventDefault();
                this.endRename(true);
            } else if (event.key === 'Escape') {
                event.preventDefault();
                this.endRename(false);
            }
        });
        input.addEventListener('blur', () => {
            if (this.renameInput && this.renameInput.input === input) {
                this.endRename(true);
            }
        });
        input.addEventListener('pointerdown', event => event.stopPropagation());
        input.addEventListener('contextmenu', event => event.stopPropagation());
    }

    endRename (commit) {
        const state = this.renameInput;
        this.renameInput = null;
        if (!state) {
            if (this.editingFrameId) {
                this.editingFrameId = null;
                this.lastSignature = '';
                this.render(true);
            }
            return;
        }
        const {input, frameId, titleEl} = state;
        const value = input.value;
        if (input.parentNode) input.parentNode.removeChild(input);
        if (titleEl) titleEl.style.opacity = '';
        const frame = this.frames && this.frames[frameId];
        let titleBefore = null;
        if (commit && frame && !frame.locked) {
            const nextTitle = value.trim() || DEFAULT_TITLE;
            if (nextTitle !== frame.title) {
                titleBefore = this.makeHistoryState({frameIds: [frameId]});
                frame.title = nextTitle;
                this.markDirty();
            }
        }
        this.editingFrameId = null;
        this.lastSignature = '';
        this.render(true);
        if (titleBefore && frame) {
            const after = this.makeHistoryState({frameIds: [frameId]});
            this.fireFrameHistory('rename', titleBefore, after);
        }
    }

    setFrameColor (frame, color) {
        if (!frame || frame.locked) return;
        const normalized = normalizeColor(color);
        if (!normalized || normalized === frame.color) return;
        const before = this.makeHistoryState({frameIds: [frame.id]});
        frame.color = normalized;
        this.markDirty();
        this.lastSignature = '';
        this.render(true);
        const after = this.makeHistoryState({frameIds: [frame.id]});
        this.fireFrameHistory('color', before, after);
    }

    toggleCollapsed (frame) {
        if (!frame || frame.locked) return;
        const before = this.makeHistoryState({frameIds: [frame.id]});
        frame.collapsed = !frame.collapsed;
        this.markDirty();
        this.lastSignature = '';
        this.render(true);
        const after = this.makeHistoryState({frameIds: [frame.id]});
        this.fireFrameHistory(frame.collapsed ? 'collapse' : 'expand', before, after);
    }

    toggleLocked (frame) {
        if (!frame) return;
        const before = this.makeHistoryState({frameIds: [frame.id]});
        frame.locked = !frame.locked;
        if (frame.locked && this.editingFrameId === frame.id) this.endRename(false);
        if (frame.locked && this.dragState && this.dragState.frameId === frame.id) this.cancelDrag();
        this.markDirty();
        this.lastSignature = '';
        this.render(true);
        const after = this.makeHistoryState({frameIds: [frame.id]});
        this.fireFrameHistory(frame.locked ? 'lock' : 'unlock', before, after);
    }

    deleteFrame (frame) {
        if (!frame || frame.locked || !this.frames) return;
        this.closeMenu();
        if (this.dragState && this.dragState.frameId === frame.id) this.cancelDrag();
        if (this.editingFrameId === frame.id) this.endRename(false);
        const blocks = [];
        const blockIds = [];
        for (const blockId of (frame.blocks || [])) {
            const block = this.getTopBlock(blockId);
            if (block) {
                blocks.push(block);
                blockIds.push(blockId);
            }
        }
        const before = this.makeHistoryState({frameIds: [frame.id], xmlBlockIds: blockIds});
        const removedIds = [frame.id].concat(frame.blocks || []);
        delete this.frames[frame.id];
        removeAssignments(this.target, removedIds);
        if (this.selectedFrameId === frame.id) this.selectedFrameId = null;
        const Events = this.getBlocklyEvents();
        const previousRecordUndo = Events ? Events.recordUndo : true;
        try {
            if (Events) Events.recordUndo = false;
            for (const block of blocks) {
                try {
                    block.dispose(false, false);
                } catch (err) {
                    console.warn('删除代码框内积木失败', err);
                }
            }
        } finally {
            if (Events) Events.recordUndo = previousRecordUndo;
        }
        this.markDirty();
        this.lastSignature = '';
        this.render(true);
        const after = this.makeHistoryState({frameIds: [frame.id]});
        this.fireFrameHistory('delete', before, after);
    }

    duplicateFrame (frame) {
        if (!frame || frame.locked || !this.frames || !this.ws) return;
        this.closeMenu();
        const offset = 36;
        const Xml = this.Blockly && this.Blockly.Xml;
        const newFrameId = makeFrameId(this.frames);
        const before = this.makeHistoryState({frameIds: [newFrameId]});
        const newBlockIds = [];
        const blockElements = [];
        for (const blockId of (frame.blocks || [])) {
            const block = this.getTopBlock(blockId);
            if (!block) continue;
            try {
                const xy = block.getRelativeToSurfaceXY();
                const dom = Xml.blockToDomWithXY(block, true);
                dom.setAttribute('x', String(Math.round(xy.x + offset)));
                dom.setAttribute('y', String(Math.round(xy.y + offset)));
                for (const child of Array.from(dom.querySelectorAll('block, shadow'))) {
                    child.removeAttribute('id');
                }
                dom.removeAttribute('id');
                blockElements.push(dom);
            } catch (err) {
                console.warn('复制代码框内积木失败', err);
            }
        }
        if (blockElements.length) {
            const wrapper = document.createElement('xml');
            wrapper.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
            for (const element of blockElements) wrapper.appendChild(element);
            const Events = this.getBlocklyEvents();
            const previousRecordUndo = Events ? Events.recordUndo : true;
            try {
                if (Events) Events.recordUndo = false;
                const ids = Xml.domToWorkspace(wrapper, this.ws);
                if (Array.isArray(ids)) {
                    for (const id of ids) {
                        if (typeof id === 'string' && id) newBlockIds.push(id);
                    }
                }
            } catch (err) {
                console.warn('复制代码框内积木失败', err);
            } finally {
                if (Events) Events.recordUndo = previousRecordUndo;
            }
        }
        const newFrame = {
            id: newFrameId,
            title: frame.title,
            color: frame.color,
            locked: false,
            collapsed: frame.collapsed,
            blocks: newBlockIds,
            x: frame.x + offset,
            y: frame.y + offset,
            width: frame.width,
            height: frame.height
        };
        const codeFiles = this.getCodeFiles();
        if (codeFiles) {
            if (!codeFiles.assign || typeof codeFiles.assign !== 'object') codeFiles.assign = {};
            const fileId = this.getFileIdForFrame(this.target, frame) || codeFiles.files[0].id;
            if (fileId) {
                codeFiles.assign[newFrameId] = fileId;
                for (const blockId of newBlockIds) {
                    codeFiles.assign[blockId] = fileId;
                }
            }
        }
        // 复制后的新框叠在原框上方，保持与原框一致的层级顺序。
        this.frames[newFrameId] = newFrame;
        this.selectedFrameId = newFrameId;
        this.markDirty();
        this.lastSignature = '';
        this.render(true);
        const after = this.makeHistoryState({frameIds: [newFrameId], xmlBlockIds: newBlockIds});
        this.fireFrameHistory('duplicate', before, after);
    }

    pasteFrameFromClipboard (sourceXml) {
        if (!sourceXml || !this.ws || this.ws.isDisposed || !this.frames || this.destroyed) return false;
        const Xml = this.Blockly && this.Blockly.Xml;
        if (!Xml || typeof Xml.domToWorkspace !== 'function') return false;
        this.closeMenu();
        const baseX = Number(sourceXml.getAttribute('data-x')) || 0;
        const baseY = Number(sourceXml.getAttribute('data-y')) || 0;
        const width = Math.max(MIN_FRAME_SIZE, Number(sourceXml.getAttribute('data-width')) || MIN_FRAME_SIZE);
        const height = Math.max(MIN_FRAME_SIZE, Number(sourceXml.getAttribute('data-height')) || MIN_FRAME_SIZE);
        const collapsed = sourceXml.getAttribute('data-collapsed') === '1';
        const occupied = new Set();
        for (const existing of Object.values(this.frames)) {
            if (existing) occupied.add(`${Math.round(Number(existing.x) || 0)},${Math.round(Number(existing.y) || 0)}`);
        }
        let offset = 36;
        for (let i = 0; i < 12 && occupied.has(`${Math.round(baseX + offset)},${Math.round(baseY + offset)}`); i++) {
            offset += 24;
        }
        const newFrameId = makeFrameId(this.frames);
        const before = this.makeHistoryState({frameIds: [newFrameId]});
        const newBlockIds = [];
        const blockElements = [];
        for (const child of Array.from(sourceXml.children || [])) {
            if (!child.tagName || child.tagName.toLowerCase() !== 'block') continue;
            const dom = child.cloneNode(true);
            const rawX = parseFloat(dom.getAttribute('x')) || 0;
            const rawY = parseFloat(dom.getAttribute('y')) || 0;
            dom.setAttribute('x', String(Math.round(rawX + offset)));
            dom.setAttribute('y', String(Math.round(rawY + offset)));
            dom.removeAttribute('id');
            for (const idNode of Array.from(dom.querySelectorAll('block, shadow'))) {
                idNode.removeAttribute('id');
            }
            blockElements.push(dom);
        }
        if (blockElements.length) {
            const wrapper = document.createElement('xml');
            wrapper.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
            for (const element of blockElements) wrapper.appendChild(element);
            const Events = this.getBlocklyEvents();
            const previousRecordUndo = Events ? Events.recordUndo : true;
            try {
                if (Events) Events.recordUndo = false;
                const ids = Xml.domToWorkspace(wrapper, this.ws);
                if (Array.isArray(ids)) {
                    for (const id of ids) {
                        if (typeof id === 'string' && id) newBlockIds.push(id);
                    }
                }
            } catch (err) {
                console.warn('粘贴代码框内积木失败', err);
            } finally {
                if (Events) Events.recordUndo = previousRecordUndo;
            }
        }
        const newFrame = {
            id: newFrameId,
            title: sourceXml.getAttribute('data-title') || DEFAULT_TITLE,
            color: normalizeColor(sourceXml.getAttribute('data-color')) || DEFAULT_COLOR,
            locked: false,
            collapsed,
            blocks: newBlockIds,
            x: baseX + offset,
            y: baseY + offset,
            width,
            height
        };
        const codeFiles = this.getCodeFiles();
        if (codeFiles) {
            if (!codeFiles.assign || typeof codeFiles.assign !== 'object') codeFiles.assign = {};
            const copiedFileId = sourceXml.getAttribute('data-file-id');
            const knownFiles = Array.isArray(codeFiles.files) ? codeFiles.files : [];
            const fileId = ((copiedFileId && knownFiles.some(file => file && file.id === copiedFileId))
                ? copiedFileId
                : (knownFiles[0] && knownFiles[0].id));
            if (fileId) {
                codeFiles.assign[newFrameId] = fileId;
                for (const blockId of newBlockIds) {
                    codeFiles.assign[blockId] = fileId;
                }
            }
        }
        this.frames[newFrameId] = newFrame;
        this.selectedFrameId = newFrameId;
        this.markDirty();
        this.lastSignature = '';
        this.render(true);
        const after = this.makeHistoryState({frameIds: [newFrameId], xmlBlockIds: newBlockIds});
        this.fireFrameHistory('duplicate', before, after);
        return true;
    }

    handleKeyDown (event) {
        if (this.destroyed) return;
        if (event.key === 'Escape') {
            if (this.createState) {
                event.preventDefault();
                event.stopPropagation();
                this.cancelCreate();
                return;
            }
            if (this.renameInput) {
                event.preventDefault();
                event.stopPropagation();
                this.endRename(false);
                return;
            }
            if (this.colorPopover) {
                event.preventDefault();
                event.stopPropagation();
                this.closeColorPicker();
                return;
            }
            if (this.getFrameMenuElement()) {
                event.preventDefault();
                event.stopPropagation();
                this.closeMenu();
                return;
            }
            if (this.dragState) {
                event.preventDefault();
                event.stopPropagation();
                this.cancelDrag();
            }
        }
    }

    cancelInteractions () {
        this.closeMenu();
        this.cancelCreate();
        this.cancelDrag();
        this.endRename(false);
    }

    // 每帧由 CodeFramesManager 调用。
    tick () {
        if (this.destroyed) return;
        if (!this.ws || this.ws.isDisposed) {
            this.destroy();
            return;
        }
        const overlayLayer = this.ensureOverlay();
        this.syncOverlayTransform();
        if (overlayLayer && this.layer && overlayLayer.childElementCount !== this.layer.childElementCount) {
            this.lastSignature = '';
            this.render(true);
        }
        const nextTargetId = Object.prototype.hasOwnProperty.call(this.ws, '__skyTargetId') ?
            this.ws.__skyTargetId : this.targetId;
        if (nextTargetId !== this.targetId) {
            this.setTarget(nextTargetId, this.vm, true);
            return;
        }
        if (!this.target) {
            if (this.frames && Object.keys(this.frames).length && this.targetId) {
                this.setTarget(this.targetId, this.vm, false);
            }
            return;
        }
        this.updateDragDropState();
        if (this.dragState) return;
        const runtime = this.vm && this.vm.runtime;
        if (runtime && typeof runtime.getTargetById === 'function' && this.targetId) {
            const current = runtime.getTargetById(this.targetId);
            if (!current) {
                this.setTarget(this.targetId, this.vm, true);
                return;
            }
        }
        if (typeof this.target.frames !== 'undefined' && this.target.frames !== this.frames) {
            this.loadFrames(this.target);
            this.lastSignature = '';
            this.render(true);
        }
        const scale = this.getScale();
        if (scale !== this.lastScale) {
            this.lastSignature = '';
            this.render(true);
        }
        const canvas = this.getCanvas();
        if (!canvas) return;
        if (!this.layer || !this.layer.isConnected || this.layer.parentNode !== canvas) {
            this.render(true);
            return;
        }
        if (this.reconcilePending) {
            const now = performance.now();
            if (this.reconcileAsap || (now >= this.reconcileAt && !this.isWorkspaceBusyForReconcile())) {
                this.reconcilePending = false;
                this.reconcileAsap = false;
                this.reconcileMembership();
                return;
            }
        }
        const signature = this.computeSignature();
        if (signature !== this.lastSignature) {
            this.render(false);
        }
    }

    destroy () {
        if (this.destroyed) return;
        this.cancelInteractions();
        this.hideTrashOverlay();
        if (this.toastTimer) {
            clearTimeout(this.toastTimer);
            this.toastTimer = null;
        }
        if (this.toastEl && this.toastEl.parentNode) this.toastEl.parentNode.removeChild(this.toastEl);
        this.toastEl = null;
        this.restoreBlockEffects();
        this.destroyed = true;
        try {
            if (this.ws && this.ws.removeChangeListener) {
                this.ws.removeChangeListener(this.handleWorkspaceChange);
            }
        } catch (err) {
            // ignore
        }
        const svg = this.getSvgRoot();
        if (svg) {
            svg.removeEventListener('pointerdown', this.handleSvgPointerDown, true);
            svg.removeEventListener('mousedown', this.handleSvgMouseDown, true);
        }
        window.removeEventListener('pointermove', this.handleWindowPointerMove, true);
        window.removeEventListener('pointerup', this.handleWindowPointerUp, true);
        window.removeEventListener('pointercancel', this.handleWindowPointerUp, true);
        document.removeEventListener('keydown', this.handleKeyDown, true);
        document.removeEventListener('pointerdown', this.handleDocumentPointerDown, true);
        if (this.layer && this.layer.parentNode) {
            this.layer.parentNode.removeChild(this.layer);
        }
        this.layer = null;
        this.frameElements.clear();
        this.removeOverlay();
        this.overlayFrameElements.clear();
    }
}

class CodeFramesManager {
    constructor (Blockly) {
        this.Blockly = Blockly;
        this.controllers = new Map();
        this.rafId = 0;
        this.vm = null;
        this.pastePatched = false;
        this.tick = this.tick.bind(this);
        this.patchPaste();
    }

    patchPaste () {
        const proto = this.Blockly.WorkspaceSvg && this.Blockly.WorkspaceSvg.prototype;
        if (this.pastePatched || !proto || typeof proto.paste !== 'function' ||
            proto.paste.__skyCodeFramesPastePatched) {
            return;
        }
        const oldPaste = proto.paste;
        const manager = this;
        /* eslint-disable no-invalid-this */
        const patchedPaste = function (...args) {
            const xmlBlock = args[0];
            if (xmlBlock && xmlBlock.getAttribute &&
                xmlBlock.getAttribute('data-sky-codeframe') === '1') {
                if (!this.rendered) return;
                if (this.currentGesture_) this.currentGesture_.cancel();
                const controller = manager.controllers.get(this) ||
                    manager.notifyWorkspace(this, this.__skyTargetId || null, manager.vm);
                if (controller && controller.pasteFrameFromClipboard(xmlBlock)) return;
                return;
            }
            return oldPaste.apply(this, args);
        };
        /* eslint-enable no-invalid-this */
        patchedPaste.__skyCodeFramesPastePatched = true;
        proto.paste = patchedPaste;
        this.pastePatched = true;
    }

    notifyWorkspace (workspace, targetId, vm) {
        if (!workspace || workspace.isDisposed) return null;
        if (vm) this.vm = vm;
        let controller = this.controllers.get(workspace);
        if (!controller) {
            controller = new CodeFrameController(this.Blockly, workspace, vm || this.vm);
            this.controllers.set(workspace, controller);
        } else if (vm) {
            controller.vm = vm;
        }
        workspace.__skyTargetId = targetId || null;
        controller.notify(targetId, vm || this.vm);
        this.ensureLoop();
        return controller;
    }

    createFromMenu (workspace) {
        if (!workspace || workspace.isDisposed) return;
        let controller = this.controllers.get(workspace);
        if (!controller) {
            controller = this.notifyWorkspace(workspace, workspace.__skyTargetId || null, this.vm);
        }
        if (controller) controller.beginCreate();
    }

    createFromSelection (workspace, blocks) {
        if (!workspace || workspace.isDisposed) return null;
        let controller = this.controllers.get(workspace);
        if (!controller) {
            controller = this.notifyWorkspace(workspace, workspace.__skyTargetId || null, this.vm);
        }
        if (!controller || typeof controller.createFrameForBlocks !== 'function') return null;
        return controller.createFrameForBlocks(blocks);
    }

    cleanUpWorkspace (workspace) {
        if (!workspace || workspace.isDisposed) return;
        let controller = this.controllers.get(workspace);
        if (!controller) {
            controller = this.notifyWorkspace(workspace, workspace.__skyTargetId || null, this.vm);
        }
        if (controller && controller.hasFrames()) {
            controller.cleanUpWorkspace();
            return;
        }
        if (typeof workspace.cleanUp === 'function') {
            try {
                workspace.cleanUp(true);
            } catch (err) {
                console.warn('整理积木失败', err);
            }
        }
    }

    removeWorkspace (workspace) {
        if (!workspace) return;
        const controller = this.controllers.get(workspace);
        if (controller) {
            try {
                controller.destroy();
            } catch (err) {
                // ignore
            }
            this.controllers.delete(workspace);
        }
    }

    ensureLoop () {
        if (this.rafId) return;
        this.rafId = window.requestAnimationFrame(this.tick);
    }

    tick () {
        this.rafId = 0;
        for (const [workspace, controller] of Array.from(this.controllers.entries())) {
            if (!workspace || workspace.isDisposed || controller.destroyed) {
                try {
                    controller.destroy();
                } catch (err) {
                    // ignore
                }
                this.controllers.delete(workspace);
                continue;
            }
            try {
                controller.tick();
            } catch (err) {
                console.warn('代码框控制器刷新失败', err);
            }
        }
        if (this.controllers.size) {
            this.rafId = window.requestAnimationFrame(this.tick);
        }
    }
}

export const installCodeFrames = ScratchBlocks => {
    if (!ScratchBlocks) return null;
    if (ScratchBlocks.__skyCodeFrames) return ScratchBlocks.__skyCodeFrames;
    const manager = new CodeFramesManager(ScratchBlocks);
    ScratchBlocks.__skyCodeFrames = manager;
    return manager;
};

export default installCodeFrames;
