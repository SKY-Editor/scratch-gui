import PropTypes from 'prop-types';
import React from 'react';
import VM from 'scratch-vm';

import Sky3dEngine, {CAMERA_DEFAULTS} from './sky3d-engine';
import {
    pumpThumbnails,
    registerThumbnailEngine,
    unregisterThumbnailEngine
} from '../../lib/sky-3d-thumbnails.js';
import {reportSkyError} from '../../lib/crash-diagnostics.js';
import styles from './sky-3d-stage.css';
import {t as skyT} from '../../Theme/sky-editor/lib/i18n.js';

/**
 * 3D 舞台视口。
 *
 * 只在 3D 项目里接管舞台：用 three.js / WebGL 渲染 runtime.sky3d 描述的场景，
 * 2D 渲染器仍然照常跑（隐藏在这一层下面），因此运行逻辑、碰撞、积木语义都不用改。
 *
 * 交互：左键拖拽旋转、右键或 Shift 拖拽平移、滚轮缩放、单击选中角色、
 * 拖三色轴移动选中物体。相机与物体状态都直接写回 runtime，积木读到的是同一份值。
 */

const HUD_INTERVAL = 180;

// 这几个代码直接写在界面文案里，用户截图反馈时不用另外说明。
const SKY_3D_WEBGL_CODE = 'SKY-3D-0001';
const SKY_3D_CONTEXT_LOST_CODE = 'SKY-3D-0002';
const SKY_3D_FRAME_CODE = 'SKY-3D-0005';

const SHAPE_LABELS = {
    box: '立方体',
    sphere: '球体',
    cylinder: '圆柱',
    cone: '圆锥',
    torus: '圆环',
    plane: '平板',
    pyramid: '四棱锥',
    capsule: '胶囊'
};

class Sky3dStage extends React.Component {
    constructor (props) {
        super(props);
        this.state = {
            active: false,
            hybrid: false,
            hud: '',
            error: null,
            grid: true,
            shadows: true,
            sky: true,
            // 混合项目的 2D 舞台可以单独隐藏，方便查看下面的 3D 内容；
            // 隐藏整个 2D 画布（背景和界面角色），不写入项目。
            hide2dStage: false,
            showPanel: true,
            objects: [],
            lights: 0,
            stats: {fps: 0, triangles: 0, calls: 0},
            // 混合项目里按住 Ctrl 时，指针要落到底下的 2D 画布上（见 applyStagePointerMode）
            ctrlHeld: false
        };
        this.handlePointerDown = this.handlePointerDown.bind(this);
        this.handlePointerMove = this.handlePointerMove.bind(this);
        this.handlePointerUp = this.handlePointerUp.bind(this);
        this.handleWheel = this.handleWheel.bind(this);
        this.handleCtrlKey = this.handleCtrlKey.bind(this);
        this.handleWindowBlur = this.handleWindowBlur.bind(this);
        this.handleResetCamera = this.handleResetCamera.bind(this);
        this.handleToggleGrid = this.handleToggleGrid.bind(this);
        this.handleToggleShadows = this.handleToggleShadows.bind(this);
        this.handleToggleSky = this.handleToggleSky.bind(this);
        this.handleToggle2dStage = this.handleToggle2dStage.bind(this);
        this.handleTogglePanel = this.handleTogglePanel.bind(this);
        this.handleSelectTarget = this.handleSelectTarget.bind(this);
        this.setCanvas = this.setCanvas.bind(this);
        this.setLayer = this.setLayer.bind(this);
        this.handleContextMenu = this.handleContextMenu.bind(this);
    }

    componentDidMount () {
        this.mounted = true;
        this.lastHudAt = 0;
        window.addEventListener('keydown', this.handleCtrlKey);
        window.addEventListener('keyup', this.handleCtrlKey);
        window.addEventListener('blur', this.handleWindowBlur);
        this.loop();
    }

    componentWillUnmount () {
        this.mounted = false;
        window.removeEventListener('keydown', this.handleCtrlKey);
        window.removeEventListener('keyup', this.handleCtrlKey);
        window.removeEventListener('blur', this.handleWindowBlur);
        if (this.rafId) cancelAnimationFrame(this.rafId);
        if (this.resizeObserver) this.resizeObserver.disconnect();
        // 卸载时把 2D 画布还原成原来的样子，别把透明底/穿透留给下一个项目
        this.applyComposition(false);
        this.apply2dStageVisibility(false);
        if (this.engine) {
            unregisterThumbnailEngine(this.engine);
            try {
                this.engine.dispose();
            } catch (e) {
                // 卸载阶段的清理失败无需影响页面
            }
            this.engine = null;
        }
    }

    /**
     * 混合项目（SKY 3D）的两层合成。
     *
     * 舞台里同时存在两层：3D 引擎的 canvas 和原版 Scratch 的 2D canvas。
     * 纯 3D 项目里 3D 层盖在上面（2D 只是被藏起来的底子）；混合项目反过来——
     * 3D 是内容、垫在下面，2D 是界面、叠在上面，所以要做三件事：
     *   1. 把 3D 层沉到 2D 画布之下（z-index:-1，靠 .stage 的 isolation 兜住）；
     *   2. 2D 画布清屏改成全透明 —— 原版默认刷一层不透明白底，那层底会把 3D 整块盖掉；
     *   3. 2D 画布不再接收指针事件，拖拽/拾取落到 3D 层（界面角色从角色列表选中）。
     *
     * 背景本身不动：Scratch 的背景资源本来就带 alpha，底色撤掉之后透明背景自然露出 3D。
     * @param {boolean} hybrid 是否混合项目
     */
    applyComposition (hybrid) {
        if (hybrid === this.compositionHybrid) return;
        this.compositionHybrid = hybrid;
        if (this.layer) this.layer.style.zIndex = hybrid ? '-1' : '';

        const vm = this.props.vm;
        const renderer = vm && vm.renderer;
        if (!renderer) return;

        // 原生 canvas：scratch-render 的 gl.canvas，和舞台上的 3D canvas 是两个东西
        let stageCanvas = null;
        try {
            stageCanvas = renderer.gl && renderer.gl.canvas;
        } catch (e) {
            stageCanvas = null;
        }

        if (hybrid) {
            if (renderer.setBackgroundColor) renderer.setBackgroundColor(0, 0, 0, 0);
            if (stageCanvas && stageCanvas.style) stageCanvas.style.pointerEvents = 'none';
            // 只把 canvas 设成 none 不够：canvas 外面还套着一层 DOMElementRenderer 的 div，
            // 那层没有 pointer-events，默认 auto，正好盖在 3D 层上面（混合项目里 3D 层 z-index:-1），
            // 结果 3D 视角的点击/拖拽/滚轮全被这层空 div 吃掉。两层一起关掉才真的穿透。
            if (stageCanvas && stageCanvas.parentElement) {
                stageCanvas.parentElement.style.pointerEvents = 'none';
            }
        } else {
            // 还原原版默认的白底，纯 2D / 纯 3D 项目和改动前一模一样
            if (renderer.setBackgroundColor) renderer.setBackgroundColor(1, 1, 1, 1);
            if (stageCanvas && stageCanvas.style) stageCanvas.style.pointerEvents = '';
            if (stageCanvas && stageCanvas.parentElement) {
                stageCanvas.parentElement.style.pointerEvents = '';
            }
        }
        try {
            if (renderer.draw) renderer.draw();
        } catch (e) {
            // 重绘失败不影响下一帧
        }
    }

    /**
     * 混合项目里单独隐藏整个 2D 舞台（背景 + 2D 界面角色）。
     *
     * 2D 画布和 3D 层是两套 canvas：这里隐藏 2D 画布的父容器，
     * 3D 层继续留在下面显示；不修改任何 target 的可见性，也不写入项目。
     * @param {boolean} hidden 是否隐藏 2D 舞台
     */
    apply2dStageVisibilityFor (vm, hidden) {
        if (!vm || !vm.renderer || !vm.renderer.gl) return;
        const canvas = vm.renderer.gl.canvas;
        const wrapper = canvas && canvas.parentElement;
        if (!wrapper || !wrapper.style) return;
        wrapper.style.visibility = hidden ? 'hidden' : '';
    }

    apply2dStageVisibility (hidden) {
        if (!hidden && !this.stage2dHidden) return;
        // 隐藏期间每帧都重申一次，避免渲染器重建画布后把 visibility 还原。
        this.apply2dStageVisibilityFor(this.props.vm, hidden);
        this.stage2dHidden = hidden;
    }

    /**
     * 混合项目里 Ctrl 的归属：默认指针全部归 3D（旋转/缩放/拾取），
     * 按住 Ctrl 才把 2D 画布（界面层角色）的指针事件打开。
     *
     * 这样做不新增任何"模式开关"：Ctrl 只是一个临时修饰键，松开立刻回到 3D。
     * 2D 画布本来就在 3D 层之上（CSS z-index:-1 是 3D 层），所以只要把它的
     * pointer-events 从 none 改回 auto，原版 Scratch 的拖拽/选中逻辑会原样跑，
     * 一行都不用重写，两边引擎的操作习惯都保住。
     * @param {boolean} hybrid 是否混合项目
     */
    applyStagePointerMode (hybrid) {
        if (!hybrid) {
            // 非混合项目交给 applyComposition 还原，这里只把状态清掉
            this.stageCanvasInteractive = null;
            return;
        }
        let stageCanvas = null;
        try {
            stageCanvas = this.props.vm.renderer.gl.canvas;
        } catch (e) {
            stageCanvas = null;
        }
        if (!stageCanvas || !stageCanvas.style) return;
        const interactive = Boolean(this.state.ctrlHeld);
        if (interactive === this.stageCanvasInteractive) return;
        this.stageCanvasInteractive = interactive;
        stageCanvas.style.pointerEvents = interactive ? '' : 'none';
        if (stageCanvas.parentElement) {
            stageCanvas.parentElement.style.pointerEvents = interactive ? '' : 'none';
        }
    }

    handleCtrlKey (e) {
        if (e.key !== 'Control') return;
        const held = e.type === 'keydown';
        if (held === this.state.ctrlHeld) return;
        this.setState({ctrlHeld: held});
    }

    handleWindowBlur () {
        // 切走窗口时收不到 keyup，必须自己松开，否则回来会一直卡在 2D 模式
        if (this.state.ctrlHeld) this.setState({ctrlHeld: false});
    }

    setCanvas (node) {
        this.canvas = node;
        if (!node) return;
        // React 的 onWheel 在部分浏览器上是被动监听，缩放需要 preventDefault 阻止页面滚动
        node.addEventListener('wheel', this.handleWheel, {passive: false});
        if (this.wheelTarget && this.wheelTarget !== node) {
            this.wheelTarget.removeEventListener('wheel', this.handleWheel, {passive: false});
        }
        this.wheelTarget = node;
    }

    setLayer (node) {
        this.layer = node;
    }

    /** 把「3D 空间」分类滚进可视区，避免积木分类多时被挤到栏外 */
    revealToolboxCategory () {
        const toolbox = document.querySelector('.blocklyToolboxDiv');
        if (!toolbox) return;
        const items = Array.from(toolbox.querySelectorAll('[class*="scratchCategoryMenuItem"]'));
        const target = items.filter(item => (item.textContent || '').indexOf('3D') !== -1).pop();
        if (target) {
            // 分类栏本身可能不是直接可滚动的元素，往上找到真正带滚动条的容器
            let node = target.parentElement;
            while (node && node !== document.body) {
                if (node.scrollHeight > node.clientHeight + 4) {
                    node.scrollTop = node.scrollHeight;
                    break;
                }
                node = node.parentElement;
            }
            return;
        }
        if (toolbox.scrollHeight > toolbox.clientHeight) {
            toolbox.scrollTop = toolbox.scrollHeight;
        }
    }

    createEngine () {
        if (this.engine || !this.canvas) return;
        try {
            this.engine = new Sky3dEngine(this.canvas);
            // 上下文丢失是 GPU 侧的事，不会抛异常，只会静默黑屏；
            // 必须监听并留下 SKY-3D-0002，否则用户只会说"突然黑了"。
            if (this.canvas && this.canvas.addEventListener && !this.contextLostHandler) {
                this.contextLostHandler = event => {
                    // 不调用 preventDefault：让浏览器有机会自动恢复
                    reportSkyError({
                        code: SKY_3D_CONTEXT_LOST_CODE,
                        error: new Error('3D 视图的 WebGL 上下文丢失'),
                        action: skyT("3D 引擎上下文"),
                        module: '3d',
                        dedupeKey: 'context-lost',
                        details: {
                            statusMessage: event && event.statusMessage
                        }
                    });
                };
                this.canvas.addEventListener('webglcontextlost', this.contextLostHandler, false);
            }
            // 调试钩子：默认关闭，只有显式打开 __SKY3D_DEBUG 才暴露引擎实例
            if (window.__SKY3D_DEBUG) window.__sky3dEngine = this.engine;
            registerThumbnailEngine(this.engine, this.props.vm);
            this.resizeEngine();
            if (this.layer && typeof ResizeObserver !== 'undefined') {
                this.resizeObserver = new ResizeObserver(() => this.resizeEngine());
                this.resizeObserver.observe(this.layer);
            }
            if (this.state.error) this.setState({error: null});
        } catch (e) {
            // 没有 WebGL 的设备不该白屏，给出可读的提示——并且带错误代码，
            // 让用户反馈时能直接说清是哪一类问题。
            this.engine = null;
            this.setState({error: skyT("当前设备无法创建 WebGL 上下文，3D 视图不可用（{p0}）", {p0: SKY_3D_WEBGL_CODE})});
            reportSkyError({
                code: SKY_3D_WEBGL_CODE,
                error: e instanceof Error ? e : new Error(String(e)),
                action: skyT("3D 引擎初始化"),
                module: '3d',
                dedupeKey: 'engine-init',
                details: {
                    canvas: this.canvas ? `${this.canvas.clientWidth}x${this.canvas.clientHeight}` : 'missing'
                }
            });
            // eslint-disable-next-line no-console
            console.warn('[Sky3d] WebGL 初始化失败', e);
        }
    }

    resizeEngine () {
        if (!this.engine || !this.canvas) return;
        const width = this.canvas.clientWidth;
        const height = this.canvas.clientHeight;
        if (!width || !height) return;
        this.engine.setSize(width, height, window.devicePixelRatio || 1);
    }

    /** 每帧检查场景状态：非 3D 项目时只做一次布尔比较，几乎零开销 */
    loop () {
        if (!this.mounted) return;
        this.rafId = requestAnimationFrame(this.loop.bind(this));
        const vm = this.props.vm;
        if (!vm || !vm.runtime) return;
        const previousVm = this.lastVm;
        const scene = vm.runtime.sky3d;
        const active = Boolean(scene && scene.enabled);
        const hybrid = Boolean(active && scene.mode === 'hybrid');
        const sceneChanged = scene !== this.lastScene;
        if (sceneChanged) {
            // 离开一个隐藏了 2D 舞台的项目时，先把那个项目的舞台还原，
            // 不能只清本地标志，否则旧项目的 drawable 可能一直留在隐藏态。
            if (this.stage2dHidden && previousVm) {
                this.apply2dStageVisibilityFor(previousVm, false);
            }
            this.lastScene = scene;
            // 不同标签页/项目各用各的 2D 舞台显示状态，切换项目时默认重新显示；
            // 否则在 A 项目隐藏舞台后，切到 B 项目会莫名只剩 3D。
            this.stage2dHidden = false;
            if (this.state.hide2dStage) this.setState({hide2dStage: false});
        }
        this.lastVm = vm;
        if (active !== this.state.active) {
            this.setState({active: active});
            if (active) {
                // 分类栏与扩展分类是异步重建的，隔一段时间补几次滚动，直到它出现为止
                [0, 500, 1200, 2200, 3500, 5500].forEach(delay => {
                    setTimeout(this.revealToolboxCategory, delay);
                });
            }
        }
        if (hybrid !== this.state.hybrid) {
            this.setState({hybrid: hybrid});
        }
        // 离开混合项目或切回 2D 时，把“隐藏 2D 舞台”这个视图状态收回，
        // 避免下次进入另一个项目时舞台莫名为空。
        if (!hybrid && this.state.hide2dStage) {
            this.setState({hide2dStage: false});
        }
        // 混合项目才叠两层；纯 3D / 纯 2D 项目保持原样。放在 active 判断之前，
        // 这样从混合项目切回 2D 时也能把透明底和指针穿透还原掉。
        this.applyComposition(hybrid);
        this.applyStagePointerMode(hybrid);
        this.apply2dStageVisibility(hybrid && this.state.hide2dStage && !sceneChanged);
        if (!active) return;
        this.createEngine();
        if (!this.engine) return;
        this.resizeEngine();
        try {
            this.engine.render(vm.runtime);
        } catch (e) {
            // 渲染异常不该拖垮运行中的项目，但也不能只留一句控制台警告。
            // 代码进日志、进最近错误记录，界面不弹浮条（否则每帧一条会刷屏）。
            reportSkyError({
                code: SKY_3D_FRAME_CODE,
                error: e instanceof Error ? e : new Error(String(e)),
                action: skyT("3D 视图绘制"),
                module: '3d',
                dedupeKey: 'frame',
                silent: true
            });
            // eslint-disable-next-line no-console
            console.warn('[Sky3d] 3D 视图绘制失败', e);
        }
        const now = Date.now();
        if (now - this.lastHudAt > HUD_INTERVAL) {
            this.lastHudAt = now;
            this.updateHud(scene);
        }
        // 角色卡片缺图的，后台一张一张补（内部自带限速，不会挤占舞台）
        pumpThumbnails(this.engine, vm);
    }

    updateHud (scene) {
        const camera = scene.camera || CAMERA_DEFAULTS;
        const objects = this.engine ? this.engine.stats.objects : 0;
        const hud = skyT("物体 {p0} · 视角 {p1}° / ", {p0: objects, p1: Math.round(camera.yaw)}) +
            skyT("{p0}° · 距离 {p1} · ", {p0: Math.round(camera.pitch), p1: Math.round(camera.distance)}) +
            `${Math.round(scene.fov || 52)}°`;
        const grid = scene.grid !== false;
        const shadows = scene.shadows !== false;
        const sky = scene.sky !== false;

        // 场景树：3D 角色 + 光源数量，点击角色行即选中。
        // 混合项目里的「界面」是 2D UI 角色，不属于 3D 场景对象；混进来还会被
        // 当成缺省立方体显示成「界面 · 立方体」，点击后切到 UI 角色，语义也不对。
        const editing = this.props.vm.runtime.getEditingTarget ?
            this.props.vm.runtime.getEditingTarget() : null;
        const rows = [];
        this.props.vm.runtime.targets.forEach(target => {
            if (!target || target.isStage || target.visible === false) return;
            const state = target.sky3d || {};
            const is3d = target.kind === '3d' || (target.kind !== '2d' && Boolean(target.sky3d));
            if (!is3d) return;
            const shapeLabel = SHAPE_LABELS[state.shape] || skyT("立方体");
            const name = target.getName ? target.getName() : skyT("角色");
            rows.push({
                id: target.id,
                name: name === shapeLabel ? name : `${name} · ${shapeLabel}`,
                active: Boolean(editing && editing.id === target.id)
            });
        });
        const lights = Array.isArray(scene.lights) ? scene.lights.length : 0;
        const stats = this.engine ? this.engine.stats : {fps: 0, triangles: 0, calls: 0};
        this.setState({
            hud: hud,
            grid: grid,
            shadows: shadows,
            sky: sky,
            objects: rows,
            lights: lights,
            stats: {
                fps: Math.round(stats.fps),
                triangles: stats.triangles,
                calls: stats.calls
            }
        });
    }

    handlePointerDown (e) {
        if (!this.state.active) return;
        const runtime = this.props.vm.runtime;
        const scene = runtime.sky3d;
        if (!scene) return;
        let gizmoAxis = null;
        if (e.button === 0 && !e.shiftKey && this.engine) {
            gizmoAxis = this.engine.beginGizmo(e.clientX, e.clientY, runtime);
        }
        const pan = !gizmoAxis && (e.button === 1 || e.button === 2 || e.shiftKey);
        this.drag = {
            x: e.clientX,
            y: e.clientY,
            startX: e.clientX,
            startY: e.clientY,
            pan: pan,
            gizmo: Boolean(gizmoAxis),
            moved: false,
            pointerId: e.pointerId
        };
        if (e.target.setPointerCapture) {
            try {
                e.target.setPointerCapture(e.pointerId);
            } catch (err) {
                // 某些浏览器不支持，忽略
            }
        }
        e.preventDefault();
    }

    handlePointerMove (e) {
        if (!this.drag || !this.state.active) return;
        const scene = this.props.vm.runtime.sky3d;
        if (!scene) return;
        const dx = e.clientX - this.drag.x;
        const dy = e.clientY - this.drag.y;
        if (Math.abs(dx) + Math.abs(dy) < 1) return;
        this.drag.x = e.clientX;
        this.drag.y = e.clientY;
        this.drag.moved = true;
        if (!this.engine) return;
        if (this.drag.gizmo) {
            this.engine.dragGizmo(e.clientX, e.clientY);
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
        if (!drag || !this.state.active || drag.moved) return;
        if (e.button !== 0 || drag.pan) return;
        const scene = this.props.vm.runtime.sky3d;
        if (!scene || !this.engine) return;
        const targetId = this.engine.pick(e.clientX, e.clientY);
        if (targetId && this.props.vm.setEditingTarget) {
            this.props.vm.setEditingTarget(targetId);
        }
    }

    handleWheel (e) {
        if (!this.state.active) return;
        const scene = this.props.vm.runtime.sky3d;
        if (!scene || !this.engine) return;
        e.preventDefault();
        this.engine.zoom(scene, e.deltaY);
    }

    handleResetCamera () {
        const scene = this.props.vm.runtime.sky3d;
        if (!scene) return;
        const camera = scene.camera || {};
        const reset = Object.assign({}, CAMERA_DEFAULTS);
        Object.keys(reset).forEach(key => {
            camera[key] = reset[key];
        });
        scene.camera = camera;
    }

    handleToggleGrid () {
        const scene = this.props.vm.runtime.sky3d;
        if (!scene) return;
        scene.grid = scene.grid === false;
        this.updateHud(scene);
    }

    handleToggleShadows () {
        const scene = this.props.vm.runtime.sky3d;
        if (!scene) return;
        scene.shadows = scene.shadows === false;
        this.updateHud(scene);
    }

    handleToggleSky () {
        const scene = this.props.vm.runtime.sky3d;
        if (!scene) return;
        scene.sky = scene.sky === false;
        this.updateHud(scene);
    }

    handleToggle2dStage () {
        if (!this.state.hybrid) return;
        this.setState(previous => ({hide2dStage: !previous.hide2dStage}));
    }

    handleTogglePanel () {
        this.setState({showPanel: !this.state.showPanel});
    }

    handleSelectTarget (e) {
        const id = e.currentTarget.getAttribute('data-id');
        if (id && this.props.vm.setEditingTarget) this.props.vm.setEditingTarget(id);
    }

    handleContextMenu (e) {
        e.preventDefault();
    }

    render () {
        const {
            active, hybrid, hide2dStage, hud, error, grid, shadows, sky, showPanel,
            objects, lights, stats
        } = this.state;
        return (
            <div
                className={styles.layer}
                style={{display: active ? 'block' : 'none'}}
                ref={this.setLayer}
                onContextMenu={this.handleContextMenu}
            >
                <canvas
                    className={styles.canvas}
                    ref={this.setCanvas}
                    onPointerDown={this.handlePointerDown}
                    onPointerMove={this.handlePointerMove}
                    onPointerUp={this.handlePointerUp}
                    onPointerCancel={this.handlePointerUp}
                />
                {error ? (
                    <div className={styles.error}>
                        {error}
                    </div>
                ) : null}
                <div className={styles.hud}>
                    <span className={styles.badge}>{'3D'}</span>
                    <span className={styles.hudText}>{hud || skyT("正在初始化渲染器")}</span>
                    <span className={styles.hudDivider} />
                    <button
                        className={grid ? styles.chipActive : styles.chip}
                        type={'button'}
                        onClick={this.handleToggleGrid}
                        title={skyT("地面网格")}
                    >
                        {skyT("网格")}
                    </button>
                    <button
                        className={shadows ? styles.chipActive : styles.chip}
                        type={'button'}
                        onClick={this.handleToggleShadows}
                        title={skyT("实时阴影")}
                    >
                        {skyT("阴影")}
                    </button>
                    <button
                        className={sky ? styles.chipActive : styles.chip}
                        type={'button'}
                        onClick={this.handleToggleSky}
                        title={skyT("物理天空")}
                    >
                        {skyT("天空")}
                    </button>
                    {hybrid ? (
                        <button
                            aria-pressed={!hide2dStage}
                            className={hide2dStage ? styles.chip : styles.chipActive}
                            type={'button'}
                            onClick={this.handleToggle2dStage}
                            title={hide2dStage ?
                                skyT("显示 2D 舞台") :
                                skyT("隐藏 2D 舞台（含 2D 界面角色）")}
                        >
                            {'2D'}
                        </button>
                    ) : null}
                    <button
                        className={styles.resetButton}
                        type={'button'}
                        onClick={this.handleResetCamera}
                    >
                        {skyT("复位视角")}
                    </button>
                </div>
                {showPanel ? (
                    <div className={styles.panel}>
                        <div className={styles.panelHead}>
                            <span>{skyT("场景")}</span>
                            <button
                                className={styles.panelToggle}
                                type={'button'}
                                onClick={this.handleTogglePanel}
                                title={skyT("收起")}
                            >
                                {'–'}
                            </button>
                        </div>
                        <div className={styles.panelBody}>
                            <div className={styles.rowMuted}>{skyT("◉ 相机")}</div>
                            <div className={styles.rowMuted}>{skyT("☀ 主光")}</div>
                            {Array.from({length: lights}, (item, index) => (
                                <div
                                    className={styles.rowMuted}
                                    key={`light-${index}`}
                                >
                                    {skyT("✦ 光源 {p0}", {p0: index + 1})}
                                </div>
                            ))}
                            {objects.map(item => (
                                <button
                                    className={item.active ? styles.rowActive : styles.row}
                                    data-id={item.id}
                                    key={item.id}
                                    type={'button'}
                                    onClick={this.handleSelectTarget}
                                >
                                    {item.name}
                                </button>
                            ))}
                        </div>
                    </div>
                ) : (
                    <button
                        className={styles.panelShow}
                        type={'button'}
                        onClick={this.handleTogglePanel}
                    >
                        {skyT("场景")}
                    </button>
                )}
                <div className={styles.stats}>
                    <span>{`${stats.fps} FPS`}</span>
                    <span className={styles.statDivider} />
                    <span>{skyT("{p0}k 面", {p0: Math.round(stats.triangles / 100) / 10})}</span>
                    <span className={styles.statDivider} />
                    <span>{skyT("{p0} 绘制", {p0: stats.calls})}</span>
                </div>
                <div className={styles.hint}>
                    {skyT("左键旋转 · 右键/Shift 平移 · 滚轮缩放 · 拖三色轴移动选中物体 · 按住 Ctrl 拖拽操作 2D 界面角色")}
                </div>
            </div>
        );
    }
}

Sky3dStage.propTypes = {
    vm: PropTypes.instanceOf(VM).isRequired
};

export default Sky3dStage;
