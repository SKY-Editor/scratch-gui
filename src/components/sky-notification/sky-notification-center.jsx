import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {CheckCircle, Info, TriangleAlert, X, XCircle} from 'lucide-react';

import notificationCenter from '../../lib/sky-notification-center.js';

import styles from './sky-notification-center.css';

const CLOSE_ANIMATION_MS = 160;

const ICONS = {
    info: Info,
    success: CheckCircle,
    warning: TriangleAlert,
    error: XCircle
};

const SkyNotificationToast = ({notification, onDismiss}) => {
    const {
        id,
        message,
        title,
        type,
        duration,
        action,
        dismissible
    } = notification;

    const [closing, setClosing] = useState(false);
    const closingRef = useRef(false);
    const autoTimerRef = useRef(null);
    const closeTimerRef = useRef(null);
    const startedAtRef = useRef(0);
    const remainingRef = useRef(duration > 0 ? duration : 0);

    const clearAutoTimer = useCallback(() => {
        if (autoTimerRef.current) {
            clearTimeout(autoTimerRef.current);
            autoTimerRef.current = null;
        }
    }, []);

    const requestClose = useCallback(() => {
        if (closingRef.current) return;
        closingRef.current = true;
        setClosing(true);
        clearAutoTimer();
        closeTimerRef.current = setTimeout(() => {
            onDismiss(id);
        }, CLOSE_ANIMATION_MS);
    }, [clearAutoTimer, id, onDismiss]);

    const scheduleAutoDismiss = useCallback(ms => {
        clearAutoTimer();
        if (closingRef.current || ms <= 0) return;
        startedAtRef.current = Date.now();
        autoTimerRef.current = setTimeout(() => {
            autoTimerRef.current = null;
            requestClose();
        }, ms);
    }, [clearAutoTimer, requestClose]);

    useEffect(() => {
        remainingRef.current = duration > 0 ? duration : 0;
        scheduleAutoDismiss(remainingRef.current);
        return () => {
            clearAutoTimer();
            if (closeTimerRef.current) {
                clearTimeout(closeTimerRef.current);
                closeTimerRef.current = null;
            }
        };
    }, [clearAutoTimer, duration, scheduleAutoDismiss]);

    const handleMouseEnter = useCallback(() => {
        if (closingRef.current || duration <= 0 || !autoTimerRef.current) return;
        clearAutoTimer();
        remainingRef.current = Math.max(
            0,
            remainingRef.current - (Date.now() - startedAtRef.current)
        );
    }, [clearAutoTimer, duration]);

    const handleMouseLeave = useCallback(() => {
        if (closingRef.current || duration <= 0) return;
        scheduleAutoDismiss(remainingRef.current);
    }, [duration, scheduleAutoDismiss]);

    const handleAction = useCallback(() => {
        try {
            action.onClick();
        } catch (error) {
            // eslint-disable-next-line no-console
            console.error('[SKYNotify] action failed', error);
        }
        requestClose();
    }, [action, requestClose]);

    const Icon = ICONS[type] || ICONS.info;

    return (
        <div
            className={[
                styles.toast,
                styles[type],
                closing ? styles.closing : null
            ].filter(Boolean).join(' ')}
            data-sky-notification-id={id}
            data-sky-notification-type={type}
            onMouseEnter={handleMouseEnter}
            onMouseLeave={handleMouseLeave}
            role={type === 'error' ? 'alert' : 'status'}
        >
            <span
                aria-hidden="true"
                className={styles.icon}
            >
                <Icon />
            </span>
            <div className={styles.content}>
                {title ? (
                    <div className={styles.title}>{title}</div>
                ) : null}
                <div className={styles.message}>{message}</div>
                {action ? (
                    <button
                        className={styles.action}
                        onClick={handleAction}
                        type="button"
                    >
                        {action.label}
                    </button>
                ) : null}
            </div>
            {dismissible ? (
                <button
                    aria-label="关闭通知"
                    className={styles.close}
                    onClick={requestClose}
                    type="button"
                >
                    <X />
                </button>
            ) : null}
        </div>
    );
};

SkyNotificationToast.propTypes = {
    notification: PropTypes.shape({
        id: PropTypes.string.isRequired,
        message: PropTypes.node.isRequired,
        title: PropTypes.string,
        type: PropTypes.oneOf(['info', 'success', 'warning', 'error']).isRequired,
        duration: PropTypes.number,
        action: PropTypes.shape({
            label: PropTypes.string.isRequired,
            onClick: PropTypes.func.isRequired
        }),
        dismissible: PropTypes.bool
    }).isRequired,
    onDismiss: PropTypes.func.isRequired
};

const SkyNotificationViewport = () => {
    const [notifications, setNotifications] = useState(() => notificationCenter.getNotifications());

    useEffect(() => notificationCenter.subscribe(setNotifications), []);

    const handleDismiss = useCallback(id => {
        notificationCenter.dismiss(id);
    }, []);

    if (notifications.length === 0) return null;

    return (
        <div
            aria-label="通知"
            aria-live="polite"
            className={styles.viewport}
            data-sky-notification-viewport="true"
            role="region"
        >
            {notifications.map(item => (
                <SkyNotificationToast
                    key={item.id}
                    notification={item}
                    onDismiss={handleDismiss}
                />
            ))}
        </div>
    );
};

export default SkyNotificationViewport;
