import * as THREE from 'three';
import {RoomEnvironment} from 'three/examples/jsm/environments/RoomEnvironment.js';
import {Sky} from 'three/examples/jsm/objects/Sky.js';
import {EffectComposer} from 'three/examples/jsm/postprocessing/EffectComposer.js';
import {RenderPass} from 'three/examples/jsm/postprocessing/RenderPass.js';
import {UnrealBloomPass} from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import {ShaderPass} from 'three/examples/jsm/postprocessing/ShaderPass.js';
import {GammaCorrectionShader} from 'three/examples/jsm/shaders/GammaCorrectionShader.js';
import {ACESFilmicToneMappingShader} from 'three/examples/jsm/shaders/ACESFilmicToneMappingShader.js';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {FBXLoader} from 'three/examples/jsm/loaders/FBXLoader.js';
import {OBJLoader} from 'three/examples/jsm/loaders/OBJLoader.js';
import {STLLoader} from 'three/examples/jsm/loaders/STLLoader.js';
import {GLTFExporter} from 'three/examples/jsm/exporters/GLTFExporter.js';
import {OBJExporter} from 'three/examples/jsm/exporters/OBJExporter.js';
import {STLExporter} from 'three/examples/jsm/exporters/STLExporter.js';
import {spaceKeyOf} from '../../lib/space-capabilities.js';
import {reportSkyError} from '../../lib/crash-diagnostics.js';
import {t as skyT} from '../../Theme/sky-editor/lib/i18n.js';

/* eslint-disable no-mixed-operators */
// 相机球坐标、光照方向的表达式按数学写法更直观，逐处加括号只会让公式更难读。

/**
 * SKY 3D 舞台 / 3D 画室的 WebGL 渲染引擎。
 *
 * 这一层只做「把 VM 状态如实画出来」，不持有任何项目数据：
 * 每帧从 runtime.sky3d（场景）与 target.sky3d（角色）读状态。
 *
 * 渲染管线（对齐常见 3D 引擎的做法）：
 *   Sky 物理天空 → 主光（太阳，投影）+ 半球光 + 8 路动态点光/聚光
 *   → PBR 材质（造型 / 图片贴图、金属度、粗糙度、自发光、透明）
 *   → PCF 软阴影 + 贴地接触阴影
 *   → EffectComposer：RenderPass → UnrealBloom → ACES → Gamma → 屏幕
 *
 * 每个角色都是一棵 root 组：要么挂一个程序化几何体，要么挂导入的
 * glTF / OBJ / STL / FBX 模型，位移/旋转/缩放统一作用在 root 上。
 *
 * 场景约定（与 VM 扩展、序列化保持一致）：
 *   - 世界坐标：X 向右、Y 向上、Z 朝向观众，1 单位 = 1 舞台像素；
 *   - 地面在 y = -180（舞台下边缘）；
 *   - 角色尺寸 100% 时棱长 64 单位（旧的 Canvas 投影也是这个口径）。
 */

const DEG = Math.PI / 180;
const BASE_SIZE = 64;
const GROUND_Y = -180;
const GRID_SIZE = 640;
const GRID_DIVISIONS = 16;
const MAX_LIGHTS = 8;
const SHADOW_SIZES = {low: 1024, medium: 2048, high: 4096};

export const CAMERA_DEFAULTS = {
    yaw: -35,
    pitch: 22,
    distance: 520,
    targetX: 0,
    targetY: 0,
    targetZ: 0,
    follow: ''
};

export const SCENE_DEFAULTS = {
    grid: true,
    shadows: true,
    background: '#0d1220',
    fov: 52,
    ambient: 0.22,
    fog: false,
    lightAzimuth: -120,
    lightElevation: 46,
    lightIntensity: 1.15,
    sky: true,
    bloom: 22,
    shadowQuality: 'medium',
    exposure: 100
};

export const TARGET_DEFAULTS = {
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
    texture: 'none',
    textureImage: '',
    uvRepeat: 1,
    uvOffsetX: 0,
    uvOffsetY: 0,
    uvSpeedX: 0,
    uvSpeedY: 0,
    model: null
};

export const GIZMO_MODES = ['move', 'rotate', 'scale'];

const SHAPES = ['box', 'sphere', 'cylinder', 'cone', 'torus', 'plane', 'pyramid', 'capsule'];

const backgroundCache = {};

/**
 * 背景渐变贴图：顶亮底暗，比纯色更有空间感；颜色仍然由「设置背景颜色」积木控制。
 * @param {string} hex 背景色
 * @returns {THREE.Texture} 渐变贴图
 */
const backgroundTexture = hex => {
    if (backgroundCache[hex]) return backgroundCache[hex];
    const canvas = document.createElement('canvas');
    canvas.width = 4;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    const gradient = ctx.createLinearGradient(0, 0, 0, 256);
    const base = new THREE.Color(hex);
    const top = base.clone().lerp(new THREE.Color('#ffffff'), 0.12);
    const bottom = base.clone().multiplyScalar(0.45);
    gradient.addColorStop(0, `#${top.getHexString()}`);
    gradient.addColorStop(0.68, hex);
    gradient.addColorStop(1, `#${bottom.getHexString()}`);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 4, 256);
    const texture = new THREE.CanvasTexture(canvas);
    texture.encoding = THREE.sRGBEncoding;
    backgroundCache[hex] = texture;
    return texture;
};

const num = (value, fallback) => {
    const parsed = Number(value);
    return isFinite(parsed) ? parsed : fallback;
};

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

// UV 偏移只保留 0–1 的小数部分；RepeatWrapping 下 -0.25 与 0.75 视觉一致，
// 这样长时间滚动也不会把数字累加到失去精度。
const wrapUv = value => ((value % 1) + 1) % 1;

const geometryCache = {};

/**
 * 形状 → 几何体。所有几何体都是「1 单位大小」，由 root.scale 统一放大到 64 单位，
 * 这样换形状不会影响角色已有的尺寸。
 * @param {string} shape 形状 id
 * @returns {THREE.BufferGeometry} 几何体
 */
const geometryFor = shape => {
    if (geometryCache[shape]) return geometryCache[shape];
    let geometry;
    switch (shape) {
    case 'sphere':
        geometry = new THREE.SphereGeometry(0.5, 48, 32);
        break;
    case 'cylinder':
        geometry = new THREE.CylinderGeometry(0.5, 0.5, 1, 48, 1);
        break;
    case 'cone':
        geometry = new THREE.ConeGeometry(0.5, 1, 48, 1);
        break;
    case 'torus':
        geometry = new THREE.TorusGeometry(0.34, 0.16, 28, 72);
        break;
    case 'plane':
        geometry = new THREE.BoxGeometry(1, 0.05, 1);
        break;
    case 'pyramid':
        geometry = new THREE.ConeGeometry(0.72, 1, 4, 1);
        geometry.rotateY(Math.PI / 4);
        break;
    case 'capsule':
        geometry = new THREE.CapsuleGeometry(0.33, 0.34, 16, 32);
        break;
    default:
        geometry = new THREE.BoxGeometry(1, 1, 1);
        break;
    }
    geometryCache[shape] = geometry;
    return geometry;
};

const CONTACT_GEOMETRY = new THREE.PlaneGeometry(1, 1);
let contactTexture = null;

/**
 * 贴地软阴影的贴图：中心黑、边缘透明的径向渐变。
 * @returns {THREE.Texture} 贴图
 */
const getContactTexture = () => {
    if (contactTexture) return contactTexture;
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const gradient = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, 'rgba(0, 0, 0, 0.85)');
    gradient.addColorStop(0.55, 'rgba(0, 0, 0, 0.42)');
    gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
    contactTexture = new THREE.CanvasTexture(canvas);
    return contactTexture;
};

let checkerTexture = null;

/**
 * 方格纹理：没有贴图素材时的「材质球」测试面，也是贴图功能的即时可见证据。
 * @returns {THREE.Texture} 贴图
 */
const getCheckerTexture = () => {
    if (checkerTexture) return checkerTexture;
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = '#8ea6c8';
    ctx.fillRect(0, 0, size / 2, size / 2);
    ctx.fillRect(size / 2, size / 2, size / 2, size / 2);
    checkerTexture = new THREE.CanvasTexture(canvas);
    checkerTexture.wrapS = THREE.RepeatWrapping;
    checkerTexture.wrapT = THREE.RepeatWrapping;
    checkerTexture.encoding = THREE.sRGBEncoding;
    return checkerTexture;
};

const costumeTextures = {};
const assetTextures = {};

/**
 * 角色当前造型 → 贴图。素材是项目自带的 PNG/SVG，转成 data URI 交给 TextureLoader。
 * 同一份素材只解码一次，多个角色共用同一张纹理。
 * @param {object} target 角色
 * @returns {THREE.Texture|null} 贴图
 */
const costumeTexture = target => {
    const sprite = target && target.sprite;
    if (!sprite || !sprite.costumes || !sprite.costumes.length) return null;
    const costume = sprite.costumes[target.currentCostume || 0];
    if (!costume || !costume.asset) return null;
    const key = costume.asset.assetId || costume.name;
    if (costumeTextures[key]) return costumeTextures[key];
    let uri = null;
    try {
        uri = costume.asset.encodeDataURI ? costume.asset.encodeDataURI() : null;
    } catch (e) {
        uri = null;
    }
    if (!uri) return null;
    const texture = new THREE.TextureLoader().load(uri);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.encoding = THREE.sRGBEncoding;
    texture.anisotropy = 4;
    costumeTextures[key] = texture;
    return texture;
};

/**
 * 3D 贴图槽 → 贴图。条目只记资产引用，二进制还是项目包里的那份，
 * 所以要回 storage 取（**键是 md5，不带扩展名**），取到之前先给一张空纹理占位。
 * @param {object} runtime 运行时
 * @param {object} entry 贴图条目（textures[] 里的一项）
 * @returns {THREE.Texture|null} 贴图
 */
const textureFromAsset = (runtime, entry) => {
    if (!entry) return null;
    const assetKey = entry.assetId || String(entry.md5ext || '').replace(/\.[^.]+$/, '');
    // 默认贴图是写在 textures[] 里的内嵌 PNG（没有 assetId），
    // 这里给它一条和 storage 资产等价的加载路径。
    const inlineData = typeof entry.data === 'string' && entry.data.indexOf('data:') === 0 ?
        entry.data :
        '';
    const key = assetKey || (inlineData ? `inline:${entry.id || 'texture'}:${inlineData.length}` : '');
    if (!key) return null;
    if (assetTextures[key]) return assetTextures[key];
    const texture = new THREE.Texture();
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.encoding = THREE.sRGBEncoding;
    texture.anisotropy = 4;
    assetTextures[key] = texture;
    if (inlineData) {
        const inlineLoader = new THREE.ImageLoader();
        inlineLoader.load(inlineData, image => {
            texture.image = image;
            texture.needsUpdate = true;
        }, null, imageError => {
            reportSkyError({
                code: 'SKY-3D-0021',
                error: imageError instanceof Error ? imageError : new Error('内置贴图解码失败'),
                action: skyT("3D 贴图加载"),
                module: '3d',
                dedupeKey: `texture-inline:${key}`,
                once: true,
                silent: true,
                details: {assetId: key}
            });
        });
        return texture;
    }
    const storage = runtime && runtime.storage;
    if (!storage || typeof storage.get !== 'function') return texture;
    Promise.resolve(storage.get(key))
        .then(asset => {
            const uri = asset && asset.encodeDataURI ? asset.encodeDataURI(entry.contentType || null) : null;
            if (!uri) {
                // 素材查到了但内容取不出来：模型会一直显示纯色，必须留痕。
                reportSkyError({
                    code: 'SKY-3D-0020',
                    error: new Error(skyT("贴图资产 {p0} 的内容为空或无法编码", {p0: key})),
                    action: skyT("3D 贴图加载"),
                    module: '3d',
                    dedupeKey: `texture-empty:${key}`,
                    once: true,
                    silent: true,
                    details: {assetId: key}
                });
                return;
            }
            const loader = new THREE.ImageLoader();
            loader.load(uri, image => {
                // 解出来之后填回同一个纹理对象，材质不用重建
                texture.image = image;
                texture.needsUpdate = true;
                // eslint-disable-next-line no-undefined
            }, undefined, imageError => {
                reportSkyError({
                    code: 'SKY-3D-0021',
                    error: imageError instanceof Error ? imageError : new Error('贴图解码失败'),
                    action: skyT("3D 贴图加载"),
                    module: '3d',
                    dedupeKey: `texture-decode:${key}`,
                    once: true,
                    details: {assetId: key}
                });
            });
        })
        .catch(readError => {
            // 素材缺失：保持空纹理，但不再"不阻断渲染"就算完事
            reportSkyError({
                code: 'SKY-3D-0020',
                error: readError instanceof Error ? readError : new Error(skyT("读取贴图资产 {p0} 失败", {p0: key})),
                action: skyT("3D 贴图加载"),
                module: '3d',
                dedupeKey: `texture-missing:${key}`,
                once: true,
                details: {assetId: key}
            });
        });
    return texture;
};

/**
 * 角色当前该用的贴图槽条目。优先认 sky3d.textureId，没指定就用第一个。
 * @param {object} target 角色
 * @returns {object|null} 贴图条目
 */
const resolveTextureEntry = target => {
    const list = Array.isArray(target.textures) ? target.textures : null;
    if (!list || !list.length) return null;
    const id = target.sky3d && target.sky3d.textureId;
    if (id) {
        const picked = list.filter(item => item && item.id === id)[0];
        if (picked) return picked;
    }
    return list[0];
};

/**
 * 角色当前该用的模型：优先 models[]（认 sky3d.modelId），再回落老的内嵌字段。
 * @param {object} target 角色
 * @returns {object|null} 模型条目
 */
const resolveModelEntry = target => {
    const state = target.sky3d || {};
    const list = Array.isArray(target.models) ? target.models : null;
    if (list && list.length) {
        const id = state.modelId;
        const picked = id ? list.filter(item => item && item.id === id)[0] : list[0];
        if (id && !picked) {
            // 记过"当前模型"但清单里没有这一条：不报出来，用户只会看到
            // 角色突然变成默认立方体，无从判断是模型丢了还是没加载。
            reportSkyError({
                code: 'SKY-3D-0015',
                error: new Error(skyT("当前模型 id「{p0}」在模型清单里不存在", {p0: id})),
                action: skyT("3D 模型选择"),
                module: '3d',
                dedupeKey: `model-id:${id}`,
                once: true,
                silent: true,
                details: {modelId: id, models: list.map(item => item && item.id)}
            });
        }
        if (picked && picked.data) return picked;
        if (picked && !picked.data) {
            reportSkyError({
                code: 'SKY-3D-0016',
                error: new Error(skyT("模型「{p0}」没有任何数据", {p0: picked.name || picked.id})),
                action: skyT("3D 模型选择"),
                module: '3d',
                dedupeKey: `model-empty:${picked.id}`,
                once: true,
                silent: true
            });
        }
        return picked || null;
    }
    if (state.model && state.model.data) return state.model;
    return null;
};

const imageTextures = {};

/**
 * 图片贴图（画室里上传的 PNG/JPG）。按 data URI 缓存，同一张图只解码一次。
 * @param {string} uri data URI
 * @returns {THREE.Texture|null} 贴图
 */
const imageTexture = uri => {
    if (!uri || uri.indexOf('data:') !== 0) return null;
    if (imageTextures[uri]) return imageTextures[uri];
    const texture = new THREE.TextureLoader().load(uri);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.encoding = THREE.sRGBEncoding;
    texture.anisotropy = 4;
    imageTextures[uri] = texture;
    return texture;
};

/**
 * data URI → ArrayBuffer，供 glTF / STL 这类二进制解析器使用。
 * @param {string} uri data URI
 * @returns {ArrayBuffer} 二进制
 */
const dataUriToBuffer = uri => {
    const base64 = uri.slice(uri.indexOf(',') + 1);
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
};

/**
 * 把导入的模型归一化到「1 单位大小、底面贴地、居中」，这样和内置几何体同一口径，
 * 换模型不会让角色突然变大变小。
 * @param {THREE.Object3D} object 模型根
 * @returns {THREE.Object3D} 包好归一化变换的组
 */
const normalizeModel = object => {
    const box = new THREE.Box3().setFromObject(object);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const maxSide = Math.max(size.x, size.y, size.z) || 1;
    const scale = 1 / maxSide;
    object.position.sub(center);
    const wrapper = new THREE.Group();
    wrapper.add(object);
    wrapper.scale.setScalar(scale);
    object.traverse(child => {
        if (child.isMesh) {
            child.castShadow = true;
            child.receiveShadow = true;
            if (child.material) {
                const materials = Array.isArray(child.material) ? child.material : [child.material];
                materials.forEach(material => {
                    if ('envMapIntensity' in material) material.envMapIntensity = 0.45;
                });
            }
        }
    });
    return wrapper;
};

export default class Sky3dEngine {
    /**
     * @param {HTMLCanvasElement} canvas 承载 WebGL 的画布
     */
    constructor (canvas) {
        this.canvas = canvas;
        this.renderer = new THREE.WebGLRenderer({
            canvas: canvas,
            antialias: true,
            alpha: false,
            powerPreference: 'high-performance'
        });
        this.renderer.setPixelRatio(1);
        this.renderer.outputEncoding = THREE.sRGBEncoding;
        // 色调映射交给后期链最后一步：渲染到 RT 时 three 不做 tone mapping，
        // 直接在 RT 阶段开 ACES 会失效，画面就会发白发灰。
        this.renderer.toneMapping = THREE.NoToneMapping;
        this.renderer.toneMappingExposure = 1.05;
        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        // 统计：一次 composer 渲染内部有多个 pass，必须关掉自动清零才能统计到整帧
        this.renderer.info.autoReset = false;

        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(SCENE_DEFAULTS.background);

        this.camera = new THREE.PerspectiveCamera(SCENE_DEFAULTS.fov, 1, 1, 20000);

        // 环境反射：没有它金属材质会是一片死黑，这是"看着像真引擎"的关键一步
        const pmrem = new THREE.PMREMGenerator(this.renderer);
        this.envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
        this.scene.environment = this.envTexture;
        pmrem.dispose();

        // 物理天空：太阳角度与主光同一个值，天亮天亮、天暗天暗
        this.sky = new Sky();
        this.sky.scale.setScalar(20000);
        const skyUniforms = this.sky.material.uniforms;
        skyUniforms.turbidity.value = 3.4;
        skyUniforms.rayleigh.value = 2.4;
        skyUniforms.mieCoefficient.value = 0.003;
        skyUniforms.mieDirectionalG.value = 0.8;
        this.scene.add(this.sky);

        this.hemiLight = new THREE.HemisphereLight(0xc8dcff, 0x1a2233, SCENE_DEFAULTS.ambient);
        this.scene.add(this.hemiLight);

        this.sunLight = new THREE.DirectionalLight(0xfff4e0, SCENE_DEFAULTS.lightIntensity);
        this.sunLight.castShadow = true;
        this.sunLight.shadow.mapSize.set(SHADOW_SIZES.high, SHADOW_SIZES.high);
        this.sunLight.shadow.camera.near = 1;
        this.sunLight.shadow.camera.far = 3200;
        this.sunLight.shadow.camera.left = -720;
        this.sunLight.shadow.camera.right = 720;
        this.sunLight.shadow.camera.top = 720;
        this.sunLight.shadow.camera.bottom = -720;
        this.sunLight.shadow.bias = -0.0006;
        this.sunLight.shadow.normalBias = 0.6;
        // 改过正交范围必须重算投影矩阵，否则阴影相机还停在默认的 ±5 小盒子里
        this.sunLight.shadow.camera.updateProjectionMatrix();
        this.scene.add(this.sunLight);
        this.scene.add(this.sunLight.target);

        // 地面网格 + 接影平面：网格给空间参照，接影让物体"落地"
        this.grid = new THREE.GridHelper(GRID_SIZE, GRID_DIVISIONS, 0x7fb2ff, 0x36527a);
        this.grid.position.y = GROUND_Y;
        this.grid.material.opacity = 0.9;
        this.grid.material.transparent = true;
        this.scene.add(this.grid);

        // 地面用实体材质：纯深色背景上的黑色影子几乎看不见，有一块被打亮的
        // 地板才能把阴影读出来，这也是"有光"的关键。
        const ground = new THREE.Mesh(
            new THREE.PlaneGeometry(9000, 9000),
            new THREE.MeshStandardMaterial({
                color: '#1c2536',
                roughness: 0.9,
                metalness: 0.06,
                envMapIntensity: 0.22
            })
        );
        ground.rotation.x = -Math.PI / 2;
        ground.position.y = GROUND_Y;
        ground.receiveShadow = true;
        this.ground = ground;
        this.scene.add(ground);

        // 原点三轴：短一点，只作为空间参照，不抢主体
        const axisGeometry = new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(0, 0, 0), new THREE.Vector3(56, 0, 0),
            new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 56, 0),
            new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 56)
        ]);
        const axisColors = [];
        const push = color => {
            axisColors.push(color[0], color[1], color[2]);
        };
        push([0.95, 0.35, 0.35]); push([0.95, 0.35, 0.35]);
        push([0.45, 0.9, 0.5]); push([0.45, 0.9, 0.5]);
        push([0.4, 0.62, 1]); push([0.4, 0.62, 1]);
        axisGeometry.setAttribute('color', new THREE.Float32BufferAttribute(axisColors, 3));
        this.axes = new THREE.LineSegments(
            axisGeometry,
            new THREE.LineBasicMaterial({vertexColors: true, transparent: true, opacity: 0.55})
        );
        this.axes.position.y = GROUND_Y + 0.5;
        this.scene.add(this.axes);

        this.selectionBox = new THREE.Box3Helper(new THREE.Box3(), 0x79b8ff);
        this.selectionBox.visible = false;
        this.scene.add(this.selectionBox);

        this.gizmoMode = 'move';
        this.gizmo = this.buildGizmo();
        this.gizmo.visible = false;
        this.scene.add(this.gizmo);

        this.raycaster = new THREE.Raycaster();
        this.pointer = new THREE.Vector2();

        this.contactMaterial = new THREE.MeshBasicMaterial({
            map: getContactTexture(),
            transparent: true,
            depthWrite: false,
            opacity: 0.6
        });

        this.objects = new Map();
        this.lights = [];
        this.models = {};
        this.fog = null;

        this.stats = {objects: 0, fps: 0, triangles: 0, calls: 0};
        this.lastFrameAt = 0;

        this.composer = null;
        this.bloomPass = null;
        this.useComposer = false;
        this.initComposer();
    }

    /**
     * 后期处理链：场景 → 泛光 → ACES → Gamma。WebGL2 下开 4x MSAA，避免锯齿。
     * 任何一步失败就退回直接渲染，不能让花屏毁掉整个视口。
     * @returns {void}
     */
    initComposer () {
        try {
            const size = this.renderer.getSize(new THREE.Vector2());
            const width = Math.max(1, Math.floor(size.x));
            const height = Math.max(1, Math.floor(size.y));
            const target = new THREE.WebGLRenderTarget(width, height, {
                type: THREE.HalfFloatType,
                samples: this.renderer.capabilities.isWebGL2 ? 4 : 0
            });
            this.composer = new EffectComposer(this.renderer, target);
            this.composer.addPass(new RenderPass(this.scene, this.camera));
            this.bloomPass = new UnrealBloomPass(
                new THREE.Vector2(width, height),
                0.5,
                0.5,
                0.8
            );
            this.composer.addPass(this.bloomPass);
            const tonePass = new ShaderPass(ACESFilmicToneMappingShader);
            // 着色器里会再乘 exposure / 0.6，1.0 相当于预曝光 1.67，画面会整体发灰
            tonePass.uniforms.exposure.value = 0.5;
            this.tonePass = tonePass;
            this.composer.addPass(tonePass);
            this.composer.addPass(new ShaderPass(GammaCorrectionShader));
            this.useComposer = true;
        } catch (e) {
            this.composer = null;
            this.useComposer = false;
            this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        }
    }

    /**
     * 变换手柄：移动（三色箭头）/ 旋转（三色圆环）/ 缩放（三色方块），屏幕尺寸恒定。
     * @returns {THREE.Group} 手柄组
     */
    buildGizmo () {
        const group = new THREE.Group();
        const axes = [
            {name: 'x', color: 0xff5f5f},
            {name: 'y', color: 0x6ee87a},
            {name: 'z', color: 0x5aa0ff}
        ];
        const materialFor = color => new THREE.MeshBasicMaterial({
            color: color,
            depthTest: false,
            transparent: true,
            opacity: 0.95
        });

        const move = new THREE.Group();
        const rotate = new THREE.Group();
        const scale = new THREE.Group();
        axes.forEach(axis => {
            const material = materialFor(axis.color);

            // 移动：杆 + 锥头
            const arrow = new THREE.Group();
            const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.7, 8), material);
            shaft.position.y = 0.35;
            const head = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.24, 12), material);
            head.position.y = 0.82;
            arrow.add(shaft);
            arrow.add(head);
            arrow.traverse(child => {
                child.userData.gizmoAxis = axis.name;
                child.userData.gizmoMode = 'move';
                child.renderOrder = 20;
            });
            move.add(arrow);

            // 旋转：圆环
            const ring = new THREE.Mesh(new THREE.TorusGeometry(0.86, 0.012, 8, 64), material);
            ring.userData.gizmoAxis = axis.name;
            ring.userData.gizmoMode = 'rotate';
            ring.renderOrder = 20;
            rotate.add(ring);

            // 缩放：杆 + 方块头
            const handle = new THREE.Group();
            const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.8, 8), material);
            bar.position.y = 0.4;
            const knob = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 0.09), material);
            knob.position.y = 0.86;
            handle.add(bar);
            handle.add(knob);
            handle.traverse(child => {
                child.userData.gizmoAxis = axis.name;
                child.userData.gizmoMode = 'scale';
                child.renderOrder = 20;
            });
            scale.add(handle);

            if (axis.name === 'x') {
                arrow.rotation.z = -Math.PI / 2;
                ring.rotation.y = Math.PI / 2;
                handle.rotation.z = -Math.PI / 2;
            } else if (axis.name === 'z') {
                arrow.rotation.x = Math.PI / 2;
                ring.rotation.x = Math.PI / 2;
                handle.rotation.x = Math.PI / 2;
            }
        });
        group.add(move);
        group.add(rotate);
        group.add(scale);
        group.userData.modes = {move: move, rotate: rotate, scale: scale};
        move.visible = true;
        rotate.visible = false;
        scale.visible = false;
        return group;
    }

    /**
     * 切换变换手柄模式（画室工具栏 W/E/R 用）。
     * @param {string} mode move / rotate / scale
     * @returns {void}
     */
    setGizmoMode (mode) {
        const next = GIZMO_MODES.indexOf(mode) === -1 ? 'move' : mode;
        if (this.gizmoMode === next) return;
        this.gizmoMode = next;
        const modes = this.gizmo.userData.modes;
        Object.keys(modes).forEach(key => {
            modes[key].visible = key === next;
        });
    }

    /**
     * 画布尺寸变化时调用（用 CSS 像素，内部乘 devicePixelRatio）。
     * @param {number} width CSS 宽度
     * @param {number} height CSS 高度
     * @param {number} dpr 设备像素比
     */
    setSize (width, height, dpr) {
        this.renderer.setPixelRatio(Math.min(dpr || 1, 2));
        this.renderer.setSize(width, height, false);
        this.camera.aspect = width / Math.max(1, height);
        this.camera.updateProjectionMatrix();
        if (this.composer) this.composer.setSize(width, height);
    }

    /**
     * 按 VM 的最新状态更新整个场景并渲染一帧。
     * @param {object} runtime VM 运行时
     * @returns {void}
     */
    render (runtime) {
        if (!runtime) return;
        const scene = runtime.sky3d;
        if (!scene) return;
        this.syncScene(scene);
        // 单个角色状态异常不能带走整帧：同步失败按 SKY-3D-0004 记录，
        // 后面的灯光 / 相机 / 渲染照常跑，用户至少还能看到其余物体。
        try {
            this.syncTargets(runtime, scene);
        } catch (error) {
            reportSkyError({
                code: 'SKY-3D-0004',
                error,
                action: skyT("3D 场景同步"),
                module: '3d',
                dedupeKey: 'scene-sync',
                details: {targets: runtime.targets ? runtime.targets.length : 0}
            });
        }
        this.syncLights(scene);
        this.syncCamera(scene, runtime);
        this.syncGizmo();

        this.renderer.info.reset();
        if (this.useComposer && this.composer) {
            this.composer.render();
        } else {
            this.renderer.render(this.scene, this.camera);
        }

        const now = performance.now();
        if (this.lastFrameAt) {
            const delta = now - this.lastFrameAt;
            if (delta > 0 && delta < 500) {
                const fps = 1000 / delta;
                this.stats.fps = this.stats.fps ? this.stats.fps * 0.9 + fps * 0.1 : fps;
            }
        }
        this.lastFrameAt = now;
        this.stats.triangles = this.renderer.info.render.triangles;
        this.stats.calls = this.renderer.info.render.calls;
    }

    /**
     * 场景级参数：天空、背景、雾、网格、阴影、主光、泛光、曝光、视野。
     * @param {object} scene runtime.sky3d
     * @returns {void}
     */
    syncScene (scene) {
        const background = /^#[0-9a-f]{6}$/i.test(String(scene.background || '')) ?
            scene.background : SCENE_DEFAULTS.background;
        if (this.backgroundKey !== background) {
            this.backgroundKey = background;
            this.backgroundTexture = backgroundTexture(background);
            if (this.scene.fog) this.scene.fog.color.set(background);
        }

        const skyOn = scene.sky !== false;
        if (this.sky.visible !== skyOn) this.sky.visible = skyOn;
        // 物理天空会盖住 scene.background，所以只有关掉天空时才把渐变底放回去
        this.scene.background = skyOn ? null : this.backgroundTexture;

        this.grid.visible = scene.grid !== false;
        this.axes.visible = scene.grid !== false;

        const shadows = scene.shadows !== false;
        if (this.sunLight.castShadow !== shadows) {
            this.sunLight.castShadow = shadows;
            this.needsMaterialRefresh();
        }

        const fogOn = Boolean(scene.fog);
        if (fogOn !== Boolean(this.scene.fog)) {
            this.scene.fog = fogOn ? new THREE.Fog(new THREE.Color(background), 1100, 3000) : null;
            this.needsMaterialRefresh();
        }

        this.hemiLight.intensity = clamp(num(scene.ambient, SCENE_DEFAULTS.ambient), 0, 3);

        const azimuth = num(scene.lightAzimuth, SCENE_DEFAULTS.lightAzimuth);
        const elevation = clamp(num(scene.lightElevation, SCENE_DEFAULTS.lightElevation), -89, 89);
        const intensity = clamp(num(scene.lightIntensity, SCENE_DEFAULTS.lightIntensity), 0, 5);
        this.sunDirection = new THREE.Vector3()
            .setFromSphericalCoords(1, (90 - elevation) * DEG, azimuth * DEG);
        this.sunLight.color.set('#fff4e0');
        this.sunLight.intensity = intensity;
        this.sky.material.uniforms.sunPosition.value.copy(this.sunDirection);

        const quality = ['low', 'medium', 'high'].indexOf(scene.shadowQuality) === -1 ?
            SCENE_DEFAULTS.shadowQuality : scene.shadowQuality;
        this.setShadowQuality(quality);

        if (this.bloomPass) {
            const bloom = clamp(num(scene.bloom, SCENE_DEFAULTS.bloom), 0, 100) / 100;
            this.bloomPass.enabled = bloom > 0.005;
            this.bloomPass.strength = bloom * 2.2;
        }
        if (this.tonePass) {
            const exposure = clamp(num(scene.exposure, SCENE_DEFAULTS.exposure), 10, 300) / 100;
            this.tonePass.uniforms.exposure.value = 0.5 * exposure;
        }

        const fov = clamp(num(scene.fov, SCENE_DEFAULTS.fov), 15, 140);
        if (Math.abs(this.camera.fov - fov) > 0.01) {
            this.camera.fov = fov;
            this.camera.updateProjectionMatrix();
        }
    }

    /**
     * 切换阴影贴图精度。改尺寸必须丢掉旧的 shadow.map，否则 three 不会重建。
     * @param {string} level low / medium / high
     * @returns {void}
     */
    setShadowQuality (level) {
        const size = SHADOW_SIZES[level] || SHADOW_SIZES.high;
        if (this.sunLight.shadow.mapSize.x === size) return;
        this.sunLight.shadow.mapSize.set(size, size);
        if (this.sunLight.shadow.map) {
            this.sunLight.shadow.map.dispose();
            this.sunLight.shadow.map = null;
        }
    }

    /** 开关阴影/雾之后材质需要重编译 */
    needsMaterialRefresh () {
        this.scene.traverse(child => {
            if (child.material) {
                const materials = Array.isArray(child.material) ? child.material : [child.material];
                materials.forEach(material => {
                    material.needsUpdate = true;
                });
            }
        });
    }

    /**
     * 角色级同步：按 id 复用 root，形状/模型/材质/姿态逐帧对齐。
     * @param {object} runtime VM 运行时
     * @param {object} scene runtime.sky3d
     * @returns {void}
     */
    syncTargets (runtime, scene) {
        const seen = new Set();
        const shadows = scene.shadows !== false;
        let visibleCount = 0;
        runtime.targets.forEach(target => {
            if (!target || target.isStage) return;
            // 只有内容层角色进 3D 场景。界面层角色属于 2D，给它建 3D 物体
            // 就会在天空盒里冒出一个没人认领的方块。
            if (spaceKeyOf(target, runtime) !== 'content') return;
            const state = target.sky3d || {};
            const scale = Math.max(0, num(state.scale, 100)) / 100 *
                Math.max(0, num(target.size, 100)) / 100;
            if (target.visible === false || scale <= 0) return;
            seen.add(target.id);

            let entry = this.objects.get(target.id);
            if (!entry) {
                entry = this.createEntry(target);
                this.objects.set(target.id, entry);
            }

            const shape = SHAPES.indexOf(state.shape) === -1 ? 'box' : state.shape;

            // 模型：优先 models[] 清单（认 modelId），再回落老的内嵌 sky3d.model。
            // 默认 GLB 与 shape 一一对应；积木改了 shape 但没换模型时，
            // 暂时退回程序化几何体，否则「设置形状」积木会看起来失效。
            let model = resolveModelEntry(target);
            if (model && model.source === 'builtin' && model.id !== `model-default-${shape}`) {
                model = null;
            }
            const modelKey = model ? `${model.type || model.id}:${model.name}:${String(model.data).length}` : '';
            if (entry.modelKey !== modelKey) {
                entry.modelKey = modelKey;
                this.applyModel(entry, model);
            }

            if (entry.shape !== shape) {
                entry.mesh.geometry = geometryFor(shape);
                entry.shape = shape;
            }

            const color = /^#[0-9a-f]{6}$/i.test(String(state.color || '')) ?
                state.color : TARGET_DEFAULTS.color;
            if (entry.material.color.getHexString() !== color.slice(1).toLowerCase()) {
                entry.material.color.set(color);
            }
            entry.material.metalness = clamp(num(state.metalness, TARGET_DEFAULTS.metalness), 0, 100) / 100;
            entry.material.roughness = clamp(num(state.roughness, TARGET_DEFAULTS.roughness), 0, 100) / 100;
            const opacity = clamp(num(state.opacity, TARGET_DEFAULTS.opacity), 0, 100) / 100;
            entry.material.opacity = opacity;
            entry.material.transparent = opacity < 1;
            entry.material.depthWrite = opacity >= 1;
            entry.material.wireframe = Boolean(state.wireframe);
            entry.material.side = shape === 'plane' ? THREE.DoubleSide : THREE.FrontSide;

            // 自发光：泛光只对亮的东西有反应，这两个一起用才有“霓虹”效果
            const emissive = clamp(num(state.emissive, TARGET_DEFAULTS.emissive), 0, 100) / 100;
            entry.material.emissive.set(color);
            entry.material.emissiveIntensity = emissive * 2.2;

            // 贴图：3D 贴图槽 / 造型素材（老项目兜底）/ 上传图片 / 方格 / 无
            const textureMode = state.texture || TARGET_DEFAULTS.texture;
            let map = null;
            if (textureMode === 'checker') map = getCheckerTexture();
            else if (textureMode === 'texture') {
                const entryTex = resolveTextureEntry(target);
                map = entryTex ? textureFromAsset(runtime, entryTex) : null;
            } else if (textureMode === 'costume') map = costumeTexture(target);
            else if (textureMode === 'image') map = imageTexture(state.textureImage);
            if (entry.map !== map) entry.map = map;

            // UV：每角色一份 texture clone。贴图对象本身是全局缓存（同一张图可能被
            // 多个角色共用），直接改它的 repeat/offset 会让所有角色一起动。
            const uvRepeat = clamp(num(state.uvRepeat, 1), 0.1, 20);
            const uvSpeedX = clamp(num(state.uvSpeedX, 0), -5, 5);
            const uvSpeedY = clamp(num(state.uvSpeedY, 0), -5, 5);
            if (!entry.uvScroll) entry.uvScroll = {x: 0, y: 0, last: 0, key: ''};
            const uvSpeedKey = `${uvSpeedX}|${uvSpeedY}`;
            if (entry.uvScroll.key !== uvSpeedKey) {
                entry.uvScroll = {x: 0, y: 0, last: performance.now(), key: uvSpeedKey};
            }
            if (uvSpeedX || uvSpeedY) {
                const now = performance.now();
                if (entry.uvScroll.last) {
                    // 低帧率设备（软件 WebGL 可能只有 3–9 FPS）也要按真实时间滚动，
                    // 否则每帧最多只算 0.1 秒，速度会明显变慢；页面切回来最多补 1 秒。
                    const delta = clamp((now - entry.uvScroll.last) / 1000, 0, 1);
                    entry.uvScroll.x = wrapUv(entry.uvScroll.x + (uvSpeedX * delta));
                    entry.uvScroll.y = wrapUv(entry.uvScroll.y + (uvSpeedY * delta));
                }
                entry.uvScroll.last = now;
            } else {
                entry.uvScroll.last = performance.now();
            }
            const uvX = wrapUv(num(state.uvOffsetX, 0) + entry.uvScroll.x);
            const uvY = wrapUv(num(state.uvOffsetY, 0) + entry.uvScroll.y);
            let uvMap = null;
            if (map) {
                // 图片是异步加载的：image 从 null 变成真正的图像后要重新 clone，
                // 否则克隆出来的纹理永远没有图。
                if (entry.uvMapSource !== map || entry.uvMapImage !== map.image) {
                    const previous = entry.uvMap;
                    entry.uvMapSource = map;
                    entry.uvMapImage = map.image;
                    entry.uvMap = map.clone();
                    entry.uvMap.needsUpdate = true;
                    if (previous) previous.dispose();
                }
                uvMap = entry.uvMap;
                uvMap.repeat.set(uvRepeat, uvRepeat);
                uvMap.offset.set(uvX, uvY);
            } else if (entry.uvMap) {
                // 贴图切回“无”时释放克隆纹理，避免来回切贴图累积 GPU 纹理。
                entry.uvMap.dispose();
                entry.uvMap = null;
                entry.uvMapSource = null;
                entry.uvMapImage = null;
            }
            if (entry.material.map !== uvMap) {
                entry.material.map = uvMap;
                entry.material.needsUpdate = true;
            }
            // 模型自带的材质也要跟着换贴图，否则导入的模型永远是原来的颜色
            entry.modelMeshes.forEach(mesh => {
                const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
                materials.forEach(material => {
                    if (!material || material.map === uvMap) return;
                    material.map = uvMap;
                    if (material.color) material.color.set(color);
                    material.needsUpdate = true;
                });
            });

            // 默认几何体现在是真正的 GLB 文件，自带的是白色 PBR 材质。
            // 颜色 / 金属度 / 粗糙度 / 透明度 / 线框仍然由角色状态控制，
            // 所以每帧把状态同步到模型网格上；只在参数变化时写，避免反复 needsUpdate。
            if (entry.builtinModel && entry.modelMeshes.length) {
                const builtinKey = [
                    color, entry.material.metalness, entry.material.roughness,
                    entry.material.opacity, entry.material.wireframe, entry.material.emissiveIntensity,
                    uvMap ? uvMap.uuid : 'none', uvRepeat, entry.loadedModelKey || '', entry.modelMeshes.length
                ].join('|');
                if (entry.builtinMaterialKey !== builtinKey) {
                    entry.builtinMaterialKey = builtinKey;
                    entry.modelMeshes.forEach(mesh => {
                        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
                        materials.forEach(material => {
                            if (!material) return;
                            material.color.set(color);
                            material.metalness = entry.material.metalness;
                            material.roughness = entry.material.roughness;
                            material.opacity = entry.material.opacity;
                            material.transparent = entry.material.transparent;
                            material.depthWrite = entry.material.depthWrite;
                            material.wireframe = entry.material.wireframe;
                            material.side = entry.material.side;
                            if (material.emissive) {
                                material.emissive.set(color);
                                material.emissiveIntensity = entry.material.emissiveIntensity;
                            }
                            if (material.map !== uvMap) material.map = uvMap;
                            material.needsUpdate = true;
                        });
                    });
                }
            }

            const root = entry.root;
            root.position.set(
                num(target.x, 0),
                num(target.y, 0),
                num(state.z, 0)
            );
            root.rotation.order = 'YXZ';
            // 2D 的「方向」当水平角用：这样 OE 里 rotation 就是 yaw 的项目，
            // 以及 Scratch 的「右转 / 面向 90 方向」在 3D 里都能转起来。
            const direction = num(target.direction, 90);
            root.rotation.set(
                num(state.pitch, 0) * DEG,
                (num(state.yaw, 0) + direction - 90) * DEG,
                num(state.roll, 0) * DEG
            );
            root.scale.setScalar(BASE_SIZE * scale);
            root.traverse(child => {
                if (child.isMesh) {
                    child.castShadow = shadows && opacity > 0.05;
                    child.receiveShadow = shadows;
                }
            });
            root.visible = true;

            // 贴地软阴影跟随物体，离地越高越淡
            const contact = entry.contact;
            const halfSize = BASE_SIZE * scale / 2;
            const lift = Math.max(0, (num(target.y, 0) - halfSize) - GROUND_Y);
            contact.position.set(num(target.x, 0), GROUND_Y + 0.5, num(state.z, 0));
            const contactSize = BASE_SIZE * scale * 1.5;
            contact.scale.set(contactSize, contactSize, 1);
            contact.material.opacity = 0.6 * clamp(1 - lift / 240, 0, 1) * opacity;
            contact.visible = contact.material.opacity > 0.02;

            visibleCount += 1;
        });

        // 删除已不存在的角色（被删除或隐藏）
        this.objects.forEach((entry, id) => {
            if (seen.has(id)) return;
            entry.root.visible = false;
            if (entry.contact) entry.contact.visible = false;
        });

        const editing = runtime.getEditingTarget ? runtime.getEditingTarget() : null;
        const selected = editing ? this.objects.get(editing.id) : null;
        if (selected && selected.root.visible) {
            this.selectionBox.box.setFromObject(selected.root).expandByScalar(2);
            this.selectionBox.visible = true;
            this.selectedRoot = selected.root;
        } else {
            this.selectionBox.visible = false;
            this.selectedRoot = null;
        }

        this.stats.objects = visibleCount;
    }

    /**
     * 建一个角色的场景节点：root 组 + 程序化网格 + 贴地阴影。
     * @param {object} target 角色
     * @returns {object} entry
     */
    createEntry (target) {
        const material = new THREE.MeshStandardMaterial({
            color: TARGET_DEFAULTS.color,
            metalness: 0.15,
            roughness: 0.55,
            envMapIntensity: 0.4
        });
        const mesh = new THREE.Mesh(geometryFor('box'), material);
        mesh.userData.targetId = target.id;
        const root = new THREE.Group();
        root.add(mesh);
        root.userData.targetId = target.id;
        this.scene.add(root);

        // 贴地的软阴影：方向光的影子会偏，补一块正下方的柔和投影，
        // 物体才真的“站”在地上而不是飘着。
        const contact = new THREE.Mesh(CONTACT_GEOMETRY, this.contactMaterial.clone());
        contact.rotation.x = -Math.PI / 2;
        contact.renderOrder = 1;
        this.scene.add(contact);

        return {
            root: root,
            mesh: mesh,
            material: material,
            shape: 'box',
            contact: contact,
            map: null,
            modelKey: '',
            modelMeshes: [],
            modelLoading: false
        };
    }

    /**
     * 载入 / 卸载导入模型。模型是异步解析的，加载完再替换占位网格。
     * @param {object} entry 场景节点
     * @param {object|null} model {type, name, data}
     * @returns {void}
     */
    applyModel (entry, model) {
        // 先清掉上一个模型
        entry.modelMeshes.forEach(mesh => {
            if (mesh.parent) mesh.parent.remove(mesh);
        });
        entry.modelMeshes = [];
        entry.builtinModel = Boolean(model && model.source === 'builtin');
        entry.builtinMaterialKey = null;
        entry.mesh.visible = !model;

        if (!model) {
            entry.root.traverse(child => {
                child.userData.targetId = entry.root.userData.targetId;
            });
            return;
        }

        const key = `${model.type}:${model.name}:${model.data.length}`;
        const attach = object => {
            const normalized = normalizeModel(object);
            normalized.userData.targetId = entry.root.userData.targetId;
            const holder = new THREE.Group();
            holder.userData.targetId = entry.root.userData.targetId;
            holder.add(normalized);
            entry.root.add(holder);
            entry.modelMeshes = [];
            holder.traverse(child => {
                child.userData.targetId = entry.root.userData.targetId;
                if (child.isMesh) entry.modelMeshes.push(child);
            });
            entry.builtinMaterialKey = null;
            entry.mesh.visible = false;
            entry.loadedModelKey = key;
            this.models[key] = holder;
            // 解析成功但没有网格：用户看到的是"模型导入成功，但舞台里什么都没出现"。
            // 这种情况必须报出来，否则只能靠猜。
            if (!entry.modelMeshes.length) {
                reportSkyError({
                    code: 'SKY-3D-0013',
                    error: new Error(skyT("模型「{p0}」解析成功，但不含任何可渲染网格", {p0: model.name})),
                    action: skyT("3D 模型加载"),
                    module: '3d',
                    dedupeKey: `no-mesh:${model.name}`,
                    once: true,
                    silent: true,
                    details: {model: model.name, type: model.type}
                });
            }
        };

        if (this.models[key]) {
            const cached = this.models[key].clone(true);
            cached.userData.targetId = entry.root.userData.targetId;
            entry.root.add(cached);
            entry.modelMeshes = [];
            cached.traverse(child => {
                child.userData.targetId = entry.root.userData.targetId;
                if (child.isMesh) entry.modelMeshes.push(child);
            });
            entry.mesh.visible = false;
            entry.loadedModelKey = key;
            entry.builtinMaterialKey = null;
            return;
        }

        entry.modelLoading = true;
        const done = object => {
            entry.modelLoading = false;
            attach(object);
        };
        const fail = error => {
            entry.modelLoading = false;
            // 加载失败就退回内置几何体，至少让用户知道自己选的是个坏文件
            entry.mesh.visible = true;
            const code = model.type === 'obj' ? 'SKY-3D-0011' :
                (model.type === 'stl' ? 'SKY-3D-0012' :
                    (model.type === 'fbx' ? 'SKY-3D-0071' : 'SKY-3D-0010'));
            reportSkyError({
                code,
                error: error instanceof Error ? error : new Error(String(error)),
                action: skyT("3D 模型加载"),
                module: '3d',
                dedupeKey: `model:${model.name}:${model.type}`,
                details: {model: model.name, type: model.type, bytes: model.data.length}
            });
            // eslint-disable-next-line no-console
            console.warn('[Sky3d] 模型载入失败', model.name, error);
        };

        try {
            if (model.type === 'obj') {
                const text = new TextDecoder('utf-8').decode(dataUriToBuffer(model.data));
                done(new OBJLoader().parse(text));
            } else if (model.type === 'stl') {
                const geometry = new STLLoader().parse(dataUriToBuffer(model.data));
                const mesh = new THREE.Mesh(
                    geometry,
                    new THREE.MeshStandardMaterial({color: '#c9d4e6', metalness: 0.2, roughness: 0.6})
                );
                done(mesh);
            } else if (model.type === 'fbx') {
                // FBX 既有二进制也有 ASCII，FBXLoader 两种都吃。
                // 外部贴图仍需要同目录资源；云盘单文件场景优先使用内嵌贴图的 FBX。
                done(new FBXLoader().parse(dataUriToBuffer(model.data), ''));
            } else {
                new GLTFLoader().parse(dataUriToBuffer(model.data), '', gltf => {
                    done(gltf.scene || gltf.scenes[0]);
                }, fail);
            }
        } catch (e) {
            fail(e);
        }
    }

    /**
     * 导出选中对象为指定格式。导入支持 glb / gltf / obj / stl / fbx，
     * 导出仍然只提供 glb / gltf / obj / stl（Three.js 没有 FBX 导出器）。
     * @param {string} targetId 角色 id
     * @param {'glb'|'gltf'|'obj'|'stl'} format 目标格式
     * @returns {Promise<ArrayBuffer|string|null>} 文件数据
     */
    exportModel (targetId, format) {
        const entry = this.objects.get(targetId);
        if (!entry) {
            reportSkyError({
                code: 'SKY-3D-0054',
                error: new Error('导出时找不到该角色的 3D 节点'),
                action: skyT("3D 模型导出"),
                module: '3d',
                dedupeKey: `export-empty:${targetId}`,
                details: {targetId, format}
            });
            return Promise.resolve(null);
        }
        const kind = format === 'gltf' || format === 'obj' || format === 'stl' ? format : 'glb';
        const failCode = kind === 'obj' ? 'SKY-3D-0052' : (kind === 'stl' ? 'SKY-3D-0053' : 'SKY-3D-0051');
        try {
            if (kind === 'obj') {
                // OBJExporter 只出几何 + 基础材质名，.mtl 不单独生成（与导入时一致）
                return Promise.resolve(new OBJExporter().parse(entry.root));
            }
            if (kind === 'stl') {
                // 二进制 STL，体积比 ASCII 小
                return Promise.resolve(new STLExporter().parse(entry.root, {binary: true}));
            }
            if (kind === 'gltf') {
                return new Promise(resolve => {
                    new GLTFExporter().parse(entry.root, result => {
                        if (!result) {
                            reportSkyError({
                                code: failCode,
                                error: new Error('glTF 导出结果为空'),
                                action: skyT("3D 模型导出"),
                                module: '3d',
                                dedupeKey: `export-empty:${targetId}`,
                                details: {targetId, format: kind}
                            });
                            resolve(null);
                            return;
                        }
                        resolve(typeof result === 'string' ? result : JSON.stringify(result));
                    }, error => {
                        reportSkyError({
                            code: failCode,
                            error: error instanceof Error ? error : new Error(String(error)),
                            action: skyT("3D 模型导出"),
                            module: '3d',
                            dedupeKey: `export-${kind}:${targetId}`,
                            details: {targetId, format: kind}
                        });
                        // eslint-disable-next-line no-console
                        console.warn('[Sky3d] glTF 导出失败', error);
                        resolve(null);
                    }, {binary: false, onlyVisible: false});
                });
            }
            return this.exportGLB(targetId);
        } catch (e) {
            reportSkyError({
                code: failCode,
                error: e instanceof Error ? e : new Error(String(e)),
                action: skyT("3D 模型导出"),
                module: '3d',
                dedupeKey: `export-${kind}:${targetId}`,
                details: {targetId, format: kind}
            });
            // eslint-disable-next-line no-console
            console.warn(skyT("[Sky3d] {p0} 导出失败", {p0: kind.toUpperCase()}), e);
            return Promise.resolve(null);
        }
    }

    /**
     * 导出选中对象为 GLB（二进制 glTF），画室用来把模型交给外部软件。
     * @param {string} targetId 角色 id
     * @returns {Promise<ArrayBuffer|null>} GLB 数据
     */
    exportGLB (targetId) {
        const entry = this.objects.get(targetId);
        if (!entry) {
            reportSkyError({
                code: 'SKY-3D-0054',
                error: new Error('导出时找不到该角色的 3D 节点'),
                action: skyT("3D 模型导出"),
                module: '3d',
                dedupeKey: `export-empty:${targetId}`,
                details: {targetId}
            });
            return Promise.resolve(null);
        }
        return new Promise(resolve => {
            try {
                const exporter = new GLTFExporter();
                exporter.parse(entry.root, result => {
                    if (!result) {
                        reportSkyError({
                            code: 'SKY-3D-0054',
                            error: new Error('GLB 导出结果为空'),
                            action: skyT("3D 模型导出"),
                            module: '3d',
                            dedupeKey: `export-empty:${targetId}`,
                            details: {targetId}
                        });
                    }
                    resolve(result);
                }, error => {
                    reportSkyError({
                        code: 'SKY-3D-0051',
                        error: error instanceof Error ? error : new Error(String(error)),
                        action: skyT("3D 模型导出"),
                        module: '3d',
                        dedupeKey: `export-glb:${targetId}`,
                        details: {targetId}
                    });
                    // eslint-disable-next-line no-console
                    console.warn('[Sky3d] GLB 导出失败', error);
                    resolve(null);
                }, {binary: true, onlyVisible: false});
            } catch (e) {
                reportSkyError({
                    code: 'SKY-3D-0051',
                    error: e instanceof Error ? e : new Error(String(e)),
                    action: skyT("3D 模型导出"),
                    module: '3d',
                    dedupeKey: `export-glb:${targetId}`
                });
                resolve(null);
            }
        });
    }

    /**
     * 动态光源：scene.lights 里的每个槽位对应一盏灯 + 一个可见的灯泡图标。
     * 主光（太阳）不在这里，它由 lightAzimuth / lightElevation 控制。
     * @param {object} scene runtime.sky3d
     * @returns {void}
     */
    syncLights (scene) {
        const list = Array.isArray(scene.lights) ? scene.lights.slice(0, MAX_LIGHTS) : [];
        while (this.lights.length > list.length) {
            this.removeLightAt(this.lights.length - 1);
        }
        const showIcons = scene.grid !== false;
        list.forEach((state, index) => {
            const type = state.type === 'spot' ? 'spot' : 'point';
            let item = this.lights[index];
            if (!item || item.type !== type) {
                this.removeLightAt(index);
                item = this.createLight(type);
                this.lights.splice(index, 0, item);
            }
            const x = num(state.x, 0);
            const y = num(state.y, 240);
            const z = num(state.z, 0);
            const color = /^#[0-9a-f]{6}$/i.test(String(state.color || '')) ? state.color : '#ffb066';
            const power = clamp(num(state.intensity, 60), 0, 100) / 100 * 3.2;

            item.light.position.set(x, y, z);
            item.light.color.set(color);
            item.light.intensity = power;
            if (type === 'spot' && item.light.target) {
                item.light.target.position.set(x, GROUND_Y, z);
                item.light.target.updateMatrixWorld();
            }

            item.icon.position.set(x, y, z);
            item.icon.scale.setScalar(Math.max(4, (this.cameraDistance || 520) * 0.016));
            item.icon.material.color.copy(item.light.color);
            item.icon.visible = showIcons;
        });
    }

    /**
     * 建一盏灯 + 它的场景图标（引擎里“灯在哪”必须看得见）。
     * @param {string} type point / spot
     * @returns {object} 灯与图标
     */
    createLight (type) {
        const light = type === 'spot' ?
            new THREE.SpotLight(0xffffff, 1, 1600, 0.62, 0.45, 2) :
            new THREE.PointLight(0xffffff, 1, 1400, 2);
        light.castShadow = false;
        const icon = new THREE.Mesh(
            new THREE.SphereGeometry(0.5, 16, 12),
            new THREE.MeshBasicMaterial({color: 0xffffff})
        );
        this.scene.add(light);
        this.scene.add(icon);
        if (light.target) this.scene.add(light.target);
        return {light: light, icon: icon, type: type};
    }

    /**
     * 移除指定槽位的灯。
     * @param {number} index 槽位
     * @returns {void}
     */
    removeLightAt (index) {
        const item = this.lights[index];
        if (!item) return;
        this.lights.splice(index, 1);
        this.scene.remove(item.light);
        this.scene.remove(item.icon);
        if (item.light.target) this.scene.remove(item.light.target);
        if (item.light.dispose) item.light.dispose();
        item.icon.geometry.dispose();
        item.icon.material.dispose();
    }

    /**
     * 相机：球坐标公转 + 可选跟随角色。
     * @param {object} scene runtime.sky3d
     * @param {object} runtime VM 运行时
     * @returns {void}
     */
    syncCamera (scene, runtime) {
        const cameraState = scene.camera || {};
        let focusX = num(cameraState.targetX, 0);
        let focusY = num(cameraState.targetY, 0);
        let focusZ = num(cameraState.targetZ, 0);

        if (cameraState.follow) {
            const target = runtime.targets.filter(item => item.id === cameraState.follow)[0];
            if (target) {
                focusX = num(target.x, 0);
                focusY = num(target.y, 0);
                focusZ = num(target.sky3d ? target.sky3d.z : 0, 0);
            }
        }

        const yaw = num(cameraState.yaw, CAMERA_DEFAULTS.yaw) * DEG;
        const pitch = clamp(num(cameraState.pitch, CAMERA_DEFAULTS.pitch), -89, 89) * DEG;
        const distance = Math.max(40, num(cameraState.distance, CAMERA_DEFAULTS.distance));
        this.cameraDistance = distance;
        this.camera.position.set(
            focusX + distance * Math.cos(pitch) * Math.sin(yaw),
            focusY + distance * Math.sin(pitch),
            focusZ + distance * Math.cos(pitch) * Math.cos(yaw)
        );
        this.camera.lookAt(focusX, focusY, focusZ);

        // 阴影相机跟着观察点走：同样的贴图分辨率能覆盖更小的范围，影子更锐
        const sunDirection = this.sunDirection || new THREE.Vector3(0.5, 0.8, 0.5);
        this.sunLight.position.set(
            focusX + sunDirection.x * 900,
            focusY + sunDirection.y * 900,
            focusZ + sunDirection.z * 900
        );
        this.sunLight.target.position.set(focusX, focusY - 40, focusZ);
        this.sunLight.target.updateMatrixWorld();
    }

    /**
     * 选中角色的变换手柄：位置跟物体走，尺寸随视距缩放保持屏幕恒定。
     * @returns {void}
     */
    syncGizmo () {
        const root = this.selectedRoot;
        if (!root || !this.gizmo) {
            if (this.gizmo) this.gizmo.visible = false;
            return;
        }
        this.gizmo.visible = true;
        this.gizmo.position.copy(root.position);
        this.gizmo.scale.setScalar(Math.max(40, (this.cameraDistance || 520) * 0.26));
    }

    /**
     * 按下时判断有没有点在变换手柄上。
     * @param {number} clientX 视口 x
     * @param {number} clientY 视口 y
     * @param {object} runtime VM 运行时
     * @returns {object|null} {axis, mode}
     */
    beginGizmo (clientX, clientY, runtime) {
        if (!this.selectedRoot || !this.gizmo || !this.gizmo.visible) return null;
        this.setPointer(clientX, clientY);
        this.raycaster.setFromCamera(this.pointer, this.camera);
        const active = this.gizmo.userData.modes[this.gizmoMode];
        if (!active) return null;
        const hits = this.raycaster.intersectObject(active, true);
        if (!hits.length) return null;
        const axis = hits[0].object.userData.gizmoAxis;
        if (!axis) return null;
        const target = runtime.targets.filter(item => item.id === this.selectedRoot.userData.targetId)[0];
        if (!target) return null;
        const state = target.sky3d || {};
        this.gizmoDrag = {
            axis: axis,
            mode: this.gizmoMode,
            target: target,
            startX: num(target.x, 0),
            startY: num(target.y, 0),
            startZ: num(state.z, 0),
            startYaw: num(state.yaw, 0) + num(target.direction, 90) - 90,
            startPitch: num(state.pitch, 0),
            startRoll: num(state.roll, 0),
            startScale: num(state.scale, 100),
            originX: clientX,
            originY: clientY
        };
        return {axis: axis, mode: this.gizmoMode};
    }

    /**
     * 拖拽手柄：按模式换算成世界位移 / 旋转角 / 缩放比，写回角色状态。
     * @param {number} clientX 视口 x
     * @param {number} clientY 视口 y
     * @returns {void}
     */
    dragGizmo (clientX, clientY) {
        const drag = this.gizmoDrag;
        if (!drag) return;
        if (drag.mode === 'rotate') return this.dragRotate(drag, clientX, clientY);

        const origin = new THREE.Vector3(drag.startX, drag.startY, drag.startZ);
        const axis = new THREE.Vector3(
            drag.axis === 'x' ? 1 : 0,
            drag.axis === 'y' ? 1 : 0,
            drag.axis === 'z' ? 1 : 0
        );
        const rect = this.canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const from = origin.clone().project(this.camera);
        const to = origin.clone().add(axis.clone().multiplyScalar(100))
            .project(this.camera);
        const screenX = (to.x - from.x) * rect.width / 2;
        const screenY = -(to.y - from.y) * rect.height / 2;
        const lengthSquared = screenX * screenX + screenY * screenY;
        if (lengthSquared < 4) return;
        const moved = ((clientX - drag.originX) * screenX + (clientY - drag.originY) * screenY) /
            lengthSquared * 100;

        if (drag.mode === 'scale') {
            const state = drag.target.sky3d;
            if (!state) return;
            state.scale = Math.max(2, Math.min(2000, drag.startScale * (1 + moved / 90)));
            return;
        }

        if (drag.axis === 'x') {
            drag.target.setXY(drag.startX + moved, drag.target.y);
        } else if (drag.axis === 'y') {
            drag.target.setXY(drag.target.x, drag.startY + moved);
        } else {
            if (!drag.target.sky3d) drag.target.sky3d = Object.assign({}, TARGET_DEFAULTS);
            drag.target.sky3d.z = drag.startZ + moved;
        }
    }

    /**
     * 旋转拖拽：把鼠标相对物体中心的屏幕向量夹角换算成绕轴的旋转角。
     * @param {object} drag 拖拽状态
     * @param {number} clientX 视口 x
     * @param {number} clientY 视口 y
     * @returns {void}
     */
    dragRotate (drag, clientX, clientY) {
        const rect = this.canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const center = new THREE.Vector3(drag.startX, drag.startY, drag.startZ).project(this.camera);
        const cx = rect.left + (center.x + 1) / 2 * rect.width;
        const cy = rect.top + (1 - center.y) / 2 * rect.height;
        const from = Math.atan2(drag.originY - cy, drag.originX - cx);
        const to = Math.atan2(clientY - cy, clientX - cx);
        let delta = (to - from) / DEG;
        if (delta > 180) delta -= 360;
        if (delta < -180) delta += 360;

        const state = drag.target.sky3d;
        if (!state) return;
        if (drag.axis === 'y') {
            // yaw 与 2D「方向」叠加，写回时要减掉方向，保证积木读到的是同一份值
            state.yaw = drag.startYaw + delta - (num(drag.target.direction, 90) - 90);
        } else if (drag.axis === 'x') {
            state.pitch = Math.max(-179, Math.min(179, drag.startPitch + delta));
        } else {
            state.roll = Math.max(-179, Math.min(179, drag.startRoll + delta));
        }
    }

    /** 松手结束手柄拖拽 */
    endGizmo () {
        this.gizmoDrag = null;
    }

    /**
     * 屏幕坐标 → 命中的角色 id（对整棵模型树做递归拾取）。
     * @param {number} clientX 视口 x
     * @param {number} clientY 视口 y
     * @returns {string|null} 角色 id
     */
    pick (clientX, clientY) {
        this.setPointer(clientX, clientY);
        this.raycaster.setFromCamera(this.pointer, this.camera);
        const roots = [];
        this.objects.forEach(entry => {
            if (entry.root.visible) roots.push(entry.root);
        });
        const hits = this.raycaster.intersectObjects(roots, true);
        for (let i = 0; i < hits.length; i++) {
            let node = hits[i].object;
            while (node) {
                if (node.userData && node.userData.targetId) return node.userData.targetId;
                node = node.parent;
            }
        }
        return null;
    }

    /**
     * 客户端坐标 → NDC
     * @param {number} clientX 视口 x
     * @param {number} clientY 视口 y
     * @returns {void}
     */
    setPointer (clientX, clientY) {
        const rect = this.canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) {
            this.pointer.set(0, 0);
            return;
        }
        this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
        this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    }

    /**
     * 拖拽旋转视角：直接写回 runtime.sky3d.camera，积木读到的就是同一份值。
     * @param {object} scene runtime.sky3d
     * @param {number} dx 水平位移（像素）
     * @param {number} dy 垂直位移（像素）
     * @returns {void}
     */
    orbit (scene, dx, dy) {
        if (!scene || !scene.camera) return;
        const cameraState = scene.camera;
        cameraState.yaw = ((num(cameraState.yaw, 0) - dx * 0.4 + 180) % 360 + 360) % 360 - 180;
        cameraState.pitch = clamp(num(cameraState.pitch, 0) + dy * 0.3, -89, 89);
    }

    /**
     * 平移视角焦点（右键 / Shift 拖拽）。
     * @param {object} scene runtime.sky3d
     * @param {number} dx 水平位移
     * @param {number} dy 垂直位移
     * @returns {void}
     */
    pan (scene, dx, dy) {
        if (!scene || !scene.camera) return;
        const cameraState = scene.camera;
        const distance = Math.max(40, num(cameraState.distance, CAMERA_DEFAULTS.distance));
        const perPixel = distance / 900;
        const yaw = num(cameraState.yaw, 0) * DEG;
        const rightX = Math.cos(yaw);
        const rightZ = -Math.sin(yaw);
        cameraState.follow = '';
        cameraState.targetX = num(cameraState.targetX, 0) - dx * perPixel * rightX;
        cameraState.targetY = num(cameraState.targetY, 0) + dy * perPixel;
        cameraState.targetZ = num(cameraState.targetZ, 0) - dx * perPixel * rightZ;
    }

    /**
     * 滚轮缩放。
     * @param {object} scene runtime.sky3d
     * @param {number} delta 滚轮增量
     * @returns {void}
     */
    zoom (scene, delta) {
        if (!scene || !scene.camera) return;
        const cameraState = scene.camera;
        const factor = 1 + clamp(delta, -160, 160) * 0.0016;
        cameraState.distance = clamp(num(cameraState.distance, 520) * factor, 60, 4000);
    }

    /**
     * 视图预设：透视 / 前 / 右 / 顶，等价于常规引擎的数字键视图切换。
     * @param {object} scene 3D 场景状态
     * @param {string} preset 预设名
     * @returns {void}
     */
    setView (scene, preset) {
        if (!scene) return;
        if (!scene.camera) scene.camera = {};
        const cameraState = scene.camera;
        const table = {
            front: {yaw: 0, pitch: 3, distance: 620},
            right: {yaw: 90, pitch: 3, distance: 620},
            top: {yaw: 0, pitch: 87, distance: 700},
            persp: {yaw: -35, pitch: 22, distance: 520}
        };
        const view = table[preset] || table.persp;
        cameraState.follow = '';
        cameraState.yaw = view.yaw;
        cameraState.pitch = view.pitch;
        cameraState.distance = view.distance;
    }

    /**
     * 聚焦选中物体：观察点钉在物体上，按物体大小拉近。
     * @param {object} scene 3D 场景状态
     * @param {object} target 选中的角色
     * @returns {void}
     */
    focusTarget (scene, target) {
        if (!scene || !target) return;
        if (!scene.camera) scene.camera = {};
        const cameraState = scene.camera;
        const scale = Math.max(0.3, num(target.sky3d && target.sky3d.scale, 100) / 100);
        cameraState.follow = target.id;
        cameraState.distance = clamp(420 * scale, 140, 2200);
    }

    /**
     * 判断某个角色在引擎里有没有对应的 3D 对象（界面层角色没有）。
     * @param {string} targetId 角色 id
     * @returns {boolean} 是否存在
     */
    hasObject (targetId) {
        return this.objects.has(targetId);
    }

    /**
     * 缩略图专用渲染器：必须独立，因为主画布是 alpha:false（不透明），
     * 直接拿它截图只会得到一块底色，角色列表里的图就没法透明叠在卡片上。
     * @param {number} size 边长
     * @returns {object} 渲染器
     */
    ensureThumbRenderer (size) {
        if (this.thumbRenderer && this.thumbRendererSize === size) return this.thumbRenderer;
        if (this.thumbRenderer) {
            this.thumbRenderer.dispose();
            this.thumbRenderer = null;
        }
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const renderer = new THREE.WebGLRenderer({
            canvas: canvas,
            alpha: true,
            antialias: true,
            // 截完立刻读像素，不保留缓冲会拿到空图
            preserveDrawingBuffer: true
        });
        renderer.setPixelRatio(1);
        renderer.setSize(size, size, false);
        renderer.outputEncoding = THREE.sRGBEncoding;
        renderer.setClearColor(0x000000, 0);
        this.thumbRenderer = renderer;
        this.thumbRendererSize = size;
        return renderer;
    }

    /**
     * 给单个角色拍一张缩略图。
     *
     * 相机方向固定（俯视 20°、偏航 -35°），所以同一个模型每次得到的图一致，
     * 不会因为用户在舞台里转到别的角度就变一张。场景是临时搭的：
     * 只放这个角色 + 三盏补齐光，天空盒、网格、地面、选中框都不进画面。
     * @param {object} target 角色
     * @param {number} [size] 边长（像素）
     * @returns {string|null} PNG 的 dataURL
     */
    captureTarget (target, size) {
        if (!target) return null;
        const failThumb = (code, message) => {
            target.thumbnailError = {code, message, at: Date.now()};
            reportSkyError({
                code,
                error: new Error(message),
                action: skyT("3D 缩略图"),
                module: '3d',
                dedupeKey: `thumb:${target.id}:${code}`,
                silent: true,
                details: {target: target.getName ? target.getName() : target.id}
            });
        };
        const entry = this.objects.get(target.id);
        if (!entry || !entry.root) {
            failThumb('SKY-3D-0030', skyT("3D 场景里还没有这个角色的节点"));
            return null;
        }
        // 模型还在异步解析：这时候拍出来一定是空包围盒，
        // 不是"失败"，是"还没准备好"，单独一个代码，允许短间隔重试。
        if (entry.modelLoading) {
            failThumb('SKY-3D-0031', skyT("模型仍在加载，等待下一轮"));
            return null;
        }
        const px = Math.max(64, Math.min(512, Math.round(size || 160)));
        const renderer = this.ensureThumbRenderer(px);
        const scene = new THREE.Scene();
        scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.05));
        const keyLight = new THREE.DirectionalLight(0xffffff, 1.15);
        keyLight.position.set(160, 260, 220);
        scene.add(keyLight);
        const fillLight = new THREE.DirectionalLight(0xffffff, 0.42);
        fillLight.position.set(-220, 120, -160);
        scene.add(fillLight);

        const parent = entry.root.parent;
        const wasVisible = entry.root.visible;
        entry.root.visible = true;
        scene.add(entry.root);
        let url = null;
        try {
            entry.root.updateMatrixWorld(true);
            const box = new THREE.Box3().setFromObject(entry.root);
            if (box.isEmpty()) {
                failThumb('SKY-3D-0032', skyT("模型包围盒为空，拍不到内容"));
            } else {
                const center = box.getCenter(new THREE.Vector3());
                const radius = Math.max(1, box.getBoundingSphere(new THREE.Sphere()).radius);
                const fov = 34;
                const distance = radius / Math.sin(fov * 0.5 * DEG) * 1.12;
                const yaw = -35 * DEG;
                const pitch = 20 * DEG;
                const direction = new THREE.Vector3(
                    Math.sin(yaw) * Math.cos(pitch),
                    Math.sin(pitch),
                    Math.cos(yaw) * Math.cos(pitch)
                );
                const camera = new THREE.PerspectiveCamera(
                    fov, 1, radius * 0.02, (distance + radius) * 6
                );
                camera.position.copy(center).addScaledVector(direction, distance);
                camera.lookAt(center);
                renderer.clear();
                renderer.render(scene, camera);
                url = renderer.domElement.toDataURL('image/png');
                if (!url) failThumb('SKY-3D-0032', skyT("缩略图渲染结果为空"));
            }
        } catch (e) {
            failThumb('SKY-3D-0030', skyT("缩略图渲染抛出异常：{p0}", {p0: e && e.message ? e.message : e}));
            url = null;
        } finally {
            entry.root.visible = wasVisible;
            if (parent) {
                parent.add(entry.root);
            } else {
                this.scene.add(entry.root);
            }
        }
        if (url) {
            // 拍成功就把上一次的失败标记清掉，否则卡片会一直显示"生成失败"
            if (target.thumbnailError) delete target.thumbnailError;
        }
        return url;
    }

    dispose () {
        if (this.thumbRenderer) {
            this.thumbRenderer.dispose();
            this.thumbRenderer = null;
            this.thumbRendererSize = 0;
        }
        this.objects.forEach(entry => {
            this.scene.remove(entry.root);
            entry.material.dispose();
            if (entry.contact) {
                this.scene.remove(entry.contact);
                entry.contact.material.dispose();
            }
        });
        this.objects.clear();
        this.lights.forEach(item => {
            this.scene.remove(item.light);
            this.scene.remove(item.icon);
            if (item.light.dispose) item.light.dispose();
            item.icon.geometry.dispose();
            item.icon.material.dispose();
        });
        this.lights = [];
        if (this.gizmo) {
            this.gizmo.traverse(child => {
                if (child.geometry) child.geometry.dispose();
                if (child.material) child.material.dispose();
            });
        }
        if (this.bloomPass && this.bloomPass.dispose) this.bloomPass.dispose();
        if (this.envTexture) this.envTexture.dispose();
        this.renderer.dispose();
    }
}
