import {detectCategoryIconStyle} from '../lib/sky-settings-store';

const SET_CATEGORY_ICON_STYLE = 'scratch-gui/category-icon-style/SET_CATEGORY_ICON_STYLE';

const initialState = detectCategoryIconStyle();

const reducer = (state = initialState, action) => {
    switch (action.type) {
    case SET_CATEGORY_ICON_STYLE:
        return action.style;
    default:
        return state;
    }
};

const setCategoryIconStyle = style => ({
    type: SET_CATEGORY_ICON_STYLE,
    style
});

export {
    reducer as default,
    initialState as categoryIconStyleInitialState,
    setCategoryIconStyle
};