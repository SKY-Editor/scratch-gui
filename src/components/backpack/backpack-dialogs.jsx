// 书包重命名 / 删除确认弹窗：与文件管理器的中性模态框保持一致，
// 不再使用浏览器原生 prompt / confirm。
import PropTypes from 'prop-types';
import React, {useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';

import {getItemDisplayName, getItemTypeLabel} from './backpack-meta.js';
import styles from './backpack-dialogs.css';

const BackpackRenameDialog = ({busy, item, onClose, onSubmit}) => {
    const displayName = getItemDisplayName(item);
    const [value, setValue] = useState(displayName);
    const inputRef = useRef(null);

    useEffect(() => {
        setValue(getItemDisplayName(item));
    }, [item]);

    useEffect(() => {
        const input = inputRef.current;
        if (!input) return;
        input.focus();
        input.select();
    }, [item]);

    const trimmed = value.trim();
    const submit = () => {
        if (!trimmed || busy) return;
        onSubmit(trimmed);
    };

    const dialog = (
        <div
            className={styles.layer}
            onMouseDown={event => {
                event.stopPropagation();
                if (event.target === event.currentTarget && !busy) onClose();
            }}
        >
            <div
                aria-labelledby="sky-backpack-rename-title"
                aria-modal="true"
                className={styles.dialog}
                role="dialog"
            >
                <div
                    className={styles.title}
                    id="sky-backpack-rename-title"
                >
                    重命名
                </div>
                <div className={styles.hint}>
                    名称只影响书包中的显示。
                </div>
                <input
                    aria-label="重命名"
                    className={styles.input}
                    disabled={busy}
                    maxLength={100}
                    onChange={event => setValue(event.target.value)}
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
                            if (!busy) onClose();
                        }
                    }}
                    ref={inputRef}
                    spellCheck={false}
                    type="text"
                    value={value}
                />
                <div className={styles.actions}>
                    <button
                        className={styles.cancel}
                        disabled={busy}
                        onClick={onClose}
                        type="button"
                    >
                        取消
                    </button>
                    <button
                        className={styles.confirm}
                        disabled={!trimmed || busy}
                        onClick={submit}
                        type="button"
                    >
                        重命名
                    </button>
                </div>
            </div>
        </div>
    );

    if (typeof document === 'undefined') return dialog;
    return createPortal(dialog, document.body);
};

BackpackRenameDialog.propTypes = {
    busy: PropTypes.bool,
    item: PropTypes.object.isRequired,
    onClose: PropTypes.func.isRequired,
    onSubmit: PropTypes.func.isRequired
};

BackpackRenameDialog.defaultProps = {
    busy: false
};

const BackpackDeleteDialog = ({busy, item, onClose, onConfirm}) => {
    useEffect(() => {
        const handleKeyDown = event => {
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                if (!busy) onClose();
            }
        };
        window.addEventListener('keydown', handleKeyDown, true);
        return () => window.removeEventListener('keydown', handleKeyDown, true);
    }, [busy, onClose]);

    const dialog = (
        <div
            className={styles.layer}
            onMouseDown={event => {
                event.stopPropagation();
                if (event.target === event.currentTarget && !busy) onClose();
            }}
        >
            <div
                aria-labelledby="sky-backpack-delete-title"
                aria-modal="true"
                className={styles.dialog}
                role="dialog"
            >
                <div
                    className={styles.title}
                    id="sky-backpack-delete-title"
                >
                    删除书包内容
                </div>
                <div className={styles.hint}>
                    确定要从书包中删除这个{getItemTypeLabel(item)}吗？
                </div>
                <div className={styles.message}>{getItemDisplayName(item)}</div>
                <div className={styles.note}>
                    此操作只删除书包中的副本，不会影响编辑器里的项目内容。
                </div>
                <div className={styles.actions}>
                    <button
                        className={styles.cancel}
                        disabled={busy}
                        onClick={onClose}
                        type="button"
                    >
                        取消
                    </button>
                    <button
                        className={`${styles.confirm} ${styles.confirmDanger}`}
                        disabled={busy}
                        onClick={() => {
                            if (!busy) onConfirm();
                        }}
                        type="button"
                    >
                        删除
                    </button>
                </div>
            </div>
        </div>
    );

    if (typeof document === 'undefined') return dialog;
    return createPortal(dialog, document.body);
};

BackpackDeleteDialog.propTypes = {
    busy: PropTypes.bool,
    item: PropTypes.object.isRequired,
    onClose: PropTypes.func.isRequired,
    onConfirm: PropTypes.func.isRequired
};

BackpackDeleteDialog.defaultProps = {
    busy: false
};

const BackpackDialogHost = ({
    busy,
    deleteItem,
    onDeleteClose,
    onDeleteConfirm,
    onRenameClose,
    onRenameSubmit,
    renameItem
}) => (
    <React.Fragment>
        {renameItem ? (
            <BackpackRenameDialog
                busy={busy}
                item={renameItem}
                onClose={onRenameClose}
                onSubmit={onRenameSubmit}
            />
        ) : null}
        {deleteItem ? (
            <BackpackDeleteDialog
                busy={busy}
                item={deleteItem}
                onClose={onDeleteClose}
                onConfirm={onDeleteConfirm}
            />
        ) : null}
    </React.Fragment>
);

BackpackDialogHost.propTypes = {
    busy: PropTypes.bool,
    deleteItem: PropTypes.object,
    onDeleteClose: PropTypes.func.isRequired,
    onDeleteConfirm: PropTypes.func.isRequired,
    onRenameClose: PropTypes.func.isRequired,
    onRenameSubmit: PropTypes.func.isRequired,
    renameItem: PropTypes.object
};

BackpackDialogHost.defaultProps = {
    busy: false,
    deleteItem: null,
    renameItem: null
};

export {BackpackDeleteDialog, BackpackDialogHost, BackpackRenameDialog};