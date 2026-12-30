/**
 * 音乐播放器右键作用域守卫（v19）
 *
 * 背景：播放器窗口是叠在编辑器之上的独立窗口，窗口内右键时 contextmenu 会继续冒泡到
 * document / body，可能唤醒 Scratch 编辑器的全局角色菜单。
 *
 * 策略（全部在播放器侧收口，不改编辑器源码）：
 * 1. 捕获阶段统一 preventDefault：不再弹浏览器默认菜单（文本框等可编辑区域除外）；
 * 2. 非菜单区的右键直接 stopPropagation：事件不再向编辑器冒泡，角色菜单无从冒出；
 * 3. 菜单区放行，由播放器自身 onContextMenu 继续处理（各处已自带 stopPropagation）；
 * 4. 播放器菜单本体已 Portal 到 body（全局浮层），用独立属性纳入玩家归属判断，
 *    右键菜单本体时同样吞掉事件，不让编辑器菜单冒出；
 * 5. 每次播放器内右键只通过 react-contextmenu 自身的 hideMenu() 收起可能已打开的
 *    编辑器菜单 —— 不直接改编辑器菜单 DOM/内联样式，避免窗口关闭时把原本隐藏的
 *    菜单还原成“看得见、点不动”的幽灵菜单。
 */
import {hideMenu} from 'react-contextmenu';

// 播放器内容区根标记（右键归属判断用它做 DOM 层级匹配，不做几何矩形判断）
export const MP_ROOT_ATTR = 'data-music-player-root';

// 允许出现播放器右键菜单的区域标记（挂在该区域的根元素上）
export const MP_CTX_ATTR = 'data-music-player-context';

// 播放器右键菜单 Portal 浮层标记（挂在 body 下的菜单层根元素上）
export const MP_MENU_LAYER_ATTR = 'data-music-player-menu-layer';

const isElement = node => !!node && node.nodeType === 1;

// 文本框 / 可编辑区域：右键需要保留浏览器原生菜单（粘贴、全选），不拦默认行为
const isNativeEditable = node => {
    if (!isElement(node)) return false;
    const tag = node.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || node.isContentEditable === true;
};

// 判断右键目标是否落在播放器内（内容区或 Portal 菜单层）
export const isInsideMusicPlayer = target =>
    isElement(target) && !!target.closest(`[${MP_ROOT_ATTR}], [${MP_MENU_LAYER_ATTR}]`);

// 判断右键目标是否落在播放器菜单区（只有这些区域才放行给播放器自身菜单）
export const isMusicPlayerMenuZone = target =>
    isElement(target) && !!target.closest(`[${MP_CTX_ATTR}]`);

// 收起编辑器侧已打开的 react-contextmenu（走其自身状态机，由其自行维护隐藏样式）
const dismissEditorContextMenus = () => {
    try {
        hideMenu();
    } catch (err) {
        // 没有已打开的编辑器菜单时忽略
    }
};

/**
 * 播放器根容器的 contextmenu 捕获处理：负责「独占事件 + 收起编辑器菜单」。
 * @param {MouseEvent} event 原生 contextmenu 事件
 * @returns {boolean} true 表示该次右键交给播放器菜单处理，false 表示本区域不出菜单（事件已吞掉）
 */
export const handleMusicPlayerContextMenuCapture = event => {
    // 输入类元素：保留浏览器原生右键菜单（可粘贴），但仍不让事件流向编辑器
    if (isNativeEditable(event.target)) {
        event.stopPropagation();
        return false;
    }

    event.preventDefault();
    dismissEditorContextMenus();

    if (!isMusicPlayerMenuZone(event.target)) {
        // 本地音乐 / 收藏 / 底部按钮 / 菜单本体等不出菜单的区域：独占事件
        event.stopPropagation();
        return false;
    }

    // 菜单区：本次右键由播放器菜单独占（各处 onContextMenu 自身也会 stopPropagation，
    // 阻断 React 树向上冒泡）；事件传播结束后再收一次，防编辑器捕获阶段抢先弹菜单。
    window.setTimeout(dismissEditorContextMenus, 0);
    return true;
};
