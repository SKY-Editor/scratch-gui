// SKYEditor：文件管理器路径栏使用的剪贴板工具。
// 优先使用异步 Clipboard API；写入失败时回退到临时 textarea + execCommand，
// 保证在浏览器未授予剪贴板写权限时仍能复制路径。

const fallbackCopyText = text => {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    textarea.style.top = '0';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);
    let copied = false;
    try {
        copied = document.execCommand('copy');
    } finally {
        document.body.removeChild(textarea);
    }
    if (!copied) throw new Error('复制失败');
};

const copyText = async text => {
    const value = String(text == null ? '' : text);
    if (!value) throw new Error('没有可复制的路径');
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        try {
            await navigator.clipboard.writeText(value);
            return;
        } catch (error) {
            // 无权限或被浏览器拦截时继续走兼容回退
        }
    }
    fallbackCopyText(value);
};

const readText = async () => {
    if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') {
        throw new Error('当前浏览器不支持读取剪贴板');
    }
    return navigator.clipboard.readText();
};

export {
    copyText,
    readText
};
