import PropTypes from 'prop-types';
import React from 'react';
import VM from 'scratch-vm';

import Sky3dEngine from './sky3d-engine';
import styles from './sky-3d-paint.css';
import {captureCurrentModelThumbnail, markThumbnailDirty} from '../../lib/sky-3d-thumbnails';
import {
    makeDefaultModelEntry,
    makeDefaultTextureEntry
} from '../../lib/project-formats/default-3d-assets';
import {t as skyT} from '../../Theme/sky-editor/lib/i18n.js';

/**
 * 3D 画室：3D 项目里替换 2D 画笔的建模工作台。
 *
 * 左边是工具（变换模式 / 添加物体 / 导入模型 / 导出 GLB），
 * 中间是 WebGL 视口（轨道相机 + 变换轴），右边是对象、材质、灯光、环境四个面板。
 *
 * 所有修改都直接写回 vm.runtime.sky3d 与 target.sky3d，
 * 因此画室里摆好的场景，积木读到的就是同一份数据。
 */

const SHAPE_OPTIONS = [
    {value: 'box', label: '立方体'},
    {value: 'sphere', label: '球体'},
    {value: 'cylinder', label: '圆柱'},
    {value: 'cone', label: '圆锥'},
    {value: 'torus', label: '圆环'},
    {value: 'plane', label: '平板'},
    {value: 'pyramid', label: '四棱锥'},
    {value: 'capsule', label: '胶囊'}
];

const GIZMO_OPTIONS = [
    {value: 'move', label: '移动', key: 'W'},
    {value: 'rotate', label: '旋转', key: 'E'},
    {value: 'scale', label: '缩放', key: 'R'}
];

const MODEL_TYPES = {
    glb: 'gltf',
    gltf: 'gltf',
    obj: 'obj',
    stl: 'stl',
    fbx: 'fbx'
};

// 基础形状按钮/形状下拉在默认资产模式下要同步替换成对应的内置 GLB，
// 否则角色身上会一直挂着旧形状的模型，按钮看起来“没反应”。
const useBuiltinShape = (target, shape) => {
    if (!target || !shape) return false;
    const state = target.sky3d || {};
    const models = Array.isArray(target.models) ? target.models : [];
    const current = models.find(model => model && model.id === state.modelId) || models[0];
    if (!current || current.source !== 'builtin') return false;
    const next = makeDefaultModelEntry(shape);
    target.models = models.map(model => (model === current ? next : model));
    state.modelId = next.id;
    state.shape = shape;
    // 默认贴图和默认模型成对出现；已经换过用户贴图的不要覆盖。
    if (!Array.isArray(target.textures) || !target.textures.length) {
        const texture = makeDefaultTextureEntry();
        target.textures = [texture];
        state.texture = 'texture';
        state.textureId = texture.id;
    }
    markThumbnailDirty(target);
    return true;
};

const readAsDataUri = file => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
});

const readAsArrayBuffer = file => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsArrayBuffer(file);
});

const IMAGE_FORMATS = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    gif: 'image/gif',
    bmp: 'image/bmp'
};

const texturePreviewCache = new Map();
const textureContentType = (format, fallback) => (
    IMAGE_FORMATS[String(format || '').toLowerCase()] || fallback || 'image/png'
);

/**
 * 字节数 → 人类可读（贴图清单里的体积标注）。
 * @param {number} bytes 字节数
 * @returns {string} 例如 "12.3 KB"；无效值返回空串
 */
const formatBytes = bytes => {
    const size = Number(bytes);
    if (!size || size < 0) return '';
    if (size < 1024) return `${size} B`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
    return `${(size / 1024 / 1024).toFixed(2)} MB`;
};

const downloadBuffer = (buffer, fileName, mimeType) => {
    const blob = new Blob([buffer], {type: mimeType || 'model/gltf-binary'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
};

const downloadText = (text, fileName, mimeType) => {
    const blob = new Blob([text], {type: mimeType || 'text/plain'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
};

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

class Sky3dPaint extends React.Component {
    constructor (props) {
        super(props);
        this.state = {
            gizmoMode: 'move',
            tab: 'object',
            stats: {fps: 0, triangles: 0, calls: 0},
            objects: [],
            lights: 0,
            exportFormat: 'glb',
            message: '',
            renamingModelId: '',
            renameDraft: ''
        };
        this.setCanvas = this.setCanvas.bind(this);
        this.setLayer = this.setLayer.bind(this);
        this.setFileInput = this.setFileInput.bind(this);
        this.setTextureInput = this.setTextureInput.bind(this);
        // 这两个是直接挂在按钮上的 onClick；不绑定 this 时 React 会以 undefined 调用，
        // 读取 this.fileInput / this.textureInput 会直接抛 TypeError 并被崩溃页接住。
        this.handleImportClick = this.handleImportClick.bind(this);
        this.handleTextureUploadClick = this.handleTextureUploadClick.bind(this);
        this.handlePointerDown = this.handlePointerDown.bind(this);
        this.handlePointerMove = this.handlePointerMove.bind(this);
        this.handlePointerUp = this.handlePointerUp.bind(this);
        this.handleWheel = this.handleWheel.bind(this);
        this.handleContextMenu = this.handleContextMenu.bind(this);
        this.handleKeyDown = this.handleKeyDown.bind(this);
        this.handleGizmoMode = this.handleGizmoMode.bind(this);
        this.handleTab = this.handleTab.bind(this);
        this.handleAddShape = this.handleAddShape.bind(this);
        this.handleDuplicate = this.handleDuplicate.bind(this);
        this.handleDelete = this.handleDelete.bind(this);
        this.handleSelectObject = this.handleSelectObject.bind(this);
        this.handleTransform = this.handleTransform.bind(this);
        this.handleMaterialColor = this.handleMaterialColor.bind(this);
        this.handleMaterialRange = this.handleMaterialRange.bind(this);
        this.handleMaterialToggle = this.handleMaterialToggle.bind(this);
        this.handleTextureMode = this.handleTextureMode.bind(this);
        this.handleTextureUpload = this.handleTextureUpload.bind(this);
        this.handleTextureSelect = this.handleTextureSelect.bind(this);
        this.handleClearTexture = this.handleClearTexture.bind(this);
        this.handleTextureDragStart = this.handleTextureDragStart.bind(this);
        this.handleTextureDragOver = this.handleTextureDragOver.bind(this);
        this.handleTextureDrop = this.handleTextureDrop.bind(this);
        this.handleTextureDragEnd = this.handleTextureDragEnd.bind(this);
        this.handleModelUpload = this.handleModelUpload.bind(this);
        this.handleClearModel = this.handleClearModel.bind(this);
        this.handleModelSelect = this.handleModelSelect.bind(this);
        this.handleModelDelete = this.handleModelDelete.bind(this);
        this.handleModelRenameStart = this.handleModelRenameStart.bind(this);
        this.handleModelRenameChange = this.handleModelRenameChange.bind(this);
        this.handleModelRenameCommit = this.handleModelRenameCommit.bind(this);
        this.handleModelRenameKeyDown = this.handleModelRenameKeyDown.bind(this);
        this.handleModelRenameClick = this.handleModelRenameClick.bind(this);
        this.handleExport = this.handleExport.bind(this);
        this.handleExportFormat = this.handleExportFormat.bind(this);
        this.handleAddLight = this.handleAddLight.bind(this);
        this.handleRemoveLight = this.handleRemoveLight.bind(this);
        this.handleLightChange = this.handleLightChange.bind(this);
        this.handleWorldChange = this.handleWorldChange.bind(this);
        this.handleWorldRange = this.handleWorldRange.bind(this);
        this.handleResetCamera = this.handleResetCamera.bind(this);
        this.handleViewPreset = this.handleViewPreset.bind(this);
        this.handleFocusSelected = this.handleFocusSelected.bind(this);
        this.applyFocusRequest = this.applyFocusRequest.bind(this);
    }

    componentDidMount () {
        this.mounted = true;
        this.lastUiAt = 0;
        window.addEventListener('keydown', this.handleKeyDown);
        this.applyFocusRequest(null);
        this.loop();
    }

    componentDidUpdate (prevProps) {
        this.applyFocusRequest(prevProps.focusRequest);
    }

    componentWillUnmount () {
        this.mounted = false;
        window.removeEventListener('keydown', this.handleKeyDown);
        if (this.rafId) cancelAnimationFrame(this.rafId);
        if (this.resizeObserver) this.resizeObserver.disconnect();
        if (this.engine) {
            try {
                this.engine.dispose();
            } catch (e) {
                // 卸载清理失败不影响页面
            }
            this.engine = null;
        }
    }

    // 文件管理「编辑模型 / 编辑贴图」：选中对应资产，并切到对象 / 材质页。
    applyFocusRequest (previousRequest) {
        const request = this.props.focusRequest;
        if (!request || !request.token) return;
        if (previousRequest && previousRequest.token === request.token) return;
        const target = this.getTarget();
        if (!target || (request.targetId && target.id !== request.targetId)) return;
        const state = this.targetState();
        if (!state) return;

        if (request.assetType === 'model') {
            const models = Array.isArray(target.models) ? target.models : [];
            const model = Number.isInteger(request.modelIndex) ?
                models[request.modelIndex] :
                models.find(item => item && item.id === state.modelId);
            if (!model) return;
            state.modelId = model.id;
            state.model = null;
            this.setState({tab: 'object'});
        } else if (request.assetType === 'texture') {
            const textures = Array.isArray(target.textures) ? target.textures : [];
            const texture = Number.isInteger(request.textureIndex) ?
                textures[request.textureIndex] :
                textures.find(item => item && item.id === state.textureId);
            if (!texture) return;
            state.textureId = texture.id;
            state.texture = 'texture';
            this.setState({tab: 'material'});
        } else {
            return;
        }
        this.markChanged();
        this.forceUpdate();
    }

    setCanvas (node) {
        this.canvas = node;
        if (!node) return;
        node.addEventListener('wheel', this.handleWheel, {passive: false});
        if (this.wheelTarget && this.wheelTarget !== node) {
            this.wheelTarget.removeEventListener('wheel', this.handleWheel, {passive: false});
        }
        this.wheelTarget = node;
    }

    setLayer (node) {
        this.layer = node;
    }

    setFileInput (node) {
        this.fileInput = node;
    }

    setTextureInput (node) {
        this.textureInput = node;
    }

    getScene () {
        const vm = this.props.vm;
        return vm && vm.runtime ? vm.runtime.sky3d : null;
    }

    getTarget () {
        const vm = this.props.vm;
        return vm ? vm.editingTarget : null;
    }

    /** 3D 状态写回后，让项目进入“已修改”状态，保存时才不会丢 */
    markChanged () {
        const runtime = this.props.vm && this.props.vm.runtime;
        if (runtime && runtime.emitProjectChanged) runtime.emitProjectChanged();
    }

    targetState () {
        const target = this.getTarget();
        if (!target) return null;
        if (!target.sky3d) target.sky3d = {};
        return target.sky3d;
    }

    currentModel (state, target) {
        const owner = target || this.getTarget();
        const list = owner && Array.isArray(owner.models) ? owner.models : [];
        if (!list.length) return null;
        const id = state && state.modelId;
        return (id ? list.filter(item => item && item.id === id)[0] : null) || list[0];
    }

    currentTexture (state, target) {
        const owner = target || this.getTarget();
        const list = owner && Array.isArray(owner.textures) ? owner.textures : [];
        if (!list.length) return null;
        const id = state && state.textureId;
        return (id ? list.filter(item => item && item.id === id)[0] : null) || list[0];
    }

    handleTextureSelect (idOrEvent) {
        const target = this.getTarget();
        const state = this.targetState();
        const list = target && Array.isArray(target.textures) ? target.textures : [];
        const id = idOrEvent && idOrEvent.currentTarget ?
            idOrEvent.currentTarget.getAttribute('data-texture-id') :
            idOrEvent;
        if (!state || !id || !list.some(item => item && item.id === id)) return;
        state.textureId = id;
        state.texture = 'texture';
        this.markChanged();
        this.forceUpdate();
    }

    handleClearTexture (idOrEvent) {
        const target = this.getTarget();
        const state = this.targetState();
        if (!target || !state) return;
        const list = Array.isArray(target.textures) ? target.textures : [];
        if (!list.length) return;
        const id = idOrEvent && idOrEvent.currentTarget ?
            idOrEvent.currentTarget.getAttribute('data-texture-id') :
            idOrEvent;
        const removeId = id || state.textureId;
        const remaining = list.filter(item => item && item.id !== removeId);
        target.textures = remaining;
        if (!remaining.length) {
            state.textureId = null;
            if (state.texture === 'texture') state.texture = 'none';
        } else if (state.textureId === removeId || !state.textureId) {
            state.textureId = remaining[0].id;
        }
        this.markChanged();
        this.forceUpdate();
    }

    /**
     * 贴图清单拖拽排序：抓住一行拖到另一行前面/后面，直接改 target.textures 顺序。
     * 当前选中的贴图按 id 记住，重排后不会跳成别的贴图。
     * @param {DragEvent} e 拖拽开始事件
     */
    handleTextureDragStart (e) {
        const id = e.currentTarget.getAttribute('data-texture-id');
        if (!id) return;
        this.dragTextureId = id;
        if (e.dataTransfer) {
            e.dataTransfer.effectAllowed = 'move';
            try {
                e.dataTransfer.setData('text/plain', id);
            } catch (err) {
                // 某些浏览器在只读 DataTransfer 上会抛错，排序不依赖它
            }
        }
        this.forceUpdate();
    }

    handleTextureDragOver (e) {
        if (!this.dragTextureId) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    }

    handleTextureDrop (e) {
        e.preventDefault();
        const dragId = this.dragTextureId;
        const dropId = e.currentTarget.getAttribute('data-texture-id');
        this.dragTextureId = null;
        const target = this.getTarget();
        const state = this.targetState();
        if (!target || !state || !dragId || !dropId || dragId === dropId) {
            this.forceUpdate();
            return;
        }
        const list = Array.isArray(target.textures) ? target.textures.slice() : [];
        const from = list.findIndex(item => item && item.id === dragId);
        const to = list.findIndex(item => item && item.id === dropId);
        if (from === -1 || to === -1) {
            this.forceUpdate();
            return;
        }
        const moved = list.splice(from, 1)[0];
        list.splice(to, 0, moved);
        target.textures = list;
        this.markChanged();
        this.forceUpdate();
    }

    handleTextureDragEnd () {
        this.dragTextureId = null;
        this.forceUpdate();
    }

    /**
     * 贴图字节数：优先读 storage 里的原始数据，老的内嵌 data URI 按 base64 长度估算。
     * 只用于清单标注，取不到返回 0（不显示大字）。
     * @param {object} texture 贴图条目
     * @returns {number} 字节数
     */
    textureBytes (texture) {
        if (!texture) return 0;
        if (typeof texture.data === 'string' && texture.data.indexOf('data:') === 0) {
            const comma = texture.data.indexOf(',');
            const body = comma === -1 ? '' : texture.data.substring(comma + 1);
            return Math.floor(body.length * 3 / 4);
        }
        const assetId = texture.assetId || String(texture.md5ext || '').replace(/\.[^.]+$/, '');
        if (!assetId) return 0;
        const vm = this.props.vm;
        const storage = vm && vm.runtime && vm.runtime.storage;
        const asset = storage && typeof storage.get === 'function' ? storage.get(assetId) : null;
        const data = asset && asset.data;
        if (!data) return 0;
        if (typeof data.byteLength === 'number') return data.byteLength;
        if (typeof data.length === 'number') return data.length;
        return 0;
    }

    texturePreview (texture) {
        if (!texture) return null;
        if (texture.data) return texture.data; // 老的内嵌 data URI
        const assetId = texture.assetId || String(texture.md5ext || '').replace(/\.[^.]+$/, '');
        if (!assetId) return null;
        const cacheKey = `${assetId}:${texture.contentType || ''}`;
        if (texturePreviewCache.has(cacheKey)) return texturePreviewCache.get(cacheKey);
        const vm = this.props.vm;
        const storage = vm && vm.runtime && vm.runtime.storage;
        const asset = storage && typeof storage.get === 'function' ? storage.get(assetId) : null;
        let uri = null;
        try {
            uri = asset && asset.encodeDataURI ? asset.encodeDataURI(texture.contentType || null) : null;
        } catch (e) {
            uri = null;
        }
        if (uri) texturePreviewCache.set(cacheKey, uri);
        return uri;
    }

    createEngine () {
        if (this.engine || !this.canvas) return;
        try {
            this.engine = new Sky3dEngine(this.canvas);
            this.engine.setGizmoMode(this.state.gizmoMode);
            if (window.__SKY3D_DEBUG) window.__sky3dEngine = this.engine;
            this.resizeEngine();
            if (this.layer && typeof ResizeObserver !== 'undefined') {
                this.resizeObserver = new ResizeObserver(() => this.resizeEngine());
                this.resizeObserver.observe(this.layer);
            }
        } catch (e) {
            this.engine = null;
            this.setState({message: skyT("当前设备无法创建 WebGL 上下文")});
            // eslint-disable-next-line no-console
            console.warn('[Sky3d] 画室 WebGL 初始化失败', e);
        }
    }

    resizeEngine () {
        if (!this.engine || !this.canvas) return;
        const width = this.canvas.clientWidth;
        const height = this.canvas.clientHeight;
        if (!width || !height) return;
        this.engine.setSize(width, height, window.devicePixelRatio || 1);
    }

    loop () {
        if (!this.mounted) return;
        this.rafId = requestAnimationFrame(this.loop.bind(this));
        const vm = this.props.vm;
        if (!vm || !vm.runtime || !vm.runtime.sky3d) return;
        this.createEngine();
        if (!this.engine) return;
        this.resizeEngine();
        try {
            this.engine.render(vm.runtime);
        } catch (e) {
            // eslint-disable-next-line no-console
            console.warn('[Sky3d] 画室渲染失败', e);
        }
        const now = Date.now();
        if (now - this.lastUiAt > 240) {
            this.lastUiAt = now;
            this.updateUi();
        }
    }

    updateUi () {
        const vm = this.props.vm;
        if (!vm || !vm.runtime) return;
        const scene = vm.runtime.sky3d;
        if (!scene) return;
        const editing = vm.runtime.getEditingTarget ? vm.runtime.getEditingTarget() : null;
        const objects = [];
        vm.runtime.targets.forEach(target => {
            if (!target || target.isStage || target.visible === false) return;
            objects.push({
                id: target.id,
                name: target.getName ? target.getName() : skyT("角色"),
                active: Boolean(editing && editing.id === target.id)
            });
        });
        const stats = this.engine ? this.engine.stats : {fps: 0, triangles: 0, calls: 0};
        this.setState({
            objects: objects,
            lights: Array.isArray(scene.lights) ? scene.lights.length : 0,
            stats: {
                fps: Math.round(stats.fps),
                triangles: stats.triangles,
                calls: stats.calls
            }
        });
    }

    /* ---------- 视口交互 ---------- */

    handlePointerDown (e) {
        const scene = this.getScene();
        if (!scene) return;
        let gizmo = null;
        if (e.button === 0 && !e.shiftKey && this.engine) {
            gizmo = this.engine.beginGizmo(e.clientX, e.clientY, this.props.vm.runtime);
        }
        const pan = !gizmo && (e.button === 1 || e.button === 2 || e.shiftKey);
        this.drag = {
            x: e.clientX,
            y: e.clientY,
            pan: pan,
            gizmo: Boolean(gizmo),
            moved: false
        };
        if (e.target.setPointerCapture) {
            try {
                e.target.setPointerCapture(e.pointerId);
            } catch (err) {
                // 浏览器不支持时忽略
            }
        }
        e.preventDefault();
    }

    handlePointerMove (e) {
        if (!this.drag) return;
        const scene = this.getScene();
        if (!scene || !this.engine) return;
        const dx = e.clientX - this.drag.x;
        const dy = e.clientY - this.drag.y;
        if (Math.abs(dx) + Math.abs(dy) < 1) return;
        this.drag.x = e.clientX;
        this.drag.y = e.clientY;
        this.drag.moved = true;
        if (this.drag.gizmo) {
            this.engine.dragGizmo(e.clientX, e.clientY);
            this.markChanged();
        } else if (this.drag.pan) {
            this.engine.pan(scene, dx, dy);
        } else {
            this.engine.orbit(scene, dx, dy);
        }
    }

    handlePointerUp (e) {
        const drag = this.drag;
        this.drag = null;
        if (this.engine) this.engine.endGizmo();
        if (!drag || drag.moved || drag.pan) return;
        if (e.button !== 0 || !this.engine) return;
        const targetId = this.engine.pick(e.clientX, e.clientY);
        if (targetId && this.props.vm.setEditingTarget) {
            this.props.vm.setEditingTarget(targetId);
        }
    }

    handleWheel (e) {
        const scene = this.getScene();
        if (!scene || !this.engine) return;
        e.preventDefault();
        this.engine.zoom(scene, e.deltaY);
    }

    handleContextMenu (e) {
        e.preventDefault();
    }

    handleKeyDown (e) {
        const tag = (e.target && e.target.tagName) || '';
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        const key = String(e.key || '').toLowerCase();
        if (key === 'w') this.setGizmoMode('move');
        else if (key === 'e') this.setGizmoMode('rotate');
        else if (key === 'r') this.setGizmoMode('scale');
        else if (key === 'f') this.handleFocusSelected();
        else if (key === 'delete' || key === 'backspace') this.handleDelete();
    }

    setGizmoMode (mode) {
        this.setState({gizmoMode: mode});
        if (this.engine) this.engine.setGizmoMode(mode);
    }

    handleGizmoMode (e) {
        this.setGizmoMode(e.currentTarget.getAttribute('data-mode'));
    }

    handleTab (e) {
        this.setState({tab: e.currentTarget.getAttribute('data-tab')});
    }

    /* ---------- 物体操作 ---------- */

    handleSelectObject (e) {
        const id = e.currentTarget.getAttribute('data-id');
        if (id && this.props.vm.setEditingTarget) this.props.vm.setEditingTarget(id);
    }

    handleAddShape (e) {
        const shape = e.currentTarget.getAttribute('data-shape');
        const vm = this.props.vm;
        const editing = vm.editingTarget;
        if (!editing) return;
        if (editing.isStage) {
            this.toast(skyT("先在右侧选一个物体，再添加"));
            return;
        }
        const before = new Set(vm.runtime.targets.map(target => target.id));

        // 复制出来的新角色要等 VM 真正加进 runtime 才能改它的 3D 属性，
        // 所以这里轮询等目标出现，而不是赌一个固定的超时。
        const applyToCreated = tries => {
            const created = vm.runtime.targets.filter(target => !before.has(target.id))[0];
            if (!created) {
                if (tries > 0) setTimeout(() => applyToCreated(tries - 1), 120);
                else this.toast(skyT("复制角色失败，请重试"));
                return;
            }
            const defaultModel = makeDefaultModelEntry(shape);
            const defaultTexture = makeDefaultTextureEntry();
            created.models = [defaultModel];
            created.textures = [defaultTexture];
            created.modelThumbnails = {};
            created.thumbnail = '';
            created.sky3d = Object.assign({}, created.sky3d || {}, {
                shape: shape,
                model: null,
                modelId: defaultModel.id,
                texture: 'texture',
                textureId: defaultTexture.id,
                scale: 100,
                metalness: 20,
                roughness: 45
            });
            markThumbnailDirty(created);
            if (created.setXY) created.setXY(60, -148);
            if (vm.setEditingTarget) vm.setEditingTarget(created.id);
            this.markChanged();
        };

        try {
            const result = vm.duplicateSprite(editing.id);
            if (result && typeof result.then === 'function') {
                result.then(() => applyToCreated(20)).catch(error => {
                    this.toast(skyT("复制角色失败：{p0}", {p0: error && error.message ? error.message : error}));
                });
            } else {
                applyToCreated(20);
            }
        } catch (error) {
            this.toast(skyT("复制角色失败：{p0}", {p0: error && error.message ? error.message : error}));
        }
    }

    handleDuplicate () {
        const vm = this.props.vm;
        if (!vm.editingTarget) return;
        try {
            vm.duplicateSprite(vm.editingTarget.id);
            this.markChanged();
        } catch (error) {
            this.toast(skyT("复制失败：{p0}", {p0: error && error.message ? error.message : error}));
        }
    }

    toast (text) {
        this.setState({message: text});
        setTimeout(() => this.setState({message: ''}), 2600);
    }

    handleDelete () {
        const vm = this.props.vm;
        if (!vm.editingTarget) return;
        const sprites = vm.runtime.targets.filter(target => !target.isStage);
        if (sprites.length <= 1) {
            this.setState({message: skyT("至少保留一个物体")});
            setTimeout(() => this.setState({message: ''}), 2000);
            return;
        }
        vm.deleteSprite(vm.editingTarget.id);
        this.markChanged();
    }

    /* ---------- 属性面板 ---------- */

    handleTransform (e) {
        const field = e.currentTarget.getAttribute('data-field');
        const target = this.getTarget();
        if (!target) return;
        const state = this.targetState();
        const value = Number(e.currentTarget.value);
        if (!isFinite(value)) return;
        if (field === 'x') target.setXY(value, target.y);
        else if (field === 'y') target.setXY(target.x, value);
        else if (field === 'z') state.z = value;
        else if (field === 'yaw') state.yaw = value;
        else if (field === 'pitch') state.pitch = value;
        else if (field === 'roll') state.roll = value;
        else if (field === 'scale') state.scale = clamp(value, 2, 2000);
        this.markChanged();
        this.forceUpdate();
    }

    handleMaterialColor (e) {
        const field = e.currentTarget.getAttribute('data-field');
        const state = this.targetState();
        if (!state) return;
        if (field === 'color') state.color = e.currentTarget.value;
        if (field === 'shape') {
            const shape = e.currentTarget.value;
            state.shape = shape;
            // 默认模型角色改形状时，连带换成对应的内置 GLB；用户导入的模型不动。
            useBuiltinShape(this.getTarget(), shape);
        }
        this.markChanged();
        this.forceUpdate();
    }

    handleMaterialRange (e) {
        const field = e.currentTarget.getAttribute('data-field');
        const state = this.targetState();
        if (!state) return;
        state[field] = Number(e.currentTarget.value);
        this.markChanged();
        this.forceUpdate();
    }

    handleMaterialToggle (e) {
        const field = e.currentTarget.getAttribute('data-field');
        const state = this.targetState();
        if (!state) return;
        state[field] = e.currentTarget.checked;
        this.markChanged();
        this.forceUpdate();
    }

    handleTextureMode (e) {
        const mode = e.currentTarget.getAttribute('data-mode');
        const state = this.targetState();
        if (!state) return;
        state.texture = mode;
        if (mode === 'image' && !state.textureImage && this.textureInput) {
            this.textureInput.click();
        }
        // 切到「贴图」时把默认贴图定下来，避免渲染侧拿不准用哪一张
        if (mode === 'texture' && !state.textureId) {
            const target = this.getTarget();
            const first = target && Array.isArray(target.textures) ? target.textures[0] : null;
            if (first) state.textureId = first.id;
        }
        this.markChanged();
        this.forceUpdate();
    }

    handleTextureUpload (e) {
        const files = Array.from(e.target.files || []);
        if (!files.length) return;
        const target = this.getTarget();
        const state = this.targetState();
        const runtime = this.props.vm && this.props.vm.runtime;
        if (!target || !state || !runtime || !runtime.storage) {
            e.target.value = '';
            return;
        }
        const storage = runtime.storage;
        const accepted = [];
        const rejected = [];
        files.forEach(file => {
            const ext = (file.name.split('.').pop() || '').toLowerCase();
            if (!IMAGE_FORMATS[ext]) {
                rejected.push(file.name);
                return;
            }
            accepted.push({file, format: ext === 'jpeg' ? 'jpg' : ext});
        });
        if (!accepted.length) {
            const skipped = rejected.length ? skyT("，已跳过 {p0}", {p0: rejected.join('、')}) : '';
            this.setState({message: skyT("只支持 .png / .jpg / .jpeg / .webp / .gif / .bmp{p0}", {p0: skipped})});
            setTimeout(() => this.setState({message: ''}), 3000);
            e.target.value = '';
            return;
        }
        const importing = accepted.length > 1 ? skyT("正在导入 {p0} 张贴图…", {p0: accepted.length}) : skyT("正在导入贴图 {p0}…", {p0: accepted[0].file.name});
        this.setState({message: importing});

        Promise.all(accepted.map(item => readAsArrayBuffer(item.file).then(buffer => {
            const bytes = new Uint8Array(buffer);
            const contentType = item.file.type || textureContentType(item.format);
            const asset = storage.createAsset(
                storage.AssetType.ImageBitmap,
                item.format,
                bytes,
                null,
                true // generate md5
            );
            // 缓存到 storage，引擎和文件树才能用 assetId 取回同一份二进制
            if (storage.builtinHelper && typeof storage.builtinHelper._store === 'function') {
                storage.builtinHelper._store(asset.assetType, asset.dataFormat, asset.data, asset.assetId);
            }
            const stamp = Date.now().toString(36);
            const salt = Math.random()
                .toString(36)
                .slice(2, 5);
            return {
                id: `texture-${stamp}-${salt}`,
                name: item.file.name,
                assetId: asset.assetId,
                md5ext: `${asset.assetId}.${item.format}`,
                dataFormat: item.format,
                contentType,
                source: 'upload'
            };
        })))
            .then(entries => {
                const list = Array.isArray(target.textures) ? target.textures.slice() : [];
                target.textures = list.concat(entries);
                state.textureId = entries[entries.length - 1].id;
                state.texture = 'texture';
                delete state.textureImage;
                if (!state.uvRepeat) state.uvRepeat = 1;
                this.markChanged();
                this.forceUpdate();
                const skipped = rejected.length ? skyT("，跳过 {p0} 个不支持的文件", {p0: rejected.length}) : '';
                const done = entries.length > 1 ?
                    skyT("已添加 {p0} 张贴图{p1}", {p0: entries.length, p1: skipped}) :
                    skyT("已应用贴图 {p0}{p1}", {p0: entries[0].name, p1: skipped});
                this.setState({message: done});
                setTimeout(() => this.setState({message: ''}), 3000);
            })
            .catch(() => {
                this.setState({message: skyT("读取或写入贴图失败")});
                setTimeout(() => this.setState({message: ''}), 2500);
            });
        e.target.value = '';
    }

    /* ---------- 模型导入导出 ---------- */

    handleModelUpload (e) {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const ext = (file.name.split('.').pop() || '').toLowerCase();
        const type = MODEL_TYPES[ext];
        if (!type) {
            this.setState({message: skyT("只支持 .glb / .gltf / .obj / .stl / .fbx")});
            setTimeout(() => this.setState({message: ''}), 2500);
            return;
        }
        this.setState({message: skyT("正在导入 {p0}…", {p0: file.name})});
        readAsDataUri(file).then(uri => {
            const target = this.getTarget();
            const state = this.targetState();
            if (!target || !state) return;
            const list = Array.isArray(target.models) ? target.models.slice() : [];
            // 切走之前先给当前模型留一张图，否则它离开屏幕后再也排不到拍摄。
            if (list.length) captureCurrentModelThumbnail(target);
            // 时间戳 + 随机后缀，避免同一毫秒连续导入时撞 id。
            const id = `model-${Date.now().toString(36)}-${Math.random()
                .toString(36)
                .slice(2, 6)}`;
            const entry = {id, type: type, name: file.name, data: uri};
            // 多模型清单：每次导入追加一条，选中新导入的模型；
            // 想替换当前模型就删掉旧的，不再“导入即覆盖”。
            target.models = list.concat(entry);
            state.modelId = id;
            // 老字段不再写入；删掉 key，存档里不再出现 sky3d.model
            delete state.model;
            markThumbnailDirty(target);
            this.markChanged();
            this.forceUpdate();
            this.setState({message: skyT("已添加 {p0}（共 {p1} 个模型）", {p0: file.name, p1: target.models.length})});
            setTimeout(() => this.setState({message: ''}), 2500);
            // 缩略图队列在下一轮渲染才拍到，补两次刷新让清单尽快换上新图
            setTimeout(() => this.forceUpdate(), 1000);
            setTimeout(() => this.forceUpdate(), 2200);
        })
            .catch(() => {
                this.setState({message: skyT("读取文件失败")});
            });
        e.target.value = '';
    }

    /**
     * 切换当前模型。模型清单是角色级资产，切换只改 modelId，不复制数据。
     * @param {Event|string} idOrEvent 鼠标事件或模型 id
     * @returns {void}
     */
    handleModelSelect (idOrEvent) {
        const target = this.getTarget();
        const state = this.targetState();
        if (!target || !state) return;
        const models = Array.isArray(target.models) ? target.models : [];
        const id = idOrEvent && idOrEvent.currentTarget ?
            idOrEvent.currentTarget.getAttribute('data-model-id') :
            idOrEvent;
        if (!id || !models.some(model => model && model.id === id)) return;
        if (state.modelId === id) return;
        // 旧模型还在屏幕上，先拍一张再切。
        captureCurrentModelThumbnail(target);
        state.modelId = id;
        delete state.model;
        markThumbnailDirty(target);
        this.markChanged();
        this.forceUpdate();
        setTimeout(() => this.forceUpdate(), 1000);
        setTimeout(() => this.forceUpdate(), 2200);
    }

    /**
     * 删除指定模型；删掉当前模型时自动选中相邻项，避免留下悬空 modelId。
     * @param {Event|string} idOrEvent 鼠标事件或模型 id
     * @returns {void}
     */
    handleModelDelete (idOrEvent) {
        if (idOrEvent && idOrEvent.stopPropagation) idOrEvent.stopPropagation();
        const target = this.getTarget();
        const state = this.targetState();
        if (!target || !state) return;
        const models = Array.isArray(target.models) ? target.models : [];
        const id = idOrEvent && idOrEvent.currentTarget ?
            idOrEvent.currentTarget.getAttribute('data-model-id') :
            idOrEvent;
        const index = models.findIndex(model => model && model.id === id);
        if (index === -1) return;
        // 删的是别的模型时，当前模型仍有可能还没留图。
        if (state.modelId !== id) captureCurrentModelThumbnail(target);
        const removed = models[index];
        const remaining = models.filter((model, itemIndex) => itemIndex !== index);
        target.models = remaining;
        if (target.modelThumbnails && target.modelThumbnails[id]) {
            delete target.modelThumbnails[id];
        }
        if (state.modelId === id || !remaining.some(model => model && model.id === state.modelId)) {
            state.modelId = remaining.length ?
                remaining[Math.min(index, remaining.length - 1)].id :
                null;
        }
        markThumbnailDirty(target);
        this.markChanged();
        this.forceUpdate();
        this.setState({message: skyT("已删除模型 {p0}", {p0: removed.name || ''}).trim()});
        setTimeout(() => this.setState({message: ''}), 2000);
    }

    handleModelRenameStart (idOrEvent) {
        if (idOrEvent && idOrEvent.stopPropagation) idOrEvent.stopPropagation();
        const target = this.getTarget();
        const id = idOrEvent && idOrEvent.currentTarget ?
            idOrEvent.currentTarget.getAttribute('data-model-id') :
            idOrEvent;
        const model = ((target && target.models) || []).filter(item => item && item.id === id)[0];
        if (!model) return;
        this.setState({renamingModelId: id, renameDraft: model.name || ''});
    }

    handleModelRenameChange (e) {
        this.setState({renameDraft: e.currentTarget.value});
    }

    handleModelRenameCommit () {
        const target = this.getTarget();
        const id = this.state.renamingModelId;
        if (!target || !id) return;
        const model = (target.models || []).filter(item => item && item.id === id)[0];
        const nextName = String(this.state.renameDraft || '').trim();
        if (model && nextName && nextName !== model.name) {
            model.name = nextName;
            markThumbnailDirty(target);
            this.markChanged();
        }
        this.setState({renamingModelId: '', renameDraft: ''});
        this.forceUpdate();
    }

    handleModelRenameKeyDown (e) {
        if (e.key === 'Enter') {
            e.currentTarget.blur();
        } else if (e.key === 'Escape') {
            this.setState({renamingModelId: '', renameDraft: ''});
        }
    }

    handleModelRenameClick (e) {
        // 改名输入框在模型行里面，点它不该顺带触发“选中模型”。
        e.stopPropagation();
    }

    handleClearModel () {
        const target = this.getTarget();
        const state = this.targetState();
        if (!target || !state) return;
        const id = state.modelId || ((target.models || [])[0] || {}).id;
        if (id) this.handleModelDelete(id);
    }

    handleExportFormat (e) {
        this.setState({exportFormat: e.target.value});
    }

    handleExport () {
        const target = this.getTarget();
        if (!target || !this.engine) return;
        const format = this.state.exportFormat;
        this.engine.exportModel(target.id, format).then(data => {
            if (!data) {
                this.setState({message: skyT("导出失败")});
                return;
            }
            const baseName = target.getName ? target.getName() : 'model';
            const name = `${baseName}.${format}`;
            if (format === 'obj') {
                downloadText(data, name, 'text/plain');
            } else if (format === 'gltf') {
                downloadText(data, name, 'model/gltf+json');
            } else if (format === 'stl') {
                // 二进制 STL 是 ArrayBuffer，ASCII 兜底是字符串
                if (typeof data === 'string') downloadText(data, name, 'model/stl');
                else downloadBuffer(data, name, 'model/stl');
            } else {
                downloadBuffer(data, name);
            }
            this.setState({message: skyT("已导出 {p0}", {p0: name})});
            setTimeout(() => this.setState({message: ''}), 2500);
        });
    }

    /* ---------- 灯光 ---------- */

    handleAddLight (e) {
        const type = e.currentTarget.getAttribute('data-type');
        const scene = this.getScene();
        if (!scene) return;
        if (!Array.isArray(scene.lights)) scene.lights = [];
        if (scene.lights.length >= 8) {
            this.setState({message: skyT("最多 8 盏动态灯")});
            setTimeout(() => this.setState({message: ''}), 2000);
            return;
        }
        scene.lights.push({
            type: type,
            x: 200,
            y: 260,
            z: 200,
            color: type === 'spot' ? '#54b6ff' : '#ff8a4c',
            intensity: 60
        });
        this.markChanged();
        this.forceUpdate();
    }

    handleRemoveLight (e) {
        const index = Number(e.currentTarget.getAttribute('data-index'));
        const scene = this.getScene();
        if (!scene || !Array.isArray(scene.lights)) return;
        scene.lights.splice(index, 1);
        this.markChanged();
        this.forceUpdate();
    }

    handleLightChange (e) {
        const index = Number(e.currentTarget.getAttribute('data-index'));
        const field = e.currentTarget.getAttribute('data-field');
        const scene = this.getScene();
        if (!scene || !Array.isArray(scene.lights) || !scene.lights[index]) return;
        const light = scene.lights[index];
        if (field === 'color') light.color = e.currentTarget.value;
        else light[field] = Number(e.currentTarget.value);
        this.markChanged();
        this.forceUpdate();
    }

    /* ---------- 环境 ---------- */

    handleWorldChange (e) {
        const field = e.currentTarget.getAttribute('data-field');
        const scene = this.getScene();
        if (!scene) return;
        if (field === 'background') scene.background = e.currentTarget.value;
        else if (field === 'shadowQuality') scene.shadowQuality = e.currentTarget.value;
        else scene[field] = e.currentTarget.checked;
        this.markChanged();
        this.forceUpdate();
    }

    handleWorldRange (e) {
        const field = e.currentTarget.getAttribute('data-field');
        const scene = this.getScene();
        if (!scene) return;
        scene[field] = Number(e.currentTarget.value);
        this.markChanged();
        this.forceUpdate();
    }

    handleResetCamera () {
        const scene = this.getScene();
        if (!scene) return;
        if (!scene.camera) scene.camera = {};
        const reset = {yaw: -35, pitch: 22, distance: 520, targetX: 0, targetY: -80, targetZ: 0, follow: ''};
        Object.keys(reset).forEach(key => {
            scene.camera[key] = reset[key];
        });
        this.forceUpdate();
    }

    handleViewPreset (e) {
        const scene = this.getScene();
        if (!scene || !this.engine) return;
        this.engine.setView(scene, e.currentTarget.getAttribute('data-view'));
        this.forceUpdate();
    }

    handleFocusSelected () {
        const scene = this.getScene();
        const target = this.getTarget();
        if (!scene || !this.engine || !target) return;
        this.engine.focusTarget(scene, target);
        this.forceUpdate();
    }

    /* ---------- 渲染 ---------- */

    renderNumber (label, field, value, step) {
        return (
            <label className={styles.field}>
                <span className={styles.fieldLabel}>{label}</span>
                <input
                    className={styles.number}
                    data-field={field}
                    step={step || 1}
                    type={'number'}
                    value={Math.round(value * 10) / 10}
                    onChange={this.handleTransform}
                />
            </label>
        );
    }

    renderRange (label, field, value, min, max, handler, step, digits) {
        const rangeStep = typeof step === 'number' ? step : 1;
        const rangeDigits = typeof digits === 'number' ? digits : 0;
        return (
            <label className={styles.field}>
                <span className={styles.fieldLabel}>{label}</span>
                <input
                    className={styles.range}
                    data-field={field}
                    max={max}
                    min={min}
                    step={rangeStep}
                    type={'range'}
                    value={value}
                    onChange={handler}
                />
                <span className={styles.fieldValue}>{Number(value).toFixed(rangeDigits)}</span>
            </label>
        );
    }

    renderObjectTab () {
        const target = this.getTarget();
        if (!target) return null;
        const state = target.sky3d || {};
        const activeModel = this.currentModel(state, target);
        const allModels = Array.isArray(target.models) ? target.models : [];
        const activeModelIndex = activeModel ?
            allModels.findIndex(model => model && model.id === activeModel.id) :
            -1;
        const activeThumb = activeModel ? this.modelThumbSource(activeModel, target) : null;
        return (
            <div className={styles.panelBody}>
                <div className={styles.objectName}>
                    {(target.getName ? target.getName() : skyT("角色")) + (activeModel ? skyT("· 模型") : '')}
                </div>
                {activeModel && (
                    <div className={styles.activeModel}>
                        {activeThumb ? (
                            <img
                                className={styles.activeModelThumb}
                                draggable={false}
                                src={activeThumb}
                            />
                        ) : (
                            <span className={styles.activeModelBlank}>
                                {this.modelTypeLabel(activeModel)}
                            </span>
                        )}
                        <span className={styles.activeModelInfo}>
                            <span className={styles.activeModelName}>{activeModel.name || skyT("未命名模型")}</span>
                            <span className={styles.activeModelMeta}>
                                {`#${activeModelIndex + 1} · ${this.modelTypeLabel(activeModel)} · ${formatBytes(
                                    String(activeModel.data || '').length
                                )}`}
                            </span>
                        </span>
                    </div>
                )}
                <div className={styles.groupTitle}>{skyT("位置")}</div>
                <div className={styles.row3}>
                    {this.renderNumber('X', 'x', Number(target.x) || 0)}
                    {this.renderNumber('Y', 'y', Number(target.y) || 0)}
                    {this.renderNumber('Z', 'z', Number(state.z) || 0)}
                </div>
                <div className={styles.groupTitle}>{skyT("旋转")}</div>
                <div className={styles.row3}>
                    {this.renderNumber(skyT("水平"), 'yaw', Number(state.yaw) || 0, 5)}
                    {this.renderNumber(skyT("俯仰"), 'pitch', Number(state.pitch) || 0, 5)}
                    {this.renderNumber(skyT("翻滚"), 'roll', Number(state.roll) || 0, 5)}
                </div>
                <div className={styles.groupTitle}>{skyT("缩放")}</div>
                {this.renderRange(skyT("尺寸"), 'scale', Number(state.scale) || 100, 5, 400, this.handleTransform)}
            </div>
        );
    }

    renderMaterialTab () {
        const state = this.targetState();
        if (!state) return null;
        const shape = state.shape || 'box';
        const texture = state.texture || 'none';
        const target = this.getTarget();
        const activeModel = this.currentModel(state, target);
        const textureList = (target && Array.isArray(target.textures)) ? target.textures : [];
        const activeTexture = this.currentTexture(state, target);
        const texturePreviewSource = texture === 'texture' && activeTexture ?
            this.texturePreview(activeTexture) :
            null;
        return (
            <div className={styles.panelBody}>
                <label className={styles.field}>
                    <span className={styles.fieldLabel}>{skyT("形状")}</span>
                    <select
                        className={styles.select}
                        data-field={'shape'}
                        value={shape}
                        onChange={this.handleMaterialColor}
                    >
                        {SHAPE_OPTIONS.map(item => (
                            <option
                                key={item.value}
                                value={item.value}
                            >{item.label}</option>
                        ))}
                    </select>
                </label>
                <label className={styles.field}>
                    <span className={styles.fieldLabel}>{skyT("颜色")}</span>
                    <input
                        className={styles.color}
                        data-field={'color'}
                        type={'color'}
                        value={state.color || '#4c97ff'}
                        onChange={this.handleMaterialColor}
                    />
                </label>
                {this.renderRange(skyT("金属感"), 'metalness', Number(state.metalness) || 0, 0, 100,
                    this.handleMaterialRange)}
                {this.renderRange(skyT("粗糙度"), 'roughness', Number(state.roughness) || 0, 0, 100,
                    this.handleMaterialRange)}
                {this.renderRange(skyT("自发光"), 'emissive', Number(state.emissive) || 0, 0, 100,
                    this.handleMaterialRange)}
                {this.renderRange(skyT("不透明度"), 'opacity', Number(state.opacity) || 100, 0, 100,
                    this.handleMaterialRange)}
                <label className={styles.check}>
                    <input
                        checked={Boolean(state.wireframe)}
                        data-field={'wireframe'}
                        type={'checkbox'}
                        onChange={this.handleMaterialToggle}
                    />
                    <span>{skyT("线框显示")}</span>
                </label>
                <div className={styles.groupTitle}>{skyT("贴图")}</div>
                <div className={styles.chips}>
                    <button
                        className={texture === 'none' ? styles.chipOn : styles.chip}
                        data-mode={'none'}
                        type={'button'}
                        onClick={this.handleTextureMode}
                    >
                        {skyT("无")}
                    </button>
                    <button
                        className={texture === 'texture' ? styles.chipOn : styles.chip}
                        data-mode={'texture'}
                        disabled={!textureList.length}
                        title={textureList.length ? skyT("用这个角色自己的 3D 贴图") : skyT("这个角色还没有 3D 贴图")}
                        type={'button'}
                        onClick={this.handleTextureMode}
                    >
                        {skyT("贴图")}
                    </button>
                    <button
                        className={texture === 'costume' ? styles.chipOn : styles.chip}
                        data-mode={'costume'}
                        type={'button'}
                        onClick={this.handleTextureMode}
                    >
                        {skyT("造型")}
                    </button>
                    <button
                        className={texture === 'checker' ? styles.chipOn : styles.chip}
                        data-mode={'checker'}
                        type={'button'}
                        onClick={this.handleTextureMode}
                    >
                        {skyT("方格")}
                    </button>
                    <button
                        className={texture === 'image' ? styles.chipOn : styles.chip}
                        data-mode={'image'}
                        type={'button'}
                        onClick={this.handleTextureMode}
                    >
                        {skyT("图片")}
                    </button>
                </div>
                {texture === 'texture' && activeTexture ? (
                    <div className={styles.hintText}>{skyT("当前贴图：{p0}", {p0: activeTexture.name || activeTexture.id})}</div>
                ) : null}
                {textureList.length ? (
                    <div className={styles.textureList}>
                        {textureList.map(item => {
                            const isActive = Boolean(activeTexture && item.id === activeTexture.id);
                            const preview = this.texturePreview(item);
                            const size = formatBytes(this.textureBytes(item));
                            const rowClass = [
                                isActive ? styles.textureRowActive : styles.textureRow,
                                item.id === this.dragTextureId ? styles.textureRowDragging : ''
                            ].filter(Boolean).join(' ');
                            return (
                                <div
                                    className={rowClass}
                                    data-texture-id={item.id}
                                    draggable
                                    key={item.id}
                                    title={skyT("拖拽可以调整贴图顺序")}
                                    onDragEnd={this.handleTextureDragEnd}
                                    onDragOver={this.handleTextureDragOver}
                                    onDragStart={this.handleTextureDragStart}
                                    onDrop={this.handleTextureDrop}
                                >
                                    {preview ? (
                                        <img
                                            alt={''}
                                            className={styles.textureThumb}
                                            src={preview}
                                        />
                                    ) : (
                                        <span className={styles.textureThumbBlank} />
                                    )}
                                    <button
                                        className={styles.textureRowName}
                                        data-texture-id={item.id}
                                        title={item.name || item.id}
                                        type={'button'}
                                        onClick={this.handleTextureSelect}
                                    >
                                        {item.name || item.id}
                                    </button>
                                    {size ? (
                                        <span className={styles.textureSize}>{size}</span>
                                    ) : null}
                                    {isActive ? (
                                        <button
                                            className={styles.textureDelete}
                                            data-texture-id={item.id}
                                            title={skyT("移除这张贴图")}
                                            type={'button'}
                                            onClick={this.handleClearTexture}
                                        >
                                            {skyT("移除")}
                                        </button>
                                    ) : null}
                                </div>
                            );
                        })}
                    </div>
                ) : null}
                <button
                    className={styles.wideButton}
                    type={'button'}
                    onClick={this.handleTextureUploadClick}
                >
                    {skyT("上传本地图片作为贴图")}
                </button>
                {texturePreviewSource || state.textureImage ? (
                    <div className={styles.thumbRow}>
                        <img
                            className={styles.thumb}
                            src={texturePreviewSource || state.textureImage}
                            alt={skyT("贴图")}
                        />
                        <span className={styles.hintText}>
                            {texture === 'texture' && activeTexture ? skyT("已加载 3D 贴图") : skyT("已加载图片贴图")}
                        </span>
                    </div>
                ) : null}
                {this.renderRange(skyT("UV 重复"), 'uvRepeat', Number(state.uvRepeat) || 1, 0.1, 8,
                    this.handleMaterialRange, 0.1, 1)}
                <div className={styles.groupTitle}>{skyT("UV 动画")}</div>
                {this.renderRange(skyT("偏移 X"), 'uvOffsetX', Number(state.uvOffsetX) || 0, -1, 1,
                    this.handleMaterialRange, 0.01, 2)}
                {this.renderRange(skyT("偏移 Y"), 'uvOffsetY', Number(state.uvOffsetY) || 0, -1, 1,
                    this.handleMaterialRange, 0.01, 2)}
                {this.renderRange(skyT("滚动 X"), 'uvSpeedX', Number(state.uvSpeedX) || 0, -5, 5,
                    this.handleMaterialRange, 0.01, 2)}
                {this.renderRange(skyT("滚动 Y"), 'uvSpeedY', Number(state.uvSpeedY) || 0, -5, 5,
                    this.handleMaterialRange, 0.01, 2)}
                {activeModel ? (
                    <div className={styles.modelBox}>
                        <div className={styles.modelName}>{activeModel.name}</div>
                        <button
                            className={styles.wideButton}
                            type={'button'}
                            onClick={this.handleClearModel}
                        >
                            {skyT("移除模型")}
                        </button>
                    </div>
                ) : null}
                <input
                    accept={'.png,.jpg,.jpeg,.webp,.gif,.bmp'}
                    className={styles.hiddenInput}
                    multiple
                    ref={this.setTextureInput}
                    type={'file'}
                    onChange={this.handleTextureUpload}
                />
            </div>
        );
    }

    renderLightTab () {
        const scene = this.getScene();
        if (!scene) return null;
        const lights = Array.isArray(scene.lights) ? scene.lights : [];
        return (
            <div className={styles.panelBody}>
                <div className={styles.groupTitle}>{skyT("主光（太阳）")}</div>
                {this.renderRange(skyT("方位角"), 'lightAzimuth', Number(scene.lightAzimuth) || 0, -180, 180,
                    this.handleWorldRange)}
                {this.renderRange(skyT("高度角"), 'lightElevation', Number(scene.lightElevation) || 0, -10, 89,
                    this.handleWorldRange)}
                {this.renderRange(skyT("强度"), 'lightIntensity', (Number(scene.lightIntensity) || 0) * 40, 0, 200,
                    this.handleWorldLightIntensity)}
                {this.renderRange(skyT("环境光"), 'ambient', (Number(scene.ambient) || 0) * 100, 0, 200,
                    this.handleWorldAmbient)}
                <div className={styles.groupTitle}>
                    {skyT("动态光 {p0} / 8", {p0: lights.length})}
                </div>
                <div className={styles.chips}>
                    <button
                        className={styles.chip}
                        data-type={'point'}
                        type={'button'}
                        onClick={this.handleAddLight}
                    >
                        {skyT("+ 点光")}
                    </button>
                    <button
                        className={styles.chip}
                        data-type={'spot'}
                        type={'button'}
                        onClick={this.handleAddLight}
                    >
                        {skyT("+ 聚光")}
                    </button>
                </div>
                {lights.map((light, index) => (
                    <div
                        className={styles.lightBox}
                        key={`light-${index}`}
                    >
                        <div className={styles.lightHead}>
                            <span>{`${light.type === 'spot' ? skyT("聚光") : skyT("点光")} ${index + 1}`}</span>
                            <button
                                className={styles.smallButton}
                                data-index={index}
                                type={'button'}
                                onClick={this.handleRemoveLight}
                            >
                                {skyT("删除")}
                            </button>
                        </div>
                        <input
                            className={styles.color}
                            data-field={'color'}
                            data-index={index}
                            type={'color'}
                            value={light.color || '#ffb066'}
                            onChange={this.handleLightChange}
                        />
                        <label className={styles.field}>
                            <span className={styles.fieldLabel}>{skyT("强度")}</span>
                            <input
                                className={styles.range}
                                data-field={'intensity'}
                                data-index={index}
                                max={100}
                                min={0}
                                type={'range'}
                                value={Number(light.intensity) || 0}
                                onChange={this.handleLightChange}
                            />
                        </label>
                        <div className={styles.row3}>
                            <label className={styles.field}>
                                <span className={styles.fieldLabel}>{'X'}</span>
                                <input
                                    className={styles.number}
                                    data-field={'x'}
                                    data-index={index}
                                    type={'number'}
                                    value={Number(light.x) || 0}
                                    onChange={this.handleLightChange}
                                />
                            </label>
                            <label className={styles.field}>
                                <span className={styles.fieldLabel}>{'Y'}</span>
                                <input
                                    className={styles.number}
                                    data-field={'y'}
                                    data-index={index}
                                    type={'number'}
                                    value={Number(light.y) || 0}
                                    onChange={this.handleLightChange}
                                />
                            </label>
                            <label className={styles.field}>
                                <span className={styles.fieldLabel}>{'Z'}</span>
                                <input
                                    className={styles.number}
                                    data-field={'z'}
                                    data-index={index}
                                    type={'number'}
                                    value={Number(light.z) || 0}
                                    onChange={this.handleLightChange}
                                />
                            </label>
                        </div>
                    </div>
                ))}
            </div>
        );
    }

    renderWorldTab () {
        const scene = this.getScene();
        if (!scene) return null;
        return (
            <div className={styles.panelBody}>
                <label className={styles.check}>
                    <input
                        checked={scene.sky !== false}
                        data-field={'sky'}
                        type={'checkbox'}
                        onChange={this.handleWorldChange}
                    />
                    <span>{skyT("物理天空")}</span>
                </label>
                <label className={styles.check}>
                    <input
                        checked={scene.grid !== false}
                        data-field={'grid'}
                        type={'checkbox'}
                        onChange={this.handleWorldChange}
                    />
                    <span>{skyT("地面网格")}</span>
                </label>
                <label className={styles.check}>
                    <input
                        checked={scene.shadows !== false}
                        data-field={'shadows'}
                        type={'checkbox'}
                        onChange={this.handleWorldChange}
                    />
                    <span>{skyT("实时阴影")}</span>
                </label>
                <label className={styles.check}>
                    <input
                        checked={Boolean(scene.fog)}
                        data-field={'fog'}
                        type={'checkbox'}
                        onChange={this.handleWorldChange}
                    />
                    <span>{skyT("雾气")}</span>
                </label>
                <label className={styles.field}>
                    <span className={styles.fieldLabel}>{skyT("背景色")}</span>
                    <input
                        className={styles.color}
                        data-field={'background'}
                        type={'color'}
                        value={/^#[0-9a-f]{6}$/i.test(String(scene.background || '')) ?
                            scene.background : '#0d1220'}
                        onChange={this.handleWorldChange}
                    />
                </label>
                <label className={styles.field}>
                    <span className={styles.fieldLabel}>{skyT("阴影精度")}</span>
                    <select
                        className={styles.select}
                        data-field={'shadowQuality'}
                        value={scene.shadowQuality || 'medium'}
                        onChange={this.handleWorldChange}
                    >
                        <option value={'low'}>{skyT("低 1024")}</option>
                        <option value={'medium'}>{skyT("中 2048")}</option>
                        <option value={'high'}>{skyT("高 4096")}</option>
                    </select>
                </label>
                {this.renderRange(skyT("泛光"), 'bloom', Number(scene.bloom) || 0, 0, 100,
                    this.handleWorldRange)}
                {this.renderRange(skyT("曝光"), 'exposure', Number(scene.exposure) || 100, 20, 200,
                    this.handleWorldRange)}
                {this.renderRange(skyT("视野角"), 'fov', Number(scene.fov) || 52, 15, 120,
                    this.handleWorldRange)}
                <button
                    className={styles.wideButton}
                    type={'button'}
                    onClick={this.handleResetCamera}
                >
                    {skyT("复位相机")}
                </button>
            </div>
        );
    }

    handleWorldLightIntensity (e) {
        const scene = this.getScene();
        if (!scene) return;
        scene.lightIntensity = Number(e.currentTarget.value) / 40;
        this.markChanged();
        this.forceUpdate();
    }

    handleWorldAmbient (e) {
        const scene = this.getScene();
        if (!scene) return;
        scene.ambient = Number(e.currentTarget.value) / 100;
        this.markChanged();
        this.forceUpdate();
    }

    handleTextureUploadClick () {
        if (this.textureInput) {
            this.textureInput.click();
            return;
        }
        this.setState({message: skyT("贴图文件选择器尚未就绪，请重新打开 3D 画室")});
        setTimeout(() => this.setState({message: ''}), 2500);
    }

    handleImportClick () {
        if (this.fileInput) {
            this.fileInput.click();
            return;
        }
        this.setState({message: skyT("模型文件选择器尚未就绪，请重新打开 3D 画室")});
        setTimeout(() => this.setState({message: ''}), 2500);
    }

    modelTypeLabel (model) {
        const type = String((model && model.type) || '').toLowerCase();
        if (type === 'gltf') return 'GLB';
        if (type === 'obj') return 'OBJ';
        if (type === 'stl') return 'STL';
        if (type === 'fbx') return 'FBX';
        return '3D';
    }

    modelThumbSource (model, target) {
        if (!model || !target) return null;
        const map = target.modelThumbnails;
        if (map && map[model.id]) return map[model.id];
        // 清单里还没有这张图时，当前模型可以先用角色卡缩略图顶着，
        // 下一轮离屏拍摄完成后会换成该模型自己的图。
        const state = target.sky3d || {};
        const models = (target.models || []).filter(item => item && item.id);
        const currentId = state.modelId || (models[0] && models[0].id);
        return currentId === model.id ? target.thumbnail : null;
    }

    /**
     * 模型清单：3D 角色的“造型栏”。每条一张缩略图，点选切换、双击改名、× 删除。
     * @returns {React.Element} 清单
     */
    renderModelSection () {
        const target = this.getTarget();
        if (!target) return null;
        const state = target.sky3d || {};
        const models = (Array.isArray(target.models) ? target.models : [])
            .filter(model => model && model.id);
        return (
            <div className={styles.railSection}>
                <div className={styles.sectionHead}>
                    <span>{skyT("模型")}</span>
                    <span className={styles.sectionCount}>{models.length}</span>
                </div>
                <div className={styles.modelList}>
                    {models.length ? models.map((model, modelIndex) => {
                        const active = model.id === state.modelId ||
                            (!state.modelId && models[0] && models[0].id === model.id);
                        const thumb = this.modelThumbSource(model, target);
                        const renaming = this.state.renamingModelId === model.id;
                        return (
                            <div
                                className={active ? styles.modelRowActive : styles.modelRow}
                                data-model-id={model.id}
                                key={model.id}
                                title={skyT("{p0}（双击改名）", {p0: model.name || ''})}
                                onClick={this.handleModelSelect}
                                onDoubleClick={this.handleModelRenameStart}
                            >
                                {thumb ? (
                                    <img
                                        className={styles.modelThumb}
                                        draggable={false}
                                        src={thumb}
                                    />
                                ) : (
                                    <span className={styles.modelThumbBlank}>
                                        {this.modelTypeLabel(model)}
                                    </span>
                                )}
                                <span className={styles.modelInfo}>
                                    {renaming ? (
                                        <input
                                            autoFocus
                                            className={styles.modelRenameInput}
                                            value={this.state.renameDraft}
                                            onBlur={this.handleModelRenameCommit}
                                            onChange={this.handleModelRenameChange}
                                            onClick={this.handleModelRenameClick}
                                            onKeyDown={this.handleModelRenameKeyDown}
                                        />
                                    ) : (
                                        <span className={styles.modelName}>{model.name || skyT("未命名模型")}</span>
                                    )}
                                    <span className={styles.modelMeta}>
                                        {`#${modelIndex + 1} · ${this.modelTypeLabel(model)} · ${formatBytes(
                                            String(model.data || '').length
                                        )}`}
                                    </span>
                                </span>
                                <button
                                    className={styles.modelDelete}
                                    data-model-id={model.id}
                                    title={skyT("删除这个模型")}
                                    type={'button'}
                                    onClick={this.handleModelDelete}
                                >
                                    {'×'}
                                </button>
                            </div>
                        );
                    }) : (
                        <div className={styles.modelEmpty}>
                            {skyT("还没有模型")}
                            <span>{skyT("支持 GLB / glTF / OBJ / STL / FBX")}</span>
                        </div>
                    )}
                </div>
                <button
                    className={styles.addModelButton}
                    type={'button'}
                    onClick={this.handleImportClick}
                >
                    {skyT("+ 添加模型")}
                </button>
            </div>
        );
    }

    render () {
        const {gizmoMode, tab, stats, objects, lights, message} = this.state;
        const tabs = [
            {id: 'object', label: skyT("对象")},
            {id: 'material', label: skyT("材质")},
            {id: 'light', label: skyT("灯光")},
            {id: 'world', label: skyT("环境")}
        ];
        return (
            <div className={styles.studio}>
                <div className={styles.rail}>
                    <div className={styles.railScroll}>
                        {this.renderModelSection()}
                        <div className={styles.railSection}>
                            <div className={styles.sectionHead}>
                                <span>{skyT("变换")}</span>
                            </div>
                            <div className={styles.gizmoGrid}>
                                {GIZMO_OPTIONS.map(item => (
                                    <button
                                        className={gizmoMode === item.value ?
                                            styles.railButtonOn : styles.railButton}
                                        data-mode={item.value}
                                        key={item.value}
                                        title={`${item.label} (${item.key})`}
                                        type={'button'}
                                        onClick={this.handleGizmoMode}
                                    >
                                        {item.label}
                                    </button>
                                ))}
                            </div>
                        </div>
                        <div className={styles.railSection}>
                            <div className={styles.sectionHead}>
                                <span>{skyT("基础形状")}</span>
                            </div>
                            <div className={styles.shapeGrid}>
                                {SHAPE_OPTIONS.map(item => (
                                    <button
                                        className={styles.shapeButton}
                                        data-shape={item.value}
                                        key={item.value}
                                        type={'button'}
                                        onClick={this.handleAddShape}
                                    >
                                        {item.label}
                                    </button>
                                ))}
                            </div>
                        </div>
                        <div className={styles.railSection}>
                            <div className={styles.sectionHead}>
                                <span>{skyT("导出")}</span>
                            </div>
                            <select
                                className={styles.formatSelect}
                                title={skyT("导出格式")}
                                value={this.state.exportFormat}
                                onChange={this.handleExportFormat}
                            >
                                <option value={'glb'}>{skyT("GLB（含材质/贴图）")}</option>
                                <option value={'gltf'}>{skyT("glTF（含材质/贴图）")}</option>
                                <option value={'obj'}>{skyT("OBJ（无材质）")}</option>
                                <option value={'stl'}>{skyT("STL（无颜色）")}</option>
                            </select>
                            <button
                                className={styles.railButton}
                                type={'button'}
                                onClick={this.handleExport}
                            >
                                {skyT("导出模型")}
                            </button>
                        </div>
                        <div className={styles.railSection}>
                            <div className={styles.sectionHead}>
                                <span>{skyT("操作")}</span>
                            </div>
                            <div className={styles.actionRow}>
                                <button
                                    className={styles.railButton}
                                    type={'button'}
                                    onClick={this.handleDuplicate}
                                >
                                    {skyT("复制")}
                                </button>
                                <button
                                    className={styles.railButton}
                                    type={'button'}
                                    onClick={this.handleDelete}
                                >
                                    {skyT("删除")}
                                </button>
                            </div>
                        </div>
                    </div>
                    <input
                        accept={'.glb,.gltf,.obj,.stl,.fbx'}
                        className={styles.hiddenInput}
                        ref={this.setFileInput}
                        type={'file'}
                        onChange={this.handleModelUpload}
                    />
                </div>
                <div
                    className={styles.viewport}
                    ref={this.setLayer}
                >
                    <canvas
                        className={styles.canvas}
                        ref={this.setCanvas}
                        onContextMenu={this.handleContextMenu}
                        onPointerCancel={this.handlePointerUp}
                        onPointerDown={this.handlePointerDown}
                        onPointerMove={this.handlePointerMove}
                        onPointerUp={this.handlePointerUp}
                    />
                    <div className={styles.viewHud}>
                        <span className={styles.hudBadge}>{skyT("3D 画室")}</span>
                        <span>{skyT("{p0} 物体 · {p1} 灯", {p0: objects.length, p1: lights})}</span>
                        <span className={styles.hudDivider} />
                        <span>{skyT("{p0} FPS · {p1}k 面", {p0: stats.fps, p1: Math.round(stats.triangles / 100) / 10})}</span>
                    </div>
                    <div className={styles.viewBar}>
                        <button
                            className={styles.viewChip}
                            data-view={'persp'}
                            type={'button'}
                            onClick={this.handleViewPreset}
                        >
                            {skyT("透视")}
                        </button>
                        <button
                            className={styles.viewChip}
                            data-view={'front'}
                            type={'button'}
                            onClick={this.handleViewPreset}
                        >
                            {skyT("前")}
                        </button>
                        <button
                            className={styles.viewChip}
                            data-view={'right'}
                            type={'button'}
                            onClick={this.handleViewPreset}
                        >
                            {skyT("右")}
                        </button>
                        <button
                            className={styles.viewChip}
                            data-view={'top'}
                            type={'button'}
                            onClick={this.handleViewPreset}
                        >
                            {skyT("顶")}
                        </button>
                        <button
                            className={styles.viewChip}
                            data-view={'focus'}
                            type={'button'}
                            onClick={this.handleFocusSelected}
                        >
                            {skyT("聚焦 F")}
                        </button>
                    </div>
                    <div className={styles.hint}>
                        {skyT("左键旋转 · 右键/Shift 平移 · 滚轮缩放 · 点物体选中 · 拖三色轴变换")}
                    </div>
                    {message ? <div className={styles.toast}>{message}</div> : null}
                </div>
                <div className={styles.side}>
                    <div className={styles.tabs}>
                        {tabs.map(item => (
                            <button
                                className={tab === item.id ? styles.tabOn : styles.tab}
                                data-tab={item.id}
                                key={item.id}
                                type={'button'}
                                onClick={this.handleTab}
                            >
                                {item.label}
                            </button>
                        ))}
                    </div>
                    <div className={styles.outliner}>
                        {objects.map(item => (
                            <button
                                className={item.active ? styles.outlineRowOn : styles.outlineRow}
                                data-id={item.id}
                                key={item.id}
                                type={'button'}
                                onClick={this.handleSelectObject}
                            >
                                {item.name}
                            </button>
                        ))}
                    </div>
                    <div className={styles.panelScroll}>
                        {tab === 'object' ? this.renderObjectTab() : null}
                        {tab === 'material' ? this.renderMaterialTab() : null}
                        {tab === 'light' ? this.renderLightTab() : null}
                        {tab === 'world' ? this.renderWorldTab() : null}
                    </div>
                </div>
            </div>
        );
    }
}

Sky3dPaint.propTypes = {
    focusRequest: PropTypes.shape({
        targetId: PropTypes.string,
        assetType: PropTypes.string,
        modelIndex: PropTypes.number,
        textureIndex: PropTypes.number,
        token: PropTypes.number
    }),
    vm: PropTypes.instanceOf(VM).isRequired
};

export default Sky3dPaint;
