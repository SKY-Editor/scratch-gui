function valueToHeatmapColor(value, min = 0, max = 1) {
  const clampedValue = Math.max(min, Math.min(max, value));
  const normalizedValue = max <= min ? 1 : (clampedValue - min) / (max - min);
  const r = Math.round(255 * normalizedValue);
  const b = Math.round(255 * (1 - normalizedValue));
  return `#${((1 << 24) | (r << 16) | b).toString(16).slice(1).toUpperCase()}`;
}

function getTextElements(block) {
  if (!block || !block.svgGroup_) return [];
  try {
    return block.svgGroup_.querySelectorAll(
      ":scope > :not(.blocklyDraggable):not([data-shapes='stack']) > text, :scope > text"
    );
  } catch (e) {
    return [];
  }
}

function recursiveFillBlock(block, fill = null) {
  if (!block || !block.svgPath_ || !block.svgPath_.style) return;
  const fillColor = fill === null ? block.colour_ : fill;
  block.svgPath_.style.fill = fillColor;

  // Set text color for blocks with heatmap applied.
  const textElements = getTextElements(block);
  if (fill !== null) {
    textElements.forEach((textEl) => {
      textEl.style.setProperty("fill", "white", "important");
    });
  } else {
    textElements.forEach((textEl) => {
      textEl.style.removeProperty("fill");
    });
  }

  if (Array.isArray(block.childBlocks_)) {
    block.childBlocks_.forEach((child) => {
      if (child && child.previousConnection === null) {
        recursiveFillBlock(child, fill);
      }
    });
  }

  if (Array.isArray(block.inputList)) {
    block.inputList.forEach((input) => {
      if (!input || !Array.isArray(input.fieldRow)) return;
      input.fieldRow.forEach((field) => {
        if (!field || !field.box_ || !field.box_.style) return;
        if (fill === null) {
          field.box_.style.removeProperty("fill");
        } else {
          field.box_.style.fill = fill;
        }
      });
    });
  }
}

class HeatmapManager {
  constructor(getWorkspaces, tableRows, config, vm) {
    this.getWorkspaces = getWorkspaces;
    this.tableRows = tableRows;
    this.config = config;
    this.vm = vm;
    // Map<workspace, Set<blockId>> so split workspaces (same block ids in two panes) can both be restored
    this.coloredBlocks = new Map();
    this.modifiedTimers = new Set();
    this.realtimeUpdateInterval = null;
    this.lastHeatmapTime = 0;
    this.currentHeatmapMax = 1.0;
    this.coldBlocksColored = false;
  }

  getWorkspaceList() {
    const workspaces = typeof this.getWorkspaces === "function" ? this.getWorkspaces() : this.getWorkspaces;
    if (Array.isArray(workspaces)) {
      return workspaces.filter((workspace) => workspace && typeof workspace.getAllBlocks === "function");
    }
    return workspaces && typeof workspaces.getAllBlocks === "function" ? [workspaces] : [];
  }

  getTimerRows() {
    return this.tableRows && Array.isArray(this.tableRows.rows) ? this.tableRows.rows : [];
  }

  trackColoredBlock(workspace, blockId) {
    if (!workspace || blockId === null || typeof blockId === "undefined") return;
    let ids = this.coloredBlocks.get(workspace);
    if (!ids) {
      ids = new Set();
      this.coloredBlocks.set(workspace, ids);
    }
    ids.add(blockId);
  }

  showHeatmapFn(heatmapMax) {
    const value = Number(heatmapMax);
    this.currentHeatmapMax = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1;
    this.updateAllTimers(this.currentHeatmapMax);
    this.lastHeatmapTime = performance.now();
    this.modifiedTimers.clear();
    this.startRealtimeUpdates(this.currentHeatmapMax);
  }

  hideHeatmapFn() {
    this.stopRealtimeUpdates();
    this.coldBlocksColored = false;

    // Reset all previously colored blocks in every workspace, not just current timer blocks.
    for (const [workspace, blockIds] of this.coloredBlocks) {
      const blockDB = workspace && workspace.blockDB_;
      if (!blockDB) continue;
      for (const blockId of blockIds) {
        const block = blockDB[blockId];
        if (!block) continue;
        try {
          recursiveFillBlock(block);
        } catch (e) {
          // ignore blocks disposed mid-reset
        }
      }
    }
    this.coloredBlocks.clear();

    // Also reset any current timer blocks in case a block was colored outside the tracking map.
    this.updateBlocks((block) => {
      try {
        recursiveFillBlock(block);
      } catch (e) {
        // ignore
      }
    });

    this.modifiedTimers.clear();
  }

  handleTimersCleared() {
    if (!this.config.showHeatmap) return;
    this.hideHeatmapFn();
    setTimeout(() => {
      if (this.config.showHeatmap) {
        this.startRealtimeUpdates(this.currentHeatmapMax);
      }
    }, 10);
  }

  updateBlocks(fillFn) {
    const workspaces = this.getWorkspaceList();
    const rows = this.getTimerRows();
    for (const workspace of workspaces) {
      const blockDB = workspace.blockDB_;
      if (!blockDB) continue;
      for (const timer of rows) {
        if (!timer.blockId) continue;
        const block = blockDB[timer.blockId];
        if (block) fillFn(block, timer, workspace);
      }
    }
  }

  isProjectRunning() {
    return (
      this.vm &&
      this.vm.runtime &&
      Array.isArray(this.vm.runtime.threads) &&
      this.vm.runtime.threads.some(
        (thread) => !thread.updateMonitor && [0, 2, 3].includes(thread.status)
      )
    );
  }

  markTimerModified(blockId) {
    if (blockId !== null && typeof blockId !== "undefined") {
      this.modifiedTimers.add(blockId);
    }
  }

  startRealtimeUpdates(heatmapMax) {
    this.stopRealtimeUpdates();
    this.realtimeUpdateInterval = setInterval(() => {
      if (!this.config.showHeatmap) {
        this.stopRealtimeUpdates();
        return;
      }
      if (this.modifiedTimers.size > 0) {
        try {
          this.updateHeatmapColors(this.currentHeatmapMax, true);
        } catch (e) {
          // workspace may be mid-reload while blocks are disposed/recreated
        }
      }
    }, 100);
  }

  stopRealtimeUpdates() {
    clearInterval(this.realtimeUpdateInterval);
    this.realtimeUpdateInterval = null;
  }

  updateAllTimers(heatmapMax) {
    this.updateHeatmapColors(heatmapMax, false);
  }

  updateHeatmapColors(heatmapMax, onlyModified = false) {
    if (!this.config.showHeatmap) return;

    const workspaces = this.getWorkspaceList();
    if (workspaces.length === 0) return;

    const showProfile =
      typeof this.tableRows.hasProfileRows === "function"
        ? this.tableRows.hasProfileRows()
        : this.getTimerRows().some((timer) => timer.isProfile);
    const blockTimes = new Map();
    for (const timer of this.getTimerRows()) {
      if (Boolean(timer.isProfile) !== showProfile || !timer.blockId) continue;
      const totalTime = Number(timer.totalTime);
      if (!Number.isFinite(totalTime)) continue;
      blockTimes.set(timer.blockId, (blockTimes.get(timer.blockId) || 0) + totalTime);
    }

    let totalTime = 0;
    for (const time of blockTimes.values()) totalTime += time;
    if (totalTime === 0) return;

    const percentTimes = [...blockTimes.values()].map((time) => time / totalTime);
    // Blocks the profiler never saw spent no time running, so the scale starts at 0
    const min = showProfile ? 0 : Math.min(...percentTimes);
    const max = Math.max(...percentTimes) * heatmapMax;

    // The cold color never changes, so real-time updates only need to apply it once
    if (showProfile && (!onlyModified || !this.coldBlocksColored)) {
      this.coldBlocksColored = true;
      const coldColor = valueToHeatmapColor(0, min, max);
      for (const workspace of workspaces) {
        let blocks;
        try {
          blocks = workspace.getAllBlocks() || [];
        } catch (e) {
          continue;
        }
        for (const block of blocks) {
          if (!block || blockTimes.has(block.id)) continue;
          if (typeof block.isShadow === "function" && block.isShadow()) continue;
          // Reporters are colored along with the block they're in
          if (block.outputConnection && typeof block.getParent === "function" && block.getParent()) continue;
          if (!block.svgPath_ || !block.svgPath_.style) continue;
          try {
            recursiveFillBlock(block, coldColor);
            this.trackColoredBlock(workspace, block.id);
          } catch (e) {
            // ignore blocks disposed mid-color
          }
        }
      }
    }

    for (const [blockId, time] of blockTimes) {
      if (onlyModified && !this.modifiedTimers.has(blockId)) continue;
      const color = valueToHeatmapColor(time / totalTime, min, max);
      for (const workspace of workspaces) {
        const blockDB = workspace.blockDB_;
        if (!blockDB) continue;
        const block = blockDB[blockId];
        if (!block || !block.svgPath_ || !block.svgPath_.style) continue;
        try {
          recursiveFillBlock(block, color);
          this.trackColoredBlock(workspace, blockId);
        } catch (e) {
          // ignore blocks disposed mid-color
        }
      }
    }

    if (onlyModified) {
      this.modifiedTimers.clear();
    }
  }
}

export default HeatmapManager;