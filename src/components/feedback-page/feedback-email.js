/**
 * SKYEditor 反馈表单的数据、校验与邮件内容生成。
 *
 * 反馈页既可以作为编辑器里的反馈窗口（FeedbackWindow）使用，也可以作为独立页面
 * （feedback.html）打开。项目本身是纯前端应用，没有可用的邮件发送服务端，
 * 因此表单提交时会把填写内容整理成一封标准邮件（mailto），交由用户系统默认的
 * 邮件客户端确认发送，收件人为官方反馈邮箱。
 */
import {APP_NAME, APP_VERSION} from '../../lib/brand.js';

export const FEEDBACK_EMAIL = 'SKY-Editor@outlook.com';
export const FEEDBACK_BILIBILI_URL =
    'https://message.bilibili.com/?spm_id_from=333.1387.0.0#/whisper/mid3546964134201474';

export const FEEDBACK_TYPES = [
    {id: 'bug', label: '问题反馈（BUG）'},
    {id: 'suggestion', label: '功能建议'},
    {id: 'experience', label: '体验优化'},
    {id: 'other', label: '其他'}
];

export const BUG_CATEGORIES = [
    '首页 / 启动页',
    '菜单栏 / 顶栏',
    '积木栏 / 积木区',
    '舞台 / 预览区',
    '角色 / 造型 / 声音',
    '扩展库 / 插件',
    '项目文件（新建 / 保存 / 导入 / 导出）',
    '还原点',
    '云盘 / 账号',
    '设置 / 主题 / 布局',
    'SKY Music / 音乐编辑器',
    '3D 舞台 / 3D 编辑器',
    'SKY Agent / AI 助手',
    '其他'
];

export const FREQUENCY_OPTIONS = [
    {id: 'always', label: '必现（每次都会出现）'},
    {id: 'sometimes', label: '偶现（多次尝试会出现）'},
    {id: 'once', label: '仅遇到一次'},
    {id: 'unknown', label: '不确定'}
];

export const FEEDBACK_LIMITS = {
    TITLE_MIN: 4,
    TITLE_MAX: 60,
    DESCRIPTION_MIN: 10,
    DESCRIPTION_MAX: 1000,
    EMAIL_MAX: 254,
    CONTACT_MAX: 80
};

export const INITIAL_FEEDBACK_VALUES = {
    type: 'bug',
    category: '',
    frequency: '',
    title: '',
    description: '',
    email: '',
    contact: '',
    includeEnv: true
};

// 把表单值整理成统一的字符串，并去掉首尾空白
export const normalizeFeedbackValues = values => ({
    type: values.type || 'bug',
    category: String(values.category || '').trim(),
    frequency: values.frequency || '',
    title: String(values.title || '').trim(),
    description: String(values.description || '').trim(),
    email: String(values.email || '').trim(),
    contact: String(values.contact || '').trim(),
    includeEnv: values.includeEnv !== false
});

const EMAIL_PATTERN = new RegExp(
    '^[A-Za-z0-9._%+-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?' +
    '(?:\\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$'
);

// 常规邮箱格式校验（不使用过于宽松的只包含 @ 的判断）
export const isValidEmail = email => {
    if (!email || email.length > FEEDBACK_LIMITS.EMAIL_MAX || email.includes('..')) return false;
    const at = email.lastIndexOf('@');
    if (at <= 0) return false;
    if (email.slice(0, at).length > 64) return false;
    return EMAIL_PATTERN.test(email);
};

// 校验反馈表单。返回 {字段名: 中文错误提示}，空对象表示通过。
export const validateFeedbackForm = values => {
    const normalized = normalizeFeedbackValues(values);
    const errors = {};
    if (!BUG_CATEGORIES.includes(normalized.category)) {
        errors.category = '请选择出现问题的内容 / 位置';
    }
    if (!normalized.title) {
        errors.title = '请填写反馈标题';
    } else if (normalized.title.length < FEEDBACK_LIMITS.TITLE_MIN) {
        errors.title = '反馈标题至少需要 4 个字';
    } else if (normalized.title.length > FEEDBACK_LIMITS.TITLE_MAX) {
        errors.title = '反馈标题不能超过 60 个字';
    }
    if (!normalized.description) {
        errors.description = '请填写具体内容描述';
    } else if (normalized.description.length < FEEDBACK_LIMITS.DESCRIPTION_MIN) {
        errors.description = '具体描述至少需要 10 个字，请尽量说明复现步骤';
    } else if (normalized.description.length > FEEDBACK_LIMITS.DESCRIPTION_MAX) {
        errors.description = '具体描述不能超过 1000 个字';
    }
    if (!normalized.email) {
        errors.email = '请填写反馈者邮箱，方便我们回复你';
    } else if (!isValidEmail(normalized.email)) {
        errors.email = '请输入有效的邮箱地址，例如 name@example.com';
    }
    if (normalized.contact.length > FEEDBACK_LIMITS.CONTACT_MAX) {
        errors.contact = '其他联系方式不能超过 80 个字';
    }
    return errors;
};

const pad2 = num => String(num).padStart(2, '0');

export const formatDateTime = date => (
    `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ` +
    `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`
);

const getEnvironmentLines = now => {
    const lines = [`编辑器版本：${APP_NAME} ${APP_VERSION}`];
    if (typeof window !== 'undefined') {
        try {
            lines.push(`页面地址：${window.location.href}`);
        } catch (e) {
            // 忽略读取失败
        }
        if (typeof navigator !== 'undefined' && navigator.userAgent) {
            lines.push(`浏览器标识：${navigator.userAgent}`);
        }
        try {
            if (window.screen) {
                const dpr = window.devicePixelRatio && window.devicePixelRatio !== 1 ?
                    `（缩放 ${window.devicePixelRatio}x）` : '';
                lines.push(`屏幕：${window.screen.width} × ${window.screen.height}${dpr}`);
            }
        } catch (e) {
            // 忽略读取失败
        }
    }
    lines.push(`提交时间：${formatDateTime(now)}`);
    return lines;
};

// 把反馈表单整理成待发送的邮件，返回主题、正文和 mailto 链接。
export const buildFeedbackEmail = (values, now = new Date()) => {
    const normalized = normalizeFeedbackValues(values);
    const type = FEEDBACK_TYPES.find(item => item.id === normalized.type) || FEEDBACK_TYPES[0];
    const frequency = FREQUENCY_OPTIONS.find(item => item.id === normalized.frequency);
    const subject = `[SKYEditor 反馈][${type.label}] ${normalized.category} - ${normalized.title}`
        .replace(/[\r\n]+/g, ' ');

    const lines = [
        '你好，SKYEditor 团队：',
        '',
        '以下是通过 SKYEditor「创建反馈」表单填写的反馈内容：',
        '',
        `反馈类型：${type.label}`,
        `出现问题的内容 / 位置：${normalized.category}`,
        `反馈标题：${normalized.title}`,
        `复现频率：${frequency ? frequency.label : '未填写'}`,
        `反馈者邮箱：${normalized.email}`,
        `其他联系方式：${normalized.contact || '未填写'}`,
        '',
        '具体内容描述：',
        normalized.description
    ];

    if (normalized.includeEnv) {
        lines.push('', '--- 运行环境信息 ---', ...getEnvironmentLines(now));
    }

    lines.push('', '（本邮件内容由 SKYEditor 反馈表单生成，可直接回复此邮件与反馈者联系。）');
    const body = lines.join('\r\n');
    const mailto = `mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    return {to: FEEDBACK_EMAIL, subject, body, mailto};
};

// 唤起系统默认邮件客户端；调用方通常在用户点击事件里同步调用
export const openMailto = href => {
    const link = document.createElement('a');
    link.href = href;
    link.rel = 'noopener noreferrer';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
};

const legacyCopyText = text => {
    try {
        const input = document.createElement('textarea');
        input.value = text;
        input.style.position = 'fixed';
        input.style.opacity = '0';
        document.body.appendChild(input);
        input.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(input);
        return ok;
    } catch (e) {
        return false;
    }
};

// 复制文本到剪贴板，优先使用 Clipboard API，失败时回退到选区复制
export const copyText = text => {
    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(text).catch(() => legacyCopyText(text));
    }
    return Promise.resolve(legacyCopyText(text));
};
