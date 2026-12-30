/**
 * SKYEditor 全局右下角浮条通知中心。
 *
 * 机制移植自 Bilup 克隆仓库的 `lib/notification-manager.js`：
 * 一个无 React 依赖的单例，负责维护通知队列、限制同屏数量并广播给视图层；
 * 视图层（components/sky-notification）订阅后渲染在编辑器右下角。
 *
 * 与 Bilup 版本的区别：
 * - 不替换原有 Alerts / InlineMessages / 窗口内提示，只作为额外通道；
 * - 支持 title、操作按钮、按 key 去重、duration = 0 常驻；
 * - 暴露 window.SKYNotify，窗口、插件和 addon 可以直接调用。
 */

const NOTIFICATION_TYPES = ['info', 'success', 'warning', 'error'];
const DEFAULT_DURATION = 4200;
const DEFAULT_MAX_NOTIFICATIONS = 4;

const normalizeType = type => (
    NOTIFICATION_TYPES.indexOf(type) === -1 ? 'info' : type
);

/**
 * 兼容 Bilup 的两种调用方式：
 *   show(message, type, 3000, options)
 *   show(message, type, {duration: 3000, ...})
 * @param {number|object} durationOrOptions 时长或选项对象
 * @param {object} maybeOptions 选项对象
 * @returns {object} 归一化后的选项
 */
const normalizeOptions = (durationOrOptions, maybeOptions) => {
    if (durationOrOptions && typeof durationOrOptions === 'object') {
        return Object.assign({}, durationOrOptions);
    }
    const options = Object.assign({}, maybeOptions);
    if (typeof durationOrOptions === 'number') {
        options.duration = durationOrOptions;
    }
    return options;
};

class SkyNotificationCenter {
    constructor () {
        this.listeners = new Set();
        this.notifications = [];
        this.maxNotifications = DEFAULT_MAX_NOTIFICATIONS;
        this.defaultDuration = DEFAULT_DURATION;
        this.nextId = 0;
    }

    /**
     * 订阅通知队列变化。
     * @param {function(Array):void} listener 监听函数
     * @returns {function():void} 取消订阅
     */
    subscribe (listener) {
        if (typeof listener !== 'function') return () => {};
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    }

    getNotifications () {
        return this.notifications.slice();
    }

    emit () {
        const snapshot = this.getNotifications();
        this.listeners.forEach(listener => {
            try {
                listener(snapshot);
            } catch (error) {
                // 单个订阅者异常不应中断其他订阅者
                // eslint-disable-next-line no-console
                console.error('[SKYNotify] listener failed', error);
            }
        });
    }

    removeByKey (key) {
        if (!key) return;
        const index = this.notifications.findIndex(item => item.key === key);
        if (index !== -1) {
            this.notifications.splice(index, 1);
        }
    }

    /**
     * 显示一条右下角浮条。
     * @param {string|React.ReactNode} message 正文
     * @param {string} type info | success | warning | error
     * @param {number|object} durationOrOptions 毫秒数，或选项对象
     * @param {object} maybeOptions 选项对象
     * @returns {string|null} 通知 id
     */
    show (message, type = 'info', durationOrOptions, maybeOptions) {
        if (message === null || typeof message === 'undefined' || message === '') {
            return null;
        }

        const options = normalizeOptions(durationOrOptions, maybeOptions);
        const id = options.id || `sky-notification-${++this.nextId}`;
        const duration = typeof options.duration === 'number' ?
            Math.max(0, options.duration) : this.defaultDuration;
        const action = options.action && options.action.label && typeof options.action.onClick === 'function' ?
            options.action : null;

        // 同 key 通知只保留一条，例如连续保存状态、同一文件的重复操作结果。
        if (options.key) {
            this.removeByKey(options.key);
        }

        this.notifications.push({
            id,
            key: options.key || null,
            message,
            title: options.title || '',
            type: normalizeType(type),
            duration,
            action,
            dismissible: options.dismissible !== false,
            createdAt: Date.now()
        });

        while (this.notifications.length > this.maxNotifications) {
            this.notifications.shift();
        }

        this.emit();
        return id;
    }

    dismiss (id) {
        if (!id) return;
        const next = this.notifications.filter(item => item.id !== id);
        if (next.length === this.notifications.length) return;
        this.notifications = next;
        this.emit();
    }

    dismissByKey (key) {
        if (!key) return;
        const next = this.notifications.filter(item => item.key !== key);
        if (next.length === this.notifications.length) return;
        this.notifications = next;
        this.emit();
    }

    dismissAll () {
        if (!this.notifications.length) return;
        this.notifications = [];
        this.emit();
    }

    info (message, durationOrOptions, maybeOptions) {
        return this.show(message, 'info', durationOrOptions, maybeOptions);
    }

    success (message, durationOrOptions, maybeOptions) {
        return this.show(message, 'success', durationOrOptions, maybeOptions);
    }

    warning (message, durationOrOptions, maybeOptions) {
        return this.show(message, 'warning', durationOrOptions, maybeOptions);
    }

    error (message, durationOrOptions, maybeOptions) {
        return this.show(message, 'error', durationOrOptions, maybeOptions);
    }
}

const notificationCenter = new SkyNotificationCenter();

if (typeof window !== 'undefined') {
    // 给窗口、插件、addon 直接调用的稳定入口。
    window.SKYNotify = notificationCenter;
    // 兼容从 Bilup 移植过来、按 Bilup 命名调用的代码。
    if (!window.NotificationSystem) {
        window.NotificationSystem = notificationCenter;
    }
}

export {
    SkyNotificationCenter,
    NOTIFICATION_TYPES
};
export default notificationCenter;
