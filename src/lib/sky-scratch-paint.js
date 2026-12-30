/**
 * skyeditor-paint 的延迟加载包装
 * ---------------------------------------------------------------------------
 * 与 tw-scratch-paint.js 同构：只有真正切到 SKY 绘图引擎时才 require，
 * 不切换的用户不会为它多付首屏体积。
 */
import React from 'react';

let realSkyPaint;
const getRealSkyPaint = () => {
    if (!realSkyPaint) {
        realSkyPaint = require('skyeditor-paint');
    }
    return realSkyPaint;
};

const PaintEditor = props => React.createElement(getRealSkyPaint().default, props);

// 本引擎不依赖宿主 redux，导出空 reducer 以保持与 scratch-paint 相同的模块形状
const ScratchPaintReducer = state => (state || {});

export {
    PaintEditor as default,
    ScratchPaintReducer
};
