import classNames from 'classnames';
import PropTypes from 'prop-types';
import React, {useState, useEffect, useRef, useCallback, useMemo} from 'react';
import {connect} from 'react-redux';
import styles from './win11-window.css';
import WindowScrollbar from './window-scrollbar.jsx';
import twAdvancedIcon from '../../../../components/menu-bar/tw-advanced.svg';
import {ACCENT_MAP} from '../../../../lib/themes/index.js';
import {detectWindowButtonStyle} from '../../../../lib/sky-settings-store.js';
import {
    detectWindowTabBarTheme,
    WINDOW_TAB_BAR_THEME_EVENT,
    WINDOW_TAB_BAR_THEME_WHITE
} from '../../../../lib/sky-settings-store.js';
// 注意：本模块只保留「开发期配色解析」能力（resolveTitlebarTheme / normalizeHexColor）。
// 面向终端用户的逐窗口配色（localStorage + 右键色板）已废除：
// 窗口配色 = 开发时通过 <Win11Window windowColor="#xxxxxx"> 指定，不再暴露设置入口。
import {normalizeHexColor, resolveTitlebarTheme} from '../../../../lib/windowColor.js';
import {
    emitSkyWindowState,
    SKY_WINDOW_MINIMIZE_EVENT,
    SKY_WINDOW_RESTORE_EVENT,
    SKY_WINDOW_STATE_CLOSED,
    SKY_WINDOW_STATE_MINIMIZED,
    SKY_WINDOW_STATE_OPEN
} from '../../../../lib/sky-window-state-events.js';
import {
    clearSkyWindowActive,
    registerSkyWindow,
    setSkyWindowActive,
    updateSkyWindow
} from '../../../../lib/sky-window-registry.js';
import {isSkyWindowPinned} from '../../../../lib/sky-dock-pins.js';
import {t as skyT} from '../../lib/i18n.js';

// 窗口按钮样式（Windows / Mac）在模块加载时立即应用到 <html>，
// 保证首个窗口打开时即为用户所选样式（默认 Windows）。
detectWindowButtonStyle();

// 主题色窗口标签栏开关同样在模块加载时应用，
// 保证首个窗口出现时标签栏即为用户所选配色（默认使用主题色）。
detectWindowTabBarTheme();

// Shared window focus manager: tracks every open Win11Window instance so that
// clicking any window brings it to the front, mirroring the focus behavior
// of a native multi-window desktop.
const windowFocusManager = (() => {
    let counter = 0;
    let topZIndex = 510;
    let activeId = null;
    const instances = new Map();

    const notifyAll = () => {
        instances.forEach((entry, id) => {
            entry.listener(id === activeId, entry.zIndex);
        });
    };

    // 只在「当前可见」的窗口里选层级最高者：最小化窗口仍留在 instances 里
    // 以便恢复，但不应参与焦点接替。
    const pickTopVisibleId = () => {
        let highestZIndex = -1;
        let highestId = null;
        instances.forEach((entry, id) => {
            if (entry.hidden) return;
            if (entry.zIndex > highestZIndex) {
                highestZIndex = entry.zIndex;
                highestId = id;
            }
        });
        return highestId;
    };

    return {
        register (listener) {
            const id = ++counter;
            const zIndex = ++topZIndex;
            instances.set(id, {listener, zIndex, hidden: false});
            activeId = id;
            notifyAll();
            return id;
        },
        unregister (id) {
            instances.delete(id);
            if (activeId !== id) return;
            activeId = pickTopVisibleId();
            notifyAll();
        },
        activate (id) {
            const entry = instances.get(id);
            if (!entry || entry.hidden) return;
            if (activeId === id) return;
            entry.zIndex = ++topZIndex;
            activeId = id;
            notifyAll();
        },
        // 最小化 / 恢复时同步可见状态；最小化当前焦点窗口后自动把焦点
        // 交给剩余可见窗口中层级最高的一个。
        setHidden (id, hidden) {
            const entry = instances.get(id);
            if (!entry || entry.hidden === hidden) return;
            entry.hidden = hidden;
            if (hidden && activeId === id) {
                activeId = pickTopVisibleId();
                notifyAll();
            }
        },
        getZIndex (id) {
            const entry = instances.get(id);
            return entry ? entry.zIndex : 0;
        }
    };
})();

if (typeof window !== 'undefined') {
    // 暴露共享焦点管理器给 DOM addon 窗口引擎（common/sky-win11-window.js）：
    // 插件窗口（如调试器）与 React 窗口共用同一 z-index 计数组件，实现互相遮挡
    // ——窗口显示/点击时置顶，其它窗口激活时可被覆盖；仅 sky-editor 主题下使用。
    window.__skyWin11FocusManager = windowFocusManager;
}

// 外围缩放热区厚度（px）：Windows 的调整大小命中区贴在窗口边框之外，
// 而不是窗口内部。热区层按此值把窗口矩形向外扩张一圈，窗口本体压在
// 热区之上，于是只有「边框外侧这一圈」可拖，窗口内部交互完全不受影响。
const RESIZE_ZONE_OUTSIDE = 8;
// 最小化 / 恢复改由真实窗口本体做 transform + opacity 动画：
// 不再克隆整棵 DOM，避免克隆开销和「快照 + 真实窗口」同屏。
const WINDOW_MINIMIZE_ANIMATION_MS = 260;
const WINDOW_RESTORE_ANIMATION_MS = 300;
// 窗口布局留白：初始位置/最大化时左侧 Dock、右侧与底部边缘保持 8px；
// 底部调试状态栏可见时，底边改为停在状态栏上方并保留 8px。
// 普通窗口拖动/缩放不使用这几个内缩值，见 getWindowMovementBounds。
const WINDOW_WORK_AREA_GAP = 8;

// 窗口的初始摆放 / 最大化工作区：左侧 Dock 和四周 8px 只用于这两个场景，
// 让新窗口和最大化窗口默认不压住项目标签页栏。普通窗口手动拖动、缩放时
// 使用 getWindowMovementBounds，可覆盖项目标签页栏与左侧 Dock。
const getWindowWorkArea = () => {
    const gap = WINDOW_WORK_AREA_GAP;
    const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 800;
    let left = gap;
    let top = gap;

    if (typeof document !== 'undefined') {
        const dock = document.querySelector('[class*="tab-list-sky-dock"]');
        const dockRect = dock ? dock.getBoundingClientRect() : null;
        if (dockRect && dockRect.width > 0 && dockRect.right > 0) {
            left = Math.round(dockRect.right + gap);
        }

        // 顶部上限取项目标签栏（顶部标签栏）下沿，不再向下多留 8px；
        // 多出的 8px 会压到其下方编辑器页签栏的顶边。
        const tabs = document.querySelector('[class*="project-tabs_tab-bar"]');
        const tabsRect = tabs ? tabs.getBoundingClientRect() : null;
        if (tabsRect && tabsRect.height > 0) {
            top = Math.round(tabsRect.bottom);
        } else {
            const menuBar = document.querySelector('[class*="menu-bar_menu-bar"]');
            const menuRect = menuBar ? menuBar.getBoundingClientRect() : null;
            if (menuRect && menuRect.height > 0) {
                top = Math.round(menuRect.bottom);
            }
        }
    }

    // 底部调试状态栏（26px）属于编辑器固定界面，最大化窗口底部需停在
    // 状态栏上方并保留同样的 8px 间距（与左侧 Dock 底部避让口径一致）。
    let bottomLimit = Math.round(viewportHeight - gap);
    if (typeof document !== 'undefined') {
        const statusBar = document.querySelector('[data-sky-status-bar]');
        const statusRect = statusBar ? statusBar.getBoundingClientRect() : null;
        if (statusRect && statusRect.width > 0 && statusRect.height > 0) {
            bottomLimit = Math.min(bottomLimit, Math.round(statusRect.top - gap));
        }
    }

    const right = Math.max(left + 1, Math.round(viewportWidth - gap));
    const bottom = Math.max(top + 1, bottomLimit);
    return {
        left,
        top,
        right,
        bottom,
        width: right - left,
        height: bottom - top
    };
};

// 普通窗口手动拖动 / 缩放的实际边界：左右和底部到视口边缘，顶部止于
// 顶部菜单栏（标题栏）下沿。项目标签页栏不在边界内——窗口可以覆盖它；
// 菜单栏由更高的 z-index 始终压在窗口之上。这样既不会把窗口锁在
// Dock 右侧或项目标签栏下方，也不会让窗口盖住应用顶栏。
const getWindowMovementBounds = () => {
    const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 800;
    let top = 0;

    if (typeof document !== 'undefined') {
        const menuBar = document.querySelector('[class*="menu-bar_menu-bar"]');
        const menuRect = menuBar ? menuBar.getBoundingClientRect() : null;
        if (menuRect && menuRect.height > 0) {
            top = Math.round(menuRect.bottom);
        }
    }

    return {
        left: 0,
        top,
        right: Math.max(1, viewportWidth),
        bottom: Math.max(1, viewportHeight),
        width: Math.max(1, viewportWidth),
        height: Math.max(1, viewportHeight - top)
    };
};

const getInitialWindowBox = (defaultWidth, defaultHeight, initialPlacement) => {
    const area = getWindowWorkArea();
    // 默认尺寸是绝对像素：不跟随视口/工作区缩放。窗口大于当前编辑器视口时
    // 允许溢出，但初始位置优先保证标题栏和右侧窗口按钮都可点到：
    // 宽度放不下时右对齐（右侧控制按钮留在视口内），高度放不下时顶对齐。
    const width = Math.max(1, defaultWidth);
    const height = Math.max(1, defaultHeight);
    const initialLeft = width > area.width ?
        Math.round(area.right - width) :
        Math.round(Math.max(area.left, area.left + (area.width - width) / 2));
    if (initialPlacement === 'bottom-left') {
        // 左下角：紧贴工作区左边（Dock 右侧留白之后），底部贴近工作区下沿
        // （状态栏上方留白）。只有窗口宽于工作区时才右对齐，保证右侧按钮可点。
        return {
            pos: {
                left: width > area.width ?
                    Math.round(area.right - width) :
                    Math.round(area.left),
                top: Math.round(Math.max(area.top, area.bottom - height))
            },
            size: {width, height}
        };
    }
    return {
        pos: {
            left: initialLeft,
            top: Math.round(Math.max(area.top, area.top + (area.height - height) / 2))
        },
        size: {width, height}
    };
};

// Exposes window interaction state and a bring-to-front callback to child
// content. The addons window uses this to focus the iframe and bring the
// window forward even though iframe clicks do not bubble to the parent.
export const Win11WindowInteractionContext = React.createContext({
    interacting: false,
    bringToFront: () => {}
});

// 计算窗口标题栏最终配色，返回 {style, tone}：
//   tone = 'dark' | 'light'，表示背景明暗，决定标题文字 / 控制按钮 / 单色图标取色方向。
//   style = 内联样式（未命中任何配色时为 undefined，交由样式表兜底）。
// 优先级：本窗口自定义配色 > 主题色（仅"主题色窗口标签栏"开启时）> 纯白。
// 只有 uiTheme === 'sky-editor' 才接管配色，其余主题保持组件原有外观。
// 当前 UI 明暗（由 editor-framework-core/theme-registry.js 写 <html data-ui-dark>）
const detectUiDark = () => (
    typeof document !== 'undefined' &&
    document.documentElement.getAttribute('data-ui-dark') === 'true'
);

const getTitlebarPresentation = (uiTheme, accent, tabBarTheme, customColor, uiDark) => {
    if (uiTheme !== 'sky-editor') return {style: undefined, tone: 'light'};
    const useAccent = tabBarTheme !== WINDOW_TAB_BAR_THEME_WHITE;
    let accentColor = '';
    let accentBaseColor = '';
    if (useAccent) {
        const accentColors = ACCENT_MAP[accent] ? ACCENT_MAP[accent].guiColors : null;
        if (accentColors) {
            accentColor = accentColors['menu-bar-background-image'] ||
                accentColors['looks-secondary'] || '';
            accentBaseColor = accentColors['looks-secondary'] || accentColor;
        }
    }
    const theme = resolveTitlebarTheme({customColor, accentColor, accentBaseColor, useAccent});
    // 主题色窗口标签栏关闭且本窗口没有自定义色 → 不注入内联样式，
    // 让样式表里 html[data-sky-tab-bar-theme='white'] 的白色规则生效
    // （内联样式优先级更高，不让步的话白色规则永远被压住）。
    if (!theme.background) {
        // 关闭「主题色窗口标签栏」且无自定义色时，背景由样式表接管：
        // 浅色模式 #f7f8fa 深字，深色模式还原 #1E2027 浅字。
        // 明暗基调必须跟随当前 UI 明暗，否则深色模式会停在浅色基调（深底黑字）。
        return {style: undefined, tone: uiDark ? 'dark' : 'light'};
    }
    return {
        style: {background: theme.background, color: theme.foreground},
        tone: theme.tone
    };
};

const Win11Window = ({
    title,
    onClose,
    children,
    icon,
    // 彩色图标开关：标题栏默认把图标当单色图形做反色，彩色图（如官方 logo）需置 true 跳过滤镜
    iconColor,
    defaultWidth,
    defaultHeight,
    // 初始摆放位置：默认居中；运行窗口指定 bottom-left，其他窗口不受影响。
    initialPlacement,
    accent,
    uiTheme,
    disableMaximize,
    // Windows 样式下“最大化不可用”的呈现方式：
    //   hide     —— 隐藏最大化按钮，控制区收窄为 2×46px（弹窗默认）
    //   disabled —— 保留原位置，显示灰色禁用按钮（3×46px）
    // Mac 交通灯不受此开关影响，始终保留灰色禁用圆点。
    disabledMaximizeMode,
    disableResize,
    // 运行等系统型小窗口：不提供最小化入口，也不响应 Dock 的最小化事件。
    disableMinimize,
    titlebarCenter,
    titlebarActions,
    // windowId：窗口唯一标识（调试/焦点追踪用）。窗口配色不再持久化，
    // 该字段仅为兼容既有调用点保留。
    windowId,
    // appId：同一应用（Dock 上同一个图标）下的多个窗口共用一个 appId。
    // 例如文件管理器与其「属性」弹窗都属于 project-fs；Dock 据此合并图标、
    // 统计窗口数量并生成多窗口预览。
    appId,
    // 初始位置微调（px）：多开同一类小窗口时逐级错开，避免完全重叠。
    initialOffset,
    // windowColor：开发期写死的固定配色（如 windowColor="#1f2430"）。
    // 这是组件属性，不向终端用户暴露任何"自定义窗口颜色"的设置入口；
    // 不传则由样式表按「主题色窗口标签栏」开关决定主题色 / 纯白。
    windowColor,
    // neutralTitlebar：系统型小窗口（如「运行」）使用中性标题栏，
    // 不跟随主题色，浅色 #f7f8fa / 深色 #1e2027，与窗口内容保持同一套灰阶。
    neutralTitlebar
}) => {
    const [minimized, setMinimized] = useState(false);
    // 真实窗口动画期间的临时态：窗口仍保持 minimized 的逻辑状态，
    // 但先不套 .win11-minimized 的透明隐藏，交给 Web Animations 驱动。
    const [windowAnimating, setWindowAnimating] = useState(false);
    const windowAnimationRef = useRef(null);
    // 同步逻辑状态：连续点击时 React state 尚未提交，必须用 ref 立即判定。
    const minimizedRef = useRef(false);
    const [maximized, setMaximized] = useState(false);
    // Windows-style open: mount -> scale-up + fade-in.
    // 关闭动画（scale-down + fade-out）由 .win11-closing 承担，
    // 动画结束后再请求父级卸载；不要立即 onClose，否则窗口会在动画第一帧消失。
    const [closing, setClosing] = useState(false);
    const closingRef = useRef(false);
    const closeTimerRef = useRef(0);
    const [workArea, setWorkArea] = useState(() => getWindowWorkArea());
    const [initialBox] = useState(() => {
        const box = getInitialWindowBox(defaultWidth, defaultHeight, initialPlacement);
        if (!initialOffset) return box;
        const area = getWindowWorkArea();
        const offsetX = Number(initialOffset.x) || 0;
        const offsetY = Number(initialOffset.y) || 0;
        return {
            pos: {
                left: Math.max(
                    area.left,
                    Math.min(box.pos.left + offsetX, area.right - box.size.width)
                ),
                top: Math.max(
                    area.top,
                    Math.min(box.pos.top + offsetY, area.bottom - box.size.height)
                )
            },
            size: box.size
        };
    });
    const [pos, setPos] = useState(initialBox.pos);
    const [size, setSize] = useState(initialBox.size);
    const [menu, setMenu] = useState(null);
    const [interactionMode, setInteractionMode] = useState(null);
    const [interacting, setInteracting] = useState(false);
    const [dragTransform, setDragTransform] = useState(null);
    const [dragging, setDragging] = useState(false);
    const preMaximizeRef = useRef(null);
    const dragRef = useRef(null);
    const dragListenersRef = useRef(null);
    const lastClickRef = useRef(null);
    const resizeRef = useRef(null);
    const interactionRef = useRef(null);
    const windowRef = useRef(null);
    const resizeZoneRef = useRef(null);
    const menuRef = useRef(null);
    const windowIdRef = useRef(null);
    // 窗口登记表只保存元数据和操作入口；标题/图标变化时通过 ref 更新，
    // 避免把拖拽、缩放回调的每次重建都变成一次左侧栏重渲染。
    const skyWindowMetaRef = useRef({title: '', icon: '', iconColor: false, appId: null});
    const skyWindowActionsRef = useRef({});
    skyWindowMetaRef.current = {
        title: (typeof title === 'string' && title.trim()) ? title : (windowId || skyT("窗口")),
        icon: icon || '',
        iconColor: !!iconColor,
        appId: appId || null
    };
    const [windowZIndex, setWindowZIndex] = useState(510);
    // 焦点状态：共享 windowFocusManager 只允许一个窗口置顶。未聚焦窗口的标题栏
    // 会叠加一层只作用于背景的灰度遮罩（文字/图标在遮罩之上，不参与灰度）。
    const [windowFocused, setWindowFocused] = useState(true);
    // 订阅「主题色窗口标签栏」取值：切换开关后所有已打开窗口立即重算标题栏配色
    const [tabBarTheme, setTabBarTheme] = useState(() => detectWindowTabBarTheme());
    // 关闭「主题色窗口标签栏」后标题栏背景由样式表接管，前景色需跟随 UI 明暗切换，
    // 否则深色模式下标题仍是浅色基调（深底黑字不可读）。
    const [uiDark, setUiDark] = useState(detectUiDark);

    useEffect(() => {
        if (typeof MutationObserver === 'undefined') return undefined;
        const observer = new MutationObserver(() => setUiDark(detectUiDark()));
        observer.observe(document.documentElement, {attributes: true, attributeFilter: ['data-ui-dark']});
        return () => observer.disconnect();
    }, []);

    // 视口尺寸或主界面布局变化后重新计算可用工作区；窗口顶部随后按新阈值回弹。
    useEffect(() => {
        const updateWorkArea = () => setWorkArea(getWindowWorkArea());
        updateWorkArea();
        window.addEventListener('resize', updateWorkArea);
        return () => window.removeEventListener('resize', updateWorkArea);
    }, []);

    // 普通窗口不强制留在 Dock 右侧、视口内或项目标签页栏下方：左右、向下
    // 都可以自由移动，窗口移到 Dock/标签页栏区域时由 Dock 的层级盖住。
    // 唯一保留的边界是顶部菜单栏下沿——窗口可以覆盖项目标签页栏，但不能
    // 盖住应用顶栏；拖动过程中就停在菜单栏下沿，不会先压到顶栏再回弹。
    useEffect(() => {
        if (maximized) return;
        const topLimit = getWindowMovementBounds().top;
        if (pos.top < topLimit) {
            setPos(prev => ({
                left: prev.left,
                top: Math.max(topLimit, prev.top)
            }));
        }
    }, [
        maximized,
        pos.top,
        // 视口或布局变化时重算顶部阈值；workArea 在这里只作为变化触发器。
        workArea
    ]);


    useEffect(() => {
        const handleTabBarThemeChange = event => {
            setTabBarTheme((event && event.detail) || detectWindowTabBarTheme());
        };
        window.addEventListener(WINDOW_TAB_BAR_THEME_EVENT, handleTabBarThemeChange);
        return () => window.removeEventListener(WINDOW_TAB_BAR_THEME_EVENT, handleTabBarThemeChange);
    }, []);

    useEffect(() => {
        const id = windowFocusManager.register((isActive, zIndex) => {
            setWindowFocused(isActive);
            setWindowZIndex(zIndex);
        });
        windowIdRef.current = id;
        return () => {
            windowFocusManager.unregister(id);
            windowIdRef.current = null;
        };
    }, []);

    const handleWindowPointerDown = () => {
        if (windowIdRef.current !== null) {
            windowFocusManager.activate(windowIdRef.current);
        }
    };

    const bringToFront = useCallback(() => {
        if (windowIdRef.current !== null) {
            windowFocusManager.activate(windowIdRef.current);
        }
    }, []);

    // 计算最小化终点：窗口基准矩形中心 → 左侧对应入口按钮中心的 fixed 坐标差。
    // 用 computed left/top/width/height，而不是 getBoundingClientRect()：
    // 后者在动画中会带上当前的 transform，连续反向点击时目标会漂移。
    const getMinimizeTransform = useCallback(() => {
        const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1280;
        const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 800;
        const root = windowRef.current;
        const computed = root ? getComputedStyle(root) : null;
        const baseLeft = computed ? (parseFloat(computed.left) || pos.left) : pos.left;
        const baseTop = computed ? (parseFloat(computed.top) || pos.top) : pos.top;
        const width = Math.max(1, computed ? (parseFloat(computed.width) || size.width) : size.width);
        const height = Math.max(1, computed ? (parseFloat(computed.height) || size.height) : size.height);
        const dock = document.querySelector('[class*="tab-list-sky-dock"]');
        const dockRect = dock ? dock.getBoundingClientRect() : null;
        const dockTabs = dock ? Array.from(dock.querySelectorAll('button[data-window-id]')) : [];
        // 同一应用的多窗口（如文件管理器 + 属性弹窗）只有分组图标，没有
        // 与每个窗口一一对应的 Dock 按钮。先精确匹配 windowId，再退回
        // appId，保证属性窗口等成员也飞向所属应用图标，而不是 Dock 中心。
        const tab = dockTabs.find(el => el.getAttribute('data-window-id') === windowId) ||
            (appId ? dockTabs.find(el => el.getAttribute('data-app-id') === appId) : null);
        const tabRect = tab ? tab.getBoundingClientRect() : null;
        const hasTab = !!(tabRect && tabRect.width > 0 && tabRect.height > 0);
        const targetX = hasTab ?
            tabRect.left + (tabRect.width / 2) :
            (dockRect ? dockRect.left + (dockRect.width / 2) : 26);
        const targetY = hasTab ?
            tabRect.top + (tabRect.height / 2) :
            (dockRect ? dockRect.top + (dockRect.height / 2) : viewportHeight / 2);
        // 最终宽度约等于入口按钮宽度，保证视觉上真的落到按钮上。
        const scale = Math.max(0.035, Math.min(0.12, 36 / width));
        return {
            x: targetX - (baseLeft + (width / 2)),
            y: targetY - (baseTop + (height / 2)),
            scale
        };
    }, [appId, windowId, pos.left, pos.top, size.width, size.height]);

    const cancelWindowAnimation = useCallback(() => {
        const animation = windowAnimationRef.current;
        windowAnimationRef.current = null;
        if (animation) animation.cancel();
    }, []);

    // 保持逻辑状态与 ref 同步；ref 用于快速连点时的同步判定。
    useEffect(() => {
        minimizedRef.current = minimized;
    }, [minimized]);

    useEffect(() => () => {
        cancelWindowAnimation();
    }, [cancelWindowAnimation]);

    const minimizeWindow = useCallback(() => {
        if (disableMinimize) return;
        if (closingRef.current || minimizedRef.current) return;
        // 先置同步逻辑态：连续点击时下一次 restore 能立即看到「已最小化」。
        minimizedRef.current = true;
        const root = windowRef.current;
        // 开局 180ms 的 win11-open 关键帧会覆盖动画起点，先取消。
        if (root && typeof root.getAnimations === 'function') {
            root.getAnimations().forEach(animation => {
                if (animation.animationName && animation.animationName.includes('win11-open')) {
                    animation.cancel();
                }
            });
        }
        // 清理拖拽内联 transform，避免和本轮真实窗口动画叠加。
        setDragTransform(null);
        setInteractionMode(null);
        setInteracting(false);

        const target = getMinimizeTransform();
        const reduceMotion = typeof window !== 'undefined' &&
            typeof window.matchMedia === 'function' &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const finishMinimize = animation => {
            if (windowAnimationRef.current !== animation) return;
            // 先让 .win11-minimized 接管透明隐藏，再在下一帧取消动画。
            setWindowAnimating(false);
            requestAnimationFrame(() => {
                if (windowAnimationRef.current === animation) {
                    animation.cancel();
                    windowAnimationRef.current = null;
                    const liveRoot = windowRef.current;
                    if (liveRoot) {
                        liveRoot.style.willChange = '';
                        liveRoot.style.pointerEvents = '';
                    }
                }
            });
        };

        if (!root || reduceMotion || typeof root.animate !== 'function') {
            cancelWindowAnimation();
            setWindowAnimating(false);
            setMinimized(true);
            if (windowIdRef.current !== null) {
                windowFocusManager.setHidden(windowIdRef.current, true);
            }
            return;
        }

        // 捕获当前视觉状态（连续反向点击时可能是上一段动画的中点），
        // 再取消旧动画，从当前位置接到新目标，避免跳帧。
        const computed = getComputedStyle(root);
        const startTransform = computed.transform && computed.transform !== 'none' ?
            computed.transform : 'translate3d(0, 0, 0) scale(1)';
        const startOpacity = Number.isFinite(parseFloat(computed.opacity)) ?
            parseFloat(computed.opacity) : 1;
        const endTransform = `translate3d(${target.x}px, ${target.y}px, 0) scale(${target.scale})`;
        const previous = windowAnimationRef.current;
        if (previous) previous.cancel();

        root.style.willChange = 'transform, opacity';
        root.style.pointerEvents = 'none';
        const animation = root.animate(
            [
                {transform: startTransform, opacity: startOpacity},
                {transform: endTransform, opacity: 0}
            ],
            {
                duration: WINDOW_MINIMIZE_ANIMATION_MS,
                easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                fill: 'forwards'
            }
        );
        windowAnimationRef.current = animation;
        animation.onfinish = () => finishMinimize(animation);

        setWindowAnimating(true);
        setMinimized(true);
        // 最小化后该窗口不再参与焦点接替：如果它是当前焦点窗口，
        // 焦点管理器会把焦点交给剩余可见窗口中层级最高的一个。
        if (windowIdRef.current !== null) {
            windowFocusManager.setHidden(windowIdRef.current, true);
        }
    }, [
        cancelWindowAnimation,
        disableMinimize,
        getMinimizeTransform
    ]);

    // 固定窗口点右上角关闭时只收进 Dock，但仍要求「关闭即消失」：
    // 直接隐藏真实窗口，不生成飞向 Dock 的缩略图快照。
    // 想保留飞入动画时，请点击 Dock 图标最小化，走的仍是 minimizeWindow。
    const collapseToDockImmediately = useCallback(() => {
        if (closingRef.current) return;
        minimizedRef.current = true;
        const root = windowRef.current;
        if (root && typeof root.getAnimations === 'function') {
            root.getAnimations().forEach(animation => {
                if (animation.animationName && animation.animationName.includes('win11-open')) {
                    animation.cancel();
                }
            });
        }
        cancelWindowAnimation();
        setDragTransform(null);
        setInteractionMode(null);
        setInteracting(false);
        setWindowAnimating(false);
        // 关闭固定窗口时要求点击即消失；这里在本帧临时禁用 opacity 过渡，
        // 渲染完成后恢复，避免影响下次最小化/恢复。
        const collapseRoot = windowRef.current;
        if (collapseRoot) {
            collapseRoot.style.willChange = '';
            collapseRoot.style.pointerEvents = '';
            collapseRoot.style.transition = 'none';
            collapseRoot.style.opacity = '0';
        }
        setMinimized(true);
        if (windowIdRef.current !== null) {
            windowFocusManager.setHidden(windowIdRef.current, true);
        }
        if (collapseRoot) {
            window.requestAnimationFrame(() => {
                collapseRoot.style.transition = '';
                collapseRoot.style.opacity = '';
            });
        }
    }, [cancelWindowAnimation]);

    const restoreWindow = useCallback(() => {
        if (!minimizedRef.current) return;
        // 先置同步逻辑态：恢复动画尚未结束时的下一次点击可以被
        // minimizeWindow 立即接住并反向播放。
        minimizedRef.current = false;

        const root = windowRef.current;
        const reduceMotion = typeof window !== 'undefined' &&
            typeof window.matchMedia === 'function' &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const target = getMinimizeTransform();

        // 捕获当前视觉状态：如果是从最小化动画中途恢复，就从半途反向；
        // 正常从 Dock 恢复则从按钮位置开始。
        const previous = windowAnimationRef.current;
        const computed = root ? getComputedStyle(root) : null;
        const startTransform = previous && computed && computed.transform && computed.transform !== 'none' ?
            computed.transform : `translate3d(${target.x}px, ${target.y}px, 0) scale(${target.scale})`;
        const parsedOpacity = computed ? parseFloat(computed.opacity) : 0;
        const startOpacity = previous && Number.isFinite(parsedOpacity) ? parsedOpacity : 0;

        if (previous) previous.cancel();
        // 恢复可见状态并置顶：先解除 hidden，焦点管理器才允许 activate。
        if (windowIdRef.current !== null) {
            windowFocusManager.setHidden(windowIdRef.current, false);
        }
        bringToFront();

        const finishRestore = animation => {
            if (windowAnimationRef.current !== animation) return;
            setWindowAnimating(false);
            requestAnimationFrame(() => {
                if (windowAnimationRef.current === animation) {
                    animation.cancel();
                    windowAnimationRef.current = null;
                    const liveRoot = windowRef.current;
                    if (liveRoot) {
                        liveRoot.style.willChange = '';
                        liveRoot.style.pointerEvents = '';
                    }
                }
            });
        };

        setMinimized(false);
        if (!root || reduceMotion || typeof root.animate !== 'function') {
            cancelWindowAnimation();
            setWindowAnimating(false);
            return;
        }

        root.style.willChange = 'transform, opacity';
        root.style.pointerEvents = 'none';
        const animation = root.animate(
            [
                {transform: startTransform, opacity: startOpacity},
                {transform: 'translate3d(0, 0, 0) scale(1)', opacity: 1}
            ],
            {
                duration: WINDOW_RESTORE_ANIMATION_MS,
                easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                fill: 'forwards'
            }
        );
        windowAnimationRef.current = animation;
        animation.onfinish = () => finishRestore(animation);
        setWindowAnimating(true);
    }, [
        bringToFront,
        cancelWindowAnimation,
        getMinimizeTransform
    ]);

    // 供左侧栏动态图标与 Shift+Tab 切换器调用；用 ref 保持最新闭包。
    skyWindowActionsRef.current = {
        activate: bringToFront,
        minimize: disableMinimize ? null : minimizeWindow,
        restore: restoreWindow,
        close: onClose
    };

    useEffect(() => {
        if (!windowId) return undefined;
        return registerSkyWindow({
            id: windowId,
            ...skyWindowMetaRef.current,
            state: minimized ? SKY_WINDOW_STATE_MINIMIZED : SKY_WINDOW_STATE_OPEN,
            source: 'react',
            getPreviewNode: () => windowRef.current,
            activate: () => {
                const actions = skyWindowActionsRef.current;
                if (actions.restore) actions.restore();
                if (actions.activate) actions.activate();
            },
            minimize: disableMinimize ? null : () => {
                if (skyWindowActionsRef.current.minimize) skyWindowActionsRef.current.minimize();
            },
            restore: () => {
                if (skyWindowActionsRef.current.restore) skyWindowActionsRef.current.restore();
            },
            close: () => {
                if (skyWindowActionsRef.current.close) skyWindowActionsRef.current.close();
            }
        });
    }, [windowId]);

    useEffect(() => {
        if (!windowId) return;
        updateSkyWindow(windowId, skyWindowMetaRef.current);
    }, [windowId, title, icon, iconColor]);

    useEffect(() => {
        if (!windowId) return;
        updateSkyWindow(windowId, {
            state: closing ? SKY_WINDOW_STATE_CLOSED :
                (minimized ? SKY_WINDOW_STATE_MINIMIZED : SKY_WINDOW_STATE_OPEN)
        });
    }, [windowId, minimized, closing]);

    useEffect(() => {
        if (!windowId) return;
        if (windowFocused && !minimized && !closing) {
            setSkyWindowActive(windowId);
        }
        if (minimized || closing) {
            clearSkyWindowActive(windowId);
        }
    }, [windowId, windowFocused, minimized, closing]);

    // 左侧窗口型标签的竖条状态：open / minimized / closed。
    // 最小化是 Win11Window 的内部状态，标签栏无法直接读取，因此在状态变化时广播；
    // 关闭时在 closing 置位的第一帧就广播 closed，让竖条在窗口退场动画期间
    // 同步完成「变灰 + 长度归零」，而不是等 onClose 卸载后才变化。
    useEffect(() => {
        if (!windowId) return;
        emitSkyWindowState(windowId, minimized ? SKY_WINDOW_STATE_MINIMIZED : SKY_WINDOW_STATE_OPEN);
    }, [windowId, minimized]);

    useEffect(() => {
        if (!windowId || !closing) return;
        emitSkyWindowState(windowId, SKY_WINDOW_STATE_CLOSED);
    }, [windowId, closing]);

    // 父级直接卸载窗口（例如点击左侧标签关闭、切项目）时也补一次 closed，
    // 避免状态表残留 open/minimized。该事件在 GUI 的 side tab 上仍能收到。
    useEffect(() => {
        if (!windowId) return undefined;
        return () => emitSkyWindowState(windowId, SKY_WINDOW_STATE_CLOSED);
    }, [windowId]);

    // 关闭动画计时器：父级先行卸载/切项目时取消，避免异步 onClose 再触碰已卸载窗口。
    useEffect(() => () => {
        if (closeTimerRef.current) {
            clearTimeout(closeTimerRef.current);
            closeTimerRef.current = 0;
        }
    }, []);

    // 左侧窗口入口：点击已打开的标签 → 最小化到该按钮；点击已最小化的标签 → 恢复。
    useEffect(() => {
        if (!windowId) return undefined;
        const handleRestore = event => {
            if (!event || !event.detail || event.detail.windowId !== windowId) return;
            restoreWindow();
        };
        const handleMinimize = event => {
            if (!event || !event.detail || event.detail.windowId !== windowId) return;
            minimizeWindow();
        };
        window.addEventListener(SKY_WINDOW_RESTORE_EVENT, handleRestore);
        window.addEventListener(SKY_WINDOW_MINIMIZE_EVENT, handleMinimize);
        return () => {
            window.removeEventListener(SKY_WINDOW_RESTORE_EVENT, handleRestore);
            window.removeEventListener(SKY_WINDOW_MINIMIZE_EVENT, handleMinimize);
        };
    }, [windowId, minimizeWindow, restoreWindow]);

    const interactionContextValue = useMemo(() => ({
        interacting,
        bringToFront
    }), [interacting, bringToFront]);

    const closeMenu = () => setMenu(null);

    // All close paths funnel through here so the close animation always plays:
    // set closing -> render scale-down + fade-out -> trigger onClose to unmount.
    const handleClose = useCallback(() => {
        if (closingRef.current) return;
        // 已固定到 Dock 的窗口：关闭按钮只把窗口收进 Dock，保留图标可再次恢复；
        // 真正销毁需要先在 Dock 右键取消固定，再关闭。
        // 收进 Dock 不做缩略图飞行动画，避免点击 X 后画面还停留数百毫秒。
        if (windowId && isSkyWindowPinned(windowId)) {
            collapseToDockImmediately();
            return;
        }
        cancelWindowAnimation();
        // 关闭动画一开始就让该窗口退出焦点接替，后面的窗口立即接住焦点；
        // 真正卸载时 unregister 只负责删除登记。
        if (windowIdRef.current !== null) {
            windowFocusManager.setHidden(windowIdRef.current, true);
        }
        closingRef.current = true;
        setClosing(true);
        // 让 .win11-closing 的 scale-down + fade-out 真正播完，再请求父级卸载。
        // 160ms 略长于 CSS 的 150ms，避免最后一帧被提前截断。
        closeTimerRef.current = window.setTimeout(() => {
            closeTimerRef.current = 0;
            onClose();
        }, 160);
    }, [cancelWindowAnimation, collapseToDockImmediately, onClose, windowId]);

    // 登记表/左侧动态图标/Dock 菜单调用 close 时也必须走带退场动画的 handleClose，
    // 不能直接调用 onClose 卸载，否则这些入口会绕过 .win11-closing。
    skyWindowActionsRef.current.close = handleClose;

    const handleToggleMaximize = () => {
        if (disableMaximize) return;
        if (maximized) {
            const pre = preMaximizeRef.current;
            if (pre) {
                setPos(pre.pos);
                setSize(pre.size);
            }
            setMaximized(false);
        } else {
            preMaximizeRef.current = {pos, size};
            // 状态栏可能随页面切换出现/消失，最大化时按当前布局重新计算工作区
            setWorkArea(getWindowWorkArea());
            setMaximized(true);
        }
    };

    const enterMoveMode = (startX, startY) => {
        if (maximized) return;
        interactionRef.current = {
            mode: 'move',
            startX, startY,
            startLeft: pos.left,
            startTop: pos.top,
            width: size.width,
            height: size.height,
            area: getWindowMovementBounds(),
            dx: 0, dy: 0
        };
        setInteractionMode('move');
        setInteracting(true);
    };

    const enterResizeMode = (startX, startY) => {
        if (maximized) return;
        const rect = windowRef.current.getBoundingClientRect();
        interactionRef.current = {
            mode: 'resize',
            startX, startY,
            startLeft: rect.left, startTop: rect.top,
            startWidth: rect.width, startHeight: rect.height,
            area: getWindowMovementBounds()
        };
        setInteractionMode('resize');
        setInteracting(true);
    };

    const handleMenuRestore = () => {
        if (maximized) handleToggleMaximize();
        closeMenu();
    };
    const handleMenuMove = e => {
        enterMoveMode(e.clientX, e.clientY);
        closeMenu();
    };
    const handleMenuSize = e => {
        enterResizeMode(e.clientX, e.clientY);
        closeMenu();
    };
    const handleMenuMinimize = () => {
        if (disableMinimize) return;
        minimizeWindow();
        closeMenu();
    };
    const handleMenuMaximize = () => {
        if (!maximized) handleToggleMaximize();
        closeMenu();
    };
    const handleMenuClose = () => {
        closeMenu();
        handleClose();
    };

    useEffect(() => {
        const handleKeyDown = e => {
            // 内容区自己消费过（preventDefault）的按键不再由窗口接管：
            // 避免窗口内浮层/菜单按 Esc 关闭时把整个窗口一起关掉。
            if (e.defaultPrevented) return;
            // 最小化后窗口仍保留在 DOM 中（body 未卸载），不能继续把 Esc
            // 当成「关闭窗口」；也不再让 Esc 恢复窗口——恢复统一走 Dock
            // 或 Alt+D，避免多个最小化窗口同时响应 Esc。
            if (minimized) return;
            if (e.key === 'Escape') {
                if (interactionMode) {
                    const d = interactionRef.current;
                    const wasMove = d && d.mode === 'move';
                    if (wasMove) {
                        setPos(prev => ({left: prev.left + d.dx, top: prev.top + d.dy}));
                    }
                    setDragTransform(null);
                    setInteractionMode(null);
                    interactionRef.current = null;
                    if (wasMove) {
                        requestAnimationFrame(() => setInteracting(false));
                    } else {
                        setInteracting(false);
                    }
                } else if (menu) {
                    setMenu(null);
                }
                return;
            }
            if (!menu) return;
            const getWindowCenter = () => {
                const rect = windowRef.current.getBoundingClientRect();
                return {
                    x: rect.left + rect.width / 2,
                    y: rect.top + rect.height / 2
                };
            };
            switch (e.key) {
            case 'r':
            case 'R':
                if (maximized) {
                    handleMenuRestore();
                }
                break;
            case 'm':
            case 'M':
                if (!maximized) {
                    const center = getWindowCenter();
                    enterMoveMode(center.x, center.y);
                    setMenu(null);
                }
                break;
            case 's':
            case 'S':
                if (!maximized) {
                    const center = getWindowCenter();
                    enterResizeMode(center.x, center.y);
                    setMenu(null);
                }
                break;
            case 'n':
            case 'N':
                handleMenuMinimize();
                break;
            case 'x':
            case 'X':
                if (!maximized) {
                    handleMenuMaximize();
                }
                break;
            case 'c':
            case 'C':
                handleMenuClose();
                break;
            default:
                break;
            }
        };
        document.addEventListener('keydown', handleKeyDown);
        return () => document.removeEventListener('keydown', handleKeyDown);
    }, [menu, interactionMode, maximized, minimized, pos, size]);

    useEffect(() => {
        if (!menu) return undefined;
        const handleMouseDown = e => {
            if (menuRef.current && !menuRef.current.contains(e.target)) {
                setMenu(null);
            }
        };
        document.addEventListener('mousedown', handleMouseDown);
        return () => document.removeEventListener('mousedown', handleMouseDown);
    }, [menu]);

    useEffect(() => {
        if (!interactionMode) return undefined;
        const handleMouseMove = ev => {
            const d = interactionRef.current;
            if (!d) return;
            if (d.mode === 'move') {
                // 左右、向下自由移动；顶部实时停在菜单栏下沿，窗口可以覆盖
                // 项目标签页栏，但不会进入应用顶栏下面。
                d.dx = ev.clientX - d.startX;
                d.dy = ev.clientY - d.startY;
                setDragTransform({
                    dx: d.dx,
                    dy: Math.max(d.area.top - d.startTop, d.dy)
                });
            } else {
                const dx = ev.clientX - d.startX;
                const dy = ev.clientY - d.startY;
                const area = d.area;
                const MIN_W = Math.min(500, area.width);
                const MIN_H = Math.min(300, area.height);
                const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
                const width = clamp(d.startWidth + dx, MIN_W, area.right - d.startLeft);
                const height = clamp(d.startHeight + dy, MIN_H, area.bottom - d.startTop);
                setSize({width, height});
            }
        };
        const handleMouseDown = () => {
            const d = interactionRef.current;
            const wasMove = d && d.mode === 'move';
            if (wasMove) {
                // 左右、向下保持松手时的位置；顶部保持菜单栏下沿。
                setPos({
                    left: d.startLeft + d.dx,
                    top: Math.max(d.area.top, d.startTop + d.dy)
                });
            }
            setDragTransform(null);
            setInteractionMode(null);
            interactionRef.current = null;
            if (wasMove) {
                requestAnimationFrame(() => setInteracting(false));
            } else {
                setInteracting(false);
            }
        };
        document.addEventListener('mousemove', handleMouseMove);
        document.addEventListener('mousedown', handleMouseDown);
        return () => {
            document.removeEventListener('mousemove', handleMouseMove);
            document.removeEventListener('mousedown', handleMouseDown);
        };
    }, [interactionMode]);

    const beginDrag = (startX, startY) => {
        if (maximized) return;
        setInteracting(true);
        setDragging(true);
        dragRef.current = {
            startX,
            startY,
            startLeft: pos.left,
            startTop: pos.top,
            width: size.width,
            height: size.height,
            area: getWindowMovementBounds(),
            dx: 0,
            dy: 0
        };
        // 每帧只提交一次位移：高回报率鼠标一帧内会派发多次 mousemove，
        // 逐次 setState 会造成多余渲染，合并到 rAF 里可显著提升拖动流畅度。
        let rafId = null;
        const handleMouseMove = ev => {
            const d = dragRef.current;
            if (!d) return;
            // 左右、向下完全跟随指针；顶部实时停在菜单栏下沿，保证窗口
            // 可以覆盖项目标签页栏，但不会压到应用顶栏。
            d.dx = ev.clientX - d.startX;
            d.dy = ev.clientY - d.startY;
            if (rafId === null) {
                rafId = requestAnimationFrame(() => {
                    rafId = null;
                    const cur = dragRef.current;
                    if (!cur) return;
                    setDragTransform({
                        dx: cur.dx,
                        dy: Math.max(cur.area.top - cur.startTop, cur.dy)
                    });
                });
            }
        };
        const handleMouseUp = () => {
            const d = dragRef.current;
            if (d) {
                // 左右与向下保持松手位置；顶部保持在菜单栏下沿。
                setPos({
                    left: d.startLeft + d.dx,
                    top: Math.max(d.area.top, d.startTop + d.dy)
                });
            }
            dragRef.current = null;
            if (rafId !== null) {
                cancelAnimationFrame(rafId);
                rafId = null;
            }
            setDragTransform(null);
            setDragging(false);
            document.removeEventListener('mousemove', handleMouseMove);
            document.removeEventListener('mouseup', handleMouseUp);
            dragListenersRef.current = null;
            // Keep transition:none for one more frame so the left/top write-back
            // happens instantly without a transition animation.
            requestAnimationFrame(() => setInteracting(false));
        };
        document.addEventListener('mousemove', handleMouseMove);
        document.addEventListener('mouseup', handleMouseUp);
        dragListenersRef.current = {handleMouseMove, handleMouseUp};
    };

    const cancelDrag = () => {
        const listeners = dragListenersRef.current;
        if (listeners) {
            document.removeEventListener('mousemove', listeners.handleMouseMove);
            document.removeEventListener('mouseup', listeners.handleMouseUp);
            dragListenersRef.current = null;
        }
        dragRef.current = null;
        setDragTransform(null);
        setDragging(false);
        setInteracting(false);
    };

    const handleTitlebarMouseDown = e => {
        if (e.button !== 0) return;
        e.preventDefault();
        const now = Date.now();
        const last = lastClickRef.current;
        const dx = last ? e.clientX - last.x : Infinity;
        const dy = last ? e.clientY - last.y : Infinity;
        const isDoubleClick = last &&
            (now - last.time) < 300 &&
            Math.sqrt(dx * dx + dy * dy) < 5;
        if (isDoubleClick) {
            lastClickRef.current = null;
            cancelDrag();
            handleToggleMaximize();
            return;
        }
        lastClickRef.current = {time: now, x: e.clientX, y: e.clientY};
        if (maximized) return;
        beginDrag(e.clientX, e.clientY);
    };

    const handleTitlebarContextMenu = e => {
        e.preventDefault();
        e.stopPropagation();
        setMenu({
            left: Math.min(e.clientX, window.innerWidth - 180),
            top: Math.min(e.clientY, window.innerHeight - 240)
        });
    };

    const beginResize = (corner, startX, startY) => {
        if (maximized) return;
        // 缩放期间不触发 React 重渲染：直接改窗口/热区 DOM 样式，松手时再统一提交 pos/size。
        // 这样拖拽中不会每帧重算整窗子树、反复刷新滚动条或触发滚动条悬停判定。
        const root = windowRef.current;
        if (root) root.style.transition = 'none';
        if (resizeZoneRef.current) resizeZoneRef.current.style.transition = 'none';
        if (typeof window !== 'undefined') window.__skyWindowResizing = true;
        const rect = root.getBoundingClientRect();
        const startLeft = rect.left;
        const startTop = rect.top;
        const startWidth = rect.width;
        const startHeight = rect.height;
        const startRight = startLeft + startWidth;
        const startBottom = startTop + startHeight;
        resizeRef.current = {
            corner, startX, startY, startLeft, startTop, startWidth, startHeight,
            startRight, startBottom, area: getWindowMovementBounds()
        };
        const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
        let rafId = null;
        const handleMouseMove = ev => {
            const d = resizeRef.current;
            if (!d) return;
            const dx = ev.clientX - d.startX;
            const dy = ev.clientY - d.startY;
            const area = d.area;
            const MIN_W = Math.min(500, area.width);
            const MIN_H = Math.min(300, area.height);
            let left = d.startLeft;
            let top = d.startTop;
            let width = d.startWidth;
            let height = d.startHeight;
            switch (d.corner) {
            case 'e':
                width = clamp(d.startWidth + dx, MIN_W, area.right - left);
                break;
            case 'w':
                width = clamp(d.startWidth - dx, MIN_W, d.startRight - area.left);
                left = d.startRight - width;
                break;
            case 's':
                height = clamp(d.startHeight + dy, MIN_H, area.bottom - top);
                break;
            case 'n':
                height = clamp(d.startHeight - dy, MIN_H, d.startBottom - area.top);
                top = d.startBottom - height;
                break;
            case 'ne':
                width = clamp(d.startWidth + dx, MIN_W, area.right - left);
                height = clamp(d.startHeight - dy, MIN_H, d.startBottom - area.top);
                top = d.startBottom - height;
                break;
            case 'sw':
                width = clamp(d.startWidth - dx, MIN_W, d.startRight - area.left);
                left = d.startRight - width;
                height = clamp(d.startHeight + dy, MIN_H, area.bottom - top);
                break;
            case 'nw':
                width = clamp(d.startWidth - dx, MIN_W, d.startRight - area.left);
                left = d.startRight - width;
                height = clamp(d.startHeight - dy, MIN_H, d.startBottom - area.top);
                top = d.startBottom - height;
                break;
            default: // se
                width = clamp(d.startWidth + dx, MIN_W, area.right - left);
                height = clamp(d.startHeight + dy, MIN_H, area.bottom - top);
                break;
            }
            // 与拖动同理：按帧合并尺寸更新，避免一次 mousemove 触发多次布局。
            d.pending = {left, top, width, height};
            if (rafId === null) {
                rafId = requestAnimationFrame(() => {
                    rafId = null;
                    const cur = resizeRef.current;
                    if (!cur || !cur.pending) return;
                    const next = cur.pending;
                    cur.pending = null;
                    const rootEl = windowRef.current;
                    if (rootEl) {
                        rootEl.style.left = `${next.left}px`;
                        rootEl.style.top = `${next.top}px`;
                        rootEl.style.width = `${next.width}px`;
                        rootEl.style.height = `${next.height}px`;
                    }
                    const zoneEl = resizeZoneRef.current;
                    if (zoneEl) {
                        zoneEl.style.left = `${next.left - RESIZE_ZONE_OUTSIDE}px`;
                        zoneEl.style.top = `${next.top - RESIZE_ZONE_OUTSIDE}px`;
                        zoneEl.style.width = `${next.width + (RESIZE_ZONE_OUTSIDE * 2)}px`;
                        zoneEl.style.height = `${next.height + (RESIZE_ZONE_OUTSIDE * 2)}px`;
                    }
                });
            }
        };
        const handleMouseUp = () => {
            if (rafId !== null) {
                cancelAnimationFrame(rafId);
                rafId = null;
            }
            const d = resizeRef.current;
            const finalBox = d && d.pending ? d.pending : null;
            resizeRef.current = null;
            if (finalBox) {
                const rootEl = windowRef.current;
                if (rootEl) {
                    rootEl.style.left = `${finalBox.left}px`;
                    rootEl.style.top = `${finalBox.top}px`;
                    rootEl.style.width = `${finalBox.width}px`;
                    rootEl.style.height = `${finalBox.height}px`;
                }
                setPos({left: finalBox.left, top: finalBox.top});
                setSize({width: finalBox.width, height: finalBox.height});
            }
            document.removeEventListener('mousemove', handleMouseMove);
            document.removeEventListener('mouseup', handleMouseUp);
            // 等 React 把松手时的最终 pos/size 提交到 DOM 后，再撤掉 inline transition，
            // 并通知滚动条「窗口缩放结束」——它们缩放期间暂缓同步，此刻统一刷新一次。
            requestAnimationFrame(() => {
                if (resizeRef.current) return;
                const rootEl = windowRef.current;
                if (rootEl) rootEl.style.transition = '';
                const zoneEl = resizeZoneRef.current;
                if (zoneEl) zoneEl.style.transition = '';
                if (typeof window !== 'undefined') {
                    window.__skyWindowResizing = false;
                    window.dispatchEvent(new Event('sky-window-resize-end'));
                }
            });
        };
        document.addEventListener('mousemove', handleMouseMove);
        document.addEventListener('mouseup', handleMouseUp);
    };

    const handleResizeMouseDown = corner => e => {
        if (maximized) return;
        e.preventDefault();
        e.stopPropagation();
        // 外围热区在窗口矩形之外，不经过窗口的 onMouseDownCapture，
        // 这里补一次置顶，让「拖边框」和「点窗口」一样把该窗口带到最前。
        bringToFront();
        beginResize(corner, e.clientX, e.clientY);
    };

    const baseWindowStyle = maximized ? {
        left: workArea.left,
        top: workArea.top,
        width: workArea.width,
        height: workArea.height
    } : {
        left: pos.left,
        top: pos.top,
        width: size.width,
        height: size.height,
        ...(dragTransform ? {transform: `translate3d(${dragTransform.dx}px, ${dragTransform.dy}px, 0)`} : {})
    };
    // 最小化 / 恢复由真实窗口本体做 Web Animations 的 transform + opacity；
    // 动画期间关闭 CSS 过渡，避免两套动画叠加。
    const windowStyle = {
        ...baseWindowStyle,
        ...(interacting || windowAnimating ? {transition: 'none'} : {}),
        ...(windowAnimating ? {
            willChange: 'transform, opacity',
            pointerEvents: 'none'
        } : {})
    };
    // 本窗口最终配色：只接受开发期通过 windowColor prop 指定的固定色，
    // 未传则由样式表接管（主题色 / 纯白），不再向用户暴露任何自定义入口。
    // neutralTitlebar 是系统型窗口的例外：强制中性灰阶，但仍走同一套前景/明暗解析。
    const neutralColor = uiDark ? '#1e2027' : '#f7f8fa';
    const resolvedCustomColor = windowColor ?
        normalizeHexColor(windowColor) :
        (neutralTitlebar ? neutralColor : '');
    const titlebar = getTitlebarPresentation(uiTheme, accent, tabBarTheme, resolvedCustomColor, uiDark);
    const titlebarStyle = titlebar.style;
    // Windows 样式下隐藏不可用的最大化按钮；禁用展示模式则保留按钮占位。
    const hideDisabledMaximize = disableMaximize && disabledMaximizeMode === 'hide';
    const showMinimizeMenuItem = !disableMinimize;
    const showMaximizeMenuItem = !hideDisabledMaximize;

    // 外围缩放热区层：与窗口同一坐标系（fixed），按窗口矩形向外扩一圈。
    // 拖动时窗口靠 transform 平移（pos 尚未提交），热区层补同样的位移才跟手。
    const showResizeZone = !maximized && !minimized && !windowAnimating && !disableResize;
    const resizeZoneStyle = showResizeZone ? {
        left: pos.left - RESIZE_ZONE_OUTSIDE,
        top: pos.top - RESIZE_ZONE_OUTSIDE,
        width: size.width + (RESIZE_ZONE_OUTSIDE * 2),
        height: size.height + (RESIZE_ZONE_OUTSIDE * 2),
        ...(dragTransform ? {transform: `translate3d(${dragTransform.dx}px, ${dragTransform.dy}px, 0)`} : {}),
        // 交互中（拖动/缩放）窗口没有过渡，热区层也必须瞬时跟随。
        // 用 inline style 而不是切换 class：在这个页面上切换 .win11-resize-zone-static
        // 的 class 会让 Chromium 做一次 ~140ms 的样式重算（按下/松开都会卡一下），
        // 而 inline style 的 transition 变化是 ~0ms。
        ...(interacting ? {transition: 'none'} : {})
    } : null;

    const resizeZone = (
        <div
            ref={resizeZoneRef}
            className={styles.win11ResizeZone}
            style={resizeZoneStyle}
        >
            <div
                className={styles.win11ResizeZoneN}
                onMouseDown={handleResizeMouseDown('n')}
            />
            <div
                className={styles.win11ResizeZoneS}
                onMouseDown={handleResizeMouseDown('s')}
            />
            <div
                className={styles.win11ResizeZoneW}
                onMouseDown={handleResizeMouseDown('w')}
            />
            <div
                className={styles.win11ResizeZoneE}
                onMouseDown={handleResizeMouseDown('e')}
            />
            {/* 四角放在最后：同一层内后者在上，保证角部命中优先于边部 */}
            <div
                className={styles.win11ResizeZoneNw}
                onMouseDown={handleResizeMouseDown('nw')}
            />
            <div
                className={styles.win11ResizeZoneNe}
                onMouseDown={handleResizeMouseDown('ne')}
            />
            <div
                className={styles.win11ResizeZoneSw}
                onMouseDown={handleResizeMouseDown('sw')}
            />
            <div
                className={styles.win11ResizeZoneSe}
                onMouseDown={handleResizeMouseDown('se')}
            />
        </div>
    );

    return (
        <div
            className={styles.win11Overlay}
            style={{zIndex: windowZIndex}}
        >
            {showResizeZone && resizeZone}
            <div
                ref={windowRef}
                className={classNames(styles.win11Window, {
                    [styles.win11Maximized]: maximized,
                    [styles.win11Minimized]: minimized && !windowAnimating,
                    // 拖动/缩放中不再切换宿主 class：.win11-interacting 的 class 变更会让 Chromium
                    // 对整个窗口子树做一次 ~160ms 的样式重算（按下/松开缩放手柄都会卡一下）。
                    // 窗口基础样式已常驻 will-change: transform, opacity，interacting 时的
                    // transition: none 也由 inline style 同一帧接管，视觉效果不变。
                    [styles.win11Dragging]: dragging,
                    [styles.win11Closing]: closing,
                    [styles.win11Unfocused]: !windowFocused
                })}
                style={windowStyle}
                data-sky-popover-boundary=""
                data-window-minimized={minimized ? 'true' : undefined}
                inert={minimized ? 'true' : undefined}
                aria-hidden={minimized ? 'true' : undefined}
                onMouseDownCapture={handleWindowPointerDown}
            >
                <div
                    className={classNames(styles.win11Titlebar, {
                        [styles.win11NoMaximize]: hideDisabledMaximize,
                        [styles.win11NoMinimize]: disableMinimize
                    })}
                    data-sky-titlebar-tone={titlebar.tone}
                    data-sky-icon-adaptive-root=""
                    style={titlebarStyle}
                    onMouseDown={handleTitlebarMouseDown}
                    onContextMenu={handleTitlebarContextMenu}
                >
                    <div className={styles.win11Title}>
                        <img
                            className={styles.win11TitleIcon}
                            src={icon}
                            draggable={false}
                            alt=""
                            // 彩色图标（如带白底的官方 logo）不能被标题栏的单色滤镜反色
                            data-sky-icon-color={iconColor ? '' : null}
                        />
                        <span>{title}</span>
                    </div>
                    {titlebarCenter && (
                        <div
                            className={styles.win11TitlebarCenter}
                            onMouseDown={e => e.stopPropagation()}
                            onContextMenu={e => e.stopPropagation()}
                            onDoubleClick={e => e.stopPropagation()}
                        >
                            {titlebarCenter}
                        </div>
                    )}
                    {/* 标题栏动作区独立固定在标题栏右侧，绝不放进 .win11-controls：
                        Mac 样式下 controls 被绝对定位到左侧，若动作按钮仍是它的子项，
                        动作区的宽度/顺序会把交通灯一起推走（调试器窗口曾出现此问题）。
                        任何窗口的标题栏按钮都只允许绑定标题栏右侧这个锚点。 */}
                    {titlebarActions && (
                        <div
                            className={styles.win11TitlebarActions}
                            onMouseDown={e => e.stopPropagation()}
                            onContextMenu={e => e.stopPropagation()}
                            onDoubleClick={e => e.stopPropagation()}
                        >
                            {titlebarActions}
                        </div>
                    )}
                    <div
                        className={styles.win11Controls}
                        onMouseDown={e => e.stopPropagation()}
                        onContextMenu={e => e.stopPropagation()}
                    >
                        {/* DOM 顺序沿用 Windows 口径：最小化 → 最大化 → 关闭（交互绑定与热区随结构，不随样式变）。
                            Mac 样式只用 CSS order 重排为交通灯 红(关闭) → 黄(最小化) → 绿(最大化)：
                            圆点为纯色，鼠标移入整组时在圆点内显示缩小版图标；
                            mac 下最大化/恢复图标改由 CSS 绘制（绿点内斜向双三角），此处 svg 结构不动。 */}
                        <button
                            className={classNames(styles.win11Button, styles.win11Minimize)}
                            onClick={disableMinimize ? undefined : minimizeWindow}
                            disabled={disableMinimize}
                            title={disableMinimize ? 'Minimize unavailable' : 'Minimize'}
                        >
                            <svg width="10" height="10" viewBox="0 0 10 10">
                                <line x1="0.5" y1="5" x2="9.5" y2="5" stroke="currentColor" strokeWidth="1" />
                            </svg>
                        </button>
                        <button
                            className={classNames(styles.win11Button, styles.win11Maximize)}
                            onClick={disableMaximize ? undefined : handleToggleMaximize}
                            disabled={disableMaximize}
                            title={disableMaximize ? 'Maximize unavailable' : 'Maximize'}
                        >
                            {maximized ? (
                                <svg width="10" height="10" viewBox="0 0 10 10">
                                    <rect x="2.5" y="2.5" width="7" height="7" fill="none" stroke="currentColor" strokeWidth="1" />
                                    <path d="M 0.5 0.5 H 7.5 V 2.5 H 2.5 V 7.5 H 0.5 Z" fill="none" stroke="currentColor" strokeWidth="1" />
                                </svg>
                            ) : (
                                <svg width="10" height="10" viewBox="0 0 10 10">
                                    <rect x="0.5" y="0.5" width="9" height="9" fill="none" stroke="currentColor" strokeWidth="1" />
                                </svg>
                            )}
                        </button>
                        <button
                            className={classNames(styles.win11Button, styles.win11Close)}
                            onClick={handleClose}
                            title="Close"
                        >
                            <svg width="10" height="10" viewBox="0 0 10 10">
                                <line x1="0.5" y1="0.5" x2="9.5" y2="9.5" stroke="currentColor" strokeWidth="1" />
                                <line x1="9.5" y1="0.5" x2="0.5" y2="9.5" stroke="currentColor" strokeWidth="1" />
                            </svg>
                        </button>
                    </div>
                </div>
                <div className={styles.win11Body}>
                    <Win11WindowInteractionContext.Provider value={interactionContextValue}>
                        {children}
                    </Win11WindowInteractionContext.Provider>
                </div>
                {/* 缩放只由窗口外侧的 resize-zone 热区响应；
                    窗口内部不再铺 8px 热区，避免边缘内容误触缩放手势。 */}
                {/* 未聚焦遮罩只作用于标题栏（.win11-titlebar::before），不再压暗整个窗口内容。 */}
                {/* 窗口内滚动条：与窗口同一个组件、同一个层叠上下文。
                    轨道坐标相对窗口恒定，窗口移动时不需要任何 JS 追赶，
                    因此不会出现「下一帧才追上」的拖尾；层级也只在本窗口内，
                    不再像旧的全局挂载方案那样压在所有窗口之上。 */}
                <WindowScrollbar
                    hostRef={windowRef}
                    light={tabBarTheme === WINDOW_TAB_BAR_THEME_WHITE}
                    revision={`${maximized ? 'max' : 'normal'}:${Math.round(size.width)}x${Math.round(size.height)}`}
                />
            </div>
            {menu && (
                <div
                    ref={menuRef}
                    className={styles.win11ContextMenu}
                    data-sky-icon-adaptive-root=""
                    style={{left: menu.left, top: menu.top}}
                >
                    <div
                        className={classNames(styles.win11MenuItem, {
                            [styles.win11MenuItemDisabled]: !maximized || disableMaximize
                        })}
                        onClick={maximized && !disableMaximize ? handleMenuRestore : undefined}
                    >
                        {skyT("还原(R)")}
                    </div>
                    <div
                        className={classNames(styles.win11MenuItem, {
                            [styles.win11MenuItemDisabled]: maximized
                        })}
                        onClick={maximized ? undefined : handleMenuMove}
                    >
                        {skyT("移动(M)")}
                    </div>
                    <div
                        className={classNames(styles.win11MenuItem, {
                            [styles.win11MenuItemDisabled]: maximized || disableResize
                        })}
                        onClick={!maximized && !disableResize ? handleMenuSize : undefined}
                    >
                        {skyT("大小(S)")}
                    </div>
                    {(showMinimizeMenuItem || showMaximizeMenuItem) && (
                        <div className={styles.win11MenuItemDivider} />
                    )}
                    {showMinimizeMenuItem && (
                        <div
                            className={styles.win11MenuItem}
                            onClick={handleMenuMinimize}
                        >
                            {skyT("最小化(N)")}
                        </div>
                    )}
                    {showMaximizeMenuItem && (
                        <div
                            className={classNames(styles.win11MenuItem, {
                                [styles.win11MenuItemDisabled]: maximized || disableMaximize
                            })}
                            onClick={!maximized && !disableMaximize ? handleMenuMaximize : undefined}
                        >
                            {skyT("最大化(X)")}
                        </div>
                    )}
                    <div className={styles.win11MenuItemDivider} />
                    <div className={styles.win11MenuItem} onClick={handleMenuClose}>
                        {skyT("关闭(C)")}
                    </div>
                </div>
            )}
        </div>
    );
};

Win11Window.propTypes = {
    title: PropTypes.node,
    onClose: PropTypes.func,
    children: PropTypes.node,
    icon: PropTypes.string,
    iconColor: PropTypes.bool,
    defaultWidth: PropTypes.number,
    defaultHeight: PropTypes.number,
    initialPlacement: PropTypes.oneOf(['center', 'bottom-left']),
    accent: PropTypes.string,
    uiTheme: PropTypes.string,
    disableMaximize: PropTypes.bool,
    disabledMaximizeMode: PropTypes.oneOf(['hide', 'disabled']),
    disableResize: PropTypes.bool,
    disableMinimize: PropTypes.bool,
    titlebarCenter: PropTypes.node,
    titlebarActions: PropTypes.node,
    windowId: PropTypes.string,
    appId: PropTypes.string,
    initialOffset: PropTypes.shape({
        x: PropTypes.number,
        y: PropTypes.number
    }),
    windowColor: PropTypes.string,
    neutralTitlebar: PropTypes.bool
};

Win11Window.defaultProps = {
    icon: twAdvancedIcon,
    iconColor: false,
    defaultWidth: 750,
    defaultHeight: 820,
    initialPlacement: 'center',
    disableMinimize: false,
    neutralTitlebar: false,
    // 默认按“弹窗口径”：Windows 下隐藏不可用的最大化按钮
    disabledMaximizeMode: 'hide'
};

const mapStateToProps = state => ({
    accent: state.scratchGui.theme.theme.accent,
    uiTheme: state.scratchGui.uiTheme
});

export default connect(mapStateToProps)(Win11Window);
