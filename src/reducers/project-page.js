/**
 * 当前编辑器页面类型：首页 / 项目。
 * 顶部项目名称框只在项目页展开，首页收起；document.title 仍按页面类型切换。
 */
const SET_ACTIVE_PROJECT_PAGE = 'scratch-gui/project-page/SET_ACTIVE';

const PROJECT_PAGE_HOME = 'home';
const PROJECT_PAGE_PROJECT = 'project';

const initialState = {
    // 初始值保持 unknown：玩家页/嵌入页不会挂 ProjectTabs，不能误判成首页
    activePage: 'unknown'
};

const reducer = function (state, action) {
    if (typeof state === 'undefined') state = initialState;
    switch (action.type) {
    case SET_ACTIVE_PROJECT_PAGE:
        return Object.assign({}, state, {
            activePage: action.activePage
        });
    default:
        return state;
    }
};

const setActiveProjectPage = activePage => ({
    type: SET_ACTIVE_PROJECT_PAGE,
    activePage
});

export {
    initialState as projectPageInitialState,
    PROJECT_PAGE_HOME,
    PROJECT_PAGE_PROJECT,
    setActiveProjectPage
};
export default reducer;
