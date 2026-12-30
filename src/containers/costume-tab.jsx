import PropTypes from 'prop-types';
import React from 'react';
import bindAll from 'lodash.bindall';
import {defineMessages, intlShape, injectIntl} from 'react-intl';
import VM from 'scratch-vm';

import AssetPanel from '../components/asset-panel/asset-panel.jsx';
import PaintEditorWrapper from './paint-editor-wrapper.jsx';
import Sky3dPaint from '../components/sky-3d/sky-3d-paint.jsx';
import ConfirmDialog from '../Theme/sky-editor/components/confirm-dialog/confirm-dialog.jsx';
import {connect} from 'react-redux';
import {handleFileUpload, costumeUpload} from '../lib/file-uploader.js';
import errorBoundaryHOC from '../lib/error-boundary-hoc.jsx';
import {is3dTarget} from '../lib/sky-space.js';
import {canAccept, reasonOf, PAYLOAD} from '../lib/space-gate';
import notificationCenter from '../lib/sky-notification-center.js';
import DragConstants from '../lib/drag-constants';
import {emptyCostume} from '../lib/empty-assets';
import sharedMessages from '../lib/shared-messages';
import downloadBlob from '../lib/download-blob';
// SKYEditor 主题下「声音」页已替换为音乐编辑器窗口：打开声音页统一走音乐窗口入口
import {activateSoundsPage} from '../lib/sky-music-entry.js';
import {openSkyMods} from '../lib/sky-mods.js';

import {
    openCostumeLibrary,
    openBackdropLibrary
} from '../reducers/modals';

import {setRestore} from '../reducers/restore-deletion';
import {showStandardAlert, closeAlertWithId} from '../reducers/alerts';

import addLibraryBackdropIcon from '../components/asset-panel/icon--add-backdrop-lib.svg';
import addLibraryCostumeIcon from '../components/asset-panel/icon--add-costume-lib.svg';
import fileUploadIcon from '../components/action-menu/icon--file-upload.svg';
import paintIcon from '../components/action-menu/icon--paint.svg';
import surpriseIcon from '../components/action-menu/icon--surprise.svg';
import searchIcon from '../components/action-menu/icon--search.svg';

import {getCostumeLibrary, getBackdropLibrary} from '../lib/libraries/tw-async-libraries';

let messages = defineMessages({
    addLibraryBackdropMsg: {
        defaultMessage: 'Choose a Backdrop',
        description: 'Button to add a backdrop in the editor tab',
        id: 'gui.costumeTab.addBackdropFromLibrary'
    },
    addLibraryCostumeMsg: {
        defaultMessage: 'Choose a Costume',
        description: 'Button to add a costume in the editor tab',
        id: 'gui.costumeTab.addCostumeFromLibrary'
    },
    addBlankCostumeMsg: {
        defaultMessage: 'Paint',
        description: 'Button to add a blank costume in the editor tab',
        id: 'gui.costumeTab.addBlankCostume'
    },
    addSurpriseCostumeMsg: {
        defaultMessage: 'Surprise',
        description: 'Button to add a surprise costume in the editor tab',
        id: 'gui.costumeTab.addSurpriseCostume'
    },
    addFileBackdropMsg: {
        defaultMessage: 'Upload Backdrop',
        description: 'Button to add a backdrop by uploading a file in the editor tab',
        id: 'gui.costumeTab.addFileBackdrop'
    },
    addFileCostumeMsg: {
        defaultMessage: 'Upload Costume',
        description: 'Button to add a costume by uploading a file in the editor tab',
        id: 'gui.costumeTab.addFileCostume'
    },
    deleteCheckedTitle: {
        defaultMessage: '删除已勾选的造型/背景',
        description: 'Title of the confirm dialog for deleting checked costumes',
        id: 'gui.costumeTab.deleteCheckedTitle'
    },
    deleteCheckedMessage: {
        defaultMessage: '确定要删除已勾选的 {count} 项吗？此操作不可撤销。',
        description: 'Message of the confirm dialog for deleting checked costumes',
        id: 'gui.costumeTab.deleteCheckedMessage'
    }
});

messages = {...messages, ...sharedMessages};

class CostumeTab extends React.Component {
    constructor (props) {
        super(props);
        bindAll(this, [
            'handleSelectCostume',
            'handleDeleteCostume',
            'handleDeleteChecked',
            'handleDuplicateCostume',
            'handleExportCostume',
            'handleNewCostume',
            'handleNewBlankCostume',
            'handleSurpriseCostume',
            'handleSurpriseBackdrop',
            'handleFileUploadClick',
            'handleCostumeUpload',
            'handleDrop',
            'handleToggleCheck',
            'handleCancelDeleteChecked',
            'handleConfirmDeleteChecked',
            'setFileInput'
        ]);
        const {
            editingTarget,
            sprites,
            stage
        } = props;
        const target = editingTarget && sprites[editingTarget] ? sprites[editingTarget] : stage;
        if (target && target.currentCostume) {
            this.state = {
                selectedCostumeIndex: target.currentCostume,
                checkedCostumes: new Set(),
                confirmDeleteOpen: false
            };
        } else {
            this.state = {
                selectedCostumeIndex: 0,
                checkedCostumes: new Set(),
                confirmDeleteOpen: false
            };
        }
    }
    componentDidMount () {
        this.applyAssetFocusRequest(null);
    }
    componentDidUpdate (prevProps) {
        this.applyAssetFocusRequest(prevProps.assetFocusRequest);
    }
    // 文件管理「编辑图片」会请求选中某个造型/背景。请求只在
    // token 变化时执行；同一请求引发的 setState 不会再次触发选中逻辑。
    applyAssetFocusRequest (previousRequest) {
        const request = this.props.assetFocusRequest;
        if (!request || !request.token) return;
        if (previousRequest && previousRequest.token === request.token) return;
        if (request.targetId && request.targetId !== this.props.editingTarget) return;
        const target = this.props.vm && this.props.vm.editingTarget;
        const costumes = (target && target.sprite && target.sprite.costumes) || [];
        const index = request.assetIndex;
        if (!Number.isInteger(index) || !costumes[index]) return;
        if (target.currentCostume !== index && typeof target.setCostume === 'function') {
            target.setCostume(index);
        }
        if (this.state.selectedCostumeIndex !== index) {
            this.setState({selectedCostumeIndex: index});
        }
    }
    componentWillReceiveProps (nextProps) {
        const {
            editingTarget,
            sprites,
            stage
        } = nextProps;

        const target = editingTarget && sprites[editingTarget] ? sprites[editingTarget] : stage;
        if (!target || !target.costumes) {
            return;
        }

        if (this.props.editingTarget === editingTarget) {
            // If costumes have been added or removed, change costumes to the editing target's
            // current costume.
            const oldTarget = this.props.sprites[editingTarget] ?
                this.props.sprites[editingTarget] : this.props.stage;
            // @todo: Find and switch to the index of the costume that is new. This is blocked by
            // https://github.com/LLK/scratch-vm/issues/967
            // Right now, you can land on the wrong costume if a costume changing script is running.
            if (oldTarget.costumeCount !== target.costumeCount) {
                this.setState({selectedCostumeIndex: target.currentCostume});
            }
        } else {
            // If switching editing targets, update the costume index
            this.setState({selectedCostumeIndex: target.currentCostume});
        }
    }
    handleSelectCostume (costumeIndex) {
        this.props.vm.editingTarget.setCostume(costumeIndex);
        this.setState({selectedCostumeIndex: costumeIndex});
    }
    handleDeleteCostume (costumeIndex) {
        const restoreCostumeFun = this.props.vm.deleteCostume(costumeIndex);
        this.props.dispatchUpdateRestore({
            restoreFun: restoreCostumeFun,
            deletedItem: 'Costume'
        });
    }
    handleToggleCheck (costumeIndex) {
        const checked = new Set(this.state.checkedCostumes);
        if (checked.has(costumeIndex)) {
            checked.delete(costumeIndex);
        } else {
            checked.add(costumeIndex);
        }
        this.setState({checkedCostumes: checked});
    }
    handleDeleteChecked () {
        this.setState({confirmDeleteOpen: true});
    }
    handleCancelDeleteChecked () {
        this.setState({confirmDeleteOpen: false});
    }
    handleConfirmDeleteChecked () {
        // Delete from the largest index to the smallest to keep indices valid
        const indexes = [...this.state.checkedCostumes].sort((a, b) => b - a);
        indexes.forEach(index => {
            if (this.props.vm.editingTarget.sprite.costumes[index]) {
                this.props.vm.deleteCostume(index);
            }
        });
        this.setState({
            checkedCostumes: new Set(),
            confirmDeleteOpen: false,
            selectedCostumeIndex: 0
        });
    }
    handleDuplicateCostume (costumeIndex) {
        this.props.vm.duplicateCostume(costumeIndex);
    }
    handleExportCostume (costumeIndex) {
        const item = this.props.vm.editingTarget.sprite.costumes[costumeIndex];
        const blob = new Blob([
            this.props.vm.getExportedCostume(item)
        ], {type: item.asset.assetType.contentType});
        downloadBlob(`${item.name}.${item.asset.dataFormat}`, blob);
    }
    handleNewCostume (costume, fromCostumeLibrary, targetId) {
        const costumes = Array.isArray(costume) ? costume : [costume];

        return Promise.all(costumes.map(c => {
            if (fromCostumeLibrary) {
                return this.props.vm.addCostumeFromLibrary(c.md5, c);
            }
            // If targetId is falsy, VM should default it to editingTarget.id
            // However, targetId should be provided to prevent #5876,
            // if making new costume takes a while
            return this.props.vm.addCostume(c.md5, c, targetId);
        }));
    }
    handleNewBlankCostume () {
        const name = this.props.vm.editingTarget.isStage ?
            this.props.intl.formatMessage(messages.backdrop, {index: 1}) :
            this.props.intl.formatMessage(messages.costume, {index: 1});
        this.handleNewCostume(emptyCostume(name));
    }
    async handleSurpriseCostume () {
        const costumeLibraryContent = await getCostumeLibrary();
        const item = costumeLibraryContent[Math.floor(Math.random() * costumeLibraryContent.length)];
        const vmCostume = {
            name: item.name,
            md5: item.md5ext,
            rotationCenterX: item.rotationCenterX,
            rotationCenterY: item.rotationCenterY,
            bitmapResolution: item.bitmapResolution,
            skinId: null
        };
        this.handleNewCostume(vmCostume, true /* fromCostumeLibrary */);
    }
    async handleSurpriseBackdrop () {
        const backdropLibraryContent = await getBackdropLibrary();
        const item = backdropLibraryContent[Math.floor(Math.random() * backdropLibraryContent.length)];
        const vmCostume = {
            name: item.name,
            md5: item.md5ext,
            rotationCenterX: item.rotationCenterX,
            rotationCenterY: item.rotationCenterY,
            bitmapResolution: item.bitmapResolution,
            skinId: null
        };
        this.handleNewCostume(vmCostume);
    }
    handleCostumeUpload (e) {
        const vm = this.props.vm;
        const targetId = this.props.vm.editingTarget.id;
        this.props.onShowImporting();
        handleFileUpload(e.target, (buffer, fileType, fileName, fileIndex, fileCount) => {
            costumeUpload(buffer, fileType, vm, vmCostumes => {
                vmCostumes.forEach((costume, i) => {
                    costume.name = `${fileName}${i ? i + 1 : ''}`;
                });
                this.handleNewCostume(vmCostumes, false, targetId).then(() => {
                    if (fileIndex === fileCount - 1) {
                        this.props.onCloseImporting();
                    }
                });
            }, this.props.onCloseImporting);
        }, this.props.onCloseImporting);
    }
    handleFileUploadClick () {
        this.fileInput.click();
    }
    /**
     * 空间闸门：造型只能进界面层角色。
     * @param {string} payloadType 载荷类型
     * @returns {boolean} 是否允许
     */
    canAcceptHere (payloadType) {
        const target = this.props.vm.editingTarget;
        const verdict = canAccept({
            target: target,
            runtime: this.props.vm.runtime,
            payloadType: payloadType
        });
        if (verdict.ok) return true;
        notificationCenter.show(reasonOf(verdict), 'warning', {duration: 6000});
        return false;
    }
    handleDrop (dropInfo) {
        if (dropInfo.dragType === DragConstants.COSTUME) {
            const sprite = this.props.vm.editingTarget.sprite;
            const activeCostume = sprite.costumes[this.state.selectedCostumeIndex];
            this.props.vm.reorderCostume(this.props.vm.editingTarget.id,
                dropInfo.index, dropInfo.newIndex);
            this.setState({selectedCostumeIndex: sprite.costumes.indexOf(activeCostume)});
        } else if (dropInfo.dragType === DragConstants.BACKPACK_COSTUME) {
            // 造型只属于界面层，3D 角色（内容层）没有造型
            if (!this.canAcceptHere(PAYLOAD.COSTUME)) return;
            this.props.vm.addCostume(dropInfo.payload.body, {
                name: dropInfo.payload.name
            });
        } else if (dropInfo.dragType === DragConstants.BACKPACK_SOUND) {
            this.props.onActivateSoundsTab();
            this.props.vm.addSound({
                md5: dropInfo.payload.body,
                name: dropInfo.payload.name
            });
        }
    }
    setFileInput (input) {
        this.fileInput = input;
    }
    formatCostumeDetails (size, optResolution) {
        // If no resolution is given, assume that the costume is an SVG
        const resolution = optResolution ? optResolution : 1;
        // Convert size to stage units by dividing by resolution
        // Round up width and height for scratch-flash compatibility
        // https://github.com/LLK/scratch-flash/blob/9fbac92ef3d09ceca0c0782f8a08deaa79e4df69/src/ui/media/MediaInfo.as#L224-L237
        return `${Math.ceil(size[0] / resolution)} x ${Math.ceil(size[1] / resolution)}`;
    }
    render () {
        const {
            costumePaneStyle,
            dispatchUpdateRestore, // eslint-disable-line no-unused-vars
            intl,
            isRtl,
            onNewLibraryBackdropClick,
            onNewLibraryCostumeClick,
            onOpenInFileManager,
            vm
        } = this.props;

        if (!vm.editingTarget) {
            return null;
        }

        const isStage = vm.editingTarget.isStage;
        const target = vm.editingTarget.sprite;

        // 造型页按角色空间分派，不再按"项目是不是 3D"一刀切：
        //   3D 角色 → 3D 画室（建模 + 模型导入 + 材质灯光）
        //   2D 角色 / 舞台 → 原来的 2D 造型、背景编辑
        // 纯 3D 项目里所有角色都被判为 content，行为与改动前一致。
        if (!isStage && is3dTarget(vm.editingTarget, vm.runtime)) {
            return (
                <div
                    style={{
                        display: 'flex',
                        flex: '1 1 auto',
                        minHeight: 0,
                        minWidth: 0,
                        width: '100%'
                    }}
                >
                    <Sky3dPaint
                        focusRequest={this.props.sky3dFocusRequest}
                        vm={vm}
                    />
                </div>
            );
        }

        const addLibraryMessage = isStage ? messages.addLibraryBackdropMsg : messages.addLibraryCostumeMsg;
        const addFileMessage = isStage ? messages.addFileBackdropMsg : messages.addFileCostumeMsg;
        const addSurpriseFunc = isStage ? this.handleSurpriseBackdrop : this.handleSurpriseCostume;
        const addLibraryFunc = isStage ? onNewLibraryBackdropClick : onNewLibraryCostumeClick;
        const addLibraryIcon = isStage ? addLibraryBackdropIcon : addLibraryCostumeIcon;

        const costumeData = target.costumes ? target.costumes.map(costume => ({
            name: costume.name,
            asset: costume.asset,
            details: costume.size ? this.formatCostumeDetails(costume.size, costume.bitmapResolution) : null,
            dragPayload: costume
        })) : [];
        const checkedCount = this.state.checkedCostumes.size;
        return (
            <AssetPanel
                buttons={[
                    {
                        title: intl.formatMessage(addLibraryMessage),
                        img: addLibraryIcon,
                        onClick: addLibraryFunc
                    },
                    {
                        title: intl.formatMessage(addFileMessage),
                        img: fileUploadIcon,
                        onClick: this.handleFileUploadClick,
                        fileAccept: '.svg, .png, .bmp, .jpg, .jpeg, .jfif, .webp, .gif',
                        fileChange: this.handleCostumeUpload,
                        fileInput: this.setFileInput,
                        fileMultiple: true
                    },
                    {
                        title: intl.formatMessage(messages.addSurpriseCostumeMsg),
                        img: surpriseIcon,
                        onClick: addSurpriseFunc
                    },
                    {
                        title: intl.formatMessage(messages.addBlankCostumeMsg),
                        img: paintIcon,
                        onClick: this.handleNewBlankCostume
                    },
                    {
                        title: intl.formatMessage(addLibraryMessage),
                        img: searchIcon,
                        onClick: addLibraryFunc
                    }
                ]}
                checkedItems={this.state.checkedCostumes}
                checkedCount={checkedCount}
                dragType={DragConstants.COSTUME}
                isRtl={isRtl}
                items={costumeData}
                selectedItemIndex={this.state.selectedCostumeIndex}
                onCheckToggle={this.handleToggleCheck}
                onDeleteChecked={checkedCount > 0 ? this.handleDeleteChecked : null}
                onDeleteClick={target && target.costumes && target.costumes.length > 1 ?
                    this.handleDeleteCostume : null}
                onDrop={this.handleDrop}
                onDuplicateClick={this.handleDuplicateCostume}
                onExportClick={this.handleExportCostume}
                onItemClick={this.handleSelectCostume}
                onOpenInFileManager={onOpenInFileManager ?
                    index => onOpenInFileManager('costume', index) :
                    null}
                variant={costumePaneStyle === 'se' ? 'se' : null}
            >
                {target.costumes ?
                    <PaintEditorWrapper
                        selectedCostumeIndex={this.state.selectedCostumeIndex}
                    /> :
                    null
                }
                {this.state.confirmDeleteOpen ? (
                    <ConfirmDialog
                        title={intl.formatMessage(messages.deleteCheckedTitle)}
                        message={intl.formatMessage(messages.deleteCheckedMessage, {count: checkedCount})}
                        onCancel={this.handleCancelDeleteChecked}
                        onConfirm={this.handleConfirmDeleteChecked}
                        uiTheme={this.props.uiTheme}
                    />
                ) : null}
            </AssetPanel>
        );
    }
}

CostumeTab.propTypes = {
    assetFocusRequest: PropTypes.shape({
        targetId: PropTypes.string,
        assetType: PropTypes.string,
        assetIndex: PropTypes.number,
        token: PropTypes.number
    }),
    sky3dFocusRequest: PropTypes.shape({
        targetId: PropTypes.string,
        assetType: PropTypes.string,
        modelIndex: PropTypes.number,
        textureIndex: PropTypes.number,
        token: PropTypes.number
    }),
    costumePaneStyle: PropTypes.string,
    dispatchUpdateRestore: PropTypes.func,
    editingTarget: PropTypes.string,
    intl: intlShape,
    isRtl: PropTypes.bool,
    onActivateSoundsTab: PropTypes.func.isRequired,
    onCloseImporting: PropTypes.func.isRequired,
    onNewLibraryBackdropClick: PropTypes.func.isRequired,
    onNewLibraryCostumeClick: PropTypes.func.isRequired,
    onOpenInFileManager: PropTypes.func,
    onShowImporting: PropTypes.func.isRequired,
    sprites: PropTypes.shape({
        id: PropTypes.shape({
            costumes: PropTypes.arrayOf(PropTypes.shape({
                url: PropTypes.string,
                name: PropTypes.string.isRequired,
                skinId: PropTypes.number
            }))
        })
    }),
    stage: PropTypes.shape({
        sounds: PropTypes.arrayOf(PropTypes.shape({
            name: PropTypes.string.isRequired
        }))
    }),
    uiTheme: PropTypes.string,
    vm: PropTypes.instanceOf(VM)
};

const mapStateToProps = state => ({
    editingTarget: state.scratchGui.targets.editingTarget,
    isRtl: state.locales.isRtl,
    sprites: state.scratchGui.targets.sprites,
    stage: state.scratchGui.targets.stage,
    dragging: state.scratchGui.assetDrag.dragging,
    costumePaneStyle: state.scratchGui.costumePaneStyle,
    uiTheme: state.scratchGui.uiTheme
});

const mapDispatchToProps = dispatch => ({
    onActivateSoundsTab: () => activateSoundsPage(dispatch),
    onNewLibraryBackdropClick: e => {
        e.preventDefault();
        dispatch(openBackdropLibrary());
    },
    onNewLibraryCostumeClick: e => {
        e.preventDefault();
        dispatch(openCostumeLibrary());
    },
    dispatchUpdateRestore: restoreState => {
        dispatch(setRestore(restoreState));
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
        onNewLibraryBackdropClick: e => {
            if (e && e.preventDefault) e.preventDefault();
            if (isSkyEditor) {
                openSkyMods({tab: 'assets', assetType: 'backdrops'});
                return;
            }
            dispatchProps.onNewLibraryBackdropClick(e);
        },
        onNewLibraryCostumeClick: e => {
            if (e && e.preventDefault) e.preventDefault();
            if (isSkyEditor) {
                openSkyMods({tab: 'assets', assetType: 'costumes'});
                return;
            }
            dispatchProps.onNewLibraryCostumeClick(e);
        }
    };
};

export default errorBoundaryHOC('Costume Tab')(
    injectIntl(connect(
        mapStateToProps,
        mapDispatchToProps,
        mergeProps
    )(CostumeTab))
);
