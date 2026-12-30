/**
 * 指向云盘登录窗口
 * ---------------------------------------------------------------------------
 * 走 SKYEditor 窗口体系（ThemedWindow），尺寸与其它账号登录窗口一致（980 × 648），
 * 左栏品牌说明，右栏登录卡片。
 *
 * 登录全程在编辑器内完成，不打开任何网页、不需要用户去别处申请密钥：
 *   1. 窗口打开时经本机网关取一张图形验证码（GET /pdrive/captcha）；
 *   2. 输入指向云盘账号（邮箱）+ 密码 + 图形验证码 → POST /pdrive/login；
 *      账号开了二次验证时，网关返回 need2fa，卡片切到「二次验证码」一步继续；
 *   3. 网关在服务端换到 access_token / refresh_token 后只把 sessionId 交给这里，
 *      这里把它写进统一账号中心的 `pdrive` 提供方并挂到主账号下。
 *
 * 密码只在这一次登录请求里出现：提交后立即从组件状态清空，不写任何存储。
 * 云盘令牌不在页面里，见 skyeditor-pdrive/gateway.cjs。
 *
 * 与账号中心的关系：
 *   成功后 setAccount('pdrive') + bindToPrimary('pdrive')，
 *   云盘窗口与设置页都通过 accounts.getCredential('pdrive') 拿到 sessionId。
 */
import React, {useCallback, useEffect, useRef, useState} from 'react';
import PropTypes from 'prop-types';

import {
    accounts,
    PDRIVE_PROVIDER_ID,
    fetchDriveCaptcha,
    loginPdrive,
    submitPdrive2fa
} from '../../../../skyeditor-account/src/index.js';

import ThemedWindow from '../tw-themed-window/themed-window.jsx';
import styles from './ctspace-login-window.css';
// 指向云盘站点图标（与云盘窗口侧栏同一个文件）
import pdriveIcon from '../../Theme/sky-editor/components/ctspace-window/pointerdrive-logo.png';
import {t as skyT} from '../../Theme/sky-editor/lib/i18n.js';

const STEP_LOGIN = 'login';
const STEP_2FA = '2fa';

const PdriveLoginModal = ({onClose, onSuccess}) => {
    const [step, setStep] = useState(STEP_LOGIN);
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [captchaAnswer, setCaptchaAnswer] = useState('');
    const [captcha, setCaptcha] = useState(null);
    const [captchaLoading, setCaptchaLoading] = useState(false);
    const [otp, setOtp] = useState('');
    // 等待二次验证时网关给的临时凭证（只在窗口内存在）
    const [pendingId, setPendingId] = useState('');
    // 空字符串表示空闲，否则就是当前动作的文案（同时用于禁用按钮）
    const [busyLabel, setBusyLabel] = useState('');
    const [errorText, setErrorText] = useState('');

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

    /** 取一张新的图形验证码（一次性，提交失败必须换一张） */
    const loadCaptcha = useCallback(async () => {
        setCaptchaLoading(true);
        try {
            const next = await fetchDriveCaptcha();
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

    useEffect(() => {
        loadCaptcha();
    }, [loadCaptcha]);

    const failWith = useCallback(e => {
        if (!mountedRef.current) return;
        setBusyLabel('');
        setErrorText((e && e.message) || skyT("操作失败，请重试"));
    }, []);

    /** 登录成功：把 sessionId 与资料写进统一账号中心，并挂到主账号下 */
    const completeLogin = useCallback(result => {
        if (!result || !result.sessionId) {
            throw new Error('云盘登录响应缺少会话标识');
        }
        accounts.setAccount(PDRIVE_PROVIDER_ID, {
            credential: {sessionId: result.sessionId},
            profile: result.profile || null
        });
        accounts.bindToPrimary(PDRIVE_PROVIDER_ID);
        return result.profile || null;
    }, []);

    const handleSignIn = useCallback(async () => {
        if (busy) return;
        setErrorText('');
        const trimmedEmail = email.trim();
        if (!trimmedEmail || !password) {
            setErrorText(skyT("请输入指向云盘账号和密码"));
            return;
        }
        if (!captcha || !captcha.ticket) {
            setErrorText(skyT("验证码尚未加载，请点击图片重试"));
            return;
        }
        if (!captchaAnswer.trim()) {
            setErrorText(skyT("请输入图形验证码"));
            return;
        }
        setBusyLabel(skyT("正在登录指向云盘…"));
        try {
            const result = await loginPdrive({
                email: trimmedEmail,
                password,
                captcha: captchaAnswer.trim(),
                ticket: captcha.ticket
            });
            if (!mountedRef.current) return;
            // 密码只在上面这一次请求里出现，提交后立刻清空
            setPassword('');
            if (result && result.need2fa) {
                setPendingId(result.pendingId || '');
                setOtp('');
                setBusyLabel('');
                setStep(STEP_2FA);
                return;
            }
            const profile = completeLogin(result);
            if (mountedRef.current && onSuccess) onSuccess(profile);
        } catch (e) {
            failWith(e);
            // 图形验证码一次性，失败必须换一张
            loadCaptcha();
        }
    }, [busy, email, password, captcha, captchaAnswer, completeLogin, onSuccess, failWith, loadCaptcha]);

    const handleSubmitOtp = useCallback(async () => {
        if (busy) return;
        setErrorText('');
        const code = otp.trim();
        if (!code) {
            setErrorText(skyT("请输入二次验证码"));
            return;
        }
        setBusyLabel(skyT("正在验证…"));
        try {
            const result = await submitPdrive2fa({pendingId, otp: code});
            if (!mountedRef.current) return;
            const profile = completeLogin(result);
            if (mountedRef.current && onSuccess) onSuccess(profile);
        } catch (e) {
            failWith(e);
        }
    }, [busy, otp, pendingId, completeLogin, onSuccess, failWith]);

    const handleSubmit = useCallback(e => {
        if (e && e.preventDefault) e.preventDefault();
        if (step === STEP_2FA) {
            handleSubmitOtp();
            return;
        }
        handleSignIn();
    }, [step, handleSubmitOtp, handleSignIn]);

    const handleBackToLogin = useCallback(() => {
        if (busy) return;
        setErrorText('');
        setPendingId('');
        setOtp('');
        setStep(STEP_LOGIN);
        loadCaptcha();
    }, [busy, loadCaptcha]);

    const submitLabel = busy ?
        busyLabel :
        (step === STEP_2FA ? skyT("验证并登录") : skyT("登录"));

    const cardDesc = step === STEP_2FA ?
        skyT("这个账号开启了二次验证，请输入验证器应用里的 6 位验证码。") :
        skyT("输入指向云盘账号（邮箱）、密码和图形验证码；验证码看不清可以点图片换一张。");

    return (
        <ThemedWindow
            id="skyPdriveLoginWindow"
            title={skyT("指向云盘 · 登录")}
            icon={pdriveIcon}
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
                            src={pdriveIcon}
                            alt=""
                        />
                        <div>
                            <div className={styles.brandName}>{skyT("指向云盘")}</div>
                            <div className={styles.brandSub}>{'POINTERDRIVE · CLOUDREVE'}</div>
                        </div>
                    </div>
                    <div className={styles.brandBody}>
                        <div className={styles.brandTitle}>
                            {skyT("把指向云盘账号安全地接入 SKYEditor。")}
                        </div>
                        <div className={styles.brandDesc}>
                            {skyT("登录全程在这个窗口里完成，不跳转网页、不需要去别处申请密钥。密码只用于这一次登录请求，云盘令牌由本机网关托管。")}
                        </div>
                        <ul className={styles.points}>
                            <li className={styles.point}>
                                <span className={styles.pointIcon}>{'✓'}</span>
                                <span>{skyT("账号密码与图形验证码都在编辑器内完成")}</span>
                            </li>
                            <li className={styles.point}>
                                <span className={styles.pointIcon}>{'✓'}</span>
                                <span>{skyT("密码不保存、不写日志，提交后立即清空")}</span>
                            </li>
                            <li className={styles.point}>
                                <span className={styles.pointIcon}>{'✓'}</span>
                                <span>{skyT("云盘令牌不出本机网关，页面拿不到")}</span>
                            </li>
                        </ul>
                    </div>
                    <div className={styles.brandFooter}>
                        <span>{'cloud.ctspace.xyz/drive'}</span>
                    </div>
                </aside>

                <section className={styles.formPane}>
                    <form
                        className={styles.card}
                        onSubmit={handleSubmit}
                    >
                        <span className={styles.chip}>{'SIGN IN'}</span>
                        <div className={styles.cardTitle}>{skyT("登录指向云盘")}</div>
                        <div className={styles.cardDesc}>{cardDesc}</div>

                        <div className={styles.cardSlot}>
                            {step === STEP_LOGIN ? (
                                <div className={styles.fields}>
                                    <div className={`${styles.field} ${styles.fieldWide}`}>
                                        <label className={styles.label}>{skyT("账号（邮箱）")}</label>
                                        <input
                                            className={styles.input}
                                            type="text"
                                            value={email}
                                            spellCheck={false}
                                            autoComplete="username"
                                            maxLength={254}
                                            placeholder={'you@example.com'}
                                            // eslint-disable-next-line react/jsx-no-bind
                                            onChange={e => setEmail(e.target.value)}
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
                                            placeholder={skyT("请输入指向云盘密码")}
                                            // eslint-disable-next-line react/jsx-no-bind
                                            onChange={e => setPassword(e.target.value)}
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
                                                maxLength={8}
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

                            {step === STEP_2FA ? (
                                <div className={styles.fields}>
                                    <div className={`${styles.field} ${styles.fieldWide}`}>
                                        <label className={styles.label}>{skyT("二次验证码")}</label>
                                        <input
                                            className={styles.input}
                                            type="text"
                                            inputMode="numeric"
                                            value={otp}
                                            spellCheck={false}
                                            autoComplete="one-time-code"
                                            maxLength={10}
                                            placeholder={skyT("6 位数字验证码")}
                                            // eslint-disable-next-line react/jsx-no-bind
                                            onChange={e => setOtp(e.target.value)}
                                        />
                                        <div className={styles.hint}>
                                            {skyT("打开你绑定在指向云盘的验证器应用查看")}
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

                        {step === STEP_2FA ? (
                            <div className={styles.cardFooter}>
                                <button
                                    type="button"
                                    className={styles.linkButton}
                                    disabled={busy}
                                    onClick={handleBackToLogin}
                                >
                                    {skyT("返回账号登录")}
                                </button>
                            </div>
                        ) : null}
                    </form>
                </section>
            </div>
        </ThemedWindow>
    );
};

PdriveLoginModal.propTypes = {
    onClose: PropTypes.func,
    onSuccess: PropTypes.func
};

export default PdriveLoginModal;
