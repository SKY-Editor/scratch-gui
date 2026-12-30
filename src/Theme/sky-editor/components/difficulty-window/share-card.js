
import {t as skyT} from '../../lib/i18n.js';/**
 * 「项目难度」分享卡绘制。
 *
 * 不依赖 html2canvas：直接用 Canvas 画一张 1200×630 的 PNG，
 * 这样复制/下载的图片与窗口里的预览完全一致，也不会受主题 CSS 影响。
 */

const WIDTH = 1200;
const HEIGHT = 630;
const FONT = '"Microsoft YaHei", "PingFang SC", "Noto Sans SC", "Segoe UI", sans-serif';

const roundRect = (ctx, x, y, width, height, radius) => {
    const r = Math.min(radius, width / 2, height / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + width, y, x + width, y + height, r);
    ctx.arcTo(x + width, y + height, x, y + height, r);
    ctx.arcTo(x, y + height, x, y, r);
    ctx.arcTo(x, y, x + width, y, r);
    ctx.closePath();
};

const fitText = (ctx, text, maxWidth, maxSize, minSize = 28) => {
    let size = maxSize;
    while (size > minSize) {
        ctx.font = `700 ${size}px ${FONT}`;
        if (ctx.measureText(text).width <= maxWidth) break;
        size -= 2;
    }
    return size;
};

const drawStat = (ctx, label, value, x, y) => {
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.font = `700 34px ${FONT}`;
    ctx.fillText(String(value), x, y);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.52)';
    ctx.font = `500 17px ${FONT}`;
    ctx.fillText(label, x, y + 28);
};

export const createDifficultyCard = ({projectTitle, analysis}) => {
    const canvas = document.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const ctx = canvas.getContext('2d');
    const level = analysis.level;
    const title = projectTitle || skyT("未命名项目");

    ctx.fillStyle = '#1e2126';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = level.color;
    ctx.fillRect(0, 0, 10, HEIGHT);

    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.46)';
    ctx.font = `600 19px ${FONT}`;
    ctx.fillText('SKYEDITOR / PROJECT DIFFICULTY', 64, 62);

    // 等级胶囊
    const pillWidth = 170;
    const pillHeight = 44;
    const pillX = WIDTH - 64 - pillWidth;
    const pillY = 46;
    roundRect(ctx, pillX, pillY, pillWidth, pillHeight, 22);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(pillX + 23, pillY + 22, 5, 0, Math.PI * 2);
    ctx.fillStyle = level.color;
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.font = `600 19px ${FONT}`;
    ctx.fillText(level.label, pillX + 38, pillY + 29);

    // 项目名：按可用宽度自动缩字号，保证一行显示
    const titleSize = fitText(ctx, title, 760, 46, 28);
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${titleSize}px ${FONT}`;
    ctx.fillText(title, 64, 156);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.52)';
    ctx.font = `500 19px ${FONT}`;
    ctx.fillText(skyT("Dr.Scratch 七维评估 · {p0} / {p1}", {p0: analysis.score, p1: analysis.maxScore}), 64, 196);

    // 右侧难度指数
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 124px ${FONT}`;
    ctx.fillText(String(analysis.percent), WIDTH - 64, 225);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.46)';
    ctx.font = `500 22px ${FONT}`;
    ctx.fillText('/ 100', WIDTH - 64, 262);

    // 难度进度条
    const barX = 64;
    const barY = 304;
    const barWidth = WIDTH - 128;
    const barHeight = 14;
    roundRect(ctx, barX, barY, barWidth, barHeight, 7);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.fill();
    if (analysis.percent > 0) {
        roundRect(ctx, barX, barY, Math.max(14, barWidth * analysis.percent / 100), barHeight, 7);
        ctx.fillStyle = level.color;
        ctx.fill();
    }

    const labels = [skyT("初级"), skyT("发展中"), skyT("中级"), skyT("高级"), skyT("专家")];
    ctx.font = `500 15px ${FONT}`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
    labels.forEach((label, index) => {
        const x = barX + ((barWidth / (labels.length - 1)) * index);
        ctx.textAlign = index === 0 ? 'left' : (index === labels.length - 1 ? 'right' : 'center');
        ctx.fillText(label, x, barY + 42);
    });

    // 统计数字
    const stats = [
        [skyT("积木"), analysis.blockCount],
        [skyT("脚本"), analysis.scriptCount],
        [skyT("角色"), analysis.spriteCount],
        [skyT("造型"), analysis.costumeCount],
        [skyT("变量"), analysis.variableCount],
        [skyT("扩展"), analysis.extensionCount]
    ];
    const statStart = 64;
    const cellWidth = (WIDTH - 128) / stats.length;
    stats.forEach(([label, value], index) => {
        drawStat(ctx, label, value, statStart + (cellWidth * index), 447);
    });

    // 分隔线与落款
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(64, 510);
    ctx.lineTo(WIDTH - 64, 510);
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.38)';
    ctx.font = `500 16px ${FONT}`;
    ctx.fillText(skyT("基于 Dr.Scratch 七维评估 · 由 SKYEditor 生成"), 64, 552);
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.26)';
    ctx.fillText('SKYEditor', WIDTH - 64, 552);

    return canvas;
};
