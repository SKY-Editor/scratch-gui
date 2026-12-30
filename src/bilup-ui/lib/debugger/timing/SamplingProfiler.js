// How long the worker sleeps between samples, in milliseconds.
const SAMPLE_INTERVAL = 0.1;
// How often the worker sends its accumulated samples to the main thread, in milliseconds.
const REPORT_INTERVAL = 100;

// Runs in a worker. Every iteration it reads the location that the VM is currently executing and
// attributes the time elapsed since the previous sample to it.
const workerSource = `
const SAMPLE_INTERVAL = ${SAMPLE_INTERVAL};
const REPORT_INTERVAL = ${REPORT_INTERVAL};
onmessage = (e) => {
  const pc = e.data.pc;
  const sleep = new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT));
  let times = new Map();
  let last = performance.now();
  let lastReport = last;
  while (true) {
    Atomics.wait(sleep, 0, 0, SAMPLE_INTERVAL);
    const location = Atomics.load(pc, 0);
    const now = performance.now();
    times.set(location, (times.get(location) || 0) + now - last);
    last = now;
    if (now - lastReport >= REPORT_INTERVAL) {
      postMessage(times);
      times = new Map();
      lastReport = now;
    }
  }
};
`;

// Profiles compiled threads using the VM's sampler.
class SamplingProfiler {
    constructor (vm, msg) {
        this.vm = vm;
        this.isProfiling = false;
        this.tm = null;
        this.worker = null;
        this.workerURL = null;

        const Sampler = vm.exports && vm.exports.Sampler;
        this.Sampler = Sampler;
        this.reservedLabels = Sampler ?
            new Map([
                [Sampler.RUNTIME, msg('debugger/timing-runtime', 'Runtime')],
                [Sampler.RENDERER, msg('debugger/timing-renderer', 'Renderer')],
                [Sampler.WARP_TIMER, msg('debugger/timing-warp-timer', 'Warp timer')]
            ]) :
            new Map();
    }

    isAvailable () {
        return Boolean(
            this.Sampler &&
            this.vm.runtime &&
            this.vm.runtime.sampler &&
            this.vm.runtime.sampler.isAvailable()
        );
    }

    start () {
        if (this.isProfiling) return true;
        if (!this.isAvailable()) return false;

        const sampler = this.vm.runtime.sampler;
        try {
            this.isProfiling = true;
            sampler.setEnabled(this.Sampler.LEVEL_COMMANDS);

            if (!this.workerURL) {
                this.workerURL = URL.createObjectURL(new Blob([workerSource], {type: 'text/javascript'}));
            }
            this.worker = new Worker(this.workerURL);
            this.worker.onmessage = e => this.handleSamples(e.data);
            this.worker.postMessage({pc: sampler.pc});
            return true;
        } catch (e) {
            void e;
            this.isProfiling = false;
            if (this.worker) {
                this.worker.terminate();
                this.worker = null;
            }
            try {
                sampler.setEnabled(0);
            } catch (disableError) {
                void disableError;
            }
            return false;
        }
    }

    stop () {
        if (!this.isProfiling) return;
        this.isProfiling = false;

        if (this.worker) {
            this.worker.terminate();
            this.worker = null;
        }
        try {
            this.vm.runtime.sampler.setEnabled(0);
        } catch (e) {
            void e;
        }
    }

    dispose () {
        this.stop();
        if (this.workerURL) {
            URL.revokeObjectURL(this.workerURL);
            this.workerURL = null;
        }
    }

    handleSamples (times) {
        if (!this.isProfiling || !this.tm) return;

        const sampler = this.vm.runtime.sampler;
        for (const [location, time] of times) {
            if (location >= 0) {
                const locationInfo = sampler.locationToBlock(location);
                if (locationInfo) {
                    this.tm.addProfileTime(
                        `profile:${location}`,
                        time,
                        locationInfo.spriteId,
                        locationInfo.blockId
                    );
                }
            } else if (this.reservedLabels.has(location)) {
                this.tm.addProfileTime(
                    `profile:${location}`,
                    time,
                    null,
                    null,
                    this.reservedLabels.get(location)
                );
            }
        }
    }
}

export default SamplingProfiler;