// SKYEditor：文件管理器固定目录的本地化显示名。
// 真实路径（/stage、/costumes 等）不在这里，见 project-fs-tree.js 的
// FOLDER_PATH_NAMES。新增消息 id 由 sky-editor-translations.json 覆盖
// 英文 / 简中 / 繁中，其他语言回退英文。
const getProjectFsLabels = intl => {
    const format = (id, defaultMessage) => (
        intl && typeof intl.formatMessage === 'function' ?
            intl.formatMessage({id, defaultMessage}) :
            defaultMessage
    );
    return {
        stageBoard: format('sky.projectFs.stageBoard', 'Backdrop Board'),
        backdrops: format('sky.projectFs.backdrops', 'Backdrops'),
        costumes: format('sky.projectFs.costumes', 'Costumes'),
        sounds: format('sky.projectFs.sounds', 'Sounds'),
        models: format('sky.projectFs.models', 'Models'),
        textures: format('sky.projectFs.textures', 'Textures')
    };
};

export default getProjectFsLabels;
