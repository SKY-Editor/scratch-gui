import React from 'react';

import SkyAlertBridge from './sky-alert-bridge.jsx';
import SkyNotificationViewport from './sky-notification-center.jsx';

/**
 * 右下角浮条通知宿主：
 * - Viewport 渲染通知队列；
 * - AlertBridge 把编辑器已有的内联提示额外镜像到浮条，不替换原提示。
 * @returns {React.ReactElement} 通知宿主
 */
const SkyNotificationHost = () => (
    <React.Fragment>
        <SkyAlertBridge />
        <SkyNotificationViewport />
    </React.Fragment>
);

export default SkyNotificationHost;
