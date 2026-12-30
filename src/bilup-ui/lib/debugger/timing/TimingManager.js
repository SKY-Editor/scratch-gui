class TimingManager {
    constructor (settings = {get: () => false}) {
        this.settings = settings;
        this.timers = Object.create(null);
        this.lastTimerLabel = null;
        this.heatmapManager = null; // Will be set by timing tab
    }

    startTimer (label, targetId = null, blockId = null, currentTime = performance.now()) {
        const isEmptyLabel = label === '' || typeof label === 'undefined';
        const key = isEmptyLabel ? '__empty_timer__' : String(label);

        if (this.lastTimerLabel !== null && this.settings.get('auto_stop_timing')) {
            this.stopTimer(this.lastTimerLabel, currentTime);
            this.lastTimerLabel = null;
        }

        if (this.timers[key]) {
            this.timers[key].startTime = currentTime;
            this.timers[key].callCount += 1;
            this.timers[key].isActive = true;
            if (this.timers[key].displayLabel === undefined) {
                this.timers[key].displayLabel = isEmptyLabel ? '' : key;
            }
        } else {
            this.timers[key] = {
                startTime: currentTime,
                totalTime: 0,
                callCount: 1,
                targetId,
                blockId,
                idx: Object.keys(this.timers).length,
                isActive: true,
                displayLabel: isEmptyLabel ? '' : key
            };
        }

        // Notify heatmap manager of timer modification for real-time updates
        if (this.heatmapManager && blockId) {
            this.heatmapManager.markTimerModified(blockId);
        }

        this.lastTimerLabel = key;
    }

    stopTimer (label, currentTime = performance.now()) {
        const isEmptyLabel = label === '' || typeof label === 'undefined';
        const key = isEmptyLabel ? '__empty_timer__' : String(label);

        if (this.timers[key] && this.timers[key].isActive) {
            this.timers[key].totalTime += currentTime - this.timers[key].startTime;
            this.timers[key].isActive = false;
            // Notify heatmap manager of timer modification for real-time updates
            if (this.heatmapManager && this.timers[key].blockId) {
                this.heatmapManager.markTimerModified(this.timers[key].blockId);
            }
        }
        if (key === this.lastTimerLabel) {
            this.lastTimerLabel = null;
        }
    }

    // The sampling profiler only knows how much time was spent, not how many times the block ran,
    // so its rows have a call count of 0.
    addProfileTime (key, time, targetId, blockId, displayLabel, calls = 0) {
        if (this.timers[key]) {
            this.timers[key].totalTime += time;
            this.timers[key].callCount += calls;
        } else {
            this.timers[key] = {
                startTime: 0,
                totalTime: time,
                callCount: calls,
                targetId,
                blockId,
                idx: Object.keys(this.timers).length,
                isActive: false,
                isProfile: true,
                displayLabel
            };
        }

        if (this.heatmapManager && blockId) {
            this.heatmapManager.markTimerModified(blockId);
        }
    }

    clearTimers () {
        this.timers = Object.create(null);
        this.lastTimerLabel = null;
        if (this.heatmapManager) {
            this.heatmapManager.handleTimersCleared();
        }
    }

    getTimers () {
        return this.timers;
    }
}

export default TimingManager;