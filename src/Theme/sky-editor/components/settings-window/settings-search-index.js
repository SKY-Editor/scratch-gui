import {t as skyT} from '../../lib/i18n.js';
// SKYEditor：设置项搜索索引（纯数据，不依赖 React / intl）。
// 搜索弹窗按这里的数据定位到设置窗口的 tab；同时提供中英文别名，
// 让「帧率」「深色」「快捷键」这类用户常用说法都能命中。
//
// 新增设置项时：在 SETTINGS_SEARCH_ENTRIES 里补一条（id / title / tab / path / keywords）。
// tab 必须与 settings-window.jsx 中的 activeTab id 一致。

const SETTINGS_SEARCH_ENTRIES = [
    {
        id: 'account',
        title: skyT('账号'),
        tab: 'account',
        path: '设置 / 账号',
        keywords: '登录 注册 退出 绑定 创客次元 个人资料 头像 密码 邮箱账号 account login sign in'
    },
    {
        id: 'about',
        title: skyT('关于'),
        tab: 'about',
        path: '设置 / 关于',
        keywords: '版本 版本号 编辑器版本 关于 SKYEditor TurboWarp GPL about version'
    },
    {
        id: 'general',
        title: skyT('General / 通用'),
        tab: 'advanced',
        path: '设置 / General',
        keywords: '通用 常规 基础 高级 性能 general advanced'
    },
    {
        id: 'desktop',
        title: skyT('桌面设置'),
        tab: 'desktop',
        path: '设置 / 桌面设置',
        keywords: '桌面 设置 更新检查 麦克风 摄像头 硬件加速 后台节流 CORS 拼写检查 全屏 Rich Presence 崩溃转储 desktop settings microphone camera hardware acceleration'
    },
    {
        id: 'framerate',
        title: skyT('帧率'),
        tab: 'advanced',
        path: '设置 / General / 帧率',
        keywords: '帧率 fps 30 60 自定义帧率 流畅度 framerate'
    },
    {
        id: 'high-quality-pen',
        title: skyT('高画质画笔'),
        tab: 'advanced',
        path: '设置 / General / 高画质画笔',
        keywords: '高画质 画笔 渲染 清晰度 pen high quality'
    },
    {
        id: 'interpolation',
        title: skyT('插值'),
        tab: 'advanced',
        path: '设置 / General / 插值',
        keywords: '插值 补帧 画面流畅 运动 interpolation'
    },
    {
        id: 'infinite-clones',
        title: skyT('无限克隆'),
        tab: 'advanced',
        path: '设置 / General / 无限克隆',
        keywords: '克隆 无限克隆 角色数量 clones infinite'
    },
    {
        id: 'remove-fencing',
        title: skyT('移除围栏'),
        tab: 'advanced',
        path: '设置 / General / 移除围栏',
        keywords: '围栏 边界 舞台边界 fencing'
    },
    {
        id: 'remove-limits',
        title: skyT('移除限制'),
        tab: 'advanced',
        path: '设置 / General / 移除限制',
        keywords: '限制 数值限制 坐标限制 limits'
    },
    {
        id: 'warp-timer',
        title: skyT('Warp 计时器'),
        tab: 'advanced',
        path: '设置 / General / Warp 计时器',
        keywords: 'warp 计时器 加速 执行时间 timer'
    },
    {
        id: 'compiler',
        title: skyT('编译器'),
        tab: 'advanced',
        path: '设置 / General / 编译器',
        keywords: '编译器 编译 加速运行 compiler'
    },
    {
        id: 'stage-size',
        title: skyT('舞台尺寸'),
        tab: 'advanced',
        path: '设置 / General / 舞台尺寸',
        keywords: '舞台 尺寸 宽 高 分辨率 stage size resolution'
    },
    {
        id: 'language',
        title: skyT('语言'),
        tab: 'language',
        path: '设置 / 语言',
        keywords: '语言 界面语言 中文 English language locale'
    },
    {
        id: 'keyboard',
        title: skyT('快捷键'),
        tab: 'keyboard',
        path: '设置 / 快捷键',
        keywords: '快捷键 键盘 热键 按键 快捷键列表 搜索快捷键 Alt+R Alt+D Ctrl+F Ctrl+S Ctrl+O keyboard shortcut hotkey'
    },
    {
        id: 'theme',
        title: skyT('主题'),
        tab: 'theme',
        path: '设置 / 主题',
        keywords: '主题 深色 浅色 暗色 夜间 配色 颜色 theme dark light'
    },
    {
        id: 'theme-menubar',
        title: skyT('编辑器菜单栏使用主题色'),
        tab: 'theme',
        path: '设置 / 主题 / 菜单栏主题色',
        keywords: '菜单栏 主题色 顶栏 颜色 menubar theme'
    },
    {
        id: 'theme-window-tabs',
        title: skyT('主题色窗口标签栏'),
        tab: 'theme',
        path: '设置 / 主题 / 窗口标签栏',
        keywords: '窗口 标签栏 主题色 titlebar tab bar theme'
    },
    {
        id: 'theme-block-colors',
        title: skyT('积木颜色'),
        tab: 'theme',
        path: '设置 / 主题 / 积木颜色',
        keywords: '积木 颜色 高对比度 深色积木 block colors contrast'
    },
    {
        id: 'layout',
        title: skyT('布局'),
        tab: 'layout',
        path: '设置 / 布局',
        keywords: '布局 界面 排列 layout'
    },
    {
        id: 'menubar-position',
        title: skyT('菜单栏位置'),
        tab: 'layout',
        path: '设置 / 布局 / 菜单栏位置',
        keywords: '菜单栏 位置 靠左 居中 menubar position'
    },
    {
        id: 'tab-layout',
        title: skyT('标签栏布局'),
        tab: 'layout',
        path: '设置 / 布局 / 标签栏布局',
        keywords: '标签栏 布局 横向 竖向 tabs layout'
    },
    {
        id: 'sprite-pane-style',
        title: skyT('角色区设置'),
        tab: 'layout',
        path: '设置 / 布局 / 角色区设置',
        keywords: '角色区 角色列表 角色面板 Scratch 原版 SKYEditor 版 sprite pane'
    },
    {
        id: 'startup-page',
        title: skyT('默认启动页'),
        tab: 'layout',
        path: '设置 / 布局 / 默认启动页',
        keywords: '启动页 首页 新项目 上次打开的项目 startup page'
    },
    {
        id: 'category-icon-style',
        title: skyT('积木栏分类图标'),
        tab: 'layout',
        path: '设置 / 布局 / 积木栏分类图标',
        keywords: '积木栏 分类 图标 分类图标 调色板 积木栏图标 圆形 新版 旧版 经典 block category icons palette'
    },
    {
        id: 'context-menu-style',
        title: skyT('右键菜单样式'),
        tab: 'layout',
        path: '设置 / 布局 / 右键菜单样式',
        keywords: '右键 菜单 样式 经典 SKYEditor context menu'
    },
    {
        id: 'window-buttons',
        title: skyT('窗口按钮样式'),
        tab: 'layout',
        path: '设置 / 布局 / 窗口按钮样式',
        keywords: '窗口 按钮 Windows Mac 关闭 最小化 window buttons'
    },
    {
        id: 'wallpaper',
        title: skyT('壁纸'),
        tab: 'wallpaper',
        path: '设置 / 壁纸',
        keywords: '壁纸 背景 图片 wallpaper background'
    },
    {
        id: 'font',
        title: skyT('字体'),
        tab: 'font',
        path: '设置 / 字体',
        keywords: '字体 字号 字形 font typeface'
    },
    {
        id: 'loading',
        title: skyT('加载动画'),
        tab: 'loading',
        path: '设置 / 加载动画',
        keywords: '加载 动画 启动 loading animation'
    },
    {
        id: 'sky-appearance',
        title: skyT('SKYEditor 外观'),
        tab: 'sky-appearance',
        path: '设置 / SKYEditor 外观',
        keywords: '外观 界面 皮肤 appearance'
    },
    {
        id: 'advanced-features',
        title: skyT('高级功能'),
        tab: 'advanced-features',
        path: '设置 / 高级功能',
        keywords: '高级功能 实验功能 tools advanced features'
    },
    {
        id: 'audio-editor-style',
        title: skyT('音频编辑器样式'),
        tab: 'advanced-features',
        path: '设置 / 高级功能 / 音频编辑器样式',
        keywords: '音频 声音 编辑器 样式 Scratch 原版 高级版本 audio editor'
    },
    {
        id: 'paint-engine',
        title: skyT('绘图引擎'),
        tab: 'advanced-features',
        path: '设置 / 高级功能 / 绘图引擎',
        keywords: '绘图 画笔 引擎 Paint Scratch 专业绘图 paint engine'
    },
    {
        id: 'cloud-server',
        title: skyT('云变量服务器'),
        tab: 'cloud-server',
        path: '设置 / 云变量服务器',
        keywords: '云变量 服务器 地址 显示名称 连通性 cloud server'
    }
];

const buildSettingsSearchIndex = () => SETTINGS_SEARCH_ENTRIES.map((entry, index) => ({
    id: `setting:${entry.id}`,
    kind: 'setting',
    types: ['setting'],
    title: entry.title,
    subtitle: entry.path,
    path: entry.path,
    tab: entry.tab,
    keywords: entry.keywords,
    thumbnail: null,
    sortOrder: index
}));

export {
    SETTINGS_SEARCH_ENTRIES,
    buildSettingsSearchIndex
};
