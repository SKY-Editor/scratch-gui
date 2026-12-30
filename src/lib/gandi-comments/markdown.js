/**
 * R138: Markdown rendering for Gandi advanced comments.
 *
 * Storage format is plain Markdown (no HTML). Everything here builds DOM nodes
 * with createElement/textContent only — never innerHTML — so comment text from
 * an imported project cannot inject markup or scripts.
 */

const ESCAPABLE = '\\*`~';
const BLOCK_MARK = /^(\s*)(#{1,3} |[-*] |> |\d+\. |`{3,})/;

const MARKERS = [
    {open: '**', tag: 'b'},
    {open: '~~', tag: 'del'},
    {open: '`', tag: 'code'},
    {open: '*', tag: 'i'}
];

const findClose = (md, from, open) => {
    for (let j = from; j < md.length; j++) {
        if (md[j] === '\\') {
            j++;
            continue;
        }
        if (md[j] === '\n') {
            return -1;
        }
        if (md.startsWith(open, j)) {
            return j;
        }
    }
    return -1;
};

const matchMark = (md, i) => {
    for (const m of MARKERS) {
        if (!md.startsWith(m.open, i)) {
            continue;
        }
        const from = i + m.open.length;
        const close = findClose(md, from, m.open);
        if (close < 0) {
            continue;
        }
        const inner = md.slice(from, close);
        if (!inner || /^\s|\s$/.test(inner)) {
            continue;
        }
        return {tag: m.tag, inner, end: close + m.open.length};
    }
    return null;
};

const inlineInto = (md, into) => {
    let buf = '';
    const flush = () => {
        if (buf) {
            into.appendChild(document.createTextNode(buf));
            buf = '';
        }
    };
    let i = 0;
    while (i < md.length) {
        if (md[i] === '\\' && i + 1 < md.length && ESCAPABLE.includes(md[i + 1])) {
            buf += md[i + 1];
            i += 2;
            continue;
        }
        const m = matchMark(md, i);
        if (m) {
            flush();
            const el = document.createElement(m.tag);
            if (m.tag === 'code') {
                el.textContent = m.inner;
            } else {
                inlineInto(m.inner, el);
            }
            into.appendChild(el);
            i = m.end;
            continue;
        }
        buf += md[i];
        i++;
    }
    flush();
};

const unescapeBlock = line => {
    const m = /^(\s*)\\(#{1,3} |[-*] |> |\d+\. |`{3,})/.exec(line);
    if (m) {
        return {text: line.slice(0, m[1].length) + line.slice(m[1].length + 1), plain: true};
    }
    return {text: line, plain: false};
};

/** Markdown fragment → array of top-level elements (heading, list, quote, line). */
export const mdToNodes = md => {
    const out = [];
    const lines = md.split('\n');
    for (let i = 0; i < lines.length; i++) {
        const raw = lines[i];
        const {text, plain} = unescapeBlock(raw);

        let m;
        if (!plain && (m = /^(#{1,3}) (.*)$/.exec(text))) {
            const h = document.createElement(`h${m[1].length}`);
            inlineInto(m[2], h);
            out.push(h);
            continue;
        }
        if (!plain && /^[-*] /.test(text)) {
            const ul = document.createElement('ul');
            while (i < lines.length && /^[-*] /.test(lines[i])) {
                const li = document.createElement('li');
                inlineInto(lines[i].slice(2), li);
                ul.appendChild(li);
                i++;
            }
            i--;
            out.push(ul);
            continue;
        }
        if (!plain && /^\d+\. /.test(text)) {
            const ol = document.createElement('ol');
            while (i < lines.length && /^\d+\. /.test(lines[i])) {
                const li = document.createElement('li');
                inlineInto(lines[i].replace(/^\d+\. /, ''), li);
                ol.appendChild(li);
                i++;
            }
            i--;
            out.push(ol);
            continue;
        }
        if (!plain && /^> /.test(text)) {
            const q = document.createElement('blockquote');
            inlineInto(text.slice(2), q);
            out.push(q);
            continue;
        }
        if (!plain && text === '>') {
            const q = document.createElement('blockquote');
            q.appendChild(document.createElement('br'));
            out.push(q);
            continue;
        }
        const div = document.createElement('div');
        if (text) {
            inlineInto(text, div);
        } else {
            div.appendChild(document.createElement('br'));
        }
        out.push(div);
    }
    return out;
};

const esc = s => s.replace(/[\\*`~]/g, c => `\\${c}`);

const styleTag = el => {
    const s = el.style;
    const weight = s.fontWeight;
    if (weight === 'bold' || weight === 'bolder' || parseInt(weight, 10) >= 600) {
        return 'b';
    }
    if (s.fontStyle === 'italic') {
        return 'i';
    }
    if (s.textDecorationLine === 'line-through' || /line-through/.test(s.textDecoration)) {
        return 'del';
    }
    return null;
};

const inlineToMd = (node, active = []) => {
    let out = '';
    for (const child of Array.from(node.childNodes)) {
        if (child.nodeType === Node.TEXT_NODE) {
            out += esc(child.textContent ?? '');
            continue;
        }
        if (child.nodeType !== Node.ELEMENT_NODE) {
            continue;
        }
        const el = child;
        const tag = el.tagName.toLowerCase();
        if (tag === 'br') {
            out += '\n';
            continue;
        }
        if (tag === 'code') {
            out += `\`${el.textContent ?? ''}\``;
            continue;
        }
        let mark =
            tag === 'b' || tag === 'strong' ? '**' :
                tag === 'i' || tag === 'em' ? '*' :
                    tag === 'del' || tag === 's' || tag === 'strike' ? '~~' :
                        {b: '**', i: '*', del: '~~'}[styleTag(el) ?? ''] ?? '';
        if (mark && active.includes(mark)) {
            mark = '';
        }
        const inner = inlineToMd(el, mark ? active.concat(mark) : active);
        out += mark && inner.trim() ? mark + inner + mark : inner;
    }
    return out;
};

const escapeIfNeeded = line => line.split('\n').map(l => l.replace(BLOCK_MARK,
    (_all, space, mark) => `${space}\\${mark}`)).join('\n');

export const nodeToMd = el => {
    const tag = el.tagName.toLowerCase();
    if (tag === 'h1' || tag === 'h2' || tag === 'h3') {
        return `${'#'.repeat(Number(tag[1]))} ${inlineToMd(el)}`;
    }
    if (tag === 'ul' || tag === 'ol') {
        const items = Array.from(el.children).filter(li => li.tagName.toLowerCase() === 'li');
        return items
            .map((li, n) => (tag === 'ul' ? '- ' : `${n + 1}. `) + inlineToMd(li))
            .join('\n');
    }
    if (tag === 'blockquote') {
        return inlineToMd(el).split('\n').map(l => `> ${l}`).join('\n');
    }
    if (tag === 'pre') {
        // Source fallback snippets are never text parts; if one shows up, keep raw text.
        return el.textContent ?? '';
    }
    const line = inlineToMd(el);
    return line === '\n' ? '' : escapeIfNeeded(line);
};

export const htmlToMd = html => {
    try {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const out = [];
        for (const child of Array.from(doc.body.childNodes)) {
            if (child.nodeType === Node.TEXT_NODE) {
                const t = (child.textContent ?? '').trim();
                if (t) out.push(esc(t));
            } else if (child.nodeType === Node.ELEMENT_NODE) {
                out.push(nodeToMd(child));
            }
        }
        return out.join('\n').replace(/\n{3,}/g, '\n\n');
    } catch (e) {
        return typeof html === 'string' ? html : '';
    }
};

export const mdToPlain = md => md
    .replace(/^(\s*)(#{1,3} |[-*] |> |\d+\. )/, '$1')
    .replace(/\\([\\*`~])/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1');