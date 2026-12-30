import {
  translateKey,
  registerLanguageRefresh,
  isPaused,
  onPauseChanged,
  onSingleStep,
  getRunningThread,
} from "./module.js";
import SamplingProfiler from "./timing/SamplingProfiler.js";
import InterpreterProfiler from "./timing/InterpreterProfiler.js";
import HeatmapManager from "./timing/HeatmapManager.js";
import { TableRows, createTableHeader } from "./timing-table.js";
import downloadBlob from "../../libraries/common/cs/download-blob.js";

const msg = (key, fallback) => {
  const text = translateKey(key);
  return text === key ? fallback : text;
};

const escapeCsv = (value) => {
  const text = value === null || typeof value === "undefined" ? "" : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export default async function createTimingTab({ debug, addon, console }, timingManager) {
  const vm = addon.tab.traps.vm;

  const tab = debug.createHeaderTab({
    text: msg("debugger/tab-timing", "Timing"),
    icon: addon.self.getResource("/icons/timing.svg") /* rewritten by pull.js */,
  });

  const config = {
    isProfiling: false,
    showRatioTime: addon.settings.get("show_ratio_time"),
    showHeatmap: false,
    currentHeatmapMax: 1.0,
    sortHeader: null,
    sortDirection: "descending",
  };

  let ScratchBlocks = null;
  try {
    ScratchBlocks = await addon.tab.traps.getBlockly();
  } catch (e) {
    ScratchBlocks = null;
  }

  // Include both split panes in heatmap coloring. The primary pane is AddonHooks.blocklyWorkspace;
  // split panes live in Blockly's workspace registry. Flyout workspaces are excluded.
  const getSkyWorkspaces = () => {
    const registry = ScratchBlocks && ScratchBlocks.Workspace && ScratchBlocks.Workspace.WorkspaceDB_;
    if (registry) {
      return Object.values(registry).filter(
        (workspace) =>
          workspace &&
          workspace.isFlyout !== true &&
          typeof workspace.getAllBlocks === "function"
      );
    }
    const workspace = addon.tab.traps.getWorkspace();
    return workspace ? [workspace] : [];
  };

  const content = document.createElement("div");
  content.className = "sa-timing-tab-content";

  const toolbar = document.createElement("div");
  toolbar.className = "sa-timing-toolbar";

  const profilingButton = document.createElement("button");
  profilingButton.type = "button";
  profilingButton.className = "sa-timing-toolbar-btn sa-timing-toggle";
  profilingButton.setAttribute("aria-pressed", "false");
  const profilingBox = document.createElement("span");
  profilingBox.className = "sa-timing-toggle-box";
  const profilingLabel = document.createElement("span");
  profilingLabel.className = "sa-timing-toolbar-btn-label";
  profilingLabel.textContent = msg("debugger/timing-profiling", "Profiling");
  profilingButton.append(profilingBox, profilingLabel);

  const heatmapButton = document.createElement("button");
  heatmapButton.type = "button";
  heatmapButton.className = "sa-timing-toolbar-btn sa-timing-toggle sa-timing-heatmap-toggle";
  heatmapButton.setAttribute("aria-pressed", "false");
  const heatmapBox = document.createElement("span");
  heatmapBox.className = "sa-timing-toggle-box";
  const heatmapLabel = document.createElement("span");
  heatmapLabel.className = "sa-timing-toolbar-btn-label";
  heatmapLabel.textContent = msg("debugger/timing-heatmap", "Heatmap");
  heatmapButton.append(heatmapBox, heatmapLabel);

  const heatmapSlider = document.createElement("input");
  heatmapSlider.type = "range";
  heatmapSlider.className = "sa-timing-heatmap-slider";
  heatmapSlider.min = "0.1";
  heatmapSlider.max = "1";
  heatmapSlider.step = "0.05";
  heatmapSlider.value = String(config.currentHeatmapMax);
  heatmapSlider.hidden = true;
  heatmapSlider.setAttribute("aria-label", msg("debugger/timing-heatmap", "Heatmap"));
  heatmapSlider.title = msg("debugger/timing-heatmap", "Heatmap");

  const toolbarSpacer = document.createElement("div");
  toolbarSpacer.className = "sa-timing-toolbar-spacer";

  const createToolbarButton = (labelKey, fallback, icon, onClick) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "sa-timing-toolbar-btn";
    if (icon) {
      const iconElement = document.createElement("span");
      iconElement.className = "sa-timing-toolbar-icon";
      iconElement.style.maskImage = `url(${icon})`;
      iconElement.style.webkitMaskImage = `url(${icon})`;
      button.appendChild(iconElement);
    }
    const label = document.createElement("span");
    label.className = "sa-timing-toolbar-btn-label";
    label.textContent = msg(labelKey, fallback);
    button.appendChild(label);
    button.addEventListener("click", onClick);
    return { button, label };
  };

  const restartNotice = document.createElement("div");
  restartNotice.className = "sa-timing-notice";
  restartNotice.textContent = msg("debugger/timing-restart-notice", "Restart the project to begin profiling.");
  restartNotice.hidden = true;

  const unsupportedNotice = document.createElement("div");
  unsupportedNotice.className = "sa-timing-notice sa-timing-notice-unsupported";
  unsupportedNotice.hidden = true;
  const unsupportedText = document.createElement("span");
  unsupportedText.textContent = `${msg(
    "debugger/timing-profiling-unsupported",
    "Your browser does not support profiling when the compiler is enabled."
  )} ${msg(
    "debugger/timing-profiling-unsupported-details",
    "Collecting accurate performance data requires advanced browser features that are available in the latest versions of Chrome/Edge on laptops and desktops."
  )} `;
  const disableCompilerButton = document.createElement("button");
  disableCompilerButton.type = "button";
  disableCompilerButton.className = "sa-timing-link-btn";
  disableCompilerButton.textContent = msg("debugger/timing-disable-compiler", "Disable compiler");
  disableCompilerButton.addEventListener("click", () => {
    if (vm.setCompilerOptions) {
      vm.setCompilerOptions({ enabled: false });
    }
  });
  unsupportedNotice.append(unsupportedText, disableCompilerButton);

  const { tableHeader, percentHeader, updateSortState, updateLabels } = createTableHeader(
    config,
    msg,
    () => {
      updateTable();
    }
  );

  const tableRows = new TableRows(config, debug, msg, tableHeader, () => {
    updateTable();
  });

  const heatmapManager = new HeatmapManager(getSkyWorkspaces, tableRows, config, vm);
  timingManager.heatmapManager = heatmapManager;

  const { button: exportButton, label: exportLabel } = createToolbarButton(
    "debugger/export",
    "Export",
    addon.self.getResource("/icons/download-white.svg") /* rewritten by pull.js */,
    () => {
      exportCsv();
    }
  );

  const { button: clearButton, label: clearLabel } = createToolbarButton(
    "debugger/clear",
    "Clear",
    addon.self.getResource("/icons/delete.svg") /* rewritten by pull.js */,
    () => {
      clearAllTimers();
    }
  );

  toolbar.append(profilingButton, heatmapButton, heatmapSlider, toolbarSpacer, exportButton, clearButton);
  content.append(toolbar, restartNotice, unsupportedNotice, tableHeader, tableRows.outerElement);

  const samplingProfiler = new SamplingProfiler(vm, msg);
  const interpreterProfiler = new InterpreterProfiler(vm);
  samplingProfiler.tm = timingManager;
  interpreterProfiler.tm = timingManager;

  let activeProfiler = null;
  let isSingleStepping = false;
  let restoreProfilingOnResume = false;
  let isVisible = false;
  let lastTableUpdate = 0;

  const updatePercentHeader = () => {
    config.showRatioTime = addon.settings.get("show_ratio_time");
    percentHeader.textContent = config.showRatioTime
      ? msg("debugger/timing-ratio-time", "Ratio Time")
      : msg("debugger/timing-percent-time", "Percent Time");
  };

  const updateTable = () => {
    tableRows.updateLogRows(timingManager.getTimers());
  };

  const trackedWorkspaces = new Set();
  let heatmapRefreshTimer = null;
  let workspaceWatchInterval = null;

  const scheduleHeatmapRefresh = (delay = 50) => {
    if (!config.showHeatmap || !isVisible) return;
    if (heatmapRefreshTimer) clearTimeout(heatmapRefreshTimer);
    heatmapRefreshTimer = setTimeout(() => {
      heatmapRefreshTimer = null;
      if (!config.showHeatmap || !isVisible) return;
      attachWorkspaceListeners();
      heatmapManager.showHeatmapFn(config.currentHeatmapMax);
    }, delay);
  };

  const handleWorkspaceChange = (event) => {
    if (!config.showHeatmap || !isVisible || !event) return;
    if (event.type === "create" || event.type === "delete") {
      scheduleHeatmapRefresh(50);
    }
  };

  const attachWorkspaceListeners = () => {
    let added = false;
    for (const workspace of getSkyWorkspaces()) {
      if (trackedWorkspaces.has(workspace)) continue;
      trackedWorkspaces.add(workspace);
      added = true;
      try {
        workspace.addChangeListener(handleWorkspaceChange);
      } catch (e) {
        // ignore workspaces without event support
      }
    }
    return added;
  };

  const detachWorkspaceListeners = () => {
    for (const workspace of trackedWorkspaces) {
      try {
        workspace.removeChangeListener(handleWorkspaceChange);
      } catch (e) {
        // ignore disposed workspaces
      }
    }
    trackedWorkspaces.clear();
  };

  const stopWorkspaceWatch = () => {
    if (workspaceWatchInterval) {
      clearInterval(workspaceWatchInterval);
      workspaceWatchInterval = null;
    }
    if (heatmapRefreshTimer) {
      clearTimeout(heatmapRefreshTimer);
      heatmapRefreshTimer = null;
    }
    detachWorkspaceListeners();
  };

  const startWorkspaceWatch = () => {
    attachWorkspaceListeners();
    if (workspaceWatchInterval) return;
    workspaceWatchInterval = setInterval(() => {
      if (!config.showHeatmap || !isVisible) {
        stopWorkspaceWatch();
        return;
      }
      // Split panes are created lazily, so watch for newly created workspaces and attach to them.
      if (attachWorkspaceListeners()) {
        scheduleHeatmapRefresh(0);
      }
    }, 300);
  };

  const clearAllTimers = () => {
    timingManager.clearTimers();
    updateTable();
    if (config.showHeatmap) {
      heatmapManager.hideHeatmapFn();
      setTimeout(() => {
        if (config.showHeatmap && isVisible) {
          heatmapManager.startRealtimeUpdates(config.currentHeatmapMax);
        }
      }, 10);
    }
  };

  const exportCsv = () => {
    const rows = tableRows.rows;
    if (rows.length === 0) return;

    // Average time and call count aren't measured by the sampling profiler
    const columns = tableRows.hasSampledRows
      ? ["label", "totalTime", "percent"]
      : ["label", "totalTime", "avgTime", "percent", "callCount"];
    const headerNames = {
      label: msg("debugger/timing-label", "Label"),
      totalTime: `${msg("debugger/timing-total-time", "Total Time")} (ms)`,
      avgTime: `${msg("debugger/timing-average-time", "Average Time")} (ms)`,
      percent: config.showRatioTime
        ? msg("debugger/timing-ratio-time", "Ratio Time")
        : msg("debugger/timing-percent-time", "Percent Time"),
      callCount: msg("debugger/timing-call-count", "Call Count"),
    };

    const csvRows = rows.map((row) => {
      const rowValues = tableRows.getRowValues(row);
      const values = columns.map((column) => {
        if (column === "label" && rowValues.label === "\u00a0") {
          return "";
        }
        return rowValues[column];
      });
      return values.map(escapeCsv).join(",");
    });

    const baseLabel = String(rows[0].label || "timing").replace(/[\\/:*?"<>|]+/g, "_");
    const csvContent = [columns.map((column) => headerNames[column]).join(","), ...csvRows].join("\n");
    downloadBlob(`timing_${baseLabel}.csv`, new Blob([csvContent], { type: "text/csv;charset=utf-8" }));
  };

  const getProfiler = () => {
    // Compiled scripts can only be profiled by the sampler, which needs SharedArrayBuffer.
    // Interpreted scripts are profiled by hooking the interpreter.
    if (!vm.runtime.compilerOptions || !vm.runtime.compilerOptions.enabled) {
      return interpreterProfiler;
    }
    return samplingProfiler.isAvailable() ? samplingProfiler : null;
  };

  const startProfiling = () => {
    activeProfiler = getProfiler();
    if (!activeProfiler) return false;

    const started = activeProfiler.start();
    if (!started) {
      activeProfiler = null;
      restartNotice.hidden = true;
      return false;
    }

    // Scripts that were already compiled before profiling started aren't instrumented.
    restartNotice.hidden = !(
      activeProfiler === samplingProfiler &&
      vm.runtime.threads.some((thread) => thread.isCompiled)
    );
    return true;
  };

  const stopProfiling = () => {
    if (activeProfiler) {
      activeProfiler.stop();
      activeProfiler = null;
    }
    restartNotice.hidden = true;
  };

  const syncToggle = () => {
    profilingButton.setAttribute("aria-pressed", config.isProfiling ? "true" : "false");
  };

  const updateTimingAvailability = () => {
    const profiler = getProfiler();
    const interpreterBlocked = isSingleStepping && profiler === interpreterProfiler;
    const available = profiler !== null && !interpreterBlocked;

    if (!available && config.isProfiling) {
      config.isProfiling = false;
      stopProfiling();
      syncToggle();
    }
    // The unsupported notice is only about compiled-mode sampling, not single-step conflicts.
    unsupportedNotice.hidden = profiler !== null;
    profilingButton.disabled = !available;
    profilingButton.classList.toggle("sa-timing-toggle-disabled", !available);
  };

  const setProfiling = (enabled) => {
    const profiler = getProfiler();
    const available = profiler !== null && !(isSingleStepping && profiler === interpreterProfiler);
    if (enabled && !available) enabled = false;
    if (config.isProfiling === enabled) {
      syncToggle();
      return;
    }

    config.isProfiling = enabled;
    if (enabled) {
      if (!startProfiling()) {
        config.isProfiling = false;
      }
    } else {
      stopProfiling();
    }
    syncToggle();
    updateTimingAvailability();
  };

  const handleSingleStepChange = (paused) => {
    isSingleStepping = Boolean(paused && getRunningThread());
    if (isSingleStepping && activeProfiler === interpreterProfiler) {
      restoreProfilingOnResume = true;
      setProfiling(false);
    } else if (!isSingleStepping && restoreProfilingOnResume) {
      restoreProfilingOnResume = false;
      setProfiling(true);
    }
    updateTimingAvailability();
  };

  const handleCompilerOptionsChanged = () => {
    // Switch profilers when the compiler is toggled
    if (config.isProfiling && activeProfiler !== getProfiler()) {
      const wasProfiling = config.isProfiling;
      stopProfiling();
      if (wasProfiling) {
        if (!startProfiling()) {
          config.isProfiling = false;
          syncToggle();
        }
      }
    }
    updateTimingAvailability();
  };

  const handleProjectStart = () => {
    restartNotice.hidden = true;
  };

  const handleSettingsChanged = () => {
    updatePercentHeader();
    updateTable();
  };

  profilingButton.addEventListener("click", () => {
    if (profilingButton.disabled) return;
    setProfiling(!config.isProfiling);
  });

  heatmapButton.addEventListener("click", () => {
    config.showHeatmap = !config.showHeatmap;
    heatmapButton.setAttribute("aria-pressed", config.showHeatmap ? "true" : "false");
    heatmapSlider.hidden = !config.showHeatmap;
    if (config.showHeatmap) {
      if (isVisible) {
        startWorkspaceWatch();
        heatmapManager.showHeatmapFn(config.currentHeatmapMax);
      }
    } else {
      stopWorkspaceWatch();
      heatmapManager.hideHeatmapFn();
    }
  });

  heatmapSlider.addEventListener("input", () => {
    const value = parseFloat(heatmapSlider.value);
    config.currentHeatmapMax = Number.isFinite(value) ? Math.max(0.1, Math.min(1, value)) : 1;
    if (config.showHeatmap && isVisible) {
      heatmapManager.showHeatmapFn(config.currentHeatmapMax);
    }
  });

  addon.settings.addEventListener("change", handleSettingsChanged);

  debug.addAfterStepCallback(() => {
    if (!isVisible) return;
    const now = performance.now();
    if (now - lastTableUpdate < 100) return;
    lastTableUpdate = now;
    updateTable();
  });

  onPauseChanged((paused) => handleSingleStepChange(Boolean(paused)));
  onSingleStep(() => handleSingleStepChange(isPaused()));
  vm.runtime.on("COMPILER_OPTIONS_CHANGED", handleCompilerOptionsChanged);
  vm.runtime.on("PROJECT_START", handleProjectStart);

  handleSingleStepChange(isPaused());
  updatePercentHeader();
  updateTable();
  updateSortState();
  updateTimingAvailability();

  registerLanguageRefresh(() => {
    tab.text.textContent = msg("debugger/tab-timing", "Timing");
    profilingLabel.textContent = msg("debugger/timing-profiling", "Profiling");
    heatmapLabel.textContent = msg("debugger/timing-heatmap", "Heatmap");
    heatmapSlider.setAttribute("aria-label", msg("debugger/timing-heatmap", "Heatmap"));
    heatmapSlider.title = msg("debugger/timing-heatmap", "Heatmap");
    exportLabel.textContent = msg("debugger/export", "Export");
    clearLabel.textContent = msg("debugger/clear", "Clear");
    restartNotice.textContent = msg("debugger/timing-restart-notice", "Restart the project to begin profiling.");
    unsupportedText.textContent = `${msg(
      "debugger/timing-profiling-unsupported",
      "Your browser does not support profiling when the compiler is enabled."
    )} ${msg(
      "debugger/timing-profiling-unsupported-details",
      "Collecting accurate performance data requires advanced browser features that are available in the latest versions of Chrome/Edge on laptops and desktops."
    )} `;
    disableCompilerButton.textContent = msg("debugger/timing-disable-compiler", "Disable compiler");
    tableRows.placeholderElement.textContent = msg("debugger/timing-no-timers", "No timers started.");
    updateLabels();
    updatePercentHeader();
    updateTable();
    tableRows.rerenderAll();
  });

  return {
    tab,
    content,
    buttons: [],
    show: () => {
      isVisible = true;
      handleSingleStepChange(isPaused());
      updateTimingAvailability();
      updatePercentHeader();
      updateTable();
      tableRows.show();
      if (config.showHeatmap) {
        startWorkspaceWatch();
        heatmapManager.showHeatmapFn(config.currentHeatmapMax);
      }
    },
    hide: () => {
      isVisible = false;
      tableRows.hide();
      if (config.showHeatmap) {
        stopWorkspaceWatch();
        heatmapManager.stopRealtimeUpdates();
      }
    },
    refresh: updateTable,
    clearTimers: clearAllTimers,
  };
}