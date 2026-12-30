/* eslint-disable quote-props */
// 下拉值的中文键（如 '左右翻转'）统一加引号，保持表格对齐、便于逐行比对。

/**
 * ObcEditor / OpenWarp（.ocb，ocbFormatVersion 2）积木映射表。
 *
 * OCB 有自己的积木命名（event_when_run / motion_add_x / r3d_cube …），
 * 与 Scratch 的 opcode 体系并不通用，因此导入时必须做一次显式翻译。
 * 本表只收录「语义可以无损或可预期地落到 Scratch 3」的部分；
 * 3D、联机、MIDI、文件、命令行等 OCB 专属能力由 adapter 降级成注释，
 * 以免生成一堆一运行就报错的未知积木。
 *
 * 字段说明：
 *   opcode   目标 Scratch opcode
 *   inputs   OCB 输入名 -> Scratch 输入名
 *   menus    OCB 菜单名 -> 影子积木（Scratch 的下拉输入）
 *   fields   OCB 菜单名 -> Scratch 字段名（下拉被存成字段的情形）
 *   substacks OCB 子栈名 -> Scratch 子栈输入名
 *   variadic 变参运算（A..E）折叠成左结合二元运算
 */

// Scratch 下拉菜单对应的影子积木
const MENU_BLOCKS = {
    costume: {opcode: 'looks_costume', field: 'COSTUME'},
    backdrop: {opcode: 'looks_backdrops', field: 'BACKDROP'},
    sound: {opcode: 'sound_sounds_menu', field: 'SOUND_MENU'},
    goto: {opcode: 'motion_goto_menu', field: 'TO'},
    glide: {opcode: 'motion_glideto_menu', field: 'TO'},
    towards: {opcode: 'motion_pointtowards_menu', field: 'TOWARDS'},
    clone: {opcode: 'control_create_clone_of_menu', field: 'CLONE_OPTION'},
    key: {opcode: 'sensing_keyoptions', field: 'KEY_OPTION'},
    touching: {opcode: 'sensing_touchingobjectmenu', field: 'TOUCHINGOBJECTMENU'},
    distance: {opcode: 'sensing_distancetomenu', field: 'DISTANCETOMENU'},
    ofObject: {opcode: 'sensing_of_object_menu', field: 'OBJECT'},
    effect: {opcode: 'looks_effectsmenu', field: 'EFFECT'},
    soundEffect: {opcode: 'sound_effectsmenu', field: 'EFFECT'}
};

// 下拉值需要换语言/换编码的场合
const VALUE_TRANSLATORS = {
    rotationStyle: {
        '左右翻转': 'left-right',
        '不可旋转': 'don\'t rotate',
        '任意旋转': 'all around'
    },
    numberName: {
        '编号': 'number',
        '名称': 'name',
        'number': 'number',
        'name': 'name'
    },
    currentTime: {
        '年': 'YEAR',
        '月': 'MONTH',
        '日': 'DATE',
        '星期': 'DAYOFWEEK',
        '时': 'HOUR',
        '分': 'MINUTE',
        '秒': 'SECOND'
    },
    key: {
        '空格': 'space',
        '上箭头': 'up arrow',
        '下箭头': 'down arrow',
        '左箭头': 'left arrow',
        '右箭头': 'right arrow',
        '回车': 'enter',
        '任意': 'any'
    },
    frontBack: {
        '前面': 'front',
        '后面': 'back',
        'front': 'front',
        'back': 'back'
    },
    forwardBackward: {
        '前进': 'forward',
        '后退': 'backward',
        'forward': 'forward',
        'backward': 'backward'
    },
    dragMode: {
        '可拖动': 'draggable',
        '不可拖动': 'not draggable',
        'draggable': 'draggable',
        'not draggable': 'not draggable'
    },
    greaterThan: {
        '计时器': 'TIMER',
        '响度': 'LOUDNESS',
        'timer': 'TIMER',
        'loudness': 'LOUDNESS'
    },
    mathop: {
        '绝对值': 'abs',
        '向下取整': 'floor',
        '向上取整': 'ceiling',
        '平方根': 'sqrt',
        '正弦': 'sin',
        '余弦': 'cos',
        '正切': 'tan',
        '反正弦': 'asin',
        '反余弦': 'acos',
        '反正切': 'atan',
        '自然对数': 'ln',
        '以10为底的对数': 'log',
        'e 的幂': 'e ^',
        '10 的幂': '10 ^'
    }
};

const BINARY_TARGETS = {
    operator_add: ['NUM1', 'NUM2'],
    operator_subtract: ['NUM1', 'NUM2'],
    operator_multiply: ['NUM1', 'NUM2'],
    operator_divide: ['NUM1', 'NUM2'],
    operator_and: ['OPERAND1', 'OPERAND2'],
    operator_or: ['OPERAND1', 'OPERAND2'],
    operator_join: ['STRING1', 'STRING2']
};

const OPCODE_MAP = {
    /* ---------------- 事件 ---------------- */
    event_when_run: {opcode: 'event_whenflagclicked'},
    event_whenkeypressed: {opcode: 'event_whenkeypressed', fields: {KEY_OPTION: 'KEY_OPTION'}},
    event_whenthisspriteclicked: {opcode: 'event_whenthisspriteclicked'},
    event_whenbackdropswitchesto: {opcode: 'event_whenbackdropswitchesto', fields: {BACKDROP: 'BACKDROP'}},
    event_whengreaterthan: {
        opcode: 'event_whengreaterthan',
        inputs: {VALUE: 'VALUE'},
        fields: {WHENGREATERTHAN: 'WHEN_GREATER_THAN'},
        translate: {WHENGREATERTHAN: 'greaterThan'}
    },
    event_whenbroadcastreceived: {
        opcode: 'event_whenbroadcastreceived',
        broadcast: {menu: 'BROADCAST_OPTION', field: 'BROADCAST_OPTION'}
    },
    event_broadcast: {
        opcode: 'event_broadcast',
        broadcast: {input: 'BROADCAST_INPUT'}
    },
    event_broadcastandwait: {
        opcode: 'event_broadcastandwait',
        broadcast: {input: 'BROADCAST_INPUT'}
    },

    /* ---------------- 控制 ---------------- */
    control_forever: {opcode: 'control_forever', substacks: {SUB: 'SUBSTACK'}},
    control_repeat: {
        opcode: 'control_repeat',
        inputs: {TIMES: 'TIMES'},
        substacks: {SUB: 'SUBSTACK'}
    },
    control_repeat_until: {
        opcode: 'control_repeat_until',
        inputs: {COND: 'CONDITION'},
        substacks: {SUB: 'SUBSTACK'}
    },
    control_if: {
        opcode: 'control_if',
        inputs: {COND: 'CONDITION'},
        substacks: {SUB: 'SUBSTACK'}
    },
    control_if_else: {
        opcode: 'control_if_else',
        inputs: {COND: 'CONDITION'},
        substacks: {SUB: 'SUBSTACK', SUB2: 'SUBSTACK2'}
    },
    control_wait: {opcode: 'control_wait', inputs: {SEC: 'DURATION'}},
    control_wait_until: {opcode: 'control_wait_until', inputs: {COND: 'CONDITION'}},
    control_stop: {opcode: 'control_stop', stopOption: 'all'},
    control_create_clone_of: {
        opcode: 'control_create_clone_of',
        menus: {CLONE_OPTION: Object.assign({input: 'CLONE_OPTION'}, MENU_BLOCKS.clone)}
    },
    control_delete_this_clone: {opcode: 'control_delete_this_clone'},
    control_start_as_clone: {opcode: 'control_start_as_clone'},

    /* ---------------- 运动 ---------------- */
    motion_movesteps: {opcode: 'motion_movesteps', inputs: {STEPS: 'STEPS'}},
    motion_turn_right: {opcode: 'motion_turnright', inputs: {DEG: 'DEGREES'}},
    motion_turn_left: {opcode: 'motion_turnleft', inputs: {DEG: 'DEGREES'}},
    motion_set_rotation: {opcode: 'motion_pointindirection', inputs: {DEG: 'DIRECTION'}},
    motion_change_rotation: {opcode: 'motion_turnright', inputs: {DEG: 'DEGREES'}},
    motion_pointindirection: {opcode: 'motion_pointindirection', inputs: {DIRECTION: 'DIRECTION'}},
    motion_set_xy: {opcode: 'motion_gotoxy', inputs: {X: 'X', Y: 'Y'}},
    motion_set_x: {opcode: 'motion_setx', inputs: {VALUE: 'X'}},
    motion_set_y: {opcode: 'motion_sety', inputs: {VALUE: 'Y'}},
    motion_add_x: {opcode: 'motion_changexby', inputs: {VALUE: 'DX'}},
    motion_add_y: {opcode: 'motion_changeyby', inputs: {VALUE: 'DY'}},
    motion_change_x: {opcode: 'motion_changexby', inputs: {DX: 'DX'}},
    motion_change_y: {opcode: 'motion_changeyby', inputs: {DY: 'DY'}},
    motion_x: {opcode: 'motion_xposition'},
    motion_y: {opcode: 'motion_yposition'},
    motion_rotation: {opcode: 'motion_direction'},
    motion_goto: {
        opcode: 'motion_goto',
        menus: {TO: Object.assign({input: 'TO'}, MENU_BLOCKS.goto)}
    },
    motion_glideto: {
        opcode: 'motion_glideto',
        inputs: {SECS: 'SECS'},
        menus: {TO: Object.assign({input: 'TO'}, MENU_BLOCKS.glide)}
    },
    motion_glidesecstoxy: {
        opcode: 'motion_glidesecstoxy',
        inputs: {SECS: 'SECS', X: 'X', Y: 'Y'}
    },
    motion_pointtowards: {
        opcode: 'motion_pointtowards',
        menus: {TOWARDS: Object.assign({input: 'TOWARDS'}, MENU_BLOCKS.towards)}
    },
    motion_ifonedgebounce: {opcode: 'motion_ifonedgebounce'},
    motion_setrotationstyle: {
        opcode: 'motion_setrotationstyle',
        fields: {STYLE: 'STYLE'},
        translate: {STYLE: 'rotationStyle'}
    },
    // 3D 专属：OCB 把 z / 俯仰 / 翻滚塞进「运动」，SKYEditor 统一收到 sky3d 扩展里，
    // 这样它们只在 3D 项目出现（runtime._isCategoryVisible 按 requires:'3d' 门控）。
    motion_z: {opcode: 'sky3d_getZ'},
    motion_set_z: {opcode: 'sky3d_setZ', inputs: {VALUE: 'Z'}},
    motion_add_z: {opcode: 'sky3d_changeZ', inputs: {VALUE: 'DZ'}},
    motion_set_xyz: {opcode: 'sky3d_setPosition', inputs: {X: 'X', Y: 'Y', Z: 'Z'}},
    motion_pitch: {opcode: 'sky3d_getPitch'},
    motion_set_pitch: {opcode: 'sky3d_setPitch', inputs: {DEG: 'VALUE'}},
    motion_change_pitch: {opcode: 'sky3d_changePitch', inputs: {DEG: 'VALUE'}},
    motion_roll: {opcode: 'sky3d_getRoll'},
    motion_set_roll: {opcode: 'sky3d_setRoll', inputs: {DEG: 'VALUE'}},
    motion_change_roll: {opcode: 'sky3d_changeRoll', inputs: {DEG: 'VALUE'}},

    /* ---------------- OE 兼容（音频 / 广播表 / 条件帽） ---------------- */
    audio_play: {opcode: 'oecompat_audioPlay', inputs: {SEC: 'SEC', ADDR: 'ADDR'}},
    audio_pause_all: {opcode: 'oecompat_audioPauseAll'},
    audio_resume_all: {opcode: 'oecompat_audioResumeAll'},
    audio_stop_all: {opcode: 'oecompat_audioStopAll'},
    event_broadcast_add: {opcode: 'oecompat_broadcastAdd', inputs: {NAME: 'NAME'}},
    event_broadcast_remove: {opcode: 'oecompat_broadcastRemove', inputs: {BROADCAST_OPTION: 'NAME'}},
    event_broadcast_names: {opcode: 'oecompat_broadcastNames', inputs: {SEP: 'SEP'}},
    event_broadcast_count: {opcode: 'oecompat_broadcastCount'},
    event_whencondition: {opcode: 'oecompat_whenCondition', inputs: {COND: 'CONDITION'}},

    /* ---------------- 外观 ---------------- */
    looks_show: {opcode: 'looks_show'},
    looks_hide: {opcode: 'looks_hide'},
    looks_say: {opcode: 'looks_say', inputs: {MESSAGE: 'MESSAGE'}},
    looks_sayforsecs: {opcode: 'looks_sayforsecs', inputs: {MESSAGE: 'MESSAGE', SECS: 'SECS'}},
    looks_think: {opcode: 'looks_think', inputs: {MESSAGE: 'MESSAGE'}},
    looks_thinkforsecs: {opcode: 'looks_thinkforsecs', inputs: {MESSAGE: 'MESSAGE', SECS: 'SECS'}},
    looks_switch_costume: {
        opcode: 'looks_switchcostumeto',
        menus: {COSTUME: Object.assign({input: 'COSTUME'}, MENU_BLOCKS.costume)}
    },
    looks_nextcostume: {opcode: 'looks_nextcostume'},
    looks_switchbackdropto: {
        opcode: 'looks_switchbackdropto',
        menus: {BACKDROP: Object.assign({input: 'BACKDROP'}, MENU_BLOCKS.backdrop)}
    },
    looks_nextbackdrop: {opcode: 'looks_nextbackdrop'},
    looks_set_size: {opcode: 'looks_setsizeto', inputs: {SIZE: 'SIZE'}},
    looks_changesizeby: {opcode: 'looks_changesizeby', inputs: {CHANGE: 'CHANGE'}},
    looks_size: {opcode: 'looks_size'},
    looks_set_ghost: {
        opcode: 'looks_seteffectto',
        ghost: {input: 'VALUE', effect: 'GHOST'},
        menus: {EFFECT: Object.assign({input: 'EFFECT', fixed: 'GHOST'}, MENU_BLOCKS.effect)}
    },
    looks_seteffectto: {
        opcode: 'looks_seteffectto',
        inputs: {VALUE: 'VALUE'},
        menus: {EFFECT: Object.assign({input: 'EFFECT'}, MENU_BLOCKS.effect)}
    },
    looks_changeeffectby: {
        opcode: 'looks_changeeffectby',
        inputs: {CHANGE: 'CHANGE'},
        menus: {EFFECT: Object.assign({input: 'EFFECT'}, MENU_BLOCKS.effect)}
    },
    looks_cleargraphiceffects: {opcode: 'looks_cleargraphiceffects'},
    looks_gotofrontback: {
        opcode: 'looks_gotofrontback',
        fields: {FRONT_BACK: 'FRONT_BACK'},
        translate: {FRONT_BACK: 'frontBack'}
    },
    looks_goforwardbackwardlayers: {
        opcode: 'looks_goforwardbackwardlayers',
        inputs: {NUM: 'NUM'},
        fields: {FORWARD_BACKWARD: 'FORWARD_BACKWARD'},
        translate: {FORWARD_BACKWARD: 'forwardBackward'}
    },
    looks_costumenumbername: {
        opcode: 'looks_costumenumbername',
        fields: {NUMBER_NAME: 'NUMBER_NAME'},
        translate: {NUMBER_NAME: 'numberName'}
    },
    looks_backdropnumbername: {
        opcode: 'looks_backdropnumbername',
        fields: {NUMBER_NAME: 'NUMBER_NAME'},
        translate: {NUMBER_NAME: 'numberName'}
    },

    /* ---------------- 声音 ---------------- */
    sound_play: {
        opcode: 'sound_play',
        menus: {SOUND_MENU: Object.assign({input: 'SOUND_MENU'}, MENU_BLOCKS.sound)}
    },
    sound_playuntildone: {
        opcode: 'sound_playuntildone',
        menus: {SOUND_MENU: Object.assign({input: 'SOUND_MENU'}, MENU_BLOCKS.sound)}
    },
    sound_stopallsounds: {opcode: 'sound_stopallsounds'},
    sound_seteffectto: {
        opcode: 'sound_seteffectto',
        inputs: {VALUE: 'VALUE'},
        menus: {EFFECT: Object.assign({input: 'EFFECT'}, MENU_BLOCKS.soundEffect)}
    },
    sound_changeeffectby: {
        opcode: 'sound_changeeffectby',
        inputs: {VALUE: 'VALUE'},
        menus: {EFFECT: Object.assign({input: 'EFFECT'}, MENU_BLOCKS.soundEffect)}
    },
    sound_cleareffects: {opcode: 'sound_cleareffects'},

    /* ---------------- 画笔 ---------------- */
    pen_clear: {opcode: 'pen_clear'},
    pen_stamp: {opcode: 'pen_stamp'},
    pen_pen_down: {opcode: 'pen_penDown'},
    pen_pen_up: {opcode: 'pen_penUp'},
    pen_set_color: {opcode: 'pen_setPenColorToColor', inputs: {COLOR: 'COLOR'}},
    pen_set_size: {opcode: 'pen_setPenSizeTo', inputs: {SIZE: 'SIZE'}},
    pen_change_size: {opcode: 'pen_changePenSizeBy', inputs: {SIZE: 'SIZE'}},

    /* ---------------- 运算 ---------------- */
    operator_add: {variadic: 'operator_add'},
    operator_subtract: {variadic: 'operator_subtract'},
    operator_multiply: {variadic: 'operator_multiply'},
    operator_divide: {variadic: 'operator_divide'},
    operator_and: {variadic: 'operator_and'},
    operator_or: {variadic: 'operator_or'},
    string_join: {variadic: 'operator_join'},
    operator_mod: {opcode: 'operator_mod', inputs: {A: 'NUM1', B: 'NUM2'}},
    operator_random: {opcode: 'operator_random', inputs: {FROM: 'FROM', TO: 'TO'}},
    string_random: {opcode: 'operator_random', inputs: {FROM: 'FROM', TO: 'TO'}},
    operator_gt: {opcode: 'operator_gt', inputs: {A: 'OPERAND1', B: 'OPERAND2'}},
    operator_lt: {opcode: 'operator_lt', inputs: {A: 'OPERAND1', B: 'OPERAND2'}},
    operator_eq: {opcode: 'operator_equals', inputs: {A: 'OPERAND1', B: 'OPERAND2'}},
    operator_not: {opcode: 'operator_not', inputs: {A: 'OPERAND'}},
    operator_round: {opcode: 'operator_round', inputs: {NUM: 'NUM'}},
    operator_math: {
        opcode: 'operator_mathop',
        inputs: {A: 'NUM'},
        fields: {FUNC: 'OPERATOR'},
        translate: {FUNC: 'mathop'}
    },
    string_length: {opcode: 'operator_length', inputs: {TEXT: 'STRING'}},
    string_letter: {opcode: 'operator_letter_of', inputs: {TEXT: 'STRING', I: 'LETTER'}},
    string_contains: {opcode: 'operator_contains', inputs: {STRING1: 'STRING1', STRING2: 'STRING2'}},

    /* ---------------- 变量 / 数组 ---------------- */
    data_set_var: {
        opcode: 'data_setvariableto',
        inputs: {VALUE: 'VALUE'},
        variable: {menu: 'NAME', field: 'VARIABLE'}
    },
    data_change_var: {
        opcode: 'data_changevariableby',
        inputs: {VALUE: 'VALUE'},
        variable: {menu: 'NAME', field: 'VARIABLE'}
    },
    data_var_get: {
        opcode: 'data_variable',
        variable: {menu: 'NAME', field: 'VARIABLE'}
    },
    data_list_add: {
        opcode: 'data_addtolist',
        inputs: {ITEM: 'ITEM'},
        list: {menu: 'NAME', field: 'LIST'}
    },
    data_list_delete: {
        opcode: 'data_deleteoflist',
        inputs: {IDX: 'INDEX'},
        list: {menu: 'NAME', field: 'LIST'}
    },
    data_list_clear: {
        opcode: 'data_deletealloflist',
        list: {menu: 'NAME', field: 'LIST'}
    },
    data_list_insert: {
        opcode: 'data_insertatlist',
        inputs: {ITEM: 'ITEM', IDX: 'INDEX'},
        list: {menu: 'NAME', field: 'LIST'}
    },
    data_list_replace: {
        opcode: 'data_replaceitemoflist',
        inputs: {IDX: 'INDEX', ITEM: 'ITEM'},
        list: {menu: 'NAME', field: 'LIST'}
    },
    // 整表内容（OCB 的 data_list_get 只读 NAME，没有下标）
    data_list_get: {
        opcode: 'data_listcontents',
        list: {menu: 'NAME', field: 'LIST'}
    },
    data_list_item: {
        opcode: 'data_itemoflist',
        inputs: {IDX: 'INDEX'},
        list: {menu: 'NAME', field: 'LIST'}
    },
    data_list_indexof: {
        opcode: 'data_itemnumoflist',
        inputs: {ITEM: 'ITEM'},
        list: {menu: 'NAME', field: 'LIST'}
    },
    data_list_length: {
        opcode: 'data_lengthoflist',
        list: {menu: 'NAME', field: 'LIST'}
    },
    data_list_contains: {
        opcode: 'data_listcontainsitem',
        inputs: {ITEM: 'ITEM'},
        list: {menu: 'NAME', field: 'LIST'}
    },
    data_showvariable: {
        opcode: 'data_showvariable',
        variable: {menu: 'VARIABLE', field: 'VARIABLE'}
    },
    data_hidevariable: {
        opcode: 'data_hidevariable',
        variable: {menu: 'VARIABLE', field: 'VARIABLE'}
    },
    data_showlist: {
        opcode: 'data_showlist',
        list: {menu: 'LIST', field: 'LIST'}
    },
    data_hidelist: {
        opcode: 'data_hidelist',
        list: {menu: 'LIST', field: 'LIST'}
    },

    /* ---------------- 侦测 ---------------- */
    sensing_askandwait: {opcode: 'sensing_askandwait', inputs: {QUESTION: 'QUESTION'}},
    sensing_answer: {opcode: 'sensing_answer'},
    sensing_key: {
        opcode: 'sensing_keypressed',
        menus: {KEY: Object.assign({input: 'KEY_OPTION'}, MENU_BLOCKS.key)}
    },
    sensing_mouse_down: {opcode: 'sensing_mousedown'},
    sensing_mouse_x: {opcode: 'sensing_mousex'},
    sensing_mouse_y: {opcode: 'sensing_mousey'},
    sensing_timer: {opcode: 'sensing_timer'},
    sensing_reset_timer: {opcode: 'sensing_resettimer'},
    sensing_dayssince2000: {opcode: 'sensing_dayssince2000'},
    sensing_username: {opcode: 'sensing_username'},
    sensing_loudness: {opcode: 'sensing_loudness'},
    sensing_touching: {
        opcode: 'sensing_touchingobject',
        menus: {WHAT: Object.assign({input: 'TOUCHINGOBJECTMENU'}, MENU_BLOCKS.touching)}
    },
    sensing_color: {opcode: 'sensing_touchingcolor', inputs: {COLOR: 'COLOR'}},
    sensing_distanceto: {
        opcode: 'sensing_distanceto',
        menus: {DISTANCETOMENU: Object.assign({input: 'DISTANCETOMENU'}, MENU_BLOCKS.distance)}
    },
    sensing_of: {
        opcode: 'sensing_of',
        menus: {OBJECT: Object.assign({input: 'OBJECT'}, MENU_BLOCKS.ofObject)},
        fields: {PROPERTY: 'PROPERTY'}
    },
    sensing_current_time: {
        opcode: 'sensing_current',
        fields: {WHAT: 'CURRENTMENU'},
        translate: {WHAT: 'currentTime'}
    },
    sensing_setdragmode: {
        opcode: 'sensing_setdragmode',
        fields: {DRAG_MODE: 'DRAG_MODE'},
        translate: {DRAG_MODE: 'dragMode'}
    }
};

export {
    BINARY_TARGETS,
    MENU_BLOCKS,
    OPCODE_MAP,
    VALUE_TRANSLATORS
};
