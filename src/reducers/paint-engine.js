/**
 * 造型绘图引擎选择：scratch（原版 scratch-paint） / sky（skyeditor-paint）
 * 与 audio-editor-style 同构：初始值来自 localStorage，切换时同步持久化。
 */
import {detectPaintEngine} from '../lib/sky-settings-store';

const SET_PAINT_ENGINE = 'scratch-gui/paint-engine/SET_PAINT_ENGINE';

const initialState = detectPaintEngine();

const reducer = (state = initialState, action) => {
    switch (action.type) {
    case SET_PAINT_ENGINE:
        return action.engine;
    default:
        return state;
    }
};

const setPaintEngine = engine => ({
    type: SET_PAINT_ENGINE,
    engine
});

export {
    reducer as default,
    initialState as paintEngineInitialState,
    setPaintEngine
};
