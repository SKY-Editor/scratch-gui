/**
 * EditorLayout — 四区窗口化布局引擎（SKYEditor 主题专用）
 *
 * 四个编辑区域（积木栏 / 代码区 / 预览区 / 角色区）始终以同一批稳定的
 * 面板容器挂载，仅通过绝对定位几何变化完成布局切换、拖拽分栏与浮动，
 * 不会因为布局树变化而卸载重挂 Blockly / 舞台 / 角色区。
 *
 * 底层布局模型见 layout-model.js：递归 split 树 + 浮窗；TurboWarp 与
 * Gandi3 只是不同的预设树，不是两套独立 UI。
 */
import React, {
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState
} from 'react';
import PropTypes from 'prop-types';
import classNames from 'classnames';
import {
    LAYOUT_MODES,
    PANEL_IDS,
    PANEL_TITLES,
    PANEL_GAP,
    appendPanelToRoot,
    computeLayout,
    createPreset,
    getLeafIds,
    insertRelative,
    removeLeaf,
    swapLeaves,
    unionRect,
    updateWeightsByPath
} from './layout-model';
import styles from './editor-layout.css';

// 积木栏折叠成分类窄栏后的整列宽度：分类栏 60 + 窗口左右 1px 边框。
const PALETTE_COLLAPSED_WIDTH = 62;

const normalizeWeights = weights => {
    const positive = (weights || []).map(value => (
        typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
    ));
    const sum = positive.reduce((total, value) => total + value, 0);
    if (!(sum > 0)) return positive.map(() => 1 / Math.max(1, positive.length));
    return positive.map(value => value / sum);
};

const treeContainsPanel = (node, id) => {
    if (!node) return false;
    if (node.type === 'leaf') return node.id === id;
    return (node.children || []).some(child => treeContainsPanel(child, id));
};

// 积木栏折叠时，把它所在的整列（包括与其上下同列的窗口）一起收窄到
// 分类窄栏宽度；空出来的宽度只补给它右侧相邻的代码区列，其它列保持
// 原有宽度与位置，避免无关窗口跟着跳动，也让背包栏的基准区域保持不变。
// 只影响本次计算，不改写用户拖拽得到的模型权重，展开后原列宽自然恢复。
const collapsePaletteColumn = (tree, canvasWidth) => {
    if (!tree || tree.type !== 'split' || tree.axis !== 'row' || !(canvasWidth > 0)) return tree;
    if (tree.children.length < 2) return tree;
    const paletteIndex = tree.children.findIndex(child => treeContainsPanel(child, 'palette'));
    if (paletteIndex < 0) return tree;
    const totalGap = PANEL_GAP * Math.max(0, tree.children.length - 1);
    const available = canvasWidth - totalGap;
    if (!(available > 0)) return tree;
    const oldWeights = normalizeWeights(tree.weights);
    const widths = oldWeights.map(weight => weight * available);
    const collapsedWidth = Math.min(widths[paletteIndex], PALETTE_COLLAPSED_WIDTH);
    const extra = widths[paletteIndex] - collapsedWidth;
    if (!(extra > 0)) return tree;
    const nextWidths = widths.slice();
    nextWidths[paletteIndex] = collapsedWidth;
    const workspaceIndex = tree.children.findIndex((child, index) => (
        index !== paletteIndex && treeContainsPanel(child, 'workspace')
    ));
    if (workspaceIndex >= 0) {
        nextWidths[workspaceIndex] += extra;
    } else {
        const restWidths = widths.reduce((sum, width, index) => (
            index === paletteIndex ? sum : sum + width
        ), 0);
        if (restWidths > 0) {
            nextWidths.forEach((width, index) => {
                if (index !== paletteIndex) nextWidths[index] += extra * (width / restWidths);
            });
        }
    }
    return Object.assign({}, tree, {
        weights: nextWidths.map(width => width / available)
    });
};

const STAGE_CHROME_FALLBACK = {w: 14, h: 44};
const STAGE_WINDOW_MARGIN = 6;
const STAGE_MIN_SIBLING = 48;
// TurboWarp 预设还原窗口化前的原始几何：积木区固定 310px（分类栏 60 + flyout 250），
// 窗口左右描边各 1px，因此积木栏面板外宽固定为 312px；代码区吃掉剩余宽度，
// 预览区继续按舞台自然尺寸贴合，角色区吃掉下方剩余高度。Gandi3 仍保持三列等分。
const TW_PALETTE_PANEL_WIDTH = 312;

const getStageFittedScale = (naturalSize, chrome, availableWidth, availableHeight) => {
    if (!(naturalSize.w > 0) || !(naturalSize.h > 0)) return 1;
    const bodyWidth = Math.max(1, availableWidth - chrome.w);
    const bodyHeight = Math.max(1, availableHeight - chrome.h);
    return Math.min(1, bodyWidth / naturalSize.w, bodyHeight / naturalSize.h);
};

// 浮窗预览：外框尺寸直接按舞台当前自然尺寸 + 窗口自身 chrome 计算，
// 过大时等比缩小舞台内容；不再沿用固定比例窗口或停靠前的面板尺寸。
const computeStageFloatingRect = (floating, canvasSize, naturalSize, chrome) => {
    if (!(canvasSize.w > 0) || !(canvasSize.h > 0) ||
        !(naturalSize.w > 0) || !(naturalSize.h > 0)) return null;
    const maxWidth = Math.max(120, canvasSize.w - (STAGE_WINDOW_MARGIN * 2));
    const maxHeight = Math.max(120, canvasSize.h - (STAGE_WINDOW_MARGIN * 2));
    const scale = getStageFittedScale(naturalSize, chrome, maxWidth, maxHeight);
    const width = Math.min(maxWidth, (naturalSize.w * scale) + chrome.w);
    const height = Math.min(maxHeight, (naturalSize.h * scale) + chrome.h);
    const anchorX = (typeof floating.x === 'number' ? floating.x : 0.5) * canvasSize.w;
    const anchorY = (typeof floating.y === 'number' ? floating.y : 0.5) * canvasSize.h;
    const maxX = Math.max(STAGE_WINDOW_MARGIN, canvasSize.w - width - STAGE_WINDOW_MARGIN);
    const maxY = Math.max(STAGE_WINDOW_MARGIN, canvasSize.h - height - STAGE_WINDOW_MARGIN);
    return {
        x: Math.min(Math.max(STAGE_WINDOW_MARGIN, anchorX), maxX),
        y: Math.min(Math.max(STAGE_WINDOW_MARGIN, anchorY), maxY),
        w: width,
        h: height
    };
};

// 停靠预览：沿布局树到 stage 的分支调整分栏权重，让预览面板当前占位
// 正好容纳舞台自然尺寸（空间不足时等比收缩并给兄弟面板保留最小空间）。
const fitStageInTree = (node, rect, naturalSize, chrome) => {
    if (!node || node.type === 'leaf') return node;
    const children = node.children || [];
    if (!children.length) return node;
    const stageIndex = children.findIndex(child => treeContainsPanel(child, 'stage'));
    if (stageIndex < 0) return node;
    if (!(rect.w > 0) || !(rect.h > 0) ||
        !(naturalSize.w > 0) || !(naturalSize.h > 0)) return node;
    const horizontal = node.axis === 'row';
    const totalGap = PANEL_GAP * Math.max(0, children.length - 1);
    const available = Math.max(0, (horizontal ? rect.w : rect.h) - totalGap);
    if (!(available > 0)) return node;
    const oldWeights = normalizeWeights(node.weights);
    const scale = getStageFittedScale(naturalSize, chrome, rect.w, rect.h);
    const targetWidth = (naturalSize.w * scale) + chrome.w;
    const targetHeight = (naturalSize.h * scale) + chrome.h;
    const rawTarget = horizontal ? targetWidth : targetHeight;
    const minSibling = Math.min(STAGE_MIN_SIBLING, available * 0.18);
    const maxTarget = Math.max(
        minSibling * 0.5,
        available - (minSibling * Math.max(0, children.length - 1))
    );
    const targetSize = Math.min(Math.max(minSibling, rawTarget), maxTarget);
    const targetWeight = Math.min(0.94, Math.max(0.06, targetSize / available));
    const othersTotal = oldWeights.reduce((sum, weight, index) => (
        index === stageIndex ? sum : sum + weight
    ), 0);
    const nextWeights = oldWeights.map((weight, index) => {
        if (index === stageIndex) return targetWeight;
        if (othersTotal > 0) return (weight / othersTotal) * (1 - targetWeight);
        return (1 - targetWeight) / Math.max(1, children.length - 1);
    });
    let cursor = horizontal ? rect.x : rect.y;
    for (let i = 0; i < stageIndex; i += 1) {
        cursor += (available * nextWeights[i]) + PANEL_GAP;
    }
    const stageChildRect = horizontal ? {
        x: cursor,
        y: rect.y,
        w: available * nextWeights[stageIndex],
        h: rect.h
    } : {
        x: rect.x,
        y: cursor,
        w: rect.w,
        h: available * nextWeights[stageIndex]
    };
    const nextChildren = children.slice();
    nextChildren[stageIndex] = fitStageInTree(
        children[stageIndex],
        stageChildRect,
        naturalSize,
        chrome
    );
    return Object.assign({}, node, {
        weights: normalizeWeights(nextWeights),
        children: nextChildren
    });
};

const isTurboWarpOriginalTree = tree => (
    !!tree && tree.type === 'split' && tree.axis === 'row' &&
    tree.children.length === 3 &&
    tree.children[0].type === 'leaf' && tree.children[0].id === 'palette' &&
    tree.children[1].type === 'leaf' && tree.children[1].id === 'workspace' &&
    tree.children[2].type === 'split' && tree.children[2].axis === 'col' &&
    tree.children[2].children.length === 2 &&
    tree.children[2].children[0].type === 'leaf' && tree.children[2].children[0].id === 'stage' &&
    tree.children[2].children[1].type === 'leaf' && tree.children[2].children[1].id === 'sprites'
);

// 在 fitStageInTree 固定预览区尺寸之后，把积木栏钉回原始固定宽度；
// 代码区作为弹性列拿走剩余宽度，而不是和积木栏/预览区按比例等分。
const pinTurboWarpColumns = (tree, canvasWidth) => {
    if (!isTurboWarpOriginalTree(tree) || !(canvasWidth > 0)) return tree;
    const children = tree.children;
    const totalGap = PANEL_GAP * Math.max(0, children.length - 1);
    const available = Math.max(0, canvasWidth - totalGap);
    if (!(available > 0)) return tree;
    const weights = normalizeWeights(tree.weights);
    const widths = weights.map(weight => weight * available);
    const nonStageWidth = widths[0] + widths[1];
    if (!(nonStageWidth > PALETTE_COLLAPSED_WIDTH)) return tree;
    const minWorkspaceWidth = Math.min(120, Math.max(48, nonStageWidth * 0.22));
    const paletteWidth = Math.min(
        TW_PALETTE_PANEL_WIDTH,
        Math.max(PALETTE_COLLAPSED_WIDTH, nonStageWidth - minWorkspaceWidth)
    );
    const workspaceWidth = nonStageWidth - paletteWidth;
    if (!(workspaceWidth > 0)) return tree;
    if (Math.abs(paletteWidth - widths[0]) <= 0.5) return tree;
    return Object.assign({}, tree, {
        weights: normalizeWeights([paletteWidth, workspaceWidth, widths[2]])
    });
};

const ICONS = {
    palette: (
        <svg viewBox="0 0 16 16" aria-hidden="true">
            <rect x="2" y="2.5" width="5" height="4.2" rx="1.3" />
            <rect x="8.8" y="2.5" width="5" height="4.2" rx="1.3" />
            <rect x="2" y="9.2" width="5" height="4.2" rx="1.3" />
            <rect x="8.8" y="9.2" width="5" height="4.2" rx="1.3" />
        </svg>
    ),
    workspace: (
        <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M5.2 5.2 2.4 8l2.8 2.8M10.8 5.2 13.6 8l-2.8 2.8M9.1 3.6 6.9 12.4" />
        </svg>
    ),
    stage: (
        <svg viewBox="0 0 16 16" aria-hidden="true">
            <rect x="1.8" y="3" width="12.4" height="8.6" rx="1.8" />
            <path d="M6.7 5.8 10 7.3 6.7 8.8z" fill="currentColor" stroke="none" />
            <path d="M5.2 13.4h5.6" />
        </svg>
    ),
    sprites: (
        <svg viewBox="0 0 16 16" aria-hidden="true">
            <circle cx="6" cy="5.4" r="2" />
            <path d="M2.4 12.2c.2-2 1.5-3.2 3.6-3.2s3.4 1.2 3.6 3.2" />
            <circle cx="11.3" cy="6.2" r="1.5" />
            <path d="M10.6 9.8c1.5.1 2.6 1 2.9 2.4" />
        </svg>
    )
};

const FLOAT_ICON = (
    <svg viewBox="0 0 16 16" aria-hidden="true">
        <rect x="2" y="3" width="9" height="7" rx="1.5" />
        <path d="M10.5 6.5h3.2v4.8H8.2V9.4" />
    </svg>
);

const DOCK_ICON = (
    <svg viewBox="0 0 16 16" aria-hidden="true">
        <rect x="2" y="2.5" width="12" height="11" rx="1.8" />
        <path d="M9.7 2.5v11" />
    </svg>
);

const PreviewFit = ({children, disableTransform}) => {
    const outerRef = useRef(null);
    const innerRef = useRef(null);
    const [scale, setScale] = useState(1);

    useLayoutEffect(() => {
        const outer = outerRef.current;
        const inner = innerRef.current;
        if (!outer || !inner) return undefined;
        const update = () => {
            if (disableTransform) {
                setScale(1);
                return;
            }
            const outerWidth = outer.clientWidth;
            const outerHeight = outer.clientHeight;
            const innerWidth = inner.offsetWidth;
            const innerHeight = inner.offsetHeight;
            if (!(outerWidth > 0) || !(outerHeight > 0) || !(innerWidth > 0) || !(innerHeight > 0)) {
                return;
            }
            const next = Math.min(1, outerWidth / innerWidth, outerHeight / innerHeight);
            setScale(previous => Math.abs(previous - next) > 0.002 ? next : previous);
        };
        update();
        const observer = new ResizeObserver(update);
        observer.observe(outer);
        observer.observe(inner);
        const timer = setTimeout(update, 180);
        return () => {
            observer.disconnect();
            clearTimeout(timer);
        };
    }, [disableTransform]);

    const transformStyle = (!disableTransform && scale < 0.999) ?
        {transform: `scale(${scale})`} :
        undefined;

    return (
        <div
            ref={outerRef}
            className={styles.previewFit}
        >
            <div
                ref={innerRef}
                className={styles.previewFitInner}
                data-sky-preview-inner="true"
                style={transformStyle}
            >
                {children}
            </div>
        </div>
    );
};

PreviewFit.propTypes = {
    children: PropTypes.node,
    disableTransform: PropTypes.bool
};

const findDropTarget = (draggedId, pointer, rects, canvasSize) => {
    const candidates = PANEL_IDS.filter(id => id !== draggedId && rects[id]);
    const targetId = candidates.find(id => {
        const rect = rects[id];
        return pointer.x >= rect.x && pointer.x <= rect.x + rect.w &&
            pointer.y >= rect.y && pointer.y <= rect.y + rect.h;
    });
    if (!targetId) return null;
    const rect = rects[targetId];
    const relX = (pointer.x - rect.x) / Math.max(1, rect.w);
    const relY = (pointer.y - rect.y) / Math.max(1, rect.h);
    const edgeThreshold = 0.26;
    const distances = [
        {position: 'left', distance: relX},
        {position: 'right', distance: 1 - relX},
        {position: 'top', distance: relY},
        {position: 'bottom', distance: 1 - relY}
    ].sort((a, b) => a.distance - b.distance);
    const nearest = distances[0];
    if (nearest.distance <= edgeThreshold) {
        const half = PANEL_GAP / 2;
        let previewRect;
        if (nearest.position === 'left') {
            previewRect = {
                x: rect.x,
                y: rect.y,
                w: Math.max(0, (rect.w - PANEL_GAP) / 2),
                h: rect.h
            };
        } else if (nearest.position === 'right') {
            previewRect = {
                x: rect.x + (rect.w + PANEL_GAP) / 2,
                y: rect.y,
                w: Math.max(0, (rect.w - PANEL_GAP) / 2),
                h: rect.h
            };
        } else if (nearest.position === 'top') {
            previewRect = {
                x: rect.x,
                y: rect.y,
                w: rect.w,
                h: Math.max(0, (rect.h - PANEL_GAP) / 2)
            };
        } else {
            previewRect = {
                x: rect.x,
                y: rect.y + (rect.h + PANEL_GAP) / 2,
                w: rect.w,
                h: Math.max(0, (rect.h - PANEL_GAP) / 2)
            };
        }
        // 稍微内缩 1px，避免预览描边被外层面板边框遮住
        previewRect = {
            x: previewRect.x + 1,
            y: previewRect.y + 1,
            w: Math.max(0, previewRect.w - 2),
            h: Math.max(0, previewRect.h - 2)
        };
        return {
            targetId,
            position: nearest.position,
            mode: 'split',
            previewRect
        };
    }
    return {
        targetId,
        position: 'center',
        mode: 'swap',
        previewRect: {
            x: rect.x + 1,
            y: rect.y + 1,
            w: Math.max(0, rect.w - 2),
            h: Math.max(0, rect.h - 2)
        }
    };
};

const EditorLayout = ({
    backpackNode,
    isStageFullScreen,
    layoutMode,
    paletteExtras,
    paletteHostRef,
    stageNode,
    spritesNode,
    tabOverlayActive,
    tabOverlayNode,
    withDock,
    workspaceExtras,
    workspaceNode
}) => {
    const [model, setModel] = useState(() => createPreset(layoutMode));
    const modelRef = useRef(model);
    modelRef.current = model;

    const rootRef = useRef(null);
    const canvasRef = useRef(null);
    const backpackSlotRef = useRef(null);
    const layoutRef = useRef({
        rects: {},
        dockedRects: {},
        splitters: [],
        floatingRects: {},
        union: null,
        size: {w: 0, h: 0}
    });
    const canvasSizeRef = useRef({w: 0, h: 0});
    const [canvasSize, setCanvasSize] = useState({w: 0, h: 0});
    const [backpackReserve, setBackpackReserve] = useState(0);
    const [stageNaturalSize, setStageNaturalSize] = useState({w: 0, h: 0});
    const [stageChrome, setStageChrome] = useState(STAGE_CHROME_FALLBACK);
    const [stageFitNonce, setStageFitNonce] = useState(0);
    const [paletteCollapsed, setPaletteCollapsed] = useState(false);
    const [paletteAnimating, setPaletteAnimating] = useState(false);
    const palettePrevCollapsedRef = useRef(null);
    const paletteAnimTimerRef = useRef(0);
    const paletteNeedsSettleRef = useRef(false);
    const [draggingPanel, setDraggingPanel] = useState(null);
    const [dockPreview, setDockPreview] = useState(null);
    const dragCleanupRef = useRef(null);

    // 切换预设时重置为该预设树；四个面板容器本体不卸载，仅几何变化。
    useEffect(() => {
        setModel(createPreset(layoutMode));
        setDockPreview(null);
        setDraggingPanel(null);
    }, [layoutMode]);

    useEffect(() => () => {
        if (dragCleanupRef.current) {
            dragCleanupRef.current();
            dragCleanupRef.current = null;
        }
    }, []);

    useLayoutEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return undefined;
        const measure = () => {
            const width = canvas.clientWidth;
            const height = canvas.clientHeight;
            if (!(width > 0) || !(height > 0)) return;
            const previous = canvasSizeRef.current;
            if (Math.abs(previous.w - width) > 0.5 || Math.abs(previous.h - height) > 0.5) {
                canvasSizeRef.current = {w: width, h: height};
                setCanvasSize({w: width, h: height});
            }
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(canvas);
        return () => observer.disconnect();
    }, []);

    // 测量窗口化预览内容的自然尺寸（不受 PreviewFit 缩放影响），
    // 预览浮窗和停靠窗口都据此自动收缩/展开到当前舞台大小。
    const stageLayoutReady = canvasSize.w > 0 && canvasSize.h > 0;
    useLayoutEffect(() => {
        if (!stageLayoutReady || isStageFullScreen) return undefined;
        const root = rootRef.current;
        if (!root) return undefined;
        const inner = root.querySelector('[data-sky-preview-inner="true"]');
        if (!inner) return undefined;
        const panel = inner.closest('[data-sky-layout-panel="stage"]');
        const header = panel ? panel.querySelector(':scope > header') : null;
        const body = panel ? panel.querySelector('[data-sky-layout-panel-body="stage"]') : null;
        const measure = () => {
            const width = inner.offsetWidth;
            const height = inner.offsetHeight;
            if (!(width > 0) || !(height > 0)) return;
            setStageNaturalSize(previous => (
                Math.abs(previous.w - width) > 0.5 || Math.abs(previous.h - height) > 0.5 ?
                    {w: width, h: height} : previous
            ));
            if (panel && header && body) {
                const panelStyle = window.getComputedStyle(panel);
                const bodyStyle = window.getComputedStyle(body);
                const chromeWidth = (parseFloat(panelStyle.borderLeftWidth) || 0) +
                    (parseFloat(panelStyle.borderRightWidth) || 0) +
                    (parseFloat(bodyStyle.paddingLeft) || 0) +
                    (parseFloat(bodyStyle.paddingRight) || 0);
                const chromeHeight = header.getBoundingClientRect().height +
                    (parseFloat(panelStyle.borderTopWidth) || 0) +
                    (parseFloat(panelStyle.borderBottomWidth) || 0) +
                    (parseFloat(bodyStyle.paddingTop) || 0) +
                    (parseFloat(bodyStyle.paddingBottom) || 0);
                if (chromeWidth > 0 && chromeHeight > 0) {
                    setStageChrome(previous => (
                        Math.abs(previous.w - chromeWidth) > 0.5 ||
                        Math.abs(previous.h - chromeHeight) > 0.5 ?
                            {w: chromeWidth, h: chromeHeight} : previous
                    ));
                }
            }
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(inner);
        if (header) observer.observe(header);
        const retryTimer = setTimeout(measure, 180);
        return () => {
            clearTimeout(retryTimer);
            observer.disconnect();
        };
    }, [stageLayoutReady, layoutMode, isStageFullScreen]);

    const stageFloating = !!(model.floating && model.floating.stage);

    // 停靠中的预览窗口跟随舞台自然尺寸：调整布局树中预览面板所占的
    // 宽/高权重，让窗口刚好包住当前舞台，剩余空间自动让给相邻区域。
    useEffect(() => {
        if (stageFloating || isStageFullScreen || !stageLayoutReady) return;
        if (!(stageNaturalSize.w > 0) || !(stageNaturalSize.h > 0)) return;
        setModel(previous => {
            if (previous.floating && previous.floating.stage) return previous;
            let fittedTree = fitStageInTree(
                previous.tree,
                {x: 0, y: 0, w: canvasSize.w, h: canvasSize.h},
                stageNaturalSize,
                stageChrome
            );
            if (layoutMode === LAYOUT_MODES.TURBOWARP) {
                fittedTree = pinTurboWarpColumns(fittedTree, canvasSize.w);
            }
            if (!fittedTree || fittedTree === previous.tree) return previous;
            return Object.assign({}, previous, {tree: fittedTree});
        });
    }, [
        layoutMode,
        stageLayoutReady,
        stageFloating,
        isStageFullScreen,
        canvasSize.w,
        canvasSize.h,
        stageNaturalSize.w,
        stageNaturalSize.h,
        stageChrome.w,
        stageChrome.h,
        stageFitNonce
    ]);

    // 舞台尺寸变化时，手动调整过大小的浮窗也重新回到“自动匹配舞台尺寸”。
    useEffect(() => {
        if (!(stageNaturalSize.w > 0) || !(stageNaturalSize.h > 0)) return;
        setModel(previous => {
            const floatingStage = previous.floating && previous.floating.stage;
            if (!floatingStage || floatingStage.auto !== false) return previous;
            return Object.assign({}, previous, {
                floating: Object.assign({}, previous.floating, {
                    stage: Object.assign({}, floatingStage, {auto: true})
                })
            });
        });
    }, [stageNaturalSize.w, stageNaturalSize.h]);

    // 监听积木栏 Blockly Flyout 的 hide-flyout 折叠类（sa-flyoutClose），
    // 让整列窗口跟随积木栏一起收窄/恢复。
    useEffect(() => {
        const host = paletteHostRef && paletteHostRef.current;
        if (!host) return undefined;
        const readCollapsedState = () => {
            const flyoutSvg = host.querySelector('.blocklyFlyout');
            const collapsed = !!(flyoutSvg && flyoutSvg.classList.contains('sa-flyoutClose'));
            setPaletteCollapsed(previous => (previous === collapsed ? previous : collapsed));
        };
        readCollapsedState();
        let observer = null;
        if (typeof MutationObserver !== 'undefined') {
            observer = new MutationObserver(readCollapsedState);
            observer.observe(host, {
                attributes: true,
                attributeFilter: ['class'],
                subtree: true
            });
        }
        // 兜底：Flyout 节点被 Blockly 重建时不会触发属性变化，低频轮询保证同步
        const timer = setInterval(readCollapsedState, 250);
        return () => {
            if (observer) observer.disconnect();
            clearInterval(timer);
        };
    }, [paletteHostRef]);

    // 积木栏折叠/展开动画：与 hide-flyout 的 0.3s ease 同节奏。
    // 左缘保持不动，只过渡左侧窗口的宽度与右侧窗口的左缘/宽度，
    // 这样积木栏右侧收拢、代码区等右侧内容同步平滑拉长。
    useEffect(() => {
        if (palettePrevCollapsedRef.current === null) {
            palettePrevCollapsedRef.current = paletteCollapsed;
            return undefined;
        }
        if (palettePrevCollapsedRef.current === paletteCollapsed) return undefined;
        palettePrevCollapsedRef.current = paletteCollapsed;
        paletteNeedsSettleRef.current = true;
        setPaletteAnimating(true);
        if (paletteAnimTimerRef.current) clearTimeout(paletteAnimTimerRef.current);
        paletteAnimTimerRef.current = setTimeout(() => {
            paletteAnimTimerRef.current = 0;
            setPaletteAnimating(false);
        }, 320);
        return undefined;
    }, [paletteCollapsed]);

    useEffect(() => {
        if (paletteAnimating || !paletteNeedsSettleRef.current) return;
        paletteNeedsSettleRef.current = false;
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new Event('sky-palette-layout-settle'));
        }
    }, [paletteAnimating]);

    useEffect(() => () => {
        if (paletteAnimTimerRef.current) {
            clearTimeout(paletteAnimTimerRef.current);
            paletteAnimTimerRef.current = 0;
        }
    }, []);

    // 书包栏高度自适应（折叠 38px / 展开 206px）：只收缩积木栏与代码区，
    // 让预览区/角色区仍可占满整列高度。
    useEffect(() => {
        const slot = backpackSlotRef.current;
        if (!slot || !backpackNode) {
            setBackpackReserve(0);
            return undefined;
        }
        const measure = () => {
            const height = slot.getBoundingClientRect().height;
            setBackpackReserve(previous => (
                Math.abs(previous - height) > 0.5 ? height : previous
            ));
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(slot);
        const timer = setTimeout(measure, 120);
        return () => {
            observer.disconnect();
            clearTimeout(timer);
        };
    }, [backpackNode]);

    const computed = useMemo(() => {
        const paletteFloating = !!(model.floating && model.floating.palette);
        const effectiveTree = paletteCollapsed && !paletteFloating ?
            collapsePaletteColumn(model.tree, canvasSize.w) :
            model.tree;
        let floatingForLayout = model.floating;
        let autoStageRect = null;
        const floatingStageModel = model.floating && model.floating.stage;
        if (floatingStageModel && floatingStageModel.auto !== false &&
            stageNaturalSize.w > 0 && stageNaturalSize.h > 0) {
            autoStageRect = computeStageFloatingRect(
                floatingStageModel,
                canvasSize,
                stageNaturalSize,
                stageChrome
            );
        }
        if (autoStageRect) {
            floatingForLayout = Object.assign({}, model.floating);
            delete floatingForLayout.stage;
        }
        const base = computeLayout(effectiveTree, floatingForLayout, canvasSize.w, canvasSize.h);
        const floatingRects = Object.assign({}, base.floatingRects);
        if (autoStageRect) floatingRects.stage = autoStageRect;
        // 背包栏是独立功能区，固定占满画布底部整条，不再锚定积木栏/代码区。
        // 只对「底边贴住画布底部」的停靠面板扣减背包高度并保留 PANEL_GAP 间距；
        // 被拖成上下分栏后不贴底的面板（例如上方的积木栏）不扣高。
        const nextDockedRects = Object.assign({}, base.rects);
        if (backpackReserve > 0 && canvasSize.h > 0) {
            const reserveTotal = backpackReserve + PANEL_GAP;
            PANEL_IDS.forEach(id => {
                const rect = base.rects[id];
                if (!rect) return;
                const touchesBottom = Math.abs((rect.y + rect.h) - canvasSize.h) <= 1.5;
                if (!touchesBottom) return;
                nextDockedRects[id] = Object.assign({}, rect, {
                    h: Math.max(48, rect.h - reserveTotal)
                });
            });
        }
        const dockedRects = nextDockedRects;
        const rects = Object.assign({}, dockedRects);
        Object.keys(floatingRects).forEach(id => {
            rects[id] = floatingRects[id];
        });
        const union = unionRect(dockedRects, ['palette', 'workspace']);
        return {
            rects,
            dockedRects,
            splitters: base.splitters,
            floatingRects,
            union
        };
    }, [model, canvasSize, backpackReserve, paletteCollapsed, stageNaturalSize, stageChrome]);

    layoutRef.current = {
        ...computed,
        size: canvasSize
    };

    const startSplitterDrag = (event, splitter) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        const {weights, index, available, axis, path} = splitter;
        if (!(available > 0)) return;
        const startX = event.clientX;
        const startY = event.clientY;
        const pairSum = weights[index] + weights[index + 1];
        const minPx = Math.min(96, Math.max(48, available * 0.12));
        const minWeight = Math.min(pairSum / 2 - 0.001, Math.max(0.04, minPx / available));

        const handleMove = moveEvent => {
            const deltaPx = axis === 'row' ?
                (moveEvent.clientX - startX) :
                (moveEvent.clientY - startY);
            const deltaWeight = deltaPx / available;
            const left = Math.min(
                pairSum - minWeight,
                Math.max(minWeight, weights[index] + deltaWeight)
            );
            const right = pairSum - left;
            const next = weights.slice();
            next[index] = left;
            next[index + 1] = right;
            setModel(previous => Object.assign({}, previous, {
                tree: updateWeightsByPath(previous.tree, path, next)
            }));
        };
        const cleanup = () => {
            window.removeEventListener('pointermove', handleMove);
            window.removeEventListener('pointerup', cleanup);
            window.removeEventListener('pointercancel', cleanup);
            document.body.classList.remove('sky-layout-resizing-col');
            document.body.classList.remove('sky-layout-resizing-row');
            dragCleanupRef.current = null;
        };
        document.body.classList.add(axis === 'row' ?
            'sky-layout-resizing-col' : 'sky-layout-resizing-row');
        window.addEventListener('pointermove', handleMove);
        window.addEventListener('pointerup', cleanup);
        window.addEventListener('pointercancel', cleanup);
        dragCleanupRef.current = cleanup;
    };

    const resetSplitterWeights = splitter => {
        const {weights, index, path} = splitter;
        const pairSum = weights[index] + weights[index + 1];
        const next = weights.slice();
        next[index] = pairSum / 2;
        next[index + 1] = pairSum / 2;
        setModel(previous => Object.assign({}, previous, {
            tree: updateWeightsByPath(previous.tree, path, next)
        }));
    };

    const startHeaderDrag = (event, id) => {
        if (event.button !== 0) return;
        if (event.target.closest('button, [data-no-drag]')) return;
        const current = layoutRef.current;
        const currentModel = modelRef.current;
        const startRect = current.rects[id];
        const canvas = canvasRef.current;
        if (!startRect || !canvas) return;
        const isFloating = !!currentModel.floating[id];
        const startX = event.clientX;
        const startY = event.clientY;
        let moved = false;
        const liveMoveModelId = id;
        let latestPreviewPosition = null;

        const handleMove = moveEvent => {
            const dx = moveEvent.clientX - startX;
            const dy = moveEvent.clientY - startY;
            if (!moved && Math.hypot(dx, dy) < 5) return;
            if (!moved) {
                moved = true;
                if (!isFloating) setDraggingPanel(liveMoveModelId);
            }
            if (isFloating) {
                const size = canvasSizeRef.current;
                if (!(size.w > 0) || !(size.h > 0)) return;
                const width = startRect.w;
                const height = startRect.h;
                const nextX = startRect.x + dx;
                const nextY = startRect.y + dy;
                const ratioX = Math.min(Math.max(0, nextX / size.w), Math.max(0, 1 - width / size.w));
                const ratioY = Math.min(Math.max(0, nextY / size.h), Math.max(0, 1 - height / size.h));
                setModel(previous => {
                    if (!previous.floating[liveMoveModelId]) return previous;
                    const nextFloating = Object.assign({}, previous.floating, {
                        [liveMoveModelId]: Object.assign({}, previous.floating[liveMoveModelId], {
                            x: ratioX,
                            y: ratioY
                        })
                    });
                    return Object.assign({}, previous, {floating: nextFloating});
                });
                return;
            }
            const canvasRect = canvas.getBoundingClientRect();
            const pointer = {
                x: moveEvent.clientX - canvasRect.left,
                y: moveEvent.clientY - canvasRect.top
            };
            const size = canvasSizeRef.current;
            latestPreviewPosition = pointer;
            const target = findDropTarget(
                id,
                pointer,
                layoutRef.current.dockedRects,
                size
            );
            if (target) {
                setDockPreview({
                    rect: target.previewRect,
                    mode: target.mode,
                    targetId: target.targetId,
                    position: target.position
                });
                return;
            }
            const outside = pointer.x < 0 || pointer.y < 0 ||
                pointer.x > size.w || pointer.y > size.h;
            if (id === 'stage' && outside) {
                setDockPreview({
                    float: true,
                    rect: {
                        x: pointer.x - startRect.w / 2,
                        y: pointer.y - 16,
                        w: startRect.w,
                        h: startRect.h
                    }
                });
            } else {
                setDockPreview(null);
            }
        };

        const cancelDrag = () => {
            const cleanup = dragCleanupRef.current;
            if (cleanup) cleanup();
            setDraggingPanel(null);
            setDockPreview(null);
        };
        const finish = finishEvent => {
            const wasMoved = moved;
            const cleanup = () => {
                window.removeEventListener('pointermove', handleMove);
                window.removeEventListener('pointerup', finish);
                window.removeEventListener('pointercancel', cancelDrag);
                document.body.classList.remove('sky-layout-dragging-window');
                dragCleanupRef.current = null;
            };
            cleanup();
            setDraggingPanel(null);
            setDockPreview(null);
            if (!wasMoved || isFloating) return;
            const canvasRect = canvas.getBoundingClientRect();
            const pointer = {
                x: finishEvent.clientX - canvasRect.left,
                y: finishEvent.clientY - canvasRect.top
            };
            const size = canvasSizeRef.current;
            const target = findDropTarget(
                id,
                pointer,
                layoutRef.current.dockedRects,
                size
            );
            if (target) {
                setModel(previous => {
                    if (target.mode === 'swap') {
                        return Object.assign({}, previous, {
                            tree: swapLeaves(previous.tree, id, target.targetId)
                        });
                    }
                    const removed = removeLeaf(previous.tree, id);
                    if (!removed.tree) return previous;
                    const inserted = insertRelative(
                        removed.tree,
                        target.targetId,
                        id,
                        target.position
                    );
                    if (!inserted.inserted) return previous;
                    return Object.assign({}, previous, {tree: inserted.tree});
                });
                if (id === 'stage' || target.targetId === 'stage') {
                    setStageFitNonce(value => value + 1);
                }
                return;
            }
            const outside = pointer.x < 0 || pointer.y < 0 ||
                pointer.x > size.w || pointer.y > size.h;
            if (id === 'stage' && outside && size.w > 0 && size.h > 0) {
                const widthRatio = Math.min(0.62, Math.max(0.26, startRect.w / size.w));
                const heightRatio = Math.min(0.66, Math.max(0.24, startRect.h / size.h));
                const xRatio = Math.min(Math.max(0, (pointer.x - startRect.w / 2) / size.w), 1 - widthRatio);
                const yRatio = Math.min(Math.max(0, (pointer.y - 16) / size.h), 1 - heightRatio);
                setModel(previous => {
                    const removed = removeLeaf(previous.tree, id);
                    if (!removed.tree) return previous;
                    return Object.assign({}, previous, {
                        tree: removed.tree,
                        floating: Object.assign({}, previous.floating, {
                            stage: {x: xRatio, y: yRatio, w: widthRatio, h: heightRatio, auto: true}
                        }),
                        stageDockTree: previous.tree
                    });
                });
            }
        };

        window.addEventListener('pointermove', handleMove);
        window.addEventListener('pointerup', finish);
        window.addEventListener('pointercancel', cancelDrag);
        document.body.classList.add('sky-layout-dragging-window');
        dragCleanupRef.current = () => {
            window.removeEventListener('pointermove', handleMove);
            window.removeEventListener('pointerup', finish);
            window.removeEventListener('pointercancel', cancelDrag);
            document.body.classList.remove('sky-layout-dragging-window');
        };
    };

    const startFloatingResize = (event, id) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        const rect = layoutRef.current.rects[id];
        const size = canvasSizeRef.current;
        if (!rect || !(size.w > 0) || !(size.h > 0)) return;
        const startX = event.clientX;
        const startY = event.clientY;
        const minWidth = Math.min(260, size.w * 0.3);
        const minHeight = Math.min(200, size.h * 0.3);

        const handleMove = moveEvent => {
            const dx = moveEvent.clientX - startX;
            const dy = moveEvent.clientY - startY;
            const width = Math.min(size.w - rect.x, Math.max(minWidth, rect.w + dx));
            const height = Math.min(size.h - rect.y, Math.max(minHeight, rect.h + dy));
            setModel(previous => {
                if (!previous.floating[id]) return previous;
                const nextEntry = Object.assign({}, previous.floating[id], {
                    w: width / size.w,
                    h: height / size.h
                });
                if (id === 'stage') nextEntry.auto = false;
                const nextFloating = Object.assign({}, previous.floating, {
                    [id]: nextEntry
                });
                return Object.assign({}, previous, {floating: nextFloating});
            });
        };
        const cleanup = () => {
            window.removeEventListener('pointermove', handleMove);
            window.removeEventListener('pointerup', cleanup);
            window.removeEventListener('pointercancel', cleanup);
            document.body.classList.remove('sky-layout-resizing-window');
            dragCleanupRef.current = null;
        };
        document.body.classList.add('sky-layout-resizing-window');
        window.addEventListener('pointermove', handleMove);
        window.addEventListener('pointerup', cleanup);
        window.addEventListener('pointercancel', cleanup);
        dragCleanupRef.current = cleanup;
    };

    const toggleStageFloating = () => {
        const size = canvasSizeRef.current;
        setModel(previous => {
            if (previous.floating.stage) {
                const nextFloating = Object.assign({}, previous.floating);
                delete nextFloating.stage;
                const snapshot = previous.stageDockTree;
                const currentIds = getLeafIds(previous.tree).slice().sort().join(',');
                const snapshotIds = snapshot ?
                    getLeafIds(snapshot).filter(id => id !== 'stage').sort().join(',') :
                    null;
                let nextTree;
                if (snapshot && currentIds === snapshotIds) {
                    nextTree = snapshot;
                } else {
                    // 没有可用的停靠快照时：优先停回角色区上方（原 TurboWarp 结构），
                    // 否则追加到根布局最右侧。
                    const inserted = insertRelative(previous.tree, 'sprites', 'stage', 'top');
                    nextTree = inserted.inserted ?
                        inserted.tree : appendPanelToRoot(previous.tree, 'stage', 0.34);
                }
                return Object.assign({}, previous, {
                    tree: nextTree,
                    floating: nextFloating,
                    stageDockTree: undefined
                });
            }
            const rect = layoutRef.current.dockedRects.stage;
            if (!rect || !(size.w > 0) || !(size.h > 0)) return previous;
            const removed = removeLeaf(previous.tree, 'stage');
            if (!removed.tree) return previous;
            return Object.assign({}, previous, {
                tree: removed.tree,
                floating: Object.assign({}, previous.floating, {
                    stage: {
                        x: rect.x / size.w,
                        y: rect.y / size.h,
                        w: rect.w / size.w,
                        h: rect.h / size.h,
                        auto: true
                    }
                }),
                stageDockTree: previous.tree
            });
        });
    };

    const panelContent = {
        palette: (
            <React.Fragment>
                <div
                    ref={paletteHostRef}
                    data-sky-layout-palette-host="true"
                    style={{width: '100%', height: '100%'}}
                />
                {paletteExtras ? (
                    <div className={styles.paletteExtras}>{paletteExtras}</div>
                ) : null}
            </React.Fragment>
        ),
        workspace: (
            <div className={styles.workspaceHost}>
                {workspaceNode}
                {workspaceExtras ? (
                    <div className={styles.workspaceExtras}>{workspaceExtras}</div>
                ) : null}
            </div>
        ),
        stage: (
            <PreviewFit disableTransform={isStageFullScreen}>
                {stageNode}
            </PreviewFit>
        ),
        sprites: <div className={styles.spritesHost}>{spritesNode}</div>
    };

    const overlayRect = computed.union;
    const backpackVisible = !!(backpackNode && canvasSize.w > 0 && canvasSize.h > 0);
    const backpackReserveForStyle = backpackReserve || 0;

    return (
        <div
            ref={rootRef}
            className={classNames(
                styles.root,
                withDock ? styles.rootWithDock : null
            )}
        >
            <div
                ref={canvasRef}
                className={classNames(
                    styles.canvas,
                    paletteAnimating ? styles.canvasPaletteAnimating : null
                )}
                data-sky-layout-mode={model.mode}
            >
                {PANEL_IDS.map(id => {
                    const rect = computed.rects[id];
                    const isFloating = !!computed.floatingRects[id];
                    const style = rect ? {
                        left: `${rect.x}px`,
                        top: `${rect.y}px`,
                        width: `${rect.w}px`,
                        height: `${rect.h}px`,
                        zIndex: isFloating ? (isStageFullScreen ? 2000 : 50) : undefined
                    } : {display: 'none'};
                    return (
                        <section
                            key={id}
                            data-sky-layout-panel={id}
                            data-sky-layout-floating={isFloating ? 'true' : undefined}
                            data-sky-layout-palette-collapsed={
                                id === 'palette' && paletteCollapsed ? 'true' : undefined
                            }
                            data-sky-layout-palette-animating={
                                id === 'palette' && paletteAnimating ? 'true' : undefined
                            }
                            className={classNames(
                                styles.panel,
                                styles[`panel_${id}`],
                                isFloating ? styles.panelFloating : null,
                                draggingPanel === id ? styles.panelDragging : null,
                                id === 'palette' && paletteCollapsed ? styles.panelPaletteCollapsed : null
                            )}
                            style={style}
                        >
                            <header
                                className={styles.panelHeader}
                                data-sky-layout-drag-handle={id}
                                onPointerDown={event => startHeaderDrag(event, id)}
                            >
                                <span className={styles.panelIcon}>{ICONS[id]}</span>
                                <span className={styles.panelTitle}>{PANEL_TITLES[id]}</span>
                                {id === 'stage' ? (
                                    <button
                                        aria-label={isFloating ? '停靠预览窗口' : '浮动预览窗口'}
                                        className={styles.panelAction}
                                        data-no-drag="true"
                                        title={isFloating ? '停靠预览窗口' : '浮动预览窗口'}
                                        type="button"
                                        onPointerDown={event => event.stopPropagation()}
                                        onClick={toggleStageFloating}
                                    >
                                        {isFloating ? DOCK_ICON : FLOAT_ICON}
                                    </button>
                                ) : null}
                            </header>
                            <div
                                className={styles.panelBody}
                                data-sky-layout-panel-body={id}
                            >
                                {panelContent[id]}
                            </div>
                            {isFloating ? (
                                <div
                                    aria-hidden="true"
                                    className={styles.resizeHandle}
                                    onPointerDown={event => startFloatingResize(event, id)}
                                />
                            ) : null}
                        </section>
                    );
                })}

                {computed.splitters.map(splitter => (
                    <div
                        key={`split-${splitter.path.join('-')}-${splitter.index}`}
                        aria-orientation={splitter.axis === 'row' ? 'vertical' : 'horizontal'}
                        aria-valuemax={80}
                        aria-valuemin={20}
                        aria-valuenow={Math.round(
                            splitter.weights[splitter.index] * 100
                        )}
                        className={classNames(
                            styles.splitter,
                            splitter.axis === 'row' ?
                                styles.splitterVertical : styles.splitterHorizontal
                        )}
                        role="separator"
                        tabIndex={0}
                        title="拖动调整窗口占比，双击均分"
                        style={{
                            left: `${splitter.rect.x}px`,
                            top: `${splitter.rect.y}px`,
                            width: `${splitter.rect.w}px`,
                            height: `${splitter.rect.h}px`
                        }}
                        onDoubleClick={() => resetSplitterWeights(splitter)}
                        onPointerDown={event => startSplitterDrag(event, splitter)}
                    />
                ))}

                {tabOverlayNode && overlayRect ? (
                    <div
                        className={styles.tabOverlay}
                        style={{
                            left: `${overlayRect.x}px`,
                            top: `${overlayRect.y}px`,
                            width: `${overlayRect.w}px`,
                            height: `${overlayRect.h}px`,
                            display: tabOverlayActive ? 'block' : 'none'
                        }}
                    >
                        {tabOverlayNode}
                    </div>
                ) : null}

                {dockPreview ? (
                    <div
                        className={classNames(
                            styles.dropPreview,
                            dockPreview.float ? styles.dropPreviewFloat : null
                        )}
                        style={{
                            left: `${dockPreview.rect.x}px`,
                            top: `${dockPreview.rect.y}px`,
                            width: `${dockPreview.rect.w}px`,
                            height: `${dockPreview.rect.h}px`
                        }}
                    />
                ) : null}

                {backpackVisible ? (
                    <div
                        ref={backpackSlotRef}
                        className={styles.backpackSlot}
                        style={{
                            left: '0px',
                            top: `${canvasSize.h - backpackReserveForStyle}px`,
                            width: `${canvasSize.w}px`
                        }}
                    >
                        {backpackNode}
                    </div>
                ) : null}
            </div>
        </div>
    );
};

EditorLayout.propTypes = {
    backpackNode: PropTypes.node,
    isStageFullScreen: PropTypes.bool,
    layoutMode: PropTypes.oneOf([LAYOUT_MODES.TURBOWARP, LAYOUT_MODES.GANDI3]),
    paletteExtras: PropTypes.node,
    paletteHostRef: PropTypes.shape({current: PropTypes.any}),
    stageNode: PropTypes.node,
    spritesNode: PropTypes.node,
    tabOverlayActive: PropTypes.bool,
    tabOverlayNode: PropTypes.node,
    withDock: PropTypes.bool,
    workspaceExtras: PropTypes.node,
    workspaceNode: PropTypes.node
};

EditorLayout.defaultProps = {
    isStageFullScreen: false,
    layoutMode: LAYOUT_MODES.TURBOWARP,
    tabOverlayActive: false,
    withDock: false
};

export default EditorLayout;
