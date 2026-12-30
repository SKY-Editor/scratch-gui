/**
 * PointerEditor 授权窗口
 * ---------------------------------------------------------------------------
 * 走 SKYEditor 窗口体系（ThemedWindow → Win11Window），尺寸与创客次元登录窗口一致
 * （980 × 648），左右两栏：左栏品牌说明，右栏授权卡片。
 *
 * 登录、注册与授权都在这个窗口里完成，不打开任何网页：
 *   1. 输入 PointerE 账号密码 → 调 /api/login 拿站点令牌（密码不落地）；
 *   2. 卡片切到「确认授权」→ 展示将要授予的权限与账号；
 *   3. 点「允许授权」→ /api/oauth/authorize 换回一次性 code；
 *   4. code + PKCE verifier 换 access_token / refresh_token，写进统一账号中心。
 * 站点令牌只在这个窗口里短暂存在，换完 code 立即随组件卸载丢弃。
 *
 * 没有账号可以直接在窗口里注册（与官网 /register 同一套接口：图形验证码 +
 * /api/register）。注册成功后 PointerE 会发验证邮件，必须去邮箱点链接验证，
 * 验证完回到本窗口登录，所以注册后进入「等待验证」状态并支持重发邮件。
 *
 * 兜底路径：万一 /api/login 被服务端限制，卡片底部仍提供「改用浏览器授权」，
 * 以及「手动粘贴回调地址」，走官方授权页 + 本机 8601 回调的老路子。
 *
 * 与账号中心的关系：
 *   成功后 setAccount('pointere') + bindToPrimary('pointere')，
 *   之后任何功能都能通过 accounts.getCredential('pointere') 拿到 accessToken。
 */
import React, {useCallback, useEffect, useRef, useState} from 'react';
import PropTypes from 'prop-types';

import {
    accounts,
    POINTERE_PROVIDER_ID,
    pointereCredentialFromToken,
    createPkcePair,
    buildAuthorizeUrl,
    openAuthorizeWindow,
    exchangeCode,
    fetchUserInfo,
    loginWithPassword,
    requestAuthorizationCode,
    fetchRegisterCaptcha,
    registerAccount,
    resendVerificationEmail,
    parseCallbackUrl,
    resolveRedirectUri
} from '../../../../skyeditor-account/src/index.js';

import ThemedWindow from '../tw-themed-window/themed-window.jsx';
import styles from './ctspace-login-window.css';
// PointerE 站点图标（https://vable.ctspace.xyz/favicon.ico）已合成为白底圆角版本，
// 透明图标直接压在深色品牌栏上看不清。
import pointereIcon from './pointere-logo.png';
import {t as skyT} from '../../Theme/sky-editor/lib/i18n.js';

const STEP_LOGIN = 'login';
const STEP_CONSENT = 'consent';
const STEP_REGISTER = 'register';
const STEP_VERIFY = 'verify';

const RESEND_COOLDOWN_SECONDS = 120;

const PointereLoginModal = ({onClose, onSuccess}) => {
    const [step, setStep] = useState(STEP_LOGIN);
    const [account, setAccount] = useState('');
    const [password, setPassword] = useState('');
    // 站点会话（/api/login 的结果）只活在这个窗口里，不进账号中心
    const [siteSession, setSiteSession] = useState(null);
    // 空字符串表示空闲，否则就是当前动作的文案（同时用于禁用按钮）
    const [busyLabel, setBusyLabel] = useState('');
    const [errorText, setErrorText] = useState('');
    const [manualMode, setManualMode] = useState(false);
    const [manualUrl, setManualUrl] = useState('');

    // 注册表单
    const [regUsername, setRegUsername] = useState('');
    const [regEmail, setRegEmail] = useState('');
    const [regPassword, setRegPassword] = useState('');
    const [regConfirm, setRegConfirm] = useState('');
    const [captchaAnswer, setCaptchaAnswer] = useState('');
    const [captcha, setCaptcha] = useState(null);
    const [captchaLoading, setCaptchaLoading] = useState(false);
    // 注册成功后等验证邮件：记邮箱 + 重发冷却
    const [registeredEmail, setRegisteredEmail] = useState('');
    const [resendLeft, setResendLeft] = useState(0);

    // PKCE 参数只放内存：verifier 是这次授权的唯一密钥
    const flowRef = useRef(null);
    const mountedRef = useRef(true);

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
        };
    }, []);

    const busy = Boolean(busyLabel);

    const handleCancel = useCallback(() => {
        if (onClose) onClose();
    }, [onClose]);

    useEffect(() => {
        const onKeyDown = e => {
            if (e.key === 'Escape') handleCancel();
        };
        window.addEventListener('keydown', onKeyDown, true);
        return () => window.removeEventListener('keydown', onKeyDown, true);
    }, [handleCancel]);

    /** 重发验证邮件的倒计时 */
    useEffect(() => {
        if (resendLeft <= 0) return;
        const timer = window.setTimeout(() => {
            setResendLeft(value => Math.max(0, value - 1));
        }, 1000);
        return () => window.clearTimeout(timer);
    }, [resendLeft]);

    const startResendCooldown = useCallback(seconds => {
        setResendLeft(Math.max(1, Math.ceil(Number(seconds) || RESEND_COOLDOWN_SECONDS)));
    }, []);

    /** 每次授权都要一对新的 PKCE 参数，复用过期的 verifier 会导致换令牌失败 */
    const startFlow = useCallback(async () => {
        const {verifier, challenge, state} = await createPkcePair();
        const redirectUri = resolveRedirectUri();
        flowRef.current = {verifier, challenge, state, redirectUri};
        return flowRef.current;
    }, []);

    /** 拿授权码换令牌、取资料、写进账号中心 */
    const completeWithCode = useCallback(async code => {
        const flow = flowRef.current;
        if (!flow) throw new Error('授权会话已失效，请重新授权');
        setBusyLabel(skyT("正在完成授权…"));
        const tokenResponse = await exchangeCode({
            code,
            verifier: flow.verifier,
            redirectUri: flow.redirectUri
        });
        if (!tokenResponse || !tokenResponse.access_token) throw new Error('服务器没有返回访问令牌');
        const credential = pointereCredentialFromToken(tokenResponse, null);
        const profile = await fetchUserInfo(credential.accessToken);
        accounts.setAccount(POINTERE_PROVIDER_ID, {credential, profile});
        accounts.bindToPrimary(POINTERE_PROVIDER_ID);
        return profile;
    }, []);

    const failWith = useCallback(e => {
        if (!mountedRef.current) return;
        setBusyLabel('');
        setErrorText((e && e.message) || skyT("操作失败，请重试"));
    }, []);

    const loadCaptcha = useCallback(async () => {
        setCaptchaLoading(true);
        try {
            const next = await fetchRegisterCaptcha();
            if (!mountedRef.current) return;
            setCaptcha(next);
            setCaptchaAnswer('');
        } catch (e) {
            if (!mountedRef.current) return;
            setCaptcha(null);
            setErrorText((e && e.message) || skyT("验证码加载失败，请点击图片重试"));
        } finally {
            if (mountedRef.current) setCaptchaLoading(false);
        }
    }, []);

    /** 第一步：账号密码 → 站点令牌 */
    const handleSignIn = useCallback(async () => {
        if (busy) return;
        setErrorText('');
        const trimmedAccount = account.trim();
        if (!trimmedAccount || !password) {
            setErrorText(skyT("请输入 PointerE 账号和密码"));
            return;
        }
        setBusyLabel(skyT("正在登录 PointerE…"));
        try {
            await startFlow();
            const session = await loginWithPassword({account: trimmedAccount, password});
            if (!mountedRef.current) return;
            setSiteSession(session);
            setPassword('');
            setBusyLabel('');
            setStep(STEP_CONSENT);
        } catch (e) {
            failWith(e);
        }
    }, [account, password, busy, startFlow, failWith]);

    /** 第二步：确认授权 → code → 令牌 */
    const handleAllow = useCallback(async () => {
        if (busy) return;
        const flow = flowRef.current;
        if (!siteSession || !flow) {
            setStep(STEP_LOGIN);
            setErrorText(skyT("登录状态已失效，请重新登录"));
            return;
        }
        setErrorText('');
        setBusyLabel(skyT("正在授权…"));
        try {
            const {code} = await requestAuthorizationCode({
                siteToken: siteSession.token,
                redirectUri: flow.redirectUri,
                challenge: flow.challenge,
                state: flow.state
            });
            const profile = await completeWithCode(code);
            if (mountedRef.current && onSuccess) onSuccess(profile);
        } catch (e) {
            failWith(e);
        }
    }, [busy, siteSession, completeWithCode, onSuccess, failWith]);

    /** 注册：本地校验 → /api/register → 等待邮箱验证 */
    const handleRegister = useCallback(async () => {
        if (busy) return;
        setErrorText('');
        const username = regUsername.trim();
        const email = regEmail.trim();
        if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) {
            setErrorText(skyT("用户名需为 3-20 位字母、数字或下划线"));
            return;
        }
        if (!email) {
            setErrorText(skyT("请填写邮箱"));
            return;
        }
        if (regPassword.length < 8) {
            setErrorText(skyT("密码至少 8 位"));
            return;
        }
        if (regPassword !== regConfirm) {
            setErrorText(skyT("两次输入的密码不一致"));
            return;
        }
        if (!captcha || !captcha.id) {
            setErrorText(skyT("验证码尚未加载，请点击图片重试"));
            return;
        }
        if (!captchaAnswer.trim()) {
            setErrorText(skyT("请输入图形验证码"));
            return;
        }
        setBusyLabel(skyT("正在创建账号…"));
        try {
            await registerAccount({
                username,
                email,
                password: regPassword,
                captchaId: captcha.id,
                captchaAnswer: captchaAnswer.trim()
            });
            if (!mountedRef.current) return;
            setRegisteredEmail(email);
            // 验证完回来登录时把账号预填上
            setAccount(email);
            setRegPassword('');
            setRegConfirm('');
            setCaptchaAnswer('');
            setCaptcha(null);
            setBusyLabel('');
            setStep(STEP_VERIFY);
            startResendCooldown(RESEND_COOLDOWN_SECONDS);
        } catch (e) {
            failWith(e);
            // 图形验证码一次性，失败必须换一张
            loadCaptcha();
        }
    }, [
        busy,
        regUsername,
        regEmail,
        regPassword,
        regConfirm,
        captcha,
        captchaAnswer,
        startResendCooldown,
        failWith,
        loadCaptcha
    ]);

    const handleResend = useCallback(async () => {
        if (busy || resendLeft > 0 || !registeredEmail) return;
        setErrorText('');
        setBusyLabel(skyT("正在发送验证邮件…"));
        try {
            const result = await resendVerificationEmail(registeredEmail);
            if (!mountedRef.current) return;
            setBusyLabel('');
            startResendCooldown((result && result.retryAfter) || RESEND_COOLDOWN_SECONDS);
        } catch (e) {
            failWith(e);
        }
    }, [busy, resendLeft, registeredEmail, startResendCooldown, failWith]);

    /** 兜底：打开官方授权页（需要本机 8601 回调能被读到） */
    const handleBrowserAuthorize = useCallback(async () => {
        if (busy) return;
        setErrorText('');
        setBusyLabel(skyT("等待浏览器授权…"));
        try {
            const flow = await startFlow();
            const url = buildAuthorizeUrl(flow);
            const {code} = await openAuthorizeWindow({
                url,
                redirectUri: flow.redirectUri,
                state: flow.state
            });
            const profile = await completeWithCode(code);
            if (mountedRef.current && onSuccess) onSuccess(profile);
        } catch (e) {
            failWith(e);
        }
    }, [busy, startFlow, completeWithCode, onSuccess, failWith]);

    /** 兜底：手动粘贴回调地址 */
    const handleManualSubmit = useCallback(async () => {
        if (busy) return;
        setErrorText('');
        setBusyLabel(skyT("正在完成授权…"));
        try {
            const {code, state} = parseCallbackUrl(manualUrl);
            const flow = flowRef.current || (await startFlow());
            if (state && flow.state && state !== flow.state) {
                throw new Error('回调地址与本次授权不匹配，请重新授权');
            }
            const profile = await completeWithCode(code);
            if (mountedRef.current && onSuccess) onSuccess(profile);
        } catch (e) {
            failWith(e);
        }
    }, [busy, manualUrl, startFlow, completeWithCode, onSuccess, failWith]);

    const handleSubmit = useCallback(e => {
        if (e && e.preventDefault) e.preventDefault();
        if (manualMode) {
            handleManualSubmit();
            return;
        }
        if (step === STEP_CONSENT) {
            handleAllow();
            return;
        }
        if (step === STEP_REGISTER) {
            handleRegister();
            return;
        }
        if (step === STEP_VERIFY) {
            setErrorText('');
            setStep(STEP_LOGIN);
            return;
        }
        handleSignIn();
    }, [manualMode, step, handleManualSubmit, handleAllow, handleRegister, handleSignIn]);

    const handleSwitchAccount = useCallback(() => {
        if (busy) return;
        flowRef.current = null;
        setSiteSession(null);
        setPassword('');
        setErrorText('');
        setStep(STEP_LOGIN);
    }, [busy]);

    const handleToggleManual = useCallback(() => {
        setErrorText('');
        setManualMode(value => !value);
    }, []);

    const handleOpenRegister = useCallback(() => {
        if (busy) return;
        setErrorText('');
        setManualMode(false);
        setStep(STEP_REGISTER);
        loadCaptcha();
    }, [busy, loadCaptcha]);

    const handleBackToLogin = useCallback(() => {
        if (busy) return;
        setErrorText('');
        setStep(STEP_LOGIN);
    }, [busy]);

    const displayName = (siteSession && siteSession.user &&
        (siteSession.user.nickname || siteSession.user.username)) || skyT("PointerE 用户");
    const handleText = (siteSession && siteSession.user &&
        (siteSession.user.email || siteSession.user.username)) || '';
    const avatarText = String(displayName)
        .trim()
        .slice(0, 1)
        .toUpperCase() || 'P';

    let submitLabel = '';
    if (manualMode) submitLabel = busy ? busyLabel : skyT("完成授权");
    else if (step === STEP_CONSENT) submitLabel = busy ? busyLabel : skyT("允许授权");
    else if (step === STEP_REGISTER) submitLabel = busy ? busyLabel : skyT("创建账号");
    else if (step === STEP_VERIFY) submitLabel = skyT("我已完成验证，去登录");
    else submitLabel = busy ? busyLabel : skyT("登录并继续");

    let cardDesc = skyT("点击下方按钮，在这个窗口里登录 PointerE 并允许授权；完成后这个窗口会自动继续。");
    if (step === STEP_CONSENT) {
        // 权限列表已从卡片里去掉，这里把「下列权限」改成直接说清授权范围
        cardDesc = skyT("确认后 SKYEditor 会获得读取账号资料、加入协作房间，以及读写与分享指向云盘文件的权限；你随时可以在设置里解除绑定。");
    } else if (step === STEP_REGISTER) {
        cardDesc = skyT("填写下面几项创建 PointerE 账号；创建后需要去邮箱点验证链接，验证完回到这里登录。");
    } else if (step === STEP_VERIFY) {
        cardDesc = skyT("验证邮件已发送到 {p0}。请在邮箱里点验证链接，然后回到这个窗口登录。", {p0: registeredEmail});
    }

    return (
        <ThemedWindow
            id="skyPointereLoginWindow"
            title={skyT("PointerEditor · 授权")}
            icon={pointereIcon}
            iconColor
            width={980}
            height={648}
            disableMaximize
            disableResize
            onClose={handleCancel}
        >
            <div className={styles.root}>
                <aside className={styles.brandPane}>
                    <div className={`${styles.ring} ${styles.ringInner}`} />
                    <div className={styles.ring} />
                    <div className={styles.brandTop}>
                        <img
                            className={styles.brandLogo}
                            src={pointereIcon}
                            alt=""
                        />
                        <div>
                            <div className={styles.brandName}>{'PointerEditor'}</div>
                            <div className={styles.brandSub}>{'POINTERE · COLLAB'}</div>
                        </div>
                    </div>
                    <div className={styles.brandBody}>
                        <div className={styles.brandTitle}>
                            {skyT("把 PointerEditor 账号安全地接入 SKYEditor。")}
                        </div>
                        <div className={styles.brandDesc}>
                            {skyT("SKYEditor 只拿到你允许的授权令牌，不会接触密码；协作令牌按房间单独申请，两小时后自动失效。")}
                        </div>
                        <ul className={styles.points}>
                            <li className={styles.point}>
                                <span className={styles.pointIcon}>{'✓'}</span>
                                <span>{skyT("OAuth 2.0 + PKCE，密码只在登录 PointerE 时使用")}</span>
                            </li>
                            <li className={styles.point}>
                                <span className={styles.pointIcon}>{'✓'}</span>
                                <span>{skyT("令牌只保存在本机，可随时在设置里解除绑定")}</span>
                            </li>
                            <li className={styles.point}>
                                <span className={styles.pointIcon}>{'✓'}</span>
                                <span>{skyT("接入协作云服务：房间同步、多光标、聊天")}</span>
                            </li>
                        </ul>
                    </div>
                    <div className={styles.brandFooter}>
                        <a
                            href="https://vable.ctspace.xyz/docs/collab"
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            {skyT("协作服务文档")}
                        </a>
                        <a
                            href="https://vable.ctspace.xyz"
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            {skyT("打开 PointerE")}
                        </a>
                    </div>
                </aside>

                <section className={styles.formPane}>
                    <form
                        className={styles.card}
                        onSubmit={handleSubmit}
                    >
                        <span className={styles.chip}>{'AUTHORIZE'}</span>
                        <div className={styles.cardTitle}>{skyT("连接 PointerEditor")}</div>
                        <div className={styles.cardDesc}>{cardDesc}</div>

                        <div className={`${styles.cardSlot} ${step === STEP_REGISTER ? styles.cardSlotTall : ''}`}>
                            {step === STEP_CONSENT ? (
                                <div className={styles.accountChip}>
                                    <span className={styles.accountAvatar}>{avatarText}</span>
                                    <span className={styles.accountInfo}>
                                        <span className={styles.accountNick}>{displayName}</span>
                                        {handleText ? (
                                            <span className={styles.accountHandle}>{handleText}</span>
                                        ) : null}
                                    </span>
                                </div>
                            ) : null}

                            {step === STEP_VERIFY ? (
                                <div className={styles.accountChip}>
                                    <span className={styles.accountAvatar}>
                                        {String(registeredEmail)
                                            .trim()
                                            .slice(0, 1)
                                            .toUpperCase() || 'P'}
                                    </span>
                                    <span className={styles.accountInfo}>
                                        <span className={styles.accountNick}>{skyT("等待邮箱验证")}</span>
                                        <span className={styles.accountHandle}>{registeredEmail}</span>
                                    </span>
                                </div>
                            ) : null}

                            {manualMode ? (
                                <div className={styles.fields}>
                                    <div className={`${styles.field} ${styles.fieldWide}`}>
                                        <label className={styles.label}>
                                            {skyT("浏览器地址栏里的回调地址")}
                                        </label>
                                        <input
                                            className={styles.input}
                                            type="text"
                                            value={manualUrl}
                                            spellCheck={false}
                                            placeholder={'http://localhost:8601/oauth/pointere/callback?code=…'}
                                            // eslint-disable-next-line react/jsx-no-bind
                                            onChange={e => setManualUrl(e.target.value)}
                                        />
                                        <div className={styles.hint}>
                                            {skyT("把授权后跳转到的整条地址复制过来即可")}
                                        </div>
                                    </div>
                                </div>
                            ) : null}

                            {step === STEP_LOGIN && !manualMode ? (
                                <div className={styles.fields}>
                                    <div className={`${styles.field} ${styles.fieldWide}`}>
                                        <label className={styles.label}>{skyT("PointerE 用户名或邮箱")}</label>
                                        <input
                                            className={styles.input}
                                            type="text"
                                            value={account}
                                            spellCheck={false}
                                            autoComplete="username"
                                            maxLength={254}
                                            placeholder={skyT("pointeruser 或 you@example.com")}
                                            // eslint-disable-next-line react/jsx-no-bind
                                            onChange={e => setAccount(e.target.value)}
                                        />
                                    </div>
                                    <div className={`${styles.field} ${styles.fieldWide}`}>
                                        <label className={styles.label}>{skyT("密码")}</label>
                                        <input
                                            className={styles.input}
                                            type="password"
                                            value={password}
                                            autoComplete="current-password"
                                            maxLength={256}
                                            placeholder={skyT("请输入 PointerE 密码")}
                                            // eslint-disable-next-line react/jsx-no-bind
                                            onChange={e => setPassword(e.target.value)}
                                        />
                                    </div>
                                </div>
                            ) : null}

                            {step === STEP_REGISTER ? (
                                <div className={styles.fields}>
                                    <div className={styles.field}>
                                        <label className={styles.label}>{skyT("用户名")}</label>
                                        <input
                                            className={styles.input}
                                            type="text"
                                            value={regUsername}
                                            spellCheck={false}
                                            autoComplete="username"
                                            maxLength={20}
                                            placeholder={skyT("3-20 位字母、数字或下划线")}
                                            // eslint-disable-next-line react/jsx-no-bind
                                            onChange={e => setRegUsername(e.target.value)}
                                        />
                                    </div>
                                    <div className={styles.field}>
                                        <label className={styles.label}>{skyT("邮箱")}</label>
                                        <input
                                            className={styles.input}
                                            type="email"
                                            value={regEmail}
                                            spellCheck={false}
                                            autoComplete="email"
                                            maxLength={120}
                                            placeholder={'you@example.com'}
                                            // eslint-disable-next-line react/jsx-no-bind
                                            onChange={e => setRegEmail(e.target.value)}
                                        />
                                    </div>
                                    <div className={styles.field}>
                                        <label className={styles.label}>{skyT("密码")}</label>
                                        <input
                                            className={styles.input}
                                            type="password"
                                            value={regPassword}
                                            autoComplete="new-password"
                                            maxLength={128}
                                            placeholder={skyT("至少 8 位")}
                                            // eslint-disable-next-line react/jsx-no-bind
                                            onChange={e => setRegPassword(e.target.value)}
                                        />
                                    </div>
                                    <div className={styles.field}>
                                        <label className={styles.label}>{skyT("确认密码")}</label>
                                        <input
                                            className={styles.input}
                                            type="password"
                                            value={regConfirm}
                                            autoComplete="new-password"
                                            maxLength={128}
                                            placeholder={skyT("再次输入密码")}
                                            // eslint-disable-next-line react/jsx-no-bind
                                            onChange={e => setRegConfirm(e.target.value)}
                                        />
                                    </div>
                                    <div className={`${styles.field} ${styles.fieldWide}`}>
                                        <label className={styles.label}>{skyT("图形验证码")}</label>
                                        <div className={styles.captchaRow}>
                                            <input
                                                className={styles.input}
                                                type="text"
                                                value={captchaAnswer}
                                                spellCheck={false}
                                                autoComplete="off"
                                                maxLength={6}
                                                placeholder={skyT("不区分大小写")}
                                                // eslint-disable-next-line react/jsx-no-bind
                                                onChange={e => setCaptchaAnswer(e.target.value)}
                                            />
                                            <button
                                                type="button"
                                                className={styles.captchaImageButton}
                                                title={skyT("点击刷新验证码")}
                                                onClick={loadCaptcha}
                                            >
                                                {captcha && captcha.image ? (
                                                    <img
                                                        className={styles.captchaImage}
                                                        src={captcha.image}
                                                        alt={skyT("图形验证码")}
                                                    />
                                                ) : (
                                                    <span className={styles.captchaPlaceholder}>
                                                        {captchaLoading ? skyT("加载中…") : skyT("点击重试")}
                                                    </span>
                                                )}
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            ) : null}
                        </div>

                        {errorText ? <div className={styles.error}>{errorText}</div> : null}

                        <button
                            type="submit"
                            className={styles.submit}
                            disabled={busy}
                        >
                            {submitLabel}
                        </button>

                        <div className={styles.cardFooter}>
                            {step === STEP_CONSENT ? (
                                <button
                                    type="button"
                                    className={styles.linkButton}
                                    disabled={busy}
                                    onClick={handleSwitchAccount}
                                >
                                    {skyT("不是这个账号？切换账号")}
                                </button>
                            ) : null}

                            {step === STEP_VERIFY ? (
                                <button
                                    type="button"
                                    className={styles.linkButton}
                                    disabled={busy || resendLeft > 0}
                                    onClick={handleResend}
                                >
                                    {resendLeft > 0 ?
                                        skyT("没收到？重新发送验证邮件（{p0}s）", {p0: resendLeft}) :
                                        skyT("没收到？重新发送验证邮件")}
                                </button>
                            ) : null}

                            {step === STEP_REGISTER ? (
                                <button
                                    type="button"
                                    className={styles.linkButton}
                                    disabled={busy}
                                    onClick={handleBackToLogin}
                                >
                                    {skyT("已有账号？去登录")}
                                </button>
                            ) : null}

                            {step === STEP_LOGIN && !manualMode ? (
                                <React.Fragment>
                                    <button
                                        type="button"
                                        className={styles.linkButton}
                                        disabled={busy}
                                        onClick={handleOpenRegister}
                                    >
                                        {skyT("还没有账号？注册一个")}
                                    </button>
                                    <div className={styles.footerRow}>
                                        <button
                                            type="button"
                                            className={styles.linkButton}
                                            disabled={busy}
                                            onClick={handleBrowserAuthorize}
                                        >
                                            {skyT("改用浏览器授权")}
                                        </button>
                                        <span className={styles.footerDot}>{' · '}</span>
                                        <button
                                            type="button"
                                            className={styles.linkButton}
                                            disabled={busy}
                                            onClick={handleToggleManual}
                                        >
                                            {skyT("手动粘贴回调地址")}
                                        </button>
                                    </div>
                                </React.Fragment>
                            ) : null}

                            {manualMode ? (
                                <button
                                    type="button"
                                    className={styles.linkButton}
                                    disabled={busy}
                                    onClick={handleToggleManual}
                                >
                                    {skyT("返回账号登录")}
                                </button>
                            ) : null}
                        </div>
                    </form>
                </section>
            </div>
        </ThemedWindow>
    );
};

PointereLoginModal.propTypes = {
    onClose: PropTypes.func,
    onSuccess: PropTypes.func
};

export default PointereLoginModal;
