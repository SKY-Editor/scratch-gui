/**
 * R138: lightweight rich text helpers for Gandi advanced comments.
 * Ported from Gandi 3.0 comments/richText.ts.
 */

const INLINE = [
    {re: /\*\*([^*\n]+)\*\*$/, cmd: 'bold'},
    {re: /(?<!\*)\*([^*\n]+)\*$/, cmd: 'italic'},
    {re: /~~([^~\n]+)~~$/, cmd: 'strikeThrough'},
    {re: /`([^`\n]+)`$/, cmd: 'code'}
];

const BLOCK = [
    {re: /^#\s$/, kind: 'h1'},
    {re: /^##\s$/, kind: 'h2'},
    {re: /^###\s$/, kind: 'h3'},
    {re: /^[-*]\s$/, kind: 'list'},
    {re: /^\d+\.\s$/, kind: 'list'},
    {re: /^>\s$/, kind: 'quote'}
];

const cursorBefore = () => {
    const sel = window.getSelection();
    if (!sel || !sel.isCollapsed || sel.rangeCount === 0) return null;
    const node = sel.anchorNode;
    if (!node || node.nodeType !== Node.TEXT_NODE) return null;
    const offset = sel.anchorOffset;
    return {node, text: (node.textContent ?? '').slice(0, offset), offset};
};

const selectText = (node, from, to) => {
    const range = document.createRange();
    range.setStart(node, from);
    range.setEnd(node, to);
    const sel = window.getSelection();
    if (sel) {
        sel.removeAllRanges();
        sel.addRange(range);
    }
};

/** Apply Markdown on-type shortcuts after the user types a character. */
export const formatOnType = justTyped => {
    const at = cursorBefore();
    if (!at) return false;
    try {
        document.execCommand('styleWithCSS', false, 'false');
    } catch (e) {
        // ignore
    }

    for (const rule of INLINE) {
        const m = rule.re.exec(at.text);
        if (!m) continue;
        const start = at.offset - m[0].length;
        const inner = m[1];
        selectText(at.node, start, at.offset);
        try {
            if (rule.cmd === 'code') {
                document.execCommand('insertHTML', false,
                    `<code>${inner.replace(/[<>&]/g, c =>
                        ({'<': '&lt;', '>': '&gt;', '&': '&amp;'}[c]))}</code>&nbsp;`);
            } else {
                document.execCommand('insertText', false, inner);
                selectText(at.node, start, start + inner.length);
                document.execCommand(rule.cmd);
                const sel = window.getSelection();
                if (sel) sel.collapseToEnd();
                document.execCommand(rule.cmd);
            }
        } catch (e) {
            return false;
        }
        return true;
    }

    if (justTyped === ' ') {
        for (const rule of BLOCK) {
            if (!rule.re.test(at.text)) continue;
            selectText(at.node, 0, at.offset);
            try {
                document.execCommand('delete');
                if (rule.kind === 'list') {
                    // First decide ordered vs unordered from the marker that was typed.
                    if (/^\d+\.\s$/.test(at.text)) document.execCommand('insertOrderedList');
                    else document.execCommand('insertUnorderedList');
                } else {
                    document.execCommand('formatBlock', false, rule.kind);
                }
            } catch (e) {
                // ignore
            }
            return true;
        }
    }
    return false;
};

/** Remove empty style spans left behind by execCommand. */
export const tidy = host => {
    host.querySelectorAll('span').forEach(span => {
        if (span.attributes.length === 0 ||
            (span.getAttribute('style') && span.children.length === 0 &&
             !/font-weight|font-style|text-decoration/i.test(span.getAttribute('style') ?? ''))) {
            const parent = span.parentNode;
            while (span.firstChild) parent?.insertBefore(span.firstChild, span);
            span.remove();
        }
    });
};

/** Change the top-level block containing the caret (H1/H2/list/quote/plain). */
export const applyBlock = (host, kind) => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    let node = sel.anchorNode;
    while (node && node.parentNode !== host) node = node.parentNode;
    if (!node || node.nodeType !== Node.ELEMENT_NODE) return;
    const old = node;
    if (old.matches('[data-snippet]')) return;

    const inner = old.matches('ul, ol') ?
        Array.from(old.children).map(li => li.innerHTML).join('<br>') :
        (old.innerHTML || old.textContent || '');
    let made;
    if (kind === 'list') {
        made = document.createElement('ul');
        const li = document.createElement('li');
        li.innerHTML = inner || '<br>';
        made.appendChild(li);
    } else {
        made = document.createElement(kind === 'quote' ? 'blockquote' : kind === 'text' ? 'div' : kind);
        made.innerHTML = inner || '<br>';
    }
    old.replaceWith(made);
    const range = document.createRange();
    range.selectNodeContents(made);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
};

/** Wrap/unwrap current selection with bold/italic/inline code. */
export const toggleFormat = cmd => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;
    const range = sel.getRangeAt(0);
    const tag = cmd === 'bold' ? 'b' : cmd === 'italic' ? 'i' : 'code';
    const closestIn = node => {
        let el = node;
        while (el && el.nodeType !== Node.ELEMENT_NODE) el = el.parentNode;
        return el && el.closest ? el.closest(tag) : null;
    };
    const already = closestIn(range.commonAncestorContainer);
    if (already) {
        const parent = already.parentNode;
        while (already.firstChild) parent?.insertBefore(already.firstChild, already);
        already.remove();
        return;
    }
    try {
        const wrap = document.createElement(tag);
        wrap.appendChild(range.extractContents());
        range.insertNode(wrap);
        const next = document.createRange();
        next.selectNodeContents(wrap);
        sel.removeAllRanges();
        sel.addRange(next);
    } catch (e) {
        // Cross-block selections cannot be wrapped safely; leave document intact.
    }
};

/** Which block style (h1/h2/quote/list/plain) the caret is currently on. */
export const blockKindAt = host => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !host.contains(sel.anchorNode)) return '';
    let node = sel.anchorNode;
    while (node && node.parentNode !== host) node = node.parentNode;
    const tag = (node?.tagName ?? '').toLowerCase();
    if (tag === 'h1' || tag === 'h2') return tag;
    if (tag === 'blockquote') return 'quote';
    if (tag === 'ul' || tag === 'ol') return 'list';
    return '';
};