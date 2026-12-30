/**
 * 统一登录窗口宿主
 * ---------------------------------------------------------------------------
 * 挂在编辑器根节点（gui.jsx）里的一个「空组件」：
 *   - 启动时向统一账号中心注册「打开登录窗口」的实现；
 *   - 任何功能调用 accounts.requireLogin('ctspace' | 'netease')，
 *     已登录直接返回账号资料，未登录才在这里弹出对应登录窗口；
 *   - 多个功能同时请求时按队列逐个弹，多个调用各自拿到自己的结果。
 *
 * 因此业务方不需要关心「用哪种登录方式」，也不需要在每个功能里重复写登录表单。
 */
import React, {useCallback, useEffect, useRef, useState} from 'react';

import {accounts} from '../../../../skyeditor-account/src/index.js';
import CtspaceLoginModal from './ctspace-login-modal.jsx';
import PointereLoginModal from './pointere-login-modal.jsx';
import PdriveLoginModal from './pdrive-login-modal.jsx';
import NeteaseLoginModal from './netease-login-modal.jsx';

const SUPPORTED_PROVIDERS = ['ctspace', 'pointere', 'pdrive', 'netease'];

const AccountLoginHost = () => {
    // React state 只负责触发渲染；队列真值放在 ref 里，避免闭包拿到旧队列
    const queueRef = useRef([]);
    const [queue, setQueue] = useState([]);

    const enqueue = useCallback(request => {
        queueRef.current = [...queueRef.current, request];
        setQueue(queueRef.current);
    }, []);

    const finish = useCallback(result => {
        const head = queueRef.current[0];
        if (!head) return;
        queueRef.current = queueRef.current.slice(1);
        setQueue(queueRef.current);
        try {
            head.resolve(result || null);
        } catch (e) {
            // 调用方已卸载时 resolve 失败可忽略
        }
    }, []);

    useEffect(() => {
        const unregister = accounts.registerLoginHandler((providerId, options) => new Promise(resolve => {
            enqueue({providerId, options: options || {}, resolve});
        }));
        return unregister;
    }, [enqueue]);

    const current = queue.length > 0 ? queue[0] : null;
    const providerId = current ? current.providerId : null;

    // 未知提供方：不弹窗，直接按「取消」返回，避免业务方永远挂着
    useEffect(() => {
        if (current && SUPPORTED_PROVIDERS.indexOf(providerId) === -1) finish(null);
    }, [current, providerId, finish]);

    const handleClose = useCallback(() => finish(null), [finish]);
    const handleCtspaceSuccess = useCallback(profile => finish(profile), [finish]);
    const handlePointereSuccess = useCallback(profile => finish(profile), [finish]);
    const handlePdriveSuccess = useCallback(profile => finish(profile), [finish]);
    const handleNeteaseSuccess = useCallback(profile => {
        // onSuccess(null) 是「登出」，不算登录成功，继续留在弹窗里
        if (profile) finish(profile);
    }, [finish]);

    if (!current) return null;

    if (providerId === 'ctspace') {
        return (
            <CtspaceLoginModal
                initialMode={current.options.mode}
                onClose={handleClose}
                onSuccess={handleCtspaceSuccess}
            />
        );
    }

    if (providerId === 'pointere') {
        return (
            <PointereLoginModal
                onClose={handleClose}
                onSuccess={handlePointereSuccess}
            />
        );
    }

    if (providerId === 'pdrive') {
        return (
            <PdriveLoginModal
                onClose={handleClose}
                onSuccess={handlePdriveSuccess}
            />
        );
    }

    if (providerId === 'netease') {
        return (
            <NeteaseLoginModal
                title={current.options.title}
                onClose={handleClose}
                onSuccess={handleNeteaseSuccess}
            />
        );
    }

    return null;
};

export default AccountLoginHost;
