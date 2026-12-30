/**
 * 3D 角色缩略图。
 *
 * 规则（这一轮按用户要求收紧）：
 *   1. **只在需要时重绘**：模型导入 / 删除 / 切换 / 修改属性（颜色、贴图、缩放）
 *      才会变签名；签名没变就不再重复拍摄。
 *   2. **失败不空转**：同一次失败不会每 650ms 重试一次；只有"模型还在加载"
 *      这种可恢复失败会短间隔重试。
 *   3. **失败要看得见**：失败原因写进 target.thumbnailError，卡片据此显示
 *      "缩略图生成失败"而不是一片空白，代码同时进日志和最近错误记录。
 *   4. 全局限速，一次只拍一张，不跟舞台抢帧。
 */

import {is3dTarget} from './sky-space.js';
import {reportSkyError} from './crash-diagnostics.js';

const CAPTURE_INTERVAL = 650;
// 模型还在加载时的重试间隔；其余失败要等签名变化才重试。
const RETRY_PENDING_MS = 3000;
const THUMB_SIZE = 160;

// targetId -> 上一次拍摄时的状态签名
const signatures = new Map();

let lastCaptureAt = 0;
// 舞台组件注册进来的引擎；导出前 flush 时用它同步补拍，
// 避免"用户改完模型立刻导出，包里还是旧缩略图"。
let activeEngine = null;
let activeVm = null;

/**
 * 影响外观的状态签名。模型数据长度也算进签名里，
 * 这样"同一个 id、换了模型内容"也能触发重拍。
 * @param {object} target 角色
 * @returns {string} 签名
 */
const signatureOf = target => {
    const state = target.sky3d || {};
    const models = (target.models || []).map(item => (
        item ? `${item.id}:${item.type || ''}:${String(item.data || '').length}` : ''
    )).join('|');
    const textures = (target.textures || []).map(item => (
        item ? `${item.id}:${item.assetId || item.md5ext || ''}` : ''
    )).join('|');
    return JSON.stringify([
        state.shape,
        state.modelId,
        state.textureId,
        state.textureMode,
        state.color,
        state.metalness,
        state.roughness,
        state.scale,
        target.visible !== false,
        models,
        textures
    ]);
};

/**
 * 主动把某个角色的缩略图标记为"需要重拍"。
 * 画室改完模型后调用，避免"改了内容但签名没变"导致卡片一直显示旧图。
 * @param {object} target 角色
 * @returns {void}
 */
const markThumbnailDirty = target => {
    if (!target || !target.id) return;
    signatures.delete(target.id);
    if (target.thumbnailError) delete target.thumbnailError;
    // 当前模型的缩略图已过期；其它模型的图仍可能有效，等切换时再重拍。
    const state = target.sky3d || {};
    if (target.modelThumbnails && state.modelId) {
        delete target.modelThumbnails[state.modelId];
    }
};

/**
 * 切换模型/追加模型前，先把“还挂在屏幕上”的当前模型补拍一张。
 * 离屏队列只认识“现在的模型”，切走之后旧模型就再也轮不到它；
 * 在这里先留图，模型清单才不会出现“用过的模型仍然空着”。
 * @param {object} target 角色
 * @returns {string|null} 拍到的 dataURL
 */
const captureCurrentModelThumbnail = target => {
    if (!activeEngine || !target) return null;
    const models = Array.isArray(target.models) ? target.models : [];
    if (!models.length) return null;
    const state = target.sky3d || {};
    const current = models.filter(model => model && model.id === state.modelId)[0] || models[0];
    if (!current || !current.id) return null;
    if (target.modelThumbnails && target.modelThumbnails[current.id]) return null;
    let url = null;
    try {
        url = activeEngine.captureTarget(target, THUMB_SIZE);
    } catch (e) {
        url = null;
    }
    if (!url) return null;
    if (!target.modelThumbnails || typeof target.modelThumbnails !== 'object') {
        target.modelThumbnails = {};
    }
    target.modelThumbnails[current.id] = url;
    return url;
};

/**
 * 读盘回灌后把签名记为"当前"。
 * 不回填的话，下一帧会把刚读回来的缩略图当成过期图重拍，
 * 用户会看到角色卡片先显示包内图、再闪一下新图。
 * @param {object} target 角色
 * @returns {void}
 */
const markThumbnailCurrent = target => {
    if (!target || !target.id) return;
    signatures.set(target.id, signatureOf(target));
    if (target.thumbnailError) delete target.thumbnailError;
};

/**
 * 舞台组件创建/销毁引擎时登记，供导出前同步补拍。
 * @param {object|null} engine 3D 引擎
 * @param {object|null} vm 虚拟机
 * @returns {void}
 */
const registerThumbnailEngine = (engine, vm) => {
    activeEngine = engine || null;
    activeVm = vm || null;
};

/**
 * 舞台卸载时解除登记；只清自己注册的那一份，避免误伤新舞台。
 * @param {object} engine 3D 引擎
 * @returns {void}
 */
const unregisterThumbnailEngine = engine => {
    if (activeEngine !== engine) return;
    activeEngine = null;
    activeVm = null;
};

/**
 * 每帧调用一次：挑一个需要重拍的角色拍一张，然后收工。
 * @param {object} engine 3D 引擎实例
 * @param {object} vm 虚拟机
 * @param {boolean} [force] 忽略 650ms 限速（导出前 flush 使用）
 * @returns {boolean} 本次是否真的处理了一个角色
 */
const pumpThumbnails = (engine, vm, force) => {
    if (!engine || !vm || !vm.runtime) return false;
    const now = Date.now();
    if (!force && now - lastCaptureAt < CAPTURE_INTERVAL) return false;

    const targets = vm.runtime.targets || [];
    // 已经删掉的角色不必再留签名
    if (signatures.size > targets.length) {
        const alive = new Set(targets.map(target => target.id));
        Array.from(signatures.keys()).forEach(id => {
            if (!alive.has(id)) signatures.delete(id);
        });
    }

    let pending = null;
    for (let i = 0; i < targets.length; i++) {
        const target = targets[i];
        if (!target || target.isStage) continue;
        if (target.isOriginal === false) continue;
        if (!is3dTarget(target, vm.runtime)) continue;
        if (!engine.hasObject(target.id)) continue;
        const signature = signatureOf(target);
        const lastSignature = signatures.get(target.id);

        if (target.thumbnail && lastSignature === signature) continue;

        // 同一签名已经失败过：不再空转。模型还在加载的例外，短间隔重试。
        if (!target.thumbnail && lastSignature === signature) {
            const failure = target.thumbnailError;
            if (failure && failure.code !== 'SKY-3D-0031') continue;
            if (failure && failure.code === 'SKY-3D-0031' &&
                now - (failure.at || 0) < RETRY_PENDING_MS) continue;
        }

        pending = {target: target, signature: signature};
        break;
    }
    if (!pending) return false;

    lastCaptureAt = now;
    signatures.set(pending.target.id, pending.signature);

    let url = null;
    try {
        url = engine.captureTarget(pending.target, THUMB_SIZE);
    } catch (e) {
        // 引擎内部已经把失败原因写进 thumbnailError 的情况走不到这里；
        // 能走到这里说明 captureTarget 自己抛了，属于没兜住的路径。
        pending.target.thumbnailError = {
            code: 'SKY-3D-0030',
            message: `缩略图生成抛出异常：${e && e.message ? e.message : e}`,
            at: now
        };
        reportSkyError({
            code: 'SKY-3D-0030',
            error: e instanceof Error ? e : new Error(String(e)),
            action: '3D 缩略图',
            module: '3d',
            dedupeKey: `thumb-crash:${pending.target.id}`,
            silent: true
        });
        url = null;
    }
    pending.target.thumbnail = url || null;
    pending.target.thumbnailSource = url ? 'engine' : null;
    // 每个模型单独留一张图，造型清单不必“切过去才看得到”。
    // 模型 id 可能因为老项目/手改存档缺失，按渲染侧口径回落到第一项。
    if (url) {
        const models = Array.isArray(pending.target.models) ? pending.target.models : [];
        const state = pending.target.sky3d || {};
        const current = models.filter(model => model && model.id === state.modelId)[0] || models[0];
        if (current && current.id) {
            if (!pending.target.modelThumbnails || typeof pending.target.modelThumbnails !== 'object') {
                pending.target.modelThumbnails = {};
            }
            pending.target.modelThumbnails[current.id] = url;
        }
    }
    // 让角色列表重画（false：缩略图不算项目改动，不该点亮"未保存"）
    if (vm.emitTargetsUpdate) vm.emitTargetsUpdate(false);
    return true;
};

/**
 * 导出前同步补拍所有待生成/待更新的缩略图。
 * 只在舞台还挂着时有效；模型仍在加载的角色会被 captureTarget 记成
 * SKY-3D-0031 并停止，等下次打开/加载完成后再由常规循环补。
 * @param {object} vm 虚拟机
 * @returns {number} 本次补拍数量
 */
const flushThumbnails = vm => {
    if (!activeEngine || activeVm !== vm) return 0;
    let captured = 0;
    // 上限防御：正常项目几十个角色，避免异常签名抖动导致死循环。
    while (captured < 50 && pumpThumbnails(activeEngine, vm, true)) {
        captured++;
    }
    return captured;
};

export {
    captureCurrentModelThumbnail,
    flushThumbnails,
    markThumbnailCurrent,
    markThumbnailDirty,
    pumpThumbnails,
    registerThumbnailEngine,
    signatureOf as thumbnailSignature,
    THUMB_SIZE,
    unregisterThumbnailEngine
};
