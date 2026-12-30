/**
 * R138: off-screen Blockly workspace used to draw real block thumbnails for
 * gandi-dsl snippets inside advanced comments. Blocks are built in the shared
 * off-screen workspace, measured, cloned into the comment, and disposed.
 */

let stage = null;

const dropTextLayer = (Blockly, ws) => {
    const Layer = Blockly.TextLayer;
    if (!Layer) return;
    for (const key of Object.keys(ws)) {
        try {
            if (ws[key] instanceof Layer) {
                ws[key].dispose?.();
                ws[key] = null;
            }
        } catch (e) { /* ignore */ }
    }
};

const makeStage = (Blockly, mainWs) => {
    const div = document.createElement('div');
    div.className = 'block-thumb-stage sky-block-thumb-stage';
    div.style.cssText = 'position:fixed;left:-4000px;top:0;width:900px;height:600px;pointer-events:none;';
    document.body.appendChild(div);
    const wasMain = Blockly.mainWorkspace;
    let ws = null;
    try {
        const options = {
            toolbox: null,
            trashcan: false,
            scrollbars: false,
            readOnly: true,
            media: mainWs?.options?.pathToMedia,
            zoom: {controls: false, wheel: false, startScale: 1}
        };
        ws = Blockly.inject(div, options);
    } finally {
        if (wasMain) Blockly.mainWorkspace = wasMain;
    }
    dropTextLayer(Blockly, ws);
    return {div, ws};
};

const ensureStage = (Blockly) => {
    if (stage) return stage;
    const mainWs = Blockly.getMainWorkspace?.() || Blockly.mainWorkspace;
    stage = makeStage(Blockly, mainWs);
    return stage;
};

export const resetThumbStage = () => {
    if (!stage) return;
    try {
        stage.ws.dispose();
    } catch (e) { /* ignore */ }
    try {
        stage.div.remove();
    } catch (e) { /* ignore */ }
    stage = null;
};

/**
 * Build one block from a <block> XML element in the off-screen workspace.
 * Returns {node, x, y, width, height, dispose} or null.
 */
export const drawBlock = (Blockly, blockXmlElement) => {
    if (!Blockly || !blockXmlElement) return null;
    let st;
    try {
        st = ensureStage(Blockly);
    } catch (e) {
        return null;
    }
    const ws = st.ws;
    let block = null;
    const eventsWereEnabled = Blockly.Events?.isEnabled?.();
    try {
        if (eventsWereEnabled) Blockly.Events.disable();
        const copy = blockXmlElement.cloneNode(true);
        copy.removeAttribute('id');
        block = Blockly.Xml.domToBlock(copy, ws);
    } catch (e) {
        block = null;
    } finally {
        try {
            if (eventsWereEnabled && Blockly.Events?.enable) Blockly.Events.enable();
        } catch (e) { /* ignore */ }
    }
    if (!block) return null;
    const node = block.getSvgRoot?.();
    if (!node) {
        try { block.dispose(false); } catch (e) { /* ignore */ }
        return null;
    }
    let box;
    try {
        box = node.getBBox();
    } catch (e) {
        box = {x: 0, y: 0, width: 120, height: 32};
    }
    try { node.removeAttribute('transform'); } catch (e) { /* ignore */ }
    return {
        node,
        x: box.x,
        y: box.y,
        width: Math.max(1, box.width),
        height: Math.max(1, box.height),
        block,
        dispose: () => {
            const on = Blockly.Events?.isEnabled?.();
            try {
                if (on) Blockly.Events.disable();
                block.dispose(false);
            } catch (e) {
                // already disposed with stage
            } finally {
                try {
                    if (on && Blockly.Events?.enable) Blockly.Events.enable();
                } catch (e) { /* ignore */ }
            }
        }
    };
};