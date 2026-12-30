import {getSetting} from './settings.js';

const parseArguments = code => code
    .split(/(?=[^\\]%[nbs])/g)
    .map(i => i.trim())
    .filter(i => i.charAt(0) === '%')
    .map(i => i.substring(0, 2));
const fixDisplayName = displayName =>
    displayName.replace(/([^\s])(%[nbs])/g, (_, before, arg) => `${before} ${arg}`);
const compareArrays = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const ZW = '\u200b\u200b';
const BREAKPOINT = `${ZW}breakpoint${ZW}`;
const LOG = `${ZW}log${ZW} %s`;
const WARN = `${ZW}warn${ZW} %s`;
const ERROR = `${ZW}error${ZW} %s`;
const START_TIMER = `${ZW}start timer${ZW} %s`;
const STOP_TIMER = `${ZW}stop timer${ZW} %s`;

const addBlock = (vm, procedureCode, {args, defaults, displayName, callback}) => {
    const procCodeArguments = parseArguments(procedureCode);
    if (args.length !== procCodeArguments.length) {
        throw new Error('Procedure code and argument list do not match');
    }
    if (displayName) {
        displayName = fixDisplayName(displayName);
        const displayNameArguments = parseArguments(displayName);
        if (!compareArrays(procCodeArguments, displayNameArguments)) {
            displayName = procedureCode;
        }
    } else {
        displayName = procedureCode;
    }

    vm.addAddonBlock({
        procedureCode,
        arguments: args,
        argumentDefaults: defaults || [],
        callback: (a, util) => callback(a, util.thread),
        displayName
    });
};

const patchBlockly = () => {
    if (window.__mwDebuggerBlocklyPatched) return;
    const ScratchBlocks = window.ScratchBlocks;
    if (!ScratchBlocks) {
        setTimeout(patchBlockly, 500);
        return;
    }
    window.__mwDebuggerBlocklyPatched = true;

    const vm = window.vm;
    const BlockSvg = ScratchBlocks.BlockSvg;
    const oldUpdateColour = BlockSvg.prototype.updateColour;
    BlockSvg.prototype.updateColour = function (...args) {
        try {
            if (!this.isInsertionMarker() && this.type === 'procedures_call') {
                const block = this.procCode_ && vm && vm.runtime.getAddonBlock(this.procCode_);
                if (block) {
                    const theme = window.ReduxStore &&
                        window.ReduxStore.getState().scratchGui.bilupTheme.theme;
                    const colors = theme && theme.getBlockColors().addons;
                    if (colors) {
                        this.colour_ = colors.primary;
                        this.colourSecondary_ = colors.secondary;
                        this.colourTertiary_ = colors.tertiary;
                        this.colourQuaternary_ = colors.quaternary;
                    }
                    this.customContextMenu = null;
                }
            }
        } catch (e) {
            // updateColour 是每次积木重绘都会调用的高频钩子，
            // 一旦抛错会中断积木区渲染导致整个编辑器崩溃/卡死。
            // 兜底回退到原始实现，保证积木区始终可用。
        }
        return oldUpdateColour.call(this, ...args);
    };

    const originalCreateAllInputs = ScratchBlocks.Blocks.procedures_call.createAllInputs_;
    ScratchBlocks.Blocks.procedures_call.createAllInputs_ = function (...args) {
        try {
            const block = this.procCode_ && vm && vm.runtime.getAddonBlock(this.procCode_);
            if (block && block.displayName) {
                const originalProcCode = this.procCode_;
                this.procCode_ = block.displayName;
                const ret = originalCreateAllInputs.call(this, ...args);
                this.procCode_ = originalProcCode;
                return ret;
            }
        } catch (e) {
            // 自定义块逻辑失败时回退到原始实现，避免积木区崩溃
        }
        return originalCreateAllInputs.call(this, ...args);
    };

    if (vm && vm.editingTarget) {
        vm.emitWorkspaceUpdate();
    }
};

const registerDebuggerBlocks = (vm, handlers) => {
    if (vm.__mwDebuggerBlocksInstalled) return;
    vm.__mwDebuggerBlocksInstalled = true;

    const {onLog, onBreakpoint, onClearLogs, onStartTimer, onStopTimer, onClearTimers, msg} = handlers;

    addBlock(vm, BREAKPOINT, {
        args: [],
        displayName: msg('debugger/block-breakpoint', 'breakpoint'),
        callback: (_, thread) => onBreakpoint(thread)
    });
    addBlock(vm, LOG, {
        args: [msg('debugger/argument-content', 'value')],
        displayName: msg('debugger/block-log', 'log %s'),
        callback: (args, thread) => onLog(Object.values(args)[0], thread, 'log')
    });
    addBlock(vm, WARN, {
        args: [msg('debugger/argument-content', 'value')],
        displayName: msg('debugger/block-warn', 'warn %s'),
        callback: (args, thread) => onLog(Object.values(args)[0], thread, 'warn')
    });
    addBlock(vm, ERROR, {
        args: [msg('debugger/argument-content', 'value')],
        displayName: msg('debugger/block-error', 'error %s'),
        callback: (args, thread) => onLog(Object.values(args)[0], thread, 'error')
    });
    addBlock(vm, START_TIMER, {
        args: [msg('debugger/argument-timer-label', 'label')],
        defaults: [msg('debugger/default-timer-label', 'timer1')],
        displayName: msg('debugger/block-start-timer', 'start timer %s'),
        callback: (args, thread) => {
            const rawLabel = Object.values(args)[0];
            const label = rawLabel === '' || typeof rawLabel === 'undefined' ?
                msg('debugger/default-timer-label', 'timer1') :
                rawLabel;
            onStartTimer(label, thread);
        }
    });
    addBlock(vm, STOP_TIMER, {
        args: [msg('debugger/argument-timer-label', 'label')],
        defaults: [msg('debugger/default-timer-label', 'timer1')],
        displayName: msg('debugger/block-stop-timer', 'stop timer %s'),
        callback: (args, thread) => {
            const rawLabel = Object.values(args)[0];
            const label = rawLabel === '' || typeof rawLabel === 'undefined' ?
                msg('debugger/default-timer-label', 'timer1') :
                rawLabel;
            onStopTimer(label, thread);
        }
    });

    patchBlockly();

    const ogGreenFlag = vm.runtime.greenFlag;
    vm.runtime.greenFlag = function (...args) {
        if (onClearTimers) {
            onClearTimers();
        }
        if (getSetting('log_clear_greenflag')) {
            onClearLogs();
        }
        if (getSetting('log_greenflag')) {
            onLog(msg('debugger/log-msg-flag-clicked', 'Green flag clicked'), null, 'internal');
        }
        return ogGreenFlag.call(this, ...args);
    };

    const ogStartHats = vm.runtime.startHats;
    vm.runtime.startHats = function (hat, optMatchFields, ...args) {
        if (getSetting('log_broadcasts') && hat === 'event_whenbroadcastreceived') {
            onLog(
                msg('debugger/log-msg-broadcasted', 'Broadcasted {broadcast}').replace('{broadcast}', optMatchFields.BROADCAST_OPTION),
                vm.runtime.sequencer.activeThread,
                'internal'
            );
        }
        return ogStartHats.call(this, hat, optMatchFields, ...args);
    };

    const installCloneHook = () => {
        if (vm.__mwDebuggerCloneHookInstalled) return;
        const firstTarget = vm.runtime.targets[0];
        if (!firstTarget) return;
        vm.__mwDebuggerCloneHookInstalled = true;

        const proto = firstTarget.constructor.prototype;
        const ogMakeClone = proto.makeClone;
        proto.makeClone = function (...args) {
            if (getSetting('log_failed_clone_creation') && !vm.runtime.clonesAvailable()) {
                onLog(
                    msg('debugger/log-msg-clone-cap', 'Failed to create clone of {sprite}, cannot create over 300 clones.').replace('{sprite}', this.getName()),
                    vm.runtime.sequencer.activeThread,
                    'internal-warn'
                );
            }
            const clone = ogMakeClone.call(this, ...args);
            if (getSetting('log_clone_create') && clone) {
                onLog(
                    msg('debugger/log-msg-clone-created', 'Created clone of {sprite}.').replace('{sprite}', this.getName()),
                    vm.runtime.sequencer.activeThread,
                    'internal'
                );
            }
            return clone;
        };
    };
    installCloneHook();
    vm.runtime.on('PROJECT_LOADED', installCloneHook);
};

// Re-apply the block display names for the injected debugger blocks using the
// current locale. The block text is captured from msg() at registration time,
// so it would otherwise stay in whatever language was active at that moment.
// This only updates the stored displayName on the already-registered addon
// blocks (no new palette entries are added) and triggers a workspace redraw.
const BLOCK_TEXT = [
    [BREAKPOINT, 'debugger/block-breakpoint', 'breakpoint', null, null],
    [LOG, 'debugger/block-log', 'log %s', 'debugger/argument-content', 'value'],
    [WARN, 'debugger/block-warn', 'warn %s', 'debugger/argument-content', 'value'],
    [ERROR, 'debugger/block-error', 'error %s', 'debugger/argument-content', 'value'],
    [START_TIMER, 'debugger/block-start-timer', 'start timer %s', 'debugger/argument-timer-label', 'label'],
    [STOP_TIMER, 'debugger/block-stop-timer', 'stop timer %s', 'debugger/argument-timer-label', 'label']
];

const relocalizeDebuggerBlocks = (vm, handlers) => {
    const addonBlocks = vm.runtime && vm.runtime.addonBlocks;
    if (!addonBlocks) return;
    const {msg} = handlers;
    for (const [code, key, fallback, argKey, argFallback] of BLOCK_TEXT) {
        if (addonBlocks[code]) {
            addonBlocks[code].displayName = msg(key, fallback);
            // Keep the %s input's shadow label localized. The callback reads the
            // value positionally, so the name can safely change with the locale.
            const {arguments: argNames} = addonBlocks[code];
            if (Array.isArray(argNames) && argNames.length > 0 && argKey) {
                const localizedArg = msg(argKey, argFallback);
                addonBlocks[code].arguments = argNames.map(() => localizedArg);
                const nids = addonBlocks[code].namesIdsDefaults;
                if (Array.isArray(nids) && nids[0]) {
                    nids[0] = addonBlocks[code].arguments.slice();
                }
                if ((code === START_TIMER || code === STOP_TIMER) &&
                    Array.isArray(nids) && Array.isArray(nids[2])) {
                    nids[2][0] = msg('debugger/default-timer-label', 'timer1');
                }
            }
        }
    }
    if (vm.editingTarget && vm.emitWorkspaceUpdate) {
        vm.emitWorkspaceUpdate();
    }
};

export default registerDebuggerBlocks;
export {relocalizeDebuggerBlocks};
