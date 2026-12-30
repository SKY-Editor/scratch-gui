/**
 * AccountTab —— 设置窗口 · 账号页（account-tab.jsx）。
 *
 * 2026-12 统一账号改造：
 *   - 本页不再内嵌登录表单，「登录」只是一个功能按钮，点击后打开全编辑器共用的
 *     创客次元登录窗口（components/account/ctspace-login-modal.jsx）；
 *   - 其它任何功能要用创客次元账号，统一走 accounts.requireLogin('ctspace')，
 *     已登录直接拿凭证，未登录自动弹同一个窗口；
 *   - 已登录时展示创客次元个人主页：头图、头像框、头像、ID（昵称/用户名）与简介；
 *     头图和头像框直接读取创客次元 /api/deco/catalog 与账号资料里的 deco 配置；
 *     下方是「绑定其他账号」按钮，点击展开第三方账号绑定列表。
 *
 * 登录态来自 skyeditor-account 的 accounts（localStorage `skyeditor:accounts:v1`），
 * 通过 subscribe 与本页保持同步。
 */
import React, {useCallback, useEffect, useState} from 'react';
import {FormattedMessage, intlShape} from 'react-intl';
import classNames from 'classnames';

import styles from '../../../../components/menu-bar/settings-menu.css';
import accountStyles from '../../../../components/account/account-modal.css';
import accountTabStyles from './account-tab.css';
import {messages} from './settings-messages';
import {
    accounts,
    apiClient,
    clearProfileMediaCache,
    ensureProfileMediaCache,
    getCachedDecoCatalog,
    syncProfileMedia,
    syncProfileMediaCatalog
} from '../../../../../../skyeditor-account/src/index.js';
import {clearSkyEditorCloud} from '../../../../lib/sky-editor-cloud.js';
import notificationCenter from '../../../../lib/sky-notification-center.js';
import settingsIcon from '../../../../components/menu-bar/icon--settings.svg';
// 绑定列表用各家真实品牌图标，不再用名字首字兜底
import ctspaceLogo from '../ctspace-window/ctspace-logo.png';
import pdriveLogo from '../ctspace-window/pointerdrive-logo.png';
import pointereLogo from '../../../../components/account/pointere-logo.png';
import neteaseLogo from '../../../../components/account/netease-logo.png';

const PRIMARY_PROVIDER_ID = 'ctspace';
const CTSPACE_ORIGIN = 'https://forum.ctspace.xyz';
const CUSTOM_BANNER_RE = /^\/uploads\/banners\/[0-9a-f-]{36}\.webp$/i;
const HEX_COLOR_RE = /^#[0-9a-f]{3,8}$/i;

/** provider id → 品牌图标（192×192，白底/透明底圆角） */
const PROVIDER_LOGOS = {
    ctspace: ctspaceLogo,
    pointere: pointereLogo,
    pdrive: pdriveLogo,
    netease: neteaseLogo
};

const getProfileDeco = user => {
    const deco = user && user.deco && typeof user.deco === 'object' ? user.deco : {};
    const pickString = (first, second) => (
        typeof first === 'string' && first ? first :
            (typeof second === 'string' && second ? second : '')
    );
    return {
        avatarFrame: pickString(user && user.avatarFrame, deco.avatarFrame),
        bannerKind: pickString(deco.bannerKind, user && user.bannerKind),
        bannerRef: pickString(deco.bannerRef, user && user.bannerRef)
    };
};

// 与创客次元前端一致：frames[].ring 是一组十六进制颜色，用 conic-gradient 画头像框
const getFrameBackground = frame => {
    if (!frame || !Array.isArray(frame.ring) || frame.ring.length < 2) return '';
    const valid = frame.ring.every(color => typeof color === 'string' && HEX_COLOR_RE.test(color));
    if (!valid) return '';
    return `conic-gradient(from 0deg, ${frame.ring.join(', ')}, ${frame.ring[0]})`;
};

// 与创客次元前端一致：preset 使用 bannerPresets[].css；自定义/商城横幅使用 /uploads/banners/*.webp
const getBannerStyle = (bannerKind, bannerRef, catalog) => {
    if (bannerKind === 'preset' && catalog && Array.isArray(catalog.bannerPresets)) {
        const presets = catalog.bannerPresets;
        const preset = presets.find(item => item && item.key === bannerRef) ||
            presets.find(item => item && item.key === 'star');
        if (preset && typeof preset.css === 'string' && preset.css.trim()) {
            return {background: preset.css};
        }
    }
    if (typeof bannerRef === 'string' && CUSTOM_BANNER_RE.test(bannerRef)) {
        return {backgroundImage: `url("${CTSPACE_ORIGIN}${bannerRef}")`};
    }
    return null;
};

const AccountTab = ({intl}) => {
    const [, forceRender] = useState(0);
    const [busyId, setBusyId] = useState('');
    const [avatarBroken, setAvatarBroken] = useState(false);
    const [bindingsOpen, setBindingsOpen] = useState(false);

    const primaryAccount = accounts.getAccount(PRIMARY_PROVIDER_ID);
    const loggedIn = accounts.isLoggedIn(PRIMARY_PROVIDER_ID);
    const primaryProfile = (primaryAccount && primaryAccount.profile) || null;
    const [decoCatalog, setDecoCatalog] = useState(() => (
        loggedIn ? getCachedDecoCatalog(PRIMARY_PROVIDER_ID) : null
    ));
    // 头像 / 头图配置默认从本地缓存渲染，避免每次打开账号页都等待云端返回。
    // ensureProfileMediaCache 在缓存缺失或切换账号时用账号中心本地资料补建快照。
    const mediaCache = loggedIn ? ensureProfileMediaCache(PRIMARY_PROVIDER_ID, primaryProfile) : null;
    const user = (mediaCache && mediaCache.profile) || primaryProfile || null;
    const username = user && typeof user.username === 'string' ? user.username : '';
    const avatarUrl = user && typeof user.avatar === 'string' ? user.avatar : '';
    const bindableProviders = accounts.listBindableProviders();
    // 提示文案统一带账号名（创客次元 / PointerEditor / 网易云音乐），
    // 免得用户分不清是哪一家账号的结果。
    const primaryProvider = accounts.getProvider(PRIMARY_PROVIDER_ID);
    const primaryName = (primaryProvider && primaryProvider.name) || '';

    // 账号中心任何变化（登录 / 登出 / 绑定）都同步刷新本页
    useEffect(() => accounts.subscribe(() => {
        if (!accounts.isLoggedIn(PRIMARY_PROVIDER_ID)) {
            clearProfileMediaCache(PRIMARY_PROVIDER_ID);
            setDecoCatalog(null);
        }
        forceRender(n => n + 1);
    }), []);

    // 打开账号页时向云端做条件校验（If-None-Match / If-Modified-Since）：
    // 云端未修改（304）时沿用本地缓存的头像 / 头图 / 简介；
    // 只有检测到云端资料确实修改（200 且内容变化）才更新本地缓存并刷新页面。
    useEffect(() => {
        if (!loggedIn || !apiClient.getToken()) return;
        let cancelled = false;
        Promise.resolve(syncProfileMedia({
            api: apiClient,
            center: accounts,
            accountId: PRIMARY_PROVIDER_ID
        }))
            .then(result => {
                if (cancelled || !result) return;
                if (result.changed) forceRender(n => n + 1);
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, [loggedIn, username]);

    // 头像框与内置横幅样式来自创客次元公开装饰目录：默认读取本地缓存，
    // 后台条件校验，只有云端目录修改时才更新缓存并重绘。
    useEffect(() => {
        if (!loggedIn) {
            clearProfileMediaCache(PRIMARY_PROVIDER_ID);
            setDecoCatalog(null);
            return undefined;
        }
        const cachedCatalog = getCachedDecoCatalog(PRIMARY_PROVIDER_ID);
        if (cachedCatalog) setDecoCatalog(previous => previous || cachedCatalog);
        let cancelled = false;
        Promise.resolve(syncProfileMediaCatalog({
            api: apiClient,
            accountId: PRIMARY_PROVIDER_ID
        }))
            .then(result => {
                if (cancelled || !result || !result.changed || !result.catalog) return;
                setDecoCatalog(result.catalog);
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, [loggedIn]);

    useEffect(() => {
        setAvatarBroken(false);
    }, [avatarUrl]);

    /* ---------------- 主账号 ---------------- */

    const handleLogin = useCallback(async () => {
        setBusyId('login');
        const profile = await accounts.openLogin(PRIMARY_PROVIDER_ID, {mode: 'login'});
        setBusyId('');
        if (profile) {
            notificationCenter.success(
                intl.formatMessage(messages.accountLoginSuccess, {name: primaryName})
            );
        }
    }, [intl, primaryName]);

    const handleRegister = useCallback(() => {
        accounts.openLogin(PRIMARY_PROVIDER_ID, {mode: 'register'});
    }, []);

    const handleToggleBindings = useCallback(() => {
        setBindingsOpen(open => !open);
    }, []);

    const handleLogout = useCallback(async () => {
        setBusyId('logout');
        await accounts.logout(PRIMARY_PROVIDER_ID);
        clearProfileMediaCache(PRIMARY_PROVIDER_ID);
        setDecoCatalog(null);
        clearSkyEditorCloud();
        setBindingsOpen(false);
        setBusyId('');
        notificationCenter.success(
            intl.formatMessage(messages.accountLogoutDone, {name: primaryName})
        );
    }, [intl, primaryName]);

    /* ---------------- 绑定账号 ---------------- */

    const handleBind = useCallback(async provider => {
        // 该账号此前已登录过就直接补绑定关系，不必再扫一次码
        if (accounts.isLoggedIn(provider.id)) {
            accounts.bindToPrimary(provider.id);
            notificationCenter.success(intl.formatMessage(messages.accountBindSuccess, {name: provider.name}));
            return;
        }
        setBusyId(provider.id);
        const profile = await accounts.openLogin(provider.id, {
            mode: 'bind',
            title: intl.formatMessage(messages.accountBindTitle, {name: provider.name})
        });
        setBusyId('');
        if (profile) {
            // 扫码成功时 completeLogin 已自动绑定，这里兜一次保证状态一致
            accounts.bindToPrimary(provider.id);
            notificationCenter.success(intl.formatMessage(messages.accountBindSuccess, {name: provider.name}));
        }
    }, [intl]);

    const handleUnbind = useCallback(async provider => {
        setBusyId(provider.id);
        // 解除绑定 = 断开该账号授权：清凭证 + 清浏览器 cookie
        await accounts.logout(provider.id);
        setBusyId('');
        notificationCenter.success(
            intl.formatMessage(messages.accountUnbindDone, {name: provider.name})
        );
    }, [intl]);

    /* ---------------- 视图 ---------------- */

    const header = (
        <div className={styles.windowSectionHeader}>
            <img
                className={styles.windowTabIcon}
                src={settingsIcon}
                draggable={false}
                width={16}
                height={16}
                alt=""
            />
            <FormattedMessage {...messages.accountTab} />
            <div className={styles.windowSectionDivider} />
        </div>
    );

    // ---------- 未登录 ----------
    if (!loggedIn) {
        // 未登录时不渲染顶部分组标题（图标 + 「账号」）：卡片自己已经是完整的登录入口，
        // 上面再来一行标题只会重复占高度。
        return (
            <div className={styles.windowSettings}>
                <div className={styles.accountLanding}>
                    <img
                        className={styles.accountLoginLogo}
                        src={ctspaceLogo}
                        draggable={false}
                        alt=""
                    />
                    <div className={styles.accountLoginTitle}>
                        <FormattedMessage {...messages.accountLoginTitle} />
                    </div>
                    <div className={styles.accountLoginIntro}>
                        <FormattedMessage {...messages.accountLoginIntro} />
                    </div>
                    <button
                        className={styles.accountLoginBox}
                        disabled={busyId === 'login'}
                        onClick={handleLogin}
                    >
                        <span className={styles.accountLoginBoxLabel}>
                            <FormattedMessage {...messages.accountLoginEntry} />
                        </span>
                    </button>
                    <button
                        className={classNames(styles.accountGhostButton, styles.accountRegisterEntry)}
                        onClick={handleRegister}
                    >
                        <FormattedMessage {...messages.accountRegisterEntry} />
                    </button>
                </div>
            </div>
        );
    }

    // ---------- 已登录 ----------
    const rawBio = user ? (user.signature || user.bio || user.description || user.introduction || user.sign) : '';
    const bioText = (typeof rawBio === 'string' ? rawBio.trim() : '');
    const bio = bioText || intl.formatMessage(messages.accountBioFallback);
    const deco = getProfileDeco(user);
    const frame = decoCatalog && Array.isArray(decoCatalog.frames) ?
        decoCatalog.frames.find(item => item && item.key === deco.avatarFrame) :
        null;
    const frameBackground = getFrameBackground(frame);
    let ringStyle = null;
    if (frameBackground) {
        ringStyle = {background: frameBackground};
        if (typeof frame.glow === 'string' && frame.glow) {
            ringStyle.boxShadow = `0 0 10px ${frame.glow}`;
        }
    }
    const frameAnimClass = frame && frame.anim === 'spin' ?
        accountTabStyles.avatarRingSpin :
        (frame && frame.anim === 'pulse' ? accountTabStyles.avatarRingPulse : '');
    const bannerStyle = getBannerStyle(deco.bannerKind, deco.bannerRef, decoCatalog);
    const displayName = (user && typeof user.nickname === 'string' && user.nickname.trim()) ||
        username || '—';
    const handleText = username && displayName !== username ? `@${username}` : '';
    const levelNumber = user ? Number(user.level) : NaN;
    const showLevel = Number.isFinite(levelNumber) && levelNumber > 0;
    let connectedBindingCount = 0;
    bindableProviders.forEach(provider => {
        const account = accounts.getAccount(provider.id);
        if (account && (account.credential || account.profile)) connectedBindingCount += 1;
    });

    return (
        <div
            className={classNames(styles.windowSettings, accountTabStyles.accountPage)}
            data-account-page="true"
        >
            {header}

            <div
                className={accountTabStyles.profileCard}
                data-account-profile="true"
            >
                <div
                    className={accountTabStyles.profileCover}
                    style={bannerStyle || null}
                    data-account-banner="true"
                    data-account-banner-ready={bannerStyle ? 'true' : 'false'}
                    data-account-banner-kind={deco.bannerKind || ''}
                    data-account-banner-ref={deco.bannerRef || ''}
                >
                    <div className={accountTabStyles.profileCoverOverlay} />
                </div>
                <div className={accountTabStyles.profileIdentity}>
                    <div
                        className={classNames(
                            accountTabStyles.avatarStage,
                            frameBackground ? accountTabStyles.avatarStageFramed : null
                        )}
                        data-account-avatar-frame={frame ? frame.key : ''}
                        data-account-avatar-anim={frame && frame.anim ? frame.anim : ''}
                    >
                        {ringStyle ? (
                            <span
                                className={classNames(accountTabStyles.avatarRing, frameAnimClass)}
                                style={ringStyle}
                                aria-hidden="true"
                                data-account-ring="true"
                            />
                        ) : null}
                        <div className={accountTabStyles.avatarInner}>
                            {avatarUrl && !avatarBroken ? (
                                <img
                                    className={accountTabStyles.avatarImage}
                                    src={avatarUrl}
                                    draggable={false}
                                    alt=""
                                    // eslint-disable-next-line react/jsx-no-bind
                                    onError={() => setAvatarBroken(true)}
                                />
                            ) : (
                                <div className={accountTabStyles.avatarPlaceholder}>
                                    {user && user.username ? user.username[0].toUpperCase() : '?'}
                                </div>
                            )}
                        </div>
                    </div>
                    <div className={accountTabStyles.profileIdentityBody}>
                        <div className={accountTabStyles.profileNameRow}>
                            <span
                                className={accountTabStyles.profileName}
                                data-account-id="true"
                            >
                                {displayName}
                            </span>
                            {showLevel ? (
                                <span
                                    className={accountTabStyles.profileLevelBadge}
                                    data-account-level="true"
                                >
                                    {`LV${Math.floor(levelNumber)}`}
                                </span>
                            ) : null}
                            {handleText ? (
                                <span
                                    className={accountTabStyles.profileHandle}
                                    data-account-username="true"
                                >
                                    {handleText}
                                </span>
                            ) : null}
                        </div>
                        <div
                            className={bioText ?
                                accountTabStyles.profileBio :
                                classNames(accountTabStyles.profileBio, accountTabStyles.profileBioFallback)}
                            data-account-bio="true"
                        >
                            {bio}
                        </div>
                    </div>
                </div>
            </div>

            <div className={accountTabStyles.accountToolbar}>
                <div
                    className={accountTabStyles.cloudHint}
                    data-account-cloud-hint="true"
                >
                    <FormattedMessage {...messages.accountCloudBridgeTip} />
                </div>
                <button
                    className={accountTabStyles.logoutButton}
                    disabled={busyId === 'logout'}
                    data-account-logout="true"
                    onClick={handleLogout}
                >
                    <FormattedMessage {...messages.accountLogout} />
                </button>
            </div>

            {bindableProviders.length > 0 ? (
                <div className={accountTabStyles.bindBlock}>
                    <button
                        type="button"
                        className={classNames(
                            accountTabStyles.bindToggle,
                            bindingsOpen ? accountTabStyles.bindToggleOpen : null
                        )}
                        aria-expanded={bindingsOpen}
                        data-account-bind-toggle="true"
                        onClick={handleToggleBindings}
                    >
                        <span className={accountTabStyles.bindToggleLabel}>
                            <FormattedMessage {...messages.accountBindSection} />
                        </span>
                        {connectedBindingCount > 0 ? (
                            <span
                                className={accountTabStyles.bindToggleCount}
                                data-account-bind-count="true"
                            >
                                {`已绑定 ${connectedBindingCount}`}
                            </span>
                        ) : null}
                        <svg
                            className={accountTabStyles.bindToggleChevron}
                            viewBox="0 0 16 16"
                            fill="none"
                            aria-hidden="true"
                        >
                            <path
                                d="M4 6l4 4 4-4"
                                stroke="currentColor"
                                strokeWidth="1.6"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                            />
                        </svg>
                    </button>
                    {bindingsOpen ? (
                        <div
                            className={accountTabStyles.bindPanel}
                            data-account-bind-panel="true"
                        >
                            <div className={accountTabStyles.bindPanelHint}>
                                <FormattedMessage {...messages.accountBindHint} />
                            </div>
                            <div className={accountTabStyles.bindPanelRows}>
                                {bindableProviders.map(provider => {
                                    const account = accounts.getAccount(provider.id);
                                    const connected = Boolean(account && (account.credential || account.profile));
                                    const nickname = account && account.profile ? account.profile.nickname : '';
                                    const connectedText = intl.formatMessage(messages.accountConnected);
                                    const descText = connected ?
                                        (nickname ? `${nickname} · ${connectedText}` : connectedText) :
                                        `${provider.description || ''} · ` +
                                            `${intl.formatMessage(messages.accountDisconnected)}`;
                                    return (
                                        <div
                                            className={accountStyles.bindingRow}
                                            key={provider.id}
                                        >
                                            <span className={accountStyles.bindingIcon}>
                                                {PROVIDER_LOGOS[provider.id] ? (
                                                    <img
                                                        className={accountStyles.bindingIconImage}
                                                        src={PROVIDER_LOGOS[provider.id]}
                                                        alt=""
                                                    />
                                                ) : provider.name.slice(0, 1)}
                                            </span>
                                            <span className={accountStyles.bindingText}>
                                                <span className={accountStyles.bindingName}>{provider.name}</span>
                                                <span className={accountStyles.bindingDesc}>{descText}</span>
                                            </span>
                                            <span className={accountStyles.bindingActions}>
                                                {connected ? (
                                                    <button
                                                        className={classNames(
                                                            accountStyles.bindingButton,
                                                            accountStyles.bindingButtonDanger
                                                        )}
                                                        disabled={busyId === provider.id}
                                                        // eslint-disable-next-line react/jsx-no-bind
                                                        onClick={() => handleUnbind(provider)}
                                                    >
                                                        <FormattedMessage {...messages.accountUnbindAction} />
                                                    </button>
                                                ) : (
                                                    <button
                                                        className={accountStyles.bindingButton}
                                                        disabled={busyId === provider.id}
                                                        // eslint-disable-next-line react/jsx-no-bind
                                                        onClick={() => handleBind(provider)}
                                                    >
                                                        <FormattedMessage {...messages.accountBindAction} />
                                                    </button>
                                                )}
                                            </span>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    ) : null}
                </div>
            ) : null}
        </div>
    );
};

AccountTab.propTypes = {
    intl: intlShape
};

export {AccountTab};
