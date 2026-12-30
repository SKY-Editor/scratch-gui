/**
 * 「新建 3D 项目」的模板构造器（测试阶段）。
 *
 * 做法：拿一份现成的 Scratch 项目当底子（storage 内置 id=0），补上 3D 需要的
 * 三样东西，再交给 vm.loadProject：
 *   1. extensions 里加 'sky3d' —— 载入时自动加载「3D 空间」积木分类；
 *   2. 顶层 sky3d —— 相机 / 网格 / 是否启用，GUI 侧据此切到 3D 视口；
 *   3. 每个角色的 sky3d —— z / 3D 旋转 / 尺寸 / 颜色 / 形状。
 *
 * 3D 角色还会带上默认的模型与贴图文件：默认形状不再只靠 sky3d.shape 在引擎里
 * 临时画出来，而是和用户导入的模型一样进 models[] / textures[]，文件树、背包、
 * .skye3d 都按同一套资产链路处理。
 *
 * 为什么不带积木：3D 项目允许一块积木都没有（场景本身就是内容），
 * 空白模板更容易看清「拖进去的积木到底改了什么」，也避免模板写死后不好改。
 */

import {makeDefaultModelEntry, makeDefaultTextureEntry} from './default-3d-assets';

const DEFAULT_CAMERA = {
    yaw: -35,
    pitch: 22,
    distance: 520,
    targetX: 0,
    targetY: -80,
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
    // SKY: 与 VM / 引擎同口径的渲染项，模板一进来就是“有天空、有泛光”的成品画面
    sky: true,
    bloom: 22,
    shadowQuality: 'medium',
    lights: [
        {type: 'point', x: 210, y: 210, z: 210, color: '#ff8a4c', intensity: 55},
        {type: 'spot', x: -230, y: 260, z: -160, color: '#54b6ff', intensity: 45}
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

/** 形状轮换：新建项目就能看出引擎支持的不止立方体 */

const THREE_D_PROJECT_TITLE = 'SKYEditor 项目';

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
 * 默认摆位：只放一个正方体，位于原点（x=0, y=0, z=0），
 * 尺寸 100、方向全 0，材质和贴图都走 TARGET_DEFAULTS。
 * 不再生成演示用的球体/圆柱/圆环，避免新项目一打开就有多个角色。
 */
const LAYOUT = [
    {name: '立方体', shape: 'box', x: 0, y: 0, z: 0}
];

/**
 * 把 Scratch 项目改造成 3D 项目。
 * @param {string|ArrayBuffer|ArrayBufferView|object} baseData storage 里的默认项目
 * @returns {object|null} 3D 项目对象（可直接交给 vm.loadProject）
 */
const build3dProjectData = baseData => {
    const base = parseBase(baseData);
    if (!base || !Array.isArray(base.targets)) return null;

    // 深拷贝：同一份底子会被多个标签页复用，不能就地改
    const project = JSON.parse(JSON.stringify(base));
    project.extensions = Array.from(new Set([].concat(project.extensions || [], ['sky3d'])));
    project.sky3d = Object.assign({
        enabled: true,
        version: 2,
        grid: true,
        camera: Object.assign({}, DEFAULT_CAMERA)
    }, SCENE_DEFAULTS);

    const sprites = project.targets.filter(target => target && !target.isStage);
    if (!sprites.length) return project;

    // 以默认角色为模板生成 3D 内容：只保留一个位于原点的立方体，
    // 材质/贴图/方向/缩放全部沿用 TARGET_DEFAULTS，不再铺演示场景。
    const template = sprites[0];
    LAYOUT.forEach((item, index) => {
        const sprite = index < sprites.length && index === 0 ?
            sprites[0] : JSON.parse(JSON.stringify(template));
        if (index > 0) {
            // 复制出来的角色只保留外观与音效，脚本/变量不跟着复制
            sprite.blocks = {};
            sprite.comments = {};
            sprite.variables = {};
            sprite.lists = {};
            sprite.broadcasts = {};
            project.targets.push(sprite);
        }
        sprite.name = item.name;
        sprite.x = item.x;
        sprite.y = item.y;
        sprite.direction = 90;
        sprite.visible = true;
        sprite.size = 100;
        sprite.layerOrder = index + 1;
        // SKY: 角色空间。纯 3D 项目里所有角色都是内容层；
        // 混合项目的界面层角色显式写 'ui'，两者不共用资产体系。
        sprite.space = 'content';
        // SKY: 3D 角色不挂 2D 造型。模型 / 贴图就是它的合法外观资产，
        // 空造型列表在 VM 侧已做了防护，不再需要占位造型。
        sprite.costumes = [];
        sprite.currentCostume = 0;
        sprite.kind = '3d';
        // 3D 角色的资产清单永远是数组；默认形状也落成真实的 GLB 文件，
        // 贴图给一张纯白 PNG，颜色仍由材质 color 决定，画面和原来的纯色一致。
        const defaultModel = makeDefaultModelEntry(item.shape);
        const defaultTexture = makeDefaultTextureEntry();
        sprite.models = defaultModel ? [defaultModel] : [];
        sprite.textures = [defaultTexture];
        sprite.sky3d = Object.assign({}, TARGET_DEFAULTS, {
            z: item.z,
            shape: item.shape,
            modelId: defaultModel ? defaultModel.id : null,
            texture: 'texture',
            textureId: defaultTexture.id
        });
    });

    return project;
};

export {
    THREE_D_PROJECT_TITLE,
    build3dProjectData
};
