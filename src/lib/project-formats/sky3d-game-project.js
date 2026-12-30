/**
 * 「新建 SKY 3D 项目」的模板构造器。
 *
 * 与纯 3D 项目的区别只有三点：
 *   1. 顶层 sky3d 带 `mode: 'hybrid'` —— 这一条是让 GUI / VM 知道「舞台上要叠两层」的唯一开关；
 *   2. 角色按空间分工：`space: 'content'` 的角色由 3D 引擎渲染，`space: 'ui'` 的角色由原版
 *      Scratch 渲染器渲染（当前的 2D 舞台背景、背景音乐、说句话这类界面元素）；
 *   3. 3D 内容角色不依赖造型贴图，靠 sky3d.shape + color 出画面；
 *      模板同时给它们生成默认 GLB 模型和纯白贴图文件，资产清单与用户导入的一致。
 *
 * 为什么不做成"3D 全覆盖"：混合项目的 UI 必须是原版能力，否则等于把 Scratch 从项目里踢出去。
 *
 * 注意：`mode` 只写 'hybrid'，不写 '3d'。纯 3D 项目沿用没有 mode 字段的老约定，
 * 这样存量 3D 项目一行都不用改，仍然走"整舞台交给 3D"的渲染路径。
 */

import {makeDefaultModelEntry, makeDefaultTextureEntry} from './default-3d-assets';

const DEFAULT_CAMERA = {
    yaw: -35,
    pitch: 22,
    distance: 560,
    targetX: 0,
    targetY: -60,
    targetZ: 0,
    follow: ''
};

const SCENE_DEFAULTS = {
    shadows: true,
    background: '#0d1220',
    fov: 52,
    ambient: 0.42,
    fog: false,
    lightAzimuth: -120,
    lightElevation: 42,
    lightIntensity: 1.7,
    sky: true,
    bloom: 18,
    shadowQuality: 'medium',
    lights: [
        {type: 'point', x: 200, y: 220, z: 200, color: '#ff8a4c', intensity: 50},
        {type: 'spot', x: -220, y: 260, z: -150, color: '#54b6ff', intensity: 40}
    ]
};

const TARGET_DEFAULTS = {
    z: 0,
    yaw: 0,
    pitch: 0,
    roll: 0,
    scale: 100,
    color: '#4c97ff',
    shape: 'box',
    metalness: 15,
    roughness: 55,
    opacity: 100,
    wireframe: false,
    emissive: 0,
    texture: 'none'
};

const SKY3D_PROJECT_TITLE = 'SKYEditor 项目';

/**
 * 3D 内容层的初始摆位：只放一个默认正方体，位于原点（x=0, y=0, z=0），
 * 尺寸 100、方向全 0、材质和贴图走 TARGET_DEFAULTS。
 * 界面层角色仍然保留，负责原版 Scratch 的 UI。
 */
const CONTENT_LAYOUT = [
    {name: '立方体', shape: 'box', x: 0, y: 0, z: 0}
];

/** 界面层角色的初始摆位：左上角，避开 3D 内容 */
const UI_LAYOUT = {x: -170, y: 120, size: 45};

/**
 * 默认项目可能是 JSON 字符串、ArrayBuffer 或已解析对象，统一成对象。
 * @param {string|ArrayBuffer|ArrayBufferView|object} base 底子项目
 * @returns {object|null} 项目对象
 */
const parseBase = base => {
    if (!base) return null;
    if (typeof base === 'string') {
        try {
            return JSON.parse(base.replace(/^\uFEFF/, ''));
        } catch (e) {
            return null;
        }
    }
    if (base instanceof ArrayBuffer) {
        return parseBase(new TextDecoder('utf-8').decode(new Uint8Array(base)));
    }
    if (ArrayBuffer.isView(base)) {
        return parseBase(new TextDecoder('utf-8').decode(
            new Uint8Array(base.buffer, base.byteOffset, base.byteLength)
        ));
    }
    if (typeof base === 'object') return base;
    return null;
};

/**
 * 把 Scratch 项目改造成 SKY 3D（混合）项目。
 * @param {string|ArrayBuffer|ArrayBufferView|object} baseData storage 里的默认项目
 * @returns {object|null} 混合项目对象（可直接交给 vm.loadProject）
 */
const buildSky3dProjectData = baseData => {
    const base = parseBase(baseData);
    if (!base || !Array.isArray(base.targets)) return null;

    // 深拷贝：同一份底子会被多个标签页复用，不能就地改
    const project = JSON.parse(JSON.stringify(base));
    project.extensions = Array.from(new Set([].concat(project.extensions || [], ['sky3d'])));
    project.sky3d = Object.assign({
        enabled: true,
        version: 2,
        // 混合：3D 负责内容，原版 Scratch 负责界面，两层叠在同一个舞台
        mode: 'hybrid',
        grid: true,
        camera: Object.assign({}, DEFAULT_CAMERA)
    }, SCENE_DEFAULTS);

    const sprites = project.targets.filter(target => target && !target.isStage);
    if (!sprites.length) return project;

    // 原角色留作界面层：它自带造型与声音，正好是「原版 Scratch 那一套」
    const uiSprite = sprites[0];
    // 内容角色从「改造前」的同一个壳子复制，不能拿界面层角色再改
    const template = JSON.parse(JSON.stringify(uiSprite));
    uiSprite.name = '界面';
    uiSprite.space = 'ui';
    uiSprite.x = UI_LAYOUT.x;
    uiSprite.y = UI_LAYOUT.y;
    uiSprite.size = UI_LAYOUT.size;
    uiSprite.direction = 90;
    uiSprite.visible = true;
    // 界面层画在内容之上
    uiSprite.layerOrder = CONTENT_LAYOUT.length + 1;
    // 界面层角色不参与 3D 场景，绝对不能带 sky3d 字段（那是内容层的东西）
    delete uiSprite.sky3d;

    // 3D 内容层：从壳子复制，清掉脚本与变量，只保留外观
    CONTENT_LAYOUT.forEach((item, index) => {
        const sprite = JSON.parse(JSON.stringify(template));
        sprite.name = item.name;
        sprite.blocks = {};
        sprite.comments = {};
        sprite.variables = {};
        sprite.lists = {};
        sprite.broadcasts = {};
        sprite.space = 'content';
        // SKY: 3D 内容角色不挂 2D 造型，模型 / 贴图才是它的外观资产
        sprite.costumes = [];
        sprite.currentCostume = 0;
        sprite.kind = '3d';
        // 默认形状也落成真实 GLB；贴图给一张纯白 PNG，颜色仍由材质决定。
        const defaultModel = makeDefaultModelEntry(item.shape);
        const defaultTexture = makeDefaultTextureEntry();
        sprite.models = defaultModel ? [defaultModel] : [];
        sprite.textures = [defaultTexture];
        sprite.x = item.x;
        sprite.y = item.y;
        sprite.direction = 90;
        sprite.visible = true;
        sprite.size = 100;
        sprite.layerOrder = index + 1;
        sprite.sky3d = Object.assign({}, TARGET_DEFAULTS, {
            z: item.z,
            shape: item.shape,
            modelId: defaultModel ? defaultModel.id : null,
            texture: 'texture',
            textureId: defaultTexture.id
        });
        project.targets.push(sprite);
    });

    return project;
};

export {
    SKY3D_PROJECT_TITLE,
    buildSky3dProjectData
};
