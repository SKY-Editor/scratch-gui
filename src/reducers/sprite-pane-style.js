import {detectSpritePaneStyle} from '../lib/sky-settings-store';

const SET_SPRITE_PANE_STYLE = 'scratch-gui/sprite-pane-style/SET_SPRITE_PANE_STYLE';

const initialState = detectSpritePaneStyle();

const reducer = (state = initialState, action) => {
    switch (action.type) {
    case SET_SPRITE_PANE_STYLE:
        return action.style;
    default:
        return state;
    }
};

const setSpritePaneStyle = style => ({
    type: SET_SPRITE_PANE_STYLE,
    style
});

export {
    reducer as default,
    initialState as spritePaneStyleInitialState,
    setSpritePaneStyle
};
