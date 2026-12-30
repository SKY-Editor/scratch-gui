/**
 * 空间能力表：哪类角色允许有哪些资产、能用哪些积木。
 *
 * 这是「角色空间」的唯一真源。造型页分派、拖拽闸门、导入校验、资产新建按钮
 * 都必须读这里，禁止各处再散写 if。
 *
 * 三种空间：
 *   ui      —— 2D 界面层角色（原版 Scratch 那一套）
 *   content —— 3D 内容层角色（模型 + 贴图，由 3D 引擎渲染）
 *   stage   —— 舞台（背景 + 声音；混合项目里背景仍然属于它）
 */

/** 资产类型 */
const ASSET = {
    COSTUME: 'costume',
    BACKDROP: 'backdrop',
    SOUND: 'sound',
    MODEL: 'model',
    TEXTURE: 'texture'
};

/**
 * 每种空间允许的资产类型。
 * 特别注意：内容层角色**不放** costume —— 它的渲染源只有 models / textures，
 * 造型只保留一个隐藏占位（打包格式要求每个角色至少有一个造型）。
 */
const SPACE_ASSETS = {
    ui: [ASSET.COSTUME, ASSET.SOUND],
    content: [ASSET.MODEL, ASSET.TEXTURE, ASSET.SOUND],
    stage: [ASSET.BACKDROP, ASSET.SOUND]
};

/**
 * 空间的中文名，UI 上用，别在组件里各写一份。
 */
const SPACE_LABELS = {
    ui: '2D',
    content: '3D',
    stage: '背景'
};

/**
 * 取某空间允许的资产类型列表。
 * @param {string} space 空间（ui / content / stage）
 * @returns {Array<string>} 允许的资产类型
 */
const assetsOf = space => SPACE_ASSETS[space] || SPACE_ASSETS.ui;

/**
 * 某空间是否允许某类资产。
 * @param {string} space 空间
 * @param {string} kind 资产类型
 * @returns {boolean} 是否允许
 */
const canHaveAsset = (space, kind) => assetsOf(space).indexOf(kind) !== -1;

/**
 * 角色空间 → 空间标识。舞台单独一种，因为它不是"角色"但有自己的资产规则。
 * @param {object} target 角色
 * @param {object} runtime 运行时
 * @returns {string} 空间标识
 */
const spaceKeyOf = (target, runtime) => {
    if (!target) return 'ui';
    if (target.isStage) return 'stage';
    if (target.space === 'content' || target.space === 'ui') return target.space;
    // 纯 3D 项目里没写 space 的老角色按内容层算
    const scene = runtime && runtime.sky3d;
    if (scene && scene.enabled && scene.mode !== 'hybrid') return 'content';
    return 'ui';
};

export {
    ASSET,
    SPACE_ASSETS,
    SPACE_LABELS,
    assetsOf,
    canHaveAsset,
    spaceKeyOf
};
