/**
 * Editor window layout model.
 *
 * The whole editor is a single recursive layout tree:
 *   - leaf: one of palette / workspace / stage / sprites
 *   - split: row (side by side) or col (stacked) with normalized weights
 *   - floating: windows positioned over the layout with normalized ratios
 *
 * "TurboWarp" and "Gandi3" are only different presets of this same model,
 * not two separate layout implementations.
 */

export const PANEL_IDS = ['palette', 'workspace', 'stage', 'sprites'];

export const PANEL_TITLES = {
    palette: '积木栏',
    workspace: '代码区',
    stage: '预览区',
    sprites: '角色区'
};

export const LAYOUT_MODES = {
    TURBOWARP: 'turbowarp',
    GANDI3: 'gandi3'
};

export const PANEL_GAP = 6;

export const leaf = id => ({type: 'leaf', id});

const normalizeWeights = weights => {
    if (!Array.isArray(weights) || !weights.length) return [];
    const positive = weights.map(value => (
        typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
    ));
    const sum = positive.reduce((total, value) => total + value, 0);
    if (!(sum > 0)) {
        return weights.map(() => 1 / weights.length);
    }
    return positive.map(value => value / sum);
};

export const createPreset = mode => {
    if (mode === LAYOUT_MODES.GANDI3) {
        return {
            mode: LAYOUT_MODES.GANDI3,
            tree: {
                type: 'split',
                axis: 'row',
                weights: normalizeWeights([1, 1, 1]),
                children: [leaf('sprites'), leaf('palette'), leaf('workspace')]
            },
            floating: {
                // 预览浮窗默认停靠在画布左上角（渲染时自动保留统一外边距）
                stage: {x: 0, y: 0, w: 0.45, h: 0.55, auto: true}
            }
        };
    }
    return {
        mode: LAYOUT_MODES.TURBOWARP,
        tree: {
            type: 'split',
            axis: 'row',
            weights: normalizeWeights([0.24, 0.29, 0.47]),
            children: [
                leaf('palette'),
                leaf('workspace'),
                {
                    type: 'split',
                    axis: 'col',
                    weights: normalizeWeights([0.53, 0.47]),
                    children: [leaf('stage'), leaf('sprites')]
                }
            ]
        },
        floating: {}
    };
};

const mapLeaves = (node, mapper) => {
    if (!node) return node;
    if (node.type === 'leaf') {
        return mapper(node);
    }
    return Object.assign({}, node, {
        children: node.children.map(child => mapLeaves(child, mapper))
    });
};

/**
 * Remove a leaf from the tree. Empty splits collapse; single-child splits are
 * replaced by their only child so nesting never grows without reason.
 */
export const removeLeaf = (tree, id) => {
    if (!tree) return {tree: null, removed: false};
    if (tree.type === 'leaf') {
        return tree.id === id ?
            {tree: null, removed: true} :
            {tree, removed: false};
    }
    let removedAny = false;
    const children = [];
    const weights = [];
    tree.children.forEach((child, index) => {
        const result = removeLeaf(child, id);
        if (result.removed) removedAny = true;
        if (result.tree) {
            children.push(result.tree);
            weights.push(tree.weights[index]);
        }
    });
    if (!removedAny) return {tree, removed: false};
    if (children.length === 0) return {tree: null, removed: true};
    if (children.length === 1) return {tree: children[0], removed: true};
    return {
        tree: Object.assign({}, tree, {
            children,
            weights: normalizeWeights(weights)
        }),
        removed: true
    };
};

/**
 * Insert a leaf next to a target leaf by splitting the target's cell.
 * position: 'left' | 'right' -> row split, 'top' | 'bottom' -> col split.
 */
export const insertRelative = (tree, targetId, id, position) => {
    if (!tree || tree.type !== 'leaf') {
        if (!tree) return {tree, inserted: false};
        for (let i = 0; i < tree.children.length; i += 1) {
            const result = insertRelative(tree.children[i], targetId, id, position);
            if (result.inserted) {
                const children = tree.children.slice();
                children[i] = result.tree;
                return {
                    tree: Object.assign({}, tree, {children}),
                    inserted: true
                };
            }
        }
        return {tree, inserted: false};
    }
    if (tree.id !== targetId) return {tree, inserted: false};

    const dragged = leaf(id);
    const target = leaf(targetId);
    const horizontal = position === 'left' || position === 'right';
    const before = position === 'left' || position === 'top';
    return {
        tree: {
            type: 'split',
            axis: horizontal ? 'row' : 'col',
            weights: normalizeWeights([1, 1]),
            children: before ? [dragged, target] : [target, dragged]
        },
        inserted: true
    };
};

export const swapLeaves = (tree, idA, idB) => mapLeaves(tree, node => {
    if (node.id === idA) return leaf(idB);
    if (node.id === idB) return leaf(idA);
    return node;
});

export const updateWeightsByPath = (tree, path, nextWeights) => {
    if (!tree || !path || !path.length) {
        if (tree && tree.type === 'split') {
            return Object.assign({}, tree, {weights: normalizeWeights(nextWeights)});
        }
        return tree;
    }
    if (!tree || tree.type !== 'split') return tree;
    const [index, ...rest] = path;
    if (typeof index !== 'number' || !tree.children[index]) return tree;
    const children = tree.children.slice();
    children[index] = updateWeightsByPath(children[index], rest, nextWeights);
    return Object.assign({}, tree, {children});
};

/**
 * Append a panel to the right edge of the root as a new column (used when a
 * floating window is docked back without a specific drop target).
 */
export const appendPanelToRoot = (tree, id, weight = 0.3) => {
    if (!tree) return leaf(id);
    if (tree.type === 'leaf') {
        return {
            type: 'split',
            axis: 'row',
            weights: normalizeWeights([1 - weight, weight]),
            children: [tree, leaf(id)]
        };
    }
    if (tree.axis === 'row') {
        const oldWeights = normalizeWeights(tree.weights);
        const oldTotal = 1 - weight;
        return Object.assign({}, tree, {
            weights: normalizeWeights([
                ...oldWeights.map(value => value * oldTotal),
                weight
            ]),
            children: [...tree.children, leaf(id)]
        });
    }
    return {
        type: 'split',
        axis: 'row',
        weights: normalizeWeights([1 - weight, weight]),
        children: [tree, leaf(id)]
    };
};

export const clampFloatingRect = (rect, canvasWidth, canvasHeight) => {
    const minW = Math.min(260, Math.max(140, canvasWidth * 0.28));
    const minH = Math.min(180, Math.max(120, canvasHeight * 0.26));
    const width = Math.min(canvasWidth, Math.max(minW, rect.w * canvasWidth));
    const height = Math.min(canvasHeight, Math.max(minH, rect.h * canvasHeight));
    const x = Math.min(Math.max(0, rect.x * canvasWidth), Math.max(0, canvasWidth - width));
    const y = Math.min(Math.max(0, rect.y * canvasHeight), Math.max(0, canvasHeight - height));
    if (!(canvasWidth > 0) || !(canvasHeight > 0)) return rect;
    return {
        x: x / canvasWidth,
        y: y / canvasHeight,
        w: width / canvasWidth,
        h: height / canvasHeight
    };
};

const walk = (node, rect, path, context) => {
    if (!node) return;
    if (node.type === 'leaf') {
        context.rects[node.id] = rect;
        return;
    }
    const gap = context.gap;
    const children = node.children || [];
    if (!children.length) return;
    const weights = normalizeWeights(node.weights);
    const horizontal = node.axis === 'row';
    const totalGap = gap * Math.max(0, children.length - 1);
    const available = horizontal ?
        Math.max(0, rect.w - totalGap) :
        Math.max(0, rect.h - totalGap);
    let cursor = horizontal ? rect.x : rect.y;
    const childRects = [];
    children.forEach((child, index) => {
        const size = available * weights[index];
        const childRect = horizontal ? {
            x: cursor,
            y: rect.y,
            w: size,
            h: rect.h
        } : {
            x: rect.x,
            y: cursor,
            w: rect.w,
            h: size
        };
        childRects.push(childRect);
        walk(child, childRect, [...path, index], context);
        cursor += size + gap;
    });
    for (let i = 0; i < childRects.length - 1; i += 1) {
        const current = childRects[i];
        context.splitters.push({
            axis: horizontal ? 'row' : 'col',
            path,
            index: i,
            weights,
            parentRect: rect,
            available,
            gap,
            count: children.length,
            rect: horizontal ? {
                x: current.x + current.w,
                y: rect.y,
                w: gap,
                h: rect.h
            } : {
                x: rect.x,
                y: current.y + current.h,
                w: rect.w,
                h: gap
            }
        });
    }
};

/**
 * Compute pixel rects, floating rects and splitter handles for a canvas size.
 */
export const computeLayout = (tree, floating, canvasWidth, canvasHeight, options = {}) => {
    const gap = options.gap === undefined ? PANEL_GAP : options.gap;
    const context = {
        gap,
        rects: {},
        splitters: []
    };
    if (tree && canvasWidth > 0 && canvasHeight > 0) {
        walk(tree, {x: 0, y: 0, w: canvasWidth, h: canvasHeight}, [], context);
    }
    const floatingRects = {};
    Object.keys(floating || {}).forEach(id => {
        if (!(canvasWidth > 0) || !(canvasHeight > 0)) return;
        const item = clampFloatingRect(floating[id], canvasWidth, canvasHeight);
        floatingRects[id] = {
            x: item.x * canvasWidth,
            y: item.y * canvasHeight,
            w: item.w * canvasWidth,
            h: item.h * canvasHeight,
            ratio: item
        };
    });
    return {
        rects: context.rects,
        splitters: context.splitters,
        floatingRects
    };
};

export const unionRect = (rects, ids) => {
    const list = ids.map(id => rects[id]).filter(Boolean);
    if (!list.length) return null;
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    list.forEach(rect => {
        left = Math.min(left, rect.x);
        top = Math.min(top, rect.y);
        right = Math.max(right, rect.x + rect.w);
        bottom = Math.max(bottom, rect.y + rect.h);
    });
    if (!Number.isFinite(left) || right <= left || bottom <= top) return null;
    return {
        x: left,
        y: top,
        w: right - left,
        h: bottom - top
    };
};

export const withBottomReserve = (rects, ids, reserve) => {
    if (!(reserve > 0)) return rects;
    const next = Object.assign({}, rects);
    ids.forEach(id => {
        const rect = next[id];
        if (!rect) return;
        const available = Math.max(48, rect.h - reserve);
        next[id] = Object.assign({}, rect, {h: available});
    });
    return next;
};

export const getLeafIds = (tree, result = []) => {
    if (!tree) return result;
    if (tree.type === 'leaf') {
        result.push(tree.id);
        return result;
    }
    tree.children.forEach(child => getLeafIds(child, result));
    return result;
};
