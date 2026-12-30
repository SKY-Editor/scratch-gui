import {getSetting, onSettingChanged} from '../../../lib/debugger/settings.js';
import SamplingProfiler from '../../../lib/debugger/timing/SamplingProfiler.js';
import InterpreterProfiler from '../../../lib/debugger/timing/InterpreterProfiler.js';
import HeatmapManager from '../../../lib/debugger/timing/HeatmapManager.js';
import AddonHooks from '../../../addons/hooks.js';
import {TableRows, createTableHeader} from './timing-table.js';
import timingIcon from '../icons/timing.svg';
import downloadIcon from '../icons/download-white.svg';
import deleteIcon from '../icons/delete.svg';

const downloadText = (filename, text) => {
    const blob = new Blob([text], {type: 'text/plain'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const escapeCsv = value => {
    const text = value === null || typeof value === 'undefined' ? '' : String(value);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

const createTimingTab = controller => {
    const vm = controller.vm;
    const engine = controller.engine;
    const msg = controller.msg;
    const timingManager = controller.timingManager;

    const config = {
        isProfiling: false,
        showRatioTime: getSetting('show_ratio_time'),
        showHeatmap: false,
        currentHeatmapMax: 1.0,
        sortHeader: null,
        sortDirection: 'descending'
    };

    const content = document.createElement('div');
    content.className = 'sa-timing-tab-content';

    const toolbar = document.createElement('div');
    toolbar.className = 'sa-timing-toolbar';

    const profilingButton = document.createElement('button');
    profilingButton.type = 'button';
    profilingButton.className = 'mw-debugger-toolbar-btn sa-timing-toggle';
    profilingButton.setAttribute('aria-pressed', 'false');
    const profilingBox = document.createElement('span');
    profilingBox.className = 'sa-timing-toggle-box';
    const profilingLabel = document.createElement('span');
    profilingLabel.textContent = msg('debugger/timing-profiling', 'Profiling');
    profilingButton.append(profilingBox, profilingLabel);

    const heatmapButton = document.createElement('button');
    heatmapButton.type = 'button';
    heatmapButton.className = 'mw-debugger-toolbar-btn sa-timing-toggle sa-timing-heatmap-toggle';
    heatmapButton.setAttribute('aria-pressed', 'false');
    const heatmapBox = document.createElement('span');
    heatmapBox.className = 'sa-timing-toggle-box';
    const heatmapLabel = document.createElement('span');
    heatmapLabel.textContent = msg('debugger/timing-heatmap', 'Heatmap');
    heatmapButton.append(heatmapBox, heatmapLabel);

    const heatmapSlider = document.createElement('input');
    heatmapSlider.type = 'range';
    heatmapSlider.className = 'sa-timing-heatmap-slider';
    heatmapSlider.min = '0.1';
    heatmapSlider.max = '1';
    heatmapSlider.step = '0.05';
    heatmapSlider.value = String(config.currentHeatmapMax);
    heatmapSlider.hidden = true;
    heatmapSlider.setAttribute('aria-label', msg('debugger/timing-heatmap', 'Heatmap'));
    heatmapSlider.title = msg('debugger/timing-heatmap', 'Heatmap');

    const toolbarSpacer = document.createElement('div');
    toolbarSpacer.className = 'mw-debugger-toolbar-spacer';

    const createToolbarButton = (label, icon, onClick) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'mw-debugger-toolbar-btn';
        if (icon) {
            const iconElement = document.createElement('span');
            iconElement.className = 'mw-debugger-toolbar-icon';
            iconElement.style.maskImage = `url(${icon})`;
            iconElement.style.webkitMaskImage = `url(${icon})`;
            button.appendChild(iconElement);
        }
        button.appendChild(document.createTextNode(label));
        button.addEventListener('click', onClick);
        return button;
    };

    const restartNotice = document.createElement('div');
    restartNotice.className = 'sa-timing-notice';
    restartNotice.textContent = msg('debugger/timing-restart-notice', 'Restart the project to begin profiling.');
    restartNotice.hidden = true;

    const unsupportedNotice = document.createElement('div');
    unsupportedNotice.className = 'sa-timing-notice sa-timing-notice-unsupported';
    unsupportedNotice.hidden = true;
    const unsupportedText = document.createElement('span');
    unsupportedText.textContent = `${msg(
        'debugger/timing-profiling-unsupported',
        'Your browser does not support profiling when the compiler is enabled.'
    )} ${msg(
        'debugger/timing-profiling-unsupported-details',
        'Collecting accurate performance data requires advanced browser features that are available in the latest versions of Chrome/Edge on laptops and desktops.'
    )} `;
    const disableCompilerButton = document.createElement('button');
    disableCompilerButton.type = 'button';
    disableCompilerButton.className = 'sa-timing-link-btn';
    disableCompilerButton.textContent = msg('debugger/timing-disable-compiler', 'Disable compiler');
    disableCompilerButton.addEventListener('click', () => {
        if (vm.setCompilerOptions) {
            vm.setCompilerOptions({enabled: false});
        }
    });
    unsupportedNotice.append(unsupportedText, disableCompilerButton);

    let tableRows;
    const {tableHeader, percentHeader, updateSortState} = createTableHeader(config, msg, () => {
        updateTable();
    });

    tableRows = new TableRows(config, controller, msg, tableHeader, () => {
        updateTable();
    });

    const heatmapManager = new HeatmapManager(
        () => {
            const workspace = AddonHooks.blocklyWorkspace;
            return workspace ? [workspace] : [];
        },
        tableRows,
        config,
        vm
    );
    timingManager.heatmapManager = heatmapManager;

    const exportButton = createToolbarButton(msg('debugger/export', 'Export'), downloadIcon, () => {
        exportCsv();
    });

    const clearButton = createToolbarButton(msg('debugger/clear', 'Clear'), deleteIcon, () => {
        timingManager.clearTimers();
        updateTable();
    });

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
        config.showRatioTime = getSetting('show_ratio_time');
        percentHeader.textContent = config.showRatioTime ?
            msg('debugger/timing-ratio-time', 'Ratio Time') :
            msg('debugger/timing-percent-time', 'Percent Time');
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

    const handleWorkspaceChange = event => {
        if (!config.showHeatmap || !isVisible || !event) return;
        if (event.type === 'create' || event.type === 'delete') {
            scheduleHeatmapRefresh(50);
        }
    };

    const attachWorkspaceListeners = () => {
        const workspace = AddonHooks.blocklyWorkspace;
        if (!workspace || trackedWorkspaces.has(workspace)) return false;
        trackedWorkspaces.add(workspace);
        try {
            workspace.addChangeListener(handleWorkspaceChange);
        } catch (e) {
            // ignore workspaces without event support
        }
        return true;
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
            if (attachWorkspaceListeners()) {
                scheduleHeatmapRefresh(0);
            }
        }, 300);
    };

    const exportCsv = () => {
        const rows = tableRows.rows;
        if (rows.length === 0) return;

        // Average time and call count aren't measured by the sampling profiler
        const columns = tableRows.hasSampledRows ?
            ['label', 'totalTime', 'percent'] :
            ['label', 'totalTime', 'avgTime', 'percent', 'callCount'];
        const headerNames = {
            label: 'Label',
            totalTime: 'Total Time (ms)',
            avgTime: 'Avg Time (ms)',
            percent: config.showRatioTime ? 'Ratio Time' : 'Percent Time',
            callCount: 'Call Count'
        };

        const csvRows = rows.map(row => {
            const rowValues = tableRows.getRowValues(row);
            const values = columns.map(column => {
                if (column === 'label' && rowValues.label === '\u00a0') {
                    return '';
                }
                return rowValues[column];
            });
            return values.map(escapeCsv).join(',');
        });

        const baseLabel = String(rows[0].label || 'timing').replace(/[\\/:*?"<>|]+/g, '_');
        const csvContent = [columns.map(column => headerNames[column]).join(','), ...csvRows].join('\n');
        downloadText(`timing_${baseLabel}.csv`, csvContent);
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
            vm.runtime.threads.some(thread => thread.isCompiled)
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
        profilingButton.setAttribute('aria-pressed', config.isProfiling ? 'true' : 'false');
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
        profilingButton.classList.toggle('sa-timing-toggle-disabled', !available);
    };

    const setProfiling = enabled => {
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

    const handleSingleStepChange = paused => {
        isSingleStepping = Boolean(paused && engine.getRunningThread());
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

    profilingButton.addEventListener('click', () => {
        if (profilingButton.disabled) return;
        setProfiling(!config.isProfiling);
    });

    heatmapButton.addEventListener('click', () => {
        config.showHeatmap = !config.showHeatmap;
        heatmapButton.setAttribute('aria-pressed', config.showHeatmap ? 'true' : 'false');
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

    heatmapSlider.addEventListener('input', () => {
        const value = parseFloat(heatmapSlider.value);
        config.currentHeatmapMax = Number.isFinite(value) ? Math.max(0.1, Math.min(1, value)) : 1;
        if (config.showHeatmap && isVisible) {
            heatmapManager.showHeatmapFn(config.currentHeatmapMax);
        }
    });

    const removeSettingListener = onSettingChanged(event => {
        if (event && event.settingId && event.settingId !== 'show_ratio_time') return;
        updatePercentHeader();
        updateTable();
    });

    const removeAfterStep = controller.addAfterStepCallback(() => {
        if (!isVisible) return;
        const now = performance.now();
        if (now - lastTableUpdate < 100) return;
        lastTableUpdate = now;
        updateTable();
    });

    engine.onPauseChanged(paused => handleSingleStepChange(Boolean(paused)));
    engine.onSingleStep(() => handleSingleStepChange(engine.isPaused()));
    const onCompilerOptionsChanged = handleCompilerOptionsChanged;
    const onProjectStart = handleProjectStart;
    vm.runtime.on('COMPILER_OPTIONS_CHANGED', onCompilerOptionsChanged);
    vm.runtime.on('PROJECT_START', onProjectStart);

    handleSingleStepChange(engine.isPaused());
    updatePercentHeader();
    updateTable();
    updateSortState();
    updateTimingAvailability();

    return {
        id: 'timing',
        label: msg('debugger/tab-timing', 'Timing'),
        icon: timingIcon,
        content,
        buttons: [],
        show: () => {
            isVisible = true;
            handleSingleStepChange(engine.isPaused());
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
        destroy: () => {
            config.isProfiling = false;
            stopProfiling();
            stopWorkspaceWatch();
            heatmapManager.hideHeatmapFn();
            if (timingManager.heatmapManager === heatmapManager) {
                timingManager.heatmapManager = null;
            }
            samplingProfiler.dispose();
            removeSettingListener();
            removeAfterStep();
            if (vm.runtime.removeListener) {
                vm.runtime.removeListener('COMPILER_OPTIONS_CHANGED', onCompilerOptionsChanged);
                vm.runtime.removeListener('PROJECT_START', onProjectStart);
            }
        }
    };
};

export default createTimingTab;