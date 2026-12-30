import bindAll from 'lodash.bindall';
import React from 'react';
import PropTypes from 'prop-types';
import {connect} from 'react-redux';
import {intlShape, injectIntl, defineMessages} from 'react-intl';

import {
    openSpriteLibrary,
    closeSpriteLibrary,
    openBackdropLibrary
} from '../reducers/modals';
import {activateTab, COSTUMES_TAB_INDEX, BLOCKS_TAB_INDEX} from '../reducers/editor-tab';
import {setReceivedBlocks} from '../reducers/hovered-target';
import {updateAssetDrag} from '../reducers/asset-drag';
import {showStandardAlert, closeAlertWithId} from '../reducers/alerts';
import {setRestore} from '../reducers/restore-deletion';
import ConfirmDialog from '../Theme/sky-editor/components/confirm-dialog/confirm-dialog.jsx';
import DragConstants from '../lib/drag-constants';
import TargetPaneComponent from '../components/target-pane/target-pane.jsx';
import {getSpriteLibrary} from '../lib/libraries/tw-async-libraries';
import {handleFileUpload, spriteUpload, costumeUpload} from '../lib/file-uploader.js';
import sharedMessages from '../lib/shared-messages';
import {emptySprite, empty3dSprite, emptyCostume} from '../lib/empty-assets';
import {highlightTarget} from '../reducers/targets';
import {fetchSprite, fetchCode} from '../lib/backpack-api';
import {canAccept, reasonOf, PAYLOAD} from '../lib/space-gate';
import notificationCenter from '../lib/sky-notification-center.js';
import randomizeSpritePosition from '../lib/randomize-sprite-position';
import downloadBlob from '../lib/download-blob';
import JSZip from '@turbowarp/jszip';
import log from '../lib/log';
import {placeInViewport} from '../lib/backpack/code-payload.js';
import convertHdImageFiles from '../lib/hd-image-upload.js';
import SettingsStore from '../addons/settings-store-singleton';
import {openSkyMods} from '../lib/sky-mods.js';

const messages = defineMessages({
    deleteCheckedTitle: {
        defaultMessage: '删除已勾选的角色',
        description: 'Title of the confirm dialog for deleting checked sprites',
        id: 'gui.targetPane.deleteCheckedTitle'
    },
    deleteCheckedMessage: {
        defaultMessage: '确定要删除已勾选的 {count} 个角色吗？此操作不可撤销。',
        description: 'Message of the confirm dialog for deleting checked sprites',
        id: 'gui.targetPane.deleteCheckedMessage'
    }
});

class TargetPane extends React.Component {
    constructor (props) {
        super(props);
        bindAll(this, [
            'handleActivateBlocksTab',
            'handleBlockDragEnd',
            'handleChangeSpriteRotationStyle',
            'handleChangeSpriteDirection',
            'handleChangeSpriteName',
            'handleChangeSpriteSize',
            'handleChangeSpriteVisibility',
            'handleChangeSpriteX',
            'handleChangeSpriteY',
            'handleChangeSpriteZ',
            'handleDeleteChecked',
            'handleDeleteSprite',
            'handleDrop',
            'handleDuplicateSprite',
            'handleExportSprite',
            'handleNewSprite',
            'handleNew3dSpriteClick',
            'handleNewBackdropLibrary',
            'handleSelectSprite',
            'handleSurpriseSpriteClick',
            'handlePaintSpriteClick',
            'handlePaintBackdropClick',
            'handleFileUploadClick',
            'handleBackdropFileUploadClick',
            'handleSpriteUpload',
            'handleBackdropUpload',
            'handleHdSpriteUpload',
            'handleHdBackdropUpload',
            'handleToggleCheck',
            'handleCancelDeleteChecked',
            'handleConfirmDeleteChecked',
            'setFileInput',
            'setBackdropFileInput'
        ]);
        this.state = {
            checkedSprites: new Set(),
            confirmDeleteOpen: false
        };
    }
    componentDidMount () {
        this.props.vm.addListener('BLOCK_DRAG_END', this.handleBlockDragEnd);
    }
    componentWillUnmount () {
        this.props.vm.removeListener('BLOCK_DRAG_END', this.handleBlockDragEnd);
    }
    handleChangeSpriteDirection (direction) {
        this.props.vm.postSpriteInfo({direction});
    }
    handleChangeSpriteRotationStyle (rotationStyle) {
        this.props.vm.postSpriteInfo({rotationStyle});
    }
    handleChangeSpriteName (name) {
        this.props.vm.renameSprite(this.props.editingTarget, name);
    }
    handleChangeSpriteSize (size) {
        this.props.vm.postSpriteInfo({size});
    }
    handleChangeSpriteVisibility (visible) {
        this.props.vm.postSpriteInfo({visible});
    }
    handleChangeSpriteX (x) {
        this.props.vm.postSpriteInfo({x});
    }
    handleChangeSpriteY (y) {
        this.props.vm.postSpriteInfo({y});
    }
    /**
     * 3D 角色的 z 不是原版 Scratch 的 target 属性，而是 sky3d 状态的一部分。
     * 这里直接写回 editingTarget.sky3d.z，并主动刷新 targetsUpdate，
     * 使角色行里的 z 输入框与 3D 引擎立即读到同一个值。
     * @param {number} z 新的 z 坐标
     */
    handleChangeSpriteZ (z) {
        const vm = this.props.vm;
        if (!vm || !vm.runtime || !vm.runtime.getTargetById) return;
        const target = vm.runtime.getTargetById(this.props.editingTarget);
        if (!target || target.isStage) return;
        if (!target.sky3d || typeof target.sky3d !== 'object') target.sky3d = {};
        target.sky3d.z = Number.isFinite(z) ? z : 0;
        if (vm.emitTargetsUpdate) vm.emitTargetsUpdate(false);
        if (vm.runtime.emitProjectChanged) vm.runtime.emitProjectChanged();
    }
    handleDeleteSprite (id) {
        const restoreSprite = this.props.vm.deleteSprite(id);
        const restoreFun = () => restoreSprite().then(this.handleActivateBlocksTab);

        this.props.dispatchUpdateRestore({
            restoreFun: restoreFun,
            deletedItem: 'Sprite'
        });

    }
    handleToggleCheck (id) {
        const checked = new Set(this.state.checkedSprites);
        if (checked.has(id)) {
            checked.delete(id);
        } else {
            checked.add(id);
        }
        this.setState({checkedSprites: checked});
    }
    handleDeleteChecked () {
        this.setState({confirmDeleteOpen: true});
    }
    handleCancelDeleteChecked () {
        this.setState({confirmDeleteOpen: false});
    }
    handleConfirmDeleteChecked () {
        this.state.checkedSprites.forEach(id => {
            const sprite = this.props.vm.runtime.getTargetById(id);
            if (sprite) {
                this.props.vm.deleteSprite(id);
            }
        });
        this.setState({
            checkedSprites: new Set(),
            confirmDeleteOpen: false
        });
    }
    handleDuplicateSprite (id) {
        this.props.vm.duplicateSprite(id);
    }
    handleExportSprite (id) {
        const spriteName = this.props.vm.runtime.getTargetById(id).getName();
        const saveLink = document.createElement('a');
        document.body.appendChild(saveLink);

        this.props.vm.exportSprite(id).then(content => {
            downloadBlob(`${spriteName}.sprite3`, content);
        });
    }
    handleSelectSprite (id) {
        this.props.vm.setEditingTarget(id);
        if (this.props.stage && id !== this.props.stage.id) {
            this.props.onHighlightTarget(id);
        }
    }
    async handleSurpriseSpriteClick () {
        const spriteLibraryContent = await getSpriteLibrary();
        const surpriseSprites = spriteLibraryContent.filter(sprite =>
            (sprite.tags.indexOf('letters') === -1) && (sprite.tags.indexOf('numbers') === -1)
        );
        const item = surpriseSprites[Math.floor(Math.random() * surpriseSprites.length)];
        randomizeSpritePosition(item);
        this.props.vm.addSprite(JSON.stringify(item))
            .then(this.handleActivateBlocksTab);
    }
    handlePaintSpriteClick () {
        const formatMessage = this.props.intl.formatMessage;
        const emptyItem = emptySprite(
            formatMessage(sharedMessages.sprite, {index: 1}),
            formatMessage(sharedMessages.pop),
            formatMessage(sharedMessages.costume, {index: 1})
        );
        this.props.vm.addSprite(JSON.stringify(emptyItem)).then(() => {
            setTimeout(() => { // Wait for targets update to propagate before tab switching
                this.props.onActivateTab(COSTUMES_TAB_INDEX);
            });
        });
    }
    handleActivateBlocksTab () {
        this.props.onActivateTab(BLOCKS_TAB_INDEX);
    }
    handleNewSprite (spriteJSONString) {
        return this.props.vm.addSprite(spriteJSONString)
            .then(this.handleActivateBlocksTab)
            .catch(err => {
                log.error(err);
            });
    }
    /**
     * 新建 3D 角色：只给 3D / 混合项目用。
     * 3D 角色没有 2D 造型，直接以「空模型 + 立方体形状」进入场景。
     */
    handleNew3dSpriteClick () {
        const vm = this.props.vm;
        if (!vm || !vm.runtime.sky3d) return;
        const used = new Set(vm.runtime.targets
            .filter(target => target && !target.isStage)
            .map(target => (target.getName ? target.getName() : target.sprite.name)));
        let name = '3D角色';
        let index = 2;
        while (used.has(name)) {
            name = `3D角色${index++}`;
        }
        vm.addSprite(empty3dSprite(name))
            .then(() => {
                vm.emitTargetsUpdate(false);
            })
            .catch(err => {
                log.error(err);
                notificationCenter.show('新建 3D 角色失败，详见控制台日志', 'error', {duration: 6000});
            });
    }
    handleFileUploadClick () {
        this.fileInput.click();
    }
    handleBackdropFileUploadClick () {
        if (this.backdropFileInput) this.backdropFileInput.click();
    }
    /**
     * “新建背景”在 Scratch 的单舞台模型里就是给当前舞台增加背景，
     * 因此先选中舞台，再打开背景库。
     */
    handleNewBackdropLibrary () {
        if (this.props.stage && this.props.stage.id) {
            this.props.vm.setEditingTarget(this.props.stage.id);
        }
        this.props.onNewBackdropClick();
    }
    handleNewBackdrop (backdrops_, shouldActivateTab = true) {
        const backdrops = Array.isArray(backdrops_) ? backdrops_ : [backdrops_];
        return Promise.all(backdrops.map(backdrop =>
            this.props.vm.addBackdrop(backdrop.md5, backdrop)
        )).then(() => {
            if (shouldActivateTab) {
                this.props.onActivateTab(COSTUMES_TAB_INDEX);
            }
        });
    }
    handlePaintBackdropClick () {
        if (!this.props.stage || !this.props.stage.id) return;
        this.props.vm.setEditingTarget(this.props.stage.id);
        const name = this.props.intl.formatMessage(sharedMessages.backdrop, {index: 1});
        this.handleNewBackdrop(emptyCostume(name));
    }
    getHdUploadFitting () {
        try {
            if (!SettingsStore.getAddonEnabled('better-img-uploads')) return 'full';
            return SettingsStore.getAddonSetting('better-img-uploads', 'fitting') || 'full';
        } catch (error) {
            return 'full';
        }
    }
    async handleHdSpriteUpload (files) {
        if (!files || !files.length) return;
        if (!this.isHdUploadEnabled()) {
            this.uploadSpriteFiles(files);
            return;
        }
        const processed = await convertHdImageFiles(files, this.getHdUploadFitting());
        this.uploadSpriteFiles(processed);
    }
    async handleHdBackdropUpload (files) {
        if (!files || !files.length) return;
        if (!this.isHdUploadEnabled()) {
            this.uploadBackdropFiles(files);
            return;
        }
        const processed = await convertHdImageFiles(files, this.getHdUploadFitting());
        this.uploadBackdropFiles(processed);
    }
    isHdUploadEnabled () {
        try {
            return SettingsStore.getAddonEnabled('better-img-uploads');
        } catch (error) {
            return false;
        }
    }
    handleSpriteUpload (e) {
        this.uploadSpriteFiles(e.target.files);
    }
    uploadSpriteFiles (files) {
        if (!files || !files.length) return;
        const vm = this.props.vm;
        // 上传图片得到的一定是 2D 角色，纯 3D 项目里它没有模型可显示
        const verdict = canAccept({
            runtime: vm.runtime,
            payloadType: PAYLOAD.SPRITE,
            payload: 'ui'
        });
        if (!verdict.ok) {
            notificationCenter.show(reasonOf(verdict), 'warning', {duration: 6000});
            return;
        }
        this.props.onShowImporting();
        // handleFileUpload 只需要 files / value 两个字段，用普通对象承接高清转换后的文件列表。
        handleFileUpload({files, value: null}, (buffer, fileType, fileName, fileIndex, fileCount) => {
            spriteUpload(buffer, fileType, fileName, vm, newSprite => {
                this.handleNewSprite(newSprite)
                    .then(() => {
                        if (fileIndex === fileCount - 1) {
                            this.props.onCloseImporting();
                        }
                    })
                    .catch(this.props.onCloseImporting);
            }, this.props.onCloseImporting);
        }, this.props.onCloseImporting);
    }
    handleBackdropUpload (e) {
        this.uploadBackdropFiles(e.target.files);
    }
    uploadBackdropFiles (files) {
        if (!files || !files.length) return;
        const vm = this.props.vm;
        const stage = this.props.stage;
        if (!stage || !stage.id) return;
        this.props.onShowImporting();
        handleFileUpload({files, value: null}, (buffer, fileType, fileName, fileIndex, fileCount) => {
            costumeUpload(buffer, fileType, vm, vmCostumes => {
                vm.setEditingTarget(stage.id);
                vmCostumes.forEach((costume, i) => {
                    costume.name = `${fileName}${i ? i + 1 : ''}`;
                });
                this.handleNewBackdrop(vmCostumes)
                    .then(() => {
                        if (fileIndex === fileCount - 1) {
                            this.props.onCloseImporting();
                        }
                    })
                    .catch(this.props.onCloseImporting);
            }, this.props.onCloseImporting);
        }, this.props.onCloseImporting);
    }
    setFileInput (input) {
        this.fileInput = input;
    }
    setBackdropFileInput (input) {
        this.backdropFileInput = input;
    }
    handleBlockDragEnd (blocks) {
        if (this.props.hoveredTarget.sprite && this.props.hoveredTarget.sprite !== this.props.editingTarget) {
            // 积木拖到别的角色卡片上就是跨角色复制代码，必须先看两边空间
            if (!this.guard(this.props.hoveredTarget.sprite, PAYLOAD.CODE, blocks)) return;
            this.shareBlocks(blocks, this.props.hoveredTarget.sprite, this.props.editingTarget);
            this.props.onReceivedBlocks(true);
        }
    }
    shareBlocks (payload, targetId, optFromTargetId) {
        // Position the top-level block based on the scroll position.
        const centered = placeInViewport(payload, this.props.workspaceMetrics.targets[targetId], this.props.isRtl);
        return this.props.vm.shareBlocksToTarget(centered, targetId, optFromTargetId);
    }
    /**
     * 取角色对象（包装对象在 redux 里，舞台单独一份）。
     * @param {string} targetId 角色 id
     * @returns {object|null} 角色
     */
    targetById (targetId) {
        if (!targetId) return null;
        if (this.props.stage && this.props.stage.id === targetId) return this.props.stage;
        return this.props.sprites.filter(sprite => sprite.id === targetId)[0] || null;
    }
    /**
     * 背包角色拖进来之前先看它属于哪个空间。
     * `.sprite3` 就是个小 zip，里面有 project.json，角色自己的 space 写在里面。
     * @param {ArrayBuffer|Blob} sprite3Zip 角色包
     * @returns {Promise<*>} 允许时原样返回包，拒绝时返回 null
     */
    checkSpriteSpace (sprite3Zip) {
        if (!sprite3Zip) return Promise.resolve(null);
        return JSZip.loadAsync(sprite3Zip)
            .then(zip => {
                const manifest = zip.file('project.json');
                if (!manifest) return null;
                return manifest.async('string');
            })
            .then(text => {
                if (!text) return sprite3Zip;
                let space = null;
                try {
                    const json = JSON.parse(text);
                    const sprite = json.targets && json.targets[0];
                    space = (sprite && sprite.space) || null;
                } catch (e) {
                    space = null;
                }
                if (!this.guard(null, PAYLOAD.SPRITE, space)) return null;
                return sprite3Zip;
            })
            .catch(() => sprite3Zip);
    }
    /**
     * 空间闸门：所有往角色里塞东西的投放都先过这里。
     * @param {string} targetId 目标角色 id
     * @param {string} payloadType 载荷类型
     * @param {*} payload 载荷
     * @returns {boolean} 是否允许继续
     */
    guard (targetId, payloadType, payload) {
        const verdict = canAccept({
            target: this.targetById(targetId),
            runtime: this.props.vm.runtime,
            payloadType: payloadType,
            payload: payload
        });
        if (verdict.ok) return true;
        // 拒绝必须说清原因，静默丢弃是最坏结果
        notificationCenter.show(reasonOf(verdict), 'warning', {duration: 6000});
        return false;
    }
    handleDrop (dragInfo) {
        const {sprite: targetId} = this.props.hoveredTarget;
        if (dragInfo.dragType === DragConstants.SPRITE) {
            // 背景板行也使用 SPRITE 拖拽类型来投放到积木区；
            // 拖到角色列表上时不能把它当成角色重排（舞台始终固定在索引 0）。
            if (this.props.stage && dragInfo.payload === this.props.stage.id) return;
            // Add one to both new and target index because we are not counting/moving the stage
            this.props.vm.reorderTarget(dragInfo.index + 1, dragInfo.newIndex + 1);
        } else if (dragInfo.dragType === DragConstants.BACKPACK_SPRITE) {
            // TODO storage does not have a way of loading zips right now, and may never need it.
            // So for now just grab the zip manually.
            fetchSprite(dragInfo.payload.bodyUrl)
                .then(sprite3Zip => this.checkSpriteSpace(sprite3Zip))
                .then(allowed => {
                    if (allowed) return this.props.vm.addSprite(allowed);
                    return null;
                });
        } else if (targetId) {
            // Something is being dragged over one of the sprite tiles or the backdrop.
            // Dropping assets like sounds and costumes duplicate the asset on the
            // hovered target. Shared costumes also become the current costume on that target.
            // However, dropping does not switch the editing target or activate that editor tab.
            // This is based on 2.0 behavior, but seems like it keeps confusing switching to a minimum.
            // it allows the user to share multiple things without switching back and forth.
            if (dragInfo.dragType === DragConstants.COSTUME) {
                if (!this.guard(targetId, PAYLOAD.COSTUME)) return;
                this.props.vm.shareCostumeToTarget(dragInfo.index, targetId);
            } else if (targetId && dragInfo.dragType === DragConstants.SOUND) {
                this.props.vm.shareSoundToTarget(dragInfo.index, targetId);
            } else if (dragInfo.dragType === DragConstants.BACKPACK_COSTUME) {
                // In scratch 2, this only creates a new sprite from the costume.
                // We may be able to handle both kinds of drops, depending on where
                // the drop happens. For now, just add the costume.
                if (!this.guard(targetId, PAYLOAD.COSTUME)) return;
                this.props.vm.addCostume(dragInfo.payload.body, {
                    name: dragInfo.payload.name
                }, targetId);
            } else if (dragInfo.dragType === DragConstants.BACKPACK_SOUND) {
                this.props.vm.addSound({
                    md5: dragInfo.payload.body,
                    name: dragInfo.payload.name
                }, targetId);
            } else if (dragInfo.dragType === DragConstants.BACKPACK_CODE) {
                fetchCode(dragInfo.payload.bodyUrl)
                    .then(blocks => {
                        if (!this.guard(targetId, PAYLOAD.CODE, blocks)) return null;
                        return this.shareBlocks(blocks, targetId);
                    })
                    .then(result => {
                        if (result === null) return null;
                        return this.props.vm.refreshWorkspace();
                    });
            }
        }
    }
    render () {
        /* eslint-disable no-unused-vars */
        const {
            dispatchUpdateRestore,
            intl,
            isRtl,
            onActivateTab,
            onCloseImporting,
            onHighlightTarget,
            onNewBackdropClick,
            onReceivedBlocks,
            onShowImporting,
            workspaceMetrics,
            ...componentProps
        } = this.props;
        /* eslint-enable no-unused-vars */
        const checkedCount = this.state.checkedSprites.size;
        return (
            <React.Fragment>
                <TargetPaneComponent
                    {...componentProps}
                    checkedCount={checkedCount}
                    checkedItems={this.state.checkedSprites}
                    backdropFileInput={this.setBackdropFileInput}
                    fileInputRef={this.setFileInput}
                    onActivateBlocksTab={this.handleActivateBlocksTab}
                    onChangeSpriteDirection={this.handleChangeSpriteDirection}
                    onChangeSpriteName={this.handleChangeSpriteName}
                    onChangeSpriteRotationStyle={this.handleChangeSpriteRotationStyle}
                    onChangeSpriteSize={this.handleChangeSpriteSize}
                    onChangeSpriteVisibility={this.handleChangeSpriteVisibility}
                    onChangeSpriteX={this.handleChangeSpriteX}
                    onChangeSpriteY={this.handleChangeSpriteY}
                    onChangeSpriteZ={this.handleChangeSpriteZ}
                    onCheckToggle={this.handleToggleCheck}
                    onDeleteChecked={checkedCount > 0 ? this.handleDeleteChecked : null}
                    onDeleteSprite={this.handleDeleteSprite}
                    onDrop={this.handleDrop}
                    onDuplicateSprite={this.handleDuplicateSprite}
                    onExportSprite={this.handleExportSprite}
                    onFileUploadClick={this.handleFileUploadClick}
                    onBackdropFileUploadClick={this.handleBackdropFileUploadClick}
                    onBackdropUpload={this.handleBackdropUpload}
                    onHdSpriteUpload={this.handleHdSpriteUpload}
                    onHdBackdropUpload={this.handleHdBackdropUpload}
                    onNew3dSpriteClick={this.props.vm.runtime.sky3d ? this.handleNew3dSpriteClick : null}
                    onNewBackdropClick={this.handleNewBackdropLibrary}
                    onPaintSpriteClick={this.handlePaintSpriteClick}
                    onPaintBackdropClick={this.handlePaintBackdropClick}
                    onSelectSprite={this.handleSelectSprite}
                    onSpriteUpload={this.handleSpriteUpload}
                    onSurpriseSpriteClick={this.handleSurpriseSpriteClick}
                />
                {this.state.confirmDeleteOpen ? (
                    <ConfirmDialog
                        title={intl.formatMessage(messages.deleteCheckedTitle)}
                        message={intl.formatMessage(messages.deleteCheckedMessage, {count: checkedCount})}
                        onCancel={this.handleCancelDeleteChecked}
                        onConfirm={this.handleConfirmDeleteChecked}
                        uiTheme={this.props.uiTheme}
                    />
                ) : null}
            </React.Fragment>
        );
    }
}

const {
    onSelectSprite, // eslint-disable-line no-unused-vars
    onActivateBlocksTab, // eslint-disable-line no-unused-vars
    ...targetPaneProps
} = TargetPaneComponent.propTypes;

TargetPane.propTypes = {
    intl: intlShape.isRequired,
    onCloseImporting: PropTypes.func,
    onShowImporting: PropTypes.func,
    ...targetPaneProps
};

const mapStateToProps = state => ({
    editingTarget: state.scratchGui.targets.editingTarget,
    hoveredTarget: state.scratchGui.hoveredTarget,
    isRtl: state.locales.isRtl,
    spriteLibraryVisible: state.scratchGui.modals.spriteLibrary,
    sprites: state.scratchGui.targets.sprites,
    stage: state.scratchGui.targets.stage,
    raiseSprites: state.scratchGui.blockDrag,
    spritePaneStyle: state.scratchGui.spritePaneStyle,
    uiTheme: state.scratchGui.uiTheme,
    workspaceMetrics: state.scratchGui.workspaceMetrics
});

const mapDispatchToProps = dispatch => ({
    onNewSpriteClick: e => {
        // ActionMenu 会传事件，顶部“新建”下拉是普通按钮、不传事件；
        // 这里兼容两种入口，避免 e.preventDefault 直接报错。
        if (e && e.preventDefault) e.preventDefault();
        dispatch(openSpriteLibrary());
    },
    onNewBackdropClick: () => {
        dispatch(openBackdropLibrary());
    },
    onStageDrag: data => {
        dispatch(updateAssetDrag(data));
    },
    onRequestCloseSpriteLibrary: () => {
        dispatch(closeSpriteLibrary());
    },
    onActivateTab: tabIndex => {
        dispatch(activateTab(tabIndex));
    },
    onReceivedBlocks: receivedBlocks => {
        dispatch(setReceivedBlocks(receivedBlocks));
    },
    dispatchUpdateRestore: restoreState => {
        dispatch(setRestore(restoreState));
    },
    onHighlightTarget: id => {
        dispatch(highlightTarget(id));
    },
    onCloseImporting: () => dispatch(closeAlertWithId('importingAsset')),
    onShowImporting: () => dispatch(showStandardAlert('importingAsset'))
});

const mergeProps = (stateProps, dispatchProps, ownProps) => {
    const isSkyEditor = stateProps.uiTheme === 'sky-editor';
    return {
        ...ownProps,
        ...stateProps,
        ...dispatchProps,
        onNewSpriteClick: e => {
            if (isSkyEditor) {
                if (e && e.preventDefault) e.preventDefault();
                openSkyMods({tab: 'assets', assetType: 'sprites'});
                return;
            }
            dispatchProps.onNewSpriteClick(e);
        },
        onNewBackdropClick: e => {
            if (isSkyEditor) {
                if (e && e.preventDefault) e.preventDefault();
                openSkyMods({tab: 'assets', assetType: 'backdrops'});
                return;
            }
            dispatchProps.onNewBackdropClick(e);
        }
    };
};

export default injectIntl(connect(
    mapStateToProps,
    mapDispatchToProps,
    mergeProps
)(TargetPane));
