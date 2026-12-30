/**
 * 统一导出窗口
 * ---------------------------------------------------------------------------
 * 所有「导出 / 另存为 / 保存到电脑」类入口（不含覆盖保存）统一打开本窗口，
 * 由用户选择导出格式后再落盘：
 *   .sb3   标准 Scratch 3 工程，最通用
 *   .star  StartEditor（Bilup）工程
 *   .rj    RemixWarp JSON 分片工程
 *   .rj2   RemixWarp XML 积木工程
 *   .rj3   RemixWarp AI 友好工程
 *
 * 落盘方式：
 *   完成格式选择后直接触发浏览器下载（downloadBlob），文件进入系统下载目录，
 *   不弹出「另存为」对话框 —— 导出保持一步完成。
 *
 * 窗口外壳走 ThemedWindow：SKYEditor 主题 → Win11Window；
 * 其它主题 → TurboWarp 原生 Modal，保证 TW 主题观感不被改变。
 * ---------------------------------------------------------------------------
 */
import PropTypes from 'prop-types';
import React from 'react';
import {connect} from 'react-redux';

import ThemedWindow from '../tw-themed-window/themed-window.jsx';
import ThemedButton from '../tw-themed-button/themed-button.jsx';
import downloadBlob from '../../lib/download-blob';
import {exportProjectArchive} from '../../lib/project-formats/export-formats';
import {flushThumbnails} from '../../lib/sky-3d-thumbnails.js';
import notificationCenter from '../../lib/sky-notification-center.js';
import {
    getExportOption as getOption,
    getExportOptionsFor,
    sanitizeExportFilename as sanitizeFilename
} from '../../lib/project-formats/export-options';
import styles from './export-window.css';

const TEXT = {
    windowTitle: '导出作品',
    sectionFormat: '导出格式',
    recommended: '推荐',
    filenameLabel: '文件名',
    errorPrefix: '导出失败：',
    cancel: '取消',
    exporting: '正在导出…',
    exportPrefix: '导出为 '
};

const MAX_TITLE_LENGTH = 100;

class ExportWindow extends React.Component {
    constructor (props) {
        super(props);
        // 3D / 混合项目优先 .skye3d；纯 3D 另给 .ocb，2D 项目走 sb3 / skye / star / rj / rj2 / rj3 / ocb
        const runtime = props.vm && props.vm.runtime;
        const mode = runtime && runtime.sky3d ? runtime.sky3d.mode : '';
        this.availableOptions = getExportOptionsFor(props.projectKind, mode);
        this.state = {
            format: this.availableOptions[0].value,
            filename: sanitizeFilename(props.projectTitle).substring(0, MAX_TITLE_LENGTH),
            busy: false,
            error: null
        };
        this.handleFormatCardClick = this.handleFormatCardClick.bind(this);
        this.handleFormatCardKeyDown = this.handleFormatCardKeyDown.bind(this);
        this.handleChangeFilename = this.handleChangeFilename.bind(this);
        this.handleExport = this.handleExport.bind(this);
        this.handleCancel = this.handleCancel.bind(this);
        this.buildBlob = this.buildBlob.bind(this);
        this.collectThumbnails = this.collectThumbnails.bind(this);
        this.fallbackDownload = this.fallbackDownload.bind(this);
    }
    /**
     * 收集角色缩略图，交给 .skye3d 打包进 .thumbs/。
     * 只收内容层、且当前内存里确实有图（拍失败或被清掉的就不写，免得留空图）。
     * @returns {Array<{targetId: string, name: string, dataUrl: string,
     *     models: Array<{modelId: string, modelName: string, dataUrl: string}>}>} 缩略图
     */
    collectThumbnails () {
        const runtime = this.props.vm && this.props.vm.runtime;
        if (!runtime || !runtime.targets) return [];
        return runtime.targets
            .filter(target => target && !target.isStage && target.space === 'content' && target.thumbnail)
            .map(target => {
                const modelThumbs = target.modelThumbnails || {};
                const models = (Array.isArray(target.models) ? target.models : [])
                    .filter(model => model && model.id && modelThumbs[model.id])
                    .map(model => ({
                        modelId: model.id,
                        modelName: model.name || '',
                        dataUrl: modelThumbs[model.id]
                    }));
                return {
                    targetId: target.id,
                    name: target.getName ? target.getName() : 'sprite',
                    dataUrl: target.thumbnail,
                    models: models
                };
            });
    }
    handleFormatCardClick (event) {
        if (this.state.busy) return;
        const format = event.currentTarget.dataset.format;
        if (!format) return;
        this.setState({format: format, error: null});
    }
    handleFormatCardKeyDown (event) {
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            this.handleFormatCardClick(event);
        }
    }
    handleChangeFilename (event) {
        this.setState({filename: event.target.value});
    }
    handleCancel () {
        if (this.state.busy) return;
        if (this.props.onClose) this.props.onClose();
    }
    handleCloseBlocked () {
        // 导出进行中：忽略外壳的关闭请求，避免半途中断
    }
    buildBlob () {
        const option = getOption(this.state.format);
        if (!this.props.saveProjectSb3) return Promise.reject(new Error('项目尚未就绪'));
        const runtime = this.props.vm && this.props.vm.runtime;
        // 防抖队列里可能还有刚改完的模型：先同步补拍，再收集缩略图，
        // 否则用户改完模型立刻导出，包里会是上一张图。
        flushThumbnails(this.props.vm);
        return this.props.saveProjectSb3()
            .then(sb3Blob => exportProjectArchive(sb3Blob, option.value, {
                title: sanitizeFilename(this.state.filename),
                mode: runtime && runtime.sky3d ? runtime.sky3d.mode : '',
                thumbnails: this.collectThumbnails()
            }));
    }
    fallbackDownload (filename) {
        this.setState({busy: true, error: null});
        return this.buildBlob()
            .then(blob => {
                downloadBlob(filename, blob);
                notificationCenter.success(`已导出 ${filename}`, {
                    key: 'project-export',
                    duration: 4000
                });
                this.setState({busy: false});
                if (this.props.onClose) this.props.onClose();
            });
    }
    handleExport () {
        if (this.state.busy) return;
        const option = getOption(this.state.format);
        const filename = `${sanitizeFilename(this.state.filename)}${option.extension}`;
        this.fallbackDownload(filename)
            .catch(error => {
                this.setState({
                    busy: false,
                    error: TEXT.errorPrefix + (error && error.message ? error.message : String(error))
                });
            });
    }
    renderOption (option) {
        const selected = this.state.format === option.value;
        const className = selected ?
            `${styles.formatCard} ${styles.formatCardSelected}` :
            styles.formatCard;
        return (
            <div
                key={option.value}
                className={className}
                data-format={option.value}
                role="button"
                tabIndex={0}
                onClick={this.handleFormatCardClick}
                onKeyDown={this.handleFormatCardKeyDown}
            >
                <div className={styles.cardHeader}>
                    <span className={styles.formatBadge}>{option.badge}</span>
                    {option.recommended && (
                        <span className={styles.recommendTag}>{TEXT.recommended}</span>
                    )}
                    <span
                        className={styles.checkMark}
                        aria-hidden="true"
                    >
                        {selected ? '✓' : ''}
                    </span>
                </div>
                <div className={styles.formatTitle}>{option.title}</div>
                <div className={styles.formatDescription}>{option.description}</div>
            </div>
        );
    }
    render () {
        const option = getOption(this.state.format);
        return (
            <ThemedWindow
                title={TEXT.windowTitle}
                width={780}
                height={520}
                disableMaximize
                disableResize
                className={styles.modalContent}
                id="exportWindow"
                onClose={this.state.busy ? this.handleCloseBlocked : this.props.onClose}
            >
                <div className={styles.body}>
                    <div className={styles.sectionLabel}>{TEXT.sectionFormat}</div>
                    <div className={styles.cardRow}>
                        {this.availableOptions.map(item => this.renderOption(item))}
                    </div>
                    <div className={styles.formatTip}>{option.tip}</div>

                    {this.state.error && (
                        <div className={styles.errorBar}>
                            {this.state.error}
                        </div>
                    )}

                    <div className={styles.filenameRow}>
                        <span className={styles.filenameLabel}>{TEXT.filenameLabel}</span>
                        <div className={styles.filenameField}>
                            <input
                                className={styles.filenameInput}
                                type="text"
                                value={this.state.filename}
                                spellCheck={false}
                                disabled={this.state.busy}
                                onChange={this.handleChangeFilename}
                            />
                            <span className={styles.filenameExtension}>{option.extension}</span>
                        </div>
                    </div>

                    <div className={styles.footer}>
                        <div className={styles.footerButtons}>
                            <ThemedButton
                                variant="secondary"
                                disabled={this.state.busy}
                                onClick={this.handleCancel}
                            >
                                {TEXT.cancel}
                            </ThemedButton>
                            <ThemedButton
                                variant="primary"
                                disabled={this.state.busy}
                                onClick={this.handleExport}
                            >
                                {this.state.busy ?
                                    TEXT.exporting :
                                    `${TEXT.exportPrefix}${option.extension}`}
                            </ThemedButton>
                        </div>
                    </div>
                </div>
            </ThemedWindow>
        );
    }
}

ExportWindow.propTypes = {
    onClose: PropTypes.func,
    projectKind: PropTypes.oneOf(['2d', '3d']),
    projectTitle: PropTypes.string,
    saveProjectSb3: PropTypes.func,
    vm: PropTypes.object
};

ExportWindow.defaultProps = {
    projectKind: '2d',
    projectTitle: ''
};

const mapStateToProps = state => {
    const vm = state.scratchGui.vm;
    const runtime = vm && vm.runtime;
    return {
        projectTitle: state.scratchGui.projectTitle,
        // 有 sky3d 场景就是 3D / 混合项目，出口只有 .skye3d
        projectKind: runtime && runtime.sky3d ? '3d' : '2d',
        vm: vm,
        saveProjectSb3: vm.saveProjectSb3.bind(vm)
    };
};

export default connect(
    mapStateToProps,
    null
)(ExportWindow);
