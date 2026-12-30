/**
 * 生成 i18n 基准目录 scripts/i18n/catalog.json
 *
 * 数据来源：translations/messages/src 下由 babel-plugin-react-intl 抽取的文案定义，
 * 再叠加 node_modules 里 @turbowarp/scratch-l10n 的现有译文与 src/lib/tw-translations/*.json
 * 混合层，得出每条文案“当前实际生效”的英文原文与简体中文译文。
 *
 * 用法：npm run i18n:catalog
 */
const fs = require('fs');
const path = require('path');

const projectRoot = path.resolve(__dirname, '..', '..');
const dataDir = __dirname;

function loadBase() {
    const l10n = path.join(projectRoot, 'node_modules', '@turbowarp', 'scratch-l10n', 'locales', 'editor-msgs.js');
    const s = fs.readFileSync(l10n, 'utf8')
        .replace(/^\/\/ GENERATED FILE:\s*/, '')
        .replace(/^export default /, 'module.exports = ');
    const tmp = path.join(dataDir, '_editor-msgs.cjs');
    fs.writeFileSync(tmp, s);
    delete require.cache[tmp];
    const mod = require(tmp);
    fs.unlinkSync(tmp);
    return mod;
}

const base = loadBase();
const merged = {};
for (const loc of Object.keys(base)) merged[loc] = { ...base[loc] };

const mixDir = path.join(projectRoot, 'src', 'lib', 'tw-translations');
const mixNames = ['generated-translations.json', 'sky-editor-translations.json',
    'sky-editor-paint-translations.json', 'sky-editor-music-player-translations.json'];
const mixins = mixNames.map(n => JSON.parse(fs.readFileSync(path.join(mixDir, n), 'utf8')));
const enFallback = new Set([1, 3]);
for (const loc of Object.keys(merged)) {
    mixins.forEach((mix, i) => {
        const part = mix[loc.toLowerCase()] || (enFallback.has(i) ? mix.en : null);
        if (part) Object.assign(merged[loc], part);
    });
}

const msgRoot = path.join(projectRoot, 'translations', 'messages', 'src');
const catalog = new Map();
(function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) {
            if (e.name !== 'node_modules') walk(p);
        } else if (e.name.endsWith('.json')) {
            let arr;
            try {
                arr = JSON.parse(fs.readFileSync(p, 'utf8'));
            } catch (err) {
                continue;
            }
            if (!Array.isArray(arr)) continue;
            for (const m of arr) {
                if (!catalog.has(m.id)) {
                    catalog.set(m.id, {
                        id: m.id,
                        en: m.defaultMessage,
                        desc: m.description || '',
                        file: path.relative(msgRoot, p).replace(/\\/g, '/')
                    });
                }
            }
        }
    }
})(msgRoot);

const hasCJK = x => /[\u4e00-\u9fff]/.test(x || '');
const out = [];
for (const [id, v] of catalog) {
    const zh = merged['zh-cn'][id];
    out.push({
        id,
        en: v.en,
        zhCN: typeof zh === 'string' ? zh : null,
        srclang: hasCJK(v.en) ? 'zh' : 'en',
        desc: v.desc,
        file: v.file
    });
}
out.sort((a, b) => a.id.localeCompare(b.id));
fs.writeFileSync(path.join(dataDir, 'catalog.json'), JSON.stringify(out, null, 2) + '\n');

const core = out.filter(m => !m.id.startsWith('mw.'));
const bilup = out.filter(m => m.id.startsWith('mw.'));
const stat = list => `${list.length} 条（已有简中 ${list.filter(m => m.zhCN).length}，` +
    `待补简中 ${list.filter(m => !m.zhCN && m.srclang === 'en').length}，中文源码 ${list.filter(m => m.srclang === 'zh').length}）`;
console.log('SKY 自有 UI（core）：' + stat(core));
console.log('bilup 主题（mw.*）：' + stat(bilup));
console.log('已写入 scripts/i18n/catalog.json');
