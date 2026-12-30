/**
 * SKYEditor 图片分享工具。
 *
 * 舞台截图与「项目难度」分享卡共用：
 * - dataURL → Blob；
 * - 把 PNG Blob 写入系统剪贴板（浏览器不支持时返回 false，由调用方给出下载兜底）；
 * - Canvas → Blob。
 */

export const dataUrlToBlob = async dataUrl => {
    if (!dataUrl) throw new Error('缺少图片数据');
    const response = await fetch(dataUrl);
    return response.blob();
};

export const canvasToBlob = (canvas, type = 'image/png') => new Promise((resolve, reject) => {
    if (!canvas || typeof canvas.toBlob !== 'function') {
        reject(new Error('当前环境不支持 Canvas 导出'));
        return;
    }
    canvas.toBlob(blob => {
        if (blob) {
            resolve(blob);
        } else {
            reject(new Error('图片生成失败'));
        }
    }, type);
});

export const copyImageBlob = async blob => {
    if (!blob || !navigator.clipboard || !navigator.clipboard.write || !window.ClipboardItem) {
        return false;
    }
    try {
        await navigator.clipboard.write([
            new window.ClipboardItem({'image/png': blob})
        ]);
        return true;
    } catch (error) {
        return false;
    }
};

export const imageCopySupported = () => (
    typeof navigator !== 'undefined' &&
    !!navigator.clipboard &&
    !!navigator.clipboard.write &&
    typeof window !== 'undefined' &&
    !!window.ClipboardItem
);
