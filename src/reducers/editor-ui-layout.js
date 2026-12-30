import {detectEditorUiLayout} from '../lib/sky-settings-store';

const SET_EDITOR_UI_LAYOUT = 'scratch-gui/editor-ui-layout/SET_EDITOR_UI_LAYOUT';

const initialState = detectEditorUiLayout();

const reducer = (state = initialState, action) => {
    switch (action.type) {
    case SET_EDITOR_UI_LAYOUT:
        return action.layout;
    default:
        return state;
    }
};

const setEditorUiLayout = layout => ({
    type: SET_EDITOR_UI_LAYOUT,
    layout
});

export {
    reducer as default,
    initialState as editorUiLayoutInitialState,
    setEditorUiLayout
};
