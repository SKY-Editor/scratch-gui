/* eslint-disable no-use-before-define */
/**
 * .ocb（ObcEditor / OpenWarp）导出器。
 * 读取侧在 adapter-ocb.js：它把 OCB 的「清单 + 每角色 Json + Images/Sounds」
 * 还原成 sb3 语义。本文件是它的逆运算，直接把 sb3 工程写回 OCB 容器：
 *
 *   project.json                 清单（ocbFormatVersion / mode / stage / roles / messages）
 *   Sprite/Code/{roleId}.json    角色脚本、变量、造型/声音引用、初始变换
 *   Images/{md5ext}              造型（按内容哈希重命名，天然去重）
 *   Sounds/{md5ext}              声音
 *
 * 积木映射直接复用 ocb-blocks.js 的 OPCODE_MAP 反向查表；OCB 没有对应语义的
 * 积木不会静默消失，而是写成 note_stack 注释块留在原位置。
 *
 * 明确边界：
 *   - GLB / glTF / OBJ / STL / FBX 模型文件 .ocb 容器装不下，含模型的 3D 角色会被拒绝导出；
 *   - 舞台背景在 OCB 里没有对应概念，导入方会按模式生成纯色背景；
 *   - 自定义积木（procedures_*）目前没有 OCB 映射，会降级成注释。
 */
import JSZip from '@turbowarp/jszip';
import {OPCODE_MAP, VALUE_TRANSLATORS} from './ocb-blocks';

const OCB_VERSION = 2;
const IMAGE_DIR = 'Images/';
const SOUND_DIR = 'Sounds/';
const ZIP_FIXED_DATE = new Date(1980, 0, 1, 0, 0, 0);

// 变参运算在 OCB 里是一个积木带 A..E 多个输入，导出时按二元 A/B 嵌套写回。
const VARIADIC_INPUTS = {
    operator_add: {ocb: 'operator_add', left: 'NUM1', right: 'NUM2'},
    operator_subtract: {ocb: 'operator_subtract', left: 'NUM1', right: 'NUM2'},
    operator_multiply: {ocb: 'operator_multiply', left: 'NUM1', right: 'NUM2'},
    operator_divide: {ocb: 'operator_divide', left: 'NUM1', right: 'NUM2'},
    operator_and: {ocb: 'operator_and', left: 'OPERAND1', right: 'OPERAND2'},
    operator_or: {ocb: 'operator_or', left: 'OPERAND1', right: 'OPERAND2'},
    operator_join: {ocb: 'operator_join', left: 'STRING1', right: 'STRING2'}
};

/**
 * 导出被格式边界挡住时抛这个错误，UI 直接把 message 显示给用户。
 */
class OcbExportError extends Error {
    /**
     * @param {string} message 面向用户的原因
     */
    constructor (message) {
        super(message);
        this.name = 'OcbExportError';
    }
}

let reverseMapCache = null;

/**
 * Scratch opcode -> OCB 积木规格。同一目标 opcode 有多个 OCB 变体时取表中第一个
 * （表本身按“常用写法”排序），保证导出结果稳定。
 * @returns {object} 反向映射
 */
const getReverseMap = () => {
    if (reverseMapCache) return reverseMapCache;
    const map = {};
    Object.keys(OPCODE_MAP).forEach(ocbOpcode => {
        const spec = OPCODE_MAP[ocbOpcode];
        if (!spec || spec.generic || !spec.opcode) return;
        if (!map[spec.opcode]) {
            map[spec.opcode] = {ocbOpcode: ocbOpcode, spec: spec};
        }
    });
    Object.keys(VARIADIC_INPUTS).forEach(opcode => {
        if (!map[opcode]) {
            map[opcode] = {ocbOpcode: VARIADIC_INPUTS[opcode].ocb, spec: {variadic: opcode}};
        }
    });
    reverseMapCache = map;
    return map;
};

/**
 * 把读取侧的翻译表反过来用：Scratch 值 -> OCB 值。
 * @param {object} spec 积木规格
 * @param {string} key OCB 菜单键
 * @param {*} value Scratch 值
 * @returns {string} OCB 值
 */
const translateBack = (spec, key, value) => {
    const translator = spec.translate && spec.translate[key];
    const text = String(value);
    if (!translator) return text;
    const table = VALUE_TRANSLATORS[translator] || {};
    const keys = Object.keys(table);
    for (let i = 0; i < keys.length; i++) {
        if (table[keys[i]] === text) return keys[i];
    }
    return text;
};

/**
 * 取 sb3 输入里的裸文本。OCB 的输入是裸字符串。
 * @param {Array} primitive [类型, 值]
 * @returns {string} 文本
 */
const primitiveText = primitive => {
    if (!Array.isArray(primitive)) return String(primitive);
    if (primitive.length >= 2 && (primitive[0] === 4 || primitive[0] === 10 ||
        primitive[0] === 11 || primitive[0] === 12 || primitive[0] === 13)) {
        return String(primitive[1]);
    }
    return String(primitive[1]);
};

/**
 * 影子积木（下拉菜单）只取字段值，不生成 OCB 积木。
 * @param {object} block sb3 积木
 * @returns {string|null} 菜单值
 */
const shadowValue = block => {
    if (!block) return null;
    const fields = block.fields || {};
    const keys = Object.keys(fields);
    if (keys.length) {
        const field = fields[keys[0]];
        if (Array.isArray(field)) return String(field[0]);
        if (field && typeof field === 'object' && 'value' in field) return String(field.value);
    }
    const inputs = block.inputs || {};
    const inputKeys = Object.keys(inputs);
    if (inputKeys.length) {
        const raw = inputs[inputKeys[0]];
        if (Array.isArray(raw) && Array.isArray(raw[1])) return primitiveText(raw[1]);
    }
    return null;
};

/**
 * 创建一个 OCB 导出上下文。
 * @param {object} project sb3 工程
 * @param {Map<string, Uint8Array>} assets 素材（key 为 zip 内文件名）
 * @param {object} options 选项
 * @returns {object} 上下文
 */
const createContext = (project, assets, options) => ({
    project: project,
    assets: assets,
    title: (options && options.title) || 'SKYEditor 作品',
    mode: (options && options.mode) === '3d' ? '3d' : null,
    blocks: {},
    imageFiles: new Map(),
    soundFiles: new Map(),
    missing: [],
    notes: [],
    blockCounter: 0,
    scriptCounter: 0,
    reverse: getReverseMap()
});

/**
 * 生成新的积木 id。OCB 不要求 UUID，短 id 更接近原生工程。
 * @param {object} ctx 上下文
 * @returns {string} id
 */
const nextBlockId = ctx => {
    ctx.blockCounter += 1;
    return `b${ctx.blockCounter}`;
};

/**
 * 把 sb3 的输入值转成 OCB 输入值：裸字符串或嵌套积木对象。
 * @param {*} raw sb3 输入值
 * @param {object} ctx 上下文
 * @returns {string|object|null} OCB 输入值
 */
const convertInput = (raw, ctx) => {
    if (raw === null || typeof raw === 'undefined') return null;
    if (!Array.isArray(raw)) return String(raw);

    const value = raw[1];
    if (Array.isArray(value)) {
        // 变量 / 数组 / 广播的裸 primitive 要还原成嵌套积木，否则会被当成字符串常量
        const primitiveType = value[0];
        const name = String(value[1]);
        if (primitiveType === 12) {
            return {
                id: nextBlockId(ctx),
                opcode: 'data_var_get',
                inputs: {},
                menus: {NAME: name},
                substacks: {}
            };
        }
        if (primitiveType === 13) {
            return {
                id: nextBlockId(ctx),
                opcode: 'data_list_get',
                inputs: {},
                menus: {NAME: name},
                substacks: {}
            };
        }
        return primitiveText(value);
    }
    if (typeof value === 'string') {
        const block = ctx.projectBlocks[value] || ctx.blocks[value];
        if (!block) return null;
        if (block.shadow) return shadowValue(block);
        return convertBlock(block, ctx);
    }
    return value === null ? null : String(value);
};

/**
 * 把一个 sb3 积木转成 OCB 积木；无法映射时返回 null。
 * @param {object} block sb3 积木
 * @param {object} ctx 上下文
 * @returns {object|null} OCB 积木
 */
const convertBlock = (block, ctx) => {
    if (!block || typeof block !== 'object') return null;
    if (block.shadow) return null;

    const mapped = ctx.reverse[block.opcode];
    if (!mapped) return null;

    const spec = mapped.spec;
    const ocb = {
        id: nextBlockId(ctx),
        opcode: mapped.ocbOpcode,
        inputs: {},
        menus: {},
        substacks: {}
    };

    if (spec.variadic) {
        const names = VARIADIC_INPUTS[spec.variadic];
        const inputs = block.inputs || {};
        const left = convertInput(inputs[names.left], ctx);
        const right = convertInput(inputs[names.right], ctx);
        if (left !== null) ocb.inputs.A = left;
        if (right !== null) ocb.inputs.B = right;
        return ocb;
    }

    const inputs = block.inputs || {};
    const fields = block.fields || {};

    // 普通输入
    Object.keys(spec.inputs || {}).forEach(ocbKey => {
        const scratchKey = spec.inputs[ocbKey];
        const built = convertInput(inputs[scratchKey], ctx);
        if (built !== null) ocb.inputs[ocbKey] = built;
    });

    // 下拉菜单：值写在 OCB 的 menus 里
    Object.keys(spec.menus || {}).forEach(ocbKey => {
        const menuDef = spec.menus[ocbKey] || {};
        const inputKey = menuDef.input || ocbKey;
        const raw = inputs[inputKey];
        let value = null;
        if (Array.isArray(raw)) {
            if (Array.isArray(raw[1])) {
                value = primitiveText(raw[1]);
            } else if (typeof raw[1] === 'string') {
                const shadow = ctx.projectBlocks[raw[1]] || ctx.blocks[raw[1]];
                value = shadowValue(shadow);
            }
        }
        if (value === null && menuDef.fixed) value = menuDef.fixed;
        if (value !== null) ocb.menus[ocbKey] = translateBack(spec, ocbKey, value);
    });

    // 普通字段（Scratch 的字段在 OCB 里也是 menus）
    Object.keys(spec.fields || {}).forEach(ocbKey => {
        const scratchKey = spec.fields[ocbKey];
        const field = fields[scratchKey];
        if (!field) return;
        const value = Array.isArray(field) ? field[0] : field;
        ocb.menus[ocbKey] = translateBack(spec, ocbKey, value);
    });

    // 变量 / 数组 / 广播
    const pickField = key => {
        const field = fields[key];
        if (!field) return '';
        return String(Array.isArray(field) ? field[0] : field);
    };
    if (spec.variable) ocb.menus[spec.variable.menu] = pickField(spec.variable.field);
    if (spec.list) ocb.menus[spec.list.menu] = pickField(spec.list.field);
    if (spec.broadcast) {
        if (spec.broadcast.menu) {
            ocb.menus[spec.broadcast.menu] = pickField(spec.broadcast.field);
        } else if (spec.broadcast.input) {
            const raw = inputs[spec.broadcast.input];
            let name = '';
            if (Array.isArray(raw)) {
                if (Array.isArray(raw[1])) name = primitiveText(raw[1]);
                else if (typeof raw[1] === 'string') {
                    name = shadowValue(ctx.projectBlocks[raw[1]] || ctx.blocks[raw[1]]) || '';
                }
            }
            if (name) ocb.inputs[spec.broadcast.input] = name;
        }
    }

    // 停止积木只有 "全部停止" 有 OCB 语义
    if (spec.stopOption) {
        const stopOption = pickField('STOP_OPTION');
        if (stopOption && stopOption !== 'all') return null;
    }

    // 子栈
    Object.keys(spec.substacks || {}).forEach(ocbKey => {
        const scratchKey = spec.substacks[ocbKey];
        const raw = inputs[scratchKey];
        if (!Array.isArray(raw) || raw[0] !== 2) return;
        const firstId = raw[1];
        const stack = convertStack(firstId, ctx);
        if (stack.length) ocb.substacks[ocbKey] = stack;
    });

    return ocb;
};

/**
 * 沿 next 链转换一段堆叠积木。
 * @param {string} firstId 第一块 id
 * @param {object} ctx 上下文
 * @returns {Array<object>} OCB 积木数组
 */
const convertStack = (firstId, ctx) => {
    const result = [];
    const seen = new Set();
    let id = firstId;
    while (id && !seen.has(id)) {
        seen.add(id);
        const block = ctx.projectBlocks[id] || ctx.blocks[id];
        if (!block) break;
        if (block.shadow) {
            id = block.next;
            continue;
        }
        const converted = convertBlock(block, ctx);
        if (converted) {
            result.push(converted);
        } else {
            // 无法映射的积木保留成 OCB 原生的单行注释，信息不丢
            result.push({
                id: nextBlockId(ctx),
                opcode: 'note_stack',
                inputs: {TEXT: `${block.opcode}（SKYEditor 暂不支持写入 .ocb）`},
                menus: {},
                substacks: {}
            });
            ctx.notes.push(block.opcode);
        }
        id = block.next;
    }
    return result;
};

/**
 * 目标里的脚本按顶层积木拆成 OCB 的 scripts 数组。
 * @param {object} target sb3 目标
 * @param {object} ctx 上下文
 * @returns {Array<object>} scripts
 */
const buildScripts = (target, ctx) => {
    const blocks = target.blocks || {};
    ctx.projectBlocks = blocks;
    ctx.blocks = {};
    const topIds = Object.keys(blocks).filter(id => blocks[id] && blocks[id].topLevel);
    topIds.sort((a, b) => {
        const blockA = blocks[a];
        const blockB = blocks[b];
        return (blockA.y - blockB.y) || (blockA.x - blockB.x);
    });
    return topIds.map(id => {
        const block = blocks[id];
        ctx.scriptCounter += 1;
        return {
            id: `s_${ctx.scriptCounter}`,
            x: Number.isFinite(block.x) ? block.x : 48,
            y: Number.isFinite(block.y) ? block.y : 48,
            blocks: convertStack(id, ctx)
        };
    });
};

/**
 * 收一份素材进 zip。文件按 md5ext 命名，同名内容只写一次。
 * @param {object} ctx 上下文
 * @param {Map} table 目标表
 * @param {string} dir 目录前缀
 * @param {string} fileName 文件名
 * @param {Uint8Array} bytes 字节
 * @returns {boolean} 是否成功
 */
const collectAsset = (ctx, table, dir, fileName, bytes) => {
    if (!fileName || !bytes || !bytes.length) return false;
    table.set(fileName, bytes);
    return true;
};

/**
 * sb3 目标 -> OCB 角色对象。
 * @param {object} target sb3 目标
 * @param {object} ctx 上下文
 * @param {object} roleMeta 清单里的角色索引
 * @returns {object} OCB 角色
 */
const buildRole = (target, ctx, roleMeta) => {
    const sky3d = target.sky3d || {};
    const is3d = target.kind === '3d' ||
        (target.space === 'content' && ctx.mode === '3d');
    const role = {
        isStage: Boolean(target.isStage),
        hidden: target.visible === false,
        name: target.name || '角色',
        blocks: {scripts: buildScripts(target, ctx)},
        variables: {},
        lists: {},
        variableTypes: {},
        listTypes: {},
        costumes: [],
        sounds: [],
        transform: {
            x: Number.isFinite(target.x) ? target.x : 0,
            y: Number.isFinite(target.y) ? target.y : 0,
            z: Number.isFinite(sky3d.z) ? sky3d.z : 0,
            yaw: Number.isFinite(sky3d.yaw) ? sky3d.yaw : 0,
            pitch: Number.isFinite(sky3d.pitch) ? sky3d.pitch : 0,
            roll: Number.isFinite(sky3d.roll) ? sky3d.roll : 0,
            scale: Number.isFinite(sky3d.scale) ? sky3d.scale : 100
        },
        size: Number.isFinite(target.size) ? target.size : 100,
        rotation: Number.isFinite(target.direction) ? target.direction : 90
    };

    if (is3d) {
        // OCB 原生 3D 角色靠基础几何体 + 材质参数渲染，额外字段对 2D 读取方无害
        role.shape = sky3d.shape || 'box';
        role.color = sky3d.color || '#4c97ff';
        role.metalness = Number.isFinite(sky3d.metalness) ? sky3d.metalness : 20;
        role.roughness = Number.isFinite(sky3d.roughness) ? sky3d.roughness : 50;
        role.kind = '3d';
    }

    // 变量 / 数组：OCB 用 name -> value
    if (!target.isStage) {
        Object.keys(target.variables || {}).forEach(id => {
            const variable = target.variables[id];
            if (Array.isArray(variable) && variable.length >= 2) {
                role.variables[variable[0]] = variable[1];
            }
        });
        Object.keys(target.lists || {}).forEach(id => {
            const list = target.lists[id];
            if (Array.isArray(list) && list.length >= 2) {
                // 写成 {name, value}：读取侧靠这个结构区分「两元素清单」和「[名, 值]」
                role.lists[list[0]] = {
                    name: list[0],
                    value: Array.isArray(list[1]) ? list[1] : []
                };
            }
        });
    }

    // 造型
    (target.costumes || []).forEach(costume => {
        if (!costume || !costume.md5ext) return;
        const bytes = ctx.assets.get(costume.md5ext);
        if (!collectAsset(ctx, ctx.imageFiles, IMAGE_DIR, costume.md5ext, bytes)) {
            ctx.missing.push({target: target.name, asset: costume.name || costume.md5ext});
            return;
        }
        role.costumes.push({
            name: costume.name || costume.md5ext,
            file: costume.md5ext
        });
    });

    // 声音
    (target.sounds || []).forEach(sound => {
        if (!sound || !sound.md5ext) return;
        const bytes = ctx.assets.get(sound.md5ext);
        if (!collectAsset(ctx, ctx.soundFiles, SOUND_DIR, sound.md5ext, bytes)) {
            ctx.missing.push({target: target.name, asset: sound.name || sound.md5ext});
            return;
        }
        role.sounds.push({
            name: sound.name || sound.md5ext,
            file: sound.md5ext
        });
    });

    if (roleMeta) {
        roleMeta.name = role.name;
        roleMeta.isStage = role.isStage;
        roleMeta.transform = role.transform;
    }
    return role;
};

/**
 * 把 sb3 工程转成 .ocb 容器。
 * @param {object} project sb3 project.json
 * @param {Map<string, Uint8Array>} assets 素材，key 为文件名
 * @param {object} [options] 选项
 * @param {'2d'|'3d'} [options.mode] 项目模式；缺省按 targets 推断
 * @param {string} [options.title] 作品名
 * @returns {Promise<Blob>} .ocb 内容
 */
const toOcbArchive = (project, assets, options) => {
    const targets = (project && Array.isArray(project.targets)) ? project.targets : [];
    const stage = targets.find(target => target.isStage) || targets[0];
    const sprites = targets.filter(target => target && !target.isStage);
    const has3d = sprites.some(target => target.kind === '3d');
    const mode = has3d ? '3d' : '2d';

    if (options && options.mode === 'hybrid') {
        throw new OcbExportError('混合项目（3D + 2D 界面叠加）没有 .ocb 表达方式，请改用 .skye3d 导出。');
    }

    if (has3d) {
        // 默认几何体虽然也落成了 GLB 文件，但和 shape 一一对应，.ocb 可以只写 shape；
        // 只有用户自己导入的模型才真的装不下。
        const modeled = sprites.filter(target => target.kind === '3d' &&
            Array.isArray(target.models) &&
            target.models.some(model => model && model.source !== 'builtin'));
        if (modeled.length) {
            throw new OcbExportError(
                `3D 角色「${modeled.map(target => target.name).join('、')}」带有 GLB/glTF/OBJ/STL/FBX 模型，` +
                '.ocb 容器装不下模型文件。请改用 .skye3d 导出。'
            );
        }
    }

    const ctx = createContext(project, assets, {title: options && options.title, mode: mode});
    const roles = [];

    // 舞台：OCB 的舞台变量在清单里，脚本在角色文件里
    const stageVars = {};
    const stageLists = {};
    if (stage) {
        Object.keys(stage.variables || {}).forEach(id => {
            const variable = stage.variables[id];
            if (Array.isArray(variable) && variable.length >= 2) stageVars[variable[0]] = variable[1];
        });
        Object.keys(stage.lists || {}).forEach(id => {
            const list = stage.lists[id];
            if (Array.isArray(list) && list.length >= 2) {
                stageLists[list[0]] = {
                    name: list[0],
                    value: Array.isArray(list[1]) ? list[1] : []
                };
            }
        });
    }
    const stageRole = stage ? buildRole(stage, ctx, {id: 'stage'}) : null;
    if (stageRole) {
        stageRole.variables = stageVars;
        stageRole.lists = stageLists;
        roles.push({id: 'stage', role: stageRole});
    }

    sprites.forEach((target, index) => {
        const id = `role-${index + 1}`;
        const meta = {id: id, name: target.name, isStage: false};
        const role = buildRole(target, ctx, meta);
        roles.push({id: id, role: role});
    });

    const messages = [];
    Object.keys((stage && stage.broadcasts) || {}).forEach(id => {
        const name = stage.broadcasts[id];
        if (name && messages.indexOf(name) === -1) messages.push(name);
    });

    const manifest = {
        ocbFormatVersion: OCB_VERSION,
        mode: mode,
        meta: {
            name: ctx.title,
            createdAt: new Date().toISOString()
        },
        stage: {
            ratio: 'auto',
            variables: stageVars,
            lists: stageLists,
            variableTypes: {},
            listTypes: {}
        },
        windows: [{id: 'w1', name: '窗口1', mode: mode}],
        activeWindow: 'w1',
        ui: {toolbarColor: '#4c97ff'},
        settings: {prefabLimit: 300, maxFps: 60, worker: true},
        roles: roles.map(item => {
            const meta = {
                id: item.id,
                name: item.role.name,
                isStage: item.role.isStage
            };
            if (!item.role.isStage) meta.transform = item.role.transform;
            return meta;
        }),
        messages: messages
    };

    const zip = new JSZip();
    zip.file('project.json', JSON.stringify(manifest), {date: ZIP_FIXED_DATE});
    roles.forEach(item => {
        zip.file(`Sprite/Code/${item.id}.json`, JSON.stringify(item.role), {date: ZIP_FIXED_DATE});
    });
    ctx.imageFiles.forEach((bytes, fileName) => {
        zip.file(`${IMAGE_DIR}${fileName}`, bytes, {date: ZIP_FIXED_DATE});
    });
    ctx.soundFiles.forEach((bytes, fileName) => {
        zip.file(`${SOUND_DIR}${fileName}`, bytes, {date: ZIP_FIXED_DATE});
    });

    return zip.generateAsync({
        type: 'blob',
        mimeType: 'application/x.ocb',
        platform: 'DOS',
        // OcbEditor 在部分手机 / 旧 WebView 里没有 DecompressionStream。
        // 它的 ZIP 读取器遇到 method 0（STORE）会直接取原字节，只有 method 8
        // （DEFLATE）才调用 DecompressionStream；所以这里不压缩，保证任何环境
        // 都能打开导出的 .ocb。文件会大一些，但兼容性优先。
        compression: 'STORE'
    });
};

export {
    OcbExportError,
    toOcbArchive
};
