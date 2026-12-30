/**
 * @fileoverview
 * Utility functions to return json corresponding to default empty assets.
 */

/**
 * Generate a blank costume object for vm.addCostume with the provided name.
 * @param {string} name the name to use for the costume, caller should localize
 * @return {object} vm costume object
 */
const emptyCostume = name => ({
    name: name,
    md5: 'cd21514d0531fdffb22204e0ec5ed84a.svg',
    rotationCenterX: 0,
    rotationCenterY: 0,
    bitmapResolution: 1,
    skinId: null
});

/**
 * Generate a new empty sprite. The caller should provide localized versions of the
 * default names.
 * @param {string} name the name to use for the sprite
 * @param {string} soundName the name to use for the default sound
 * @param {string} costumeName the name to use for the default costume
 * @return {object} object expected by vm.addSprite
 */
const emptySprite = (name, soundName, costumeName) => ({
    objName: name,
    sounds: [],
    costumes: [
        {
            costumeName: costumeName,
            baseLayerID: -1,
            baseLayerMD5: 'cd21514d0531fdffb22204e0ec5ed84a.svg',
            bitmapResolution: 1,
            rotationCenterX: 0,
            rotationCenterY: 0
        }
    ],
    currentCostumeIndex: 0,
    scratchX: 36,
    scratchY: 28,
    scale: 1,
    direction: 90,
    rotationStyle: 'normal',
    isDraggable: false,
    visible: true,
    spriteInfo: {}
});

/**
 * 生成一个空白 3D 角色（sprite3 单角色 JSON）。
 * 3D 角色没有 2D 造型，外观由模型 / 形状 + 材质决定；这里默认给一个立方体，
 * 保证刚建出来就能在舞台上看见，之后可在 3D 画室替换模型。
 * @param {string} name 角色名
 * @returns {object} vm.addSprite 可接受的 sprite3 对象
 */
const empty3dSprite = name => ({
    name: name,
    isStage: false,
    visible: true,
    x: 0,
    y: 0,
    size: 100,
    direction: 90,
    draggable: false,
    rotationStyle: 'all around',
    currentCostume: 0,
    costumes: [],
    sounds: [],
    blocks: {},
    comments: {},
    variables: {},
    lists: {},
    broadcasts: {},
    // 3D 类型与资产清单：没有 2D 占位造型，模型 / 贴图就是它的外观资产
    kind: '3d',
    space: 'content',
    models: [],
    textures: [],
    sky3d: {
        z: 0,
        shape: 'box',
        color: '#9a9a9a',
        metalness: 15,
        roughness: 55,
        scale: 100,
        yaw: 0
    }
});

export {
    emptyCostume,
    emptySprite,
    empty3dSprite
};
