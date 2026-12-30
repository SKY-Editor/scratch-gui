/**
 * 登录弹窗外壳
 * ---------------------------------------------------------------------------
 * 统一账号体系里所有登录窗口共用的视觉壳：全屏遮罩 + 居中卡片 + 标题 + 关闭。
 * 通过 portal 挂到 document.body，因此可以被设置窗口、音乐播放器、任意插件调用，
 * 不受父级容器 overflow / transform 影响。
 *
 * 交互约定（与原「我的」网易云弹窗一致）：
 *   - Esc 关闭时阻止冒泡，避免连带关闭底下的编辑器窗口；
 *   - 遮罩按下空白处关闭，并拦住事件穿透到画布 / iframe；
 *   - 关闭先用 140ms 出场动画，再回调 onClose 由使用方卸载。
 */
import React, {useCallback, useEffect, useRef, useState} from 'react';
import ReactDOM from 'react-dom';
import PropTypes from 'prop-types';
import classNames from 'classnames';

import {CloseIcon} from '../music-player/icons.jsx';
import styles from './account-modal.css';
import {t as skyT} from '../../Theme/sky-editor/lib/i18n.js';

const CLOSE_ANIMATION_MS = 140;

const LoginModalShell = ({
    title,
    subtitle,
    wide,
    closable,
    onClose,
    children
}) => {
    const [closing, setClosing] = useState(false);
    const closingRef = useRef(false);

    const close = useCallback(() => {
        if (closingRef.current) return;
        closingRef.current = true;
        setClosing(true);
        window.setTimeout(() => {
            if (onClose) onClose();
        }, CLOSE_ANIMATION_MS);
    }, [onClose]);

    useEffect(() => {
        const handleKeyDown = e => {
            if (e.key !== 'Escape') return;
            e.stopImmediatePropagation();
            if (closable !== false) close();
        };
        window.addEventListener('keydown', handleKeyDown, true);
        return () => window.removeEventListener('keydown', handleKeyDown, true);
    }, [close, closable]);

    const node = (
        <div
            className={closing ? `${styles.overlay} ${styles.overlayOut}` : styles.overlay}
            role="presentation"
            // eslint-disable-next-line react/jsx-no-bind
            onMouseDown={e => {
                // 遮罩同时承担「点空白关闭」与「事件隔离」两件事
                e.stopPropagation();
                if (e.target === e.currentTarget && closable !== false) close();
            }}
            // eslint-disable-next-line react/jsx-no-bind
            onPointerDown={e => e.stopPropagation()}
            // eslint-disable-next-line react/jsx-no-bind
            onClick={e => e.stopPropagation()}
            // eslint-disable-next-line react/jsx-no-bind
            onContextMenu={e => e.stopPropagation()}
        >
            <div
                className={classNames(styles.dialog, {
                    [styles.dialogOut]: closing,
                    [styles.dialogWide]: wide
                })}
                role="dialog"
                aria-modal="true"
                aria-label={title}
                // eslint-disable-next-line react/jsx-no-bind
                onMouseDown={e => e.stopPropagation()}
            >
                <div className={styles.head}>
                    <span className={styles.title}>{title}</span>
                    {closable !== false && (
                        <button
                            className={styles.close}
                            onClick={close}
                            aria-label={skyT("关闭")}
                            title={skyT("关闭")}
                        >
                            <CloseIcon size={14} />
                        </button>
                    )}
                </div>
                {subtitle ? <p className={styles.subtitle}>{subtitle}</p> : null}
                <div className={styles.body}>{children}</div>
            </div>
        </div>
    );

    return ReactDOM.createPortal(node, document.body);
};

LoginModalShell.propTypes = {
    title: PropTypes.node,
    subtitle: PropTypes.node,
    wide: PropTypes.bool,
    closable: PropTypes.bool,
    onClose: PropTypes.func,
    children: PropTypes.node
};

LoginModalShell.defaultProps = {
    closable: true
};

export default LoginModalShell;
