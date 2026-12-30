/**
 * SKY Editor R81：扩展详情弹窗的积木预览。
 *
 * 参考 Gandi3 扩展详情（ExtensionDetail / BlockShelf / preview / blockThumbs）：
 *   - 真正把积木画出来（离屏 Blockly 工作区 + <use> 引用），而不是用文字列表冒充积木；
 *   - 已安装扩展：直接读取当前 VM 运行时里的扩展分类；
 *   - 未安装的内置 Scratch 扩展：用无副作用的轻量假运行时实例调用 getInfo，再走同一套
 *     VM 转换逻辑生成真正可画的积木定义（不创建第二个 VM，避免覆盖全局 dispatch 服务、
 *     也不触碰正在编辑的项目）；
 *   - 其余未安装扩展：与 Gandi 的锁定态一致，显示“安装后可预览”。
 *
 * 本文件只负责“拿到积木 XML + 把 XML 画成 SVG”，不直接修改任何项目 / VM 状态。
 */

import defineDynamicBlock from '../../lib/define-dynamic-block';
import {BLOCKS_THREE} from '../../lib/themes';

const getScratchBlocks = () => (
    typeof window !== 'undefined' ? (window.ScratchBlocks || window.Blockly) : null
);

/* ───────────────────────── 1. 轻量假运行时（只用于调用 builtin 扩展的 getInfo） ───────────────────────── */

const makeFakeRuntime = realRuntime => {
    const fake = Object.create(realRuntime || Object.prototype);
    // _fillExtensionCategory 会把积木函数写进 _primitives / _hats / _flowing；
    // 这里换成自己的空对象，绝不能污染真正在运行的运行时。
    fake._primitives = {};
    fake._hats = {};
    fake._flowing = {};
    // 事件全部吞掉：扩展构造器里的监听不挂到真实运行时上
    fake.on = () => {};
    fake.once = () => {};
    fake.off = () => {};
    fake.addListener = () => {};
    fake.removeListener = () => {};
    fake.removeAllListeners = () => {};
    fake.registerPeripheralExtension = () => {};
    // 不读写真实舞台属性
    fake.getTargetForStage = () => null;
    // 外设 / 视频 / 音频走空桩
    fake.ioDevices = {
        video: {
            enableVideo: () => {},
            disableVideo: () => {},
            setPreviewGhost: () => {},
            mirror: false,
            preview: null
        }
    };
    fake.audioEngine = {
        decodeSoundPlayer: () => new Promise(() => {})
    };
    return fake;
};

const unwrapExtensionClass = value => {
    if (typeof value === 'function') return value;
    if (value && typeof value.default === 'function') return value.default;
    if (value && typeof value.Extension === 'function') return value.Extension;
    return null;
};

const resolveDisplayName = (value, fallback) => {
    if (typeof value === 'string') return value;
    if (value && typeof value === 'object') {
        if (typeof value.default === 'string') return value.default;
        if (typeof value.id === 'string') return value.id;
    }
    return fallback || '';
};

// 这些内置扩展的构造器会做耗时/有副作用的准备工作（拉取全部音频、启动定时器、启动视频循环等），
// 预览只需要 getInfo 的静态积木定义，因此跳过构造器直接以原型对象调用 getInfo。
const SKIP_CONSTRUCTOR = new Set([
    'music',
    'makeymakey',
    'videoSensing',
    'pen',
    'text2speech'
]);

const buildBuiltinPreview = (item, vm) => {
    const extensionId = item.extensionId;
    const manager = vm && vm.extensionManager;
    if (!manager || !manager.isBuiltinExtension || !manager.isBuiltinExtension(extensionId)) {
        return null;
    }
    const loader = manager.builtinExtensions && manager.builtinExtensions[extensionId];
    if (typeof loader !== 'function') return null;
    const ExtClass = unwrapExtensionClass(loader());
    if (!ExtClass) return null;

    const realRuntime = vm.runtime;
    const fakeRuntime = makeFakeRuntime(realRuntime);
    let instance;
    if (!SKIP_CONSTRUCTOR.has(extensionId)) {
        try {
            instance = new ExtClass(fakeRuntime);
        } catch (error) {
            instance = null;
        }
    }
    if (!instance) {
        instance = Object.create(ExtClass.prototype || Object.prototype);
        instance.runtime = fakeRuntime;
    }
    // Video Sensing 的 getInfo 首次调用会启动视频预览设置；预览不碰摄像头，直接标记已初始化
    if (extensionId === 'videoSensing') {
        instance.firstInstall = false;
    }
    if (!instance.runtime) instance.runtime = fakeRuntime;

    let extensionInfo;
    try {
        extensionInfo = instance.getInfo();
    } catch (error) {
        // 少数扩展的 getInfo 依赖构造器里初始化的字段，退回真正构造一次（仍使用假运行时）
        try {
            const constructed = new ExtClass(fakeRuntime);
            extensionInfo = constructed.getInfo();
        } catch (secondError) {
            throw new Error(secondError && secondError.message ? secondError.message : '无法读取扩展积木信息');
        }
    }
    if (!extensionInfo || !Array.isArray(extensionInfo.blocks)) {
        throw new Error('此扩展没有可预览的积木');
    }

    const categoryId = extensionInfo.id || extensionId;
    const categoryInfo = {
        id: categoryId,
        name: resolveDisplayName(extensionInfo.name, item.name || categoryId),
        showStatusButton: extensionInfo.showStatusButton,
        blockIconURI: extensionInfo.blockIconURI,
        menuIconURI: extensionInfo.menuIconURI,
        requires: extensionInfo.requires
    };
    if (extensionInfo.color1) {
        categoryInfo.color1 = extensionInfo.color1;
        categoryInfo.color2 = extensionInfo.color2;
        categoryInfo.color3 = extensionInfo.color3;
    } else {
        categoryInfo.color1 = '#0FBD8C';
        categoryInfo.color2 = '#0A9A72';
        categoryInfo.color3 = '#087A5A';
    }
    if (typeof fakeRuntime._fillExtensionCategory === 'function') {
        fakeRuntime._fillExtensionCategory(categoryInfo, extensionInfo);
    } else {
        throw new Error('当前积木引擎不支持扩展预览');
    }
    return {categoryInfo, xml: buildPreviewXML(categoryInfo)};
};

/* ───────────────────────── 2. XML → 预览条目 ───────────────────────── */

const buildPreviewXML = categoryInfo => {
    let xml = '<category id="sky-extension-preview">';
    (categoryInfo.blocks || []).forEach(block => {
        if (block && typeof block.xml === 'string') xml += block.xml;
    });
    xml += '</category>';
    return xml;
};

const resolveLabelText = raw => {
    if (!raw) return '';
    const SB = getScratchBlocks();
    let text = raw;
    try {
        if (SB && SB.utils && typeof SB.utils.replaceMessageReferences === 'function') {
            const resolved = SB.utils.replaceMessageReferences(raw);
            if (typeof resolved === 'string') text = resolved;
        }
    } catch (error) {
        // 保留原始文案
    }
    return String(text).trim();
};

const extractPreviewItems = xmlText => {
    if (typeof DOMParser === 'undefined') {
        throw new Error('当前环境无法解析积木预览');
    }
    const doc = new DOMParser().parseFromString(xmlText, 'text/xml');
    if (!doc || !doc.documentElement || doc.querySelector('parsererror')) {
        throw new Error('积木预览解析失败');
    }
    const serializer = new XMLSerializer();
    const entries = [];
    Array.from(doc.documentElement.children).forEach(node => {
        const tag = String(node.nodeName || '').toLowerCase();
        if (tag === 'block') {
            entries.push({
                kind: 'block',
                xml: serializer.serializeToString(node)
            });
        } else if (tag === 'label' || tag === 'button') {
            entries.push({
                kind: tag === 'button' ? 'button' : 'label',
                text: resolveLabelText(node.getAttribute('text'))
            });
        }
    });
    const items = [];
    let blockCount = 0;
    entries.forEach((entry, index) => {
        if (entry.kind === 'block') {
            items.push(entry);
            blockCount++;
            return;
        }
        const next = entries.slice(index + 1).find(item => item.kind !== 'label');
        if (next && next.kind === 'block' && entry.text) items.push(entry);
    });
    return {items, blockCount};
};

/* ───────────────────────── 3. 读取已安装扩展 / 入口 ───────────────────────── */

const findRuntimeCategory = (vm, extensionId) => {
    const runtime = vm && vm.runtime;
    if (!runtime || !extensionId || !Array.isArray(runtime._blockInfo)) return null;
    const lower = String(extensionId).toLowerCase();
    return runtime._blockInfo.find(info => info && info.id === extensionId) ||
        runtime._blockInfo.find(info => info && info.id && String(info.id).toLowerCase() === lower) ||
        null;
};

const readRuntimePreview = (vm, extensionId) => {
    const runtime = vm && vm.runtime;
    const categoryInfo = findRuntimeCategory(vm, extensionId);
    if (!categoryInfo) return null;
    let xml = '';
    try {
        const categories = typeof runtime.getBlocksXML === 'function' ? runtime.getBlocksXML() : null;
        const entry = Array.isArray(categories) ? categories.find(c => c && c.id === categoryInfo.id) : null;
        if (entry && entry.xml) xml = entry.xml;
    } catch (error) {
        xml = '';
    }
    if (!xml) xml = buildPreviewXML(categoryInfo);
    return {categoryInfo, xml};
};

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

/**
 * 加载某个扩展的积木预览计划。
 * @returns {Promise<{status:'ready', items:Array, blockCount:number, withDefinitions:Function} | {status:'locked'}>}
 */
export const loadExtensionPreview = async (item, vm, options = {}) => {
    if (!item) return {status: 'locked'};
    const extensionId = item.extensionId || item.id;
    if (!extensionId || typeof extensionId !== 'string') return {status: 'locked'};
    // 自定义扩展占位 / 非扩展条目没有可预览的积木
    if (extensionId === 'custom_extension' || extensionId === 'procedures_enable_return') {
        throw new Error('此扩展没有可预览的积木');
    }
    const timeout = typeof options.timeout === 'number' ? options.timeout : 0;
    let plan = readRuntimePreview(vm, extensionId);
    if (!plan && timeout > 0) {
        // 刚点安装时运行时注册可能略晚于卡片状态，稍等一会儿
        const deadline = Date.now() + timeout;
        while (!plan && Date.now() < deadline) {
            await wait(120); // eslint-disable-line no-await-in-loop
            plan = readRuntimePreview(vm, extensionId);
        }
    }
    if (!plan) {
        try {
            plan = buildBuiltinPreview(item, vm);
        } catch (error) {
            if (error && /没有可预览的积木/.test(error.message)) throw error;
            plan = null;
        }
    }
    if (!plan) return {status: 'locked'};

    const parsed = extractPreviewItems(plan.xml);
    if (!parsed.blockCount) {
        throw new Error('此扩展没有可预览的积木');
    }
    return {
        status: 'ready',
        items: parsed.items,
        blockCount: parsed.blockCount,
        categoryInfo: plan.categoryInfo,
        withDefinitions: callback => withPreviewDefinitions(plan.categoryInfo, callback)
    };
};

/* ───────────────────────── 4. 临时注册积木定义 + 离屏绘制 ───────────────────────── */

const withPreviewDefinitions = (categoryInfo, callback) => {
    const SB = getScratchBlocks();
    if (!SB || !SB.Blocks) throw new Error('积木编辑器尚未就绪');
    const added = [];
    const fakeTheme = {blocks: BLOCKS_THREE};
    const defineList = list => {
        if (!Array.isArray(list) || !list.length) return;
        const staticJson = [];
        const dynamicEntries = [];
        list.forEach(entry => {
            if (!entry) return;
            if (entry.info && entry.info.isDynamic) {
                dynamicEntries.push(entry);
            } else if (entry.json) {
                staticJson.push(entry.json);
            }
        });
        const seen = new Set();
        const missing = [];
        staticJson.forEach(json => {
            if (!json || !json.type || seen.has(json.type)) return;
            seen.add(json.type);
            if (!SB.Blocks[json.type]) missing.push(json);
        });
        if (missing.length) {
            missing.forEach(json => added.push(json.type));
            SB.defineBlocksWithJsonArray(missing);
        }
        dynamicEntries.forEach(entry => {
            const opcode = `${categoryInfo.id}_${entry.info.opcode}`;
            if (SB.Blocks[opcode]) return;
            added.push(opcode);
            SB.Blocks[opcode] = defineDynamicBlock(SB, categoryInfo, entry, opcode, fakeTheme);
        });
    };
    const customFields = categoryInfo.customFieldTypes || {};
    defineList(Object.keys(customFields).map(name => customFields[name] && customFields[name].scratchBlocksDefinition));
    defineList(categoryInfo.menus);
    defineList(categoryInfo.blocks);
    try {
        return callback();
    } finally {
        added.forEach(type => {
            try {
                delete SB.Blocks[type];
            } catch (error) {
                // ignore
            }
        });
    }
};

/* ───────────────────────── 5. 离屏工作区 & 缩略图 ───────────────────────── */

let thumbStage = null;
let thumbIdSeed = 0;

const dropTextLayer = (SB, workspace) => {
    const Layer = SB.TextLayer;
    if (!Layer) return;
    Object.keys(workspace).forEach(key => {
        if (workspace[key] instanceof Layer) {
            try {
                if (typeof workspace[key].dispose === 'function') workspace[key].dispose();
            } catch (error) {
                // ignore
            }
            workspace[key] = null;
        }
    });
};

const resolveMediaPath = SB => {
    if (SB && typeof SB.pathToMedia === 'string' && /^https?:/.test(SB.pathToMedia)) {
        return SB.pathToMedia;
    }
    try {
        return new URL('/static/blocks-media/default/', window.location.href).href;
    } catch (error) {
        return '/static/blocks-media/default/';
    }
};

const ensureThumbStage = SB => {
    if (thumbStage && thumbStage.SB === SB && thumbStage.div.isConnected) return thumbStage;
    if (thumbStage) {
        try {
            thumbStage.ws.dispose();
        } catch (error) {
            // ignore
        }
        thumbStage.div.remove();
        thumbStage = null;
    }
    const div = document.createElement('div');
    div.className = 'sky-extension-preview-stage';
    div.setAttribute('aria-hidden', 'true');
    div.style.cssText =
        'position:fixed;left:-4000px;top:0;width:900px;height:600px;' +
        'pointer-events:none;opacity:0;';
    document.body.appendChild(div);
    const wasMain = SB.mainWorkspace;
    const ws = SB.inject(div, {
        toolbox: null,
        trashcan: false,
        scrollbars: false,
        readOnly: true,
        media: resolveMediaPath(SB),
        zoom: {controls: false, wheel: false, startScale: 1},
        comments: false,
        collapse: false,
        sounds: false
    });
    if (wasMain) SB.mainWorkspace = wasMain;
    dropTextLayer(SB, ws);
    thumbStage = {SB, div, ws};
    return thumbStage;
};

const drawPreviewBlock = (SB, workspace, xmlText) => {
    const doc = new DOMParser().parseFromString(xmlText, 'text/xml');
    if (!doc || !doc.documentElement || doc.querySelector('parsererror')) return null;
    const copy = doc.documentElement.cloneNode(true);
    copy.removeAttribute('id');
    let block = null;
    SB.Events.disable();
    try {
        block = SB.Xml.domToBlock(copy, workspace);
    } catch (error) {
        return null;
    } finally {
        SB.Events.enable();
    }
    if (!block || typeof block.getSvgRoot !== 'function') return null;
    const node = block.getSvgRoot();
    if (!node) {
        try {
            block.dispose(false);
        } catch (error) {
            // ignore
        }
        return null;
    }
    let box;
    try {
        box = node.getBBox();
    } catch (error) {
        box = {x: 0, y: 0, width: 120, height: 40};
    }
    node.removeAttribute('transform');
    node.id = `sky-ext-thumb-${++thumbIdSeed}`;
    return {
        node,
        id: node.id,
        x: box.x,
        y: box.y,
        width: Math.max(1, box.width),
        height: Math.max(1, box.height),
        dispose: () => {
            SB.Events.disable();
            try {
                block.dispose(false);
            } catch (error) {
                // ignore
            } finally {
                SB.Events.enable();
            }
        }
    };
};

const SCALE = 0.8;

/**
 * 把一批预览条目画成真正的积木缩略图。
 * 调用方必须在使用完后对返回的 thumbs 逐个 dispose()。
 */
export const renderPreviewThumbnails = (preview, items) => {
    const SB = getScratchBlocks();
    if (!SB || !SB.inject || !SB.Xml) throw new Error('积木编辑器尚未就绪');
    const stage = ensureThumbStage(SB);
    const thumbs = [];
    try {
        preview.withDefinitions(() => {
            items.forEach(item => {
                if (item.kind !== 'block') return;
                const thumb = drawPreviewBlock(SB, stage.ws, item.xml);
                if (thumb) thumbs.push(thumb);
            });
        });
    } catch (error) {
        thumbs.forEach(thumb => thumb.dispose());
        throw error;
    }
    if (!thumbs.length) throw new Error('积木预览绘制失败');
    return thumbs;
};

export const PREVIEW_SCALE = SCALE;