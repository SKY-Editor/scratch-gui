/**
 * R138: print a Blockly block stack back into Gandi's JS-like gandi-dsl so a
 * block dragged into an advanced comment can be stored as a ```gandi-dsl fence
 * and previewed / dragged out again. This covers the common Scratch/Gandi
 * blocks; unsupported structures refuse the drop (the block stays in the
 * workspace) instead of writing broken DSL.
 */
import {compileGandiDsl} from './dsl';

const IND = n => '    '.repeat(Math.max(0, n));
const quote = value => JSON.stringify(String(value ?? ''));
const IDENT = /^[\p{L}_$][\p{L}\p{N}_$]*$/u;

const HAT_PATHS = {
    event_whenflagclicked: 'when.flagclicked',
    event_whenkeypressed: 'when.keypressed',
    event_whenthisspriteclicked: 'when.clicked',
    event_whenbackdropswitchesto: 'when.backdropswitches',
    event_whenbroadcastreceived: 'when.receive',
    control_start_as_clone: 'when.startasclone',
    event_whengreaterthan: 'when.greaterthan',
    event_whentouchingobject: 'when.touching'
};

const BINARY = {
    operator_add: ['+', 'NUM1', 'NUM2'],
    operator_subtract: ['-', 'NUM1', 'NUM2'],
    operator_multiply: ['*', 'NUM1', 'NUM2'],
    operator_divide: ['/', 'NUM1', 'NUM2'],
    operator_mod: ['%', 'NUM1', 'NUM2'],
    operator_power: ['**', 'NUM1', 'NUM2'],
    operator_equals: ['==', 'OPERAND1', 'OPERAND2'],
    operator_gt: ['>', 'OPERAND1', 'OPERAND2'],
    operator_lt: ['<', 'OPERAND1', 'OPERAND2'],
    operator_and: ['&&', 'OPERAND1', 'OPERAND2'],
    operator_or: ['||', 'OPERAND1', 'OPERAND2']
};

const MATH_PATHS = {
    abs: 'Math.abs',
    floor: 'Math.floor',
    ceiling: 'Math.ceil',
    sqrt: 'Math.sqrt',
    ln: 'Math.log',
    log: 'Math.log10',
    'e ^': 'Math.exp',
    sin: 'Math.sin',
    cos: 'Math.cos',
    tan: 'Math.tan',
    asin: 'Math.asin',
    acos: 'Math.acos',
    atan: 'Math.atan'
};

const fieldText = (block, name) => {
    try {
        const field = block.getField?.(name);
        if (!field) return '';
        const text = typeof field.getText === 'function' ? field.getText() : field.getValue?.();
        return text == null ? '' : String(text);
    } catch (e) {
        return '';
    }
};

const inputBlock = (block, name) => {
    try {
        return block.getInputTargetBlock?.(name) || null;
    } catch (e) {
        return null;
    }
};

const genericPath = type => {
    const dot = type.indexOf('_');
    if (dot <= 0) return null;
    return `${type.slice(0, dot)}.${type.slice(dot + 1)}`;
};

const valueInput = (block, name, defaults) => {
    const target = inputBlock(block, name);
    if (target) return printExpr(target);
    return defaults?.[name] ?? '0';
};

/** Positional DSL args for a block, in the same order as the compiler schema. */
const genericArgs = block => {
    const args = [];
    for (const input of block.inputList || []) {
        for (const field of input.fieldRow || []) {
            if (!field || !field.name) continue;
            const text = field.getText?.() ?? field.getValue?.() ?? '';
            if (field.name === 'VARIABLE' || field.name === 'LIST' || field.name === 'BROADCAST_OPTION') {
                if (field.name === 'BROADCAST_OPTION') args.push(quote(String(text)));
                else args.push(IDENT.test(String(text)) ? String(text) : null);
            } else {
                args.push(quote(String(text)));
            }
        }
        if (!input.connection) continue;
        const isStatement = input.type === 3 || input.connection.type === 3;
        const target = input.connection.targetBlock?.() || null;
        if (isStatement) {
            const body = target ? printChain(target) : '';
            args.push(`() => {${body ? `\n${body}\n` : ''}}`);
        } else if (target) {
            const value = printExpr(target);
            if (value === null) return null;
            args.push(value);
        } else {
            const isText = /MESSAGE|STRING|TEXT|OPERAND$/.test(input.name || '');
            args.push(isText ? '""' : '0');
        }
    }
    return args.includes(null) ? null : args;
};

const printGenericCall = block => {
    const path = genericPath(block.type);
    if (!path) return null;
    const args = genericArgs(block);
    if (!args) return null;
    return `${path}(${args.join(', ')})`;
};

const printExpr = block => {
    if (!block) return null;
    const type = block.type;
    if (type === 'math_number' || type === 'math_integer' || type === 'math_whole_number' ||
        type === 'math_positive_number' || type === 'math_angle') {
        return String(fieldText(block, 'NUM') || '0');
    }
    if (type === 'text') return quote(fieldText(block, 'TEXT'));
    if (type === 'logic_boolean') {
        return fieldText(block, 'BOOL').toUpperCase() === 'TRUE' ? 'true' : 'false';
    }
    if (type === 'data_variable') {
        const name = fieldText(block, 'VARIABLE');
        return IDENT.test(name) ? name : null;
    }
    if (BINARY[type]) {
        const [op, aName, bName] = BINARY[type];
        const a = valueInput(block, aName);
        const b = valueInput(block, bName);
        if (a === null || b === null) return null;
        return `(${a} ${op} ${b})`;
    }
    if (type === 'operator_not') {
        const arg = valueInput(block, 'OPERAND');
        return arg === null ? null : `!(${arg})`;
    }
    if (type === 'operator_join') {
        const a = valueInput(block, 'STRING1', {STRING1: '""'});
        const b = valueInput(block, 'STRING2', {STRING2: '""'});
        if (a === null || b === null) return null;
        return `join(${a}, ${b})`;
    }
    if (type === 'operator_mathop') {
        const operator = fieldText(block, 'OPERATOR');
        const value = valueInput(block, 'NUM');
        if (value === null) return null;
        if (operator === 'round') return `Math.round(${value})`;
        if (MATH_PATHS[operator]) return `${MATH_PATHS[operator]}(${value})`;
        return null;
    }
    if (type === 'operator_random') {
        const a = valueInput(block, 'FROM');
        const b = valueInput(block, 'TO');
        if (a === null || b === null) return null;
        return `random(${a}, ${b})`;
    }
    if (type.startsWith('operator_') && type.endsWith('_menu')) return null;
    // Menus/knowledge blocks (costume/dropdown shadows) are printed as generic calls.
    return printGenericCall(block);
};

const printCondition = block => {
    if (!block) return 'false';
    return printExpr(block) ?? 'false';
};

const printChain = (head, depth = 0) => {
    const lines = [];
    let current = head;
    while (current) {
        const stmt = printStatement(current, depth);
        if (stmt === null) return null;
        lines.push(`${IND(depth)}${stmt}`);
        // Hats already print their following chain inside the callback.
        if (HAT_PATHS[current.type]) break;
        current = current.getNextBlock?.() || null;
    }
    return lines.join('\n');
};

const printHat = (block, depth, path) => {
    const args = [];
    for (const input of block.inputList || []) {
        for (const field of input.fieldRow || []) {
            if (!field || !field.name) continue;
            const text = field.getText?.() ?? field.getValue?.() ?? '';
            args.push(field.name === 'BROADCAST_OPTION' ? quote(String(text)) : quote(String(text)));
        }
        if (input.connection && input.connection.targetBlock) {
            const target = input.connection.targetBlock();
            if (target) {
                const value = printExpr(target);
                if (value === null) return null;
                args.push(value);
            }
        }
    }
    const next = block.getNextBlock?.() || null;
    const body = next ? printChain(next, depth + 1) : '';
    if (body === null) return null;
    const cb = `() => {${body ? `\n${body}\n${IND(depth)}` : ''}}`;
    return `${path}(${[...args, cb].join(', ')});`;
};

const printStatement = (block, depth) => {
    if (!block) return null;
    const type = block.type;
    if (HAT_PATHS[type]) return printHat(block, depth, HAT_PATHS[type]);
    if (type === 'control_forever') {
        const sub = inputBlock(block, 'SUBSTACK');
        const body = sub ? printChain(sub, depth + 1) : '';
        if (body === null) return null;
        return `while (true) {\n${body}${body ? '\n' : ''}${IND(depth)}}`;
    }
    if (type === 'control_while') {
        const cond = printCondition(inputBlock(block, 'CONDITION'));
        if (cond === null) return null;
        const sub = inputBlock(block, 'SUBSTACK');
        const body = sub ? printChain(sub, depth + 1) : '';
        if (body === null) return null;
        return `while (${cond}) {\n${body}${body ? '\n' : ''}${IND(depth)}}`;
    }
    if (type === 'control_repeat') {
        const times = valueInput(block, 'TIMES');
        if (times === null) return null;
        const sub = inputBlock(block, 'SUBSTACK');
        const body = sub ? printChain(sub, depth + 1) : '';
        if (body === null) return null;
        return `repeat(${times}, () => {${body ? `\n${body}\n${IND(depth)}` : ''}});`;
    }
    if (type === 'control_repeat_until') {
        const cond = printCondition(inputBlock(block, 'CONDITION'));
        if (cond === null) return null;
        const sub = inputBlock(block, 'SUBSTACK');
        const body = sub ? printChain(sub, depth + 1) : '';
        if (body === null) return null;
        return `repeatUntil(${cond}, () => {${body ? `\n${body}\n${IND(depth)}` : ''}});`;
    }
    if (type === 'control_if' || type === 'control_if_else') {
        const cond = printCondition(inputBlock(block, 'CONDITION'));
        if (cond === null) return null;
        const thenSub = inputBlock(block, 'SUBSTACK');
        const thenBody = thenSub ? printChain(thenSub, depth + 1) : '';
        if (thenBody === null) return null;
        let text = `if (${cond}) {\n${thenBody}${thenBody ? '\n' : ''}${IND(depth)}}`;
        if (type === 'control_if_else') {
            const elseSub = inputBlock(block, 'SUBSTACK2');
            const elseBody = elseSub ? printChain(elseSub, depth + 1) : '';
            if (elseBody === null) return null;
            text += ` else {\n${elseBody}${elseBody ? '\n' : ''}${IND(depth)}}`;
        }
        return text;
    }
    if (type === 'control_wait') {
        const duration = valueInput(block, 'DURATION');
        return duration === null ? null : `wait(${duration});`;
    }
    if (type === 'control_stop') {
        const option = fieldText(block, 'STOP_OPTION') || 'all';
        return `stop(${quote(option)});`;
    }
    if (type === 'data_setvariableto') {
        const name = fieldText(block, 'VARIABLE');
        if (!IDENT.test(name)) return null;
        const value = valueInput(block, 'VALUE');
        return value === null ? null : `${name} = ${value};`;
    }
    if (type === 'data_changevariableby') {
        const name = fieldText(block, 'VARIABLE');
        if (!IDENT.test(name)) return null;
        const value = valueInput(block, 'VALUE');
        return value === null ? null : `${name} += ${value};`;
    }
    if (type.startsWith('procedures_') || type.startsWith('control_')) {
        if (type === 'control_wait_until') {
            const cond = printCondition(inputBlock(block, 'CONDITION'));
            return cond === null ? null : `control.wait_until(${cond});`;
        }
        if (type === 'control_create_clone_of') {
            return null;
        }
    }
    const call = printGenericCall(block);
    if (call === null) return null;
    return `${call};`;
};

/** Raw DSL without compile validation (useful for diagnostics/tests). */
export const printBlockDsl = block => {
    if (!block) return null;
    try {
        if (block.isShadow?.() || block.isInsertionMarker?.()) return null;
        const root = typeof block.getRootBlock === 'function' ? block.getRootBlock() : block;
        if (!root) return null;
        const body = printChain(root, 0);
        if (!body) return null;
        return `@at(0, 0)\n${body}\n`;
    } catch (e) {
        return null;
    }
};

/** Print one top-level block stack (root block + its next chain) as gandi-dsl. */
export const blockToGandiDsl = (block, Blockly, options = {}) => {
    const dsl = printBlockDsl(block);
    if (!dsl) return null;
    if (Blockly) {
        const check = compileGandiDsl(dsl, Blockly, options);
        if (!check.ok) {
            blockToGandiDsl.lastError = check.error;
            blockToGandiDsl.lastDsl = dsl;
            return null;
        }
    }
    blockToGandiDsl.lastDsl = dsl;
    blockToGandiDsl.lastError = null;
    return dsl;
};