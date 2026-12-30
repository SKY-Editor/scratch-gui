import classNames from 'classnames';
import PropTypes from 'prop-types';
import React from 'react';
import VM from 'scratch-vm';

import styles from './scene-switcher.css';
import scenesIcon from './icon--scenes.svg';

/**
 * SKYEditor: Gandi3 多舞台入口（默认功能，所有项目都显示）。
 * 编辑场景切换通过 runtime.gandiScenes.switchScene 完成；普通项目默认也是一个「主场景」。
 */
class SceneSwitcher extends React.Component {
    constructor (props) {
        super(props);
        this.state = {
            scenes: [],
            open: false,
            running: Boolean(props.vm && props.vm.runtime && props.vm.runtime._nonMonitorThreadCount > 0),
            creating: false,
            importing: false,
            createError: '',
            importError: ''
        };
        this._rootRef = React.createRef();
        this._fileInputRef = React.createRef();
        this._handleDocumentMouseDown = this._handleDocumentMouseDown.bind(this);
        this._handleKeyDown = this._handleKeyDown.bind(this);
        this._syncScenes = this._syncScenes.bind(this);
        this._handleProjectRunStart = this._handleProjectRunStart.bind(this);
        this._handleProjectRunStop = this._handleProjectRunStop.bind(this);
        this._openMenu = this._openMenu.bind(this);
        this._handleCreateClick = this._handleCreateClick.bind(this);
        this._handleImportClick = this._handleImportClick.bind(this);
        this._handleFileChange = this._handleFileChange.bind(this);
    }

    componentDidMount () {
        this._mounted = true;
        this._syncScenes();
        this.props.vm.runtime.on('GANDI_SCENES_UPDATE', this._syncScenes);
        this.props.vm.runtime.on('GANDI_SCENE_MANAGE', this._openMenu);
        this.props.vm.on('PROJECT_RUN_START', this._handleProjectRunStart);
        this.props.vm.on('PROJECT_RUN_STOP', this._handleProjectRunStop);
        document.addEventListener('mousedown', this._handleDocumentMouseDown);
        document.addEventListener('keydown', this._handleKeyDown);
    }

    componentWillUnmount () {
        this._mounted = false;
        this.props.vm.runtime.removeListener('GANDI_SCENES_UPDATE', this._syncScenes);
        this.props.vm.runtime.removeListener('GANDI_SCENE_MANAGE', this._openMenu);
        this.props.vm.off('PROJECT_RUN_START', this._handleProjectRunStart);
        this.props.vm.off('PROJECT_RUN_STOP', this._handleProjectRunStop);
        document.removeEventListener('mousedown', this._handleDocumentMouseDown);
        document.removeEventListener('keydown', this._handleKeyDown);
    }

    _handleProjectRunStart () {
        if (this._mounted && !this.state.running) this.setState({running: true});
    }

    _handleProjectRunStop () {
        if (this._mounted && this.state.running) this.setState({running: false});
    }

    _syncScenes () {
        const manager = this.props.vm.runtime.gandiScenes;
        // 默认多舞台：不再要求 hasScenes()，普通单场景项目也显示「主场景」入口。
        const scenes = manager && typeof manager.getSceneInfos === 'function' ?
            manager.getSceneInfos() : [];
        if (!this._mounted) return;
        if (!scenes.length && this.state.open) {
            this.setState({scenes, open: false});
            return;
        }
        this.setState({scenes});
    }

    _openMenu () {
        const manager = this.props.vm.runtime.gandiScenes;
        if (manager && typeof manager.getSceneInfos === 'function' && manager.getSceneInfos().length) {
            this.setState({open: true});
        }
    }

    _handleDocumentMouseDown (e) {
        if (!this.state.open || !this._rootRef.current) return;
        if (!this._rootRef.current.contains(e.target)) {
            this.setState({open: false});
        }
    }

    _handleKeyDown (e) {
        if (e.key === 'Escape' && this.state.open) {
            this.setState({open: false});
        }
    }

    _toggleMenu () {
        this.setState(prev => ({open: !prev.open}));
    }

    _handleSceneClick (scene) {
        this.setState({open: false, createError: '', importError: ''});
        if (scene.active) return;
        const manager = this.props.vm.runtime.gandiScenes;
        if (manager) manager.switchScene(scene.id);
    }

    async _handleCreateClick () {
        if (this.state.creating || this.state.importing) return;
        this.setState({creating: true, createError: '', importError: ''});
        try {
            await this.props.vm.createGandiScene();
            if (!this._mounted) return;
            this.setState({creating: false, open: false});
        } catch (err) {
            if (!this._mounted) return;
            const detail = err && err.message ? err.message : String(err || '新建失败');
            this.setState({
                creating: false,
                createError: `新建失败：${detail}`
            });
        }
    }

    _handleImportClick () {
        if (this.state.importing) return;
        this.setState({importError: ''});
        if (this._fileInputRef.current) {
            this._fileInputRef.current.value = '';
            this._fileInputRef.current.click();
        }
    }

    async _handleFileChange (e) {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        this.setState({importing: true, importError: ''});
        try {
            const buffer = await file.arrayBuffer();
            const fallbackName = file.name.replace(/\.sb3$/i, '').trim() || '导入场景';
            const result = await this.props.vm.importGandiScenes(buffer, {fallbackName});
            if (!this._mounted) return;
            this.setState({
                importing: false,
                open: false,
                importError: result && result.count ? '' : '没有可导入的场景'
            });
        } catch (err) {
            if (!this._mounted) return;
            let detail = err && err.message ? err.message : String(err || '导入失败');
            if (/^\{/.test(detail)) {
                try {
                    const parsed = JSON.parse(detail);
                    detail = parsed.validationError || detail;
                } catch (parseErr) {
                    // keep original detail
                }
            }
            this.setState({
                importing: false,
                importError: `导入失败：${detail}`
            });
        }
    }

    render () {
        const {isPlayerOnly} = this.props;
        const {scenes, open, running, creating, importing, createError, importError} = this.state;
        if (isPlayerOnly || !scenes.length) return null;
        const active = scenes.find(scene => scene.active) || scenes[0];
        const currentName = active ? active.name : '';
        return (
            <div
                className={styles.sceneSwitcher}
                ref={this._rootRef}
            >
                <input
                    ref={this._fileInputRef}
                    className={styles.hiddenInput}
                    type="file"
                    accept=".sb3"
                    onChange={this._handleFileChange}
                    tabIndex={-1}
                    aria-hidden="true"
                />
                <button
                    type="button"
                    className={classNames(styles.sceneButton, {[styles.open]: open})}
                    onClick={() => this._toggleMenu()}
                    title={`场景：${currentName}`}
                    aria-label={`场景：${currentName}`}
                    aria-haspopup="listbox"
                    aria-expanded={open}
                    aria-controls="sky-scene-menu"
                >
                    <img
                        alt=""
                        className={styles.sceneButtonIcon}
                        draggable={false}
                        src={scenesIcon}
                    />
                    <span className={styles.sceneButtonName}>{currentName}</span>
                    {running ? (
                        <span className={styles.runningTag}>· 运行中</span>
                    ) : null}
                    <svg
                        className={styles.sceneChevron}
                        viewBox="0 0 12 12"
                        aria-hidden="true"
                    >
                        <path
                            d="M2.5 4.5 6 8l3.5-3.5"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                        />
                    </svg>
                </button>
                <div
                    id="sky-scene-menu"
                    className={classNames(styles.sceneMenu, {[styles.open]: open})}
                    role="listbox"
                    aria-label="场景列表"
                    aria-hidden={!open}
                >
                    {scenes.map(scene => (
                        <button
                            key={scene.id}
                            type="button"
                            role="option"
                            aria-selected={scene.active}
                            tabIndex={open ? 0 : -1}
                            className={classNames(styles.sceneOption, {[styles.active]: scene.active})}
                            onClick={() => this._handleSceneClick(scene)}
                        >
                            <span className={styles.check} aria-hidden="true">
                                {scene.active ? '✓' : ''}
                            </span>
                            <span className={styles.optionName}>{scene.name}</span>
                            {scene.entry ? (
                                <span className={styles.entryTag}>入口</span>
                            ) : null}
                        </button>
                    ))}
                    <div className={styles.sceneMenuDivider} />
                    <button
                        type="button"
                        className={styles.importButton}
                        onClick={this._handleCreateClick}
                        disabled={!open || creating || importing}
                        tabIndex={open ? 0 : -1}
                    >
                        {creating ? '正在新建…' : '新建场景'}
                    </button>
                    <button
                        type="button"
                        className={styles.importButton}
                        onClick={this._handleImportClick}
                        disabled={!open || importing || creating}
                        tabIndex={open ? 0 : -1}
                    >
                        {importing ? '正在导入…' : '导入场景…'}
                    </button>
                    {createError ? (
                        <div className={styles.importError}>{createError}</div>
                    ) : null}
                    {importError ? (
                        <div className={styles.importError}>{importError}</div>
                    ) : null}
                </div>
            </div>
        );
    }
}

SceneSwitcher.propTypes = {
    vm: PropTypes.instanceOf(VM).isRequired,
    isPlayerOnly: PropTypes.bool
};

SceneSwitcher.defaultProps = {
    isPlayerOnly: false
};

export default SceneSwitcher;
