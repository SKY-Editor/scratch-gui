/*
 * SKYEditor 统一滚动条 —— 扫描与判定工具（纯函数，无状态）
 * ------------------------------------------------------------
 * 供两个消费方共用，保证"哪些容器该挂条、补多少留白"只有一套判定：
 *   - Theme/sky-editor/components/win11-window/window-scrollbar.jsx（窗口内，容器内定位）
 *   - components/sky-scrollbar/sky-scrollbar-scope.jsx（页面级，fixed 定位）
 *
 * 规范文档：docs/SKY-SCROLLBAR-SPEC.md
 */

// 这些标签自带原生滚动行为（textarea / iframe 等），接管会破坏输入与原生手感
const SKIP_TAGS = new Set(['TEXTAREA', 'SELECT', 'INPUT', 'IFRAME', 'IMG', 'CANVAS', 'SVG']);

// Blockly 自带滚动条与几何，绝不能被接管或补边距（补了会直接打乱工具箱布局）
const SKIP_SELECTOR = [
    '.blocklyWidgetDiv',
    '.blocklyTooltipDiv',
    '.blocklySvg',
    '.blocklyFlyout',
    '.blocklyToolboxDiv',
    '.blocklyTreeRow',
    '.blocklyScrollbarHorizontal',
    '.blocklyScrollbarVertical',
    '[data-sky-auto-skip]'
].join(', ');

// 代码编辑区：接管外观但保持「始终显示」—— 代码需要随时知道自己在长文里的位置，
// 淡入淡出会让行号区与滚动条错位感知，所以这类容器不跟随全局 hover 策略。
// 覆盖常见编辑器：monaco / CodeMirror 5 / CodeMirror 6 / ace / jsoneditor / 自研代码面板。
const CODE_SELECTOR = [
    '.monaco-editor',
    '.CodeMirror',
    '.cm-editor',
    '.ace_editor',
    '.ace_content',
    '.jsoneditor',
    '.json-editor',
    '[data-sky-code-area]',
    '[class*="code-editor"]',
    '[class*="codeEditor"]',
    '[class*="code-panel"]',
    '[class*="codePanel"]',
    '[class*="code-view"]',
    '[class*="codeView"]'
].join(', ');

/**
 * 判断元素是否属于代码编辑区（这类容器固定 always 显示）
 * @param {Element} el 候选元素
 * @returns {boolean} 是否代码区
 */
export const isCodeArea = el => !!(el && el.closest && el.closest(CODE_SELECTOR));

/**
 * 判断一个元素是否应该挂自绘滚动条
 * @param {Element} el 候选元素
 * @param {object} [options] 判定选项
 * @param {number} [options.minSize=24] 容器最小边长（px），过小的是图标 / 装饰盒
 * @param {string} [options.excludeSelector] 额外排除的选择器（如窗口内层已负责的区域）
 * @returns {boolean} 是否需要接管
 */
export const isScrollableElement = (el, options = {}) => {
    if (!el || el.nodeType !== 1) return false;
    if (SKIP_TAGS.has(el.tagName)) return false;
    // 自绘滚动条自身、以及明确声明「不要滚动条」的容器一律跳过
    if (el.hasAttribute('data-sky-window-bar')) return false;
    if (el.hasAttribute('data-sky-scrollbar-wrap')) return false;
    if (el.getAttribute('data-sky-scrollbar') === 'none') return false;
    const minSize = typeof options.minSize === 'number' ? options.minSize : 24;
    // 先用布局结果淘汰绝大多数普通元素；closest 是 DOM 祖先链匹配，
    // 对整棵树逐节点调用成本很高，只有真正可能溢出的少数元素才值得做。
    if (el.clientHeight < minSize || el.clientWidth < minSize) return false;
    if (el.scrollHeight - el.clientHeight < 2) return false;
    // 祖先已由 SkyScrollContainer 接管时跳过，避免双层
    if (el.closest('[data-sky-scrollbar-wrap]')) return false;
    // Blockly / 显式豁免的容器一概不接管
    if (el.closest(SKIP_SELECTOR)) return false;
    if (options.excludeSelector && el.closest(options.excludeSelector)) return false;
    const view = el.ownerDocument && el.ownerDocument.defaultView;
    if (!view) return false;
    const st = view.getComputedStyle(el);
    if (!/(auto|scroll)/.test(st.overflowY)) return false;
    // 不可见（display:none / 被隐藏的 tab）不做轨道
    if (!el.getClientRects().length) return false;
    return true;
};

const gapDone = new WeakSet();

/**
 * 内容与滚动条分离：给常态溢出的容器补右内边距，否则 thumb 会压住列表行尾的按钮/图标。
 * 只写一次并写后复核：被业务 !important 压制则回滚放弃，绝不与 MO 形成自激循环。
 * @param {Element} el 滚动容器
 * @param {number} gap 右内边距（px）
 * @returns {boolean} 是否已生效（含原本就够宽的情况）
 */
export const ensureContentGap = (el, gap) => {
    if (gapDone.has(el)) return true;
    const view = el.ownerDocument && el.ownerDocument.defaultView;
    if (!view) return false;
    let pr = 0;
    try {
        pr = parseFloat(view.getComputedStyle(el).paddingRight) || 0;
    } catch (e) {
        return false;
    }
    if (pr >= gap) {
        gapDone.add(el);
        return true;
    }
    try {
        el.style.paddingRight = `${gap}px`;
    } catch (e) {
        gapDone.add(el);
        return false;
    }
    let after = 0;
    try {
        after = parseFloat(view.getComputedStyle(el).paddingRight) || 0;
    } catch (e) {
        // ignore
    }
    if (after >= gap - 0.5) {
        el.setAttribute('data-sky-sb-pad', '1');
        gapDone.add(el);
        return true;
    }
    el.style.paddingRight = '';
    gapDone.add(el);
    return false;
};

/**
 * 回收补过的内边距：容器可见却不再溢出时撤掉，防「滚动条没了、白边还在」。
 * @param {Element} el 滚动容器
 */
export const releaseContentGap = el => {
    if (!el.hasAttribute('data-sky-sb-pad')) return;
    let over = true;
    try {
        over = (el.scrollHeight - el.clientHeight) > 1;
    } catch (e) {
        over = true;
    }
    if (over) return;
    el.style.paddingRight = '';
    el.removeAttribute('data-sky-sb-pad');
    gapDone.delete(el);
};
