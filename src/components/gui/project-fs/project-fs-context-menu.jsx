// SKYEditor：项目资源虚拟文件系统（测试版）—— 节点右键菜单
// 职责：按节点类型给出可用动作（下载 / 展开折叠），并以右键坐标定位弹出。
// 视觉：复用 SKY 主题上下文菜单的观感（白底、1px 描边、圆角、轻阴影、
//       12px 字号、6px 12px 内边距、hover 为 8% 黑叠加），样式走 CSS Modules。
// 行为：Portal 到 body，脱离窗口层叠与 overflow 裁切；坐标按视口夹取，
//       保证菜单不会被屏幕边缘或窗口边界切掉；
//       点击空白处 / 任意滚动 / 窗口失焦 / Esc 均关闭。
/* eslint-disable react/jsx-no-bind */
import classNames from 'classnames';
import {
    Box,
    ChevronRight,
    ClipboardPaste,
    Copy,
    Download,
    Eye,
    FileCode,
    FolderOpen,
    Image,
    Images,
    Info,
    Pencil,
    RefreshCw,
    Scissors,
    Trash2
} from 'lucide-react';
import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';

import {getRenameInfo} from './project-fs-rename.js';
import {isResourceFile} from './project-fs-file-ops.js';
import styles from './project-fs.css';
import {t as skyT} from '../../../Theme/sky-editor/lib/i18n.js';

const GLYPH_SIZE = 14;
// 菜单与屏幕边缘的最小留白
const VIEWPORT_MARGIN = 4;

const glyphProps = {
    'size': GLYPH_SIZE,
    'strokeWidth': 1.9,
    'aria-hidden': true,
    'focusable': false
};

const nodePropType = PropTypes.shape({
    id: PropTypes.string.isRequired,
    name: PropTypes.string.isRequired,
    kind: PropTypes.oneOf(['folder', 'file', 'project']).isRequired,
    ext: PropTypes.string,
    thumbnail: PropTypes.string,
    size: PropTypes.number,
    project: PropTypes.shape({
        id: PropTypes.string,
        title: PropTypes.string
    }),
    payload: PropTypes.shape({
        type: PropTypes.string,
        fileName: PropTypes.string,
        assetId: PropTypes.string,
        targetId: PropTypes.string,
        assetType: PropTypes.string,
        assetIndex: PropTypes.number,
        modelIndex: PropTypes.number,
        targetIsStage: PropTypes.bool
    }),
    children: PropTypes.array
});

// 菜单动作与图标：action 直接交给窗口处理
const ACTION_DOWNLOAD = 'download';
const ACTION_DOWNLOAD_FOLDER = 'download-folder';
const ACTION_OPEN = 'open';
const ACTION_OPEN_IN_EDITOR = 'open-in-editor';
const ACTION_OPEN_IN_LEFT_WORKSPACE = 'open-in-left-workspace';
const ACTION_OPEN_IN_RIGHT_WORKSPACE = 'open-in-right-workspace';
const ACTION_EDIT_IMAGE = 'edit-image';
const ACTION_EDIT_MODEL = 'edit-model';
const ACTION_EDIT_CODE = 'edit-code';
const ACTION_VIEW_IMAGE = 'view-image';
const ACTION_GO_TO_COSTUME_LIST = 'go-to-costume-list';
const ACTION_GO_TO_BACKDROP_LIST = 'go-to-backdrop-list';
const ACTION_RENAME = 'rename';
const ACTION_COPY = 'copy';
const ACTION_CUT = 'cut';
const ACTION_PASTE = 'paste';
const ACTION_DELETE = 'delete';
const ACTION_PROPERTIES = 'properties';
const ACTION_REFRESH = 'refresh';

const ICON_DOWNLOAD = 'download';
const ICON_OPEN = 'open';
const ICON_IMAGE = 'image';
const ICON_EYE = 'eye';
const ICON_IMAGES = 'images';
const ICON_MODEL = 'model';
const ICON_CODE = 'code';
const ICON_RENAME = 'rename';
const ICON_COPY = 'copy';
const ICON_CUT = 'cut';
const ICON_PASTE = 'paste';
const ICON_DELETE = 'delete';
const ICON_INFO = 'info';
const ICON_REFRESH = 'refresh';

const IMAGE_EXTENSIONS = ['svg', 'png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp'];

const isEditableImage = node => (
    node &&
    node.kind === 'file' &&
    node.payload &&
    (node.payload.assetType === 'costume' || node.payload.assetType === 'texture') &&
    IMAGE_EXTENSIONS.indexOf((node.ext || '').toLowerCase()) !== -1
);

const isEditableModel = node => (
    node &&
    node.kind === 'file' &&
    node.payload &&
    node.payload.type === 'model'
);

// 角色造型文件（不含舞台背景）：右键菜单最顶部提供「打开」二级菜单。
const isSpriteCostumeFile = node => (
    node &&
    node.kind === 'file' &&
    node.payload &&
    node.payload.type === 'asset' &&
    node.payload.assetType === 'costume' &&
    !node.payload.targetIsStage
);

// 舞台背景文件：和角色造型一样提供最顶部「打开」二级菜单，只是第二项是「转到背景列表」。
const isStageBackdropFile = node => (
    node &&
    node.kind === 'file' &&
    node.payload &&
    node.payload.type === 'asset' &&
    node.payload.assetType === 'costume' &&
    !!node.payload.targetIsStage
);

// 可编辑代码的文件：
// - SVG 造型/背景：源码可直接写回造型；
// - 项目 .js：工程 JSON 文本，保存时重新加载工程。
// 其余图片（PNG 等）只有图片编辑，不显示代码入口。
const isEditableCode = node => {
    if (!node || node.kind !== 'file' || !node.payload) return false;
    const ext = (node.ext || '').toLowerCase();
    if (node.payload.type === 'project') return ext === 'js';
    return node.payload.type === 'asset' &&
        node.payload.assetType === 'costume' &&
        ext === 'svg';
};

const MenuGlyph = ({name}) => {
    if (name === ICON_OPEN) {
        return (
            <FolderOpen
                {...glyphProps}
                className={styles.menuIcon}
            />
        );
    }
    if (name === ICON_IMAGE) {
        return (
            <Image
                {...glyphProps}
                className={styles.menuIcon}
            />
        );
    }
    if (name === ICON_EYE) {
        return (
            <Eye
                {...glyphProps}
                className={styles.menuIcon}
            />
        );
    }
    if (name === ICON_IMAGES) {
        return (
            <Images
                {...glyphProps}
                className={styles.menuIcon}
            />
        );
    }
    if (name === ICON_MODEL) {
        return (
            <Box
                {...glyphProps}
                className={styles.menuIcon}
            />
        );
    }
    if (name === ICON_CODE) {
        return (
            <FileCode
                {...glyphProps}
                className={styles.menuIcon}
            />
        );
    }
    if (name === ICON_RENAME) {
        return (
            <Pencil
                {...glyphProps}
                className={styles.menuIcon}
            />
        );
    }
    if (name === ICON_COPY) {
        return (
            <Copy
                {...glyphProps}
                className={styles.menuIcon}
            />
        );
    }
    if (name === ICON_CUT) {
        return (
            <Scissors
                {...glyphProps}
                className={styles.menuIcon}
            />
        );
    }
    if (name === ICON_PASTE) {
        return (
            <ClipboardPaste
                {...glyphProps}
                className={styles.menuIcon}
            />
        );
    }
    if (name === ICON_DELETE) {
        return (
            <Trash2
                {...glyphProps}
                className={styles.menuIcon}
            />
        );
    }
    if (name === ICON_INFO) {
        return (
            <Info
                {...glyphProps}
                className={styles.menuIcon}
            />
        );
    }
    if (name === ICON_REFRESH) {
        return (
            <RefreshCw
                {...glyphProps}
                className={styles.menuIcon}
            />
        );
    }
    return (
        <Download
            {...glyphProps}
            className={styles.menuIcon}
        />
    );
};

MenuGlyph.propTypes = {
    name: PropTypes.string
};

MenuGlyph.defaultProps = {
    name: ICON_DOWNLOAD
};

// 按节点类型生成菜单项：
// - 空白处             → 粘贴（同类型目录才可用）+ 刷新 + 属性
// - SVG 造型/背景      → 编辑图片（进入 Paint）+ 编辑代码（SVG 源码）+ 复制/剪切/删除 + 下载 + 属性
// - 其他图片（造型/背景）→ 编辑图片 + 复制/剪切/删除 + 下载 + 属性
// - 声音（asset）      → 复制/剪切/删除 + 下载 + 属性
// - 项目节点（project） → 在编辑器中打开 + 重命名（当前项目）+ 属性
// - 项目 .js（project） → 编辑代码（工程 JSON）+ 下载工程 JSON + 属性
// - 角色 .sprite3       → 打开 + 下载文件夹 + 下载打包后的 .sprite3 + 属性
// - 普通目录            → 打开 + 粘贴（同类型才可用）+ 下载文件夹 + 属性
const buildMenuItems = ({node, activeProjectId, canPasteHere}) => {
    if (!node) {
        return [
            {
                key: 'paste',
                label: skyT("粘贴"),
                icon: ICON_PASTE,
                action: ACTION_PASTE,
                disabled: !canPasteHere
            },
            {key: 'separator-blank-a', separator: true},
            {
                key: 'refresh',
                label: skyT("刷新"),
                icon: ICON_REFRESH,
                action: ACTION_REFRESH
            },
            {
                key: 'properties',
                label: skyT("属性"),
                icon: ICON_INFO,
                action: ACTION_PROPERTIES
            }
        ];
    }

    const items = [];
    const payload = node.payload;
    const isFolderLike = node.kind === 'folder';
    const isSprite = !!payload && payload.type === 'sprite3';
    const isStageNode = !!payload && payload.type === 'stage';
    const canOpenInPane = !!payload && !!payload.targetId && (isSprite || isStageNode);

    // 角色造型 / 舞台背景文件：最顶部「打开」二级菜单。
    // 造型为「查看图片 / 转到造型列表」，背景为「查看图片 / 转到背景列表」。
    const isBackdropFile = isStageBackdropFile(node);
    if (isSpriteCostumeFile(node) || isBackdropFile) {
        const canViewImage = IMAGE_EXTENSIONS.indexOf((node.ext || '').toLowerCase()) !== -1;
        items.push({
            key: 'open-submenu',
            label: skyT("打开"),
            icon: ICON_OPEN,
            submenu: [
                {
                    key: 'view-image',
                    label: skyT("查看图片"),
                    icon: ICON_EYE,
                    action: ACTION_VIEW_IMAGE,
                    disabled: !canViewImage
                },
                isBackdropFile ? {
                    key: 'go-to-backdrop-list',
                    label: skyT("转到背景列表"),
                    icon: ICON_IMAGES,
                    action: ACTION_GO_TO_BACKDROP_LIST
                } : {
                    key: 'go-to-costume-list',
                    label: skyT("转到造型列表"),
                    icon: ICON_IMAGES,
                    action: ACTION_GO_TO_COSTUME_LIST
                }
            ]
        });
    }

    // 项目节点（左侧树 / 工作区项目卡）：双击只展开折叠，
    // 真正切到该项目统一走这里。
    if (node.kind === 'project' && node.project) {
        items.push({
            key: 'open-in-editor',
            label: skyT("在编辑器中打开"),
            icon: ICON_OPEN,
            action: ACTION_OPEN_IN_EDITOR
        });
    }

    if (isFolderLike) {
        items.push({
            key: 'open',
            label: skyT("打开"),
            icon: ICON_OPEN,
            action: ACTION_OPEN
        });
    }

    if (canOpenInPane) {
        items.push({
            key: 'open-in-left-workspace',
            label: skyT("在左侧积木区打开"),
            icon: ICON_OPEN,
            action: ACTION_OPEN_IN_LEFT_WORKSPACE
        });
        items.push({
            key: 'open-in-right-workspace',
            label: skyT("在右侧积木区打开"),
            icon: ICON_OPEN,
            action: ACTION_OPEN_IN_RIGHT_WORKSPACE
        });
    }

    const renameInfo = getRenameInfo(node);
    const canRenameProject = !renameInfo || renameInfo.kind !== 'project' ||
        (node.project && node.project.id === activeProjectId);
    if (renameInfo && canRenameProject) {
        items.push({
            key: 'rename',
            label: renameInfo.title,
            icon: ICON_RENAME,
            action: ACTION_RENAME
        });
    }
    if (isEditableImage(node)) {
        items.push({
            key: 'edit-image',
            label: skyT("编辑图片"),
            icon: ICON_IMAGE,
            action: ACTION_EDIT_IMAGE
        });
    }
    if (isEditableModel(node)) {
        items.push({
            key: 'edit-model',
            label: skyT("编辑模型"),
            icon: ICON_MODEL,
            action: ACTION_EDIT_MODEL
        });
    }
    if (isEditableCode(node)) {
        items.push({
            key: 'edit-code',
            label: skyT("编辑代码"),
            icon: ICON_CODE,
            action: ACTION_EDIT_CODE
        });
    }

    // 文件操作：只对真实资源文件开放，工程 .js 与目录不参与
    if (isResourceFile(node)) {
        if (items.length > 0) items.push({key: 'separator-file-ops', separator: true});
        items.push({
            key: 'copy',
            label: skyT("复制"),
            icon: ICON_COPY,
            action: ACTION_COPY
        });
        items.push({
            key: 'cut',
            label: skyT("剪切"),
            icon: ICON_CUT,
            action: ACTION_CUT
        });
        if (canPasteHere) {
            items.push({
                key: 'paste',
                label: skyT("粘贴"),
                icon: ICON_PASTE,
                action: ACTION_PASTE
            });
        }
        items.push({
            key: 'delete',
            label: skyT("删除"),
            icon: ICON_DELETE,
            action: ACTION_DELETE,
            danger: true
        });
    } else if (isFolderLike && canPasteHere) {
        items.push({key: 'separator-paste', separator: true});
        items.push({
            key: 'paste',
            label: skyT("粘贴"),
            icon: ICON_PASTE,
            action: ACTION_PASTE
        });
    }

    if (payload && (payload.type === 'asset' || payload.type === 'model' ||
        payload.type === 'project' || isSprite)) {
        if (items.length > 0) items.push({key: 'separator-edit', separator: true});
        items.push({
            key: 'download',
            label: payload.type === 'project' ?
                skyT("下载项目 JSON") :
                (isSprite ? skyT("下载 .sprite3") : skyT("下载")),
            icon: ICON_DOWNLOAD,
            action: ACTION_DOWNLOAD
        });
    }

    if (isFolderLike) {
        items.push({
            key: 'download-folder',
            label: skyT("下载文件夹"),
            icon: ICON_DOWNLOAD,
            action: ACTION_DOWNLOAD_FOLDER
        });
    }

    items.push({key: 'separator-props', separator: true});
    items.push({
        key: 'properties',
        label: skyT("属性"),
        icon: ICON_INFO,
        action: ACTION_PROPERTIES
    });

    return items;
};

const ContextMenu = ({node, x, y, activeProjectId, canPasteHere, onClose, onAction}) => {
    const menuRef = useRef(null);
    const submenuRef = useRef(null);
    const submenuAnchorRef = useRef(null);
    const [position, setPosition] = useState({left: x, top: y});
    const [openSubmenuKey, setOpenSubmenuKey] = useState(null);
    const [submenuPlacement, setSubmenuPlacement] = useState({side: 'right', offsetY: 0});
    const items = buildMenuItems({node, activeProjectId, canPasteHere});

    // 测量真实尺寸后夹取到视口内：右/下越界时整体回收，保证菜单完整可见
    useLayoutEffect(() => {
        const element = menuRef.current;
        if (!element || typeof window === 'undefined') return;
        const rect = element.getBoundingClientRect();
        const maxLeft = window.innerWidth - rect.width - VIEWPORT_MARGIN;
        const maxTop = window.innerHeight - rect.height - VIEWPORT_MARGIN;
        setPosition({
            left: Math.max(VIEWPORT_MARGIN, Math.min(x, maxLeft)),
            top: Math.max(VIEWPORT_MARGIN, Math.min(y, maxTop))
        });
    }, [x, y]);

    // 二级菜单展开后测量尺寸：右侧放不下就翻到左侧，底部放不下就上移，
    // 保证「查看图片 / 转到造型列表 / 转到背景列表」始终完整可见。
    useLayoutEffect(() => {
        if (!openSubmenuKey) return;
        const panel = submenuRef.current;
        const anchor = submenuAnchorRef.current;
        if (!panel || !anchor || typeof window === 'undefined') return;
        const anchorRect = anchor.getBoundingClientRect();
        const width = panel.offsetWidth;
        const height = panel.offsetHeight;
        const rightStart = anchorRect.right + 6;
        const side = rightStart + width <= window.innerWidth - VIEWPORT_MARGIN ? 'right' : 'left';
        const baseTop = anchorRect.top - 6;
        let top = baseTop;
        if (top + height > window.innerHeight - VIEWPORT_MARGIN) {
            top = window.innerHeight - VIEWPORT_MARGIN - height;
        }
        if (top < VIEWPORT_MARGIN) top = VIEWPORT_MARGIN;
        const offsetY = Math.round(top - baseTop);
        if (submenuPlacement.side !== side || submenuPlacement.offsetY !== offsetY) {
            setSubmenuPlacement({side, offsetY});
        }
    }, [openSubmenuKey, submenuPlacement]);

    // 关闭时机：点击/右键菜单外、任意滚动（含树容器滚动）、窗口失焦、Esc、尺寸变化
    useEffect(() => {
        // 与窗口一致：effect 不能返回 null（会被当成空清理函数，卸载时崩编辑器）
        if (typeof document === 'undefined') return;

        const handlePointerDown = event => {
            const element = menuRef.current;
            if (element && element.contains(event.target)) return;
            onClose();
        };
        const handleScroll = () => onClose();
        const handleKeyDown = event => {
            if (event.key !== 'Escape') return;
            // 菜单独占 Esc：阻止事件继续传播到窗口层，
            // 否则 Win11Window 的 document 冒泡监听会连带关闭整个文件树窗口。
            event.preventDefault();
            event.stopPropagation();
            if (typeof event.stopImmediatePropagation === 'function') {
                event.stopImmediatePropagation();
            }
            onClose();
        };
        const handleBlur = () => onClose();

        document.addEventListener('mousedown', handlePointerDown, true);
        document.addEventListener('contextmenu', handlePointerDown, true);
        document.addEventListener('scroll', handleScroll, true);
        document.addEventListener('keydown', handleKeyDown, true);
        window.addEventListener('blur', handleBlur);
        window.addEventListener('resize', handleBlur);

        return () => {
            document.removeEventListener('mousedown', handlePointerDown, true);
            document.removeEventListener('contextmenu', handlePointerDown, true);
            document.removeEventListener('scroll', handleScroll, true);
            document.removeEventListener('keydown', handleKeyDown, true);
            window.removeEventListener('blur', handleBlur);
            window.removeEventListener('resize', handleBlur);
        };
    }, [onClose]);

    const handleItemClick = useCallback(item => {
        if (item.disabled || item.separator) return;
        onAction(item.action);
    }, [onAction]);

    const handleSubmenuClick = useCallback((event, item) => {
        if (item.disabled || item.separator) return;
        event.stopPropagation();
        onAction(item.action);
    }, [onAction]);

    const handleSubmenuKeyDown = useCallback((event, key) => {
        if (event.key !== 'ArrowRight' && event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        setOpenSubmenuKey(key);
    }, []);

    if (items.length === 0) return null;

    const menuNode = (
        <div
            className={styles.menuLayer}
            style={{left: `${position.left}px`, top: `${position.top}px`}}
        >
            <div
                className={styles.contextMenu}
                ref={menuRef}
                role="menu"
            >
                {items.map(item => {
                    if (item.separator) {
                        return (
                            <div
                                key={item.key}
                                className={styles.menuSeparator}
                                role="separator"
                            />
                        );
                    }
                    if (item.submenu) {
                        const isOpen = openSubmenuKey === item.key;
                        return (
                            <div
                                key={item.key}
                                className={styles.menuItemWrapper}
                                onMouseEnter={() => setOpenSubmenuKey(item.key)}
                                onMouseLeave={() => setOpenSubmenuKey(prev => (
                                    prev === item.key ? null : prev
                                ))}
                            >
                                <div
                                    ref={submenuAnchorRef}
                                    className={classNames(
                                        styles.menuItem,
                                        isOpen && styles.menuItemOpen,
                                        item.disabled && styles.menuItemDisabled
                                    )}
                                    role="menuitem"
                                    tabIndex={-1}
                                    aria-haspopup="menu"
                                    aria-expanded={isOpen ? 'true' : 'false'}
                                    aria-disabled={item.disabled ? 'true' : 'false'}
                                    onClick={() => {
                                        if (item.disabled) return;
                                        setOpenSubmenuKey(item.key);
                                    }}
                                    onKeyDown={event => handleSubmenuKeyDown(event, item.key)}
                                >
                                    <MenuGlyph name={item.icon} />
                                    <span className={styles.menuLabel}>{item.label}</span>
                                    <ChevronRight
                                        {...glyphProps}
                                        className={styles.menuArrow}
                                    />
                                </div>
                                {isOpen ? (
                                    <div
                                        className={classNames(
                                            styles.submenuHost,
                                            submenuPlacement.side === 'left' ?
                                                styles.submenuHostLeft :
                                                styles.submenuHostRight
                                        )}
                                    >
                                        <div
                                            ref={submenuRef}
                                            className={classNames(
                                                styles.contextMenu,
                                                styles.submenuMenu
                                            )}
                                            role="menu"
                                            style={{
                                                transform: `translateY(${submenuPlacement.offsetY}px)`
                                            }}
                                        >
                                            {item.submenu.map(subItem => (
                                                <div
                                                    key={subItem.key}
                                                    className={classNames(
                                                        styles.menuItem,
                                                        subItem.danger && styles.menuItemDanger,
                                                        subItem.disabled && styles.menuItemDisabled
                                                    )}
                                                    role="menuitem"
                                                    tabIndex={-1}
                                                    aria-disabled={subItem.disabled ? 'true' : 'false'}
                                                    onClick={event => handleSubmenuClick(event, subItem)}
                                                >
                                                    <MenuGlyph name={subItem.icon} />
                                                    <span className={styles.menuLabel}>{subItem.label}</span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                ) : null}
                            </div>
                        );
                    }
                    return (
                        <div
                            key={item.key}
                            className={classNames(
                                styles.menuItem,
                                item.danger && styles.menuItemDanger,
                                item.disabled && styles.menuItemDisabled
                            )}
                            role="menuitem"
                            tabIndex={-1}
                            aria-disabled={item.disabled ? 'true' : 'false'}
                            onClick={() => handleItemClick(item)}
                        >
                            <MenuGlyph name={item.icon} />
                            <span className={styles.menuLabel}>{item.label}</span>
                        </div>
                    );
                })}
            </div>
        </div>
    );

    if (typeof document === 'undefined') return menuNode;

    return createPortal(menuNode, document.body);
};

ContextMenu.propTypes = {
    // node 为 null 表示右键在内容区空白处：菜单变成「当前文件夹」的菜单
    node: nodePropType,
    x: PropTypes.number.isRequired,
    y: PropTypes.number.isRequired,
    activeProjectId: PropTypes.string,
    canPasteHere: PropTypes.bool,
    onClose: PropTypes.func.isRequired,
    onAction: PropTypes.func.isRequired
};

ContextMenu.defaultProps = {
    node: null,
    activeProjectId: null,
    canPasteHere: false
};

export {
    ACTION_COPY,
    ACTION_CUT,
    ACTION_DELETE,
    ACTION_DOWNLOAD,
    ACTION_DOWNLOAD_FOLDER,
    ACTION_EDIT_CODE,
    ACTION_EDIT_IMAGE,
    ACTION_GO_TO_BACKDROP_LIST,
    ACTION_GO_TO_COSTUME_LIST,
    ACTION_OPEN,
    ACTION_OPEN_IN_EDITOR,
    ACTION_OPEN_IN_LEFT_WORKSPACE,
    ACTION_OPEN_IN_RIGHT_WORKSPACE,
    ACTION_PASTE,
    ACTION_PROPERTIES,
    ACTION_REFRESH,
    ACTION_RENAME,
    ACTION_VIEW_IMAGE
};

export default ContextMenu;
