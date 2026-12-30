/**
 * 生成 sky-i18n/index.js：按目录下实际存在的 <locale>.json 生成静态导入。
 * 用法：node scripts/i18n/build-index.js
 */
const fs = require('fs');
const path = require('path');

const packDir = path.resolve(__dirname, '../../src/lib/tw-translations/sky-i18n');
const files = fs.readdirSync(packDir).filter(f => f.endsWith('.json'));

/** 文件名 -> 变量名 */
function ident(file) {
  const base = file.replace(/\.json$/, '');
  const parts = base.split(/[-_]/);
  return parts.map((p, i) => (i === 0 ? p : p.charAt(0).toUpperCase() + p.slice(1)))
    .join('').replace(/[^a-zA-Z0-9_$]/g, '_');
}

const entries = files.map(f => ({ file: f, locale: f.replace(/\.json$/, ''), ident: ident(f) }))
  .sort((a, b) => a.locale.localeCompare(b.locale, 'en'));

const seen = new Map();
for (const e of entries) {
  if (seen.has(e.ident)) e.ident = e.ident + '_';
  seen.set(e.ident, true);
}

const imports = entries.map(e => `import ${e.ident} from './${e.file}';`).join('\n');
const body = entries.map(e => {
  const key = /^[a-zA-Z_$][\w$]*$/.test(e.locale) ? e.locale : `'${e.locale}'`;
  return `    ${key}: ${e.ident}`;
}).join(',\n');

const out = `/* eslint-disable */
/**
 * SKYEditor 自定义 UI 语言包索引（自动生成，请勿手改）。
 * 由 scripts/i18n/build-index.js 生成：读取同目录下的 <locale>.json 并静态导入，
 * 供 src/lib/tw-translations/index.js 在合并阶段使用。
 * 共 ${entries.length} 个语言包。
 */
${imports}

const packs = {
${body}
};

export default packs;
`;

fs.writeFileSync(path.join(packDir, 'index.js'), out);
console.log(`已生成 index.js，包含 ${entries.length} 个语言包：${entries.map(e => e.locale).join(', ')}`);
