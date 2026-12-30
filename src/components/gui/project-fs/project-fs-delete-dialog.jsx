// SKYEditor：删除资源确认弹窗
//
// 造型 / 声音 / 模型 / 贴图都属于工程内部资源，删除后只能靠撤销或还原点找回，
// 所以统一走一次明确确认，避免右键误触直接改工程。
/* eslint-disable react/jsx-no-bind, react/jsx-no-literals */
import PropTypes from 'prop-types';
import React from 'react';
import {createPortal} from 'react-dom';

import styles from './project-fs.css';
import {t as skyT} from '../../../Theme/sky-editor/lib/i18n.js';

const ProjectFsDeleteDialog = ({name, typeLabel, onClose, onConfirm}) => {
    const node = (
        <div
            className={styles.renameLayer}
            onMouseDown={event => {
                if (event.target === event.currentTarget) onClose();
            }}
        >
            <div
                aria-modal="true"
                className={styles.renameDialog}
                role="dialog"
            >
                <div className={styles.renameTitle}>{skyT("删除文件")}</div>
                <div className={styles.renameHint}>
                    {`确定要删除${typeLabel ? `这个${typeLabel}` : skyT("该文件")}吗？`}
                </div>
                <div className={styles.pathAlertMessage}>{name}</div>
                <div className={styles.renameActions}>
                    <button
                        className={styles.renameCancel}
                        onClick={onClose}
                        type="button"
                    >
                        {skyT("取消")}
                    </button>
                    <button
                        className={`${styles.renameConfirm} ${styles.renameConfirmDanger}`}
                        onClick={onConfirm}
                        type="button"
                    >
                        {skyT("删除")}
                    </button>
                </div>
            </div>
        </div>
    );
    if (typeof document === 'undefined') return node;
    return createPortal(node, document.body);
};

ProjectFsDeleteDialog.propTypes = {
    name: PropTypes.string.isRequired,
    typeLabel: PropTypes.string,
    onClose: PropTypes.func.isRequired,
    onConfirm: PropTypes.func.isRequired
};

ProjectFsDeleteDialog.defaultProps = {
    typeLabel: ''
};

export default ProjectFsDeleteDialog;
