/**
 * PointerDrive 模型缩略图。
 *
 * 云盘列表只拿到文件 URL 和扩展名，不能像 3D 舞台那样直接有 target.sky3d。
 * 这里用 Three.js 的 loader 离线解析模型，再用一个复用的离屏 WebGLRenderer
 * 拍成 PNG dataURL；失败返回 null，调用方继续显示立方体图标。
 *
 * 支持与导入一致的格式：GLB / glTF / OBJ / STL / FBX。GLB、OBJ、STL、FBX
 * 可以是单文件；带外部 .bin / 贴图的 .gltf 或 FBX 需要同目录资源，
 * 云盘单文件场景下会自然失败。
 */

import * as THREE from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {FBXLoader} from 'three/examples/jsm/loaders/FBXLoader.js';
import {OBJLoader} from 'three/examples/jsm/loaders/OBJLoader.js';
import {STLLoader} from 'three/examples/jsm/loaders/STLLoader.js';

const PREVIEW_SIZE = 160;
// 列表是自动触发的预览，不能因为用户滑到一个 100 MB 模型就悄悄下载整包；
// 超过这个阈值继续显示类型图标，等用户主动打开文件时再处理。
const MAX_PREVIEW_BYTES = 32 * 1024 * 1024;
const previewCache = new Map();
const MAX_CACHE = 24;

let renderer = null;
let scene = null;
let camera = null;
let queue = Promise.resolve();

const modelTypeOfName = name => {
    const match = /\.([a-z0-9]+)$/i.exec(String(name || ''));
    if (!match) return 'glb';
    const ext = match[1].toLowerCase();
    return ext === 'gltf' || ext === 'obj' || ext === 'stl' || ext === 'fbx' ? ext : 'glb';
};

/**
 * 模型统一缩到 1 单位大小、中心对齐，和舞台的 normalizeModel 同一口径。
 * @param {THREE.Object3D} object 模型根
 * @returns {THREE.Group} 包好归一化变换的组
 */
const normalize = object => {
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
        if (child.isMesh && child.material) {
            const materials = Array.isArray(child.material) ? child.material : [child.material];
            materials.forEach(material => {
                if (!material) return;
                material.side = THREE.DoubleSide;
                if ('envMapIntensity' in material) material.envMapIntensity = 0.8;
            });
        }
    });
    return wrapper;
};

const ensureRenderer = () => {
    if (renderer) return renderer;
    const canvas = document.createElement('canvas');
    renderer = new THREE.WebGLRenderer({
        canvas: canvas,
        alpha: true,
        antialias: true,
        preserveDrawingBuffer: true,
        powerPreference: 'low-power'
    });
    renderer.setPixelRatio(1);
    renderer.setSize(PREVIEW_SIZE, PREVIEW_SIZE, false);
    renderer.setClearColor(0x000000, 0);
    if ('outputColorSpace' in renderer) {
        renderer.outputColorSpace = THREE.SRGBColorSpace;
    } else if (THREE.sRGBEncoding) {
        renderer.outputEncoding = THREE.sRGBEncoding;
    }
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;

    scene = new THREE.Scene();
    scene.add(new THREE.AmbientLight(0xffffff, 2.1));
    const key = new THREE.DirectionalLight(0xffffff, 2.8);
    key.position.set(1.8, 3.2, 2.4);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xbfc9d8, 1.2);
    fill.position.set(-2.4, 1.4, -1.6);
    scene.add(fill);

    camera = new THREE.PerspectiveCamera(32, 1, 0.01, 10);
    camera.position.set(1.25, 0.95, 1.65);
    camera.lookAt(0, 0.05, 0);
    return renderer;
};

const disposeObject = object => {
    object.traverse(child => {
        if (!child.isMesh) return;
        if (child.geometry) child.geometry.dispose();
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        materials.forEach(material => {
            if (!material) return;
            Object.keys(material).forEach(key => {
                const value = material[key];
                if (value && value.isTexture) value.dispose();
            });
            material.dispose();
        });
    });
};

const parseModel = (buffer, type, text) => new Promise((resolve, reject) => {
    if (type === 'obj') {
        try {
            resolve(new OBJLoader().parse(text));
        } catch (error) {
            reject(error);
        }
        return;
    }
    if (type === 'stl') {
        try {
            const geometry = new STLLoader().parse(buffer);
            resolve(new THREE.Mesh(
                geometry,
                new THREE.MeshStandardMaterial({
                    color: '#b8c1ce',
                    metalness: 0.18,
                    roughness: 0.62
                })
            ));
        } catch (error) {
            reject(error);
        }
        return;
    }
    if (type === 'fbx') {
        try {
            resolve(new FBXLoader().parse(buffer, ''));
        } catch (error) {
            reject(error);
        }
        return;
    }
    const loader = new GLTFLoader();
    const payload = type === 'gltf' ? text : buffer;
    loader.parse(payload, '', gltf => resolve(gltf.scene || gltf.scenes[0]), reject);
});

/**
 * 生成模型预览。
 * @param {object} file 云盘文件信息（url / name / size）
 * @returns {Promise<string|null>} PNG dataURL；失败为 null
 */
const loadModelPreview = file => {
    if (!file || !file.url) return Promise.resolve(null);
    if (Number(file.size) > MAX_PREVIEW_BYTES) return Promise.resolve(null);
    const name = String((file && file.name) || '');
    const type = modelTypeOfName(name);
    const cacheKey = `${file.key || file.url}|${name}|${Number(file.size) || 0}`;
    if (previewCache.has(cacheKey)) return Promise.resolve(previewCache.get(cacheKey));

    const job = async () => {
        try {
            const response = await fetch(file.url);
            if (!response.ok) throw new Error(`模型下载失败：${response.status}`);
            const buffer = await response.arrayBuffer();
            const text = type === 'obj' || type === 'gltf' ? new TextDecoder('utf-8').decode(buffer) : '';
            const object = await parseModel(buffer, type, text);
            if (!object) throw new Error('模型没有可渲染节点');
            ensureRenderer();
            const normalized = normalize(object);
            normalized.rotation.y = 0.38;
            scene.add(normalized);
            renderer.render(scene, camera);
            const dataUrl = renderer.domElement.toDataURL('image/png');
            scene.remove(normalized);
            disposeObject(normalized);
            if (previewCache.size >= MAX_CACHE) {
                const oldest = previewCache.keys().next().value;
                previewCache.delete(oldest);
            }
            previewCache.set(cacheKey, dataUrl);
            return dataUrl;
        } catch (error) {
            // 坏模型 / 不完整 glTF / WebGL 不可用都只是没有预览，不影响列表
            return null;
        }
    };

    const promise = queue.then(job, job);
    queue = promise.catch(() => null);
    return promise;
};

export {loadModelPreview, modelTypeOfName, PREVIEW_SIZE};
