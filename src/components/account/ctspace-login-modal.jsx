/**
 * 创客次元登录窗口
 * ---------------------------------------------------------------------------
 * 走 SKYEditor 窗口体系（ThemedWindow → Win11Window 外壳），占位为「授权页」两栏布局：
 *   左栏：品牌标识 + 一句安全说明 + 三条能力要点 + 页脚链接；
 *   右栏：授权卡片（AUTHORIZE + 标题 + 说明 + 账号密码 + 验证码 + 主按钮 + 页脚切换）。
 *
 * 登录逻辑与改造前一致：
 *   图形验证码（/captcha 会种会话 Cookie）+ PoW 工作量证明 + 账号密码。
 *
 * 与统一账号中心的关系：
 *   - 登录成功后把 token / 资料写进 sessionManager（底层即 accounts 的 ctspace 记录），
 *     全编辑器任何功能都能直接取到，不需要再登录一次；
 *   - 通过 accounts.requireLogin('ctspace') 被任意功能唤起（AccountLoginHost 负责挂载）。
 *
 * 支持登录 / 注册两种形态，由 initialMode 决定，卡片页脚可互相切换。
 */
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {injectIntl, intlShape} from 'react-intl';
import PropTypes from 'prop-types';
import classNames from 'classnames';

import {apiClient, sessionManager, solvePow} from '../../../../skyeditor-account/src/index.js';
import {setSkyEditorCloud} from '../../lib/sky-editor-cloud.js';
import {messages} from '../../Theme/sky-editor/components/settings-window/settings-messages';
import ThemedWindow from '../tw-themed-window/themed-window.jsx';
// 创客次元官方 logo（源图 https://forum.ctspace.xyz/logo.png）已合成为白底圆角版本，
// 透明抠图直接压在深色栏上会看不见，所以项目内统一用这张带白底的图。
import ctspaceIcon from '../../Theme/sky-editor/components/ctspace-window/ctspace-logo.png';
import styles from './ctspace-login-window.css';
import {t as skyT} from '../../Theme/sky-editor/lib/i18n.js';

const CtspaceLoginModal = ({intl, initialMode, onClose, onSuccess}) => {
    const [mode, setMode] = useState(initialMode === 'register' ? 'register' : 'login');

    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [email, setEmail] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [captchaAnswer, setCaptchaAnswer] = useState('');

    const [captchaDataUrl, setCaptchaDataUrl] = useState('');
    const [captchaToken, setCaptchaToken] = useState('');
    const [captchaPowNonce, setCaptchaPowNonce] = useState('');
    const [captchaLoading, setCaptchaLoading] = useState(false);
    const [captchaError, setCaptchaError] = useState(false);
    // 图片先显示，PoW 在后台并行算（难度高时可能几秒）
    const [powSolving, setPowSolving] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [errorText, setErrorText] = useState('');

    const captchaReqRef = useRef(0);
    const mountedRef = useRef(true);

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
        };
    }, []);

    const loadCaptcha = useCallback(async () => {
        const reqId = ++captchaReqRef.current;
        setCaptchaLoading(true);
        setCaptchaError(false);
        setCaptchaDataUrl('');
        setCaptchaToken('');
        setCaptchaPowNonce('');
        setPowSolving(false);
        try {
            const cap = await apiClient.getCaptcha();
            if (!mountedRef.current || captchaReqRef.current !== reqId) return;
            setCaptchaToken(cap.token);
            setCaptchaDataUrl(cap.imageDataUrl);
            setCaptchaLoading(false);
            setPowSolving(true);
            try {
                const nonce = await solvePow(cap.pow.challenge, cap.pow.difficulty);
                if (!mountedRef.current || captchaReqRef.current !== reqId) return;
                setCaptchaPowNonce(nonce);
            } catch (e) {
                // 非 Secure Context 下 crypto.subtle 不可用：口令留空，按钮保持禁用
                if (mountedRef.current && captchaReqRef.current === reqId) setCaptchaPowNonce('');
            } finally {
                if (mountedRef.current && captchaReqRef.current === reqId) setPowSolving(false);
            }
        } catch (e) {
            if (mountedRef.current && captchaReqRef.current === reqId) {
                setCaptchaError(true);
                setCaptchaLoading(false);
            }
        }
    }, []);

    // 进入窗口即取一张验证码；切换登录/注册时也刷新（token 一次性）
    useEffect(() => {
        loadCaptcha();
    }, [loadCaptcha, mode]);

    // 关闭即视为取消：窗口体系里关闭按钮自己播完收起动画再回调，
    // 提交中关闭也不拦（登录若已成功仍会写入账号中心，账号中心不会半途丢数据）
    const handleCancel = useCallback(() => {
        if (onClose) onClose();
    }, [onClose]);

    // 窗口体系里没有遮罩层，Esc 由窗口自己接管
    useEffect(() => {
        const onKeyDown = e => {
            if (e.key === 'Escape') handleCancel();
        };
        window.addEventListener('keydown', onKeyDown, true);
        return () => window.removeEventListener('keydown', onKeyDown, true);
    }, [handleCancel]);

    const finishLogin = useCallback(async (token, usernameValue) => {
        // 公开资料（可能含头像/简介）+ /auth/me 各取一次，合并成完整用户资料
        const [publicProfile, me] = await Promise.all([
            apiClient.getUserByUsername(usernameValue).catch(() => null),
            apiClient.getMe().catch(() => null)
        ]);
        const mergedUser = {
            username: usernameValue,
            ...(publicProfile || {}),
            ...(me || {})
        };
        // 写入统一账号中心（同时同步 apiClient token 到 localStorage）
        sessionManager.setSession({token, user: mergedUser});
        // 云接入桥：云变量 / 云项目等外部消费点读的是这个全局
        setSkyEditorCloud(token, mergedUser);
        return mergedUser;
    }, []);

    const handleLogin = useCallback(async () => {
        if (submitting || captchaLoading || powSolving || !captchaToken || !captchaPowNonce) return;
        if (!username.trim() || !password) {
            setErrorText('请填写用户名和密码');
            return;
        }
        if (!captchaAnswer.trim()) {
            setErrorText('请填写图里的验证码');
            return;
        }
        setSubmitting(true);
        setErrorText('');
        try {
            const result = await apiClient.login({
                username: username.trim(),
                password,
                captchaToken,
                captchaAnswer: captchaAnswer.trim(),
                captchaPowNonce
            });
            if (!result || !result.token) throw new Error('服务器未返回登录令牌');
            const user = await finishLogin(result.token, result.username || username.trim());
            if (onSuccess) onSuccess(user);
        } catch (e) {
            if (mountedRef.current) {
                setErrorText(intl.formatMessage(messages.accountLoginFail, {
                    error: (e && e.message) || '未知错误'
                }));
                loadCaptcha();
            }
        } finally {
            if (mountedRef.current) setSubmitting(false);
        }
    }, [
        submitting, captchaLoading, powSolving, captchaToken, captchaPowNonce,
        username, password, captchaAnswer, intl, finishLogin, loadCaptcha, onSuccess
    ]);

    const handleRegister = useCallback(async () => {
        if (submitting || captchaLoading || powSolving || !captchaToken || !captchaPowNonce) return;
        if (!username.trim()) {
            setErrorText(skyT("{p0}不能为空", {p0: intl.formatMessage(messages.accountUsername)}));
            return;
        }
        if (password !== confirmPassword) {
            setErrorText(intl.formatMessage(messages.accountPasswordMismatch));
            return;
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            setErrorText(intl.formatMessage(messages.accountEmailInvalid));
            return;
        }
        if (!captchaAnswer.trim()) {
            setErrorText('请填写图里的验证码');
            return;
        }
        setSubmitting(true);
        setErrorText('');
        try {
            const result = await apiClient.register({
                username: username.trim(),
                email,
                password,
                captchaToken,
                captchaAnswer: captchaAnswer.trim(),
                captchaPowNonce
            });
            if (!result || !result.token) throw new Error('服务器未返回注册令牌');
            const user = await finishLogin(result.token, result.username || username.trim());
            if (onSuccess) onSuccess(user);
        } catch (e) {
            if (mountedRef.current) {
                setErrorText(intl.formatMessage(messages.accountLoginFail, {
                    error: (e && e.message) || '未知错误'
                }));
                loadCaptcha();
            }
        } finally {
            if (mountedRef.current) setSubmitting(false);
        }
    }, [
        submitting, captchaLoading, powSolving, captchaToken, captchaPowNonce,
        username, password, confirmPassword, email, captchaAnswer,
        intl, finishLogin, loadCaptcha, onSuccess
    ]);

    const isRegister = mode === 'register';
    const disabled = submitting || captchaLoading || powSolving;

    const handleToggleMode = useCallback(() => {
        setErrorText('');
        setMode(current => (current === 'register' ? 'login' : 'register'));
    }, []);

    const captchaNode = captchaLoading ? (
        <div className={styles.captchaPlaceholder}>
            {intl.formatMessage(messages.accountCaptchaLoading)}
        </div>
    ) : (captchaError || !captchaDataUrl) ? (
        <div className={styles.captchaError}>
            {intl.formatMessage(messages.accountCaptchaRetry)}
        </div>
    ) : (
        <img
            className={styles.captchaImage}
            src={captchaDataUrl}
            draggable={false}
            alt="captcha"
        />
    );

    return (
        <ThemedWindow
            id="skyCtspaceLoginWindow"
            title={intl.formatMessage(isRegister ?
                messages.accountRegisterWindowTitle :
                messages.accountWindowTitle)}
            icon={ctspaceIcon}
            iconColor
            width={980}
            height={648}
            disableMaximize
            disableResize
            onClose={handleCancel}
        >
            <div className={styles.root}>
                <aside className={styles.brandPane}>
                    <div className={classNames(styles.ring, styles.ringInner)} />
                    <div className={styles.ring} />
                    <div className={styles.brandTop}>
                        <img
                            className={styles.brandLogo}
                            src={ctspaceIcon}
                            alt=""
                        />
                        <div>
                            <div className={styles.brandName}>
                                {intl.formatMessage(messages.accountBrandName)}
                            </div>
                            <div className={styles.brandSub}>
                                {intl.formatMessage(messages.accountBrandSub)}
                            </div>
                        </div>
                    </div>
                    <div className={styles.brandBody}>
                        <div className={styles.brandTitle}>
                            {intl.formatMessage(messages.accountBrandTitle)}
                        </div>
                        <div className={styles.brandDesc}>
                            {intl.formatMessage(messages.accountBrandDesc)}
                        </div>
                        <ul className={styles.points}>
                            <li className={styles.point}>
                                <span className={styles.pointIcon}>{'✓'}</span>
                                <span>{intl.formatMessage(messages.accountBrandPoint1)}</span>
                            </li>
                            <li className={styles.point}>
                                <span className={styles.pointIcon}>{'✓'}</span>
                                <span>{intl.formatMessage(messages.accountBrandPoint2)}</span>
                            </li>
                            <li className={styles.point}>
                                <span className={styles.pointIcon}>{'✓'}</span>
                                <span>{intl.formatMessage(messages.accountBrandPoint3)}</span>
                            </li>
                        </ul>
                    </div>
                    <div className={styles.brandFooter}>
                        <a
                            href="https://forum.ctspace.xyz"
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            {intl.formatMessage(messages.accountBrandFooterForum)}
                        </a>
                        <a
                            href="https://forum.ctspace.xyz/login"
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            {intl.formatMessage(messages.accountBrandFooterLogin)}
                        </a>
                    </div>
                </aside>

                <section className={styles.formPane}>
                    <div className={styles.card}>
                        <span className={styles.chip}>
                                {intl.formatMessage(messages.accountAuthChip)}
                            </span>
                        <div className={styles.cardTitle}>
                            {intl.formatMessage(isRegister ?
                                messages.accountRegisterCardTitle :
                                messages.accountLoginCardTitle)}
                        </div>
                        <div className={styles.cardDesc}>
                            {intl.formatMessage(isRegister ?
                                messages.accountRegisterCardDesc :
                                messages.accountLoginCardDesc)}
                        </div>

                        <div className={styles.fields}>
                            <div className={isRegister ? styles.field : classNames(styles.field, styles.fieldWide)}>
                                <label className={styles.label}>
                                    {intl.formatMessage(messages.accountUsername)}
                                </label>
                                <input
                                    className={styles.input}
                                    type="text"
                                    value={username}
                                    autoComplete="username"
                                    spellCheck={false}
                                    // eslint-disable-next-line react/jsx-no-bind
                                    onChange={e => setUsername(e.target.value)}
                                />
                            </div>

                            {isRegister && (
                                <div className={styles.field}>
                                    <label className={styles.label}>
                                        {intl.formatMessage(messages.accountEmail)}
                                    </label>
                                    <input
                                        className={styles.input}
                                        type="email"
                                        value={email}
                                        autoComplete="email"
                                        spellCheck={false}
                                        // eslint-disable-next-line react/jsx-no-bind
                                        onChange={e => setEmail(e.target.value)}
                                    />
                                </div>
                            )}

                            <div className={isRegister ? styles.field : classNames(styles.field, styles.fieldWide)}>
                                <label className={styles.label}>
                                    {intl.formatMessage(messages.accountPassword)}
                                </label>
                                <input
                                    className={styles.input}
                                    type="password"
                                    value={password}
                                    autoComplete={isRegister ? 'new-password' : 'current-password'}
                                    // eslint-disable-next-line react/jsx-no-bind
                                    onChange={e => setPassword(e.target.value)}
                                />
                            </div>

                            {isRegister && (
                                <div className={styles.field}>
                                    <label className={styles.label}>
                                        {intl.formatMessage(messages.accountConfirmPassword)}
                                    </label>
                                    <input
                                        className={styles.input}
                                        type="password"
                                        value={confirmPassword}
                                        autoComplete="new-password"
                                        // eslint-disable-next-line react/jsx-no-bind
                                        onChange={e => setConfirmPassword(e.target.value)}
                                    />
                                </div>
                            )}

                            <div className={classNames(styles.field, styles.fieldWide)}>
                                <label className={styles.label}>
                                    {intl.formatMessage(messages.accountCaptcha)}
                                </label>
                                <div className={styles.captchaRow}>
                                    <input
                                        className={styles.input}
                                        type="text"
                                        value={captchaAnswer}
                                        autoComplete="off"
                                        spellCheck={false}
                                        // eslint-disable-next-line react/jsx-no-bind
                                        onChange={e => setCaptchaAnswer(e.target.value)}
                                        // eslint-disable-next-line react/jsx-no-bind
                                        onKeyDown={e => {
                                            if (e.key !== 'Enter') return;
                                            if (isRegister) handleRegister();
                                            else handleLogin();
                                        }}
                                    />
                                    <button
                                        type="button"
                                        className={styles.captchaImageButton}
                                        title={intl.formatMessage(messages.accountCaptchaRefresh)}
                                        onClick={loadCaptcha}
                                    >
                                        {captchaNode}
                                    </button>
                                </div>
                                <div className={styles.hint}>
                                    {powSolving ?
                                        intl.formatMessage(messages.accountPowSolving) :
                                        intl.formatMessage(messages.accountCaptchaRefresh)}
                                </div>
                            </div>
                        </div>

                        {errorText && <div className={styles.error}>{errorText}</div>}

                        <button
                            type="button"
                            className={styles.submit}
                            disabled={disabled}
                            onClick={isRegister ? handleRegister : handleLogin}
                        >
                            {submitting ?
                                intl.formatMessage(isRegister ?
                                    messages.accountRegistering :
                                    messages.accountLoggingIn) :
                                intl.formatMessage(isRegister ?
                                    messages.accountRegisterAndContinue :
                                    messages.accountLoginAndContinue)}
                        </button>

                        <div className={styles.cardFooter}>
                            {intl.formatMessage(isRegister ?
                                messages.accountHaveAccount :
                                messages.accountNoAccount)}
                            {' '}
                            <button
                                type="button"
                                className={styles.linkButton}
                                disabled={submitting}
                                onClick={handleToggleMode}
                            >
                                {intl.formatMessage(isRegister ?
                                    messages.accountGoLogin :
                                    messages.accountRegisterEntry)}
                            </button>
                            {'。'}
                            {intl.formatMessage(messages.accountAccountScope)}
                        </div>
                    </div>
                </section>
            </div>
        </ThemedWindow>
    );
};

CtspaceLoginModal.propTypes = {
    intl: intlShape,
    initialMode: PropTypes.oneOf(['login', 'register']),
    onClose: PropTypes.func,
    onSuccess: PropTypes.func
};

export default injectIntl(CtspaceLoginModal);
