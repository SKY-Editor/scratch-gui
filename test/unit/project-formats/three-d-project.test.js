import {build3dProjectData, THREE_D_PROJECT_TITLE} from '../../../src/lib/project-formats/three-d-project';

const BASE_PROJECT = {
    targets: [
        {
            isStage: true,
            name: 'Stage',
            variables: {},
            lists: {},
            broadcasts: {},
            blocks: {},
            comments: {},
            currentCostume: 0,
            costumes: [{name: 'backdrop1', dataFormat: 'svg', assetId: 'aaa', md5ext: 'aaa.svg', rotationCenterX: 240, rotationCenterY: 180}],
            sounds: [],
            volume: 100,
            layerOrder: 0
        },
        {
            isStage: false,
            name: '角色1',
            variables: {},
            lists: {},
            broadcasts: {},
            blocks: {},
            comments: {},
            currentCostume: 0,
            costumes: [{name: 'costume1', dataFormat: 'svg', assetId: 'bbb', md5ext: 'bbb.svg', rotationCenterX: 40, rotationCenterY: 30}],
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
    meta: {semver: '3.0.0', vm: '0.2.0', agent: 'SKYEditor'},
    extensions: []
};

describe('3D project template', () => {
    test('turns a plain project into a 3D scene with one default cube', () => {
        const project = build3dProjectData(JSON.parse(JSON.stringify(BASE_PROJECT)));
        expect(THREE_D_PROJECT_TITLE).toBe('新项目');
        expect(project.extensions).toContain('sky3d');
        expect(project.sky3d.enabled).toBe(true);
        expect(project.sky3d.grid).toBe(true);
        expect(project.sky3d.shadows).toBe(true);
        expect(project.sky3d.camera.distance).toBeGreaterThan(0);

        const sprites = project.targets.filter(target => !target.isStage);
        expect(sprites).toHaveLength(1);
        const cube = sprites[0];
        expect(cube.name).toBe('立方体');
        expect(cube.sky3d.shape).toBe('box');
        expect(cube.x).toBe(0);
        expect(cube.y).toBe(0);
        expect(cube.sky3d.z).toBe(0);
        expect(cube.size).toBe(100);
        expect(cube.sky3d.scale).toBe(100);
        expect(cube.sky3d.yaw).toBe(0);
        expect(cube.sky3d.pitch).toBe(0);
        expect(cube.sky3d.roll).toBe(0);
        expect(cube.sky3d.color).toBe('#4c97ff');
        expect(cube.sky3d.metalness).toBe(15);
        expect(cube.sky3d.roughness).toBe(55);
        expect(cube.visible).toBe(true);
        // 默认形状也必须落成文件条目，而不是只靠 sky3d.shape 临时画。
        expect(cube.models.length).toBe(1);
        expect(cube.models[0].name.endsWith('.glb')).toBe(true);
        expect(cube.models[0].source).toBe('builtin');
        expect(cube.models[0].data.startsWith('data:model/gltf-binary;base64,')).toBe(true);
        expect(cube.textures.length).toBe(1);
        expect(cube.textures[0].data.startsWith('data:image/png;base64,')).toBe(true);
        expect(cube.sky3d.modelId).toBe(cube.models[0].id);
        expect(cube.sky3d.texture).toBe('texture');
        expect(cube.sky3d.textureId).toBe(cube.textures[0].id);
        // 默认角色不应该把模板的脚本/变量带进新项目
        expect(cube.blocks).toEqual({});
        expect(cube.variables).toEqual({});
    });

    test('keeps the base project untouched', () => {
        const base = JSON.parse(JSON.stringify(BASE_PROJECT));
        build3dProjectData(base);
        expect(base.targets.length).toBe(2);
        expect(base.sky3d).toBeUndefined();
        expect(base.extensions).toEqual([]);
    });

    test('returns null for data that is not a project', () => {
        expect(build3dProjectData(null)).toBeNull();
        expect(build3dProjectData('not json')).toBeNull();
        expect(build3dProjectData({})).toBeNull();
    });
});
