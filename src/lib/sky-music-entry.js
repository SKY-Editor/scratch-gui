// SKYEditor：「打开声音页」统一入口
// ---------------------------------------------------------------------------
// SKYEditor 主题下「声音」是编辑器里的原生内容标签页（与代码 / 造型 / 变量同级的普通标签，
// 不弹窗）；它的面板内容整体替换为 Gandi3 MIDI 音乐编辑器（见 components/gui/gui.jsx）。
// 旧代码里仍有几处「打开声音页」的入口（搜索音频结果、背包声音拖到造型页、
// 积木分类里的录音按钮等），统一走这里：直接切到声音标签页（SOUNDS_TAB_INDEX）。
import {activateTab, SOUNDS_TAB_INDEX} from '../reducers/editor-tab';

// 当前是否 SKYEditor 主题（<html data-ui-theme> 由 applyUiThemeChrome 写入；
// 缺省视为 sky-editor，与 detectUiTheme 的默认值一致）
export const isSkyEditorHostTheme = () => {
    if (typeof document === 'undefined') return true;
    const attr = document.documentElement.getAttribute('data-ui-theme');
    return !attr || attr === 'sky-editor';
};

// 「打开声音页」的统一入口：所有主题都切到声音标签页（SOUNDS_TAB_INDEX）。
export const activateSoundsPage = dispatch => {
    dispatch(activateTab(SOUNDS_TAB_INDEX));
};
