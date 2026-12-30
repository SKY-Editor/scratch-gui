// Profiles interpreted threads by timing each block from when it starts to when the next one starts.
// Compiled threads don't go through the interpreter, so they're profiled by SamplingProfiler instead.
class InterpreterProfiler {
    constructor (vm) {
        this.vm = vm;
        this.tm = null;
        this.isProfiling = false;
        this.profilerActive = false;
        this.thread = null;
        this.currentBlock = null;
        this.currentTarget = null;
        this.startTime = 0;
    }

    patchThreadBlockGlowInFrame (thread) {
        if (!thread) return;

        const desc = Object.getOwnPropertyDescriptor(thread, 'blockGlowInFrame');

        // already patched?
        if (desc && typeof desc.set === 'function' && desc.set.__profilerPatched) return;

        const profiler = this;
        Object.defineProperty(thread, 'blockGlowInFrame', {
            get () {
                return this._blockGlowInFrame;
            },
            set (v) {
                profiler.profilerActive = true;
                this._blockGlowInFrame = v;
            },
            configurable: true
        });
        Object.getOwnPropertyDescriptor(thread, 'blockGlowInFrame').set.__profilerPatched = true;
    }

    start () {
        if (this.isProfiling) return true;
        this.isProfiling = true;

        const vm = this.vm;
        const sequencer = vm.runtime.sequencer;
        this.originalStepThread = sequencer.stepThread;
        const profiler = this;

        /*
        Execute() is called once per line of scratch code to evaluate recursively every block in that line.
        We aim to start our timer just before execute is called, and then stop it the next time execute is called.
        We use two properties that are got/set just before and after execute():
        - runtime.profiler is got once before execute() so we start the profiler here. We then set profiling
          to inactive to prevent triggering during execute.
        - mainthread.blockGlowInFrame is set once after execute() so we use this to set profiler back to active.
        The profiler only starts timers in profile() and ends the previous timer when a new one starts.
        */

        this.originalProfilerDescriptor = Object.getOwnPropertyDescriptor(vm.runtime, 'profiler');
        Object.defineProperty(vm.runtime, 'profiler', {
            get () {
                if (profiler.profilerActive) profiler.profile();
                return null;
            },
            configurable: true
        });

        sequencer.stepThread = function (...args) {
            profiler.thread = this.activeThread;
            profiler.patchThreadBlockGlowInFrame(profiler.thread);

            // Activate before stepThread so the first profile() runs just before execute()
            profiler.profilerActive = true;
            const result = profiler.originalStepThread.apply(this, args);
            profiler.profilerActive = false;

            profiler.finishBlock(); // end any timer still open at the end of the thread
            return result;
        };

        return true;
    }

    // Cleanup to prevent VM crashes when single-step debugger also hooks blockGlowInFrame.
    // Store original state, make properties configurable, restore on cleanup.
    stop () {
        if (!this.isProfiling) return;
        this.isProfiling = false;

        this.profilerActive = false;
        this.finishBlock();
        this.vm.runtime.sequencer.stepThread = this.originalStepThread;

        if (this.originalProfilerDescriptor) {
            Object.defineProperty(this.vm.runtime, 'profiler', this.originalProfilerDescriptor);
        } else {
            delete this.vm.runtime.profiler;
        }
    }

    profile () {
        this.profilerActive = false; // set to false so it won't trigger during execute

        const blockId = this.thread.peekStack();
        if (blockId === null || this.thread.blockContainer._blocks[blockId]?.isMonitored === true) return;

        const now = performance.now();
        this.finishBlock(now);
        this.currentBlock = blockId;
        this.currentTarget = this.thread.target.sprite.clones[0].id;
        this.startTime = now;
    }

    finishBlock (now = performance.now()) {
        if (this.currentBlock === null || !this.tm) return;
        this.tm.addProfileTime(
            `interpreter:${this.currentBlock}`,
            now - this.startTime,
            this.currentTarget,
            this.currentBlock,
            undefined,
            1
        );
        this.currentBlock = null;
    }
}

export default InterpreterProfiler;