/**
 * SKYEditor 项目难度分析。
 *
 * 评分口径移植自 Bilup 的 `simple-project-analyzer`（Dr.Scratch 七维评估）：
 * 抽象与拆解、并行性、逻辑思维、同步、流程控制、用户交互、数据表示，
 * 每项 0–3 分，总分 0–21，再映射到 0–100 的难度指数。
 *
 * 只统计原始角色（isOriginal !== false），避免克隆体把积木数量重复放大。
 */

const DIMENSIONS = [
    {id: 'abstraction', label: '抽象与拆解'},
    {id: 'parallelism', label: '并行性'},
    {id: 'logic', label: '逻辑思维'},
    {id: 'synchronization', label: '同步'},
    {id: 'flowControl', label: '流程控制'},
    {id: 'interactivity', label: '用户交互'},
    {id: 'data', label: '数据表示'}
];

const LEVELS = [
    {min: 18, key: 'expert', label: '专家', color: '#d46b6b'},
    {min: 14, key: 'advanced', label: '高级', color: '#cf8a4a'},
    {min: 10, key: 'intermediate', label: '中级', color: '#b08a3e'},
    {min: 6, key: 'developing', label: '发展中', color: '#4f8f72'},
    {min: 0, key: 'beginner', label: '初级', color: '#7b8490'}
];

const CORE_PREFIXES = new Set([
    'argument',
    'colour',
    'control',
    'data',
    'event',
    'looks',
    'math',
    'motion',
    'operator',
    'procedures',
    'sensing',
    'sound',
    'text'
]);

const getBlockMap = target => {
    if (!target || !target.blocks) return {};
    if (target.blocks._blocks) return target.blocks._blocks;
    return target.blocks;
};

const addVariableNames = (target, variableNames, listNames) => {
    if (target.variables) {
        Object.values(target.variables).forEach(variable => {
            if (Array.isArray(variable) && variable.length > 0) {
                variableNames.add(variable[0]);
            }
        });
    }
    if (target.lists) {
        Object.values(target.lists).forEach(list => {
            if (Array.isArray(list) && list.length > 0) {
                listNames.add(list[0]);
            }
        });
    }
};

const levelFor = score => LEVELS.find(level => score >= level.min) || LEVELS[LEVELS.length - 1];

const scoreProject = ({targets, blockTypes, eventTypes, controlTypes, operatorTypes,
    dataTypes, sensingTypes, motionTypes, looksTypes, soundTypes, procedureTypes,
    variableNames, listNames}) => {
    const scores = {
        abstraction: 0,
        parallelism: 0,
        logic: 0,
        synchronization: 0,
        flowControl: 0,
        interactivity: 0,
        data: 0
    };

    const spriteCount = targets.filter(target => !target.isStage).length;
    const hasMultipleSprites = spriteCount > 1;
    const hasMultipleScripts = eventTypes.size > 1;
    const hasCustomBlocks = procedureTypes.has('procedures_definition');
    const hasClones = controlTypes.has('control_create_clone_of') ||
        controlTypes.has('control_start_as_clone');

    if (hasMultipleSprites && hasMultipleScripts) scores.abstraction = 1;
    if (hasCustomBlocks) scores.abstraction = 2;
    if (hasClones) scores.abstraction = 3;

    const hasGreenFlag = eventTypes.has('event_whenflagclicked');
    const hasKeyEvents = eventTypes.has('event_whenkeypressed');
    const hasClickEvents = eventTypes.has('event_whenthisspriteclicked');
    const hasMessageEvents = eventTypes.has('event_whenbroadcastreceived');
    const hasCloneEvents = controlTypes.has('control_create_clone_of');
    const hasSensorEvents = eventTypes.has('event_whengreaterthan');
    const hasBackdropEvents = eventTypes.has('event_whenbackdropswitchesto');

    if (hasGreenFlag && eventTypes.size > 1) scores.parallelism = 1;
    if ((hasKeyEvents || hasClickEvents) && eventTypes.size > 2) scores.parallelism = 2;
    if (hasMessageEvents || hasCloneEvents || hasSensorEvents || hasBackdropEvents) {
        scores.parallelism = 3;
    }

    const hasIf = controlTypes.has('control_if');
    const hasIfElse = controlTypes.has('control_if_else');
    const hasLogicOps = operatorTypes.has('operator_and') ||
        operatorTypes.has('operator_or') ||
        operatorTypes.has('operator_not');

    if (hasIf) scores.logic = 1;
    if (hasIfElse) scores.logic = 2;
    if (hasLogicOps) scores.logic = 3;

    const hasWait = controlTypes.has('control_wait');
    const hasBroadcast = eventTypes.has('event_broadcast');
    const hasReceiveMessage = eventTypes.has('event_whenbroadcastreceived');
    const hasStop = controlTypes.has('control_stop');
    const hasWaitUntil = controlTypes.has('control_wait_until');
    const hasBackdropChange = looksTypes.has('looks_nextbackdrop') ||
        looksTypes.has('looks_switchbackdropto');
    const hasBroadcastAndWait = eventTypes.has('event_broadcastandwait');

    if (hasWait) scores.synchronization = 1;
    if (hasBroadcast || hasReceiveMessage || hasStop) scores.synchronization = 2;
    if (hasWaitUntil || hasBackdropChange || hasBroadcastAndWait) scores.synchronization = 3;

    const hasSequence = blockTypes.size > 0;
    const hasRepeat = controlTypes.has('control_repeat') || controlTypes.has('control_forever');
    const hasRepeatUntil = controlTypes.has('control_repeat_until');

    if (hasSequence) scores.flowControl = 1;
    if (hasRepeat) scores.flowControl = 2;
    if (hasRepeatUntil) scores.flowControl = 3;

    const hasAskWait = sensingTypes.has('sensing_askandwait');
    const hasMouseBlocks = sensingTypes.has('sensing_mousedown') ||
        sensingTypes.has('sensing_mousex') ||
        sensingTypes.has('sensing_mousey');
    const hasSensorGreater = eventTypes.has('event_whengreaterthan');
    const hasVideo = Array.from(blockTypes).some(type => type.startsWith('video_'));
    const hasAudioInteraction = soundTypes.has('sound_playuntildone') ||
        soundTypes.has('sound_setvolumeto') ||
        soundTypes.has('sound_changevolumeby');

    if (hasGreenFlag) scores.interactivity = 1;
    if (hasKeyEvents || hasClickEvents || hasAskWait || hasMouseBlocks) scores.interactivity = 2;
    if (hasSensorGreater || hasVideo || hasAudioInteraction) scores.interactivity = 3;

    const hasSpriteModifiers = motionTypes.size > 0 || looksTypes.size > 0 || soundTypes.size > 0;
    const hasVariableOperations = variableNames.size > 0 && dataTypes.size > 0;
    const hasListOperations = listNames.size > 0 &&
        Array.from(dataTypes).some(type => type.includes('list'));

    if (hasSpriteModifiers) scores.data = 1;
    if (hasVariableOperations) scores.data = 2;
    if (hasListOperations) scores.data = 3;

    return scores;
};

export const analyzeProjectDifficulty = vm => {
    const targets = ((vm && vm.runtime && vm.runtime.targets) || [])
        .filter(target => target && target.isOriginal !== false && target.blocks);

    const blockTypes = new Set();
    const eventTypes = new Set();
    const controlTypes = new Set();
    const operatorTypes = new Set();
    const dataTypes = new Set();
    const sensingTypes = new Set();
    const motionTypes = new Set();
    const looksTypes = new Set();
    const soundTypes = new Set();
    const procedureTypes = new Set();
    const extensionIds = new Set();
    const variableNames = new Set();
    const listNames = new Set();

    let blockCount = 0;
    let scriptCount = 0;
    let costumeCount = 0;
    let soundCount = 0;

    targets.forEach(target => {
        const blocks = getBlockMap(target);
        Object.values(blocks).forEach(block => {
            if (!block || !block.opcode) return;
            blockTypes.add(block.opcode);
            if (!block.shadow) blockCount += 1;
            if (block.topLevel && !block.shadow) scriptCount += 1;

            const opcode = block.opcode;
            if (opcode.startsWith('event_')) eventTypes.add(opcode);
            if (opcode.startsWith('control_')) controlTypes.add(opcode);
            if (opcode.startsWith('operator_')) operatorTypes.add(opcode);
            if (opcode.startsWith('data_')) dataTypes.add(opcode);
            if (opcode.startsWith('sensing_')) sensingTypes.add(opcode);
            if (opcode.startsWith('motion_')) motionTypes.add(opcode);
            if (opcode.startsWith('looks_')) looksTypes.add(opcode);
            if (opcode.startsWith('sound_')) soundTypes.add(opcode);
            if (opcode.startsWith('procedures_')) procedureTypes.add(opcode);

            const prefix = opcode.slice(0, opcode.indexOf('_'));
            if (prefix && !CORE_PREFIXES.has(prefix)) extensionIds.add(prefix);
        });

        addVariableNames(target, variableNames, listNames);

        if (target.sprite) {
            costumeCount += (target.sprite.costumes || []).length;
            soundCount += (target.sprite.sounds || []).length;
        }
    });

    const dimensionScores = scoreProject({
        targets,
        blockTypes,
        eventTypes,
        controlTypes,
        operatorTypes,
        dataTypes,
        sensingTypes,
        motionTypes,
        looksTypes,
        soundTypes,
        procedureTypes,
        variableNames,
        listNames
    });

    const score = Object.values(dimensionScores).reduce((sum, value) => sum + value, 0);
    const percent = Math.round((score / 21) * 100);
    const level = levelFor(score);

    return {
        blockCount,
        scriptCount,
        spriteCount: targets.filter(target => !target.isStage).length,
        costumeCount,
        soundCount,
        variableCount: variableNames.size,
        listCount: listNames.size,
        extensionCount: extensionIds.size,
        score,
        maxScore: 21,
        percent,
        level,
        dimensions: DIMENSIONS.map(dimension => ({
            ...dimension,
            value: dimensionScores[dimension.id] || 0
        }))
    };
};

export {DIMENSIONS};
