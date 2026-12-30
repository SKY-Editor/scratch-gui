import LogView from '../log-view.js';

const createInfoElement = text => {
    const elem = document.createElement('span');
    elem.textContent = text;
    return elem;
};

class TableRows extends LogView {
    constructor (config, controller, msg, tableHeader, onSortChange) {
        super();
        this.config = config;
        this.controller = controller;
        this.msg = msg;
        this.totalTime = null;
        this.minTimerTime = null;
        this.debug = controller;
        this.tableHeader = tableHeader;
        this.onSortChange = onSortChange;
        // Row objects are reused between updates so that LogView doesn't regenerate their elements
        this.rowCache = new Map();

        this.outerElement.classList.add('sa-timing-table-outer');
        this.innerElement.classList.add('sa-timing-table-inner');
        this.placeholderElement.textContent = msg('debugger/timing-no-timers', 'No timers started.');
    }

    getRowLabel (timer) {
        let displayLabel = timer.displayLabel !== undefined ? timer.displayLabel : timer.label;
        // Ensure empty labels have height by using a non-breaking space
        if (displayLabel === '') {
            displayLabel = '\u00a0';
        }

        // For profiler rows, use the human-readable block text
        if (timer.isProfile && timer.targetId !== null && timer.blockId !== null) {
            const preview = this.debug.createBlockPreview(timer.targetId, timer.blockId);
            if (preview !== null) {
                displayLabel = `${timer.idx}: ${preview.textContent}`;
            }
        }

        return displayLabel;
    }

    getRowNumbers (timer) {
        return {
            totalTime: timer.totalTime.toFixed(1),
            avgTime: timer.callCount === 0 ? '' : (timer.totalTime / timer.callCount).toFixed(2),
            // Profiler rows and timer rows are each compared against their own kind
            percent: this.config.showRatioTime ?
                (timer.totalTime / (timer.isProfile ? this.minProfileTime : this.minTimerTime)).toFixed(1) :
                this.getPercent(timer.totalTime, timer.isProfile ? this.totalProfileTime : this.totalTimerTime),
            callCount: timer.callCount === 0 ? '' : timer.callCount
        };
    }

    getRowValues (timer) {
        return {label: this.getRowLabel(timer), ...this.getRowNumbers(timer)};
    }

    generateRow (timer) {
        const root = document.createElement('div');
        root.className = 'sa-timing-timer';

        const labelCell = document.createElement('div');
        labelCell.className = 'sa-timing-label-cell';

        let labelElem;
        if (timer.targetId !== null && timer.targetId !== undefined && timer.blockId !== null) {
            const preview = this.debug.createBlockPreview(timer.targetId, timer.blockId);
            labelElem = this.debug.createBlockLink(
                this.debug.getTargetInfoById(timer.targetId),
                timer.blockId
            );
            labelElem.classList.add('sa-timing-label-link');
            if (preview !== null) {
                for (const cls of preview.classList) {
                    if (cls !== 'sa-debugger-block-preview') {
                        labelElem.classList.add(cls);
                    }
                }
                labelElem.classList.add('sa-debugger-block-preview');
                labelElem.setAttribute('data-shape', preview.getAttribute('data-shape') || 'stacked');
                labelElem.textContent = timer.isProfile ?
                    `${timer.idx}: ${preview.textContent}` :
                    this.getRowLabel(timer);
            } else {
                labelElem.textContent = this.getRowLabel(timer);
            }
        } else {
            labelElem = createInfoElement(this.getRowLabel(timer));
            labelElem.classList.add('sa-timing-plain-label');
        }
        labelCell.appendChild(labelElem);

        const totalTime = createInfoElement('');
        const avgTime = createInfoElement('');
        const percent = createInfoElement('');
        const callCount = createInfoElement('');
        for (const cell of [totalTime, avgTime, percent, callCount]) {
            cell.classList.add('sa-timing-number');
        }
        root.append(labelCell, totalTime, avgTime, percent, callCount);
        return {root, totalTime, avgTime, percent, callCount};
    }

    renderRow (elements, timer) {
        const {totalTime, avgTime, percent, callCount} = timer.numbers;
        const perSymbol = this.config.showRatioTime ? '' : '%';
        elements.totalTime.textContent = `${totalTime} ms`;
        elements.avgTime.textContent = avgTime === '' ? '' : `${avgTime} ms`;
        elements.percent.textContent = `${percent}${perSymbol}`;
        elements.callCount.textContent = callCount;
    }

    getPercent (time, total) {
        return total === 0 ? '100.00' : ((100 * time) / total).toFixed(2);
    }

    getMinTime (isProfile) {
        const times = this.rows
            .filter(row => Boolean(row.isProfile) === isProfile)
            .map(row => row.totalTime);
        const min = Math.min(...times);
        return min === 0 || !Number.isFinite(min) ? 0.1 : min;
    }

    getSortValue (row, key) {
        if (key === 'avgTime') {
            return row.callCount === 0 ? 0 : row.totalTime / row.callCount;
        }
        if (key === 'percent') {
            return parseFloat(this.getRowNumbers(row).percent) || 0;
        }
        if (key === 'idx') {
            return row.idx;
        }
        return row[key] || 0;
    }

    updateLogRows (timers) {
        const newCache = new Map();
        this.rows = Object.entries(timers).map(([label, value]) => {
            const row = Object.assign(this.rowCache.get(label) || {}, value, {label});
            newCache.set(label, row);
            return row;
        });
        this.rowCache = newCache;
        this.tableHeader.hidden = this.rows.length === 0;

        this.totalProfileTime = this.getTotalTime(true);
        this.totalTimerTime = this.getTotalTime(false);
        this.minProfileTime = this.getMinTime(true);
        this.minTimerTime = this.getMinTime(false);

        if (this.config.sortHeader !== null) {
            this.sortRows();
        }

        // The sampling profiler doesn't measure average time or call count
        this.hasSampledRows = this.rows.some(row => row.isProfile && row.callCount === 0);
        // Stored on the row so that LogView notices when they change and calls renderRow
        for (const row of this.rows) {
            row.numbers = this.getRowNumbers(row);
            row.showRatioTime = this.config.showRatioTime;
        }
        this.queueUpdateContent();
    }

    hasProfileRows () {
        return this.rows.some(row => row.isProfile);
    }

    sortRows () {
        const {sortDirection, sortHeader} = this.config;
        const direction = sortDirection === 'ascending' ? 1 : -1;
        this.rows.sort((a, b) => {
            const diff = this.getSortValue(a, sortHeader) - this.getSortValue(b, sortHeader);
            return diff === 0 ? a.idx - b.idx : direction * diff;
        });
    }

    getTotalTime (isProfile) {
        return this.rows.reduce(
            (total, row) => (Boolean(row.isProfile) === isProfile ? total + row.totalTime : total),
            0
        );
    }
}

const createTableHeader = (config, msg, onChange) => {
    const tableHeader = document.createElement('div');
    tableHeader.className = 'sa-timing-table-header';
    tableHeader.hidden = true;

    const headerConfigs = [
        {className: 'label', messageKey: 'debugger/timing-label', fallback: 'Label', sortKey: 'idx'},
        {
            className: 'total-time',
            messageKey: 'debugger/timing-total-time',
            fallback: 'Total Time',
            sortKey: 'totalTime'
        },
        {
            className: 'average-time',
            messageKey: 'debugger/timing-average-time',
            fallback: 'Average Time',
            sortKey: 'avgTime'
        },
        {
            className: 'percent-time',
            messageKey: 'debugger/timing-percent-time',
            fallback: 'Percent Time',
            sortKey: 'percent'
        },
        {
            className: 'call-count',
            messageKey: 'debugger/timing-call-count',
            fallback: 'Call Count',
            sortKey: 'callCount'
        }
    ];

    const buttons = [];
    let percentHeader = null;
    for (const column of headerConfigs) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `sa-timing-sort-btn sa-timing-col-${column.className}`;
        button.dataset.sortKey = column.sortKey;
        const label = document.createElement('span');
        label.className = 'sa-timing-sort-label';
        label.textContent = msg(column.messageKey, column.fallback);
        const arrow = document.createElement('span');
        arrow.className = 'sa-timing-sort-arrow';
        button.append(label, arrow);
        if (column.className === 'percent-time') {
            percentHeader = label;
        }
        button.addEventListener('click', () => {
            if (config.sortHeader === column.sortKey) {
                config.sortDirection = config.sortDirection === 'descending' ? 'ascending' : 'descending';
            } else {
                config.sortHeader = column.sortKey;
                config.sortDirection = 'descending';
            }
            updateSortState();
            if (onChange) onChange();
        });
        buttons.push({button, arrow, sortKey: column.sortKey});
        tableHeader.appendChild(button);
    }

    const updateSortState = () => {
        for (const {button: sortButton, arrow, sortKey} of buttons) {
            const active = config.sortHeader === sortKey;
            sortButton.classList.toggle('sa-timing-sort-active', active);
            arrow.textContent = active ? (config.sortDirection === 'ascending' ? '▲' : '▼') : '';
        }
    };

    return {tableHeader, percentHeader, updateSortState};
};

export {TableRows, createTableHeader};