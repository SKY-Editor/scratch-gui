import LazyScratchBlocks from './tw-lazy-scratch-blocks';
import installGandiColourPicker from './gandi-colour-picker';
import {installGandiComments} from './gandi-comments/install';

/**
 * Connect scratch blocks with the vm
 * @param {VirtualMachine} vm - The scratch vm
 * @return {ScratchBlocks} ScratchBlocks connected with the vm
 */
export default function (vm) {
    const ScratchBlocks = LazyScratchBlocks.get();
    const jsonForMenuBlock = function (name, menuOptionsFn, colors, start) {
        return {
            message0: '%1',
            args0: [
                {
                    type: 'field_dropdown',
                    name: name,
                    options: function () {
                        return start.concat(menuOptionsFn());
                    }
                }
            ],
            inputsInline: true,
            output: 'String',
            colour: colors.secondary,
            colourSecondary: colors.secondary,
            colourTertiary: colors.tertiary,
            colourQuaternary: colors.quaternary,
            outputShape: ScratchBlocks.OUTPUT_SHAPE_ROUND
        };
    };

    const jsonForHatBlockMenu = function (hatName, name, menuOptionsFn, colors, start) {
        return {
            message0: hatName,
            args0: [
                {
                    type: 'field_dropdown',
                    name: name,
                    options: function () {
                        return start.concat(menuOptionsFn());
                    }
                }
            ],
            colour: colors.primary,
            colourSecondary: colors.secondary,
            colourTertiary: colors.tertiary,
            colourQuaternary: colors.quaternary,
            extensions: ['shape_hat']
        };
    };


    const jsonForSensingMenus = function (menuOptionsFn) {
        return {
            message0: ScratchBlocks.Msg.SENSING_OF,
            args0: [
                {
                    type: 'field_dropdown',
                    name: 'PROPERTY',
                    options: function () {
                        return menuOptionsFn();
                    }

                },
                {
                    type: 'input_value',
                    name: 'OBJECT'
                }
            ],
            output: true,
            colour: ScratchBlocks.Colours.sensing.primary,
            colourSecondary: ScratchBlocks.Colours.sensing.secondary,
            colourTertiary: ScratchBlocks.Colours.sensing.tertiary,
            colourQuaternary: ScratchBlocks.Colours.sensing.quaternary,
            outputShape: ScratchBlocks.OUTPUT_SHAPE_ROUND
        };
    };

    const soundsMenu = function () {
        let menu = [['', '']];
        if (vm.editingTarget && vm.editingTarget.sprite.sounds.length > 0) {
            menu = vm.editingTarget.sprite.sounds.map(sound => [sound.name, sound.name]);
        }
        menu.push([
            ScratchBlocks.ScratchMsgs.translate('SOUND_RECORD', 'record...'),
            ScratchBlocks.recordSoundCallback
        ]);
        return menu;
    };

    const costumesMenu = function () {
        if (vm.editingTarget && vm.editingTarget.getCostumes().length > 0) {
            return vm.editingTarget.getCostumes().map(costume => [costume.name, costume.name]);
        }
        return [['', '']];
    };

    const backdropsMenu = function () {
        const next = ScratchBlocks.ScratchMsgs.translate('LOOKS_NEXTBACKDROP', 'next backdrop');
        const previous = ScratchBlocks.ScratchMsgs.translate('LOOKS_PREVIOUSBACKDROP', 'previous backdrop');
        const random = ScratchBlocks.ScratchMsgs.translate('LOOKS_RANDOMBACKDROP', 'random backdrop');
        if (vm.runtime.targets[0] && vm.runtime.targets[0].getCostumes().length > 0) {
            return vm.runtime.targets[0].getCostumes().map(costume => [costume.name, costume.name])
                .concat([[next, 'next backdrop'],
                    [previous, 'previous backdrop'],
                    [random, 'random backdrop']]);
        }
        return [['', '']];
    };

    const backdropNamesMenu = function () {
        const stage = vm.runtime.getTargetForStage();
        if (stage && stage.getCostumes().length > 0) {
            return stage.getCostumes().map(costume => [costume.name, costume.name]);
        }
        return [['', '']];
    };

    const spriteMenu = function () {
        const sprites = [];
        for (const targetId in vm.runtime.targets) {
            if (!Object.prototype.hasOwnProperty.call(vm.runtime.targets, targetId)) continue;
            if (vm.runtime.targets[targetId].isOriginal) {
                if (!vm.runtime.targets[targetId].isStage) {
                    if (vm.runtime.targets[targetId] === vm.editingTarget) {
                        continue;
                    }
                    sprites.push([vm.runtime.targets[targetId].sprite.name, vm.runtime.targets[targetId].sprite.name]);
                }
            }
        }
        return sprites;
    };

    const cloneMenu = function () {
        if (vm.editingTarget && vm.editingTarget.isStage) {
            const menu = spriteMenu();
            if (menu.length === 0) {
                return [['', '']]; // Empty menu matches Scratch 2 behavior
            }
            return menu;
        }
        const myself = ScratchBlocks.ScratchMsgs.translate('CONTROL_CREATECLONEOF_MYSELF', 'myself');
        return [[myself, '_myself_']].concat(spriteMenu());
    };

    // BilupBlocks: assets 素材积木颜色与动态菜单
    if (!ScratchBlocks.Colours.assets) {
        ScratchBlocks.Colours.assets = {
            primary: '#6E7A8A',
            secondary: '#5E6977',
            tertiary: '#4F5866',
            quaternary: '#4F5866'
        };
    }
    if (!ScratchBlocks.Categories.assets) {
        ScratchBlocks.Categories.assets = 'assets';
    }
    const assetsMenu = function () {
        if (vm.runtime.assetManager && vm.runtime.assetManager.assets.length > 0) {
            return vm.runtime.assetManager.assets.map(asset => [asset.name, asset.name]);
        }
        return [['', '']];
    };
    const assetsColors = ScratchBlocks.Colours.assets;

    const soundColors = ScratchBlocks.Colours.sounds;

    const looksColors = ScratchBlocks.Colours.looks;

    const motionColors = ScratchBlocks.Colours.motion;

    const sensingColors = ScratchBlocks.Colours.sensing;

    const controlColors = ScratchBlocks.Colours.control;

    const eventColors = ScratchBlocks.Colours.event;

    ScratchBlocks.Blocks.sound_sounds_menu.init = function () {
        const json = jsonForMenuBlock('SOUND_MENU', soundsMenu, soundColors, []);
        this.jsonInit(json);
    };

    // BilupBlocks: 注册 assets 素材积木（SKY scratch-blocks 构建产物中无定义，需动态注册）
    ScratchBlocks.Blocks.assets_menu = {
        init: function () {
            const json = jsonForMenuBlock('ASSET', assetsMenu, assetsColors, []);
            this.jsonInit(json);
        }
    };
    ScratchBlocks.Blocks.assets_load = {
        init: function () {
            this.jsonInit({
                message0: '加载素材 %1 为 %2',
                args0: [
                    {type: 'input_value', name: 'ASSET'},
                    {
                        type: 'field_dropdown',
                        name: 'KIND',
                        options: [
                            ['造型', 'costume'],
                            ['声音', 'sound']
                        ]
                    }
                ],
                category: ScratchBlocks.Categories.assets,
                colour: assetsColors.primary,
                colourSecondary: assetsColors.secondary,
                colourTertiary: assetsColors.tertiary,
                colourQuaternary: assetsColors.quaternary,
                extensions: ['shape_statement']
            });
        }
    };
    ScratchBlocks.Blocks.assets_unload = {
        init: function () {
            this.jsonInit({
                message0: '卸载素材 %1',
                args0: [{type: 'input_value', name: 'ASSET'}],
                category: ScratchBlocks.Categories.assets,
                colour: assetsColors.primary,
                colourSecondary: assetsColors.secondary,
                colourTertiary: assetsColors.tertiary,
                colourQuaternary: assetsColors.quaternary,
                extensions: ['shape_statement']
            });
        }
    };
    ScratchBlocks.Blocks.assets_unloadall = {
        init: function () {
            this.jsonInit({
                message0: '卸载所有素材',
                category: ScratchBlocks.Categories.assets,
                colour: assetsColors.primary,
                colourSecondary: assetsColors.secondary,
                colourTertiary: assetsColors.tertiary,
                colourQuaternary: assetsColors.quaternary,
                extensions: ['shape_statement']
            });
        }
    };
    ScratchBlocks.Blocks.assets_get = {
        init: function () {
            this.jsonInit({
                message0: '素材 %2 的 %1',
                args0: [
                    {
                        type: 'field_dropdown',
                        name: 'PROPERTY',
                        options: [
                            ['文本', 'text'],
                            ['数据URI', 'data uri'],
                            ['Base64', 'base64'],
                            ['链接', 'url'],
                            ['大小', 'size'],
                            ['格式', 'format'],
                            ['文件夹', 'folder']
                        ]
                    },
                    {type: 'input_value', name: 'ASSET'}
                ],
                category: ScratchBlocks.Categories.assets,
                colour: assetsColors.primary,
                colourSecondary: assetsColors.secondary,
                colourTertiary: assetsColors.tertiary,
                colourQuaternary: assetsColors.quaternary,
                extensions: ['output_string']
            });
        }
    };
    ScratchBlocks.Blocks.assets_byte = {
        init: function () {
            this.jsonInit({
                message0: '素材 %2 的第 %1 字节',
                args0: [
                    {type: 'input_value', name: 'INDEX'},
                    {type: 'input_value', name: 'ASSET'}
                ],
                category: ScratchBlocks.Categories.assets,
                colour: assetsColors.primary,
                colourSecondary: assetsColors.secondary,
                colourTertiary: assetsColors.tertiary,
                colourQuaternary: assetsColors.quaternary,
                extensions: ['output_number']
            });
        }
    };
    ScratchBlocks.Blocks.assets_check = {
        init: function () {
            this.jsonInit({
                message0: '素材 %1 %2?',
                args0: [
                    {type: 'input_value', name: 'ASSET'},
                    {
                        type: 'field_dropdown',
                        name: 'STATE',
                        options: [
                            ['存在', 'exists'],
                            ['已加载', 'is loaded']
                        ]
                    }
                ],
                category: ScratchBlocks.Categories.assets,
                colour: assetsColors.primary,
                colourSecondary: assetsColors.secondary,
                colourTertiary: assetsColors.tertiary,
                colourQuaternary: assetsColors.quaternary,
                extensions: ['output_boolean']
            });
        }
    };
    ScratchBlocks.Blocks.assets_set = {
        init: function () {
            this.jsonInit({
                message0: '将素材 %1 设为 %2 作为 %3',
                args0: [
                    {type: 'input_value', name: 'ASSET'},
                    {type: 'input_value', name: 'VALUE'},
                    {
                        type: 'field_dropdown',
                        name: 'FORMAT',
                        options: [
                            ['文本', 'text'],
                            ['Base64', 'base64'],
                            ['链接', 'url']
                        ]
                    }
                ],
                category: ScratchBlocks.Categories.assets,
                colour: assetsColors.primary,
                colourSecondary: assetsColors.secondary,
                colourTertiary: assetsColors.tertiary,
                colourQuaternary: assetsColors.quaternary,
                extensions: ['shape_statement']
            });
        }
    };
    ScratchBlocks.Blocks.assets_delete = {
        init: function () {
            this.jsonInit({
                message0: '删除素材 %1',
                args0: [{type: 'input_value', name: 'ASSET'}],
                category: ScratchBlocks.Categories.assets,
                colour: assetsColors.primary,
                colourSecondary: assetsColors.secondary,
                colourTertiary: assetsColors.tertiary,
                colourQuaternary: assetsColors.quaternary,
                extensions: ['shape_statement']
            });
        }
    };
    ScratchBlocks.Blocks.assets_allnames = {
        init: function () {
            this.jsonInit({
                message0: '所有素材名称',
                category: ScratchBlocks.Categories.assets,
                colour: assetsColors.primary,
                colourSecondary: assetsColors.secondary,
                colourTertiary: assetsColors.tertiary,
                colourQuaternary: assetsColors.quaternary,
                extensions: ['output_string']
            });
        }
    };
    ScratchBlocks.Blocks.assets_infolder = {
        init: function () {
            this.jsonInit({
                message0: '文件夹 %1 中的素材',
                args0: [{type: 'input_value', name: 'FOLDER'}],
                category: ScratchBlocks.Categories.assets,
                colour: assetsColors.primary,
                colourSecondary: assetsColors.secondary,
                colourTertiary: assetsColors.tertiary,
                colourQuaternary: assetsColors.quaternary,
                extensions: ['output_string']
            });
        }
    };

    // BilupBlocks: 字符串积木颜色与动态菜单（colours_strings 兜底）
    if (!ScratchBlocks.Colours.strings) {
        ScratchBlocks.Colours.strings = {
            primary: '#00A6A6',
            secondary: '#00A68A',
            tertiary: '#00817B',
            quaternary: '#00817B'
        };
    }
    if (!ScratchBlocks.Categories.strings) {
        ScratchBlocks.Categories.strings = 'strings';
    }
    const stringsColors = ScratchBlocks.Colours.strings;
    const operatorsColors = ScratchBlocks.Colours.operators;

    // BilupBlocks: 注册字符串积木（operator_letters_of / index_of / replace / repeat / change_case / trim / newline）
    ScratchBlocks.Blocks.operator_letters_of = {
        init: function () {
            this.jsonInit({
                message0: '%3 的第 %1 到 %2 个字符',
                args0: [
                    {type: 'input_value', name: 'LETTER1', check: 'Number'},
                    {type: 'input_value', name: 'LETTER2', check: 'Number'},
                    {type: 'input_value', name: 'STRING', check: 'String'}
                ],
                category: ScratchBlocks.Categories.strings,
                colour: stringsColors.primary,
                colourSecondary: stringsColors.secondary,
                colourTertiary: stringsColors.tertiary,
                colourQuaternary: stringsColors.quaternary,
                extensions: ['output_string']
            });
        }
    };
    ScratchBlocks.Blocks.operator_index_of = {
        init: function () {
            this.jsonInit({
                message0: '%1 在 %2 中的索引',
                args0: [
                    {type: 'input_value', name: 'SUBSTRING', check: 'String'},
                    {type: 'input_value', name: 'STRING', check: 'String'}
                ],
                category: ScratchBlocks.Categories.strings,
                colour: stringsColors.primary,
                colourSecondary: stringsColors.secondary,
                colourTertiary: stringsColors.tertiary,
                colourQuaternary: stringsColors.quaternary,
                extensions: ['output_number']
            });
        }
    };
    ScratchBlocks.Blocks.operator_replace = {
        init: function () {
            this.jsonInit({
                message0: '将 %2 中的 %1 替换为 %3',
                args0: [
                    {type: 'input_value', name: 'SUBSTRING', check: 'String'},
                    {type: 'input_value', name: 'STRING', check: 'String'},
                    {type: 'input_value', name: 'REPLACE', check: 'String'}
                ],
                category: ScratchBlocks.Categories.strings,
                colour: stringsColors.primary,
                colourSecondary: stringsColors.secondary,
                colourTertiary: stringsColors.tertiary,
                colourQuaternary: stringsColors.quaternary,
                extensions: ['output_string']
            });
        }
    };
    ScratchBlocks.Blocks.operator_repeat = {
        init: function () {
            this.jsonInit({
                message0: '重复 %1 %2 次',
                args0: [
                    {type: 'input_value', name: 'STRING', check: 'String'},
                    {type: 'input_value', name: 'REPEAT', check: 'Number'}
                ],
                category: ScratchBlocks.Categories.strings,
                colour: stringsColors.primary,
                colourSecondary: stringsColors.secondary,
                colourTertiary: stringsColors.tertiary,
                colourQuaternary: stringsColors.quaternary,
                extensions: ['output_string']
            });
        }
    };
    ScratchBlocks.Blocks.operator_change_case = {
        init: function () {
            this.jsonInit({
                message0: '将 %1 转换为 %2',
                args0: [
                    {type: 'input_value', name: 'STRING', check: 'String'},
                    {
                        type: 'field_dropdown',
                        name: 'CASE',
                        options: [
                            ['大写', 'uppercase'],
                            ['小写', 'lowercase']
                        ]
                    }
                ],
                category: ScratchBlocks.Categories.strings,
                colour: stringsColors.primary,
                colourSecondary: stringsColors.secondary,
                colourTertiary: stringsColors.tertiary,
                colourQuaternary: stringsColors.quaternary,
                extensions: ['output_string']
            });
        }
    };
    ScratchBlocks.Blocks.operator_trim = {
        init: function () {
            this.jsonInit({
                message0: '去除首尾空格 %1',
                args0: [{type: 'input_value', name: 'STRING', check: 'String'}],
                category: ScratchBlocks.Categories.strings,
                colour: stringsColors.primary,
                colourSecondary: stringsColors.secondary,
                colourTertiary: stringsColors.tertiary,
                colourQuaternary: stringsColors.quaternary,
                extensions: ['output_string']
            });
        }
    };
    ScratchBlocks.Blocks.operator_newline = {
        init: function () {
            this.jsonInit({
                message0: '换行',
                category: ScratchBlocks.Categories.strings,
                colour: stringsColors.primary,
                colourSecondary: stringsColors.secondary,
                colourTertiary: stringsColors.tertiary,
                colourQuaternary: stringsColors.quaternary,
                extensions: ['output_string']
            });
        }
    };

    // BilupBlocks: 注册数学扩展积木（operator_clamp / pi / min / max，SKY 构建产物无定义需动态注册）
    ScratchBlocks.Blocks.operator_clamp = {
        init: function () {
            this.jsonInit({
                message0: '将 %1 限制在 %2 到 %3 之间',
                args0: [
                    {type: 'input_value', name: 'NUM', check: 'Number'},
                    {type: 'input_value', name: 'MIN', check: 'Number'},
                    {type: 'input_value', name: 'MAX', check: 'Number'}
                ],
                category: ScratchBlocks.Categories.operators,
                colour: operatorsColors.primary,
                colourSecondary: operatorsColors.secondary,
                colourTertiary: operatorsColors.tertiary,
                colourQuaternary: operatorsColors.quaternary,
                extensions: ['output_number']
            });
        }
    };
    ScratchBlocks.Blocks.operator_pi = {
        init: function () {
            this.jsonInit({
                message0: 'π',
                category: ScratchBlocks.Categories.operators,
                colour: operatorsColors.primary,
                colourSecondary: operatorsColors.secondary,
                colourTertiary: operatorsColors.tertiary,
                colourQuaternary: operatorsColors.quaternary,
                extensions: ['output_number']
            });
        }
    };
    ScratchBlocks.Blocks.operator_min = {
        init: function () {
            this.jsonInit({
                message0: '最小值 %1 %2',
                args0: [
                    {type: 'input_value', name: 'NUM1', check: 'Number'},
                    {type: 'input_value', name: 'NUM2', check: 'Number'}
                ],
                category: ScratchBlocks.Categories.operators,
                colour: operatorsColors.primary,
                colourSecondary: operatorsColors.secondary,
                colourTertiary: operatorsColors.tertiary,
                colourQuaternary: operatorsColors.quaternary,
                extensions: ['output_number']
            });
        }
    };
    ScratchBlocks.Blocks.operator_max = {
        init: function () {
            this.jsonInit({
                message0: '最大值 %1 %2',
                args0: [
                    {type: 'input_value', name: 'NUM1', check: 'Number'},
                    {type: 'input_value', name: 'NUM2', check: 'Number'}
                ],
                category: ScratchBlocks.Categories.operators,
                colour: operatorsColors.primary,
                colourSecondary: operatorsColors.secondary,
                colourTertiary: operatorsColors.tertiary,
                colourQuaternary: operatorsColors.quaternary,
                extensions: ['output_number']
            });
        }
    };

    // SKY: Gandi3 新核心积木（SKY scratch-blocks 构建产物无定义，需动态注册）
    ScratchBlocks.Blocks.operator_power = {
        init: function () {
            this.jsonInit({
                message0: '%1 ^ %2',
                args0: [
                    {type: 'input_value', name: 'NUM1'},
                    {type: 'input_value', name: 'NUM2'}
                ],
                inputsInline: true,
                category: ScratchBlocks.Categories.operators,
                colour: operatorsColors.primary,
                colourSecondary: operatorsColors.secondary,
                colourTertiary: operatorsColors.tertiary,
                colourQuaternary: operatorsColors.quaternary,
                extensions: ['output_number']
            });
        }
    };
    ScratchBlocks.Blocks.operator_strictequals = {
        init: function () {
            this.jsonInit({
                message0: '%1 ≡ %2',
                args0: [
                    {type: 'input_value', name: 'OPERAND1'},
                    {type: 'input_value', name: 'OPERAND2'}
                ],
                inputsInline: true,
                category: ScratchBlocks.Categories.operators,
                colour: operatorsColors.primary,
                colourSecondary: operatorsColors.secondary,
                colourTertiary: operatorsColors.tertiary,
                colourQuaternary: operatorsColors.quaternary,
                extensions: ['output_boolean']
            });
        }
    };
    ScratchBlocks.Blocks.motion_movegrids = {
        init: function () {
            this.jsonInit({
                message0: '移动 %1 格(40步)',
                args0: [
                    {type: 'input_value', name: 'GRIDS', check: 'Number'}
                ],
                inputsInline: true,
                category: ScratchBlocks.Categories.motion || 'motion',
                colour: motionColors.primary,
                colourSecondary: motionColors.secondary,
                colourTertiary: motionColors.tertiary,
                colourQuaternary: motionColors.quaternary,
                extensions: ['shape_statement']
            });
        }
    };
    ScratchBlocks.Blocks.sensing_deltatime = {
        init: function () {
            this.jsonInit({
                message0: '帧间隔（秒）',
                category: ScratchBlocks.Categories.sensing || 'sensing',
                colour: sensingColors.primary,
                colourSecondary: sensingColors.secondary,
                colourTertiary: sensingColors.tertiary,
                colourQuaternary: sensingColors.quaternary,
                extensions: ['output_number']
            });
        }
    };
    ScratchBlocks.Blocks.sensing_persecond = {
        init: function () {
            this.jsonInit({
                message0: '每秒 %1',
                args0: [
                    {type: 'input_value', name: 'VALUE', check: 'Number'}
                ],
                inputsInline: true,
                category: ScratchBlocks.Categories.sensing || 'sensing',
                colour: sensingColors.primary,
                colourSecondary: sensingColors.secondary,
                colourTertiary: sensingColors.tertiary,
                colourQuaternary: sensingColors.quaternary,
                extensions: ['output_number']
            });
        }
    };
    ScratchBlocks.Blocks.sensing_framerate = {
        init: function () {
            this.jsonInit({
                message0: '实际帧率',
                category: ScratchBlocks.Categories.sensing || 'sensing',
                colour: sensingColors.primary,
                colourSecondary: sensingColors.secondary,
                colourTertiary: sensingColors.tertiary,
                colourQuaternary: sensingColors.quaternary,
                extensions: ['output_number']
            });
        }
    };

    // SKY: R78 Gandi3 特殊形态兼容
    // 算术 / 比较 / 逻辑可变元数、operator_join 多段连接、control_if / control_if_else 多分支。
    // 这些特殊形态只在支持 Gandi 扩展的编辑器里原生存在；导出到其他编辑器时由 VM
    // gandi-compat.js 降级为标准 Scratch 积木树，并保留还原所需的 mutation 元数据。
    const GANDI_VARIADIC_MAX_ITEMS = 64;
    const GANDI_CONTROL_IF_MAX_ELIF = 64;
    const GANDI_ALIGN_RIGHT = typeof ScratchBlocks.ALIGN_RIGHT === 'number' ? ScratchBlocks.ALIGN_RIGHT : 1;

    const gandiMakePlusIcon = function (isRemove, color) {
        const stroke = color || '#59C059';
        const shape = isRemove ?
            '<line x1="12" y1="20" x2="28" y2="20"/>' :
            '<line x1="12" y1="20" x2="28" y2="20"/><line x1="20" y1="12" x2="20" y2="28"/>';
        const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 40 40">' +
            '<circle cx="20" cy="20" r="17" fill="#ffffff" stroke="rgba(0,0,0,0.18)" stroke-width="2"/>' +
            `<g stroke="${stroke}" stroke-width="3.2" stroke-linecap="round">${shape}</g>` +
            '</svg>';
        return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    };

    // Gandi3 的 FieldPlus：带点击回调的小图标字段。继承 FieldImage 以复用它的
    // SVG 创建、宽高计算与释放逻辑；点击时阻止事件冒泡，避免同时触发积木拖动。
    const GandiFieldPlus = function (onClick, tooltip, isRemove, color) {
        ScratchBlocks.FieldImage.call(
            this,
            gandiMakePlusIcon(!!isRemove, color),
            20,
            20,
            ''
        );
        this.gandiOnClick_ = onClick;
        this.gandiTooltipText_ = tooltip || '';
        this.gandiIsRemove_ = !!isRemove;
        this.gandiBindData_ = null;
        this.gandiMouseDown_ = null;
    };
    GandiFieldPlus.prototype = Object.create(ScratchBlocks.FieldImage.prototype);
    GandiFieldPlus.prototype.constructor = GandiFieldPlus;
    GandiFieldPlus.prototype.EDITABLE = false;
    GandiFieldPlus.prototype.setTooltip = function (newTip) {
        if (typeof newTip === 'string') {
            this.gandiTooltipText_ = newTip;
            if (this.imageElement_) {
                this.imageElement_.tooltip = newTip;
            }
        }
    };
    GandiFieldPlus.prototype.init = function () {
        const alreadyInitialized = !!this.fieldGroup_;
        ScratchBlocks.FieldImage.prototype.init.call(this);
        if (alreadyInitialized || !this.imageElement_) {
            return;
        }
        this.imageElement_.style.cursor = 'pointer';
        if (this.gandiTooltipText_) {
            this.imageElement_.tooltip = this.gandiTooltipText_;
        }
        if (typeof ScratchBlocks.bindEventWithChecks_ === 'function') {
            this.gandiBindData_ = ScratchBlocks.bindEventWithChecks_(
                this.imageElement_, 'mousedown', this, this.gandiHandleMouseDown_);
        } else {
            this.gandiMouseDown_ = e => this.gandiHandleMouseDown_(e);
            this.imageElement_.addEventListener('mousedown', this.gandiMouseDown_, false);
        }
    };
    GandiFieldPlus.prototype.gandiHandleMouseDown_ = function (e) {
        if (e) {
            if (e.stopPropagation) {
                e.stopPropagation();
            }
            if (e.preventDefault) {
                e.preventDefault();
            }
        }
        const block = this.sourceBlock_;
        if (!block || !block.workspace) {
            return;
        }
        if (block.isInFlyout || block.workspace.isFlyout ||
            (block.workspace.options && block.workspace.options.readOnly)) {
            return;
        }
        if (typeof block.isInsertionMarker === 'function' && block.isInsertionMarker()) {
            return;
        }
        if (typeof this.gandiOnClick_ === 'function') {
            this.gandiOnClick_.call(this, e);
        }
    };
    GandiFieldPlus.prototype.dispose = function () {
        if (this.gandiBindData_) {
            if (typeof ScratchBlocks.unbindEvent_ === 'function') {
                ScratchBlocks.unbindEvent_(this.gandiBindData_);
            }
            this.gandiBindData_ = null;
        }
        if (this.gandiMouseDown_ && this.imageElement_) {
            this.imageElement_.removeEventListener('mousedown', this.gandiMouseDown_, false);
            this.gandiMouseDown_ = null;
        }
        ScratchBlocks.FieldImage.prototype.dispose.call(this);
    };
    ScratchBlocks.FieldPlus = GandiFieldPlus;

    // SKY: R79 Gandi3 风格颜色选择器（预览 + 十六进制输入 + 吸管 / HSV 滑杆 / 预设 / 最近使用）
    installGandiColourPicker(ScratchBlocks);

    const gandiVariadicSeparator = function (message) {
        const parts = String(message || '%1 %2').split(/%\d+/);
        return (parts[1] || '').trim() || String(message || '').replace(/%\d+/g, '').trim();
    };
    const gandiControlIfParts = function () {
        const parts = String(ScratchBlocks.Msg.CONTROL_IF || 'if %1 then').split(/%\d+/);
        return [(parts[0] || '').trim(), (parts[1] || '').trim()];
    };
    const gandiControlElseLabel = function () {
        const elseText = String(ScratchBlocks.Msg.CONTROL_ELSE || 'else').trim();
        const ifText = gandiControlIfParts()[0];
        if (!ifText) {
            return elseText;
        }
        const sep = /[A-Za-z0-9]$/.test(elseText) && /^[A-Za-z0-9]/.test(ifText) ? ' ' : '';
        return elseText + sep + ifText;
    };
    const gandiJoinMessageParts = function () {
        const parts = String(ScratchBlocks.Msg.OPERATORS_JOIN || 'join %1 %2').split(/%\d+/);
        return [parts[0] || '', parts[1] || ' ', parts[2] || ''];
    };

    const gandiVariadicOperatorSpecs = {
        operator_arithmetic: {
            prefix: 'NUM',
            output: 'output_number',
            shadow: 'math_number',
            shadowField: 'NUM',
            shadowValue: '',
            ops: function () {
                return [['+', '+'], ['-', '-'], ['*', '*'], ['/', '/'], ['^', '^']];
            }
        },
        operator_compare: {
            prefix: 'OPERAND',
            output: 'output_boolean',
            shadow: 'text',
            shadowField: 'TEXT',
            shadowValue: '',
            ops: function () {
                return [['>', '>'], ['<', '<'], ['=', '='], ['≠', '≠'], ['≥', '≥'], ['≤', '≤'], ['≡', '≡']];
            }
        },
        operator_logic: {
            prefix: 'OPERAND',
            output: 'output_boolean',
            check: 'Boolean',
            ops: function () {
                return [
                    [gandiVariadicSeparator(ScratchBlocks.Msg.OPERATORS_AND), '&'],
                    [gandiVariadicSeparator(ScratchBlocks.Msg.OPERATORS_OR), '|']
                ];
            }
        }
    };

    const gandiVariadicOperatorMixin = {
        init: function () {
            const spec = gandiVariadicOperatorSpecs[this.type];
            this.jsonInit({
                category: ScratchBlocks.Categories.operators,
                extensions: ['colours_operators', spec.output]
            });
            this.itemCount_ = 2;
            this.appendVariadicSlot_(1);
            this.appendVariadicSlot_(2);
            this.appendVariadicTail_();
        },
        mutationToDom: function () {
            const container = document.createElement('mutation');
            container.setAttribute('items', this.itemCount_);
            return container;
        },
        domToMutation: function (xmlElement) {
            const items = parseInt(xmlElement.getAttribute('items'), 10);
            this.updateVariadicShape_(isNaN(items) ? 2 : items, false);
        },
        variadicMutationText_: function () {
            const dom = this.mutationToDom();
            return dom ? ScratchBlocks.Xml.domToText(dom) : '<mutation items="2"></mutation>';
        },
        appendVariadicSlot_: function (index, optWithShadow) {
            const spec = gandiVariadicOperatorSpecs[this.type];
            const input = this.appendValueInput(spec.prefix + index);
            if (spec.check) {
                input.setCheck(spec.check);
            }
            if (index > 1) {
                input.appendField(new ScratchBlocks.FieldDropdown(spec.ops()), 'OP' + (index - 1));
            }
            if (optWithShadow) {
                this.attachVariadicShadow_(input, spec);
            }
        },
        attachVariadicShadow_: function (input, spec) {
            if (!spec.shadow) {
                return;
            }
            let shadow;
            ScratchBlocks.Events.disable();
            try {
                shadow = this.workspace.newBlock(spec.shadow);
                shadow.setFieldValue(spec.shadowValue, spec.shadowField);
                shadow.setShadow(true);
                if (!this.isInsertionMarker()) {
                    shadow.initSvg();
                    shadow.render(false);
                }
            } finally {
                ScratchBlocks.Events.enable();
            }
            if (!ScratchBlocks.Events.getGroup()) {
                ScratchBlocks.Events.setGroup(true);
            }
            ScratchBlocks.Events.fire(new ScratchBlocks.Events.Create(shadow));
            shadow.outputConnection.connect(input.connection);
            input.connection.setShadowDom(ScratchBlocks.Xml.blockToDom(shadow));
        },
        appendVariadicTail_: function () {
            const tail = this.appendDummyInput('OP_TAIL');
            const iconColor = operatorsColors.primary;
            if (this.itemCount_ > 2) {
                tail.appendField(new GandiFieldPlus(function () {
                    this.sourceBlock_.removeVariadicItem_();
                }, '少一个', true, iconColor));
            }
            tail.appendField(new GandiFieldPlus(function () {
                this.sourceBlock_.addVariadicItem_();
            }, '再加一个', false, iconColor));
        },
        updateVariadicShape_: function (count, withShadows) {
            const spec = gandiVariadicOperatorSpecs[this.type];
            count = Math.max(2, Math.min(GANDI_VARIADIC_MAX_ITEMS, count));
            if (count === this.itemCount_) {
                return;
            }
            const wasRendered = this.rendered;
            if (this.getInput('OP_TAIL')) {
                this.removeInput('OP_TAIL');
            }
            for (let i = this.itemCount_ + 1; i <= count; i++) {
                this.appendVariadicSlot_(i, withShadows);
            }
            for (let j = this.itemCount_; j > count; j--) {
                const doomed = this.getInput(spec.prefix + j);
                if (doomed && doomed.connection) {
                    doomed.connection.setShadowDom(null);
                    const child = doomed.connection.targetBlock();
                    if (child && !child.isShadow()) {
                        child.unplug();
                        if (child.bumpNeighbours_) {
                            child.bumpNeighbours_();
                        }
                    }
                }
                this.removeInput(spec.prefix + j, true);
            }
            this.itemCount_ = count;
            this.appendVariadicTail_();
            if (wasRendered && !this.isInsertionMarker()) {
                this.initSvg();
                this.render();
            }
        },
        addVariadicItem_: function () {
            if (this.itemCount_ >= GANDI_VARIADIC_MAX_ITEMS) {
                return;
            }
            this.changeVariadicShape_(this.itemCount_ + 1, true);
        },
        removeVariadicItem_: function () {
            if (this.itemCount_ <= 2) {
                return;
            }
            this.changeVariadicShape_(this.itemCount_ - 1, false);
        },
        changeVariadicShape_: function (count, withShadows) {
            ScratchBlocks.Events.setGroup(true);
            try {
                const from = this.itemCount_;
                const oldMutation = this.variadicMutationText_();
                this.updateVariadicShape_(count, false);
                const newMutation = this.variadicMutationText_();
                ScratchBlocks.Events.fire(new ScratchBlocks.Events.BlockChange(
                    this, 'mutation', null, oldMutation, newMutation));
                if (count > from) {
                    this.publishNewVariadicSlots_(from + 1, count, withShadows);
                }
                if (this.rendered && this.bumpNeighbours_) {
                    this.bumpNeighbours_();
                }
            } finally {
                ScratchBlocks.Events.setGroup(false);
            }
        },
        publishNewVariadicSlots_: function (from, to, withShadows) {
            const spec = gandiVariadicOperatorSpecs[this.type];
            for (let i = from; i <= to; i++) {
                const input = this.getInput(spec.prefix + i);
                if (!input) {
                    continue;
                }
                if (withShadows) {
                    this.attachVariadicShadow_(input, spec);
                }
                const name = 'OP' + (i - 1);
                const field = this.getField(name);
                if (field) {
                    ScratchBlocks.Events.fire(new ScratchBlocks.Events.BlockChange(
                        this, 'field', name, null, field.getValue()));
                }
            }
            if (this.rendered && !this.isInsertionMarker()) {
                this.render();
            }
        }
    };
    ScratchBlocks.Blocks.operator_arithmetic = Object.assign({}, gandiVariadicOperatorMixin);
    ScratchBlocks.Blocks.operator_compare = Object.assign({}, gandiVariadicOperatorMixin);
    ScratchBlocks.Blocks.operator_logic = Object.assign({}, gandiVariadicOperatorMixin);

    const GANDI_JOIN_MAX_ITEMS = 64;
    ScratchBlocks.Blocks.operator_join = {
        init: function () {
            this.jsonInit({
                message0: ScratchBlocks.Msg.OPERATORS_JOIN,
                args0: [
                    {type: 'input_value', name: 'STRING1'},
                    {type: 'input_value', name: 'STRING2'}
                ],
                category: ScratchBlocks.Categories.operators,
                extensions: ['colours_operators', 'output_string']
            });
            this.itemCount_ = 2;
            this.appendJoinTail_();
        },
        mutationToDom: function () {
            const container = document.createElement('mutation');
            container.setAttribute('items', this.itemCount_);
            return container;
        },
        domToMutation: function (xmlElement) {
            const items = parseInt(xmlElement.getAttribute('items'), 10);
            this.updateJoinShape_(isNaN(items) ? 2 : items, false);
        },
        updateJoinShape_: function (count, withShadows) {
            count = Math.max(2, Math.min(GANDI_JOIN_MAX_ITEMS, count));
            if (count === this.itemCount_) {
                return;
            }
            const wasRendered = this.rendered;
            if (this.getInput('JOIN_TAIL')) {
                this.removeInput('JOIN_TAIL');
            }
            const separator = gandiJoinMessageParts()[1];
            for (let i = this.itemCount_ + 1; i <= count; i++) {
                const input = this.appendValueInput('STRING' + i);
                if (separator) {
                    input.appendField(separator);
                }
                if (withShadows) {
                    this.attachJoinShadow_(input);
                }
            }
            for (let j = this.itemCount_; j > count; j--) {
                const name = 'STRING' + j;
                const doomed = this.getInput(name);
                if (doomed && doomed.connection) {
                    doomed.connection.setShadowDom(null);
                    const child = doomed.connection.targetBlock();
                    if (child && !child.isShadow()) {
                        child.unplug();
                        if (child.bumpNeighbours_) {
                            child.bumpNeighbours_();
                        }
                    }
                }
                this.removeInput(name, true);
            }
            this.itemCount_ = count;
            this.appendJoinTail_();
            if (wasRendered && !this.isInsertionMarker()) {
                this.initSvg();
                this.render();
            }
        },
        attachJoinShadow_: function (input) {
            let shadow;
            ScratchBlocks.Events.disable();
            try {
                shadow = this.workspace.newBlock('text');
                shadow.setFieldValue('', 'TEXT');
                shadow.setShadow(true);
                if (!this.isInsertionMarker()) {
                    shadow.initSvg();
                    shadow.render(false);
                }
            } finally {
                ScratchBlocks.Events.enable();
            }
            if (!ScratchBlocks.Events.getGroup()) {
                ScratchBlocks.Events.setGroup(true);
            }
            ScratchBlocks.Events.fire(new ScratchBlocks.Events.Create(shadow));
            shadow.outputConnection.connect(input.connection);
            input.connection.setShadowDom(ScratchBlocks.Xml.blockToDom(shadow));
        },
        appendJoinTail_: function () {
            const suffix = gandiJoinMessageParts()[2];
            const tail = this.appendDummyInput('JOIN_TAIL');
            if (suffix) {
                tail.appendField(suffix);
            }
            const iconColor = operatorsColors.primary;
            if (this.itemCount_ > 2) {
                tail.appendField(new GandiFieldPlus(function () {
                    this.sourceBlock_.removeJoinItem_();
                }, '少连一段', true, iconColor));
            }
            tail.appendField(new GandiFieldPlus(function () {
                this.sourceBlock_.addJoinItem_();
            }, '再连一段', false, iconColor));
        },
        addJoinItem_: function () {
            if (this.itemCount_ >= GANDI_JOIN_MAX_ITEMS) {
                return;
            }
            ScratchBlocks.Events.setGroup(true);
            try {
                const oldMutation = ScratchBlocks.Xml.domToText(this.mutationToDom());
                this.updateJoinShape_(this.itemCount_ + 1, true);
                const newMutation = ScratchBlocks.Xml.domToText(this.mutationToDom());
                ScratchBlocks.Events.fire(new ScratchBlocks.Events.BlockChange(
                    this, 'mutation', null, oldMutation, newMutation));
                if (this.rendered && this.bumpNeighbours_) {
                    this.bumpNeighbours_();
                }
            } finally {
                ScratchBlocks.Events.setGroup(false);
            }
        },
        removeJoinItem_: function () {
            if (this.itemCount_ <= 2) {
                return;
            }
            ScratchBlocks.Events.setGroup(true);
            try {
                const oldMutation = ScratchBlocks.Xml.domToText(this.mutationToDom());
                this.updateJoinShape_(this.itemCount_ - 1, false);
                const newMutation = ScratchBlocks.Xml.domToText(this.mutationToDom());
                ScratchBlocks.Events.fire(new ScratchBlocks.Events.BlockChange(
                    this, 'mutation', null, oldMutation, newMutation));
            } finally {
                ScratchBlocks.Events.setGroup(false);
            }
        }
    };

    ScratchBlocks.Blocks.CONTROL_IF_MAX_ELIF = GANDI_CONTROL_IF_MAX_ELIF;
    ScratchBlocks.Blocks.CONTROL_IF_TAIL = 'IF_TAIL';
    ScratchBlocks.Blocks.CONTROL_IF_ELSE_LABEL = 'ELSE_LABEL';
    const gandiControlIfConditionName = function (index) {
        return index <= 1 ? 'CONDITION' : 'CONDITION' + index;
    };
    const gandiControlIfBranchName = function (index) {
        return index <= 1 ? 'SUBSTACK' : 'SUBSTACK' + (index + 1);
    };
    const gandiControlIfThenName = function (index) {
        return 'IF_THEN' + index;
    };

    const gandiControlIfMixin = {
        init: function () {
            this.jsonInit({
                type: this.type,
                message0: ScratchBlocks.Msg.CONTROL_IF,
                message1: '%1',
                args0: [
                    {
                        type: 'input_value',
                        name: 'CONDITION',
                        check: 'Boolean'
                    }
                ],
                args1: [
                    {
                        type: 'input_statement',
                        name: 'SUBSTACK'
                    }
                ],
                category: ScratchBlocks.Categories.control,
                extensions: ['colours_control', 'shape_statement']
            });
            this.elifCount_ = 0;
            if (this.type === 'control_if_else') {
                this.appendElseRow_();
            }
            this.appendIfTail_();
        },
        appendElseRow_: function () {
            this.appendDummyInput(ScratchBlocks.Blocks.CONTROL_IF_ELSE_LABEL)
                .appendField(ScratchBlocks.Msg.CONTROL_ELSE);
            this.appendStatementInput('SUBSTACK2');
        },
        mutationToDom: function () {
            const hasElse = !!this.getInput('SUBSTACK2');
            if (!this.elifCount_ && hasElse === (this.type === 'control_if_else')) {
                return null;
            }
            const container = document.createElement('mutation');
            container.setAttribute('elif', this.elifCount_);
            container.setAttribute('else', String(hasElse));
            if (this.type === 'control_if') {
                container.setAttribute('base', 'control_if');
            }
            return container;
        },
        domToMutation: function (xmlElement) {
            const elif = parseInt(xmlElement.getAttribute('elif'), 10) || 0;
            const hasElse = xmlElement.hasAttribute('else') ?
                xmlElement.getAttribute('else') === 'true' :
                elif > 0 || this.type === 'control_if_else';
            this.updateIfShape_(elif + 1, hasElse);
        },
        ifMutationText_: function () {
            const dom = this.mutationToDom();
            return dom ? ScratchBlocks.Xml.domToText(dom) : '<mutation elif="0"></mutation>';
        },
        updateIfShape_: function (count, wantElse) {
            count = Math.max(1, Math.min(GANDI_CONTROL_IF_MAX_ELIF + 1, count));
            wantElse = wantElse === undefined ?
                count > 1 || this.type === 'control_if_else' : wantElse;
            const current = this.elifCount_ + 1;
            if (count === current && wantElse === !!this.getInput('SUBSTACK2')) {
                return;
            }
            const wasRendered = this.rendered;
            if (this.getInput(ScratchBlocks.Blocks.CONTROL_IF_TAIL)) {
                this.removeInput(ScratchBlocks.Blocks.CONTROL_IF_TAIL);
            }
            if (wantElse && !this.getInput(ScratchBlocks.Blocks.CONTROL_IF_ELSE_LABEL)) {
                this.appendElseRow_();
            }
            const elseLabel = this.getInput(ScratchBlocks.Blocks.CONTROL_IF_ELSE_LABEL) ?
                ScratchBlocks.Blocks.CONTROL_IF_ELSE_LABEL : null;
            const thenText = gandiControlIfParts()[1];
            for (let i = current + 1; i <= count; i++) {
                const names = [gandiControlIfConditionName(i)];
                this.appendValueInput(names[0]).setCheck('Boolean')
                    .appendField(gandiControlElseLabel());
                names.push(gandiControlIfThenName(i));
                const thenRow = this.appendDummyInput(names[1]);
                if (thenText) {
                    thenRow.appendField(thenText);
                }
                const iconColor = controlColors.primary;
                thenRow.appendField(new GandiFieldPlus(function () {
                    const block = this.sourceBlock_;
                    block.removeIfBranchAt_(block.ifRowOfField_(this));
                }, '删除这一条否则如果', true, iconColor));
                names.push(gandiControlIfBranchName(i));
                this.appendStatementInput(names[names.length - 1]);
                if (elseLabel) {
                    for (let k = 0; k < names.length; k++) {
                        this.moveInputBefore(names[k], elseLabel);
                    }
                }
            }
            for (let j = current; j > count; j--) {
                this.removeIfBranchRow_(j);
            }
            if (!wantElse && elseLabel) {
                this.removeIfInputs_(['SUBSTACK2', ScratchBlocks.Blocks.CONTROL_IF_ELSE_LABEL]);
            }
            this.elifCount_ = count - 1;
            this.appendIfTail_();
            if (wasRendered && !this.isInsertionMarker()) {
                this.initSvg();
                this.render();
            }
        },
        removeIfBranchRow_: function (index) {
            this.removeIfInputs_([
                gandiControlIfBranchName(index),
                gandiControlIfThenName(index),
                gandiControlIfConditionName(index)
            ]);
        },
        removeIfInputs_: function (names) {
            for (let i = 0; i < names.length; i++) {
                const doomed = this.getInput(names[i]);
                if (!doomed) {
                    continue;
                }
                if (doomed.connection) {
                    doomed.connection.setShadowDom(null);
                    const child = doomed.connection.targetBlock();
                    if (child && !child.isShadow()) {
                        child.unplug();
                        if (child.bumpNeighbours_) {
                            child.bumpNeighbours_();
                        }
                    }
                }
                this.removeInput(names[i], true);
            }
        },
        appendIfTail_: function () {
            const tail = this.appendDummyInput(ScratchBlocks.Blocks.CONTROL_IF_TAIL);
            tail.setAlign(GANDI_ALIGN_RIGHT);
            const iconColor = controlColors.primary;
            if (this.elifCount_ > 0 || this.getInput('SUBSTACK2')) {
                tail.appendField(new GandiFieldPlus(function () {
                    this.sourceBlock_.removeIfBranch_();
                }, '少一条否则如果', true, iconColor));
            }
            tail.appendField(new GandiFieldPlus(function () {
                this.sourceBlock_.addIfBranch_();
            }, '再加一条否则如果', false, iconColor));
        },
        addIfBranch_: function () {
            if (this.elifCount_ >= GANDI_CONTROL_IF_MAX_ELIF) {
                return;
            }
            this.changeIfShape_(this.elifCount_ + (this.getInput('SUBSTACK2') ? 2 : 1), true);
        },
        removeIfBranch_: function () {
            if (this.elifCount_ > 0) {
                this.changeIfShape_(this.elifCount_, true);
            } else if (this.getInput('SUBSTACK2')) {
                this.changeIfShape_(1, false);
            }
        },
        ifRowOfField_: function (field) {
            for (let i = 2; i <= this.elifCount_ + 1; i++) {
                const row = this.getInput(gandiControlIfThenName(i));
                if (row && row.fieldRow.indexOf(field) >= 0) {
                    return i;
                }
            }
            return 0;
        },
        removeIfBranchAt_: function (index) {
            const count = this.elifCount_ + 1;
            if (index < 2 || index > count) {
                return;
            }
            const block = this;
            const childAt = function (name) {
                const input = block.getInput(name);
                return input && input.connection ? input.connection.targetBlock() : null;
            };
            const ownGroup = !ScratchBlocks.Events.getGroup();
            if (ownGroup) {
                ScratchBlocks.Events.setGroup(true);
            }
            try {
                const oldMutation = this.ifMutationText_();
                [gandiControlIfConditionName(index), gandiControlIfBranchName(index)].forEach(function (name) {
                    const child = childAt(name);
                    if (child && !child.isShadow()) {
                        child.unplug();
                        if (child.bumpNeighbours_) {
                            child.bumpNeighbours_();
                        }
                    }
                });
                for (let j = index + 1; j <= count; j++) {
                    const pairs = [
                        [gandiControlIfConditionName(j), gandiControlIfConditionName(j - 1)],
                        [gandiControlIfBranchName(j), gandiControlIfBranchName(j - 1)]
                    ];
                    for (let p = 0; p < pairs.length; p++) {
                        const moving = childAt(pairs[p][0]);
                        if (!moving || moving.isShadow()) {
                            continue;
                        }
                        moving.unplug();
                        const into = this.getInput(pairs[p][1]).connection;
                        into.connect(moving.outputConnection || moving.previousConnection);
                    }
                }
                this.updateIfShape_(count - 1, true);
                ScratchBlocks.Events.fire(new ScratchBlocks.Events.BlockChange(
                    this, 'mutation', null, oldMutation, this.ifMutationText_()));
            } finally {
                if (ownGroup) {
                    ScratchBlocks.Events.setGroup(false);
                }
            }
        },
        changeIfShape_: function (count, wantElse) {
            ScratchBlocks.Events.setGroup(true);
            try {
                const oldMutation = this.ifMutationText_();
                this.updateIfShape_(count, wantElse);
                const newMutation = this.ifMutationText_();
                ScratchBlocks.Events.fire(new ScratchBlocks.Events.BlockChange(
                    this, 'mutation', null, oldMutation, newMutation));
                if (this.rendered && this.bumpNeighbours_) {
                    this.bumpNeighbours_();
                }
            } finally {
                ScratchBlocks.Events.setGroup(false);
            }
        },
        customContextMenu: function (options) {
            if (this.isInFlyout || this.isShadow() || this.isCollapsed() ||
                !this.isEditable() || this.locked ||
                (this.workspace && this.workspace.options && this.workspace.options.readOnly)) {
                return;
            }
            const block = this;
            const hasElse = !!this.getInput('SUBSTACK2');
            const parts = gandiControlIfParts();
            const elseText = String(ScratchBlocks.Msg.CONTROL_ELSE || 'else').trim();
            const ifThen = [parts[0], parts[1]].filter(Boolean);
            if (!hasElse) {
                options.push({
                    enabled: true,
                    text: ifThen.concat([elseText]).join(' '),
                    group: 'variant',
                    callback: function () {
                        block.changeIfShape_(block.elifCount_ + 1, true);
                    }
                });
            } else if (!this.elifCount_) {
                options.push({
                    enabled: true,
                    text: ifThen.join(' '),
                    group: 'variant',
                    callback: function () {
                        block.changeIfShape_(1, false);
                    }
                });
            }
        }
    };
    ScratchBlocks.Blocks.control_if = Object.assign({}, gandiControlIfMixin);
    ScratchBlocks.Blocks.control_if_else = Object.assign({}, gandiControlIfMixin);

    ScratchBlocks.Blocks.looks_costume.init = function () {
        const json = jsonForMenuBlock('COSTUME', costumesMenu, looksColors, []);
        this.jsonInit(json);
    };

    ScratchBlocks.Blocks.looks_backdrops.init = function () {
        const json = jsonForMenuBlock('BACKDROP', backdropsMenu, looksColors, []);
        this.jsonInit(json);
    };

    ScratchBlocks.Blocks.event_whenbackdropswitchesto.init = function () {
        const json = jsonForHatBlockMenu(
            ScratchBlocks.Msg.EVENT_WHENBACKDROPSWITCHESTO,
            'BACKDROP', backdropNamesMenu, eventColors, []);
        this.jsonInit(json);
    };

    ScratchBlocks.Blocks.motion_pointtowards_menu.init = function () {
        const random = ScratchBlocks.ScratchMsgs.translate('MOTION_POINTTOWARDS_RANDOM', 'random direction');
        const mouse = ScratchBlocks.ScratchMsgs.translate('MOTION_POINTTOWARDS_POINTER', 'mouse-pointer');
        const json = jsonForMenuBlock('TOWARDS', spriteMenu, motionColors, [
            [mouse, '_mouse_'],
            [random, '_random_']
        ]);
        this.jsonInit(json);
    };

    ScratchBlocks.Blocks.motion_goto_menu.init = function () {
        const random = ScratchBlocks.ScratchMsgs.translate('MOTION_GOTO_RANDOM', 'random position');
        const mouse = ScratchBlocks.ScratchMsgs.translate('MOTION_GOTO_POINTER', 'mouse-pointer');
        const json = jsonForMenuBlock('TO', spriteMenu, motionColors, [
            [random, '_random_'],
            [mouse, '_mouse_']
        ]);
        this.jsonInit(json);
    };

    ScratchBlocks.Blocks.motion_glideto_menu.init = function () {
        const random = ScratchBlocks.ScratchMsgs.translate('MOTION_GLIDETO_RANDOM', 'random position');
        const mouse = ScratchBlocks.ScratchMsgs.translate('MOTION_GLIDETO_POINTER', 'mouse-pointer');
        const json = jsonForMenuBlock('TO', spriteMenu, motionColors, [
            [random, '_random_'],
            [mouse, '_mouse_']
        ]);
        this.jsonInit(json);
    };

    ScratchBlocks.Blocks.sensing_of_object_menu.init = function () {
        const stage = ScratchBlocks.ScratchMsgs.translate('SENSING_OF_STAGE', 'Stage');
        const json = jsonForMenuBlock('OBJECT', spriteMenu, sensingColors, [
            [stage, '_stage_']
        ]);
        this.jsonInit(json);
    };

    ScratchBlocks.Blocks.sensing_of.init = function () {
        const blockId = this.id;
        const blockType = this.type;

        // Get the sensing_of block from vm.
        let defaultSensingOfBlock;
        const blocks = vm.runtime.flyoutBlocks._blocks;
        Object.keys(blocks).forEach(id => {
            const block = blocks[id];
            if (id === blockType || (block && block.opcode === blockType)) {
                defaultSensingOfBlock = block;
            }
        });

        // Function that fills in menu for the first input in the sensing block.
        // Called every time it opens since it depends on the values in the other block input.
        const menuFn = function () {
            const stageOptions = [
                [ScratchBlocks.Msg.SENSING_OF_BACKDROPNUMBER, 'backdrop #'],
                [ScratchBlocks.Msg.SENSING_OF_BACKDROPNAME, 'backdrop name'],
                [ScratchBlocks.Msg.SENSING_OF_VOLUME, 'volume']
            ];
            const spriteOptions = [
                [ScratchBlocks.Msg.SENSING_OF_XPOSITION, 'x position'],
                [ScratchBlocks.Msg.SENSING_OF_YPOSITION, 'y position'],
                [ScratchBlocks.Msg.SENSING_OF_DIRECTION, 'direction'],
                [ScratchBlocks.Msg.SENSING_OF_COSTUMENUMBER, 'costume #'],
                [ScratchBlocks.Msg.SENSING_OF_COSTUMENAME, 'costume name'],
                [ScratchBlocks.Msg.SENSING_OF_SIZE, 'size'],
                [ScratchBlocks.Msg.SENSING_OF_VOLUME, 'volume']
            ];
            if (vm.editingTarget) {
                let lookupBlocks = vm.editingTarget.blocks;
                let sensingOfBlock = lookupBlocks.getBlock(blockId);

                // The block doesn't exist, but should be in the flyout. Look there.
                if (!sensingOfBlock) {
                    sensingOfBlock = vm.runtime.flyoutBlocks.getBlock(blockId) || defaultSensingOfBlock;
                    // If we still don't have a block, just return an empty list . This happens during
                    // scratch blocks construction.
                    if (!sensingOfBlock) {
                        return [['', '']];
                    }
                    // The block was in the flyout so look up future block info there.
                    lookupBlocks = vm.runtime.flyoutBlocks;
                }
                const sort = function (options) {
                    options.sort(ScratchBlocks.scratchBlocksUtils.compareStrings);
                };
                // Get all the stage variables (no lists) so we can add them to menu when the stage is selected.
                const stageVariableOptions = vm.runtime.getTargetForStage().getAllVariableNamesInScopeByType('');
                sort(stageVariableOptions);
                const stageVariableMenuItems = stageVariableOptions.map(variable => [variable, variable]);
                if (sensingOfBlock.inputs.OBJECT.shadow !== sensingOfBlock.inputs.OBJECT.block) {
                    // There's a block dropped on top of the menu. It'd be nice to evaluate it and
                    // return the correct list, but that is tricky. Scratch2 just returns stage options
                    // so just do that here too.
                    return stageOptions.concat(stageVariableMenuItems);
                }
                const menuBlock = lookupBlocks.getBlock(sensingOfBlock.inputs.OBJECT.shadow);
                const selectedItem = menuBlock.fields.OBJECT.value;
                if (selectedItem === '_stage_') {
                    return stageOptions.concat(stageVariableMenuItems);
                }
                // Get all the local variables (no lists) and add them to the menu.
                const target = vm.runtime.getSpriteTargetByName(selectedItem);
                let spriteVariableOptions = [];
                // The target should exist, but there are ways for it not to (e.g. #4203).
                if (target) {
                    spriteVariableOptions = target.getAllVariableNamesInScopeByType('', true);
                    sort(spriteVariableOptions);
                }
                const spriteVariableMenuItems = spriteVariableOptions.map(variable => [variable, variable]);
                return spriteOptions.concat(spriteVariableMenuItems);
            }
            return [['', '']];
        };

        const json = jsonForSensingMenus(menuFn);
        this.jsonInit(json);
    };

    ScratchBlocks.Blocks.sensing_distancetomenu.init = function () {
        const mouse = ScratchBlocks.ScratchMsgs.translate('SENSING_DISTANCETO_POINTER', 'mouse-pointer');
        const json = jsonForMenuBlock('DISTANCETOMENU', spriteMenu, sensingColors, [
            [mouse, '_mouse_']
        ]);
        this.jsonInit(json);
    };

    ScratchBlocks.Blocks.sensing_touchingobjectmenu.init = function () {
        const mouse = ScratchBlocks.ScratchMsgs.translate('SENSING_TOUCHINGOBJECT_POINTER', 'mouse-pointer');
        const edge = ScratchBlocks.ScratchMsgs.translate('SENSING_TOUCHINGOBJECT_EDGE', 'edge');
        const json = jsonForMenuBlock('TOUCHINGOBJECTMENU', spriteMenu, sensingColors, [
            [mouse, '_mouse_'],
            [edge, '_edge_']
        ]);
        this.jsonInit(json);
    };

    ScratchBlocks.Blocks.control_create_clone_of_menu.init = function () {
        const json = jsonForMenuBlock('CLONE_OPTION', cloneMenu, controlColors, []);
        this.jsonInit(json);
    };

    ScratchBlocks.VerticalFlyout.getCheckboxState = function (blockId) {
        const monitoredBlock = vm.runtime.monitorBlocks._blocks[blockId];
        return monitoredBlock ? monitoredBlock.isMonitored : false;
    };

    ScratchBlocks.FlyoutExtensionCategoryHeader.getExtensionState = function (extensionId) {
        if (vm.getPeripheralIsConnected(extensionId)) {
            return ScratchBlocks.StatusButtonState.READY;
        }
        return ScratchBlocks.StatusButtonState.NOT_READY;
    };

    ScratchBlocks.FieldNote.playNote_ = function (noteNum, extensionId) {
        vm.runtime.emit('PLAY_NOTE', noteNum, extensionId);
    };

    // Use a collator's compare instead of localeCompare which internally
    // creates a collator. Using this is a lot faster in browsers that create a
    // collator for every localeCompare call.
    const collator = new Intl.Collator([], {
        sensitivity: 'base',
        numeric: true
    });
    ScratchBlocks.scratchBlocksUtils.compareStrings = function (str1, str2) {
        return collator.compare(str1, str2);
    };

    // Blocks wants to know if 3D CSS transforms are supported. The cross
    // section of browsers Scratch supports and browsers that support 3D CSS
    // transforms will make the return always true.
    //
    // Shortcutting to true lets us skip an expensive style recalculation when
    // first loading the Scratch editor.
    ScratchBlocks.utils.is3dSupported = function () {
        return true;
    };

    // R138: Gandi advanced comments (Markdown rich text + embedded gandi-dsl blocks).
    installGandiComments(ScratchBlocks, vm);

    return ScratchBlocks;
}
