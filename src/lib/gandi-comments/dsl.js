/**
 * R138: a lightweight reader for the subset of Gandi's gandi-dsl used inside
 * advanced comments. It does NOT execute anything: it parses the JS-like text
 * into Scratch/Gandi blocks so comments can show real block previews and a
 * snippet can be dropped back into the workspace.
 *
 * Complex scripts, declarations, frames, multi-root scripts or anything we
 * cannot represent fall back to the original DSL source (same behaviour as
 * Gandi's comment thumbnails: full source instead of an incomplete picture).
 */

/* ------------------------------------------------------------------ */
/* Tokenizer                                                           */
/* ------------------------------------------------------------------ */

const OPERATORS = [
    '===', '!==', '=>', '**=', '...', '==', '!=', '<=', '>=', '&&', '||', '**',
    '+=', '-=', '*=', '/=', '%=', '++', '--',
    '(', ')', '{', '}', '[', ']', ';', ',', '.', ':', '?', '+', '-', '*', '/', '%', '<', '>', '=', '!', '@'
];

const isIdentStart = ch => /[\p{L}_$]/u.test(ch);
const isIdentPart = ch => /[\p{L}\p{N}_$]/u.test(ch);

const tokenize = src => {
    const tokens = [];
    let i = 0;
    const n = src.length;
    while (i < n) {
        const ch = src[i];
        if (/\s/.test(ch)) {
            i++;
            continue;
        }
        if (ch === '/' && src[i + 1] === '/') {
            while (i < n && src[i] !== '\n') i++;
            continue;
        }
        if (ch === '/' && src[i + 1] === '*') {
            i += 2;
            while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i++;
            i = Math.min(n, i + 2);
            continue;
        }
        if (ch === '"' || ch === "'" || ch === '`') {
            const quote = ch;
            let j = i + 1;
            let value = '';
            let interpolated = false;
            while (j < n && src[j] !== quote) {
                if (src[j] === '\\') {
                    const next = src[j + 1];
                    if (next === 'n') value += '\n';
                    else if (next === 't') value += '\t';
                    else if (next === 'r') value += '\r';
                    else if (next === '\\' || next === '"' || next === "'" || next === '`') value += next;
                    else if (next === 'u' && src[j + 2] === '{') {
                        const end = src.indexOf('}', j + 3);
                        const code = parseInt(src.slice(j + 3, end), 16);
                        value += Number.isFinite(code) ? String.fromCodePoint(code) : '';
                        j = end;
                    } else value += next ?? '';
                    j += 2;
                    continue;
                }
                if (quote === '`' && src[j] === '$' && src[j + 1] === '{') {
                    interpolated = true;
                    let depth = 1;
                    let k = j + 2;
                    while (k < n && depth > 0) {
                        if (src[k] === '{') depth++;
                        else if (src[k] === '}') depth--;
                        k++;
                    }
                    value += src.slice(j, k);
                    j = k;
                    continue;
                }
                value += src[j];
                j++;
            }
            tokens.push({type: 'string', value, raw: src.slice(i, j + 1), template: quote === '`', interpolated});
            i = j + 1;
            continue;
        }
        if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
            let j = i;
            while (j < n && /[0-9]/.test(src[j])) j++;
            if (src[j] === '.' && /[0-9]/.test(src[j + 1] ?? '')) {
                j++;
                while (j < n && /[0-9]/.test(src[j])) j++;
            }
            if (/[eE]/.test(src[j] ?? '')) {
                let k = j + 1;
                if (src[k] === '+' || src[k] === '-') k++;
                if (/[0-9]/.test(src[k] ?? '')) {
                    j = k;
                    while (j < n && /[0-9]/.test(src[j])) j++;
                }
            }
            tokens.push({type: 'number', value: src.slice(i, j)});
            i = j;
            continue;
        }
        if (isIdentStart(ch)) {
            let j = i + 1;
            while (j < n && isIdentPart(src[j])) j++;
            tokens.push({type: 'ident', value: src.slice(i, j)});
            i = j;
            continue;
        }
        const op = OPERATORS.find(candidate => src.startsWith(candidate, i));
        if (op) {
            tokens.push({type: 'punct', value: op});
            i += op.length;
            continue;
        }
        tokens.push({type: 'punct', value: ch});
        i++;
    }
    tokens.push({type: 'eof', value: ''});
    return tokens;
};

/* ------------------------------------------------------------------ */
/* Parser                                                              */
/* ------------------------------------------------------------------ */

class Parser {
    constructor(tokens) {
        this.tokens = tokens;
        this.pos = 0;
    }

    peek(offset = 0) {
        return this.tokens[Math.min(this.tokens.length - 1, this.pos + offset)];
    }

    next() {
        return this.tokens[this.pos++];
    }

    is(value, offset = 0) {
        return this.peek(offset).value === value;
    }

    isIdent(value, offset = 0) {
        const t = this.peek(offset);
        return t.type === 'ident' && t.value === value;
    }

    eat(value) {
        if (this.is(value)) {
            this.pos++;
            return true;
        }
        return false;
    }

    expect(value) {
        if (!this.eat(value)) throw new Error(`expected ${value}`);
    }

    skipBalanced(open, close) {
        // assumes current token is open
        let depth = 0;
        while (this.peek().type !== 'eof') {
            const tok = this.next();
            if (tok.value === open) depth++;
            else if (tok.value === close) {
                depth--;
                if (depth <= 0) break;
            }
        }
    }

    parseProgram(stopAtBrace) {
        const stmts = [];
        while (this.peek().type !== 'eof') {
            if (stopAtBrace && this.is('}')) break;
            if (this.eat(';')) continue;
            // Decorators: @at(0, 0), @warp, @note(...)
            if (this.is('@')) {
                this.next();
                const nameTok = this.next();
                let args = [];
                if (this.is('(')) {
                    const start = this.pos;
                    this.skipBalanced('(', ')');
                    args = this.tokens.slice(start + 1, this.pos - 1);
                }
                stmts.push({type: 'decorator', name: nameTok.value || '', args});
                continue;
            }
            try {
                const stmt = this.parseStatement();
                if (stmt) stmts.push(stmt);
            } catch (e) {
                // Recover by skipping to next statement separator at this depth.
                this.recoverStatement();
            }
        }
        return stmts;
    }

    recoverStatement() {
        while (this.peek().type !== 'eof') {
            const tok = this.peek();
            if (tok.value === ';') {
                this.next();
                return;
            }
            if (tok.value === '}') return;
            this.next();
        }
    }

    parseBlock() {
        this.expect('{');
        const stmts = this.parseProgram(true);
        this.expect('}');
        return stmts;
    }

    parseStatement() {
        const tok = this.peek();
        if (tok.type === 'ident') {
            if (tok.value === 'while') {
                this.next();
                this.expect('(');
                const cond = this.parseExpression();
                this.expect(')');
                const body = this.is('{') ? this.parseBlock() : [this.parseStatement()];
                return {type: 'while', cond, body};
            }
            if (tok.value === 'if') {
                this.next();
                this.expect('(');
                const cond = this.parseExpression();
                this.expect(')');
                const thenBody = this.is('{') ? this.parseBlock() : [this.parseStatement()];
                let elseBody = null;
                if (this.isIdent('else')) {
                    this.next();
                    if (this.isIdent('if')) elseBody = [this.parseStatement()];
                    else if (this.is('{')) elseBody = this.parseBlock();
                    else elseBody = [this.parseStatement()];
                }
                return {type: 'if', cond, thenBody, elseBody};
            }
            if (tok.value === 'for') {
                this.next();
                if (this.is('(')) this.skipBalanced('(', ')');
                if (this.is('{')) this.skipBalanced('{', '}');
                else this.recoverStatement();
                return {type: 'unsupported'};
            }
            if (tok.value === 'break' || tok.value === 'continue') {
                this.next();
                this.eat(';');
                return {type: tok.value};
            }
            if (tok.value === 'return') {
                this.next();
                if (this.is(';') || this.is('}')) {
                    this.eat(';');
                    return {type: 'return', value: null};
                }
                const value = this.parseExpression();
                this.eat(';');
                return {type: 'return', value};
            }
            if (tok.value === 'const' || tok.value === 'let' || tok.value === 'var') {
                // Declarations are not part of a comment thumbnail.
                this.next();
                while (this.peek().type !== 'eof' && !this.is(';') && !this.is('}')) this.next();
                this.eat(';');
                return {type: 'unsupported'};
            }
        }
        // Expression / assignment statement
        const expr = this.parseExpression();
        const opTok = this.peek();
        if (['=', '+=', '-=', '*=', '/=', '%='].includes(opTok.value)) {
            this.next();
            const value = this.parseExpression();
            this.eat(';');
            return {type: 'assign', op: opTok.value, target: expr, value};
        }
        this.eat(';');
        return {type: 'expr', expr};
    }

    parseExpression() {
        return this.parseAssignmentExpr();
    }

    parseAssignmentExpr() {
        // arrow functions
        const arrow = this.tryParseArrow();
        if (arrow) return arrow;
        return this.parseConditional();
    }

    tryParseArrow() {
        const save = this.pos;
        let params = [];
        if (this.is('(')) {
            // find matching )
            let depth = 0;
            let i = this.pos;
            while (i < this.tokens.length) {
                const t = this.tokens[i];
                if (t.value === '(') depth++;
                else if (t.value === ')') {
                    depth--;
                    if (depth === 0) break;
                }
                i++;
            }
            if (this.tokens[i + 1]?.value !== '=>') return null;
            // params inside must be identifiers / commas
            this.pos++;
            while (this.peek().type !== 'eof' && !this.is(')')) {
                const t = this.next();
                if (t.type === 'ident') params.push(t.value);
                else if (t.value !== ',') return null;
            }
            if (!this.eat(')')) return null;
        } else if (this.peek().type === 'ident' && this.peek(1).value === '=>') {
            params.push(this.next().value);
        } else {
            return null;
        }
        if (!this.eat('=>')) {
            this.pos = save;
            return null;
        }
        if (this.is('{')) {
            return {kind: 'arrow', params, bodyType: 'block', body: this.parseBlock()};
        }
        return {kind: 'arrow', params, bodyType: 'expr', body: this.parseAssignmentExpr()};
    }

    parseConditional() {
        const test = this.parseBinary(0);
        if (this.eat('?')) {
            const consequent = this.parseAssignmentExpr();
            this.expect(':');
            const alternate = this.parseAssignmentExpr();
            return {kind: 'conditional', test, consequent, alternate};
        }
        return test;
    }

    parseBinary(minPrec) {
        let left = this.parseUnary();
        // eslint-disable-next-line no-constant-condition
        while (true) {
            const op = this.peek().value;
            const prec = BINARY_PRECEDENCE[op];
            if (!prec || prec < minPrec) break;
            this.next();
            const right = this.parseBinaryRight(prec + 1);
            left = {kind: 'binary', op, left, right};
        }
        return left;
    }

    parseBinaryRight(minPrec) {
        return this.parseBinary(minPrec);
    }

    parseUnary() {
        const tok = this.peek();
        if (tok.value === '!' || tok.value === '-' || tok.value === '+') {
            this.next();
            return {kind: 'unary', op: tok.value, arg: this.parseUnary()};
        }
        if (this.isIdent('new') || this.isIdent('typeof')) {
            this.next();
            const arg = this.parseUnary();
            return {kind: 'unknown', node: arg};
        }
        return this.parsePostfix();
    }

    parsePostfix() {
        let node = this.parsePrimary();
        // eslint-disable-next-line no-constant-condition
        while (true) {
            if (this.is('.')) {
                this.next();
                const nameTok = this.next();
                if (nameTok.type !== 'ident') break;
                if (node.kind === 'identifier') {
                    node = {kind: 'identifier', name: `${node.name}.${nameTok.value}`};
                } else if (node.kind === 'path') {
                    node = {kind: 'path', path: `${node.path}.${nameTok.value}`};
                } else {
                    node = {kind: 'member', object: node, property: nameTok.value};
                }
                continue;
            }
            if (this.is('[')) {
                this.next();
                const index = this.parseExpression();
                this.expect(']');
                node = {kind: 'index', object: node, index};
                continue;
            }
            if (this.is('(')) {
                this.next();
                const args = [];
                while (this.peek().type !== 'eof' && !this.is(')')) {
                    const arg = this.parseAssignmentExpr();
                    args.push(arg);
                    if (!this.eat(',')) break;
                }
                this.expect(')');
                let callee = null;
                if (node.kind === 'identifier') callee = node.name;
                else if (node.kind === 'path') callee = node.path;
                else if (node.kind === 'member') callee = pathOf(node);
                node = {kind: 'call', callee: callee || pathOf(node), args, rawCallee: callee ? null : node};
                continue;
            }
            if ((this.is('++') || this.is('--'))) {
                const op = this.next().value;
                node = {kind: 'update', op, arg: node};
                continue;
            }
            break;
        }
        return node;
    }

    parsePrimary() {
        const tok = this.peek();
        if (tok.type === 'number') {
            this.next();
            return {kind: 'number', value: tok.value};
        }
        if (tok.type === 'string') {
            this.next();
            return {
                kind: 'string', value: tok.value, template: tok.template,
                interpolated: tok.interpolated, raw: tok.raw
            };
        }
        if (tok.type === 'ident') {
            this.next();
            if (tok.value === 'true' || tok.value === 'false') {
                return {kind: 'boolean', value: tok.value === 'true'};
            }
            if (tok.value === 'null') return {kind: 'null'};
            return {kind: 'identifier', name: tok.value};
        }
        if (this.is('(')) {
            this.next();
            const expr = this.parseExpression();
            this.expect(')');
            return expr;
        }
        if (this.is('[')) {
            this.next();
            const items = [];
            while (this.peek().type !== 'eof' && !this.is(']')) {
                items.push(this.parseAssignmentExpr());
                if (!this.eat(',')) break;
            }
            this.expect(']');
            return {kind: 'array', items};
        }
        throw new Error(`unexpected token ${tok.value}`);
    }
}

const BINARY_PRECEDENCE = {
    '||': 1,
    '&&': 2,
    '==': 3, '!=': 3, '===': 3, '!==': 3,
    '<': 4, '>': 4, '<=': 4, '>=': 4,
    '+': 5, '-': 5,
    '*': 6, '/': 6, '%': 6,
    '**': 7
};

const pathOf = node => {
    if (!node) return '';
    if (node.kind === 'identifier') return node.name;
    if (node.kind === 'path') return node.path;
    if (node.kind === 'member') {
        const base = pathOf(node.object);
        return base ? `${base}.${node.property}` : '';
    }
    if (node.kind === 'string') return node.value;
    if (node.kind === 'index') return `${pathOf(node.object)}[...]`;
    return '';
};

/* ------------------------------------------------------------------ */
/* DSL → block XML                                                     */
/* ------------------------------------------------------------------ */

const HAT_ALIASES = {
    'when.flagclicked': 'event_whenflagclicked',
    'when.keypressed': 'event_whenkeypressed',
    'when.clicked': 'event_whenthisspriteclicked',
    'when.thisclicked': 'event_whenthisspriteclicked',
    'when.backdropswitches': 'event_whenbackdropswitchesto',
    'when.receive': 'event_whenbroadcastreceived',
    'when.broadcastreceived': 'event_whenbroadcastreceived',
    'when.startasclone': 'control_start_as_clone',
    'when.start_as_clone': 'control_start_as_clone',
    'when.greaterthan': 'event_whengreaterthan',
    'when.touching': 'event_whentouchingobject'
};

const MATH_UNARY = {
    'Math.round': 'operator_round',
    'Math.abs': null,
    'Math.floor': null,
    'Math.ceil': null,
    'Math.sqrt': null,
    'Math.log': null,
    'Math.log10': null,
    'Math.exp': null,
    'Math.sin': null,
    'Math.cos': null,
    'Math.tan': null,
    'Math.asin': null,
    'Math.acos': null,
    'Math.atan': null,
    'Math.pow': 'operator_power'
};

const MATH_OPERATORS = {
    'Math.abs': 'abs',
    'Math.floor': 'floor',
    'Math.ceil': 'ceiling',
    'Math.sqrt': 'sqrt',
    'Math.log': 'ln',
    'Math.log10': 'log',
    'Math.exp': 'e ^',
    'Math.sin': 'sin',
    'Math.cos': 'cos',
    'Math.tan': 'tan',
    'Math.asin': 'asin',
    'Math.acos': 'acos',
    'Math.atan': 'atan'
};

const escapeXml = value => String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const xmlField = (name, value) => `<field name="${name}">${escapeXml(value)}</field>`;

const nodeXml = block => {
    if (!block) return '';
    const fields = (block.fields || []).map(([name, value]) => xmlField(name, value)).join('');
    const inputs = (block.inputs || []).map(input => {
        if (input.kind === 'statement') {
            return `<statement name="${input.name}">${nodeXml(input.value)}</statement>`;
        }
        return `<value name="${input.name}">${input.value}</value>`;
    }).join('');
    const next = block.next ? `<next>${nodeXml(block.next)}</next>` : '';
    return `<block type="${escapeXml(block.opcode)}">${fields}${inputs}${next}</block>`;
};

const literalShadow = (type, fieldName, value) =>
    `<shadow type="${type}">${xmlField(fieldName, value)}</shadow>`;

class DslCompiler {
    constructor(Blockly, options = {}) {
        this.Blockly = Blockly;
        this.options = options;
        this.schemaCache = new Map();
        this.probeWorkspace = null;
    }

    getSchema(opcode) {
        if (this.schemaCache.has(opcode)) return this.schemaCache.get(opcode);
        const Blockly = this.Blockly;
        let result = null;
        if (Blockly && Blockly.Blocks && Blockly.Blocks[opcode]) {
            let block = null;
            const eventsWereEnabled = Blockly.Events?.isEnabled?.();
            try {
                if (eventsWereEnabled) Blockly.Events.disable();
                if (!this.probeWorkspace) this.probeWorkspace = new Blockly.Workspace();
                block = this.probeWorkspace.newBlock(opcode);
                const args = [];
                for (const input of block.inputList || []) {
                    for (const field of input.fieldRow || []) {
                        if (field && field.name && typeof field.getValue === 'function') {
                            args.push({kind: 'field', name: field.name, inputName: input.name || ''});
                        }
                    }
                    if (input.connection) {
                        const connType = input.connection.type;
                        const isStatement = connType === 3 || input.type === 3;
                        args.push({
                            kind: isStatement ? 'statement' : 'value',
                            name: input.name,
                            inputType: input.type,
                            connType
                        });
                    }
                }
                result = {
                    opcode,
                    args,
                    hasNext: !!block.nextConnection,
                    hasPrev: !!block.previousConnection,
                    hasOutput: !!block.outputConnection
                };
            } catch (e) {
                result = null;
            } finally {
                try {
                    if (block && typeof block.dispose === 'function') block.dispose(false);
                } catch (e) { /* ignore */ }
                if (eventsWereEnabled && Blockly.Events?.enable) Blockly.Events.enable();
            }
        }
        this.schemaCache.set(opcode, result);
        return result;
    }

    resolveOpcode(path) {
        if (!path) return null;
        const Blocks = this.Blockly?.Blocks || {};
        if (HAT_ALIASES[path]) return HAT_ALIASES[path];
        if (Blocks[path]) return path;
        const dot = path.indexOf('.');
        if (dot > 0) {
            const ns = path.slice(0, dot);
            const name = path.slice(dot + 1);
            const direct = `${ns}_${name}`;
            if (Blocks[direct]) return direct;
            // Gandi keyword names use lowercase; try a few common aliases.
            const lower = `${ns}_${name.toLowerCase()}`;
            if (Blocks[lower]) return lower;
        }
        return null;
    }

    closureFor(blockNode) {
        const chain = blockNode;
        let last = chain;
        while (last && last.next) last = last.next;
        return {head: chain, last};
    }

    chain(stmts) {
        let head = null;
        let tail = null;
        for (const stmt of stmts) {
            const compiled = this.compileStatement(stmt);
            if (!compiled) {
                if (stmt && stmt.type === 'decorator') continue;
                // Unsupported/empty statements are simply skipped in previews if
                // they carry no code (comments/JSDoc already stripped).
                if (stmt && (stmt.type === 'unsupported' || stmt.type === 'decorator')) continue;
                return null;
            }
            if (!head) head = compiled;
            if (tail) tail.next = compiled;
            tail = compiled;
            while (tail.next) tail = tail.next;
        }
        return head;
    }

    compileStatement(stmt) {
        if (!stmt) return null;
        switch (stmt.type) {
            case 'expr':
                return this.compileCallStatement(stmt.expr);
            case 'while': {
                const body = this.chain(stmt.body);
                if (!body) return null;
                const isTrue = stmt.cond.kind === 'boolean' && stmt.cond.value === true;
                if (isTrue) {
                    return {opcode: 'control_forever', fields: [], inputs: [
                        {kind: 'statement', name: 'SUBSTACK', value: body}
                    ]};
                }
                if (this.Blockly?.Blocks?.control_while) {
                    const cond = this.compileExpr(stmt.cond);
                    if (!cond) return null;
                    return {opcode: 'control_while', fields: [], inputs: [
                        {kind: 'value', name: 'CONDITION', value: cond},
                        {kind: 'statement', name: 'SUBSTACK', value: body}
                    ]};
                }
                const cond = this.compileExpr(stmt.cond);
                if (!cond) return null;
                const notCond = this.binaryBlock('operator_not', [['OPERAND', cond]]);
                return {opcode: 'control_repeat_until', fields: [], inputs: [
                    {kind: 'value', name: 'CONDITION', value: notCond},
                    {kind: 'statement', name: 'SUBSTACK', value: body}
                ]};
            }
            case 'if': {
                const cond = this.compileExpr(stmt.cond);
                if (!cond) return null;
                const thenBody = this.chain(stmt.thenBody);
                if (!thenBody) return null;
                const inputs = [
                    {kind: 'value', name: 'CONDITION', value: cond},
                    {kind: 'statement', name: 'SUBSTACK', value: thenBody}
                ];
                if (stmt.elseBody) {
                    const elseBody = this.chain(stmt.elseBody);
                    if (!elseBody) return null;
                    inputs.push({kind: 'statement', name: 'SUBSTACK2', value: elseBody});
                    return {opcode: 'control_if_else', fields: [], inputs};
                }
                return {opcode: 'control_if', fields: [], inputs};
            }
            case 'break':
                return this.Blockly?.Blocks?.control_break ?
                    {opcode: 'control_break', fields: [], inputs: []} : null;
            case 'continue':
                return this.Blockly?.Blocks?.control_continue ?
                    {opcode: 'control_continue', fields: [], inputs: []} : null;
            case 'return':
                if (stmt.value) {
                    const value = this.compileExpr(stmt.value);
                    if (value) {
                        return {opcode: 'procedures_return', fields: [], inputs: [
                            {kind: 'value', name: 'VALUE', value}
                        ]};
                    }
                }
                return null;
            case 'assign':
                return this.compileAssign(stmt);
            case 'decorator':
                return null;
            default:
                return null;
        }
    }

    compileAssign(stmt) {
        const target = stmt.target;
        if (!target) return null;
        // Only simple plain variable names are supported for now.
        if (stmt.op === '=' && target.kind === 'identifier') {
            const varField = this.variableField(target.name);
            if (!varField) return null;
            const value = this.compileExpr(stmt.value);
            if (!value) return null;
            return {opcode: 'data_setvariableto', fields: [['VARIABLE', varField]], inputs: [
                {kind: 'value', name: 'VALUE', value}
            ]};
        }
        if (stmt.op === '+=' && target.kind === 'identifier') {
            const varField = this.variableField(target.name);
            if (!varField) return null;
            const value = this.compileExpr(stmt.value);
            if (!value) return null;
            return {opcode: 'data_changevariableby', fields: [['VARIABLE', varField]], inputs: [
                {kind: 'value', name: 'VALUE', value}
            ]};
        }
        return null;
    }

    variableField(name) {
        const vars = this.options?.variables || {};
        if (vars[name]) return vars[name];
        return null;
    }

    binaryBlock(opcode, inputs) {
        return nodeXml({
            opcode,
            fields: [],
            inputs: inputs.map(([name, value]) => ({kind: 'value', name, value}))
        });
    }

    compileCallStatement(expr) {
        if (!expr || expr.kind !== 'call') {
            if (expr && expr.kind === 'update') return null;
            return null;
        }
        const path = expr.callee;
        if (!path) return null;

        // JS-like control sugar used by Gandi DSL.
        if (path === 'repeat' && expr.args.length >= 2) {
            const times = this.compileExpr(expr.args[0]);
            const callback = expr.args[expr.args.length - 1];
            const body = callback?.kind === 'arrow' && callback.bodyType === 'block' ?
                this.chain(callback.body) : null;
            if (!times || !body) return null;
            return {opcode: 'control_repeat', fields: [], inputs: [
                {kind: 'value', name: 'TIMES', value: times},
                {kind: 'statement', name: 'SUBSTACK', value: body}
            ]};
        }
        if (path === 'repeatUntil' && expr.args.length >= 2) {
            const cond = this.compileExpr(expr.args[0]);
            const callback = expr.args[expr.args.length - 1];
            const body = callback?.kind === 'arrow' && callback.bodyType === 'block' ?
                this.chain(callback.body) : null;
            if (!cond || !body) return null;
            return {opcode: 'control_repeat_until', fields: [], inputs: [
                {kind: 'value', name: 'CONDITION', value: cond},
                {kind: 'statement', name: 'SUBSTACK', value: body}
            ]};
        }
        if (path === 'forever' && expr.args.length >= 1) {
            const callback = expr.args[expr.args.length - 1];
            const body = callback?.kind === 'arrow' && callback.bodyType === 'block' ?
                this.chain(callback.body) : null;
            if (!body) return null;
            return {opcode: 'control_forever', fields: [], inputs: [
                {kind: 'statement', name: 'SUBSTACK', value: body}
            ]};
        }
        if (path === 'wait' && expr.args.length >= 1) {
            const duration = this.compileExpr(expr.args[0]);
            if (!duration) return null;
            return {opcode: 'control_wait', fields: [], inputs: [
                {kind: 'value', name: 'DURATION', value: duration}
            ]};
        }
        if (path === 'stop' && expr.args.length >= 1) {
            const option = this.primitive(expr.args[0]);
            if (option === null) return null;
            return {opcode: 'control_stop', fields: [['STOP_OPTION', String(option)]], inputs: []};
        }

        const opcode = this.resolveOpcode(path);
        if (!opcode) return null;
        const schema = this.getSchema(opcode);
        if (!schema) return null;
        const built = this.buildGenericBlock(opcode, schema, expr.args, true);
        if (!built) return null;
        // A statement block must actually have a previous connection (or be a hat).
        if (!schema.hasNext && !schema.hasPrev) return null;
        return built;
    }

    /** Convert positional DSL args to fields / value / statement inputs. */
    buildGenericBlock(opcode, schema, args, asStatement) {
        const fields = [];
        const inputs = [];
        let argIndex = 0;
        let nextFromCallback = null;
        for (const argSpec of schema.args) {
            const arg = args[argIndex];
            if (!arg) {
                // Missing optional/empty args are fine for preview if no value required.
                continue;
            }
            if (argSpec.kind === 'field') {
                const value = this.primitive(arg);
                if (value === null) return null;
                fields.push([argSpec.name, value]);
                argIndex++;
                continue;
            }
            if (argSpec.kind === 'value') {
                const value = this.compileExpr(arg);
                if (!value) return null;
                inputs.push({kind: 'value', name: argSpec.name, value});
                argIndex++;
                continue;
            }
            if (argSpec.kind === 'statement') {
                if (arg && arg.kind === 'arrow' && arg.bodyType === 'block') {
                    const body = this.chain(arg.body);
                    if (!body) return null;
                    inputs.push({kind: 'statement', name: argSpec.name, value: body});
                    argIndex++;
                } else {
                    // Some block-style DSL calls use control.if(cond, ... , () => {})
                    // where a callback is the statement; if not a callback, fail.
                    return null;
                }
            }
        }
        // Leftover callback args after explicit inputs apply to a hat's next chain.
        while (argIndex < args.length) {
            const arg = args[argIndex];
            if (arg && arg.kind === 'arrow' && arg.bodyType === 'block') {
                const body = this.chain(arg.body);
                if (!body) return null;
                if (!nextFromCallback) nextFromCallback = body;
                else {
                    const c = this.closureFor(nextFromCallback);
                    c.last.next = body;
                }
                argIndex++;
            } else {
                return null;
            }
        }
        const hasUnconsumed = argIndex < args.length;
        if (hasUnconsumed) return null;
        // Validate field/value counts roughly: a statement call with no args for
        // a value-taking block is not useful (avoid empty ghost blocks).
        if (asStatement && schema.hasNext && !schema.hasPrev) {
            // hat: okay with callback
        }
        return {opcode, fields, inputs, next: nextFromCallback};
    }

    primitive(expr) {
        if (!expr) return null;
        if (expr.kind === 'number') return expr.value;
        if (expr.kind === 'string') return expr.interpolated ? null : expr.value;
        if (expr.kind === 'boolean') return expr.value ? 'true' : 'false';
        if (expr.kind === 'identifier') return expr.name;
        return null;
    }

    compileExpr(expr) {
        if (!expr) return null;
        switch (expr.kind) {
            case 'number':
                return literalShadow('math_number', 'NUM', expr.value);
            case 'string':
                if (expr.interpolated) return null;
                return literalShadow('text', 'TEXT', expr.value);
            case 'boolean':
                return literalShadow('logic_boolean', 'BOOL', expr.value ? 'TRUE' : 'FALSE');
            case 'null':
                return literalShadow('text', 'TEXT', '');
            case 'identifier':
                if (expr.name === 'true') return literalShadow('logic_boolean', 'BOOL', 'TRUE');
                if (expr.name === 'false') return literalShadow('logic_boolean', 'BOOL', 'FALSE');
                return this.compileVariableRead(expr.name);
            case 'call':
                return this.compileCallExpr(expr);
            case 'binary':
                return this.compileBinary(expr);
            case 'unary':
                return this.compileUnary(expr);
            case 'conditional': {
                // Gandi ternary block (operator_ternary) if present.
                const test = this.compileExpr(expr.test);
                const a = this.compileExpr(expr.consequent);
                const b = this.compileExpr(expr.alternate);
                if (!test || !a || !b) return null;
                if (this.Blockly?.Blocks?.operator_ternary) {
                    return nodeXml({opcode: 'operator_ternary', fields: [], inputs: [
                        {kind: 'value', name: 'CONDITION', value: test},
                        {kind: 'value', name: 'THEN', value: a},
                        {kind: 'value', name: 'ELSE', value: b}
                    ]});
                }
                return null;
            }
            default:
                return null;
        }
    }

    compileVariableRead(name) {
        const varField = this.variableField(name);
        if (!varField) return null;
        return nodeXml({opcode: 'data_variable', fields: [['VARIABLE', varField]], inputs: []});
    }

    compileUnary(expr) {
        if (expr.op === '+' && expr.arg?.kind === 'number') return this.compileExpr(expr.arg);
        const arg = this.compileExpr(expr.arg);
        if (!arg) return null;
        if (expr.op === '!') {
            return this.binaryBlock('operator_not', [['OPERAND', arg]]);
        }
        if (expr.op === '-') {
            return this.binaryBlock('operator_subtract', [
                ['NUM1', literalShadow('math_number', 'NUM', '0')],
                ['NUM2', arg]
            ]);
        }
        return null;
    }

    compileBinary(expr) {
        const left = this.compileExpr(expr.left);
        const right = this.compileExpr(expr.right);
        if (!left || !right) return null;
        switch (expr.op) {
            case '+': {
                const stringy = expr.left.kind === 'string' || expr.right.kind === 'string' ||
                    (expr.left.kind === 'call' && (expr.left.callee === 'operator.join' ||
                        expr.left.callee === 'join' || expr.left.callee === 'concat'));
                return this.binaryBlock(stringy ? 'operator_join' : 'operator_add',
                    stringy ? [['STRING1', left], ['STRING2', right]] : [['NUM1', left], ['NUM2', right]]);
            }
            case '-':
                return this.binaryBlock('operator_subtract', [['NUM1', left], ['NUM2', right]]);
            case '*':
                return this.binaryBlock('operator_multiply', [['NUM1', left], ['NUM2', right]]);
            case '/':
                return this.binaryBlock('operator_divide', [['NUM1', left], ['NUM2', right]]);
            case '%':
                return this.binaryBlock('operator_mod', [['NUM1', left], ['NUM2', right]]);
            case '**':
                return this.binaryBlock('operator_power', [['NUM1', left], ['NUM2', right]]);
            case '==':
                return this.binaryBlock('operator_equals', [['OPERAND1', left], ['OPERAND2', right]]);
            case '!=':
                return this.binaryBlock('operator_not', [['OPERAND',
                    this.binaryBlock('operator_equals', [['OPERAND1', left], ['OPERAND2', right]])]]);
            case '===':
                return this.Blockly?.Blocks?.operator_strictequals ?
                    this.binaryBlock('operator_strictequals', [['OPERAND1', left], ['OPERAND2', right]]) :
                    this.binaryBlock('operator_equals', [['OPERAND1', left], ['OPERAND2', right]]);
            case '!==':
                return this.binaryBlock('operator_not', [['OPERAND',
                    this.binaryBlock(this.Blockly?.Blocks?.operator_strictequals ? 'operator_strictequals' : 'operator_equals',
                        [['OPERAND1', left], ['OPERAND2', right]])]]);
            case '>':
                return this.binaryBlock('operator_gt', [['OPERAND1', left], ['OPERAND2', right]]);
            case '<':
                return this.binaryBlock('operator_lt', [['OPERAND1', left], ['OPERAND2', right]]);
            case '>=':
                return this.binaryBlock('operator_not', [['OPERAND',
                    this.binaryBlock('operator_lt', [['OPERAND1', left], ['OPERAND2', right]])]]);
            case '<=':
                return this.binaryBlock('operator_not', [['OPERAND',
                    this.binaryBlock('operator_gt', [['OPERAND1', left], ['OPERAND2', right]])]]);
            case '&&':
                return this.binaryBlock('operator_and', [['OPERAND1', left], ['OPERAND2', right]]);
            case '||':
                return this.binaryBlock('operator_or', [['OPERAND1', left], ['OPERAND2', right]]);
            default:
                return null;
        }
    }

    compileCallExpr(expr) {
        const path = expr.callee;
        if (!path) return null;
        if (path === 'Math.round' || path === 'Math.pow') {
            const opcode = MATH_UNARY[path];
            if (expr.args.length < (opcode === 'operator_power' ? 2 : 1)) return null;
            const a = this.compileExpr(expr.args[0]);
            const b = opcode === 'operator_power' ? this.compileExpr(expr.args[1]) : null;
            if (!a || (opcode === 'operator_power' && !b)) return null;
            return this.binaryBlock(opcode, opcode === 'operator_power' ?
                [['NUM1', a], ['NUM2', b]] : [['NUM', a]]);
        }
        if (MATH_OPERATORS[path]) {
            if (expr.args.length < 1) return null;
            const num = this.compileExpr(expr.args[0]);
            if (!num) return null;
            return nodeXml({opcode: 'operator_mathop', fields: [['OPERATOR', MATH_OPERATORS[path]]],
                inputs: [{kind: 'value', name: 'NUM', value: num}]});
        }
        if (path === 'random') {
            if (expr.args.length < 2) return null;
            const a = this.compileExpr(expr.args[0]);
            const b = this.compileExpr(expr.args[1]);
            if (!a || !b) return null;
            return nodeXml({opcode: 'operator_random', fields: [], inputs: [
                {kind: 'value', name: 'FROM', value: a},
                {kind: 'value', name: 'TO', value: b}
            ]});
        }
        if (path === 'join' || path === 'operator.join') {
            if (expr.args.length < 2) return null;
            const a = this.compileExpr(expr.args[0]);
            const b = this.compileExpr(expr.args[1]);
            if (!a || !b) return null;
            return this.binaryBlock('operator_join', [['STRING1', a], ['STRING2', b]]);
        }
        const opcode = this.resolveOpcode(path);
        if (!opcode) return null;
        const schema = this.getSchema(opcode);
        if (!schema || !schema.hasOutput) return null;
        const built = this.buildGenericBlock(opcode, schema, expr.args, false);
        if (!built || built.next) return null;
        return nodeXml(built);
    }
}

/** Public: parse + compile a gandi-dsl snippet into one root block's XML. */
export const compileGandiDsl = (dsl, Blockly, options = {}) => {
    if (typeof dsl !== 'string' || !dsl.trim()) return {ok: false, error: 'empty'};
    try {
        const tokens = tokenize(dsl);
        const parser = new Parser(tokens);
        const program = parser.parseProgram(false);
        const compiler = new DslCompiler(Blockly, options);
        const statements = program.filter(stmt => stmt.type !== 'decorator');
        if (!statements.length) return {ok: false, error: 'empty'};
        // Only a single top-level statement is previewable; multi-root scripts
        // fall back to full source (matches Gandi's "完整 DSL 原文" rule).
        if (statements.length !== 1) return {ok: false, error: 'multiple-roots'};
        const root = compiler.compileStatement(statements[0]);
        if (!root) return {ok: false, error: 'unsupported'};
        const xml = nodeXml(root);
        return {ok: true, xml, opcode: root.opcode};
    } catch (e) {
        return {ok: false, error: e instanceof Error ? e.message : String(e)};
    }
};

export const dslToBlockXml = (dsl, Blockly, options = {}) => {
    const result = compileGandiDsl(dsl, Blockly, options);
    if (!result.ok) return null;
    try {
        const dom = Blockly.Xml.textToDom(`<xml>${result.xml}</xml>`);
        const blockEl = dom.firstElementChild;
        return blockEl && blockEl.tagName.toLowerCase() === 'block' ?
            Blockly.Xml.domToBlock(blockEl, options.workspace || new Blockly.Workspace()) : null;
    } catch (e) {
        return null;
    }
};