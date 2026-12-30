/**
 * R138: content of a Gandi advanced comment — one continuous contentEditable
 * area with Markdown rich text and embedded gandi-dsl block snippets.
 * Ported from Gandi 3.0 comments/CommentBody.tsx as plain DOM (no React inside
 * SVG foreignObject, which keeps events and selection predictable in SKYEditor).
 */
import {appendSnippet, decode, encode, newPartId, replaceSnippet} from './content';
import {mdToNodes, nodeToMd} from './markdown';
import {mountSnippet} from './snippet';
import {applyBlock, blockKindAt, formatOnType, tidy, toggleFormat} from './rich-text';

const TOOL_ITEMS = [
    {key: 'h1', label: 'H1', title: '大标题   # ', attr: 'block'},
    {key: 'h2', label: 'H2', title: '小标题   ## ', attr: 'block'},
    {sep: true},
    {key: 'bold', html: '<b>B</b>', title: '加粗   **文字**', attr: 'cmd'},
    {key: 'italic', html: '<i>I</i>', title: '斜体   *文字*', attr: 'cmd'},
    {key: 'code', label: '<>', title: '行内代码   `文字`', attr: 'cmd'},
    {sep: true},
    {key: 'list', label: '☰', title: '列表   - ', attr: 'block'},
    {key: 'quote', label: '❝', title: '引用   > ', attr: 'block'}
];

const disposeSnippets = host => {
    host.querySelectorAll('[data-snippet]').forEach(node => node.disposeSnippet?.());
};

const layout = (host, parts, onChanged, ownerWorkspace, ctx) => {
    disposeSnippets(host);
    host.textContent = '';
    for (const p of parts) {
        if (p.kind === 'text') {
            for (const node of mdToNodes(p.md)) host.appendChild(node);
        } else {
            host.appendChild(mountSnippet(p, onChanged, ownerWorkspace, ctx));
        }
    }
    if (!host.firstChild) {
        const div = document.createElement('div');
        div.appendChild(document.createElement('br'));
        host.appendChild(div);
    }
};

const harvest = host => {
    const out = [];
    let buffer = [];
    const flush = () => {
        const md = buffer.join('\n');
        if (md.trim()) out.push({kind: 'text', id: newPartId('t'), md});
        buffer = [];
    };
    for (const node of Array.from(host.childNodes)) {
        if (node.nodeType === Node.ELEMENT_NODE) {
            if (node.matches('[data-snippet]')) {
                flush();
                let fenceSource;
                const rawFence = node.getAttribute('data-fence-source');
                if (rawFence) {
                    try { fenceSource = JSON.parse(rawFence); } catch (e) { fenceSource = undefined; }
                }
                out.push({
                    kind: 'blocks',
                    id: node.getAttribute('data-id') || newPartId('b'),
                    dsl: node.getAttribute('data-dsl') || '',
                    label: node.getAttribute('data-label') || undefined,
                    fenceSource
                });
                continue;
            }
            buffer.push(nodeToMd(node));
        } else if (node.nodeType === Node.TEXT_NODE) {
            buffer.push(node.textContent ?? '');
        }
    }
    flush();
    return out.length ? out : [{kind: 'text', id: newPartId('t'), md: ''}];
};

const readCommentText = comment => {
    try {
        return comment.getText?.() ?? '';
    } catch (e) {
        return '';
    }
};

/**
 * Create the rich-content handle for one comment.
 * Returns {setText, focus, blur, dispose, acceptDsl, grow}.
 */
export const createCommentBody = (comment, body, ctx) => {
    body.classList.add('gc-host');
    const mount = document.createElement('div');
    mount.className = 'gc-mount';
    body.appendChild(mount);

    // Editing toolbar (height 0 until the comment gets focus, like Gandi).
    const tools = document.createElement('div');
    tools.className = 'gc-tools';
    for (const item of TOOL_ITEMS) {
        if (item.sep) {
            const sep = document.createElement('span');
            sep.className = 'gc-tools-sep';
            tools.appendChild(sep);
            continue;
        }
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.title = item.title;
        btn.setAttribute(item.attr === 'cmd' ? 'data-cmd' : 'data-block', item.key);
        if (item.html) btn.innerHTML = item.html;
        else btn.textContent = item.label;
        tools.appendChild(btn);
    }

    const host = document.createElement('div');
    host.className = 'gc-doc';
    host.setAttribute('contenteditable', 'true');
    host.setAttribute('spellcheck', 'false');
    host.setAttribute('data-placeholder', '输入说明… 也可拖入积木');
    host.setAttribute('role', 'textbox');
    host.setAttribute('aria-multiline', 'true');

    mount.appendChild(tools);
    mount.appendChild(host);

    const ownerWorkspace = comment.workspace ?? comment.block_?.workspace;
    let text = readCommentText(comment);
    let savedDom = null;

    const grow = () => {
        try {
            const need = host.scrollHeight + 46;
            const now = comment.getHeightWidth?.()?.height ?? 0;
            if (need > now + 2) {
                const width = comment.getHeightWidth?.()?.width ?? 300;
                comment.setSize(Math.max(width, 300), Math.min(560, need));
            }
        } catch (e) { /* ignore */ }
    };

    const writeText = next => {
        try {
            comment.setText(next);
        } catch (e) {
            // Comment may have been disposed.
        }
    };

    const save = () => {
        if (savedDom && savedDom.isEqualNode(host)) return;
        tidy(host);
        const next = encode(harvest(host));
        savedDom = host.cloneNode(true);
        if (next !== text) {
            text = next;
            writeText(next);
            setTimeout(grow, 30);
        }
    };

    const relayout = () => {
        layout(host, decode(text), save, ownerWorkspace, ctx);
        savedDom = host.cloneNode(true);
        setTimeout(grow, 80);
    };
    relayout();

    const refreshHere = () => {
        const here = blockKindAt(host);
        tools.querySelectorAll('button[data-block]').forEach(btn => {
            btn.classList.toggle('is-on', btn.getAttribute('data-block') === here);
        });
    };

    // Toolbar buttons use native mousedown so the editor keeps focus/selection.
    const onToolDown = e => {
        e.preventDefault();
        e.stopPropagation();
        const btn = e.target?.closest?.('button');
        if (!btn) return;
        const inline = btn.dataset.cmd;
        const block = btn.dataset.block;
        if (inline) toggleFormat(inline);
        else if (block) applyBlock(host, blockKindAt(host) === block ? 'text' : block);
        else return;
        save();
        refreshHere();
    };
    tools.addEventListener('mousedown', onToolDown);

    const onFocusIn = () => {
        tools.classList.add('is-open');
        refreshHere();
    };
    const onFocusOut = () => {
        tools.classList.remove('is-open');
        save();
    };
    const onInput = e => {
        const typed = e.data ?? '';
        if (typed && formatOnType(typed)) {
            save();
            refreshHere();
            return;
        }
        save();
    };
    const stop = e => e.stopPropagation();
    const onWheel = e => e.stopPropagation();
    const onBlurSave = () => save();
    const onMouseUp = () => refreshHere();
    const onKeyUp = () => refreshHere();
    const onKeyDown = e => {
        e.stopPropagation();
    };
    const onPointerDown = e => {
        e.stopPropagation();
    };
    const onMouseDown = e => {
        e.stopPropagation();
    };

    // Images are not allowed in comments.
    const hasImage = data => !!data && (
        Array.from(data.items ?? []).some(item => item.kind === 'file') ||
        /<img[\s>]/i.test(data.getData('text/html') || ''));
    const onPaste = e => {
        if (!hasImage(e.clipboardData)) return;
        e.preventDefault();
        const plain = e.clipboardData?.getData('text/plain') ?? '';
        if (plain && document.execCommand) {
            try { document.execCommand('insertText', false, plain); } catch (err) { /* ignore */ }
        } else {
            ctx.notify?.('注释里不能放图片');
        }
    };
    const onDrop = e => {
        if (Array.from(e.dataTransfer?.items ?? []).some(item => item.kind === 'file')) {
            e.preventDefault();
            ctx.notify?.('注释里不能放图片');
        }
    };
    const onSnippetChanged = () => save();

    host.addEventListener('focusin', onFocusIn);
    host.addEventListener('focusout', onFocusOut);
    host.addEventListener('blur', onBlurSave);
    host.addEventListener('input', onInput);
    host.addEventListener('mouseup', onMouseUp);
    host.addEventListener('keyup', onKeyUp);
    host.addEventListener('keydown', onKeyDown);
    host.addEventListener('pointerdown', onPointerDown);
    host.addEventListener('mousedown', onMouseDown);
    host.addEventListener('mouseup', onMouseUp);
    host.addEventListener('wheel', onWheel, {passive: true});
    host.addEventListener('paste', onPaste);
    host.addEventListener('drop', onDrop);
    host.addEventListener('gc-snippet-changed', onSnippetChanged);
    mount.addEventListener('touchstart', e => e.stopPropagation(), {passive: true});

    const snippetElements = () => Array.from(host.querySelectorAll('[data-snippet]'));
    // Re-render every block preview after the block colour theme changes.
    // Existing thumbnails are cloned SVGs with their colours baked in, so they
    // have to be built again from their stored DSL to follow the new palette.
    const refreshTheme = () => {
        if (!host.isConnected) return;
        for (const el of snippetElements()) {
            let fenceSource;
            const rawFence = el.getAttribute('data-fence-source');
            if (rawFence) {
                try { fenceSource = JSON.parse(rawFence); } catch (e) { fenceSource = undefined; }
            }
            const part = {
                kind: 'blocks',
                id: el.getAttribute('data-id') || newPartId('b'),
                dsl: el.getAttribute('data-dsl') || '',
                label: el.getAttribute('data-label') || undefined,
                fenceSource
            };
            let next;
            try {
                next = mountSnippet(part, save, ownerWorkspace, ctx);
            } catch (e) {
                continue;
            }
            el.disposeSnippet?.();
            el.replaceWith(next);
        }
        savedDom = host.cloneNode(true);
    };
    const clearHover = () => {
        body.classList.remove('is-drop');
        snippetElements().forEach(el => el.classList.remove('is-target'));
    };
    const snippetIndexAt = (x, y) => {
        const snips = snippetElements();
        for (let i = snips.length - 1; i >= 0; i--) {
            const r = snips[i].getBoundingClientRect();
            if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return i;
        }
        return -1;
    };
    const hoverAt = (x, y) => {
        clearHover();
        if (x < 0 || y < 0 || !host.isConnected) return;
        const snips = snippetElements();
        for (let i = snips.length - 1; i >= 0; i--) {
            const r = snips[i].getBoundingClientRect();
            if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
                snips[i].classList.add('is-target');
                return;
            }
        }
        const r = mount.getBoundingClientRect();
        if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) body.classList.add('is-drop');
    };
    const acceptDsl = (dsl, replaceAt = -1) => {
        if (!dsl) return;
        clearHover();
        const next = replaceAt >= 0 ? replaceSnippet(text, dsl, replaceAt) : appendSnippet(text, dsl);
        if (next === text) return;
        text = next;
        writeText(next);
        relayout();
        setTimeout(grow, 60);
    };

    // Keep workspace gestures from starting inside the foreignObject content,
        // but let mouseup bubble: a block dragged from the workspace must still
        // receive its drop event when released over a comment.
        for (const eventName of ['pointerdown', 'mousedown', 'touchstart']) {
            body.addEventListener(eventName, e => e.stopPropagation(), {passive: eventName === 'touchstart'});
        }

    return {
        setText(next) {
            if (typeof next === 'string' && next !== text) {
                text = next;
                relayout();
            }
        },
        focus() {
            host.focus();
        },
        blur() {
            host.blur();
        },
        grow,
        acceptDsl,
        snippetIndexAt,
        hoverAt,
        clearHover,
        refreshTheme,
        dispose() {
            clearHover();
            disposeSnippets(host);
            host.removeEventListener('focusin', onFocusIn);
            host.removeEventListener('focusout', onFocusOut);
            host.removeEventListener('blur', onBlurSave);
            host.removeEventListener('input', onInput);
            host.removeEventListener('mouseup', onMouseUp);
            host.removeEventListener('keyup', onKeyUp);
            host.removeEventListener('keydown', onKeyDown);
            host.removeEventListener('pointerdown', onPointerDown);
            host.removeEventListener('mousedown', onMouseDown);
            host.removeEventListener('wheel', onWheel);
            host.removeEventListener('paste', onPaste);
            host.removeEventListener('drop', onDrop);
            host.removeEventListener('gc-snippet-changed', onSnippetChanged);
            tools.removeEventListener('mousedown', onToolDown);
            mount.remove();
        }
    };
};