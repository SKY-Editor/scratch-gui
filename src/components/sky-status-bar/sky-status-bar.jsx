import PropTypes from 'prop-types';
import React from 'react';

import styles from './sky-status-bar.css';

const SvgIcon = ({children}) => (
    <svg
        aria-hidden="true"
        fill="none"
        focusable="false"
        height="14"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.35"
        viewBox="0 0 16 16"
        width="14"
    >
        {children}
    </svg>
);

SvgIcon.propTypes = {
    children: PropTypes.node
};

const PointerIcon = () => (
    <SvgIcon>
        <path d="M3.2 2.1l8.4 5.2-3.6.8 2 3.7-1.4.8-2-3.8-3.4 2.3z" />
    </SvgIcon>
);

const StageIcon = () => (
    <SvgIcon>
        <rect
            height="8"
            rx="1.3"
            width="12.4"
            x="1.8"
            y="2.6"
        />
        <path d="M5.6 13.4h4.8M8 10.6v2.8" />
    </SvgIcon>
);

const ZoomIcon = () => (
    <SvgIcon>
        <circle
            cx="7"
            cy="7"
            r="4.6"
        />
        <path d="M7 5v4M5 7h4M10.5 10.5l3 3" />
    </SvgIcon>
);

const BlocksIcon = () => (
    <SvgIcon>
        <rect
            height="5"
            rx="1.1"
            width="5"
            x="5.5"
            y="1.8"
        />
        <rect
            height="5"
            rx="1.1"
            width="5"
            x="1.8"
            y="8.8"
        />
        <rect
            height="5"
            rx="1.1"
            width="5"
            x="9.2"
            y="8.8"
        />
    </SvgIcon>
);

const TargetIcon = () => (
    <SvgIcon>
        <path d="M8 2l5.5 3L8 8 2.5 5z" />
        <path d="M2.5 8L8 11l5.5-3" />
        <path d="M2.5 10.8L8 13.8l5.5-3" />
    </SvgIcon>
);

const GaugeIcon = () => (
    <SvgIcon>
        <path d="M2.6 11.2a5.6 5.6 0 1 1 10.8 0" />
        <path d="M8 10l2.8-3.8" />
        <circle
            cx="8"
            cy="10"
            fill="currentColor"
            r="0.9"
            stroke="none"
        />
    </SvgIcon>
);

const RunStateIcon = ({runState}) => {
    if (runState === 'running') {
        return (
            <SvgIcon>
                <path d="M5 3.4l7 4.6-7 4.6z" />
            </SvgIcon>
        );
    }
    if (runState === 'paused') {
        return (
            <SvgIcon>
                <path d="M5.5 3.5v9M10.5 3.5v9" />
            </SvgIcon>
        );
    }
    return (
        <SvgIcon>
            <rect
                height="9"
                rx="1.2"
                width="9"
                x="3.5"
                y="3.5"
            />
        </SvgIcon>
    );
};

RunStateIcon.propTypes = {
    runState: PropTypes.oneOf(['running', 'paused', 'stopped'])
};

const RUN_STATE_LABELS = {
    running: '运行中',
    paused: '已暂停',
    stopped: '已停止'
};

const formatNumber = value => (Object.is(value, -0) ? 0 : value);

const StatusItem = props => {
    const {icon, children, className, title} = props;
    return (
        <div
            className={styles.item}
            title={title}
        >
            <span className={styles.icon}>{icon}</span>
            <span className={className ? `${styles.value} ${className}` : styles.value}>
                {children}
            </span>
        </div>
    );
};

StatusItem.propTypes = {
    children: PropTypes.node,
    className: PropTypes.string,
    icon: PropTypes.node,
    title: PropTypes.string
};

const Divider = () => (
    <span
        aria-hidden="true"
        className={styles.divider}
    />
);

const SkyStatusBar = props => {
    const {
        screenX,
        screenY,
        stageX,
        stageY,
        zoom,
        blockCount,
        targetName,
        framerate,
        runState,
        hidden
    } = props;
    const zoomPercent = Math.round((Number.isFinite(zoom) ? zoom : 1) * 100);
    const fps = Number.isFinite(framerate) ? Math.round(framerate) : 60;
    const stateLabel = RUN_STATE_LABELS[runState] || RUN_STATE_LABELS.stopped;
    return (
        <div
            aria-label="调试状态栏"
            className={hidden ? `${styles.statusBar} ${styles.statusBarHidden}` : styles.statusBar}
            data-run-state={runState}
            data-sky-home-hidden={hidden ? 'true' : undefined}
            data-sky-status-bar="true"
        >
            <StatusItem
                icon={<PointerIcon />}
                title="鼠标在屏幕上的坐标"
            >
                {`x: ${formatNumber(screenX)} y: ${formatNumber(screenY)}`}
            </StatusItem>
            <Divider />
            <StatusItem
                icon={<StageIcon />}
                title="鼠标在预览区（舞台区）内的坐标"
            >
                {`x: ${formatNumber(stageX)} y: ${formatNumber(stageY)}`}
            </StatusItem>
            <Divider />
            <StatusItem
                icon={<ZoomIcon />}
                title="当前积木区缩放比例"
            >
                {`${zoomPercent}%`}
            </StatusItem>
            <Divider />
            <StatusItem
                icon={<BlocksIcon />}
                title="当前积木区的积木数量"
            >
                {`${blockCount} 个积木`}
            </StatusItem>
            <Divider />
            <StatusItem
                className={styles.targetValue}
                icon={<TargetIcon />}
                title={targetName ? `当前角色：${targetName}` : '当前角色'}
            >
                {targetName || '—'}
            </StatusItem>
            <Divider />
            <StatusItem
                icon={<GaugeIcon />}
                title="当前项目帧率"
            >
                {`${fps} FPS`}
            </StatusItem>
            <Divider />
            <StatusItem
                icon={<RunStateIcon runState={runState} />}
                title="当前项目运行状态"
            >
                {stateLabel}
            </StatusItem>
        </div>
    );
};

SkyStatusBar.propTypes = {
    blockCount: PropTypes.number,
    framerate: PropTypes.number,
    hidden: PropTypes.bool,
    runState: PropTypes.oneOf(['running', 'paused', 'stopped']),
    screenX: PropTypes.number,
    screenY: PropTypes.number,
    stageX: PropTypes.number,
    stageY: PropTypes.number,
    targetName: PropTypes.string,
    zoom: PropTypes.number
};

SkyStatusBar.defaultProps = {
    blockCount: 0,
    framerate: 60,
    hidden: false,
    runState: 'stopped',
    screenX: 0,
    screenY: 0,
    stageX: 0,
    stageY: 0,
    targetName: '',
    zoom: 1
};

export default SkyStatusBar;
