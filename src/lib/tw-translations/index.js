import twTranslations from './generated-translations.json';
import skyEditorTranslations from './sky-editor-translations.json';
import skyEditorPaintTranslations from './sky-editor-paint-translations.json';
import skyEditorMusicPlayerTranslations from './sky-editor-music-player-translations.json';
// SKYEditor 自有 UI 的多语言语言包（一语言一文件，简体中文为基准）。
// 索引由 scripts/i18n/build-index.js 生成；校验用 scripts/i18n/validate.js。
import skyI18nPacks from './sky-i18n/index.js';

const addAdditionalTranslations = editorMessages => {
    for (const locale of Object.keys(editorMessages)) {
        const toMixIn = twTranslations[locale.toLowerCase()];
        if (toMixIn) {
            Object.assign(editorMessages[locale], toMixIn);
        }

        // SKY Editor custom translations; fall back to English for locales
        // that are not explicitly covered in sky-editor-translations.json.
        const skyMixIn = skyEditorTranslations[locale.toLowerCase()] || skyEditorTranslations.en;
        if (skyMixIn) {
            Object.assign(editorMessages[locale], skyMixIn);
        }

        // SKY Editor scratch-paint translations; covers all supported locales.
        const paintMixIn = skyEditorPaintTranslations[locale.toLowerCase()] || skyEditorPaintTranslations.en;
        if (paintMixIn) {
            Object.assign(editorMessages[locale], paintMixIn);
        }

        // SKY Editor music-player translations; fall back to English.
        const musicPlayerMixIn =
            skyEditorMusicPlayerTranslations[locale.toLowerCase()] || skyEditorMusicPlayerTranslations.en;
        if (musicPlayerMixIn) {
            Object.assign(editorMessages[locale], musicPlayerMixIn);
        }

        // SKY Editor 自有 UI 语言包，优先级最高（后合并覆盖前面的结果）。
        const skyI18nKey = locale.toLowerCase();
        // ja-Hira（平假名日语）面向低龄读者、使用量极小，直接复用 ja 语言包，
        // 避免维护一份只在字形上不同的完整译本。
        const skyI18nMixIn = skyI18nPacks[skyI18nKey] || (skyI18nKey === 'ja-hira' ? skyI18nPacks.ja : undefined);
        if (skyI18nMixIn) {
            Object.assign(editorMessages[locale], skyI18nMixIn);
        }

        // 该语言没有自己的语言包时，用英文包“只补空缺”，绝不覆盖已有译文。
        // 这样既能让源码写中文的文案在任何语言下都显示英文而不是中文，
        // 又不会冲掉其他语言已有的翻译。
        // 中文（简体/繁体）不补英文：源码 defaultMessage 本身就是中文基准，
        // 补英文会把设置页等界面冲成中英混排。
        if (!skyI18nKey.startsWith('zh') && skyI18nPacks.en) {
            for (const id of Object.keys(skyI18nPacks.en)) {
                if (editorMessages[locale][id] === undefined) {
                    editorMessages[locale][id] = skyI18nPacks.en[id];
                }
            }
        }
    }

    // We reuse our `es` translations for `es-419` instead of maintaining separate translations.
    Object.assign(editorMessages['es-419'], twTranslations.es);
    Object.assign(editorMessages['es-419'], skyEditorTranslations.en);
    Object.assign(editorMessages['es-419'], skyEditorPaintTranslations.es);
    Object.assign(editorMessages['es-419'], skyEditorMusicPlayerTranslations.en);
    Object.assign(editorMessages['es-419'], skyEditorMusicPlayerTranslations.es || {});
    // sky-i18n 语言包同理：已有西班牙语包时优先用西班牙语，其余回退英文。
    Object.assign(editorMessages['es-419'], skyI18nPacks['es-419'] || {});
    if (skyI18nPacks.es) Object.assign(editorMessages['es-419'], skyI18nPacks.es);
};

export default addAdditionalTranslations;
