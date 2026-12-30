import codePayload from './code-payload';
import {saveBackpackObject, LOCAL_API} from '../backpack-api';

const BACKPACK_ITEMS_ADDED_EVENT = 'sky-backpack-items-added';
let fallbackIdCounter = 0;

const ensureId = node => {
    let id = node.getAttribute('id');
    if (!id) {
        id = `sky_backpack_${Date.now()}_${fallbackIdCounter++}`;
        node.setAttribute('id', id);
    }
    return id;
};

const mutationElementToObject = mutationEl => {
    const obj = {};
    obj.tagName = mutationEl.tagName.toLowerCase();
    obj.children = [];
    for (const attr of Array.from(mutationEl.attributes)) {
        if (attr.name === 'xmlns') continue;
        obj[attr.name] = attr.value;
        if (attr.name === 'blockinfo') {
            try {
                obj.blockInfo = JSON.parse(obj.blockinfo);
            } catch (err) {
                // 与 scratch-vm 的 mutation-adapter 保持一致：保留原始字段
            }
            delete obj.blockinfo;
        }
    }
    for (const child of Array.from(mutationEl.children)) {
        obj.children.push(mutationElementToObject(child));
    }
    return obj;
};

// 把 Blockly 的单个积木 XML DOM 转成 scratch-vm 可导入的积木对象列表。
// 字段结构与 scratch-vm/src/engine/adapter.js（拖动积木出工作区时使用）保持一致。
const blockDomToBlockObjects = rootBlockDom => {
    const blocks = {};

    const visit = (blockDom, isTopBlock, parentId) => {
        const tagName = (blockDom.tagName || '').toLowerCase();
        const id = ensureId(blockDom);
        const block = {
            id,
            opcode: blockDom.getAttribute('type') || '',
            inputs: {},
            fields: {},
            next: null,
            topLevel: isTopBlock,
            parent: parentId,
            shadow: tagName === 'shadow'
        };
        const x = blockDom.getAttribute('x');
        const y = blockDom.getAttribute('y');
        if (x !== null) block.x = x;
        if (y !== null) block.y = y;
        blocks[id] = block;

        for (const child of Array.from(blockDom.children)) {
            const name = (child.tagName || '').toLowerCase();
            if (name === 'field') {
                const fieldName = child.getAttribute('name');
                if (!fieldName) continue;
                const field = {
                    name: fieldName,
                    value: child.textContent || ''
                };
                const fieldId = child.getAttribute('id');
                if (fieldId !== null) field.id = fieldId;
                const variableType = child.getAttribute('variabletype');
                if (variableType !== null) field.variableType = variableType;
                block.fields[fieldName] = field;
            } else if (name === 'comment') {
                block.comment = child.getAttribute('id');
            } else if (name === 'mutation') {
                block.mutation = mutationElementToObject(child);
            } else if (name === 'value' || name === 'statement') {
                let childBlockNode = null;
                let childShadowNode = null;
                for (const grandChild of Array.from(child.children)) {
                    const grandName = (grandChild.tagName || '').toLowerCase();
                    if (grandName === 'block') {
                        childBlockNode = grandChild;
                    } else if (grandName === 'shadow') {
                        childShadowNode = grandChild;
                    }
                }
                if (!childBlockNode) childBlockNode = childShadowNode;
                if (!childBlockNode) continue;
                const childId = ensureId(childBlockNode);
                const shadowId = childShadowNode ? ensureId(childShadowNode) : null;
                visit(childBlockNode, false, id);
                if (childShadowNode && childBlockNode !== childShadowNode) {
                    visit(childShadowNode, false, id);
                }
                const inputName = child.getAttribute('name');
                block.inputs[inputName] = {
                    name: inputName,
                    block: childId,
                    shadow: shadowId
                };
            } else if (name === 'next') {
                let nextBlockNode = null;
                for (const grandChild of Array.from(child.children)) {
                    const grandName = (grandChild.tagName || '').toLowerCase();
                    if (grandName === 'block' || grandName === 'shadow') {
                        nextBlockNode = grandChild;
                        break;
                    }
                }
                if (!nextBlockNode) continue;
                const nextId = ensureId(nextBlockNode);
                visit(nextBlockNode, false, id);
                block.next = nextId;
            }
        }
    };

    visit(rootBlockDom, true, null);
    return Object.keys(blocks).map(id => blocks[id]);
};

const removeDirectNextElement = blockDom => {
    for (const child of Array.from(blockDom.children)) {
        if ((child.tagName || '').toLowerCase() === 'next') {
            blockDom.removeChild(child);
            break;
        }
    }
};

// 多选存入时，只保留与最外层根积木连续相连、且同样处于选中状态的 next 积木串。
const trimUnselectedNext = (blockDom, selectedIds) => {
    let current = blockDom;
    let guard = 0;
    while (current && guard++ < 10000) {
        let nextElement = null;
        for (const child of Array.from(current.children)) {
            if ((child.tagName || '').toLowerCase() === 'next') {
                nextElement = child;
                break;
            }
        }
        if (!nextElement) break;
        let nextBlock = null;
        for (const child of Array.from(nextElement.children)) {
            const tagName = (child.tagName || '').toLowerCase();
            if (tagName === 'block' || tagName === 'shadow') {
                nextBlock = child;
                break;
            }
        }
        if (!nextBlock) {
            current.removeChild(nextElement);
            break;
        }
        const nextId = nextBlock.getAttribute('id');
        if (!nextId || !selectedIds.has(nextId)) {
            current.removeChild(nextElement);
            break;
        }
        current = nextBlock;
    }
    return blockDom;
};

const getSaveGroups = (block, selection) => {
    if (!block) return [];
    const multiSelected = Boolean(
        selection &&
        typeof selection.isActiveOnWorkspace === 'function' &&
        selection.isActiveOnWorkspace(block.workspace) &&
        typeof selection.isSelected === 'function' &&
        selection.isSelected(block) &&
        selection.selectedIds && selection.selectedIds.size > 1
    );
    if (!multiSelected) {
        return [{root: block, withSelection: false}];
    }
    const roots = typeof selection.getOperationRoots === 'function' ? selection.getOperationRoots() : [];
    if (!roots.length) {
        return [{root: block, withSelection: false}];
    }
    return roots.map(root => ({root, withSelection: true}));
};

const serializeRootBlock = (ScratchBlocks, root, withNext) => {
    const blockDom = ScratchBlocks.Xml.blockToDom(root);
    if (!withNext) {
        removeDirectNextElement(blockDom);
    }
    const xy = typeof root.getRelativeToSurfaceXY === 'function' ?
        root.getRelativeToSurfaceXY() :
        {x: 0, y: 0};
    const rtl = Boolean(root.workspace && root.workspace.RTL);
    blockDom.setAttribute('x', String(Math.round(rtl ? -xy.x : xy.x)));
    blockDom.setAttribute('y', String(Math.round(xy.y)));
    return blockDom;
};

const createThumbnailSvgClone = (block, includedIds) => {
    const svgRoot = block && typeof block.getSvgRoot === 'function' && block.getSvgRoot();
    if (!svgRoot) return null;
    const clone = svgRoot.cloneNode(true);
    if (clone.classList) clone.classList.remove('blocklySelected');
    for (const node of Array.from(clone.querySelectorAll('.blocklySelected'))) {
        node.classList.remove('blocklySelected');
    }
    for (const decor of Array.from(clone.querySelectorAll(
        '.sky-block-select-outline, .sky-block-select-box'
    ))) {
        if (decor.parentNode) decor.parentNode.removeChild(decor);
    }
    // 只保留本次实际存入背包的积木，避免单个积木的缩略图带入下方未存入的积木串。
    for (const draggable of Array.from(clone.querySelectorAll('.blocklyDraggable'))) {
        if (!draggable.parentNode) continue;
        const dataId = draggable.getAttribute('data-id');
        if (dataId && !includedIds.has(dataId)) {
            draggable.parentNode.removeChild(draggable);
        }
    }
    return clone;
};

/**
 * 把右键菜单触发的一个或多个积木分组存入本地背包。
 * - 普通右键：只存右键的那一个积木（不带上/下相连的整串积木）。
 * - 多选联动：把选中的积木按最外层根积木分组，分开的多个积木分别存为多个背包内容。
 * @param {object} options options
 * @param {object} options.ScratchBlocks ScratchBlocks namespace
 * @param {object} options.vm scratch-vm instance
 * @param {object} options.block right-clicked Blockly block
 * @param {object} options.selection block selection controller
 * @param {string} [options.host] backpack host
 * @return {Promise<Array<object>>} saved backpack items
 */
const saveBlocksToBackpack = async ({
    ScratchBlocks,
    vm,
    block,
    selection,
    host = LOCAL_API
}) => {
    if (!block || !block.workspace) return [];
    const groups = getSaveGroups(block, selection);
    if (!groups.length) return [];
    const selectedIds = selection && selection.selectedIds ? new Set(selection.selectedIds) : new Set();
    const savedItems = [];
    try {
        for (const group of groups) {
            const root = group.root;
            if (!root || !root.workspace) continue;
            if (!ScratchBlocks || !ScratchBlocks.Xml || typeof ScratchBlocks.Xml.blockToDom !== 'function') continue;
            const blockDom = serializeRootBlock(ScratchBlocks, root, Boolean(group.withSelection));
            if (group.withSelection) trimUnselectedNext(blockDom, selectedIds);

            const blockObjects = blockDomToBlockObjects(blockDom);
            const includedIds = new Set(blockObjects.map(item => item.id));
            const standaloneBlocks = vm && typeof vm.exportStandaloneBlocks === 'function' ?
                vm.exportStandaloneBlocks(blockObjects) :
                blockObjects;
            const svgClone = createThumbnailSvgClone(root, includedIds);
            const payload = await codePayload({
                blockObjects: standaloneBlocks,
                topBlockId: root.id,
                blockSvgRoot: svgClone
            });
            const item = await saveBackpackObject({
                host,
                type: payload.type,
                mime: payload.mime,
                name: payload.name,
                body: payload.body,
                thumbnail: payload.thumbnail
            });
            savedItems.push(item);
        }
    } finally {
        if (savedItems.length && typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
            window.dispatchEvent(new CustomEvent(BACKPACK_ITEMS_ADDED_EVENT, {
                detail: {items: savedItems.slice()}
            }));
        }
    }
    return savedItems;
};

export {
    BACKPACK_ITEMS_ADDED_EVENT,
    blockDomToBlockObjects,
    getSaveGroups,
    saveBlocksToBackpack
};
