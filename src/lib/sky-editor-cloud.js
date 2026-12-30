/**
 * window.__SKYEDITOR_CLOUD__ 云接入桥的唯一定义点（SKY Editor）。
 *
 * 对象形状（token / user / cloudServer / apiClient / cloudProjectApi）只在本文件声明。
 * 统一账号改造后，桥的挂载与移除不再由各登录入口手工调用：
 * initSkyEditorCloudBridge() 订阅一次统一账号中心，创客次元登录态一变就同步全局桥，
 * 因此设置窗口、创客次元窗口、任意功能登录后，云变量消费方都能立刻拿到令牌。
 *
 * 仍保留 setSkyEditorCloud / clearSkyEditorCloud 两个显式方法，兼容历史调用点。
 */
import {
    accounts,
    apiClient,
    CTSPACE_CLOUD_SERVER,
    CloudProjectApi
} from '../../../skyeditor-account/src/index.js';

const PRIMARY_PROVIDER_ID = 'ctspace';

let bridgeInitialized = false;

/**
 * 挂载（或覆盖）云接入桥。
 * @param {string} token 登录令牌（由统一账号中心持久化）
 * @param {object|null} user 用户资料；空值统一落为 null
 */
export function setSkyEditorCloud(token, user) {
    window.__SKYEDITOR_CLOUD__ = {
        token,
        user: user || null,
        cloudServer: CTSPACE_CLOUD_SERVER,
        apiClient,
        cloudProjectApi: new CloudProjectApi(apiClient)
    };
}

/** 登出时移除云接入桥（幂等，不存在时无操作）。 */
export function clearSkyEditorCloud() {
    if (window.__SKYEDITOR_CLOUD__) {
        delete window.__SKYEDITOR_CLOUD__;
    }
}

/** 按统一账号中心当前状态同步一次桥 */
export function syncSkyEditorCloud() {
    const token = accounts.getToken(PRIMARY_PROVIDER_ID);
    if (token) {
        setSkyEditorCloud(token, accounts.getProfile(PRIMARY_PROVIDER_ID));
    } else {
        clearSkyEditorCloud();
    }
}

/**
 * 启动时调用一次：把云接入桥挂到统一账号中心上（幂等）。
 * 之后无论从哪个入口登录/登出创客次元，桥都会自动跟随。
 */
export function initSkyEditorCloudBridge() {
    if (bridgeInitialized) return;
    bridgeInitialized = true;
    accounts.subscribe(syncSkyEditorCloud);
    syncSkyEditorCloud();
}