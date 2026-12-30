// SKYEditor：文件管理器路径不存在提示。
// 使用项目统一的轻量模态框，不调用 window.alert，避免阻塞编辑器并保持深色模式。
import PropTypes from 'prop-types';
import React, {useEffect, useRef} from 'react';
import {createPortal} from 'react-dom';

import styles from './project-fs.css';
import {t as skyT} from '../../../Theme/sky-editor/lib/i18n.js';

const PathAlert = ({path, onClose}) => {
    const buttonRef = useRef(null);

    useEffect(() => {
        const timer = window.setTimeout(() => {
            if (buttonRef.current) buttonRef.current.focus();
        }, 0);
        return () => window.clearTimeout(timer);
    }, []);

    const dialog = (
        <div
            className={styles.renameLayer}
            onMouseDown={event => {
                event.stopPropagation();
                if (event.target === event.currentTarget) onClose();
            }}
        >
            <div
                className={styles.renameDialog}
                role="alertdialog"
                aria-modal="true"
                aria-labelledby="sky-project-fs-path-alert-title"
                aria-describedby="sky-project-fs-path-alert-message"
            >
                <div
                    id="sky-project-fs-path-alert-title"
                    className={styles.renameTitle}
                >
                    {skyT("无法打开路径")}
                </div>
                <div
                    id="sky-project-fs-path-alert-message"
                    className={styles.pathAlertMessage}
                >
                    {skyT("路径 ({p0}) 不存在！", {p0: path})}
                </div>
                <div className={styles.renameActions}>
                    <button
                        ref={buttonRef}
                        type="button"
                        className={styles.renameConfirm}
                        onClick={onClose}
                        onKeyDown={event => {
                            if (event.key === 'Escape') {
                                event.preventDefault();
                                event.stopPropagation();
                                onClose();
                            }
                        }}
                    >
                        {skyT("知道了")}
                    </button>
                </div>
            </div>
        </div>
    );

    if (typeof document === 'undefined') return dialog;
    return createPortal(dialog, document.body);
};

PathAlert.propTypes = {
    path: PropTypes.string.isRequired,
    onClose: PropTypes.func.isRequired
};

export default PathAlert;
