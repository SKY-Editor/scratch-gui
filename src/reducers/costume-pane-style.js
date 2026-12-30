import {detectCostumePaneStyle} from '../lib/sky-settings-store';

const SET_COSTUME_PANE_STYLE = 'scratch-gui/costume-pane-style/SET_COSTUME_PANE_STYLE';

const initialState = detectCostumePaneStyle();

const reducer = (state = initialState, action) => {
    switch (action.type) {
    case SET_COSTUME_PANE_STYLE:
        return action.style;
    default:
        return state;
    }
};

const setCostumePaneStyle = style => ({
    type: SET_COSTUME_PANE_STYLE,
    style
});

export {
    reducer as default,
    initialState as costumePaneStyleInitialState,
    setCostumePaneStyle
};
