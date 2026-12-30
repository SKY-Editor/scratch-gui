// 网易云账号登录（v10）：凭证已迁入统一账号中心
//
// 变化说明：
//   - 原实现自己在 localStorage 存一份 `sky-editor-music-player:netease-auth:v1`，
//     与创客次元登录各管各的，导致「每个功能一套登录」；
//   - 现在全部走 skyeditor-account 的统一账号中心（`skyeditor:accounts:v1`），
//     旧数据会在模块初始化时自动迁移（见 skyeditor-account/src/accounts.js）；
//   - 本文件只保留同名导出，避免播放器内几十处调用点大改。
//
// 业务方建议改用：
//   await accounts.requireLogin('netease');          // 需要登录时（已登录直接返回资料）
//   accounts.getCredential('netease').cookie;        // 已登录时直接取凭证
export {
    readAuth,
    saveAuth,
    clearAuth,
    clearBrowserCookie,
    withCookie,
    fetchQrCode,
    checkQrCode,
    fetchProfile,
    completeLogin
} from '../../../../skyeditor-account/src/index.js';