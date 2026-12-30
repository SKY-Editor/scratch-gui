import {buildSky3dProjectData, SKY3D_PROJECT_TITLE} from '../../../src/lib/project-formats/sky3d-game-project';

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

describe('SKY 3D hybrid project template', () => {
    test('keeps one UI sprite and one default cube at the origin', () => {
        const project = buildSky3dProjectData(JSON.parse(JSON.stringify(BASE_PROJECT)));
        expect(SKY3D_PROJECT_TITLE).toBe('SKY 3D 项目');
        expect(project.sky3d.mode).toBe('hybrid');
        expect(project.sky3d.enabled).toBe(true);

        const sprites = project.targets.filter(target => !target.isStage);
        expect(sprites).toHaveLength(2);

        const ui = sprites.find(sprite => sprite.space === 'ui');
        const cube = sprites.find(sprite => sprite.space === 'content');
        expect(ui.name).toBe('界面');
        expect(ui.sky3d).toBeUndefined();
        expect(cube.name).toBe('立方体');
        expect(cube.kind).toBe('3d');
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
        expect(cube.models).toHaveLength(1);
        expect(cube.textures).toHaveLength(1);
        expect(cube.sky3d.modelId).toBe(cube.models[0].id);
        expect(cube.sky3d.texture).toBe('texture');
        expect(cube.sky3d.textureId).toBe(cube.textures[0].id);
        // UI 角色保留原版 Scratch 的造型，内容角色不挂 2D 造型。
        expect(ui.costumes).toHaveLength(1);
        expect(cube.costumes).toEqual([]);
    });

    test('keeps the base project untouched', () => {
        const base = JSON.parse(JSON.stringify(BASE_PROJECT));
        buildSky3dProjectData(base);
        expect(base.targets.length).toBe(2);
        expect(base.sky3d).toBeUndefined();
        expect(base.extensions).toEqual([]);
    });
});
