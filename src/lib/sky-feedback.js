/**
 * 反馈入口的打开逻辑。
 *
 * 编辑器（含所有主题）里点反馈按钮 → 打开 FeedbackWindow（由标签栏容器订阅渲染）；
 * 播放器页 / 嵌入页等没有编辑器容器的地方 → 新标签页打开独立反馈页 feedback.html。
 * 两边内容同源（FeedbackPage），不会出现两套文案。
 *
 * 插件窗口的「插件反馈」等入口可以传 {autoCreateForm: true, initialValues}，
 * 编辑器内会同时打开反馈窗口并自动弹出创建反馈表单；独立页面则通过查询参数
 * 自动打开表单并带入预填项。
 */

const listeners = new Set();

/** 订阅「打开反馈窗口」，返回取消订阅函数 */
export const subscribeOpenFeedback = listener => {
    listeners.add(listener);
    return () => listeners.delete(listener);
};

/** 通知所有订阅者；返回是否有人接住（编辑器里才有） */
const emitOpenFeedback = options => {
    let handled = false;
    listeners.forEach(listener => {
        handled = true;
        try {
            listener(options);
        } catch (e) {
            // 单个监听器异常不影响其它监听器
        }
    });
    return handled;
};

const buildFeedbackQuery = options => {
    if (!options || typeof options !== 'object') return '';
    const params = new URLSearchParams();
    if (options.autoCreateForm) params.set('create', '1');
    const category = options.initialValues && options.initialValues.category;
    if (category) params.set('category', category);
    const query = params.toString();
    return query ? `?${query}` : '';
};

/** 独立反馈页地址（给 <a href> 用） */
export const getFeedbackPageUrl = options => (
    `${process.env.ROOT || '/'}feedback.html${buildFeedbackQuery(options)}`
);

/** 打开反馈：编辑器内开窗口，其它页面跳独立反馈页 */
export const openFeedback = options => {
    const normalized = options && typeof options === 'object' ? options : {};
    if (emitOpenFeedback(normalized)) return true;
    window.open(getFeedbackPageUrl(normalized), '_blank', 'noopener');
    return false;
};