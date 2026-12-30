/**
 * R138: Gandi advanced comment content = Markdown text + ```gandi-dsl fences.
 * Ported from Gandi 3.0 comments/content.ts (text-only, no HTML).
 */
import {htmlToMd, mdToPlain} from './markdown';

let seq = 0;
export const newPartId = prefix => `${prefix}-${Date.now().toString(36)}-${(seq++).toString(36)}`;

const fenceFor = source => {
    let length = 3;
    for (const run of source.match(/`+/g) ?? []) length = Math.max(length, run.length + 1);
    return '`'.repeat(length);
};

const fromLegacy = text => {
    if (typeof text !== 'string' || !text.startsWith('gandi-rich')) return text;
    try {
        const parsed = JSON.parse(text.slice('gandi-rich'.length));
        if (!parsed || typeof parsed !== 'object') return text;
        if (Array.isArray(parsed.blocks)) {
            return parsed.blocks.filter(part => part && typeof part === 'object' &&
                part.kind !== 'blocks' && typeof part.text === 'string')
                .map(part => htmlToMd(part.text)).join('\n');
        }
        return typeof parsed.body === 'string' ? htmlToMd(parsed.body) : '';
    } catch (e) {
        return text;
    }
};

/** Split comment text into text parts and embedded gandi-dsl block parts. */
export const decode = rawText => {
    const source = fromLegacy(typeof rawText === 'string' ? rawText : '');
    const rawLines = [...source.matchAll(/[^\r\n]*(?:\r\n|\n|\r|$)/g)]
        .filter(match => match[0])
        .map(match => ({raw: match[0], index: match.index}));
    const lines = rawLines.map(line => line.raw);
    const parts = [];
    let textStart = 0;
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i].replace(/(?:\r\n|\n|\r)$/, '');
        const container = /^ {0,3}(?:(?:>[ \t]?)+|(?:[-+*]|\d+[.)])[ \t]+)/.exec(line)?.[0] ?? '';
        const fenceLine = container ? line.slice(container.length) : line;
        const open = /^ {0,3}(`{3,}|~{3,})([^\r\n]*)$/.exec(fenceLine);
        if (!open || (open[1][0] === '`' && open[2].includes('`'))) continue;
        const bar = open[1];
        let close = i + 1;
        const closing = new RegExp(`^ {0,3}${bar[0]}{${bar.length},}[ \\t]*$`);
        while (close < lines.length) {
            let candidate = lines[close].replace(/(?:\r\n|\n|\r)$/, '');
            if (container.includes('>')) candidate = candidate.replace(/^ {0,3}(?:>[ \t]?)+/, '');
            else if (container) candidate = candidate.replace(new RegExp(`^ {0,${container.length}}`), '');
            if (closing.test(candidate)) break;
            close++;
        }
        if (close === lines.length) break;
        const info = container ? null : /^gandi-dsl(?:[ \t]+(.*))?$/.exec(open[2].trim());
        if (info) {
            const start = rawLines[i].index;
            const bodyStart = start + lines[i].length;
            const closeStart = rawLines[close].index;
            const end = closeStart + lines[close].length;
            if (start > textStart) {
                parts.push({kind: 'text', id: newPartId('t'), md: source.slice(textStart, start)});
            }
            const dsl = source.slice(bodyStart, closeStart).replace(/(?:\r\n|\n|\r)$/, '');
            const label = info[1]?.trim() || undefined;
            const eol = /(?:\r\n|\n|\r)$/.exec(lines[i])?.[0] ?? '\n';
            const suffix = /(?:\r\n|\n|\r)$/.exec(lines[close])?.[0] ?? '';
            parts.push({
                kind: 'blocks', id: newPartId('b'), dsl, label,
                fenceSource: {raw: source.slice(start, end), dsl, label, eol, suffix}
            });
            textStart = end;
        }
        i = close;
    }
    if (textStart < source.length) {
        parts.push({kind: 'text', id: newPartId('t'), md: source.slice(textStart)});
    }
    return parts.length ? parts : [{kind: 'text', id: newPartId('t'), md: source}];
};

/** Serialize parts back to Markdown, preserving untouched fence spelling/CRLF. */
export const encode = parts => {
    let out = '';
    for (const part of parts) {
        let value;
        if (part.kind === 'text') {
            value = part.md;
        } else if (part.fenceSource && part.dsl === part.fenceSource.dsl &&
            part.label === part.fenceSource.label) {
            value = part.fenceSource.raw;
        } else {
            const fence = fenceFor(part.dsl);
            const eol = part.fenceSource?.eol ?? '\n';
            value = `${fence}gandi-dsl${part.label ? ` ${part.label.replace(/[\r\n]/g, ' ')}` : ''}${eol}` +
                `${part.dsl}${eol}${fence}${part.fenceSource?.suffix ?? ''}`;
        }
        if (out && value && !/[\r\n]$/.test(out) && !/^[\r\n]/.test(value)) out += '\n';
        out += value;
    }
    return out;
};

export const replaceSnippet = (text, dsl, index) => {
    const parts = decode(text);
    const item = parts.filter(part => part.kind === 'blocks')[index];
    if (!item || item.kind !== 'blocks') return text;
    item.dsl = dsl;
    item.label = undefined;
    return encode(parts);
};

export const removeSnippetAt = (text, index) => {
    const parts = decode(text);
    const item = parts.filter(part => part.kind === 'blocks')[index];
    if (!item) return text;
    item.removed = true;
    return encode(parts.filter(part => !part.removed));
};

export const appendSnippet = (text, dsl) => encode([
    ...decode(text), {kind: 'blocks', id: newPartId('b'), dsl}, {kind: 'text', id: newPartId('t'), md: '\n'}
]);

/** Collapsed comment title: first text line + count of embedded block snippets. */
export const summarise = text => {
    const parts = decode(text);
    const count = parts.filter(part => part.kind === 'blocks').length;
    let head = '';
    for (const part of parts) {
        if (part.kind !== 'text') continue;
        const line = part.md.split('\n').find(value => value.trim());
        if (line) {
            head = mdToPlain(line).trim();
            break;
        }
    }
    const brief = head.length > 20 ? `${head.slice(0, 20)}…` : head;
    if (count) return brief ? `${brief}  ⟨${count} 段积木⟩` : `⟨${count} 段积木⟩`;
    return brief;
};