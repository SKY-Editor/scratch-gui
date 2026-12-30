import {
    classifyCrash,
    formatErrorCodeListForTerminal,
    getCrashDiagnostic,
    getErrorCodeInfo,
    resolveErrorCodeQuery
} from '../../../src/lib/crash-diagnostics.js';

const makeReactBridgeError = () => {
    const error = new TypeError('Object(...) is not a function');
    error.stack = [
        'TypeError: Object(...) is not a function',
        '    at SkyAgentControlBridge (http://localhost:8601/js/editor.js:61920:83)',
        '    at renderWithHooks (http://localhost:8601/js/vendors~editor.js:19711:18)',
        '    at mountIndeterminateComponent (http://localhost:8601/js/vendors~editor.js:22390:13)',
        '    at beginWork (http://localhost:8601/js/vendors~editor.js:23504:16)'
    ].join('\n');
    return error;
};

const BRIDGE_COMPONENT_STACK = [
    '    in SkyAgentControlBridge (created by MediaQuery)',
    '    in div (created by Box)',
    '    in ErrorBoundary (created by ErrorBoundaryWrapper)'
].join('\n');

describe('classifyCrash', () => {
    test('classifies React hook/module export TypeError as SKY-UI-0009, not OBJ', () => {
        const info = classifyCrash({
            error: makeReactBridgeError(),
            action: 'Top Level App',
            source: 'react',
            componentStack: BRIDGE_COMPONENT_STACK
        });
        expect(info.code).toBe('SKY-UI-0009');
        expect(info.title).toBe('React Hook 或模块导出不可用');
        expect(info.category).toBe('界面渲染');
        expect(info.module).toBe('gui');
    });

    test('getCrashDiagnostic keeps SKY-UI-0009 when component stack is in details', () => {
        const diagnostic = getCrashDiagnostic({
            error: makeReactBridgeError(),
            action: 'Top Level App',
            source: 'react',
            details: {componentStack: BRIDGE_COMPONENT_STACK}
        });
        expect(diagnostic.code).toBe('SKY-UI-0009');
        expect(diagnostic.group).toBe('界面');
        expect(diagnostic.source).toBe('react');

        expect(classifyCrash({
            error: new TypeError('Object(...) is not a function'),
            action: 'Top Level App'
        }).code).toBe('SKY-UI-0009');
    });

    test('still classifies genuine OBJ errors correctly', () => {
        expect(classifyCrash({
            error: new Error('OBJLoader parse failed'),
            action: '3D 模型加载'
        }).code).toBe('SKY-3D-0011');

        expect(classifyCrash({
            error: new Error('OBJ 模型解析失败：非法的面索引'),
            action: '3D 模型加载'
        }).code).toBe('SKY-3D-0011');

        expect(classifyCrash({
            error: new Error('any failure'),
            code: 'SKY-3D-0011'
        }).code).toBe('SKY-3D-0011');
    });

    test('does not let Object text match OBJ error even with model action', () => {
        const info = classifyCrash({
            error: new TypeError('Object.assign is not a function'),
            action: '3D 模型加载'
        });
        expect(info.code).not.toBe('SKY-3D-0011');
    });

    test('generic React TypeError falls back to SKY-UI-0001 instead of an unrelated code', () => {
        const error = new TypeError('callback is not a function');
        error.stack = 'TypeError: callback is not a function\n    at renderWithHooks';
        const info = classifyCrash({
            error,
            action: 'Top Level App',
            source: 'react'
        });
        expect(info.code).toBe('SKY-UI-0001');
    });

    test('does not misclassify React Invalid hook call as extension hook conflict', () => {
        const error = new TypeError('Invalid hook call');
        error.stack = 'TypeError: Invalid hook call\n    at renderWithHooks';
        const info = classifyCrash({
            error,
            action: 'Top Level App',
            source: 'react'
        });
        expect(info.code).toBe('SKY-UI-0009');
    });

    test('short tokens do not match substrings in unrelated words', () => {
        expect(classifyCrash({
            error: new Error('async task failed'),
            action: '未捕获的运行时异常'
        }).code).not.toBe('SKY-TERM-0004');

        expect(classifyCrash({
            error: new Error('digital asset missing'),
            action: '未捕获的运行时异常'
        }).code).not.toBe('SKY-TERM-0005');

        expect(classifyCrash({
            error: new Error('XMLHttpRequest failed'),
            action: '未捕获的运行时异常'
        }).code).not.toBe('SKY-BLOCKS-0002');

        expect(classifyCrash({
            error: new Error('finance chart failed'),
            action: '坐标'
        }).code).not.toBe('SKY-3D-0040');

        expect(classifyCrash({
            error: new Error('namespace conflict'),
            action: '类型'
        }).code).not.toBe('SKY-3D-0041');
    });

    test('requires stronger evidence for broad model/texture/size rules', () => {
        expect(classifyCrash({
            error: new Error('Could not get image response'),
            action: '未捕获的运行时异常'
        }).code).not.toBe('SKY-3D-0021');

        expect(classifyCrash({
            error: new Error('Failed to decode image'),
            action: '贴图'
        }).code).toBe('SKY-3D-0021');

        expect(classifyCrash({
            error: new Error('header too large'),
            action: '未捕获的运行时异常'
        }).code).not.toBe('SKY-3D-0014');

        expect(classifyCrash({
            error: new Error('empty array'),
            action: '模型'
        }).code).not.toBe('SKY-3D-0013');
    });

    test('action text alone cannot classify an unrelated error', () => {
        expect(classifyCrash({
            error: new Error('empty array'),
            action: '模型'
        }).code).toBe('SKY-UNKNOWN-0001');

        expect(classifyCrash({
            error: new Error('something broke'),
            action: '3D 模型加载'
        }).code).toBe('SKY-UNKNOWN-0001');
    });

    test('WebGL context rule does not match React context wording', () => {
        expect(classifyCrash({
            error: new Error('context provider missing'),
            action: '未捕获的运行时异常'
        }).code).not.toBe('SKY-3D-0001');

        expect(classifyCrash({
            error: new Error('WebGL context lost'),
            action: '3D 渲染'
        }).code).toBe('SKY-3D-0001');
    });

    test('SKY-UI-0009 is registered in catalog, aliases and terminal list', () => {
        expect(getErrorCodeInfo('SKY-UI-0009').title).toBe('React Hook 或模块导出不可用');
        expect(resolveErrorCodeQuery('object-not-function').code).toBe('SKY-UI-0009');
        expect(resolveErrorCodeQuery('useSyncExternalStore').code).toBe('SKY-UI-0009');
        expect(formatErrorCodeListForTerminal('react')).toContain('SKY-UI-0009');
    });
});