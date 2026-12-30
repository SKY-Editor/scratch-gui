/**
 * 网易云音乐扫码登录弹窗（独立可复用）
 * ---------------------------------------------------------------------------
 * 由音乐播放器原「我的」弹窗（my-view.jsx）抽出来：视觉、扫码轮询、掉登录校验
 * 全部保持原样，只是从「窗口内绝对定位」改成「挂到 body 的独立弹窗」，
 * 因此设置页「绑定其他账号」、以后任何功能都能直接调用它。
 *
 * 凭证不再自己存 localStorage，统一走 skyeditor-account 的账号中心：
 *   completeLogin → accounts.setAccount('netease', {credential:{cookie}, profile})
 *
 * 两种调用形态：
 *   - autoCloseOnSuccess（默认 true）：登录成功短暂展示后自动关闭，供 accounts.requireLogin 编排；
 *   - autoCloseOnSuccess=false：留在弹窗里展示账号信息 + 退出登录（音乐播放器「我的」用）。
 */
import React, {memo, useCallback, useEffect, useRef, useState} from 'react';
import {injectIntl, intlShape} from 'react-intl';
import PropTypes from 'prop-types';
import ReactDOM from 'react-dom';
import qrcode from 'qrcode-generator';

import {mpMessage} from '../music-player/i18n';
import {CloseIcon, UserIcon} from '../music-player/icons.jsx';
import {
    checkQrCode,
    clearAuth,
    completeLogin,
    fetchProfile,
    fetchQrCode,
    readAuth
} from '../../../../skyeditor-account/src/index.js';
import styles from './netease-login-modal.css';

const POLL_INTERVAL = 2000;
const MAX_POLLS = 90; // 约 3 分钟后按过期处理，避免无限轮询
const CLOSE_ANIMATION_MS = 140;
const SUCCESS_AUTO_CLOSE_MS = 700;

const STATE_TEXT_KEY = {
    loading: 'qrLoading',
    waiting: 'qrWaitScan',
    scanned: 'qrWaitConfirm',
    success: 'qrSuccess',
    expired: 'qrExpired',
    error: 'qrError'
};

// 把扫码链接渲染成内联 SVG（与原实现一致，避免额外网络依赖）
const buildQrImage = url => {
    const qr = qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    const svg = qr.createSvgTag({cellSize: 4, margin: 2, scalable: true});
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
};

const NeteaseLoginModal = ({
    intl,
    title,
    autoCloseOnSuccess,
    onSuccess,
    onToast,
    onClose
}) => {
    const [closing, setClosing] = useState(false);
    const closingRef = useRef(false);
    const mountedRef = useRef(true);
    const timerRef = useRef(null);
    const pollsRef = useRef(0);
    const qrKeyRef = useRef('');

    // t 必须稳定引用：扫码轮询的 effect 依赖它，每次渲染新建会把整个流程重置
    const t = useCallback((key, values) => mpMessage(intl, key, values), [intl]);

    const [profile, setProfile] = useState(() => readAuth().profile);
    const [state, setState] = useState('loading');
    const [qr, setQr] = useState(null);

    const close = useCallback(() => {
        if (closingRef.current) return;
        closingRef.current = true;
        setClosing(true);
        window.setTimeout(() => {
            if (onClose) onClose();
        }, CLOSE_ANIMATION_MS);
    }, [onClose]);

    // Esc 关闭：捕获阶段拦下，避免连带关掉底下的编辑器窗口
    useEffect(() => {
        const handleKeyDown = e => {
            if (e.key !== 'Escape') return;
            e.stopImmediatePropagation();
            close();
        };
        window.addEventListener('keydown', handleKeyDown, true);
        return () => window.removeEventListener('keydown', handleKeyDown, true);
    }, [close]);

    const stopPolling = useCallback(() => {
        if (timerRef.current) {
            window.clearTimeout(timerRef.current);
            timerRef.current = null;
        }
    }, []);

    // 扫码成功：换资料 → 落账号中心 → 通知上层
    const finishLogin = useCallback(async payload => {
        setState('success');
        stopPolling();
        try {
            const next = await completeLogin(payload);
            if (!mountedRef.current) return;
            if (!next) {
                // cookie 没落地（或已失效）：提示重试，不写入假登录态
                setState('error');
                return;
            }
            setProfile(next);
            if (onSuccess) onSuccess(next);
            if (onToast) onToast(t('loginWelcome', {name: next.nickname || ''}));
            if (autoCloseOnSuccess) {
                window.setTimeout(() => {
                    if (mountedRef.current) close();
                }, SUCCESS_AUTO_CLOSE_MS);
            }
        } catch (e) {
            if (mountedRef.current) setState('error');
        }
    }, [autoCloseOnSuccess, close, onSuccess, onToast, stopPolling, t]);

    const poll = useCallback(() => {
        const key = qrKeyRef.current;
        if (!key) return;
        timerRef.current = window.setTimeout(async () => {
            if (!mountedRef.current) return;
            pollsRef.current += 1;
            if (pollsRef.current > MAX_POLLS) {
                setState('expired');
                stopPolling();
                return;
            }
            try {
                const res = await checkQrCode(key);
                if (!mountedRef.current) return;
                if (res.code === 803) {
                    await finishLogin(res);
                    return;
                }
                if (res.code === 802) {
                    setState('scanned');
                } else if (res.code === 800) {
                    setState('expired');
                    stopPolling();
                    return;
                } else {
                    setState(prev => (prev === 'scanned' ? prev : 'waiting'));
                }
            } catch (e) {
                // 偶发网络抖动不打断轮询，交给下一轮
            }
            if (qrKeyRef.current === key) poll();
        }, POLL_INTERVAL);
    }, [finishLogin, stopPolling]);

    const startLogin = useCallback(async () => {
        stopPolling();
        setState('loading');
        setQr(null);
        qrKeyRef.current = '';
        pollsRef.current = 0;
        try {
            const data = await fetchQrCode();
            if (!mountedRef.current) return;
            qrKeyRef.current = data.key;
            setQr({key: data.key, image: buildQrImage(data.url)});
            setState('waiting');
            poll();
        } catch (e) {
            if (mountedRef.current) setState('error');
        }
    }, [poll, stopPolling]);

    // 进入弹窗：已登录则后台校验一次，失效回到扫码
    useEffect(() => {
        mountedRef.current = true;
        const saved = readAuth();
        if (saved.profile) {
            setProfile(saved.profile);
            setState('success');
            // 本地没存 cookie（历史数据）时借用浏览器 cookie 校验，避免被 __nc 剥离误判登出
            fetchProfile(!saved.cookie)
                .then(next => {
                    if (!mountedRef.current) return;
                    if (next) {
                        setProfile(next);
                        if (onSuccess) onSuccess(next);
                    } else {
                        clearAuth();
                        setProfile(null);
                        if (onSuccess) onSuccess(null);
                        startLogin();
                    }
                })
                .catch(() => {
                    // 网络异常时保留本地登录态展示，不强制登出
                });
        } else {
            startLogin();
        }
        return () => {
            mountedRef.current = false;
            stopPolling();
        };
    }, [onSuccess, startLogin, stopPolling]);

    const handleLogout = useCallback(() => {
        clearAuth();
        setProfile(null);
        if (onSuccess) onSuccess(null);
        if (onToast) onToast(t('logoutDone'));
        startLogin();
    }, [onSuccess, onToast, startLogin, t]);

    const stateText = t(STATE_TEXT_KEY[state] || 'qrWaitScan');

    const node = (
        <div
            className={[styles.root, closing ?
                `${styles.overlay} ${styles.overlayOut}` :
                styles.overlay].join(' ')}
            role="presentation"
            // eslint-disable-next-line react/jsx-no-bind
            onMouseDown={e => {
                e.stopPropagation();
                if (e.target === e.currentTarget) close();
            }}
            // eslint-disable-next-line react/jsx-no-bind
            onPointerDown={e => e.stopPropagation()}
            // eslint-disable-next-line react/jsx-no-bind
            onClick={e => e.stopPropagation()}
            // eslint-disable-next-line react/jsx-no-bind
            onContextMenu={e => e.stopPropagation()}
        >
            <div
                className={closing ? `${styles.dialog} ${styles.dialogOut}` : styles.dialog}
                role="dialog"
                aria-modal="true"
                aria-label={profile ? t('accountTitle') : t('loginTitle')}
                // eslint-disable-next-line react/jsx-no-bind
                onMouseDown={e => e.stopPropagation()}
            >
                <div className={styles.head}>
                    <span className={styles.title}>
                        {profile ? t('accountTitle') : (title || t('loginTitle'))}
                    </span>
                    <button
                        className={styles.close}
                        onClick={close}
                        title={t('close')}
                        aria-label={t('close')}
                    >
                        <CloseIcon size={14} />
                    </button>
                </div>
                {profile ? (
                    <div className={styles.card}>
                        <div className={styles.profileRow}>
                            {profile.avatar ?
                                (
                                    <img
                                        className={styles.avatar}
                                        src={profile.avatar}
                                        alt=""
                                    />
                                ) : (
                                    <span className={`${styles.avatar} ${styles.avatarEmpty}`}>
                                        <UserIcon size={26} />
                                    </span>
                                )}
                            <span className={styles.profileText}>
                                <span className={styles.nickname}>{profile.nickname || '-'}</span>
                                <span className={styles.uid}>
                                    {t('accountUid', {uid: profile.userId})}
                                </span>
                            </span>
                            <button
                                className={styles.logoutBtn}
                                onClick={handleLogout}
                            >
                                {t('logout')}
                            </button>
                        </div>
                        <div className={styles.loginHint}>{t('loginHint')}</div>
                    </div>
                ) : (
                    <div className={styles.card}>
                        <div className={styles.qrWrap}>
                            <div
                                className={styles.qrBox}
                                data-state={state}
                            >
                                {qr && qr.image ? (
                                    <img
                                        className={styles.qrImage}
                                        src={qr.image}
                                        alt=""
                                        style={state === 'expired' ? {opacity: 0.16} : null}
                                    />
                                ) : null}
                                {state === 'expired' && (
                                    <button
                                        className={styles.qrMask}
                                        onClick={startLogin}
                                    >
                                        <span>{t('qrRefresh')}</span>
                                    </button>
                                )}
                                {state === 'scanned' && (
                                    <span className={styles.qrMask}>
                                        <span>{t('qrWaitConfirm')}</span>
                                    </span>
                                )}
                                {!qr && (
                                    <span className={styles.qrEmpty}>
                                        {state === 'error' ? t('qrError') : t('qrLoading')}
                                    </span>
                                )}
                            </div>
                        </div>
                        <div className={styles.qrStatus}>
                            <span
                                className={styles.qrDot}
                                data-state={state}
                            />
                            <span>{stateText}</span>
                        </div>
                        {state === 'error' && (
                            <button
                                className={styles.refreshBtn}
                                onClick={startLogin}
                            >
                                {t('qrRefresh')}
                            </button>
                        )}
                        <div className={styles.loginHowto}>
                            <div className={styles.loginHowtoTitle}>{t('loginHowTo')}</div>
                            <div className={styles.loginStep}>{t('loginStep1')}</div>
                            <div className={styles.loginStep}>{t('loginStep2')}</div>
                            <div className={styles.loginStep}>{t('loginStep3')}</div>
                        </div>
                        <div className={styles.loginHint}>{t('loginHint')}</div>
                    </div>
                )}
            </div>
        </div>
    );

    return ReactDOM.createPortal(node, document.body);
};

NeteaseLoginModal.propTypes = {
    intl: intlShape,
    title: PropTypes.string,
    autoCloseOnSuccess: PropTypes.bool,
    onSuccess: PropTypes.func,
    onToast: PropTypes.func,
    onClose: PropTypes.func
};

NeteaseLoginModal.defaultProps = {
    autoCloseOnSuccess: true
};

export default injectIntl(memo(NeteaseLoginModal));
