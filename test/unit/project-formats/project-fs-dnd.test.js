import {
    PROJECT_FS_ASSET_MIME,
    applyProjectFsAssetDrop,
    buildAssetDragPayload,
    readAssetDragData
} from '../../../src/components/gui/project-fs/project-fs-dnd';

const makeVm = targets => ({
    runtime: {
        getTargetById: id => targets[id] || null,
        emitProjectChanged: jest.fn()
    },
    emitTargetsUpdate: jest.fn()
});

const makeTarget = (id, kind) => ({
    id,
    kind,
    models: [],
    textures: [],
    sky3d: {},
    sprite: {costumes: [], sounds: []},
    getName: () => id
});

describe('project file tree 3D drag payload', () => {
    test('models and textures are draggable assets', () => {
        const modelPayload = buildAssetDragPayload({
            kind: 'file',
            name: '立方体.glb',
            payload: {type: 'model', targetId: 'source', modelIndex: 0}
        });
        expect(modelPayload).toMatchObject({
            targetId: 'source',
            assetType: 'model',
            assetIndex: 0
        });

        const texturePayload = buildAssetDragPayload({
            kind: 'file',
            name: '默认贴图.png',
            payload: {type: 'asset', assetType: 'texture', assetIndex: 0, targetId: 'source'}
        });
        expect(texturePayload).toMatchObject({
            targetId: 'source',
            assetType: 'texture',
            assetIndex: 0
        });
    });

    test('reads 3D drag data from transfer', () => {
        const payload = {
            targetId: 'source',
            assetType: 'model',
            assetIndex: 0,
            name: '立方体.glb'
        };
        const dataTransfer = {
            types: [PROJECT_FS_ASSET_MIME],
            getData: () => JSON.stringify(payload)
        };
        expect(readAssetDragData(dataTransfer)).toMatchObject(payload);
    });
});

describe('project file tree 3D drop', () => {
    test('copies a model into another 3D target and selects it', async () => {
        const source = makeTarget('source', '3d');
        source.models = [{id: 'model-1', name: '立方体.glb', data: 'data:model/gltf-binary;base64,AA=='}];
        const target = makeTarget('target', '3d');
        target.models = [{id: 'target-model', name: '立方体.glb'}];
        const vm = makeVm({source, target});

        const result = await applyProjectFsAssetDrop(vm, {
            targetId: 'source',
            assetType: 'model',
            assetIndex: 0,
            name: '立方体.glb'
        }, 'target');

        expect(result.ok).toBe(true);
        expect(target.models).toHaveLength(2);
        expect(target.models[1].name).toBe('立方体 2.glb');
        expect(target.models[1].id).not.toBe('model-1');
        expect(target.sky3d.modelId).toBe(target.models[1].id);
        expect(vm.emitTargetsUpdate).toHaveBeenCalled();
    });

    test('copies a texture and selects it', async () => {
        const source = makeTarget('source', '3d');
        source.textures = [{id: 'texture-1', name: '默认贴图.png', data: 'data:image/png;base64,AA=='}];
        const target = makeTarget('target', '3d');
        target.textures = [{id: 'target-texture', name: '默认贴图.png'}];
        const vm = makeVm({source, target});

        const result = await applyProjectFsAssetDrop(vm, {
            targetId: 'source',
            assetType: 'texture',
            assetIndex: 0,
            name: '默认贴图.png'
        }, 'target');

        expect(result.ok).toBe(true);
        expect(target.textures).toHaveLength(2);
        expect(target.textures[1].name).toBe('默认贴图 2.png');
        expect(target.sky3d.textureId).toBe(target.textures[1].id);
        expect(target.sky3d.texture).toBe('texture');
    });

    test('rejects 3D assets dropped on a 2D target', async () => {
        const source = makeTarget('source', '3d');
        source.models = [{id: 'model-1', name: '立方体.glb'}];
        const target = makeTarget('target', '2d');
        const vm = makeVm({source, target});

        const result = await applyProjectFsAssetDrop(vm, {
            targetId: 'source',
            assetType: 'model',
            assetIndex: 0
        }, 'target');

        expect(result.ok).toBe(false);
        expect(target.models).toHaveLength(0);
    });
});
