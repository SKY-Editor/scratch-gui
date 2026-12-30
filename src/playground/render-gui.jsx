import React from 'react';
import GUI from '../containers/gui.jsx';
import {initSkyEditorCloudBridge} from '../lib/sky-editor-cloud.js';
import {
    apiClient,
    sessionManager,
    bindSessionApi,
    setApiBaseUrl
} from '../../../skyeditor-account/src/index.js';

// 浏览器端统一走「同源代理」访问创客次元 API：URL 形如 /api/<path>，
// 由 webpack devServer.proxy（生产为等价反向代理）转发到
// https://forum.ctspace.xyz/api（见 webpack.config.js 的 '/api' proxy），
// 从而规避 forum.ctspace.xyz 对非白名单本地源的 CORS 拦截。
setApiBaseUrl('/api');

const searchParams = new URLSearchParams(location.search);
// 优先 URL 参数（embed 场景），其次取用户上次在设置窗口中选择并持久化的服务器，最后使用官方默认地址
const storedCloudHost = localStorage.getItem('sky:cloudHost');
const cloudHost = searchParams.get('cloud_host') || storedCloudHost || 'wss://clouddata.turbowarp.org';

/**
 * 编辑器启动时立即恢复登录态（不再等用户打开设置窗口）。
 * 统一账号中心负责持久化与校验，云接入桥订阅账号中心自动挂载/移除，
 * 云变量接入与后续功能无需各自关心登录时机。
 */
(function initSkyEditorAccount () {
    bindSessionApi(apiClient);
    // 云接入桥跟随统一账号中心：任何入口登录/登出都会自动同步
    initSkyEditorCloudBridge();
    if (sessionManager.isLoggedIn()) {
        sessionManager.refresh().catch(() => {});
        return;
    }
    sessionManager.restore().catch(() => {});
}());

const RenderGUI = props => (
    <GUI
        cloudHost={cloudHost}
        canUseCloud
        hasCloudPermission
        canSave={false}
        basePath={process.env.ROOT}
        canEditTitle
        enableCommunity
        {...props}
    />
);

export default RenderGUI;
