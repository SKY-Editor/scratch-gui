/**
 * @jest-environment node
 */

import fs from 'fs';
import JSZip from '@turbowarp/jszip';

import {parseBlocksXml, sb3BlocksToXml} from '../../../src/lib/project-formats/blocks-xml';
import {detectFormat, FORMAT} from '../../../src/lib/project-formats/detect';
import {adaptToSb3} from '../../../src/lib/project-formats/index';
import {exportProjectArchive} from '../../../src/lib/project-formats/export-formats';
import {getExportOptionsFor} from '../../../src/lib/project-formats/export-options';

const {DOMParser} = require('@xmldom/xmldom');
global.DOMParser = DOMParser;

const buildFixture = () => ({
    targets: [
        {
            isStage: true,
            name: 'Stage',
            variables: {v1: ['分数', 0]},
            lists: {l1: ['名单', ['a', 'b']]},
            broadcasts: {b1: '开始'},
            blocks: {},
            comments: {},
            currentCostume: 0,
            costumes: [{
                name: '背景',
                assetId: 'aaaa',
                md5ext: 'aaaa.svg',
                dataFormat: 'svg',
                rotationCenterX: 0,
                rotationCenterY: 0,
                bitmapResolution: 1
            }],
            sounds: [{
                name: 'pop',
                assetId: 'ssss',
                md5ext: 'ssss.wav',
                dataFormat: 'wav',
                format: '',
                rate: 48000,
                sampleCount: 1
            }],
            volume: 100,
            layerOrder: 0,
            tempo: 60,
            videoTransparency: 50,
            videoState: 'on',
            textToSpeechLanguage: null
        },
        {
            isStage: false,
            name: '角色/1',
            variables: {v2: ['x', 1]},
            lists: {},
            broadcasts: {},
            blocks: {
                b1: {
                    opcode: 'event_whenflagclicked',
                    next: 'b2',
                    parent: null,
                    inputs: {},
                    fields: {},
                    shadow: false,
                    topLevel: true,
                    x: 10,
                    y: 20,
                    comment: 'c1'
                },
                b2: {
                    opcode: 'data_setvariableto',
                    next: 'b3',
                    parent: 'b1',
                    inputs: {VALUE: [1, [10, '5']]},
                    fields: {VARIABLE: ['分数', 'v1']},
                    shadow: false,
                    topLevel: false
                },
                b3: {
                    opcode: 'control_repeat',
                    next: null,
                    parent: 'b2',
                    inputs: {TIMES: [1, [6, '10']], SUBSTACK: [2, 'b4']},
                    fields: {},
                    shadow: false,
                    topLevel: false
                },
                b4: {
                    opcode: 'looks_sayforsecs',
                    next: 'b5',
                    parent: 'b3',
                    inputs: {MESSAGE: [3, 'b_text', [10, '默认']], SECS: [1, [4, '2']]},
                    fields: {},
                    shadow: false,
                    topLevel: false
                },
                b_text: {
                    opcode: 'operator_join',
                    next: null,
                    parent: 'b4',
                    inputs: {
                        STRING1: [1, [10, '你好']],
                        STRING2: [3, [12, '分数', 'v1'], [10, '']]
                    },
                    fields: {},
                    shadow: false,
                    topLevel: false
                },
                b5: {
                    opcode: 'procedures_call',
                    next: null,
                    parent: 'b4',
                    inputs: {arg1: [1, [10, 'abc']]},
                    fields: {},
                    shadow: false,
                    topLevel: false,
                    mutation: {
                        tagName: 'mutation',
                        children: [],
                        proccode: 'do %s',
                        argumentids: '["arg1"]',
                        argumentnames: '["x"]',
                        argumentdefaults: '[""]',
                        warp: 'false'
                    }
                },
                b6: {
                    opcode: 'event_whenbroadcastreceived',
                    next: null,
                    parent: null,
                    inputs: {},
                    fields: {BROADCAST_OPTION: ['开始', 'b1']},
                    shadow: false,
                    topLevel: true,
                    x: 300,
                    y: 20
                }
            },
            comments: {
                c1: {
                    id: 'c1',
                    blockId: 'b1',
                    x: 20,
                    y: 30,
                    width: 200,
                    height: 200,
                    minimized: false,
                    text: '注释<&>'
                },
                c2: {
                    id: 'c2',
                    blockId: null,
                    x: 400,
                    y: 400,
                    width: 180,
                    height: 120,
                    minimized: true,
                    text: '独立注释'
                }
            },
            currentCostume: 0,
            costumes: [{
                name: '造型1',
                assetId: 'cccc',
                md5ext: 'cccc.svg',
                dataFormat: 'svg',
                rotationCenterX: 1,
                rotationCenterY: 2,
                bitmapResolution: 1
            }],
            sounds: [],
            volume: 100,
            layerOrder: 1,
            visible: true,
            x: 0,
            y: 0,
            size: 100,
            direction: 90,
            draggable: false,
            rotationStyle: 'all around'
        }
    ],
    monitors: [{
        id: 'm1',
        mode: 'default',
        opcode: 'data_variable',
        params: {VARIABLE: '分数'},
        spriteName: null,
        value: 0,
        width: 0,
        height: 0,
        x: 5,
        y: 5,
        visible: true,
        sliderMin: 0,
        sliderMax: 100,
        isDiscrete: true
    }],
    extensions: [],
    meta: {semver: '3.0.0', vm: '0.2.0', agent: '', platform: {name: 'SKYEditor'}}
});

const toBlob = bytes => new Blob([bytes], {type: 'application/octet-stream'});
const readBytes = async blob => new Uint8Array(await blob.arrayBuffer());

const makeSb3Blob = async project => {
    const zip = new JSZip();
    zip.file('project.json', JSON.stringify(project));
    zip.file('aaaa.svg', '<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    zip.file('cccc.svg', '<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    zip.file('ssss.wav', new Uint8Array([1, 2, 3, 4]));
    return zip.generateAsync({type: 'blob', mimeType: 'application/octet-stream'});
};

const summarizeProject = project => ({
    names: project.targets.map(target => target.name),
    isStage: project.targets.map(target => target.isStage),
    variables: project.targets.map(target => target.variables),
    lists: project.targets.map(target => target.lists),
    broadcasts: project.targets.map(target => target.broadcasts),
    blocks: project.targets.map(target => target.blocks),
    comments: project.targets.map(target => target.comments),
    monitors: project.monitors,
    meta: project.meta,
    extensions: project.extensions
});

describe('RemixWarp .rj/.rj2/.rj3 格式读写', () => {
    test('XML 积木写回后可无损读回', () => {
        const project = buildFixture();
        const sprite = project.targets[1];
        const xml = sb3BlocksToXml(sprite.blocks, sprite.comments);
        expect(xml).toContain('<xml xmlns="http://www.w3.org/1999/xhtml">');
        expect(xml).toContain('注释&lt;&amp;&gt;');
        const parsed = parseBlocksXml(xml);
        expect(parsed.blocks).toEqual(sprite.blocks);
        expect(parsed.comments.c1.text).toBe('注释<&>');
        expect(parsed.comments.c1.blockId).toBe('b1');
        expect(parsed.comments.c2.blockId).toBeNull();
        expect(parsed.comments.c2.text).toBe('独立注释');
    });

    test('导出选项包含 .rj/.rj2/.rj3', () => {
        const options = getExportOptionsFor({is3D: false, isHybrid: false});
        const extensions = options.map(option => option.extension);
        expect(extensions).toContain('.rj');
        expect(extensions).toContain('.rj2');
        expect(extensions).toContain('.rj3');
    });

    test.each([FORMAT.RJ, FORMAT.RJ2, FORMAT.RJ3])('%s 写回后可被读回且结构一致', async format => {
        const fixture = buildFixture();
        const sb3Blob = await makeSb3Blob(fixture);
        const blob = await exportProjectArchive(sb3Blob, format, {title: '往返测试'});
        const zip = await JSZip.loadAsync(await readBytes(blob));
        const detected = await detectFormat(zip);
        expect(detected).toBe(format);
        const files = Object.keys(zip.files).filter(name => !zip.files[name].dir);

        if (format === FORMAT.RJ) {
            const manifest = JSON.parse(await zip.file('manifest.json').async('string'));
            expect(manifest.magic).toBe('RemixWarp-RJ-Project');
            expect(manifest.format).toBe('rj');
            expect(manifest.app).toBe('RemixWarp');
            expect(manifest.assetCount).toBe(3);
            expect(manifest.files.blocks).toEqual(['blocks/0.json', 'blocks/1.json']);
            expect(files).toContain('tables/variables.json');
            const variables = JSON.parse(await zip.file('tables/variables.json').async('string'));
            expect(variables.items.map(item => item.kind).sort()).toEqual(
                ['broadcast', 'list', 'variable', 'variable']
            );
        } else if (format === FORMAT.RJ2) {
            const manifest = JSON.parse(await zip.file('manifest.json').async('string'));
            expect(manifest.magic).toBe('RemixWarp-RJ2-Project');
            expect(manifest.format).toBe('rj2');
            expect(manifest.files.blocks).toEqual([]);
            expect(manifest.files.blocksXml).toEqual(['blocks/0.xml', 'blocks/1.xml']);
            expect(files).toContain('blocks/1.xml');
            expect(files).not.toContain('blocks/1.json');
        } else {
            const manifest = JSON.parse(await zip.file('RJ-Index/manifest.json').async('string'));
            expect(manifest.magic).toBe('RemixWarp-RJ3-Project');
            expect(manifest.format).toBe('rj3');
            expect(manifest.directories[0].dir).toBe('背景');
            expect(files).toContain('背景/积木/blocks.xml');
            expect(files).toContain('角色_1/积木/blocks.xml');
            expect(files).toContain('角色_1/造型/cccc.svg');
            expect(files).toContain('背景/声音/ssss.wav');
        }

        const rebaked = await adaptToSb3(zip, detected);
        const rezip = await JSZip.loadAsync(rebaked.bytes);
        const project = JSON.parse(await rezip.file('project.json').async('string'));
        expect(project.targets[1].name).toBe('角色/1');
        expect(project.targets[1].blocks).toEqual(fixture.targets[1].blocks);
        expect(project.targets[1].comments).toEqual(fixture.targets[1].comments);
        expect(project.targets[0].variables).toEqual(fixture.targets[0].variables);
        expect(project.targets[0].lists).toEqual(fixture.targets[0].lists);
        expect(project.targets[0].broadcasts).toEqual(fixture.targets[0].broadcasts);
        expect(project.monitors).toEqual(fixture.monitors);
        expect(project.meta).toEqual(Object.assign({}, fixture.meta, {name: '往返测试'}));
        expect(project.extensions).toEqual([]);
        expect(rezip.file('aaaa.svg')).toBeTruthy();
        expect(rezip.file('cccc.svg')).toBeTruthy();
        expect(rezip.file('ssss.wav')).toBeTruthy();
    });
});

const RJ3_SAMPLE = 'C:\\Users\\midoo\\Downloads\\作品.rj3';
const HAS_RJ3_SAMPLE = fs.existsSync(RJ3_SAMPLE);
const describeWithRj3Sample = HAS_RJ3_SAMPLE ? describe : describe.skip;

describeWithRj3Sample('RemixWarp 真实 .rj3 样本', () => {
    test('导入样本保真，并可再导出为 .rj/.rj2/.rj3', async () => {
        const sampleZip = await JSZip.loadAsync(new Uint8Array(fs.readFileSync(RJ3_SAMPLE)));
        expect(await detectFormat(sampleZip)).toBe(FORMAT.RJ3);

        const imported = await adaptToSb3(sampleZip, FORMAT.RJ3);
        const importedZip = await JSZip.loadAsync(imported.bytes);
        const original = JSON.parse(await importedZip.file('project.json').async('string'));
        expect(original.targets.map(target => target.name)).toEqual(['Stage', 'Yu', 'Sprite2']);
        expect(Object.keys(original.targets[1].blocks).length).toBeGreaterThan(0);
        expect(Object.keys(original.targets[2].blocks).length).toBeGreaterThan(0);
        expect(Object.keys(original.targets[2].comments).length).toBe(1);
        expect(importedZip.file(original.targets[0].costumes[0].md5ext)).toBeTruthy();

        const baseline = summarizeProject(original);
        for (const format of [FORMAT.RJ, FORMAT.RJ2, FORMAT.RJ3]) {
            const exported = await exportProjectArchive(imported.bytes, format, {title: '样本导出'});
            const exportedZip = await JSZip.loadAsync(await readBytes(exported));
            expect(await detectFormat(exportedZip)).toBe(format);
            const rebaked = await adaptToSb3(exportedZip, format);
            const rezip = await JSZip.loadAsync(rebaked.bytes);
            const project = JSON.parse(await rezip.file('project.json').async('string'));
            expect(summarizeProject(project)).toEqual(baseline);
        }
    });
});