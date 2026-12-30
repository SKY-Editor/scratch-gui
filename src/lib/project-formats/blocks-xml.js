/**
 * Scratch 3 积木表（SB3 JSON）与 scratch-blocks XML 的互转。
 *
 * 用于 RemixWarp 的 .rj2 / .rj3：
 *   - 读取：XML -> SB3 blocks / comments（把原始值 shadow 压成内联常量数组）
 *   - 写入：SB3 blocks / comments -> 标准 scratch-blocks XML
 *
 * 原始值块类型码与 XML 字段名对齐 scratch-vm serialization/sb3：
 *   4 math_number / 5 math_positive_number / 6 math_whole_number /
 *   7 math_integer / 8 math_angle / 9 colour_picker / 10 text /
 *   11 event_broadcast_menu / 12 data_variable / 13 data_listcontents
 */

const XML_NAMESPACE = 'http://www.w3.org/1999/xhtml';
const XML_HEADER = `<xml xmlns="${XML_NAMESPACE}">`;
const XML_EMPTY = `${XML_HEADER}</xml>`;

const PRIMITIVE_TYPES = {
    math_number: [4, 'NUM'],
    math_positive_number: [5, 'NUM'],
    math_whole_number: [6, 'NUM'],
    math_integer: [7, 'NUM'],
    math_angle: [8, 'NUM'],
    colour_picker: [9, 'COLOUR'],
    text: [10, 'TEXT'],
    event_broadcast_menu: [11, 'BROADCAST_OPTION'],
    data_variable: [12, 'VARIABLE'],
    data_listcontents: [13, 'LIST']
};

const PRIMITIVE_XML = {
    4: {type: 'math_number', field: 'NUM'},
    5: {type: 'math_positive_number', field: 'NUM'},
    6: {type: 'math_whole_number', field: 'NUM'},
    7: {type: 'math_integer', field: 'NUM'},
    8: {type: 'math_angle', field: 'NUM'},
    9: {type: 'colour_picker', field: 'COLOUR'},
    10: {type: 'text', field: 'TEXT'},
    11: {type: 'event_broadcast_menu', field: 'BROADCAST_OPTION'},
    12: {type: 'data_variable', field: 'VARIABLE'},
    13: {type: 'data_listcontents', field: 'LIST'}
};

const VARIABLE_FIELD_TYPES = {
    VARIABLE: '',
    LIST: 'list',
    BROADCAST_OPTION: 'broadcast_msg'
};

/**
 * 转义 XML 文本 / 属性值。
 * @param {*} value 原始值
 * @returns {string} 转义后的字符串
 */
const escapeXml = value => String(typeof value === 'undefined' || value === null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

/**
 * 取节点本地名（去掉命名空间前缀，转小写）。
 * @param {Element} node DOM 节点
 * @returns {string} 本地名
 */
const localNameOf = node => {
    if (!node) return '';
    const raw = node.localName || node.nodeName || '';
    const withoutPrefix = String(raw).replace(/^.*:/, '');
    return withoutPrefix.toLowerCase();
};

/**
 * 读取属性，兼容带命名空间的实现。
 * @param {Element} node DOM 节点
 * @param {string} name 属性名
 * @returns {string|null} 属性值
 */
const getAttr = (node, name) => {
    if (!node || typeof node.getAttribute !== 'function') return null;
    let present = true;
    if (typeof node.hasAttribute === 'function') {
        present = node.hasAttribute(name);
        if (!present && typeof node.hasAttributeNS === 'function') {
            try {
                present = node.hasAttributeNS(XML_NAMESPACE, name);
            } catch (e) {
                present = false;
            }
        }
    }
    if (!present) return null;
    let value = node.getAttribute(name);
    if (value === null || typeof value === 'undefined' || value === '') {
        try {
            const nsValue = node.getAttributeNS(XML_NAMESPACE, name);
            if (nsValue !== null && typeof nsValue !== 'undefined' && nsValue !== '') value = nsValue;
        } catch (e) {
            // ignore
        }
    }
    return value === null || typeof value === 'undefined' ? null : String(value);
};

/**
 * 取直接子元素。
 * @param {Element} node DOM 节点
 * @returns {Array<Element>} 子元素
 */
const childElements = node => {
    const out = [];
    if (!node || !node.childNodes) return out;
    for (let i = 0; i < node.childNodes.length; i++) {
        const child = node.childNodes[i];
        if (child && child.nodeType === 1) out.push(child);
    }
    return out;
};

/**
 * 解析 <mutation> 为 scratch-vm mutation-adapter 可直接消费的对象。
 * @param {Element} node mutation 元素
 * @returns {object} mutation 对象
 */
const parseMutation = node => {
    const mutation = {tagName: 'mutation', children: []};
    const attrs = node && node.attributes ? node.attributes : [];
    for (let i = 0; i < attrs.length; i++) {
        const attr = attrs[i];
        const rawName = attr.name || attr.nodeName || '';
        const name = String(rawName).replace(/^.*:/, '');
        if (!name || name === 'xmlns') continue;
        const value = attr.value === null || typeof attr.value === 'undefined' ? '' : String(attr.value);
        if (name === 'blockinfo' || name === 'blockInfo') {
            try {
                mutation.blockInfo = JSON.parse(value);
            } catch (e) {
                mutation.blockinfo = value;
            }
            continue;
        }
        mutation[name] = value;
    }
    childElements(node).forEach(child => {
        mutation.children.push(parseMutation(child));
    });
    return mutation;
};

/**
 * 解析 <comment> 元素为 sb3 comment 对象。
 * @param {Element} node comment 元素
 * @param {string|null} blockId 所属积木 id
 * @param {object} comments 注释表（原地写入）
 * @param {Set<string>} usedCommentIds 已占用注释 id
 * @returns {string} 注释 id
 */
const parseComment = (node, blockId, comments, usedCommentIds) => {
    let id = getAttr(node, 'id');
    if (!id || usedCommentIds.has(id)) {
        let seq = 0;
        let candidate = id || `comment_${Date.now().toString(36)}_0`;
        while (usedCommentIds.has(candidate)) {
            seq++;
            candidate = `${id || `comment_${Date.now().toString(36)}`}_${seq}`;
        }
        id = candidate;
    }
    usedCommentIds.add(id);

    const numberAttr = (name, fallback) => {
        const raw = getAttr(node, name);
        if (raw === null || raw === '') return fallback;
        const parsed = parseFloat(raw);
        return Number.isFinite(parsed) ? parsed : fallback;
    };
    const pinned = getAttr(node, 'pinned');
    const minimized = getAttr(node, 'minimized');
    comments[id] = {
        id: id,
        blockId: pinned === 'false' ? null : blockId,
        x: numberAttr('x', 0),
        y: numberAttr('y', 0),
        width: numberAttr('w', 200),
        height: numberAttr('h', 200),
        minimized: minimized === 'true' || minimized === '1',
        text: node.textContent || ''
    };
    return id;
};

/**
 * 把 XML 文本解析为 SB3 blocks 与 comments。
 * @param {string} xmlText XML 文本（可以是片段或完整 <xml>）
 * @returns {{blocks: object, comments: object}} 标准 SB3 积木表与注释表
 */
const parseBlocksXml = xmlText => {
    const result = {blocks: {}, comments: {}};
    if (typeof DOMParser === 'undefined') return result;

    const source = /^\s*<xml[\s>]/i.test(xmlText || '') ?
        xmlText :
        `${XML_HEADER}${xmlText || ''}</xml>`;
    let doc;
    try {
        doc = (new DOMParser()).parseFromString(source, 'application/xml');
    } catch (e) {
        return result;
    }
    if (!doc || !doc.documentElement) return result;
    if (doc.documentElement.nodeName === 'parsererror' ||
        doc.getElementsByTagName('parsererror').length) {
        return result;
    }

    const blocks = {};
    const comments = {};
    const usedBlockIds = new Set();
    const usedCommentIds = new Set();
    const memo = new Map();
    const building = new Set();
    let generatedSeq = 0;

    const nextBlockId = () => {
        const base = `rj_${Date.now().toString(36)}_`;
        let candidate = `${base}${(generatedSeq++).toString(36)}`;
        while (usedBlockIds.has(candidate)) {
            candidate = `${base}${(generatedSeq++).toString(36)}`;
        }
        usedBlockIds.add(candidate);
        return candidate;
    };

    const registerId = preferred => {
        if (preferred && !usedBlockIds.has(preferred)) {
            usedBlockIds.add(preferred);
            return preferred;
        }
        return nextBlockId();
    };

    const buildPrimitiveArray = (node, type, isTopLevel, x, y) => {
        const info = PRIMITIVE_TYPES[type];
        const fieldName = info[1];
        let fieldValue = '';
        let fieldId = null;
        childElements(node).forEach(child => {
            if (localNameOf(child) !== 'field') return;
            if ((getAttr(child, 'name') || '') !== fieldName) return;
            fieldValue = child.textContent || '';
            const id = getAttr(child, 'id');
            if (id !== null) fieldId = id;
        });
        const out = [info[0], fieldValue];
        if (type === 'event_broadcast_menu' || type === 'data_variable' || type === 'data_listcontents') {
            if (fieldId !== null) out.push(fieldId);
            if (isTopLevel) {
                out.push(Math.round(x || 0), Math.round(y || 0));
            }
        }
        return out;
    };

    const buildNode = (node, isRoot) => {
        const tag = localNameOf(node);
        if (tag !== 'block' && tag !== 'shadow') return null;
        if (building.has(node)) return null;

        const type = getAttr(node, 'type') || '';
        const xRaw = getAttr(node, 'x');
        const yRaw = getAttr(node, 'y');
        const x = parseFloat(xRaw === null ? '0' : xRaw) || 0;
        const y = parseFloat(yRaw === null ? '0' : yRaw) || 0;
        const isTopLevel = Boolean(isRoot || xRaw !== null || yRaw !== null);

        if (Object.prototype.hasOwnProperty.call(PRIMITIVE_TYPES, type)) {
            const value = buildPrimitiveArray(node, type, isTopLevel, x, y);
            const cached = {id: null, value: value};
            memo.set(node, cached);
            return cached;
        }

        const preferredId = getAttr(node, 'id');
        const id = registerId(preferredId);
        const block = {
            opcode: type,
            next: null,
            parent: null,
            inputs: {},
            fields: {},
            shadow: tag === 'shadow',
            topLevel: isTopLevel
        };
        if (isTopLevel) {
            block.x = Math.round(x);
            block.y = Math.round(y);
        }

        const cached = {id: id, value: block};
        memo.set(node, cached);
        building.add(node);
        blocks[id] = block;

        let commentNode = null;
        childElements(node).forEach(child => {
            const childTag = localNameOf(child);
            if (childTag === 'field') {
                const name = getAttr(child, 'name') || '';
                const fieldId = getAttr(child, 'id');
                const field = [child.textContent || ''];
                if (fieldId !== null) field.push(fieldId);
                block.fields[name] = field;
                return;
            }
            if (childTag === 'mutation') {
                block.mutation = parseMutation(child);
                return;
            }
            if (childTag === 'comment') {
                commentNode = child;
                return;
            }
            if (childTag === 'next') {
                const nextNode = childElements(child).find(item => {
                    const name = localNameOf(item);
                    return name === 'block' || name === 'shadow';
                });
                if (nextNode) {
                    const built = buildNode(nextNode, false);
                    if (built && !Array.isArray(built.value)) {
                        block.next = built.id;
                    }
                }
                return;
            }
            if (childTag === 'value' || childTag === 'statement') {
                const inputName = getAttr(child, 'name') || '';
                const items = childElements(child).filter(item => {
                    const name = localNameOf(item);
                    return name === 'block' || name === 'shadow';
                });
                if (!items.length) return;

                const decode = item => {
                    const built = buildNode(item, false);
                    if (!built) return null;
                    return Array.isArray(built.value) ? built.value : built.id;
                };

                if (items.length === 1) {
                    const value = decode(items[0]);
                    if (value === null) return;
                    const isShadow = localNameOf(items[0]) === 'shadow';
                    block.inputs[inputName] = (Array.isArray(value) || isShadow) ? [1, value] : [2, value];
                    return;
                }

                // 常规顺序为 <block> 在前、<shadow> 在后；这里同时兼容反序。
                let realNode = null;
                let shadowNode = null;
                items.forEach(item => {
                    if (localNameOf(item) === 'shadow') {
                        if (!shadowNode) shadowNode = item;
                    } else if (!realNode) {
                        realNode = item;
                    }
                });
                if (!realNode) realNode = items[0];
                if (!shadowNode) shadowNode = items[1];

                const real = decode(realNode);
                const shadow = shadowNode ? decode(shadowNode) : null;
                if (real === null && shadow === null) return;
                if (shadow === null) {
                    block.inputs[inputName] = Array.isArray(real) ? [1, real] : [2, real];
                    return;
                }
                if (real === null) {
                    block.inputs[inputName] = [1, shadow];
                    return;
                }
                const samePrimitive = Array.isArray(real) && Array.isArray(shadow) &&
                    JSON.stringify(real) === JSON.stringify(shadow);
                if (samePrimitive || real === shadow) {
                    block.inputs[inputName] = [1, real];
                } else {
                    block.inputs[inputName] = [3, real, shadow];
                }
            }
        });

        if (commentNode) {
            const commentId = parseComment(commentNode, id, comments, usedCommentIds);
            block.comment = commentId;
        }

        building.delete(node);
        return cached;
    };

    const root = doc.documentElement;
    childElements(root).forEach(child => {
        const tag = localNameOf(child);
        if (tag === 'block' || tag === 'shadow') {
            buildNode(child, true);
        } else if (tag === 'comment') {
            parseComment(child, null, comments, usedCommentIds);
        }
    });

    // 补 parent 指针。子积木可能出现在 next 或 inputs（含被遮挡的 shadow）。
    Object.keys(blocks).forEach(parentId => {
        const parent = blocks[parentId];
        if (!parent || typeof parent !== 'object') return;
        if (parent.next && blocks[parent.next] && !Array.isArray(blocks[parent.next])) {
            blocks[parent.next].parent = parentId;
        }
        Object.keys(parent.inputs || {}).forEach(inputName => {
            const input = parent.inputs[inputName];
            if (!Array.isArray(input)) return;
            for (let i = 1; i < input.length; i++) {
                const ref = input[i];
                if (typeof ref === 'string' && blocks[ref] && !Array.isArray(blocks[ref])) {
                    blocks[ref].parent = parentId;
                }
            }
        });
    });

    result.blocks = blocks;
    result.comments = comments;
    return result;
};

/**
 * 只返回 blocks 的兼容包装（对齐 RemixWarp xml2blocks 的返回形态）。
 * @param {string} xmlText XML 文本
 * @returns {object} SB3 积木表
 */
const xmlToSb3Blocks = xmlText => parseBlocksXml(xmlText).blocks;

/**
 * 把 SB3 primitive 数组渲染为 XML 节点。
 * @param {Array} primitive 原始值数组
 * @param {object} options 选项
 * @param {string} options.id 节点 id
 * @param {string} options.tag 'shadow' 或 'block'
 * @param {boolean} [options.includeCoords] 是否写顶层坐标
 * @returns {string} XML 片段
 */
const primitiveToXml = (primitive, options) => {
    if (!Array.isArray(primitive)) return '';
    const code = primitive[0];
    const meta = PRIMITIVE_XML[code];
    if (!meta) {
        return `<${options.tag} id="${escapeXml(options.id)}" type="text"></${options.tag}>`;
    }
    let value = primitive[1];
    if (typeof value === 'undefined' || value === null) value = '';
    const fieldId = (code === 11 || code === 12 || code === 13) ? primitive[2] : null;
    const x = primitive[3];
    const y = primitive[4];
    const attrs = [`id="${escapeXml(options.id)}"`, `type="${meta.type}"`];
    if (options.includeCoords && typeof x !== 'undefined' && typeof y !== 'undefined') {
        attrs.push(`x="${Math.round(Number(x) || 0)}"`, `y="${Math.round(Number(y) || 0)}"`);
    }
    let fieldAttrs = `name="${meta.field}"`;
    if (typeof fieldId !== 'undefined' && fieldId !== null) {
        fieldAttrs += ` id="${escapeXml(fieldId)}"`;
    }
    if (Object.prototype.hasOwnProperty.call(VARIABLE_FIELD_TYPES, meta.field)) {
        fieldAttrs += ` variabletype="${VARIABLE_FIELD_TYPES[meta.field]}"`;
    }
    return `<${options.tag} ${attrs.join(' ')}>` +
        `<field ${fieldAttrs}>${escapeXml(value)}</field>` +
        `</${options.tag}>`;
};

/**
 * 把 SB3 mutation 对象渲染为 XML。
 * @param {object|string} mutation mutation 对象或 XML 字符串
 * @returns {string} mutation XML
 */
const mutationToXml = mutation => {
    if (typeof mutation === 'string') {
        const trimmed = mutation.trim();
        return trimmed.charAt(0) === '<' ? trimmed : '';
    }
    if (!mutation || typeof mutation !== 'object') return '';
    const tagName = mutation.tagName || 'mutation';
    const attrs = [];
    Object.keys(mutation).forEach(key => {
        if (key === 'tagName' || key === 'children') return;
        let value = mutation[key];
        if (key === 'blockInfo') {
            try {
                value = JSON.stringify(value);
            } catch (e) {
                value = String(value);
            }
        } else if (value && typeof value === 'object') {
            try {
                value = JSON.stringify(value);
            } catch (e) {
                value = String(value);
            }
        }
        if (value === null || typeof value === 'undefined') return;
        attrs.push(` ${key}="${escapeXml(value)}"`);
    });
    let inner = '';
    const children = Array.isArray(mutation.children) ? mutation.children : [];
    children.forEach(child => {
        inner += mutationToXml(child);
    });
    return `<${tagName}${attrs.join('')}>${inner}</${tagName}>`;
};

/**
 * 渲染 comment 为 XML（对齐 scratch-vm Comment.toXML）。
 * @param {object} comment SB3 注释对象
 * @param {string} id 注释 id
 * @param {boolean} pinned 是否钉在积木上
 * @returns {string} comment XML
 */
const commentToXml = (comment, id, pinned) => {
    const c = comment || {};
    const x = Math.round(Number(c.x) || 0);
    const y = Math.round(Number(c.y) || 0);
    const width = Math.round(Number(c.width) || 200);
    const height = Math.round(Number(c.height) || 200);
    const minimized = c.minimized ? 'true' : 'false';
    return `<comment id="${escapeXml(c.id || id)}" x="${x}" y="${y}" w="${width}" h="${height}" ` +
        `pinned="${pinned ? 'true' : 'false'}" minimized="${minimized}">` +
        `${escapeXml(c.text || '')}</comment>`;
};

/**
 * 把 SB3 blocks / comments 转成标准 scratch-blocks XML（带 <xml> 根节点）。
 * @param {object} blocks SB3 积木表
 * @param {object} [comments] SB3 注释表
 * @returns {string} XML 文本
 */
const sb3BlocksToXml = (blocks, comments) => {
    const hasBlocks = Boolean(blocks && typeof blocks === 'object' && Object.keys(blocks).length);
    const hasComments = Boolean(comments && typeof comments === 'object' && Object.keys(comments).length);
    if (!hasBlocks && !hasComments) {
        return XML_EMPTY;
    }
    const safeBlocks = hasBlocks ? blocks : {};
    const commentMap = comments && typeof comments === 'object' ? comments : {};
    const commentIdByBlockId = {};
    Object.keys(commentMap).forEach(commentId => {
        const comment = commentMap[commentId];
        if (comment && comment.blockId && !commentIdByBlockId[comment.blockId]) {
            commentIdByBlockId[comment.blockId] = commentId;
        }
    });
    const emittedComments = new Set();
    const renderedBlocks = new Set();
    let shadowSeq = 0;
    let renderBlockById = null;

    const nextShadowId = () => {
        let id;
        do {
            id = `shadow_${(shadowSeq++).toString(36)}`;
        } while (renderedBlocks.has(id));
        return id;
    };

    const renderInputChild = (ref, role) => {
        if (typeof ref === 'string') {
            return renderBlockById(ref);
        }
        if (Array.isArray(ref)) {
            const id = nextShadowId();
            const isBlockRole = role === 'block';
            return primitiveToXml(ref, {
                id: id,
                tag: isBlockRole ? 'block' : 'shadow',
                includeCoords: isBlockRole
            });
        }
        return '';
    };

    renderBlockById = (id, forceTag) => {
        const block = safeBlocks[id];
        if (!block) return '';
        if (Array.isArray(block)) {
            const shadowId = String(id);
            renderedBlocks.add(shadowId);
            return primitiveToXml(block, {
                id: shadowId,
                tag: forceTag || 'shadow',
                includeCoords: forceTag === 'block'
            });
        }
        if (typeof block !== 'object') return '';
        const renderKey = String(id);
        if (renderedBlocks.has(renderKey)) return '';
        renderedBlocks.add(renderKey);

        const tag = forceTag || (block.shadow ? 'shadow' : 'block');
        const attrs = [`id="${escapeXml(id)}"`, `type="${escapeXml(block.opcode || '')}"`];
        if (block.topLevel) {
            attrs.push(`x="${Math.round(Number(block.x) || 0)}"`, `y="${Math.round(Number(block.y) || 0)}"`);
        }
        let xml = `<${tag} ${attrs.join(' ')}>`;

        const commentId = block.comment ? String(block.comment) :
            (commentIdByBlockId[String(id)] || null);
        if (commentId) {
            if (Object.prototype.hasOwnProperty.call(commentMap, commentId)) {
                if (!emittedComments.has(commentId)) {
                    emittedComments.add(commentId);
                    xml += commentToXml(commentMap[commentId], commentId, true);
                }
            } else if (!emittedComments.has(commentId)) {
                emittedComments.add(commentId);
                xml += `<comment id="${escapeXml(commentId)}" x="0" y="0" w="200" h="200" ` +
                    'pinned="true" minimized="false"></comment>';
            }
        }

        if (block.mutation) {
            xml += mutationToXml(block.mutation);
        }

        const inputs = block.inputs && typeof block.inputs === 'object' ? block.inputs : {};
        Object.keys(inputs).forEach(inputName => {
            const input = inputs[inputName];
            if (!Array.isArray(input) || input.length < 2) return;
            const relation = input[0];
            let inner = '';
            if (relation === 1 || relation === 2 || relation === 3) {
                if (relation === 3) {
                    const real = input[1];
                    const shadow = input[2];
                    inner = renderInputChild(real, 'block');
                    if (shadow !== null && typeof shadow !== 'undefined' &&
                        !(typeof shadow === 'string' && shadow === real)) {
                        inner += renderInputChild(shadow, 'shadow');
                    }
                } else {
                    inner = renderInputChild(input[1], relation === 2 ? 'block' : 'shadow');
                }
            } else {
                inner = renderInputChild(input[1], 'block');
            }
            if (inner) {
                xml += `<value name="${escapeXml(inputName)}">${inner}</value>`;
            }
        });

        const fields = block.fields && typeof block.fields === 'object' ? block.fields : {};
        Object.keys(fields).forEach(fieldName => {
            const field = fields[fieldName];
            const parts = Array.isArray(field) ? field : [field];
            const value = parts[0] === null || typeof parts[0] === 'undefined' ? '' : parts[0];
            const fieldId = parts[1];
            let fieldXml = `<field name="${escapeXml(fieldName)}"`;
            if (fieldId !== null && typeof fieldId !== 'undefined') {
                fieldXml += ` id="${escapeXml(fieldId)}"`;
            }
            if (Object.prototype.hasOwnProperty.call(VARIABLE_FIELD_TYPES, fieldName)) {
                fieldXml += ` variabletype="${VARIABLE_FIELD_TYPES[fieldName]}"`;
            }
            fieldXml += `>${escapeXml(value)}</field>`;
            xml += fieldXml;
        });

        if (block.next && safeBlocks[block.next]) {
            const nextXml = renderBlockById(block.next);
            if (nextXml) xml += `<next>${nextXml}</next>`;
        }
        xml += `</${tag}>`;
        return xml;
    };

    // 计算被引用的积木，避免 topLevel=false 的孤立块丢失。
    const referenced = new Set();
    Object.keys(safeBlocks).forEach(id => {
        const block = safeBlocks[id];
        if (!block || typeof block !== 'object' || Array.isArray(block)) return;
        if (block.next) referenced.add(String(block.next));
        const inputs = block.inputs || {};
        Object.keys(inputs).forEach(inputName => {
            const input = inputs[inputName];
            if (!Array.isArray(input)) return;
            for (let i = 1; i < input.length; i++) {
                if (typeof input[i] === 'string') referenced.add(input[i]);
            }
        });
    });

    const roots = [];
    Object.keys(safeBlocks).forEach(id => {
        const block = safeBlocks[id];
        if (!block) return;
        if (Array.isArray(block)) {
            const hasCoords = (block[0] === 11 || block[0] === 12 || block[0] === 13) && block.length >= 5;
            if (hasCoords) roots.push(id);
            return;
        }
        if (typeof block !== 'object') return;
        if (block.topLevel) roots.push(id);
    });
    Object.keys(safeBlocks).forEach(id => {
        const block = safeBlocks[id];
        if (!block || typeof block !== 'object' || Array.isArray(block)) return;
        if (!block.topLevel && !referenced.has(id) && !roots.includes(id)) roots.push(id);
    });

    let inner = '';
    roots.forEach(id => {
        const block = safeBlocks[id];
        inner += renderBlockById(id, Array.isArray(block) ? 'block' : null);
    });
    // 没被脚本承载的孤立积木（例如 parent 指向不存在的块）兜底输出，避免静默丢代码。
    Object.keys(safeBlocks).forEach(id => {
        if (renderedBlocks.has(String(id))) return;
        const block = safeBlocks[id];
        if (Array.isArray(block)) return;
        if (block && typeof block === 'object') {
            if (!block.topLevel) {
                const cloneId = String(id);
                if (!renderedBlocks.has(cloneId)) {
                    const patched = Object.assign({}, block, {topLevel: true, x: 0, y: 0});
                    safeBlocks[id] = patched;
                    inner += renderBlockById(id);
                    safeBlocks[id] = block;
                }
            }
        }
    });

    // 未挂在积木上的工作区注释也写进根节点，读回时不会丢失。
    Object.keys(commentMap).forEach(id => {
        if (emittedComments.has(id)) return;
        emittedComments.add(id);
        inner += commentToXml(commentMap[id], id, false);
    });

    return `${XML_HEADER}${inner}</xml>`;
};

export {
    XML_EMPTY,
    XML_HEADER,
    XML_NAMESPACE,
    parseBlocksXml,
    sb3BlocksToXml,
    xmlToSb3Blocks
};
