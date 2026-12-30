/**
 * 校验 sky-i18n 语言包：占位符、编码、残留中文、键排序，以及“生效覆盖率”。
 *
 * 生效覆盖率 = node_modules 里的 base 文案 + 现有 4 个 tw-translations 混合层 + sky-i18n 语言包，
 * 合并后是否覆盖 scripts/i18n/catalog.json 中的每一条 id。
 *
 * 用法：
 *   node scripts/i18n/validate.js zh-cn            # 只查 SKY 自有 UI（core）
 *   node scripts/i18n/validate.js zh-cn --scope=all # 含 bilup 主题的 mw.* 文案
 *   node scripts/i18n/validate.js zh-cn --fix-sort  # 自动按字母顺序重排语言包
 */
const fs = require('fs');
const path = require('path');

const projectRoot = path.resolve(__dirname, '..', '..');
const dataDir = __dirname;
const locale = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'zh-cn';
const scope = process.argv.find(a => a.startsWith('--scope='))?.split('=')[1] || 'core';
const fixSort = process.argv.includes('--fix-sort');

const catalog = JSON.parse(fs.readFileSync(path.join(dataDir, 'catalog.json'), 'utf8'));
const packPath = path.join(projectRoot, 'src', 'lib', 'tw-translations', 'sky-i18n', locale + '.json');

/** 只取“顶层”占位符，忽略 plural/select 分支里的字面量 */
function placeholders(str) {
    const out = new Set();
    let depth = 0;
    for (let i = 0; i < str.length; i++) {
        const c = str[i];
        if (c === '{') {
            depth++;
            if (depth === 1) {
                let j = i + 1;
                let name = '';
                while (j < str.length && /[a-zA-Z0-9_]/.test(str[j])) name += str[j++];
                if (name) out.add(name);
            }
        } else if (c === '}') {
            depth = Math.max(0, depth - 1);
        }
    }
    return out;
}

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
const mixDir = path.join(projectRoot, 'src', 'lib', 'tw-translations');
const names = ['generated-translations.json', 'sky-editor-translations.json',
    'sky-editor-paint-translations.json', 'sky-editor-music-player-translations.json'];
const mixins = names.map(n => JSON.parse(fs.readFileSync(path.join(mixDir, n), 'utf8')));
const enFallbackIdx = new Set([1, 3]);

function effective(loc) {
    const m = { ...(base[loc] || {}) };
    mixins.forEach((mix, i) => {
        const part = mix[loc.toLowerCase()] || (enFallbackIdx.has(i) ? mix.en : null);
        if (part) Object.assign(m, part);
    });
    const p = path.join(mixDir, 'sky-i18n', loc + '.json');
    if (fs.existsSync(p)) Object.assign(m, JSON.parse(fs.readFileSync(p, 'utf8')));
    return m;
}

const byId = new Map(catalog.map(m => [m.id, m]));
const pack = fs.existsSync(packPath) ? JSON.parse(fs.readFileSync(packPath, 'utf8')) : {};
const errors = [];
const warnings = [];

const japanese = locale === 'ja' || locale === 'ja-Hira';
const keys = Object.keys(pack);
const sorted = [...keys].sort();
if (keys.join('\n') !== sorted.join('\n')) {
    if (fixSort) {
        const ordered = {};
        for (const k of sorted) ordered[k] = pack[k];
        fs.writeFileSync(packPath, JSON.stringify(ordered, null, 2) + '\n');
        console.log('已按字母顺序重排 ' + path.basename(packPath));
    } else {
        warnings.push('文件内的键未按字母顺序排列（可用 --fix-sort 自动修复）');
    }
}

for (const k of keys) {
    if (!byId.has(k)) {
        errors.push('未知 id：' + k);
        continue;
    }
    const v = pack[k];
    if (typeof v !== 'string' || !v.trim()) {
        errors.push('空译文：' + k);
        continue;
    }
    const sp = placeholders(byId.get(k).en || '');
    const tp = placeholders(v);
    for (const p of sp) if (!tp.has(p)) errors.push('缺少占位符 {' + p + '}：' + k);
    for (const p of tp) if (!sp.has(p)) errors.push('多出占位符 {' + p + '}：' + k);
    if (/\uFFFD/.test(v)) errors.push('含替换字符（编码损坏）：' + k);
    if (!locale.startsWith('zh') && !japanese && /[\u4e00-\u9fff]/.test(v)) {
        errors.push('非中文语言出现汉字：' + k + ' => ' + v);
    }
    if (japanese) {
        const bad = v.match(/[设载删击动员单图层复贴这个说话页录项样么为别编辑时间开关闭简语读储换据锁键]/g);
        if (bad) errors.push('日语中出现简体字形：' + k + ' => ' + [...new Set(bad)].join('') + '（' + v + '）');
    }
    if (locale.startsWith('zh') && !/[\u4e00-\u9fff]/.test(v)) {
        warnings.push('无中文（确认是否为品牌名/通用英文）：' + k + ' => ' + v);
    }
}

const eff = effective(locale);
const targetIds = catalog.filter(m => scope === 'all' || !m.id.startsWith('mw.')).map(m => m.id);
const missing = targetIds.filter(id => !eff[id] || !String(eff[id]).trim());
// 日语本身使用汉字，不能按汉字判泄漏；改为与简体中文基准逐条比对（完全相同即视为漏译的中文原文）
const zhBase = japanese ? effective('zh-cn') : null;
const cjkLeak = locale.startsWith('zh') ? [] : targetIds.filter(id => {
    const v = eff[id];
    if (typeof v !== 'string') return false;
    if (japanese) return /\u4e00-\u9fff/.test(v) && zhBase[id] && v === zhBase[id];
    return /\u4e00-\u9fff/.test(v);
});

console.log(`locale=${locale} scope=${scope}`);
console.log(`  语言包条目=${keys.length}  目标 id=${targetIds.length}  生效缺失=${missing.length}  中文残留=${cjkLeak.length}`);
console.log(`  错误=${errors.length} 警告=${warnings.length}`);
if (missing.length) console.log('  缺失示例：' + missing.slice(0, 20).join(', '));
if (cjkLeak.length) console.log('  中文残留示例：' + cjkLeak.slice(0, 20).join(', '));
errors.slice(0, 30).forEach(e => console.log('  ✗ ' + e));
warnings.slice(0, 15).forEach(e => console.log('  ! ' + e));
process.exit(errors.length ? 1 : 0);
