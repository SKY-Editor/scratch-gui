// SKYEditor：矢量图源码临时查看窗口
// 说明：当前只做只读查看，后续接入真正的 SVG 源码编辑（保存回造型资源）。
// TODO(后续补齐)：可编辑 textarea、语法高亮、保存并刷新 Paint 预览、与撤销栈联动。
import PropTypes from 'prop-types';
import React from 'react';
import {createPortal} from 'react-dom';

import ThemedWindow from '../../tw-themed-window/themed-window.jsx';
import codeIcon from '../icon--code.svg';
import styles from './project-fs.css';
import {t as skyT} from '../../../Theme/sky-editor/lib/i18n.js';

// 默认尺寸固定为绝对像素，避免全屏/非全屏打开同一矢量图时窗口大小不同。
const WINDOW_WIDTH = 760;
const WINDOW_HEIGHT = 540;

const computeWindowSize = () => ({width: WINDOW_WIDTH, height: WINDOW_HEIGHT});

const ProjectFsVectorSource = ({fileName, source, error, onClose}) => {
    const size = computeWindowSize();
    const hasSource = typeof source === 'string' && source.length > 0;
    const windowNode = (
        <ThemedWindow
            windowId="project-fs-vector-source"
            title={skyT("{p0} · 源码", {p0: fileName || skyT("矢量图")})}
            icon={codeIcon}
            onClose={onClose}
            defaultWidth={size.width}
            defaultHeight={size.height}
            flushBody
        >
            <div className={styles.sourceBody}>
                <div className={styles.sourceBanner}>
                    {skyT("临时查看：这里展示 SVG 源码，源码编辑能力后续补齐。")}
                </div>
                {hasSource ? (
                    <pre className={styles.sourceCode}>{source}</pre>
                ) : (
                    <div className={styles.sourceEmpty}>
                        {error || skyT("没有可显示的源码。")}
                    </div>
                )}
            </div>
        </ThemedWindow>
    );

    if (typeof document === 'undefined') return windowNode;
    return createPortal(windowNode, document.body);
};

ProjectFsVectorSource.propTypes = {
    fileName: PropTypes.string,
    source: PropTypes.string,
    error: PropTypes.string,
    onClose: PropTypes.func.isRequired
};

ProjectFsVectorSource.defaultProps = {
    fileName: '',
    source: null,
    error: null
};

export default ProjectFsVectorSource;
