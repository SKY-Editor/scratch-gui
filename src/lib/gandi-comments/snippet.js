/**
 * R138: one embedded gandi-dsl block snippet inside an advanced comment.
 * Shows a real Blockly thumbnail; can be removed, or dragged out into the
 * workspace (compiled through our gandi-dsl subset reader).
 */
import {compileGandiDsl} from './dsl';
import {drawBlock} from './thumb-stage';

const toWorkspace = (ws, clientX, clientY) => {
    const ctm = ws?.getCanvas?.()?.getScreenCTM?.();
    if (!ctm) return null;
    const det = (ctm.a * ctm.d) - (ctm.b * ctm.c) || 1;
    const dx = clientX - ctm.e;
    const dy = clientY - ctm.f;
    return {
        x: ((dx * ctm.d) - (dy * ctm.c)) / det,
        y: ((dy * ctm.a) - (dx * ctm.b)) / det
    };
};

const pointerInside = (el, x, y) => {
    if (!el || !el.getBoundingClientRect) return false;
    const r = el.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
};

/** Drop a compiled snippet into the main workspace at the pointer position. */
const dropIntoWorkspace = (dsl, clientX, clientY, grabOffset, ctx, onError) => {
    const Blockly = ctx.Blockly;
    const ws = Blockly?.getMainWorkspace?.();
    if (!Blockly || !ws) return false;
    const el = ws.getParentSvg?.() || ws.svgGroup_?.ownerSVGElement || ws.svgGroup_;
    if (!pointerInside(el, clientX, clientY)) return false;
    const result = compileGandiDsl(dsl, Blockly, ctx.dslOptions?.());
    if (!result.ok) {
        onError?.('这段 Gandi 文本暂时无法转换回积木');
        return false;
    }
    let dom;
    try {
        dom = Blockly.Xml.textToDom(`<xml>${result.xml}</xml>`);
    } catch (e) {
        return false;
    }
    const hit = toWorkspace(ws, clientX, clientY);
    if (!hit) return false;
    const scale = ws.scale || 1;
    const at = {x: hit.x - (grabOffset.x / scale), y: hit.y - (grabOffset.y / scale)};
    let block = null;
    let startedGroup = false;
    try {
        if (!Blockly.Events.getGroup()) {
            Blockly.Events.setGroup(true);
            startedGroup = true;
        }
        block = Blockly.Xml.domToBlock(dom.firstElementChild, ws);
        if (block) {
            const pos = block.getRelativeToSurfaceXY?.() || {x: 0, y: 0};
            if (block.moveBy) block.moveBy(at.x - pos.x, at.y - pos.y);
        }
    } catch (e) {
        block = null;
    } finally {
        if (startedGroup) {
            try { Blockly.Events.setGroup(false); } catch (e) { /* ignore */ }
        }
    }
    if (!block) {
        onError?.('插入积木失败');
        return false;
    }
    try { block.select?.(); } catch (e) { /* ignore */ }
    return true;
};

export const mountSnippet = (part, changed, ownerWorkspace, ctx) => {
    const el = document.createElement('div');
    let cancelDrag = () => undefined;
    el.disposeSnippet = () => cancelDrag();
    el.className = 'gc-snip';
    el.contentEditable = 'false';
    el.setAttribute('data-snippet', '1');
    el.setAttribute('data-id', part.id || '');
    el.setAttribute('data-dsl', part.dsl || '');
    if (part.fenceSource) el.setAttribute('data-fence-source', JSON.stringify(part.fenceSource));
    if (part.label) el.setAttribute('data-label', part.label);
    el.title = part.label ? `${part.label} · 拖入工作区即可使用这段积木` : '拖入工作区即可使用这段积木';

    const view = document.createElement('div');
    view.className = 'gc-snip-view';
    el.appendChild(view);

    const Blockly = ctx.Blockly;
    let rendered = false;
    if (Blockly) {
        const compiled = compileGandiDsl(part.dsl, Blockly, ctx.dslOptions?.() || {});
        if (compiled.ok) {
            try {
                const dom = Blockly.Xml.textToDom(`<xml>${compiled.xml}</xml>`);
                const thumb = drawBlock(Blockly, dom.firstElementChild);
                if (thumb) {
                    const pad = 6;
                    const w = thumb.width + (pad * 2);
                    const h = thumb.height + (pad * 2);
                    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
                    svg.setAttribute('class', 'gc-snip-svg');
                    svg.setAttribute('viewBox', `${thumb.x - pad} ${thumb.y - pad} ${w} ${h}`);
                    svg.setAttribute('preserveAspectRatio', 'xMinYMin meet');
                    const fit = Math.min(1, 240 / w, 220 / h);
                    svg.style.width = `${Math.round(w * fit)}px`;
                    svg.style.height = `${Math.round(h * fit)}px`;
                    svg.appendChild(thumb.node.cloneNode(true));
                    thumb.dispose();
                    view.appendChild(svg);
                    rendered = true;
                }
            } catch (e) {
                rendered = false;
            }
        }
    }

    if (!rendered) {
        const source = document.createElement('pre');
        source.textContent = part.dsl || '';
        source.className = 'gc-snip-src';
        view.appendChild(source);
    }

    // Remove button
    const remove = document.createElement('button');
    remove.className = 'gc-snip-x';
    remove.type = 'button';
    remove.title = '移除这段积木';
    remove.textContent = '×';
    remove.addEventListener('pointerdown', e => e.stopPropagation());
    remove.addEventListener('mousedown', e => {
        e.preventDefault();
        e.stopPropagation();
    });
    remove.addEventListener('click', e => {
        e.preventDefault();
        e.stopPropagation();
        const host = el.parentElement;
        el.disposeSnippet();
        el.remove();
        host?.dispatchEvent(new CustomEvent('gc-snippet-changed', {bubbles: true}));
        changed();
    });
    el.appendChild(remove);

    const hint = document.createElement('span');
    hint.className = 'gc-snip-hint';
    hint.textContent = rendered ? '拖出以使用 →' : 'DSL 原文';
    el.appendChild(hint);

    // Drag snippet out to the workspace
    el.addEventListener('pointerdown', e => {
        if (e.button !== 0 || !rendered) return;
        e.preventDefault();
        e.stopPropagation();
        cancelDrag();
        const prev = document.body.style.userSelect;
        let dragging = false;

        const svg = view.querySelector('svg');
        const art = (svg ?? el).getBoundingClientRect();
        const grab = {x: e.clientX - art.left, y: e.clientY - art.top};

        const ghost = document.createElement('div');
        ghost.className = 'gc-snip-ghost';
        if (svg) ghost.appendChild(svg.cloneNode(true));
        const cleanup = () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', cancel);
            window.removeEventListener('blur', cleanup);
            window.removeEventListener('keydown', key);
            ghost.remove();
            el.classList.remove('is-dragging');
            if (dragging) document.body.style.userSelect = prev;
            cancelDrag = () => undefined;
        };
        const move = ev => {
            if (ev.pointerId !== e.pointerId) return;
            if (!el.isConnected) {
                cleanup();
                return;
            }
            if (!dragging && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) >= 5) {
                dragging = true;
                document.body.style.userSelect = 'none';
                el.classList.add('is-dragging');
                document.body.appendChild(ghost);
            }
            ghost.style.transform = `translate(${ev.clientX - grab.x}px, ${ev.clientY - grab.y}px)`;
        };
        const up = ev => {
            if (ev.pointerId !== e.pointerId) return;
            const shouldDrop = dragging && el.isConnected;
            cleanup();
            if (shouldDrop) {
                dropIntoWorkspace(part.dsl, ev.clientX, ev.clientY, grab, ctx, ctx.notify);
            }
        };
        const cancel = ev => {
            if (ev.pointerId === e.pointerId) cleanup();
        };
        const key = ev => {
            if (ev.key === 'Escape') cleanup();
        };
        cancelDrag = cleanup;
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', cancel);
        window.addEventListener('blur', cleanup);
        window.addEventListener('keydown', key);
    });

    return el;
};