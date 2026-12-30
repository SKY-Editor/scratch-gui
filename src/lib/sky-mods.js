/**
 * SKY Mods 统一入口与窗口内回调事件。
 *
 * 顶栏「插件」、积木区扩展按钮、添加角色 / 造型 / 背景 / 声音等原本分开的入口，
 * 在 SKYEditor 主题下统一通过这里请求打开 SKY Mods 对应页签，由
 * components/gui/gui.jsx 监听并维护窗口实例；不依赖 gui 组件层级传参。
 *
 * 扩展库嵌入 SKY Mods 后拿不到 Blocks 容器实例，「安装后高亮扩展分类」和
 * 「启用返回值积木」通过下面两个 document 事件转交给 containers/blocks.jsx。
 */
export const SKY_MODS_OPEN_EVENT = 'sky-editor-open-mods';
export const SKY_MODS_SELECT_CATEGORY_EVENT = 'sky-editor-mods-select-category';
export const SKY_MODS_ENABLE_RETURNS_EVENT = 'sky-editor-mods-enable-procedure-returns';

export const openSkyMods = request => {
    if (typeof document === 'undefined') return false;
    const detail = typeof request === 'string' ? {tab: request} : (request || {});
    document.dispatchEvent(new CustomEvent(SKY_MODS_OPEN_EVENT, {detail}));
    return true;
};

export const selectSkyModsExtensionCategory = categoryId => {
    if (typeof document === 'undefined' || !categoryId) return;
    document.dispatchEvent(new CustomEvent(SKY_MODS_SELECT_CATEGORY_EVENT, {
        detail: {categoryId}
    }));
};

export const enableSkyModsProcedureReturns = () => {
    if (typeof document === 'undefined') return;
    document.dispatchEvent(new Event(SKY_MODS_ENABLE_RETURNS_EVENT));
};