import PropTypes from 'prop-types';
import React from 'react';

import VM from 'scratch-vm';

import SpriteLibrary from '../../containers/sprite-library.jsx';
import SpriteSelectorComponent from '../sprite-selector/sprite-selector.jsx';
import StageSelector from '../../containers/stage-selector.jsx';
import {STAGE_DISPLAY_SIZES} from '../../lib/layout-constants';

import styles from './target-pane.css';

/*
 * Pane that contains the sprite selector, sprite info, stage selector,
 * and the new sprite, costume and backdrop buttons
 * @param {object} props Props for the component
 * @returns {React.Component} rendered component
 */
const TargetPane = ({
    checkedCount,
    checkedItems,
    editingTarget,
    fileInputRef,
    backdropFileInput,
    hoveredTarget,
    spriteLibraryVisible,
    onActivateBlocksTab,
    onChangeSpriteDirection,
    onChangeSpriteName,
    onChangeSpriteRotationStyle,
    onChangeSpriteSize,
    onChangeSpriteVisibility,
    onChangeSpriteX,
    onChangeSpriteY,
    onChangeSpriteZ,
    onCheckToggle,
    onDeleteChecked,
    onDeleteSprite,
    onDrop,
    onDuplicateSprite,
    onExportSprite,
    onFileUploadClick,
    onBackdropFileUploadClick,
    onBackdropUpload,
    onHdSpriteUpload,
    onHdBackdropUpload,
    onNewSpriteClick,
    onNew3dSpriteClick,
    onNewBackdropClick,
    onOpenInFileManager,
    onStageDrag,
    onPaintSpriteClick,
    onPaintBackdropClick,
    onRequestCloseSpriteLibrary,
    onSelectSprite,
    onSpriteUpload,
    onSurpriseSpriteClick,
    raiseSprites,
    stage,
    stageSize,
    sprites,
    spritePaneStyle,
    vm,
    ...componentProps
}) => (
    <div
        className={styles.targetPane}
        {...componentProps}
    >

        <SpriteSelectorComponent
            checkedCount={checkedCount}
            checkedItems={checkedItems}
            editingTarget={editingTarget}
            hoveredTarget={hoveredTarget}
            raised={raiseSprites}
            selectedId={editingTarget}
            backdropFileInput={backdropFileInput}
            spriteFileInput={fileInputRef}
            spritePaneStyle={spritePaneStyle}
            sprites={sprites}
            stage={stage}
            stageSize={stageSize}
            onChangeSpriteDirection={onChangeSpriteDirection}
            onChangeSpriteName={onChangeSpriteName}
            onChangeSpriteRotationStyle={onChangeSpriteRotationStyle}
            onChangeSpriteSize={onChangeSpriteSize}
            onChangeSpriteVisibility={onChangeSpriteVisibility}
            onChangeSpriteX={onChangeSpriteX}
            onChangeSpriteY={onChangeSpriteY}
            onChangeSpriteZ={onChangeSpriteZ}
            onCheckToggle={onCheckToggle}
            onDeleteChecked={onDeleteChecked}
            onDeleteSprite={onDeleteSprite}
            onDrop={onDrop}
            onDuplicateSprite={onDuplicateSprite}
            onExportSprite={onExportSprite}
            onFileUploadClick={onFileUploadClick}
            onBackdropFileUploadClick={onBackdropFileUploadClick}
            onBackdropUpload={onBackdropUpload}
            onHdSpriteUpload={onHdSpriteUpload}
            onHdBackdropUpload={onHdBackdropUpload}
            onNewSpriteClick={onNewSpriteClick}
            onNew3dSpriteClick={onNew3dSpriteClick}
            onNewBackdropClick={onNewBackdropClick}
            onOpenInFileManager={onOpenInFileManager}
            onStageDrag={onStageDrag}
            onPaintSpriteClick={onPaintSpriteClick}
            onPaintBackdropClick={onPaintBackdropClick}
            onSelectSprite={onSelectSprite}
            onSpriteUpload={onSpriteUpload}
            onSurpriseSpriteClick={onSurpriseSpriteClick}
        />
        {spritePaneStyle === 'se' ? null : (
            <div className={styles.stageSelectorWrapper}>
                {stage.id && (
                    <StageSelector
                        asset={stage.costume && stage.costume.asset}
                        backdropCount={stage.costumeCount}
                        data-sky-drop-target={stage.id}
                        id={stage.id}
                        selected={stage.id === editingTarget}
                        onSelect={onSelectSprite}
                    />
                )}
                <div>
                    {spriteLibraryVisible ? (
                        <SpriteLibrary
                            vm={vm}
                            onActivateBlocksTab={onActivateBlocksTab}
                            onRequestClose={onRequestCloseSpriteLibrary}
                        />
                    ) : null}
                </div>
            </div>
        )}
        {spritePaneStyle === 'se' && spriteLibraryVisible ? (
            <SpriteLibrary
                vm={vm}
                onActivateBlocksTab={onActivateBlocksTab}
                onRequestClose={onRequestCloseSpriteLibrary}
            />
        ) : null}
    </div>
);

const spriteShape = PropTypes.shape({
    costume: PropTypes.shape({
        // asset is defined in scratch-storage's Asset.js
        asset: PropTypes.object, // eslint-disable-line react/forbid-prop-types
        url: PropTypes.string,
        name: PropTypes.string.isRequired,
        // The following are optional because costumes uploaded from disk
        // will not have these properties available
        bitmapResolution: PropTypes.number,
        rotationCenterX: PropTypes.number,
        rotationCenterY: PropTypes.number
    }),
    costumeCount: PropTypes.number,
    direction: PropTypes.number,
    id: PropTypes.string,
    name: PropTypes.string,
    order: PropTypes.number,
    size: PropTypes.number,
    visibility: PropTypes.bool,
    x: PropTypes.number,
    y: PropTypes.number
});

TargetPane.propTypes = {
    checkedCount: PropTypes.number,
    checkedItems: PropTypes.object,
    editingTarget: PropTypes.string,
    extensionLibraryVisible: PropTypes.bool,
    backdropFileInput: PropTypes.func,
    fileInputRef: PropTypes.func,
    hoveredTarget: PropTypes.shape({
        hoveredSprite: PropTypes.string,
        receivedBlocks: PropTypes.bool
    }),
    onActivateBlocksTab: PropTypes.func.isRequired,
    onChangeSpriteDirection: PropTypes.func,
    onChangeSpriteName: PropTypes.func,
    onChangeSpriteRotationStyle: PropTypes.func,
    onChangeSpriteSize: PropTypes.func,
    onChangeSpriteVisibility: PropTypes.func,
    onChangeSpriteX: PropTypes.func,
    onChangeSpriteY: PropTypes.func,
    onChangeSpriteZ: PropTypes.func,
    onCheckToggle: PropTypes.func,
    onDeleteChecked: PropTypes.func,
    onDeleteSprite: PropTypes.func,
    onDrop: PropTypes.func,
    onDuplicateSprite: PropTypes.func,
    onExportSprite: PropTypes.func,
    onFileUploadClick: PropTypes.func,
    onBackdropFileUploadClick: PropTypes.func,
    onBackdropUpload: PropTypes.func,
    onHdSpriteUpload: PropTypes.func,
    onHdBackdropUpload: PropTypes.func,
    onNewSpriteClick: PropTypes.func,
    onNew3dSpriteClick: PropTypes.func,
    onNewBackdropClick: PropTypes.func,
    onOpenInFileManager: PropTypes.func,
    onStageDrag: PropTypes.func,
    onPaintSpriteClick: PropTypes.func,
    onPaintBackdropClick: PropTypes.func,
    onRequestCloseExtensionLibrary: PropTypes.func,
    onRequestCloseSpriteLibrary: PropTypes.func,
    onSelectSprite: PropTypes.func,
    onSpriteUpload: PropTypes.func,
    onSurpriseSpriteClick: PropTypes.func,
    raiseSprites: PropTypes.bool,
    spriteLibraryVisible: PropTypes.bool,
    spritePaneStyle: PropTypes.string,
    sprites: PropTypes.objectOf(spriteShape),
    stage: spriteShape,
    stageSize: PropTypes.oneOf(Object.keys(STAGE_DISPLAY_SIZES)).isRequired,
    vm: PropTypes.instanceOf(VM)
};

export default TargetPane;
