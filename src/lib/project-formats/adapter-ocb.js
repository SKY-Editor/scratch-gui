/* eslint-disable no-use-before-define */
// convertBlock 与 convertStack 互相递归（积木要转换它的子栈，子栈又回到积木），
// 无法靠调整定义顺序消掉 no-use-before-define。

import md5 from 'js-md5';
import {collectAssets, indexByFileName} from './asset-source';
import {BINARY_TARGETS, OPCODE_MAP, VALUE_TRANSLATORS} from './ocb-blocks';
import {OE_GENERIC_META} from './oe-generic-opcodes';

/**
 * ObcEditor / OpenWarp 的 .ocb 容器适配（ocbFormatVersion 2）。
 *
 * 容器结构：
 *   project.json              清单：ocbFormatVersion / mode(2d|3d) / stage / roles /
 *                             windows / messages / settings / meta
 *   Sprite/Code/{roleId}.json 单个角色的脚本：blocks.scripts[].blocks[] 为「扁平堆叠数组」，
 *                             C 型积木的子树放在 substacks.SUB / SUB2 里
 *   Images/*.svg|png          素材，文件名即角色造型的 file 字段
 *
 * 与 sb3 的三大差异，正是本适配器要抹平的地方：
 *   1. opcode 命名不同（event_when_run / motion_add_x / looks_set_ghost …），
 *      需要按 ocb-blocks.js 的映射表翻译；
 *   2. 积木不是「id -> block」的字典 + next/parent 链，而是嵌套的数组，
 *      需要重建 next/parent 与 SUBSTACK 输入；
 *   3. 输入/菜单是裸字符串（inputs.DEG = "15"、menus.NAME = "分数"），
 *      需要包成 sb3 的 primitive 数组，菜单要生成影子积木，变量/数组/广播要挂到字段上。
 *
 * 3D、联机、MIDI、文件、命令行等 OCB 专属积木没有 Scratch 语义，
 * 统一降级为注释留在原脚本位置，既不丢失信息，也不会让工程一运行就报错。
 */

const OCB_VERSION_MAX = 2;
const DEFAULT_BACKDROP_SIZE = {width: 480, height: 360};

/**
 * 把 OE 的 opcode 解析成「翻译规格」。
 * 优先用手写的精确映射，其次回落到数据驱动的通用规格（oespec 扩展，
 * 文案/参数照抄 OE，行为先做空实现），保证没有任何一块 OE 积木被丢弃。
 * @param {string} opcode OE 的 opcode
 * @returns {object|null} 规格
 */
const resolveSpec = opcode => {
    const spec = OPCODE_MAP[opcode];
    if (spec) return spec;
    if (!Object.prototype.hasOwnProperty.call(OE_GENERIC_META, opcode)) return null;
    const meta = OE_GENERIC_META[opcode] || {};
    return {
        opcode: `oespec_${opcode}`,
        generic: true,
        shape: meta.s || 'stack',
        args: meta.a || []
    };
};
const INTERNAL_ROLE_PREFIX = 'host_';
const IMAGE_PREFIX = 'Images/';
const TEXT_ENCODER = typeof TextEncoder === 'undefined' ? null : new TextEncoder();

// 这些目标 opcode 是布尔型，作为输入嵌入时必须用 [2, id] 而不是 [3, id, shadow]
const BOOLEAN_OPCODES = new Set([
    'operator_lt',
    'operator_gt',
    'operator_equals',
    'operator_and',
    'operator_or',
    'operator_not',
    'operator_contains',
    'sensing_touchingobject',
    'sensing_touchingcolor',
    'sensing_coloristouchingcolor',
    'sensing_keypressed',
    'sensing_mousedown',
    'sensing_of',
    'data_listcontainsitem',
    'data_listcontainsitem'
]);

const NUMERIC_PATTERN = /^-?\d+(\.\d+)?$/;
const ASSET_EXTENSION_PATTERN = /\.(svg|png|jpe?g|gif|bmp|mp3|wav)$/i;

/**
 * 是否为 OCB 的积木对象。
 * @param {*} value 任意值
 * @returns {boolean} 是否积木
 */
const isOcbBlock = value => Boolean(value) && typeof value === 'object' &&
    typeof value.opcode === 'string';

/**
 * 安全取数字。
 * @param {*} value 原值
 * @param {number} fallback 默认值
 * @returns {number} 数字
 */
const toNumber = (value, fallback) => (
    typeof value === 'number' && Number.isFinite(value) ? value : fallback
);

/**
 * 取路径中的文件名。
 * @param {string} path 路径
 * @returns {string} 文件名
 */
const baseName = path => {
    const normalized = String(path || '').replace(/\\/g, '/');
    const slash = normalized.lastIndexOf('/');
    return slash === -1 ? normalized : normalized.substring(slash + 1);
};

/**
 * 取扩展名（小写，不含点）。
 * @param {string} name 文件名
 * @returns {string} 扩展名
 */
const extensionOf = name => {
    const matched = ASSET_EXTENSION_PATTERN.exec(String(name || ''));
    return matched ? matched[0].substring(1).toLowerCase() : '';
};

/**
 * 解码字节为文本（只用于读 SVG 头部的 viewBox / width / height）。
 * 某些运行环境没有 TextDecoder，这里给一个按字节直读的兜底，
 * 头部标签都是 ASCII，够用。
 * @param {Uint8Array} bytes 字节
 * @returns {string} 文本
 */
const decodeText = bytes => {
    if (typeof TextDecoder !== 'undefined') return new TextDecoder('utf-8').decode(bytes);
    let text = '';
    for (let i = 0; i < bytes.length; i++) text += String.fromCharCode(bytes[i]);
    return text;
};

/**
 * 读取图片的像素尺寸，用于推算旋转中心。
 * SVG 取 viewBox / width+height，PNG 取 IHDR，其余按 480x360 兜底。
 * @param {Uint8Array} bytes 图片字节
 * @param {string} ext 扩展名
 * @returns {{width: number, height: number}} 尺寸
 */
const readImageSize = (bytes, ext) => {
    if (!bytes || !bytes.length) return DEFAULT_BACKDROP_SIZE;

    if (ext === 'png' && bytes.length > 24) {
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const width = view.getUint32(16, false);
        const height = view.getUint32(20, false);
        if (width > 0 && height > 0) return {width: width, height: height};
    }

    if (ext === 'svg') {
        const text = decodeText(bytes);
        const viewBox = /viewBox\s*=\s*["']([^"']+)["']/i.exec(text);
        if (viewBox) {
            const parts = viewBox[1].trim()
                .split(/[\s,]+/)
                .map(Number);
            if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
                return {width: parts[2], height: parts[3]};
            }
        }
        const widthMatch = /\bwidth\s*=\s*["']\s*([\d.]+)/i.exec(text);
        const heightMatch = /\bheight\s*=\s*["']\s*([\d.]+)/i.exec(text);
        if (widthMatch && heightMatch) {
            const width = Number(widthMatch[1]);
            const height = Number(heightMatch[1]);
            if (width > 0 && height > 0) return {width: width, height: height};
        }
    }

    return DEFAULT_BACKDROP_SIZE;
};

/**
 * 生成一张纯色背景图（OCB 没有背景概念，给舞台补一张，避免导入后舞台全黑/空）。
 * @param {string} color 颜色
 * @returns {Uint8Array} SVG 字节
 */
const createBackdropSvg = color => {
    const {width, height} = DEFAULT_BACKDROP_SIZE;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"` +
        ` viewBox="0 0 ${width} ${height}">` +
        `<rect width="${width}" height="${height}" fill="${color}"/></svg>`;
    if (TEXT_ENCODER) return TEXT_ENCODER.encode(svg);
    const bytes = new Uint8Array(svg.length);
    for (let i = 0; i < svg.length; i++) bytes[i] = svg.charCodeAt(i) & 0xFF;
    return bytes;
};

/**
 * 把 OCB 的变量表（可能是 {name: value} 或 {id: {name, value}}）转成 sb3 的 {id: [name, value]}。
 * @param {object} raw 原始变量表
 * @param {number} seed id 前缀
 * @returns {{table: object, byName: Map<string, string>}} 转换结果与名字索引
 */
const convertVariables = (raw, seed) => {
    const table = {};
    const byName = new Map();
    if (!raw || typeof raw !== 'object') return {table, byName};

    let index = 0;
    Object.keys(raw).forEach(key => {
        const value = raw[key];
        let name = key;
        let stored = value;

        if (Array.isArray(value) && value.length >= 2) {
            name = String(value[0]);
            stored = value[1];
        } else if (value && typeof value === 'object' && typeof value.name === 'string') {
            name = value.name;
            stored = typeof value.value === 'undefined' ? '' : value.value;
        }

        const id = `ocb${seed}_var_${index++}`;
        table[id] = [name, stored === null || typeof stored === 'undefined' ? 0 : stored];
        byName.set(name, id);
    });

    return {table, byName};
};

/**
 * 把 OCB 的造型描述符转成 sb3 造型，并把字节按 md5 命名收进输出素材表。
 * @param {object} costume OCB 造型 {name, file}
 * @param {object} ctx 转换上下文
 * @param {object} target 目标 target（原地写入 costumes）
 * @returns {boolean} 是否成功
 */
const appendCostume = (costume, ctx, target) => {
    if (!costume || typeof costume !== 'object') return false;
    const rawFile = String(costume.file || costume.name || '');
    if (!rawFile) return false;

    const fileName = baseName(rawFile);
    const bytes = ctx.sourceAssets.get(fileName.toLowerCase());
    if (!bytes || !bytes.length) {
        ctx.missing.push({target: target.name, asset: costume.name || fileName, fileName: fileName});
        return false;
    }

    const ext = extensionOf(fileName) || 'png';
    const dataFormat = ext === 'jpg' ? 'jpeg' : ext;
    const hash = md5(bytes);
    const md5ext = `${hash}.${dataFormat}`;
    const size = readImageSize(bytes, ext);

    ctx.outAssets.set(md5ext.toLowerCase(), bytes);
    target.costumes.push({
        name: String(costume.name || fileName.replace(ASSET_EXTENSION_PATTERN, '') || '造型'),
        assetId: hash,
        dataFormat: dataFormat,
        md5ext: md5ext,
        rotationCenterX: size.width / 2,
        rotationCenterY: size.height / 2,
        bitmapResolution: ext === 'png' ? 2 : 1
    });
    return true;
};

/**
 * 把 OCB 的声音描述符转成 sb3 声音。
 * @param {object} sound OCB 声音 {name, file}
 * @param {object} ctx 转换上下文
 * @param {object} target 目标 target（原地写入 sounds）
 * @returns {boolean} 是否成功
 */
const appendSound = (sound, ctx, target) => {
    if (!sound || typeof sound !== 'object') return false;
    const fileName = baseName(String(sound.file || sound.name || ''));
    if (!fileName) return false;

    const ext = extensionOf(fileName);
    const dataFormat = ext === 'wave' ? 'wav' : ext;
    if (dataFormat !== 'wav' && dataFormat !== 'mp3') {
        ctx.missing.push({target: target.name, asset: sound.name || fileName, fileName: fileName});
        return false;
    }

    const bytes = ctx.sourceAssets.get(fileName.toLowerCase());
    if (!bytes || !bytes.length) {
        ctx.missing.push({target: target.name, asset: sound.name || fileName, fileName: fileName});
        return false;
    }

    const hash = md5(bytes);
    const md5ext = `${hash}.${dataFormat}`;
    ctx.outAssets.set(md5ext.toLowerCase(), bytes);
    target.sounds.push({
        name: String(sound.name || fileName.replace(ASSET_EXTENSION_PATTERN, '') || '声音'),
        assetId: hash,
        dataFormat: dataFormat,
        md5ext: md5ext,
        rate: 44100,
        sampleCount: 0
    });
    return true;
};

/**
 * 生成 sb3 的 primitive 输入值。
 * @param {*} value 裸值
 * @returns {Array} [1, [type, text]]
 */
const makePrimitive = value => {
    if (value === null || typeof value === 'undefined') return [1, [10, '']];
    const text = String(value);
    const trimmed = text.trim();
    if (trimmed !== '' && NUMERIC_PATTERN.test(trimmed)) return [1, [4, text]];
    return [1, [10, text]];
};

/**
 * 把不可翻译的积木描述成一句人话，写进注释。
 * @param {object} block OCB 积木
 * @returns {string} 描述
 */
const describeBlock = block => {
    const inputs = block.inputs || {};
    const details = Object.keys(inputs)
        .filter(key => !isOcbBlock(inputs[key]))
        .map(key => `${key}=${String(inputs[key])}`)
        .join(', ');
    return details ? `${block.opcode}（${details}）` : block.opcode;
};

/**
 * 创建一个适配器实例级别的转换上下文。
 * @param {object} options 选项
 * @returns {object} 上下文
 */
const createContext = options => ({
    blocks: {},
    comments: {},
    sourceAssets: options.sourceAssets,
    outAssets: new Map(),
    missing: [],
    notes: [],
    seq: 0,
    counters: {block: 0, comment: 0, shadow: 0},
    globalVariables: new Map(),
    globalLists: new Map(),
    broadcasts: new Map(),
    ensureVariable: null,
    ensureList: null,
    pendingCommentText: ''
});

/**
 * 为一个 target 建立变量/数组的作用域解析器。
 * 先找本角色已声明的同名项，再回落到舞台的全局项，最后才新建，
 * 避免不同角色里的同名局部变量被错误地指向同一份数据。
 * @param {object} target 目标 target
 * @param {object} ctx 上下文
 * @returns {{var: Function, list: Function}} 解析器
 */
const createScope = (target, ctx) => {
    const varIds = new Map();
    const listIds = new Map();

    Object.keys(target.variables || {}).forEach(id => {
        varIds.set(String(target.variables[id][0]), id);
    });
    Object.keys(target.lists || {}).forEach(id => {
        listIds.set(String(target.lists[id][0]), id);
    });

    return {
        var: name => {
            if (varIds.has(name)) return varIds.get(name);
            const globalId = ctx.globalVariables.get(name);
            if (globalId) return globalId;
            ctx.seq += 1;
            const id = `ocb_var_${ctx.seq}`;
            target.variables[id] = [name, 0];
            varIds.set(name, id);
            return id;
        },
        list: name => {
            if (listIds.has(name)) return listIds.get(name);
            const globalId = ctx.globalLists.get(name);
            if (globalId) return globalId;
            ctx.seq += 1;
            const id = `ocb_list_${ctx.seq}`;
            target.lists[id] = [name, []];
            listIds.set(name, id);
            return id;
        }
    };
};

/**
 * 分配一个全局唯一的 sb3 积木 id。
 * @param {object} ctx 上下文
 * @param {string} [hint] OCB 原始 id
 * @returns {string} 唯一 id
 */
const nextBlockId = (ctx, hint) => {
    ctx.counters.block += 1;
    const suffix = ctx.counters.block;
    const cleaned = String(hint || '').replace(/[^\w.-]/g, '');
    return cleaned ? `${cleaned}_${suffix}` : `ocb_block_${suffix}`;
};

/**
 * 生成影子（菜单）积木。
 * @param {object} ctx 上下文
 * @param {object} menuDef 菜单定义
 * @param {string} value 选中值
 * @param {string} parentId 所属积木 id
 * @returns {string} 影子积木 id
 */
const createShadow = (ctx, menuDef, value, parentId) => {
    ctx.counters.shadow += 1;
    const id = `ocb_shadow_${ctx.counters.shadow}`;
    ctx.blocks[id] = {
        opcode: menuDef.opcode,
        next: null,
        parent: parentId || null,
        inputs: {},
        fields: {
            [menuDef.field]: [String(value), null]
        },
        shadow: true,
        topLevel: false
    };
    return id;
};

/**
 * 从菜单/输入表里取一个键的值。
 * OCB 各版本对同一个下拉的键名有过微调（NAME / VARIABLE / SOUND / SOUND_MENU …），
 * 因此除精确匹配外，再补一条「只有一个候选项就直接采用」的兜底，
 * 避免因为键名漂移把用户的造型、变量、声音选择整体丢掉。
 * @param {object} source 菜单或输入表
 * @param {string} key 期望的键
 * @returns {{found: boolean, value: *}} 取值结果
 */
const pickValue = (source, key) => {
    if (source && Object.prototype.hasOwnProperty.call(source, key)) {
        return {found: true, value: source[key]};
    }
    const keys = source ? Object.keys(source) : [];
    if (keys.length === 1) return {found: true, value: source[keys[0]]};
    return {found: false, value: null};
};

/**
 * 把 OCB 输入值转成 sb3 输入数组。
 * 裸值 → primitive；积木 → [2, id]（布尔）或 [3, id, shadow]（其他）。
 * @param {*} raw 原始输入
 * @param {object} ctx 上下文
 * @param {string} ownerId 所属积木 id
 * @returns {Array|null} sb3 输入
 */
const buildInput = (raw, ctx, ownerId) => {
    if (isOcbBlock(raw)) {
        const spec = resolveSpec(raw.opcode);
        const childId = convertBlock(raw, ctx, ownerId);
        if (!childId) {
            // 嵌套积木无法翻译时，同样要在脚本注释里留痕，而不是只留个空输入
            const note = describeBlock(raw);
            ctx.notes.push(note);
            if (ctx.stackNotes) ctx.stackNotes.push(note);
            return null;
        }
        if (spec && (BOOLEAN_OPCODES.has(spec.opcode) || spec.shape === 'boolean')) return [2, childId];
        return [3, childId, [4, '']];
    }
    if (Array.isArray(raw)) return raw;
    return makePrimitive(raw);
};

/**
 * 翻译下拉值。
 * @param {object} spec 映射定义
 * @param {string} key 字段名
 * @param {string} value 原值
 * @returns {string} 目标值
 */
const translateField = (spec, key, value) => {
    const translatorName = spec.translate && spec.translate[key];
    const translator = translatorName && VALUE_TRANSLATORS[translatorName];
    if (translator && Object.prototype.hasOwnProperty.call(translator, value)) {
        return translator[value];
    }
    return String(value === null || typeof value === 'undefined' ? '' : value);
};

/**
 * 变量/数组/广播字段写入。
 * @param {object} block 目标积木
 * @param {string} fieldName 字段名
 * @param {string} name 名字
 * @param {string} id 对应 id
 * @returns {void}
 */
const setReferenceField = (block, fieldName, name, id) => {
    block.fields[fieldName] = [name, id];
};

/**
 * 处理变参运算：OCB 的 A..E 折叠成 Scratch 的二元左结合链。
 * @param {object} ocb OCB 积木
 * @param {string} targetOpcode 目标 opcode
 * @param {object} ctx 上下文
 * @param {string|null} parentId 父积木
 * @returns {string|null} 最外层积木 id
 */
const convertVariadic = (ocb, targetOpcode, ctx, parentId) => {
    const names = BINARY_TARGETS[targetOpcode] || ['NUM1', 'NUM2'];
    const inputs = ocb.inputs || {};
    const slots = ['A', 'B', 'C', 'D', 'E'];
    const isBoolean = targetOpcode === 'operator_and' || targetOpcode === 'operator_or';

    const parts = slots
        .map(slot => inputs[slot])
        .filter(value => {
            if (value === null || typeof value === 'undefined') return false;
            if (isOcbBlock(value)) return true;
            return String(value).trim() !== '';
        });

    if (!parts.length) parts.push('');
    if (parts.length === 1) parts.push('');

    let accId = null;
    let firstId = null;

    for (let i = 1; i < parts.length; i++) {
        const id = nextBlockId(ctx, `${ocb.id || 'variadic'}_${i}`);
        const block = {
            opcode: targetOpcode,
            next: null,
            parent: i === 1 ? (parentId || null) : accId,
            inputs: {},
            fields: {},
            shadow: false,
            topLevel: false
        };
        ctx.blocks[id] = block;

        const left = i === 1 ? parts[0] : null;
        if (i === 1) {
            const built = buildInput(left, ctx, id);
            if (built) block.inputs[names[0]] = built;
        } else if (accId) {
            ctx.blocks[accId].parent = id;
            block.inputs[names[0]] = isBoolean ? [2, accId] : [3, accId, [4, '']];
        }

        const right = buildInput(parts[i], ctx, id);
        if (right) block.inputs[names[1]] = right;

        accId = id;
        if (!firstId) firstId = id;
    }

    return firstId;
};

/**
 * 把一个 OCB 积木翻译成 sb3 积木，并递归处理它的输入与子栈。
 * @param {object} ocb OCB 积木
 * @param {object} ctx 上下文
 * @param {string|null} parentId 父积木 id
 * @param {object} [placement] 顶层坐标 {x, y}
 * @returns {string|null} 新积木 id，不支持时返回 null
 */
const convertBlock = (ocb, ctx, parentId, placement) => {
    if (!ocb || typeof ocb !== 'object') return null;
    const spec = resolveSpec(ocb.opcode);
    if (!spec) return null;

    if (spec.variadic) {
        const id = convertVariadic(ocb, spec.variadic, ctx, parentId);
        if (id && placement) {
            const block = ctx.blocks[id];
            block.topLevel = true;
            block.x = toNumber(placement.x, 0);
            block.y = toNumber(placement.y, 0);
        }
        return id;
    }

    const id = nextBlockId(ctx, ocb.id);
    const block = {
        opcode: spec.opcode,
        next: null,
        parent: parentId || null,
        inputs: {},
        fields: {},
        shadow: false,
        topLevel: false
    };
    if (placement) {
        block.topLevel = true;
        block.x = toNumber(placement.x, 0);
        block.y = toNumber(placement.y, 0);
    }
    ctx.blocks[id] = block;

    const inputs = ocb.inputs || {};
    const menus = ocb.menus || {};

    if (spec.generic) {
        // 通用规格：参数名来自 OE 的积木文案，先按名字对齐，
        // 名字对不上的按出现顺序塞进还没填的参数位，尽量不丢值
        const pendingNames = (spec.args || []).slice();
        const leftovers = [];
        const assign = (key, value) => {
            const built = buildInput(value, ctx, id);
            if (built) block.inputs[key] = built;
        };
        Object.keys(inputs).forEach(key => {
            const at = pendingNames.indexOf(key);
            if (at === -1) {
                leftovers.push(inputs[key]);
                return;
            }
            pendingNames.splice(at, 1);
            assign(key, inputs[key]);
        });
        Object.keys(menus).forEach(key => {
            if (block.inputs[key]) return;
            const at = pendingNames.indexOf(key);
            if (at === -1) {
                leftovers.push(menus[key]);
                return;
            }
            pendingNames.splice(at, 1);
            assign(key, menus[key]);
        });
        pendingNames.forEach((name, index) => {
            if (index >= leftovers.length) return;
            assign(name, leftovers[index]);
        });

        // 通用块不会自带子栈语义，C 形块的内部脚本挂到 SUBSTACK
        const sub = (ocb.substacks || {}).SUB;
        if (Array.isArray(sub) && sub.length) {
            const converted = convertStack(sub, ctx, id);
            converted.notes.forEach(note => ctx.stackNotes.push(note));
            if (converted.ids.length) {
                block.inputs.SUBSTACK = [2, converted.ids[0]];
                converted.ids.forEach(childId => {
                    ctx.blocks[childId].parent = id;
                });
            }
        }
        return id;
    }

    // 普通输入
    const inputKeys = Object.keys(spec.inputs || {});
    const inputNames = Object.keys(inputs);
    inputKeys.forEach(ocbKey => {
        let raw;
        if (Object.prototype.hasOwnProperty.call(inputs, ocbKey)) {
            raw = inputs[ocbKey];
        } else if (Object.prototype.hasOwnProperty.call(menus, ocbKey)) {
            // 有些 OE 积木（如「删除消息」）把下拉值存在 menus 里，而不是 inputs
            raw = menus[ocbKey];
        } else if (inputKeys.length === 1 && inputNames.length === 1) {
            // 只有一个输入、一个目标输入时，容忍 OCB 版本间的键名差异
            raw = inputs[inputNames[0]];
        } else {
            return;
        }
        const built = buildInput(raw, ctx, id);
        if (built) block.inputs[spec.inputs[ocbKey]] = built;
    });

    // 菜单 → 影子积木
    Object.keys(spec.menus || {}).forEach(ocbKey => {
        const menuDef = spec.menus[ocbKey];
        if (!menuDef || !menuDef.opcode) return;
        const picked = pickValue(menus, ocbKey);
        const rawValue = picked.found ? picked.value : menuDef.fixed;
        if (typeof rawValue === 'undefined') return;
        const shadowId = createShadow(ctx, menuDef, translateField(spec, ocbKey, rawValue), id);
        block.inputs[menuDef.input || ocbKey] = [1, shadowId];
    });

    // 普通字段（下拉被存成字段）
    Object.keys(spec.fields || {}).forEach(ocbKey => {
        const picked = pickValue(menus, ocbKey);
        const fallback = picked.found ? picked : pickValue(inputs, ocbKey);
        if (!fallback.found) return;
        const value = translateField(spec, ocbKey, fallback.value);
        block.fields[spec.fields[ocbKey]] = [value, null];
    });

    // 变量 / 数组 / 广播字段
    if (spec.variable) {
        const picked = pickValue(menus, spec.variable.menu);
        const name = picked.found ? String(picked.value || '').trim() : '';
        if (name) {
            const variableId = ctx.ensureVariable(name);
            setReferenceField(block, spec.variable.field, name, variableId);
        }
    }
    if (spec.list) {
        const picked = pickValue(menus, spec.list.menu);
        const name = picked.found ? String(picked.value || '').trim() : '';
        if (name) {
            const listId = ctx.ensureList(name);
            setReferenceField(block, spec.list.field, name, listId);
        }
    }
    if (spec.broadcast) {
        if (spec.broadcast.menu) {
            const picked = pickValue(menus, spec.broadcast.menu);
            const name = picked.found ? String(picked.value || '').trim() : '';
            if (name) setReferenceField(block, spec.broadcast.field, name, ctx.ensureBroadcast(name));
        } else if (spec.broadcast.input) {
            const picked = pickValue(inputs, spec.broadcast.input);
            const raw = picked.found ? picked.value : '';
            const name = typeof raw === 'string' ? raw.trim() : '';
            if (name) {
                const shadowId = createShadow(ctx, {
                    opcode: 'event_broadcast_menu',
                    field: 'BROADCAST_OPTION'
                }, name, id);
                const shadow = ctx.blocks[shadowId];
                shadow.fields.BROADCAST_OPTION = [name, ctx.ensureBroadcast(name)];
                block.inputs[spec.broadcast.input] = [1, shadowId];
            }
        }
    }

    if (spec.stopOption) {
        block.fields.STOP_OPTION = [spec.stopOption, null];
    }
    if (spec.ghost) {
        const picked = pickValue(inputs, spec.ghost.effect);
        block.inputs[spec.ghost.input] = buildInput(picked.found ? picked.value : 0, ctx, id) ||
            [1, [4, '0']];
    }

    // 子栈
    Object.keys(spec.substacks || {}).forEach(ocbKey => {
        const children = (ocb.substacks || {})[ocbKey];
        if (!Array.isArray(children) || !children.length) return;
        const converted = convertStack(children, ctx, id);
        if (converted.notes.length) {
            // 子栈里被降级的积木要冒泡到脚本级，否则注释会漏报
            converted.notes.forEach(note => ctx.stackNotes.push(note));
        }
        if (converted.ids.length) {
            block.inputs[spec.substacks[ocbKey]] = [2, converted.ids[0]];
            // sb3 里同一层子栈的 parent 都指向所在 C 型积木，而不是上一个兄弟积木
            converted.ids.forEach(childId => {
                ctx.blocks[childId].parent = id;
            });
        }
    });

    return id;
};

/**
 * 转换一段「同层堆叠」的 OCB 积木，返回 sb3 id 顺序与降级注释。
 * @param {Array} ocbBlocks OCB 积木数组
 * @param {object} ctx 上下文
 * @param {string|null} parentId 父积木
 * @returns {{ids: Array<string>, notes: Array<string>}} 转换结果
 */
const convertStack = (ocbBlocks, ctx, parentId) => {
    const ids = [];
    const notes = [];

    (ocbBlocks || []).forEach(ocb => {
        if (!ocb || typeof ocb !== 'object') return;

        // OCB 自带的注释积木：note_stack 是单行注释，note_c 还带一段子栈
        if (ocb.opcode === 'note_stack' || ocb.opcode === 'note_c') {
            const text = String((ocb.inputs || {}).TEXT || '').trim();
            if (text) ctx.pendingCommentText = text;
            if (ocb.opcode === 'note_c') {
                const nested = convertStack((ocb.substacks || {}).SUB, ctx, parentId);
                nested.ids.forEach(id => ids.push(id));
                nested.notes.forEach(note => notes.push(note));
            }
            return;
        }

        const id = convertBlock(ocb, ctx, parentId);
        if (!id) {
            notes.push(describeBlock(ocb));
            return;
        }
        ids.push(id);
    });

    // 重建 next 链
    ids.forEach((id, index) => {
        const block = ctx.blocks[id];
        if (!block) return;
        block.next = index + 1 < ids.length ? ids[index + 1] : null;
        if (index > 0) block.parent = parentId || null;
    });

    return {ids: ids, notes: notes};
};

/**
 * 把 OCB 的 scripts 结构写入 target.blocks / target.comments。
 * @param {object} target sb3 target（原地修改）
 * @param {object} roleBlocks OCB 的 blocks 字段
 * @param {object} ctx 上下文
 * @returns {{scripts: number, comments: number, dropped: number}} 统计
 */
const applyScripts = (target, roleBlocks, ctx) => {
    const scripts = Array.isArray(roleBlocks) ? roleBlocks :
        (roleBlocks && Array.isArray(roleBlocks.scripts) ? roleBlocks.scripts : []);
    let dropped = 0;

    // 每个 target 用独立的积木表：嵌套在子栈/输入里的积木也都在这里，
    // 最后一次性并入 target.blocks，避免漏掉 SUBSTACK 和 reporter 子积木。
    ctx.blocks = {};
    ctx.stackNotes = [];

    scripts.forEach((script, index) => {
        if (!script || typeof script !== 'object') return;
        ctx.pendingCommentText = '';
        ctx.stackNotes = [];
        const converted = convertStack(script.blocks, ctx, null);

        converted.ids.forEach((id, position) => {
            const block = ctx.blocks[id];
            if (position === 0) {
                block.topLevel = true;
                block.x = toNumber(script.x, 0);
                block.y = toNumber(script.y, index * 40);
            }
        });

        const noteLines = converted.notes.concat(ctx.stackNotes);
        if (!converted.ids.length && noteLines.length === 0 && !ctx.pendingCommentText) return;

        if (noteLines.length || ctx.pendingCommentText) {
            ctx.counters.comment += 1;
            const commentId = `ocb_comment_${ctx.counters.comment}`;
            const lines = [];
            if (ctx.pendingCommentText) lines.push(ctx.pendingCommentText);
            if (noteLines.length) {
                lines.push('以下积木 SKYEditor 暂不支持，已略过：');
                noteLines.forEach(line => lines.push(`· ${line}`));
            }
            target.comments[commentId] = {
                blockId: converted.ids.length ? converted.ids[0] : null,
                x: toNumber(script.x, 0) + 20,
                y: toNumber(script.y, index * 40) + 20,
                width: 340,
                height: 100 + (noteLines.length * 18),
                minimized: false,
                text: lines.join('\n')
            };
            dropped += noteLines.length;
        }
    });

    Object.keys(ctx.blocks).forEach(id => {
        target.blocks[id] = ctx.blocks[id];
    });

    return {scripts: scripts.length, comments: Object.keys(target.comments).length, dropped: dropped};
};

/**
 * 读取单个角色的完整数据。
 * project.json 里的 roles 只是索引（id / name / isStage），真正的脚本、造型、
 * 变量、初始变换都在 Sprite/Code/{roleId}.json；两处合并后才是完整角色。
 * @param {JSZip} zip 容器
 * @param {object} role 清单里的角色索引
 * @returns {Promise<object>} 合并后的角色
 */
const loadRoleData = (zip, role) => {
    const id = String((role && role.id) || '');
    const file = id ? zip.file(`Sprite/Code/${id}.json`) : null;
    if (!file) return Promise.resolve(role || {});
    return file.async('string')
        .then(text => JSON.parse(text))
        .then(data => Object.assign({}, role, data, {id: id}))
        .catch(() => role);
};

/**
 * 并行读取所有角色数据。
 * @param {JSZip} zip 容器
 * @param {Array<object>} roles 清单里的角色索引
 * @returns {Promise<Array<object>>} 合并后的角色列表
 */
const loadRoles = (zip, roles) => Promise.all(roles.map(role => loadRoleData(zip, role)));

/**
 * 解析 .ocb 项目。
 * @param {JSZip} zip 已加载的 zip
 * @param {object} manifest project.json 内容
 * @param {object} [options] 导入选项
 * @param {'2d'|'3d'|'sky3d'} [options.targetKind] 目标项目类型；2d 时不点亮 3D 场景
 * @returns {Promise<{project: object, assets: Map<string, Uint8Array>, missing: Array}>} 结果
 */
const deserializeOcb = (zip, manifest, options) => {
    if (!manifest || typeof manifest.ocbFormatVersion === 'undefined') {
        return Promise.reject(new Error('Not an ObcEditor (.ocb) project.'));
    }

    const version = Number(manifest.ocbFormatVersion);
    if (!Number.isFinite(version) || version < 1 || version > OCB_VERSION_MAX) {
        return Promise.reject(new Error(
            `Unsupported .ocb ocbFormatVersion: ${manifest.ocbFormatVersion}`
        ));
    }

    // OCB 的 mode 决定这份工程是 2D 还是 3D；3D 工程要顺带点亮 sky3d 场景，
    // 否则角色带着 sky3d_* 积木却看不到 3D 视口。
    const is3d = String(manifest.mode || '').toLowerCase() === '3d';
    // 导入到 2D 标签页时不点亮场景：舞台用 2D 白底，project.sky3d / sky3d 扩展
    // 交给项目级裁剪层处理；角色上的 sky3d 仍保留为裁剪识别标记。
    const trimTo2d = Boolean(options && options.targetKind === '2d');
    const sceneIs3d = is3d && !trimTo2d;

    const roleIndex = Array.isArray(manifest.roles) ? manifest.roles : [];

    return Promise.all([
        loadRoles(zip, roleIndex),
        // 图片与声音分别放在 Images/ 与 Sounds/，统一收集后按文件名索引，
        // 造型/声音的 file 字段只存文件名，不带目录。
        collectAssets(zip)
    ]).then(results => {
        const roles = results[0];
        const collected = results[1];
        const ctx = createContext({sourceAssets: indexByFileName(collected)});

        const stageRole = roles.find(role => role && role.isStage === true) || null;
        const spriteRoles = roles.filter(role => role && role.isStage !== true &&
            String(role.id || '').indexOf(INTERNAL_ROLE_PREFIX) !== 0);

        // 舞台
        const stageSource = (manifest.stage && typeof manifest.stage === 'object') ? manifest.stage : {};
        const stageVariables = convertVariables(stageSource.variables || {}, 0);
        const stageLists = convertVariables(stageSource.lists || {}, 1);

        const stage = {
            isStage: true,
            name: 'Stage',
            variables: stageVariables.table,
            lists: stageLists.table,
            broadcasts: {},
            blocks: {},
            comments: {},
            costumes: [],
            sounds: [],
            currentCostume: 0,
            volume: 100,
            layerOrder: 0,
            tempo: 60,
            videoTransparency: 50,
            videoState: 'off',
            textToSpeechLanguage: null
        };

        stageVariables.byName.forEach((id, name) => ctx.globalVariables.set(name, id));
        stageLists.byName.forEach((id, name) => ctx.globalLists.set(name, id));

        ctx.ensureBroadcast = name => {
            if (ctx.broadcasts.has(name)) return ctx.broadcasts.get(name);
            const suffix = Math.random()
                .toString(36)
                .slice(2, 8);
            const id = `ocb_msg_${ctx.broadcasts.size}_${suffix}`;
            ctx.broadcasts.set(name, id);
            stage.broadcasts[id] = name;
            return id;
        };

        // 预置清单里声明的消息，保证广播字段能对上 id
        const messages = Array.isArray(manifest.messages) ? manifest.messages : [];
        messages.forEach(message => {
            const name = typeof message === 'string' ? message :
                (message && typeof message.name === 'string' ? message.name : '');
            if (name) ctx.ensureBroadcast(name);
        });

        // 舞台自带脚本（部分版本把舞台也当成一个 role）
        if (stageRole) {
            (Array.isArray(stageRole.sounds) ? stageRole.sounds : [])
                .forEach(sound => appendSound(sound, ctx, stage));
            const stageScope = createScope(stage, ctx);
            ctx.ensureVariable = stageScope.var;
            ctx.ensureList = stageScope.list;
            applyScripts(stage, stageRole.blocks, ctx);
        }

        const sprites = spriteRoles.map((role, index) => {
            const variableTable = convertVariables(role.variables || {}, index + 10);
            const listTable = convertVariables(role.lists || {}, index + 20);

            const transform = role.transform && typeof role.transform === 'object' ? role.transform : {};
            const sprite = {
                isStage: false,
                name: String(role.name || `角色${index + 1}`),
                variables: variableTable.table,
                lists: listTable.table,
                broadcasts: {},
                blocks: {},
                comments: {},
                costumes: [],
                sounds: [],
                currentCostume: 0,
                volume: 100,
                layerOrder: index + 1,
                visible: role.hidden !== true,
                x: toNumber(transform.x, 0),
                y: toNumber(transform.y, 0),
                size: toNumber(role.size, 100),
                direction: toNumber(role.rotation, 90),
                draggable: false,
                rotationStyle: 'all around'
            };

            // 3D 角色：OCB 的初始 z / 姿态存在 transform 里（transform.z 是位置，不是积木）；
            // 形状 / 颜色 / 材质按角色自身字段还原，不能一律写成方块蓝色。
            const roleIs3d = is3d && (role.kind === '3d' || Boolean(role.shape) ||
                !(Array.isArray(role.costumes) && role.costumes.length));
            if (roleIs3d) {
                sprite.sky3d = {
                    z: toNumber(transform.z, 0),
                    yaw: toNumber(transform.yaw, toNumber(transform.rotation, toNumber(role.rotation, 0))),
                    pitch: toNumber(transform.pitch, 0),
                    roll: toNumber(transform.roll, 0),
                    scale: toNumber(transform.scale, 100),
                    color: typeof role.color === 'string' && role.color ? role.color : '#4c97ff',
                    shape: typeof role.shape === 'string' && role.shape ? role.shape : 'box',
                    metalness: toNumber(role.metalness, 15),
                    roughness: toNumber(role.roughness, 55)
                };
            }

            const costumes = Array.isArray(role.costumes) ? role.costumes : [];
            costumes.forEach(costume => appendCostume(costume, ctx, sprite));

            const sounds = Array.isArray(role.sounds) ? role.sounds : [];
            sounds.forEach(sound => appendSound(sound, ctx, sprite));

            const spriteScope = createScope(sprite, ctx);
            ctx.ensureVariable = spriteScope.var;
            ctx.ensureList = spriteScope.list;
            applyScripts(sprite, role.blocks, ctx);
            return sprite;
        });

        // 没有被任何角色引用的 Images/* 不丢：挂到第一个没有造型的角色身上
        const usedFiles = new Set();
        roles.forEach(role => {
            (Array.isArray(role.costumes) ? role.costumes : []).forEach(costume => {
                if (costume && (costume.file || costume.name)) {
                    usedFiles.add(baseName(costume.file || costume.name).toLowerCase());
                }
            });
        });

        const orphans = [];
        collected.forEach((bytes, path) => {
            if (path.indexOf(IMAGE_PREFIX) !== 0) return;
            const fileName = baseName(path);
            if (!fileName || usedFiles.has(fileName.toLowerCase())) return;
            orphans.push(fileName);
        });

        // 没有角色时，未引用的图片挂到舞台上当背景，总比丢掉好
        const orphanHost = sprites.find(sprite => sprite.costumes.length === 0) || sprites[0] || stage;
        if (orphanHost) {
            orphans.sort().forEach(fileName => {
                appendCostume({
                    name: fileName.replace(ASSET_EXTENSION_PATTERN, ''),
                    file: fileName
                }, ctx, orphanHost);
            });
        }

        // OCB 的角色可以完全没有造型（3D 角色靠形状渲染）。sb3 里造型为空会让 VM
        // 报「Could not find costume file」，因此兜底补一张占位图。
        sprites.forEach(sprite => {
            if (sprite.costumes.length) return;
            const placeholder = createBackdropSvg('#4c97ff');
            const placeholderHash = md5(placeholder);
            const placeholderMd5ext = `${placeholderHash}.svg`;
            ctx.outAssets.set(placeholderMd5ext, placeholder);
            sprite.costumes.push({
                name: '造型1',
                assetId: placeholderHash,
                dataFormat: 'svg',
                md5ext: placeholderMd5ext,
                rotationCenterX: DEFAULT_BACKDROP_SIZE.width / 2,
                rotationCenterY: DEFAULT_BACKDROP_SIZE.height / 2,
                bitmapResolution: 1
            });
        });

        // 舞台背景：OCB 没有背景，3D 模式给一张深色，2D 给白色
        const backdropBytes = createBackdropSvg(sceneIs3d ? '#0b0e14' : '#ffffff');
        const backdropHash = md5(backdropBytes);
        const backdropMd5ext = `${backdropHash}.svg`;
        ctx.outAssets.set(backdropMd5ext, backdropBytes);
        stage.costumes.push({
            name: '背景1',
            assetId: backdropHash,
            dataFormat: 'svg',
            md5ext: backdropMd5ext,
            rotationCenterX: DEFAULT_BACKDROP_SIZE.width / 2,
            rotationCenterY: DEFAULT_BACKDROP_SIZE.height / 2,
            bitmapResolution: 1
        });

        const usedExtensions = [];
        if (sceneIs3d) usedExtensions.push('sky3d');
        // 工程里真的出现了对应扩展积木才登记扩展，保证普通工程不受影响
        const usesPrefix = prefix => sprites.concat([stage]).some(item => (
            Object.keys(item.blocks || {}).some(blockId => (
                typeof item.blocks[blockId].opcode === 'string' &&
                item.blocks[blockId].opcode.indexOf(prefix) === 0
            ))
        ));
        if (usesPrefix('oecompat_')) usedExtensions.push('oecompat');
        if (usesPrefix('oespec_')) usedExtensions.push('oespec');

        const project = {
            targets: [stage].concat(sprites),
            extensions: usedExtensions,
            monitors: [],
            meta: {
                semver: '3.0.0',
                vm: '0.2.0',
                name: (manifest.meta && manifest.meta.name) || ''
            },
            projectVersion: 3
        };

        if (sceneIs3d) {
            project.sky3d = {
                enabled: true,
                grid: true,
                camera: {yaw: -35, pitch: 22, distance: 520}
            };
        }

        return {
            project: project,
            assets: ctx.outAssets,
            missing: ctx.missing,
            stats: {
                formatVersion: version,
                mode: manifest.mode || '2d',
                roles: spriteRoles.length,
                notes: ctx.notes.length
            }
        };
    });
};

export {deserializeOcb, readImageSize};
