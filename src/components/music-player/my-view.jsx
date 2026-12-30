/**
 * 「我的」网易云账号弹窗（v10）
 * ---------------------------------------------------------------------------
 * 登录/扫码 UI 已抽成独立可复用组件 components/account/netease-login-modal.jsx，
 * 视觉与交互保持原样，只是从「播放器窗口内的绝对定位遮罩」改成
 * 「挂到 body 的独立弹窗」，这样设置页「绑定其他账号」等任何功能都能直接使用它。
 *
 * 这里只负责把播放器需要的回调（资料变更 / 轻提示 / 关闭）转接过去，
 * 并保持 autoCloseOnSuccess=false —— 音乐播放器里登录成功后要停留在账号信息卡。
 */
import React from 'react';
import PropTypes from 'prop-types';

import NeteaseLoginModal from '../account/netease-login-modal.jsx';

const MyView = ({onAuthChange, onToast, onClose}) => (
    <NeteaseLoginModal
        autoCloseOnSuccess={false}
        onClose={onClose}
        onSuccess={onAuthChange}
        onToast={onToast}
    />
);

MyView.propTypes = {
    onAuthChange: PropTypes.func,
    onToast: PropTypes.func,
    onClose: PropTypes.func
};

export default MyView;