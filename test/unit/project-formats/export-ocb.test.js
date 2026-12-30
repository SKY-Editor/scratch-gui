import JSZip from '@turbowarp/jszip';

import {deserializeOcb} from '../../../src/lib/project-formats/adapter-ocb';
import {toOcbArchive} from '../../../src/lib/project-formats/export-ocb';
import {detectFormat, FORMAT} from '../../../src/lib/project-formats/detect';
import {getExportOptionsFor} from '../../../src/lib/project-formats/export-options';

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="80" ' +
    'viewBox="0 0 100 80"><rect width="100" height="80" fill="#297d42"/></svg>';

const bytesOf = text => new Uint8Array(Buffer.from(text));

const makeProject = () => ({
    targets: [
        {
            isStage: true,
            name: 'Stage',
            variables: {v1: ['得分', 0]},
            lists: {},
            broadcasts: {m1: '开始'},
            blocks: {},
            comments: {},
            costumes: [{
                name: '背景1',
                assetId: 'bg',
                dataFormat: 'svg',
                md5ext: 'bg.svg',
                rotationCenterX: 50,
                rotationCenterY: 40,
                bitmapResolution: 1
            }],
            sounds: [],
            currentCostume: 0,
            volume: 100,
            layerOrder: 0,
            tempo: 60,
            videoTransparency: 50,
            videoState: 'off',
            textToSpeechLanguage: null
        },
        {
            isStage: false,
            name: '角色1',
            variables: {v2: ['速度', 3]},
            lists: {l1: ['清单', ['a', 'b']]},
            broadcasts: {},
            blocks: {
                t1: {
                    opcode: 'event_whenflagclicked',
                    next: 'b2',
                    parent: null,
                    inputs: {},
                    fields: {},
                    shadow: false,
                    topLevel: true,
                    x: 48,
                    y: 48
                },
                b2: {
                    opcode: 'data_setvariableto',
                    next: 'b3',
                    parent: 't1',
                    inputs: {VALUE: [1, [4, '10']]},
                    fields: {VARIABLE: ['速度', 'v2']},
                    shadow: false,
                    topLevel: false
                },
                b3: {
                    opcode: 'control_forever',
                    next: null,
                    parent: 'b2',
                    inputs: {SUBSTACK: [2, 'b4']},
                    fields: {},
                    shadow: false,
                    topLevel: false
                },
                b4: {
                    opcode: 'motion_changexby',
                    next: 'b5',
                    parent: 'b3',
                    inputs: {DX: [1, [4, '1']]},
                    fields: {},
                    shadow: false,
                    topLevel: false
                },
                b5: {
                    opcode: 'looks_say',
                    next: null,
                    parent: 'b4',
                    inputs: {MESSAGE: [1, [10, '你好']]},
                    fields: {},
                    shadow: false,
                    topLevel: false
                },
                t2: {
                    opcode: 'event_whenbroadcastreceived',
                    next: 'b7',
                    parent: null,
                    inputs: {},
                    fields: {BROADCAST_OPTION: ['开始', 'm1']},
                    shadow: false,
                    topLevel: true,
                    x: 48,
                    y: 260
                },
                b7: {
                    opcode: 'event_broadcast',
                    next: null,
                    parent: 't2',
                    inputs: {BROADCAST_INPUT: [1, 'b8']},
                    fields: {},
                    shadow: false,
                    topLevel: false
                },
                b8: {
                    opcode: 'event_broadcast_menu',
                    next: null,
                    parent: 'b7',
                    inputs: {},
                    fields: {BROADCAST_OPTION: ['开始', 'm1']},
                    shadow: true,
                    topLevel: false
                },
                t3: {
                    opcode: 'data_showvariable',
                    next: null,
                    parent: null,
                    inputs: {},
                    fields: {VARIABLE: ['速度', 'v2']},
                    shadow: false,
                    topLevel: true,
                    x: 48,
                    y: 420
                },
                t4: {
                    opcode: 'procedures_definition',
                    next: null,
                    parent: null,
                    inputs: {},
                    fields: {},
                    shadow: false,
                    topLevel: true,
                    x: 48,
                    y: 520
                }
            },
            comments: {},
            costumes: [{
                name: '造型1',
                assetId: 'c1',
                dataFormat: 'svg',
                md5ext: 'c1.svg',
                rotationCenterX: 50,
                rotationCenterY: 40,
                bitmapResolution: 1
            }],
            sounds: [{
                name: '声音1',
                assetId: 's1',
                dataFormat: 'wav',
                md5ext: 's1.wav',
                rate: 44100,
                sampleCount: 1
            }],
            currentCostume: 0,
            volume: 100,
            layerOrder: 1,
            visible: true,
            x: 12,
            y: -34,
            size: 100,
            direction: 90,
            draggable: false,
            rotationStyle: 'all around'
        }
    ],
    extensions: [],
    monitors: [],
    meta: {semver: '3.0.0', vm: '0.2.0', name: '测试'}
});

const makeAssets = () => {
    const assets = new Map();
    assets.set('bg.svg', bytesOf(SVG));
    assets.set('c1.svg', bytesOf(SVG));
    assets.set('s1.wav', new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0]));
    return assets;
};

const load = async blob => JSZip.loadAsync(await blob.arrayBuffer());

const findByName = (table, name) => Object.keys(table)
    .map(id => table[id])
    .find(item => Array.isArray(item) && item[0] === name);

describe('ocb exporter', () => {
    it('writes a readable .ocb container for 2d projects', async () => {
        const blob = await toOcbArchive(makeProject(), makeAssets(), {title: '测试作品'});
        // OcbEditor 在没有 DecompressionStream 的环境里只支持 ZIP method 0（STORE）。
        // 读第一个本地文件头，确认导出没有使用 DEFLATE，否则手机端会打不开。
        const raw = new Uint8Array(await blob.arrayBuffer());
        const header = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
        expect(header.getUint32(0, true)).toBe(0x04034b50);
        expect(header.getUint16(8, true)).toBe(0);

        const zip = await load(blob);

        expect(zip.file('project.json')).toBeTruthy();
        expect(zip.file('Sprite/Code/stage.json')).toBeTruthy();
        expect(zip.file('Sprite/Code/role-1.json')).toBeTruthy();
        expect(zip.file('Images/bg.svg')).toBeTruthy();
        expect(zip.file('Images/c1.svg')).toBeTruthy();
        expect(zip.file('Sounds/s1.wav')).toBeTruthy();

        expect(await detectFormat(zip)).toBe(FORMAT.OCB);

        const manifest = JSON.parse(await zip.file('project.json').async('string'));
        expect(manifest.ocbFormatVersion).toBe(2);
        expect(manifest.mode).toBe('2d');
        expect(manifest.meta.name).toBe('测试作品');
        expect(manifest.messages).toEqual(['开始']);
        expect(manifest.roles.length).toBe(2);

        const adapted = await deserializeOcb(zip, manifest);
        const project = adapted.project;
        expect(project.targets.length).toBe(2);

        const stage = project.targets[0];
        expect(findByName(stage.variables, '得分')[1]).toBe(0);

        const sprite = project.targets[1];
        expect(sprite.name).toBe('角色1');
        expect(sprite.x).toBe(12);
        expect(sprite.y).toBe(-34);
        expect(findByName(sprite.variables, '速度')[1]).toBe(3);
        expect(findByName(sprite.lists, '清单')[1]).toEqual(['a', 'b']);
        expect(sprite.costumes.length).toBe(1);
        expect(sprite.costumes[0].name).toBe('造型1');
        expect(sprite.sounds.length).toBe(1);
        expect(sprite.sounds[0].name).toBe('声音1');

        const blocks = Object.keys(sprite.blocks).map(id => sprite.blocks[id]);
        const opcodes = blocks.map(block => block.opcode);
        expect(opcodes).toContain('event_whenflagclicked');
        expect(opcodes).toContain('control_forever');
        expect(opcodes).toContain('motion_changexby');
        expect(opcodes).toContain('looks_say');
        expect(opcodes).toContain('data_setvariableto');
        expect(opcodes).toContain('event_broadcast');
        expect(opcodes).toContain('data_showvariable');

        const setVar = blocks.find(block => block.opcode === 'data_setvariableto');
        expect(setVar.fields.VARIABLE[0]).toBe('速度');
        expect(setVar.inputs.VALUE).toEqual([1, [4, '10']]);
        expect(stage.broadcasts && Object.keys(stage.broadcasts).length).toBe(1);

        // 映射不了的积木要留下注释，不能静默消失
        const commentText = Object.keys(sprite.comments)
            .map(id => sprite.comments[id].text)
            .join('\n');
        expect(commentText).toContain('procedures_definition');
    });

    it('writes primitive 3d roles with transform and mode', async () => {
        const project = makeProject();
        project.targets[1].kind = '3d';
        project.targets[1].space = 'content';
        project.targets[1].costumes = [];
        project.targets[1].models = [];
        project.targets[1].textures = [];
        project.targets[1].currentCostume = 0;
        project.targets[1].sky3d = {
            z: 20,
            yaw: 30,
            pitch: 5,
            roll: 0,
            scale: 100,
            shape: 'box',
            color: '#4c97ff'
        };

        const blob = await toOcbArchive(project, makeAssets(), {title: '3D'});
        const zip = await load(blob);
        const manifest = JSON.parse(await zip.file('project.json').async('string'));
        expect(manifest.mode).toBe('3d');
        expect(manifest.roles[1].transform.z).toBe(20);

        const adapted = await deserializeOcb(zip, manifest);
        const sprite = adapted.project.targets[1];
        expect(sprite.sky3d.z).toBe(20);
        expect(sprite.sky3d.yaw).toBe(30);
        expect(adapted.project.sky3d.enabled).toBe(true);
    });

    it('refuses to write 3d roles that carry models', async () => {
        const project = makeProject();
        project.targets[1].kind = '3d';
        project.targets[1].models = [{id: 'm1', name: 'robot.glb', type: 'gltf', data: 'data:...'}];
        expect(() => toOcbArchive(project, makeAssets(), {title: '3D'}))
            .toThrow(/装不下/);
    });

    it('refuses hybrid projects', () => {
        expect(() => toOcbArchive(makeProject(), makeAssets(), {mode: 'hybrid'}))
            .toThrow(/混合项目/);
    });

    it('offers .ocb where it is representable', () => {
        const valuesOf = options => options.map(option => option.value);
        expect(valuesOf(getExportOptionsFor('2d'))).toContain(FORMAT.OCB);
        expect(valuesOf(getExportOptionsFor('3d', 'pure'))).toContain(FORMAT.OCB);
        expect(valuesOf(getExportOptionsFor('3d', 'hybrid'))).not.toContain(FORMAT.OCB);
    });
});
