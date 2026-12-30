import bindAll from 'lodash.bindall';
import PropTypes from 'prop-types';
import React from 'react';
import VM from 'scratch-vm';
import {connect} from 'react-redux';

import SkyStatusBarComponent from '../components/sky-status-bar/sky-status-bar.jsx';
import {getBlocksDebugStatus, subscribeBlocksDebugStatus} from '../lib/sky-blocks-status.js';

const DEFAULT_STAGE_WIDTH = 640;
const DEFAULT_STAGE_HEIGHT = 360;

class SkyStatusBar extends React.Component {
    constructor (props) {
        super(props);
        bindAll(this, [
            'handleMouseMove',
            'handleProjectStopped',
            'handleRuntimePaused',
            'handleRuntimeResumed'
        ]);
        this._pointerRaf = 0;
        this._latestPointer = null;
        this.state = {
            screenX: 0,
            screenY: 0,
            stageX: 0,
            stageY: 0,
            blocksStatus: getBlocksDebugStatus(),
            paused: this.isRuntimePaused()
        };
    }
    componentDidMount () {
        this._unsubscribeBlocks = subscribeBlocksDebugStatus(blocksStatus => {
            if (this.props.hidden) return;
            this.setState({blocksStatus});
        });
        document.addEventListener('mousemove', this.handleMouseMove, {passive: true});
        this.bindRuntimeListeners(this.props.vm);
    }
    componentDidUpdate (prevProps) {
        if (prevProps.vm !== this.props.vm) {
            this.unbindRuntimeListeners(prevProps.vm);
            this.bindRuntimeListeners(this.props.vm);
        }
    }
    componentWillUnmount () {
        if (this._unsubscribeBlocks) {
            this._unsubscribeBlocks();
            this._unsubscribeBlocks = null;
        }
        document.removeEventListener('mousemove', this.handleMouseMove);
        this.unbindRuntimeListeners(this.props.vm);
        if (this._pointerRaf) {
            cancelAnimationFrame(this._pointerRaf);
            this._pointerRaf = 0;
        }
        this._latestPointer = null;
    }
    getRuntime (vm) {
        const targetVm = vm || this.props.vm;
        return targetVm && targetVm.runtime ? targetVm.runtime : null;
    }
    bindRuntimeListeners (vm) {
        const runtime = this.getRuntime(vm);
        if (!runtime || !runtime.on) return;
        runtime.on('RUNTIME_PAUSED', this.handleRuntimePaused);
        runtime.on('RUNTIME_UNPAUSED', this.handleRuntimeResumed);
        runtime.on('PROJECT_STOP_ALL', this.handleProjectStopped);
    }
    unbindRuntimeListeners (vm) {
        const runtime = this.getRuntime(vm);
        if (!runtime || !runtime.off) return;
        runtime.off('RUNTIME_PAUSED', this.handleRuntimePaused);
        runtime.off('RUNTIME_UNPAUSED', this.handleRuntimeResumed);
        runtime.off('PROJECT_STOP_ALL', this.handleProjectStopped);
    }
    isRuntimePaused () {
        const runtime = this.getRuntime();
        const clock = runtime && runtime.ioDevices && runtime.ioDevices.clock;
        return !!(clock && clock._paused);
    }
    handleRuntimePaused () {
        if (this.state.paused) return;
        this.setState({paused: true});
    }
    handleRuntimeResumed () {
        if (!this.state.paused) return;
        this.setState({paused: false});
    }
    handleProjectStopped () {
        // 暂停状态下点击停止时 projectRunning 已经是 false，Redux 不会再次触发更新；
        // 这里强制刷新一次，确保运行状态及时回到“已停止”。
        this.setState({paused: false});
    }
    handleMouseMove (event) {
        // 窗口缩放拖拽期间状态栏坐标不需要跟随；此时读取舞台矩形会强制同步整窗样式重算。
        if (this.props.hidden) return;
        if (typeof window !== 'undefined' && window.__skyWindowResizing) return;
        this._latestPointer = {
            clientX: event.clientX,
            clientY: event.clientY,
            screenX: typeof event.screenX === 'number' ? event.screenX : event.clientX,
            screenY: typeof event.screenY === 'number' ? event.screenY : event.clientY
        };
        if (this._pointerRaf) return;
        this._pointerRaf = requestAnimationFrame(() => {
            this._pointerRaf = 0;
            if (typeof window !== 'undefined' && window.__skyWindowResizing) return;
            const pointer = this._latestPointer;
            if (!pointer) return;
            const screenX = Math.round(pointer.screenX);
            const screenY = Math.round(pointer.screenY);
            const stageEl = document.querySelector('[data-sky-stage-area]');
            let stageX;
            let stageY;
            if (stageEl) {
                const rect = stageEl.getBoundingClientRect();
                if (
                    rect.width > 0 && rect.height > 0 &&
                    pointer.clientX >= rect.left && pointer.clientX <= rect.right &&
                    pointer.clientY >= rect.top && pointer.clientY <= rect.bottom
                ) {
                    const customStageSize = this.props.customStageSize || {};
                    const stageWidth = customStageSize.width > 0 ?
                        customStageSize.width : DEFAULT_STAGE_WIDTH;
                    const stageHeight = customStageSize.height > 0 ?
                        customStageSize.height : DEFAULT_STAGE_HEIGHT;
                    const ratioX = Math.min(1, Math.max(0, (pointer.clientX - rect.left) / rect.width));
                    const ratioY = Math.min(1, Math.max(0, (pointer.clientY - rect.top) / rect.height));
                    // Scratch 舞台坐标：中心为 (0, 0)，x 向右为正，y 向上为正
                    stageX = Math.round(((ratioX - 0.5) * stageWidth));
                    stageY = Math.round(((0.5 - ratioY) * stageHeight));
                    if (Object.is(stageX, -0)) stageX = 0;
                    if (Object.is(stageY, -0)) stageY = 0;
                }
            }
            this.setState(prevState => {
                const hasStagePoint = typeof stageX === 'number' && typeof stageY === 'number';
                const nextStageX = hasStagePoint ? stageX : prevState.stageX;
                const nextStageY = hasStagePoint ? stageY : prevState.stageY;
                if (
                    prevState.screenX === screenX &&
                    prevState.screenY === screenY &&
                    prevState.stageX === nextStageX &&
                    prevState.stageY === nextStageY
                ) {
                    return null;
                }
                return {
                    screenX,
                    screenY,
                    stageX: nextStageX,
                    stageY: nextStageY
                };
            });
        });
    }
    render () {
        const {framerate, projectRunning} = this.props;
        const {screenX, screenY, stageX, stageY, blocksStatus} = this.state;
        const runtime = this.getRuntime();
        const hasActiveThreads = !!(runtime && Array.isArray(runtime.threads) && runtime.threads.length > 0);
        const paused = this.state.paused && this.isRuntimePaused() && hasActiveThreads;
        const runState = paused ? 'paused' : (projectRunning ? 'running' : 'stopped');
        return (
            <SkyStatusBarComponent
                blockCount={blocksStatus.blockCount}
                framerate={framerate}
                hidden={this.props.hidden}
                runState={runState}
                screenX={screenX}
                screenY={screenY}
                stageX={stageX}
                stageY={stageY}
                targetName={blocksStatus.targetName}
                zoom={blocksStatus.zoom}
            />
        );
    }
}

SkyStatusBar.propTypes = {
    customStageSize: PropTypes.shape({
        width: PropTypes.number,
        height: PropTypes.number
    }),
    framerate: PropTypes.number,
    projectRunning: PropTypes.bool,
    hidden: PropTypes.bool,
    vm: PropTypes.instanceOf(VM)
};

SkyStatusBar.defaultProps = {
    framerate: 60,
    projectRunning: false,
    hidden: false
};

const mapStateToProps = state => ({
    customStageSize: state.scratchGui.customStageSize,
    framerate: state.scratchGui.tw.framerate,
    projectRunning: state.scratchGui.vmStatus.running,
    vm: state.scratchGui.vm
});

export default connect(mapStateToProps)(SkyStatusBar);
