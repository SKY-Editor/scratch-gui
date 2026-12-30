# SKYEditor 界面多语言（sky-i18n）

本目录负责 SKYEditor 自有 UI 文案的多语言维护。**简体中文是唯一基准语言**，其余语言一律从简体中文翻译。

## 为什么要有这一层

编辑器界面文字分两类：

1. **Scratch / TurboWarp 原有文案**：由 `node_modules/@turbowarp/scratch-l10n` 提供，80 种语言各 559 条，已齐全。
2. **SKYEditor 自己新增的文案**（设置窗口、文件管理、搜索、协作、扩展管理器、还原点、音效编辑器等）：
   共 1066 条（不含 bilup 主题的 516 条 `mw.*`），其中原本
   - 623 条已有简中译文；
   - 303 条只有英文原文，简中会显示英文；
   - 180 条源码直接写的中文，其余 79 种语言会显示中文。

`src/lib/tw-translations/sky-i18n/<locale>.json` 就是给第 2 类文案补的译文层，在运行时最后合并、优先级最高。

## 目录结构

```
scripts/i18n/
  build-catalog.js   # 生成 catalog.json（全部 id + 英文原文 + 现有简中 + 来源文件）
  build-index.js     # 根据 sky-i18n 下实际存在的 json 生成 index.js
  validate.js        # 校验语言包：占位符、编码、残留中文、排序、生效覆盖率
  catalog.json       # 自动生成，勿手改

src/lib/tw-translations/sky-i18n/
  index.js           # 自动生成，勿手改
  zh-cn.json         # 基准语言（483 条）
  en.json            # 英文（180 条，用于消除“英文界面出现中文”）
  <locale>.json      # 其他语言，一语言一文件
```

## 翻译规则（按用户要求）

1. **品牌名不翻译**：Scratch、TurboWarp、SKYEditor、Bilup、02Engine、AstraEditor、FrostEditor、SharkPool、PeerJS、Google Fonts、Mac、Windows、SKY Agent 等保持原样。
2. **常用英文称呼不翻译**：URL、IP、OK、ID、JSON、JavaScript、WebGL、FPS、HTTPS/WSS、API、M（静音）、S（独奏）等。
3. **译文过长时在不丢原意的前提下缩写**：优先保留动词和对象，删掉修饰性从句；按钮类文案优先控制在 2～3 个词。
4. **一切以简体中文为准**：`zh-cn.json` 是基准，其他语言按它的语义翻译，不按英文原文自由发挥。

## 术语基准（务必与简体中文一致）

| 概念 | 简体中文 | 说明 |
| --- | --- | --- |
| project | 作品 | 不用“项目”，与 Scratch 简中一致 |
| sprite | 角色 | |
| costume | 造型 | |
| backdrop | 背景 | |
| stage | 舞台 | |
| block | 积木 | |
| extension | 扩展 | |
| backpack | 背包 | |
| restore point | 还原点 | |
| variable / list | 变量 / 列表 | |
| sound | 声音 | |
| 创客次元 | 创客次元 | 品牌名；英文界面用 CTSpace |

## 日常流程

```bash
npm run i18n:catalog            # 文案有增删后重新生成 catalog.json
npm run i18n:check              # 校验简中基准（core 范围）
node scripts/i18n/validate.js de --scope=core      # 校验某个语言
node scripts/i18n/validate.js de --scope=core --fix-sort   # 顺便按字母序重排
npm run i18n:index              # 新增语言 json 后重新生成索引
```

新增一种语言：复制 `zh-cn.json` 为 `<locale>.json`，逐条翻译后运行 `npm run i18n:index` 与 `validate.js`。

## 占位符约定

- `{name}` 形式的变量必须原样保留，数量与名称都要和英文原文一致（`validate.js` 会逐条比对）。
- plural 分支里的字面量（如 `{count, plural, one {user} other {users}}` 中的 `user`）不是占位符，中文可写成 `{count, plural, other {# 人}}` 这类单分支形式。

## 当前覆盖状态

见 `scripts/i18n/catalog.json` 与 `npm run i18n:check` 的输出；每次补齐一批语言后请在此处更新下表。

| 语言 | 语言包条目 | 生效覆盖 / 1066 |
| --- | --- | --- |
| zh-cn 简体中文 | 483 | 1066（100%） |
| en 英语 | 141 | 1006（其余回退英文原文，显示正确） |
| zh-tw 繁體中文 | 0 | 607 |
| de 德语 | 0 | 754 |
| ja 日本語 | 0 | 758 |
| 其余语言 | 0 | 501 ~ 762 |

> 说明：`生效覆盖` 指该语言在“上游 559 条 + 现有混合层 + sky-i18n”合并后拥有的条目数；
> 未覆盖的条目会回退到英文原文，因此不会出现中文（源码写中文的 180 条由 `en.json` 兜底）。
