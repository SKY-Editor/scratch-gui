import JSZip from '@turbowarp/jszip';
import parser from 'scratch-parser';

import {deserializeOcb} from '../../../src/lib/project-formats/adapter-ocb';
import {packProjectZip} from '../../../src/lib/project-formats/asset-source';
import {detectFormat, FORMAT} from '../../../src/lib/project-formats/detect';
import {loadAnyProject} from '../../../src/lib/project-formats/index';
import {normalizeProject} from '../../../src/lib/project-formats/normalize-project';

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="80" ' +
    'viewBox="0 0 100 80"><rect width="100" height="80" fill="#297d42"/></svg>';

const MANIFEST = {
    ocbFormatVersion: 2,
    mode: '3d',
    stage: {
        ratio: 'auto',
        variables: {'分数': 0},
        lists: {},
        variableTypes: {},
        listTypes: {}
    },
    windows: [{id: 'w1', name: '窗口1', mode: '3d'}],
    activeWindow: 'w1',
    ui: {toolbarColor: '#297d42'},
    settings: {prefabLimit: 300, maxFps: 60, worker: true},
    meta: {name: '我的作品', createdAt: '2026-11-29T07:01:47.860Z'},
    roles: [
        {id: 'role1', name: '角色1', isStage: false},
        // OCB 内部的宿主线程角色，不应变成舞台角色
        {id: 'host_1', name: 'host', isStage: false}
    ]
};

const ROLE = {
    isStage: false,
    hidden: false,
    name: '角色1',
    blocks: {
        scripts: [{
            id: 's_0',
            x: 48,
            y: 48,
            blocks: [
                {id: 'b1', opcode: 'event_when_run', inputs: {}, menus: {}, substacks: {}},
                {id: 'b2', opcode: 'looks_show', inputs: {}, menus: {}, substacks: {}},
                {
                    id: 'b3',
                    opcode: 'control_forever',
                    inputs: {},
                    menus: {},
                    substacks: {
                        SUB: [
                            {
                                id: 'b4',
                                opcode: 'motion_turn_right',
                                inputs: {DEG: '15'},
                                menus: {},
                                substacks: {}
                            },
                            {
                                id: 'b5',
                                opcode: 'motion_add_y',
                                inputs: {VALUE: '10'},
                                menus: {},
                                substacks: {}
                            },
                            {
                                id: 'b6',
                                opcode: 'motion_add_x',
                                inputs: {
                                    VALUE: {
                                        opcode: 'operator_add',
                                        inputs: {A: '1', B: '2'},
                                        menus: {},
                                        substacks: {}
                                    }
                                },
                                menus: {},
                                substacks: {}
                            },
                            // 3D 积木，Scratch 没有对应语义，应降级成注释
                            {id: 'b7', opcode: 'r3d_cube', inputs: {SIZE: '1'}, menus: {}, substacks: {}}
                        ]
                    }
                },
                {
                    id: 'b8',
                    opcode: 'data_set_var',
                    inputs: {VALUE: '99'},
                    menus: {NAME: '分数'},
                    substacks: {}
                }
            ]
        }]
    },
    variables: {},
    lists: {},
    variableTypes: {},
    listTypes: {},
    costumes: [],
    sounds: [],
    transform: {x: 12, y: -34, z: 0},
    windows: []
};

const ZIP_RESPONSE = {type: 'uint8array'};

/**
 * 组一个最小可用的 .ocb 容器。
 * @param {object} [options] 覆盖项
 * @returns {Promise<Uint8Array>} 容器字节
 */
const buildOcb = (options) => {
    const opts = options || {};
    const zip = new JSZip();
    zip.file('project.json', JSON.stringify(opts.manifest || MANIFEST));
    zip.file('Sprite/Code/role1.json', JSON.stringify(opts.role || ROLE));
    if (opts.image !== false) zip.file('Images/造型2.svg', SVG);
    return zip.generateAsync(ZIP_RESPONSE);
};

const loadZip = bytes => JSZip.loadAsync(bytes);

const validateSb3 = bytes => new Promise((resolve, reject) => {
    parser(Buffer.from(bytes), false, (err, result) => {
        if (err) reject(err);
        // scratch-parser 成功时回调 [project, ...] 数组
        else resolve(Array.isArray(result) ? result[0] : result);
    });
});

const allBlocks = project => {
    const blocks = [];
    project.targets.forEach(target => {
        Object.keys(target.blocks).forEach(id => {
            blocks.push(Object.assign({targetId: target.name}, target.blocks[id]));
        });
    });
    return blocks;
};

describe('ocb adapter', () => {
    it('detects .ocb containers by manifest version', async () => {
        const zip = await loadZip(await buildOcb());
        expect(await detectFormat(zip)).toBe(FORMAT.OCB);
    });

    it('keeps sb3 containers on the native path', async () => {
        const zip = new JSZip();
        zip.file('project.json', JSON.stringify({targets: [], meta: {semver: '3.0.0'}}));
        const buffer = await zip.generateAsync(ZIP_RESPONSE);
        expect(await detectFormat(await loadZip(buffer))).toBe(FORMAT.SB3);
    });

    it('maps scripts, keeps 3D blocks as comments and skips host roles', async () => {
        const bytes = await buildOcb();
        const zip = await loadZip(bytes);
        const adapted = await deserializeOcb(zip, MANIFEST);
        const project = adapted.project;

        expect(project.targets.length).toBe(2);
        expect(project.targets[0].isStage).toBe(true);

        const sprite = project.targets[1];
        expect(sprite.name).toBe('角色1');
        expect(sprite.x).toBe(12);
        expect(sprite.y).toBe(-34);

        const blocks = allBlocks(project);
        const byOpcode = {};
        blocks.forEach(block => {
            byOpcode[block.opcode] = block;
        });

        expect(byOpcode.event_whenflagclicked).toBeTruthy();
        expect(byOpcode.control_forever).toBeTruthy();
        expect(byOpcode.motion_turnright.inputs.DEGREES).toEqual([1, [4, '15']]);
        expect(byOpcode.motion_changeyby.inputs.DY).toEqual([1, [4, '10']]);

        // 嵌套运算积木要成为输入里的 reporter
        const changeX = byOpcode.motion_changexby;
        const nestedId = changeX.inputs.DX[1];
        expect(sprite.blocks[nestedId].opcode).toBe('operator_add');
        expect(sprite.blocks[nestedId].inputs.NUM1).toEqual([1, [4, '1']]);
        expect(sprite.blocks[nestedId].inputs.NUM2).toEqual([1, [4, '2']]);

        // 变量引用要落到舞台上声明的变量 id
        const setVar = byOpcode.data_setvariableto;
        const variableName = setVar.fields.VARIABLE[0];
        const variableId = setVar.fields.VARIABLE[1];
        expect(variableName).toBe('分数');
        expect(project.targets[0].variables[variableId]).toEqual(['分数', 0]);

        // 3D 积木现在通过数据驱动的通用规格（oespec）原样加载，不再是注释
        expect(byOpcode.r3d_cube).toBeFalsy();
        expect(byOpcode.oespec_r3d_cube).toBeTruthy();
        expect(byOpcode.oespec_r3d_cube.inputs.S).toEqual([1, [4, '1']]);
        const comments = Object.keys(sprite.comments).map(id => sprite.comments[id].text);
        expect(comments.length).toBe(0);

        // 未被角色引用的 Images/* 不丢：挂到第一个没有造型的角色上
        expect(sprite.costumes.length).toBe(1);
        expect(sprite.costumes[0].name).toBe('造型2');
        expect(sprite.costumes[0].dataFormat).toBe('svg');
        expect(sprite.costumes[0].rotationCenterX).toBe(50);
        expect(sprite.costumes[0].rotationCenterY).toBe(40);
    });

    it('produces a container that scratch-parser accepts', async () => {
        const zip = await loadZip(await buildOcb());
        const adapted = await deserializeOcb(zip, MANIFEST);
        normalizeProject(adapted.project);

        const packed = await packProjectZip(adapted.project, adapted.assets);
        expect(packed.missing).toEqual([]);

        const parsed = await validateSb3(packed.bytes);
        expect(parsed.targets.length).toBe(2);
        expect(parsed.targets[1].costumes.length).toBe(1);
    });

    it('maps ocb 3D motion blocks onto sky3d and lights up the 3D scene', async () => {
        const role = JSON.parse(JSON.stringify(ROLE));
        role.shape = 'torus';
        role.color = '#59c059';
        role.metalness = 70;
        role.roughness = 25;
        role.blocks.scripts = [{
            id: 's_3d',
            x: 0,
            y: 0,
            blocks: [
                {id: 'z1', opcode: 'motion_set_xyz', inputs: {X: '1', Y: '2', Z: '3'}, menus: {}, substacks: {}},
                {id: 'z2', opcode: 'motion_set_z', inputs: {VALUE: '30'}, menus: {}, substacks: {}},
                {id: 'z3', opcode: 'motion_add_z', inputs: {VALUE: '10'}, menus: {}, substacks: {}},
                {id: 'z4', opcode: 'motion_z', inputs: {}, menus: {}, substacks: {}},
                {id: 'z5', opcode: 'motion_set_pitch', inputs: {DEG: '0'}, menus: {}, substacks: {}},
                {id: 'z6', opcode: 'motion_change_roll', inputs: {DEG: '15'}, menus: {}, substacks: {}},
                {id: 'z7', opcode: 'motion_roll', inputs: {}, menus: {}, substacks: {}}
            ]
        }];

        const zip = await loadZip(await buildOcb({role: role}));
        const adapted = await deserializeOcb(zip, MANIFEST);
        const project = adapted.project;
        const byOpcode = {};
        allBlocks(project).forEach(block => {
            byOpcode[block.opcode] = block;
        });

        expect(byOpcode.sky3d_setPosition.inputs.Z).toEqual([1, [4, '3']]);
        expect(byOpcode.sky3d_setZ.inputs.Z).toEqual([1, [4, '30']]);
        expect(byOpcode.sky3d_changeZ.inputs.DZ).toEqual([1, [4, '10']]);
        expect(byOpcode.sky3d_getZ).toBeTruthy();
        expect(byOpcode.sky3d_setPitch.inputs.VALUE).toEqual([1, [4, '0']]);
        expect(byOpcode.sky3d_changeRoll.inputs.VALUE).toEqual([1, [4, '15']]);
        expect(byOpcode.sky3d_getRoll).toBeTruthy();

        // 3D 工程要带上 sky3d 场景，否则积木在 2D 面板里被门控隐藏
        expect(project.extensions).toEqual(['sky3d']);
        expect(project.sky3d.enabled).toBe(true);
        expect(project.targets[1].sky3d.z).toBe(0);
        // 形状 / 颜色 / 材质要按角色还原，不能一律写成默认方块
        expect(project.targets[1].sky3d.shape).toBe('torus');
        expect(project.targets[1].sky3d.color).toBe('#59c059');
        expect(project.targets[1].sky3d.metalness).toBe(70);
        expect(project.targets[1].sky3d.roughness).toBe(25);
    });

    it('keeps 2D ocb projects free of 3D scene state', async () => {
        const manifest = Object.assign({}, MANIFEST, {mode: '2d'});
        const zip = await loadZip(await buildOcb({manifest: manifest}));
        const adapted = await deserializeOcb(zip, manifest);
        // 2D 工程可以有 OE 通用积木（r3d_cube 走 oespec），但不能出现 3D 场景
        expect(adapted.project.extensions).not.toContain('sky3d');
        expect(adapted.project.sky3d).toBeUndefined();
        expect(adapted.project.targets[1].sky3d).toBeUndefined();
    });

    it('loads OE audio / broadcast / when-condition blocks instead of dropping them', async () => {
        const role = JSON.parse(JSON.stringify(ROLE));
        role.blocks.scripts = [{
            id: 's_oe',
            x: 0,
            y: 0,
            blocks: [
                {id: 'o1', opcode: 'audio_play', inputs: {SEC: '2', ADDR: 'http://a/b.mp3'}, menus: {}, substacks: {}},
                {id: 'o2', opcode: 'audio_pause_all', inputs: {}, menus: {}, substacks: {}},
                {id: 'o3', opcode: 'audio_resume_all', inputs: {}, menus: {}, substacks: {}},
                {id: 'o4', opcode: 'audio_stop_all', inputs: {}, menus: {}, substacks: {}},
                {id: 'o5', opcode: 'event_broadcast_add', inputs: {NAME: '开火'}, menus: {}, substacks: {}},
                // OE 把下拉值存在 menus 里
                {id: 'o6', opcode: 'event_broadcast_remove', inputs: {}, menus: {BROADCAST_OPTION: '开火'}, substacks: {}},
                {id: 'o7', opcode: 'event_broadcast_names', inputs: {SEP: ','}, menus: {}, substacks: {}},
                {id: 'o8', opcode: 'event_broadcast_count', inputs: {}, menus: {}, substacks: {}},
                {id: 'o9', opcode: 'event_whencondition', inputs: {}, menus: {}, substacks: {}}
            ]
        }];

        const zip = await loadZip(await buildOcb({role: role}));
        const adapted = await deserializeOcb(zip, MANIFEST);
        const project = adapted.project;
        const byOpcode = {};
        allBlocks(project).forEach(block => {
            byOpcode[block.opcode] = block;
        });

        expect(byOpcode.oecompat_audioPlay.inputs.SEC).toEqual([1, [4, '2']]);
        expect(byOpcode.oecompat_audioPlay.inputs.ADDR).toEqual([1, [10, 'http://a/b.mp3']]);
        expect(byOpcode.oecompat_audioPauseAll).toBeTruthy();
        expect(byOpcode.oecompat_audioResumeAll).toBeTruthy();
        expect(byOpcode.oecompat_audioStopAll).toBeTruthy();
        expect(byOpcode.oecompat_broadcastAdd.inputs.NAME).toEqual([1, [10, '开火']]);
        expect(byOpcode.oecompat_broadcastRemove.inputs.NAME).toEqual([1, [10, '开火']]);
        expect(byOpcode.oecompat_broadcastNames.inputs.SEP).toEqual([1, [10, ',']]);
        expect(byOpcode.oecompat_broadcastCount).toBeTruthy();
        expect(byOpcode.oecompat_whenCondition).toBeTruthy();

        // 一个都不许再降级成注释
        expect(Object.keys(project.targets[1].comments).length).toBe(0);
        expect(project.extensions).toEqual(['sky3d', 'oecompat']);
    });

    it('leaves the OE compat category out of projects that never use it', async () => {
        const zip = await loadZip(await buildOcb());
        const adapted = await deserializeOcb(zip, MANIFEST);
        expect(adapted.project.extensions).not.toContain('oecompat');
    });

    it('rejects unknown ocb versions instead of guessing', async () => {        const zip = await loadZip(await buildOcb());
        await expect(deserializeOcb(zip, Object.assign({}, MANIFEST, {ocbFormatVersion: 99})))
            .rejects.toThrow(/Unsupported \.ocb/);
    });

    it('loadAnyProject rebuilds ocb into a loadable sb3 buffer', async () => {
        const bytes = await buildOcb();
        const vm = {
            loadProject: jest.fn(() => Promise.resolve())
        };
        await loadAnyProject(vm, bytes, {filename: '我的作品.ocb'});

        expect(vm.loadProject).toHaveBeenCalledTimes(1);
        const rebuilt = vm.loadProject.mock.calls[0][0];
        const parsed = await validateSb3(Buffer.from(rebuilt));
        expect(parsed.targets.length).toBe(2);
        expect(parsed.targets[1].blocks).toBeTruthy();
    });
});
