/**
 * 高清图片上传：把位图重新绘制成 SVG，避免 Scratch 把图片按低分辨率重新采样。
 * 这段转换逻辑与 TurboWarp 的 better-img-uploads 插件保持一致，
 * 这样 SKYEditor 新版角色区不依赖 ActionMenu 也能使用同一套高清上传行为。
 */

const STAGE_WIDTH = 480;
const STAGE_HEIGHT = 360;

const isBitmapFile = file => /\.(png|jpe?g|bmp)$/i.test(file.name || '');

const getFitDimensions = (oldWidth, oldHeight) => {
    if (oldWidth <= STAGE_WIDTH && oldHeight <= STAGE_HEIGHT) {
        return {width: oldWidth, height: oldHeight};
    }

    const imageRatio = oldWidth / oldHeight;
    if (imageRatio >= (STAGE_WIDTH / STAGE_HEIGHT)) {
        return {
            width: STAGE_WIDTH,
            height: Math.floor(STAGE_WIDTH / imageRatio)
        };
    }
    return {
        width: Math.floor(STAGE_HEIGHT * imageRatio),
        height: STAGE_HEIGHT
    };
};

const getFillDimensions = (oldWidth, oldHeight) => {
    const dim = {
        width: STAGE_WIDTH,
        height: (oldHeight / oldWidth) * STAGE_WIDTH
    };
    if (dim.height < STAGE_HEIGHT) {
        dim.width = (dim.width / dim.height) * STAGE_HEIGHT;
        dim.height = STAGE_HEIGHT;
    }
    if (dim.width < STAGE_WIDTH) {
        dim.height = (dim.height / dim.width) * STAGE_WIDTH;
        dim.width = STAGE_WIDTH;
    }
    return dim;
};

const loadImage = file => new Promise((resolve, reject) => {
    const image = new Image();
    const url = URL.createObjectURL(file);
    image.onload = () => resolve({image, url});
    image.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error(`无法读取图片：${file.name}`));
    };
    image.src = url;
});

const createSvgFile = (file, image, fitting) => {
    let dim = {width: image.width, height: image.height};
    if (fitting === 'fit') {
        dim = getFitDimensions(dim.width, dim.height);
    } else if (fitting === 'fill') {
        dim = getFillDimensions(dim.width, dim.height);
    }

    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const dataUrl = canvas.toDataURL();

    // 位图放进 SVG 后再交给原上传链路，Scratch 会按 SVG 处理，
    // 不会因为位图分辨率被二次压缩而模糊。
    const svg = [
        `<svg version="1.1" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"`,
        ` viewBox="0 0 ${dim.width} ${dim.height}" width="${dim.width}" height="${dim.height}">`,
        '<g>',
        '<g data-paper-data=\'{"isPaintingLayer":true}\' fill="none" fill-rule="nonzero" ',
        'stroke="none" stroke-width="0.5" stroke-linecap="butt" stroke-linejoin="miter" ',
        'stroke-miterlimit="10" stroke-dasharray="" stroke-dashoffset="0" style="mix-blend-mode: normal;">',
        `<image width="${image.width}" height="${image.height}"`,
        ` transform="scale(${dim.width / image.width},${dim.height / image.height})"`,
        ` xlink:href="${dataUrl}"/>`,
        '</g>',
        '</g>',
        '</svg>'
    ].join('');

    const baseName = (file.name || 'image').replace(/\.[^.]+$/, '');
    return new File([svg], `${baseName}.svg`, {type: 'image/svg+xml'});
};

/**
 * @param {File[]} files 用户选择的上传文件
 * @param {'full'|'fill'|'fit'} fitting 高清上传插件的尺寸设置
 * @returns {Promise<File[]>} 可交给原上传链路处理的文件列表
 */
const convertHdImageFiles = async (files, fitting = 'full') => {
    const result = [];
    for (const file of files) {
        if (!isBitmapFile(file)) {
            // 插件只转换位图，SVG / sprite2 / sprite3 等原样交给 Scratch。
            result.push(file);
            continue;
        }
        try {
            const {image, url} = await loadImage(file);
            result.push(createSvgFile(file, image, fitting));
            URL.revokeObjectURL(url);
        } catch (error) {
            result.push(file);
        }
    }
    return result;
};

export default convertHdImageFiles;
