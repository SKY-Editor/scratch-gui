import {
    DEFAULT_MODEL_META,
    makeDefaultModelEntry,
    makeDefaultTextureEntry
} from '../../../src/lib/project-formats/default-3d-assets';
import {buildProjectFileTree} from '../../../src/components/gui/project-fs/project-fs-tree';
import {getAssetByteSize} from '../../../src/components/gui/project-fs/project-fs-assets';
import {getFileData} from '../../../src/components/gui/project-fs/project-fs-download';

describe('default 3D assets', () => {
    test('each builtin shape is a real GLB file entry', () => {
        const shapes = Object.keys(DEFAULT_MODEL_META);
        expect(shapes.length).toBeGreaterThanOrEqual(4);
        shapes.forEach(shape => {
            const entry = makeDefaultModelEntry(shape);
            expect(entry.source).toBe('builtin');
            expect(entry.type).toBe('gltf');
            expect(entry.name.endsWith('.glb')).toBe(true);
            expect(entry.data.startsWith('data:model/gltf-binary;base64,')).toBe(true);
            expect(entry.data.length).toBeGreaterThan(100);
        });
    });

    test('default texture is a real PNG file entry', () => {
        const entry = makeDefaultTextureEntry();
        expect(entry.source).toBe('builtin');
        expect(entry.dataFormat).toBe('png');
        expect(entry.contentType).toBe('image/png');
        expect(entry.data.startsWith('data:image/png;base64,')).toBe(true);
    });

    test('file tree lists builtin models and textures under the 3D sprite', () => {
        const model = makeDefaultModelEntry('box');
        const texture = makeDefaultTextureEntry();
        const target = {
            id: 'target-3d',
            isStage: false,
            isOriginal: true,
            kind: '3d',
            models: [model],
            textures: [texture],
            thumbnail: 'data:image/png;base64,aaa',
            getName: () => '立方体',
            sprite: {costumes: [], sounds: []}
        };
        const vm = {
            runtime: {
                targets: [
                    {isStage: true, id: 'stage', sprite: {costumes: [], sounds: []}},
                    target
                ],
                sky3d: {enabled: true, mode: '3d'}
            },
            toJSON: () => ({targets: []})
        };
        const tree = buildProjectFileTree(vm, '测试项目');
        const spriteNode = tree.children.find(child => child.name === '立方体.sprite3');
        expect(spriteNode).toBeTruthy();
        const models = spriteNode.children.find(child => child.resourceKind === 'model');
        const textures = spriteNode.children.find(child => child.resourceKind === 'texture');
        expect(models.children[0].name).toBe('立方体.glb');
        expect(models.children[0].size).toBeGreaterThan(1000);
        expect(textures.children[0].name).toBe('默认贴图.png');
        expect(textures.children[0].size).toBeGreaterThan(100);
    });

    test('file tree can resolve inline model and texture bytes', () => {
        const model = makeDefaultModelEntry('box');
        const texture = makeDefaultTextureEntry();
        const target = {models: [model], textures: [texture]};
        const vm = {
            runtime: {
                getTargetById: () => target
            }
        };
        const modelBytes = getFileData(vm, {
            payload: {type: 'model', targetId: 'target-3d', modelIndex: 0}
        });
        const textureBytes = getFileData(vm, {
            payload: {type: 'asset', assetType: 'texture', targetId: 'target-3d', assetIndex: 0}
        });
        expect(modelBytes.length).toBeGreaterThan(1000);
        expect(textureBytes.length).toBeGreaterThan(100);
        expect(getAssetByteSize(vm.runtime, texture)).toBe(textureBytes.length);
    });
});
