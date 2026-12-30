import classNames from 'classnames';
import PropTypes from 'prop-types';
import React, {useEffect, useRef} from 'react';
import {createPortal} from 'react-dom';

import styles from './sky-trash-clear-dialog.css';

const SkyTrashClearDialog = ({mode, count, onCancel, onConfirm, onDismiss}) => {
    const cancelRef = useRef(null);
    const confirmRef = useRef(null);

    useEffect(() => {
        const target = mode === 'confirm' ? cancelRef.current : confirmRef.current;
        if (target) target.focus();
    }, [mode]);

    useEffect(() => {
        const handleKeyDown = event => {
            if (event.key === 'Escape') {
                event.preventDefault();
                if (mode === 'confirm') onCancel();
                else onDismiss();
            }
        };
        window.addEventListener('keydown', handleKeyDown, true);
        return () => window.removeEventListener('keydown', handleKeyDown, true);
    }, [mode, onCancel, onDismiss]);

    const isConfirm = mode === 'confirm';
    const isEmpty = mode === 'empty';
    const title = isConfirm ? '清空回收站' : (isEmpty ? '回收站已经是空的' : '回收站已清空');
    const message = isConfirm ?
        `将永久删除回收站中的 ${count} 项内容。此操作不可撤销。` :
        (isEmpty ? '当前没有可清空的回收站内容。' : `已移除 ${count} 项内容。`);

    const handleOverlayMouseDown = event => {
        if (event.target === event.currentTarget) onDismiss();
    };

    return createPortal((
        <div
            className={styles.overlay}
            // eslint-disable-next-line react/jsx-no-bind
            onMouseDown={handleOverlayMouseDown}
        >
            <div
                aria-label={title}
                aria-modal="true"
                className={styles.dialog}
                role="dialog"
            >
                <div className={styles.title}>{title}</div>
                <div className={styles.message}>{message}</div>
                <div className={styles.actions}>
                    {isConfirm ? (
                        <React.Fragment>
                            <button
                                className={styles.secondaryButton}
                                onClick={onCancel}
                                ref={cancelRef}
                                type="button"
                            >
                                {'取消'}
                            </button>
                            <button
                                className={styles.dangerButton}
                                onClick={onConfirm}
                                type="button"
                            >
                                {'清空回收站'}
                            </button>
                        </React.Fragment>
                    ) : (
                        <button
                            className={classNames(styles.primaryButton)}
                            onClick={onDismiss}
                            ref={confirmRef}
                            type="button"
                        >
                            {'知道了'}
                        </button>
                    )}
                </div>
            </div>
        </div>
    ), document.body);
};

SkyTrashClearDialog.propTypes = {
    count: PropTypes.number,
    mode: PropTypes.oneOf(['confirm', 'done', 'empty']),
    onCancel: PropTypes.func,
    onConfirm: PropTypes.func,
    onDismiss: PropTypes.func
};

SkyTrashClearDialog.defaultProps = {
    count: 0,
    mode: 'confirm',
    onCancel: () => {},
    onConfirm: () => {},
    onDismiss: () => {}
};

export default SkyTrashClearDialog;
