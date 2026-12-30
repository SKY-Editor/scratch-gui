// SKYEditor：文件管理器重命名弹窗
// 用轻量模态框替代 window.prompt，保证项目 / 角色 / 造型 / 音频共用一套
// 中性色、可键盘操作的改名体验。
import PropTypes from 'prop-types';
import React, {useEffect, useState} from 'react';
import {createPortal} from 'react-dom';

import {getRenameInfo} from './project-fs-rename.js';
import styles from './project-fs.css';
import {t as skyT} from '../../../Theme/sky-editor/lib/i18n.js';

const RenameDialog = ({node, onClose, onSubmit}) => {
    const info = getRenameInfo(node);
    const initialName = info ? info.initialName : '';
    const hasInfo = !!info;
    const [value, setValue] = useState(initialName);

    useEffect(() => {
        if (hasInfo) setValue(initialName);
    }, [node, initialName, hasInfo]);

    if (!info) return null;

    const trimmed = value.trim();
    const submit = () => {
        if (!trimmed) return;
        onSubmit(trimmed);
    };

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
                role="dialog"
                aria-modal="true"
                aria-labelledby="sky-project-fs-rename-title"
            >
                <div
                    id="sky-project-fs-rename-title"
                    className={styles.renameTitle}
                >
                    {info.title}
                </div>
                <div className={styles.renameHint}>
                    {skyT("名称会同步到编辑器和项目文件中。")}
                </div>
                <input
                    className={styles.renameInput}
                    type="text"
                    maxLength={100}
                    value={value}
                    aria-label={info.title}
                    onChange={event => setValue(event.target.value)}
                    onFocus={event => event.target.select()}
                    onKeyDown={event => {
                        if (event.key === 'Enter') {
                            event.preventDefault();
                            event.stopPropagation();
                            submit();
                        } else if (event.key === 'Escape') {
                            event.preventDefault();
                            event.stopPropagation();
                            if (typeof event.nativeEvent.stopImmediatePropagation === 'function') {
                                event.nativeEvent.stopImmediatePropagation();
                            }
                            onClose();
                        }
                    }}
                />
                <div className={styles.renameActions}>
                    <button
                        type="button"
                        className={styles.renameCancel}
                        onClick={onClose}
                    >
                        {skyT("取消")}
                    </button>
                    <button
                        type="button"
                        className={styles.renameConfirm}
                        disabled={!trimmed}
                        onClick={submit}
                    >
                        {skyT("重命名")}
                    </button>
                </div>
            </div>
        </div>
    );

    if (typeof document === 'undefined') return dialog;
    return createPortal(dialog, document.body);
};

RenameDialog.propTypes = {
    node: PropTypes.object.isRequired,
    onClose: PropTypes.func.isRequired,
    onSubmit: PropTypes.func.isRequired
};

export default RenameDialog;
