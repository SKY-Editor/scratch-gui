// SKYEditor：项目文件管理 —— 图片预览窗口
// 双击图片文件时打开：只读展示运行时资源的原始图像，不进入 Paint。
// 源码编辑仍走右键「编辑代码」或「编辑图片」。
import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useState} from 'react';
import {createPortal} from 'react-dom';

import ThemedWindow from '../../tw-themed-window/themed-window.jsx';
import imageIcon from '../icon--costumes.svg';
import styles from './project-fs.css';
import {t as skyT} from '../../../Theme/sky-editor/lib/i18n.js';

// 默认尺寸固定为绝对像素，避免全屏/非全屏打开同一图片时窗口大小不同。
const WINDOW_WIDTH = 760;
const WINDOW_HEIGHT = 620;

const computeWindowSize = () => ({width: WINDOW_WIDTH, height: WINDOW_HEIGHT});

const ProjectFsImagePreview = ({fileName, src, error, onClose}) => {
    const size = computeWindowSize();
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        setFailed(false);
    }, [src]);

    const handleImageError = useCallback(() => {
        setFailed(true);
    }, []);

    const windowNode = (
        <ThemedWindow
            windowId="project-fs-image-preview"
            title={skyT("{p0} · 预览", {p0: fileName || skyT("图片")})}
            icon={imageIcon}
            onClose={onClose}
            defaultWidth={size.width}
            defaultHeight={size.height}
            flushBody
        >
            <div className={styles.previewBody}>
                {src && !failed ? (
                    <div className={styles.previewStage}>
                        <img
                            className={styles.previewImage}
                            src={src}
                            alt={fileName || skyT("图片预览")}
                            draggable={false}
                            onError={handleImageError}
                        />
                    </div>
                ) : (
                    <div className={styles.previewEmpty}>
                        {error || skyT("图片资源尚未载入，无法预览。")}
                    </div>
                )}
            </div>
        </ThemedWindow>
    );

    if (typeof document === 'undefined') return windowNode;
    return createPortal(windowNode, document.body);
};

ProjectFsImagePreview.propTypes = {
    fileName: PropTypes.string,
    src: PropTypes.string,
    error: PropTypes.string,
    onClose: PropTypes.func.isRequired
};

ProjectFsImagePreview.defaultProps = {
    fileName: '',
    src: null,
    error: null
};

export default ProjectFsImagePreview;
