/**
 * 空间闸门（Space Gate）：所有"把东西塞进某个角色"的入口都必须先过这里。
 *
 * 背景：SKY 3D 把角色硬分成两层——`ui`（2D 界面，原版 Scratch 渲染）和
 * `content`（3D 内容，引擎渲染）。但 Scratch 的拖拽通道是跨角色的：
 * 背包里的代码 / 造型可以拖到任意角色卡片上，积木可以拖到另一个角色，
 * 项目还能整包导入。只要少挡一个入口，2D 角色就会吃到 3D 数据，
 * 或者在 3D 角色身上长出一堆永远不显示的造型。
 *
 * 设计原则：
 *   1. 单一函数 `canAccept`，所有入口只调它，判定逻辑不许在组件里复制；
 *   2. 拒绝必须带**能读懂的原因**，静默丢弃是最坏结果；
 *   3. 拿不准的时候放行（`unknown` 载荷），宁可少挡也不要误伤 Scratch 原有功能。
 */

import {canHaveAsset, spaceKeyOf} from './space-capabilities';
import {SPACE_CONTENT, SPACE_UI} from './sky-space';

/** 3D 积木的 opcode 前缀（扩展 id + 下划线） */
const OPCODE_3D_PREFIX = 'sky3d_';

/** 载荷类型 */
const PAYLOAD = {
    CODE: 'code',
    COSTUME: 'costume',
    BACKDROP: 'backdrop',
    SOUND: 'sound',
    SPRITE: 'sprite',
    MODEL: 'model',
    TEXTURE: 'texture'
};

const REASON_TEXT = {
    'code-3d-to-2d': '这段积木里有 3D 积木，2D 角色用不了。要控制 3D 物体，请把积木放在 3D 角色上。',
    'code-2d-to-3d': '3D 角色只显示引擎里的模型，原版 Scratch 积木对它不起作用。请把这段积木放到 2D 角色上。',
    'costume-to-3d': '3D 角色没有造型，它显示的是模型。想换外观请到 3D 画室换模型或贴图。',
    'model-to-2d': '2D 角色不能使用 3D 模型，模型只能挂到 3D 角色上。',
    'sprite-3d-to-2d': '这是 3D 角色，纯 2D 项目里放不下。需要 3D 内容请用「新建作品 → SKY 3D」。',
    'sprite-2d-to-3d': '这是 2D 角色，纯 3D 项目里只渲染模型，它不会显示出来。要加界面层请用「新建作品 → SKY 3D」。'
};

const ok = () => ({ok: true, reason: ''});
const deny = code => ({ok: false, code: code, reason: REASON_TEXT[code] || '这个内容不能放到当前角色上。'});

/**
 * 一段积木属于哪个空间。
 * @param {string|object} blocks 积木 XML 字符串，或积木对象 / 数组 / 对象字典
 * @returns {'content'|'ui'|'empty'|'unknown'} 空间
 */
const codeSpaceOf = blocks => {
    if (blocks === null || typeof blocks === 'undefined') return 'unknown';
    let text;
    if (typeof blocks === 'string') {
        text = blocks;
    } else {
        try {
            text = JSON.stringify(blocks);
        } catch (e) {
            return 'unknown';
        }
    }
    if (typeof text !== 'string' || text.length === 0) return 'empty';
    return text.indexOf(OPCODE_3D_PREFIX) === -1 ? SPACE_UI : SPACE_CONTENT;
};

/*
 * 判断某个载荷能不能塞进某个角色。
 *
 * options.target      目标角色（RenderedTarget 或 redux 里的 sprite 对象）
 * options.runtime     运行时（用来判断项目类型）
 * options.payloadType 载荷类型，见 PAYLOAD
 * options.payload     载荷本身（代码 XML / 角色空间字符串等）
 *
 * 返回 {ok, code, reason}；ok 为 false 时 code 是内部原因标识，reason 是给用户看的文案。
 */
const canAccept = ({target, runtime, payloadType, payload}) => {
    if (!target) return ok();
    const space = spaceKeyOf(target, runtime);

    // 声音：跨空间通用，永远放行（也是唯一允许的通用资产）
    if (payloadType === PAYLOAD.SOUND) return ok();

    if (payloadType === PAYLOAD.CODE) {
        const codeSpace = codeSpaceOf(payload);
        if (codeSpace === 'unknown' || codeSpace === 'empty') return ok();
        if (codeSpace === SPACE_CONTENT && space !== 'content') return deny('code-3d-to-2d');
        if (codeSpace === SPACE_UI && space === 'content') return deny('code-2d-to-3d');
        return ok();
    }

    if (payloadType === PAYLOAD.SPRITE) {
        // 角色载荷：payload 直接是它的空间（'content' / 'ui' / null 表示未知）
        if (payload !== SPACE_CONTENT && payload !== SPACE_UI) return ok();
        const scene = runtime && runtime.sky3d;
        const pure3d = Boolean(scene && scene.mode !== 'hybrid');
        if (payload === SPACE_CONTENT && !scene) return deny('sprite-3d-to-2d');
        if (payload === SPACE_UI && pure3d) return deny('sprite-2d-to-3d');
        return ok();
    }

    // 造型：只有界面层和舞台能用。舞台收到造型会新建一个 2D 角色，也算合法。
    if (payloadType === PAYLOAD.COSTUME) {
        return space === 'content' ? deny('costume-to-3d') : ok();
    }

    // 背景：舞台永远是界面层，背景永远属于 2D
    if (payloadType === PAYLOAD.BACKDROP) return ok();

    // 模型 / 贴图：只有内容层能用
    if (payloadType === PAYLOAD.MODEL || payloadType === PAYLOAD.TEXTURE) {
        if (space === 'content' && canHaveAsset(space, payloadType)) return ok();
        return deny('model-to-2d');
    }

    return ok();
};

/**
 * 给用户看的提示（拒绝时用）。
 * @param {object} verdict canAccept 的结果
 * @returns {string} 提示文案
 */
const reasonOf = verdict => (verdict && verdict.reason) || '';

export {
    PAYLOAD,
    OPCODE_3D_PREFIX,
    codeSpaceOf,
    canAccept,
    reasonOf
};

// 自动化验证入口：把闸门原样挂到 window，脚本断言的就是 UI 里跑的同一个函数
/* eslint-disable no-undef */
if (typeof window !== 'undefined') {
    window.__skySpaceGate = {
        PAYLOAD,
        codeSpaceOf,
        canAccept,
        reasonOf
    };
}
/* eslint-enable no-undef */
