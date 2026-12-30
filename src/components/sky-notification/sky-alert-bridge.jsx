import PropTypes from 'prop-types';
import React, {useEffect, useRef} from 'react';
import {connect} from 'react-redux';
import {injectIntl} from 'react-intl';

import {filterInlineAlerts} from '../../reducers/alerts';
import notificationCenter from '../../lib/sky-notification-center.js';

const LEVEL_TO_TYPE = {
    success: 'success',
    info: 'info',
    warn: 'warning',
    warning: 'warning',
    error: 'error'
};

const DEFAULT_DURATION = 4200;

const extractMessage = (content, intl) => {
    if (typeof content === 'string' || typeof content === 'number') {
        return String(content);
    }

    if (React.isValidElement(content)) {
        const props = content.props || {};
        if (props.id && intl && typeof intl.formatMessage === 'function') {
            try {
                return intl.formatMessage({
                    id: props.id,
                    defaultMessage: props.defaultMessage
                }, props.values);
            } catch (error) {
                // 缺少翻译时退回 defaultMessage
            }
        }
        if (typeof props.defaultMessage === 'string') {
            return props.defaultMessage;
        }
        if (typeof props.children === 'string') {
            return props.children;
        }
    }

    return '';
};

/**
 * 把编辑器原有的内联提示（保存中 / 已保存 / 还原点）额外镜像到右下角浮条。
 *
 * 只读取 Redux 的 inline alerts，不修改也不卸载：
 * - 菜单栏里的 InlineMessages 仍按原样显示；
 * - 标准弹窗（Alerts / 各窗口自己的弹窗）完全不动；
 * - 浮条只作为第二条通知通道，因此同一件事可能同时出现在原位和右下角。
 * @returns {null} 该组件不渲染可见内容
 */
const SkyAlertBridge = ({alertsList, intl}) => {
    const currentIdRef = useRef(null);
    const signatureRef = useRef('');

    useEffect(() => {
        const inlineAlerts = filterInlineAlerts(alertsList || []);
        const firstAlert = inlineAlerts[0];

        if (!firstAlert) {
            if (currentIdRef.current) {
                notificationCenter.dismiss(currentIdRef.current);
                currentIdRef.current = null;
            }
            signatureRef.current = '';
            return;
        }

        const message = extractMessage(firstAlert.content, intl);
        if (!message) return;

        const signature = [
            firstAlert.alertId,
            firstAlert.level,
            message
        ].join('|');

        if (signature === signatureRef.current && currentIdRef.current) {
            return;
        }

        if (currentIdRef.current) {
            notificationCenter.dismiss(currentIdRef.current);
            currentIdRef.current = null;
        }

        // 进行中的提示（转圈）不自动消失，等它被结果提示替换；
        // 有明确展示秒数的按原时长，其余给一个足够读完的默认时长。
        const duration = firstAlert.iconSpinner ?
            0 :
            (typeof firstAlert.maxDisplaySecs === 'number' && firstAlert.maxDisplaySecs > 0 ?
                firstAlert.maxDisplaySecs * 1000 : DEFAULT_DURATION);

        currentIdRef.current = notificationCenter.show(
            message,
            LEVEL_TO_TYPE[firstAlert.level] || 'info',
            {
                key: 'editor-inline-alert',
                duration
            }
        );
        signatureRef.current = signature;
    }, [alertsList, intl]);

    useEffect(() => () => {
        if (currentIdRef.current) {
            notificationCenter.dismiss(currentIdRef.current);
        }
    }, []);

    return null;
};

SkyAlertBridge.propTypes = {
    alertsList: PropTypes.arrayOf(PropTypes.object),
    intl: PropTypes.shape({
        formatMessage: PropTypes.func
    })
};

const mapStateToProps = state => ({
    alertsList: state.scratchGui.alerts.alertsList
});

export default injectIntl(connect(
    mapStateToProps
)(SkyAlertBridge));
