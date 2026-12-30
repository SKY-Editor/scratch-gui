# 平台边界（Web / Desktop）

一句话：**界面只有一份**（`scratch-gui/src`），壳有两套（浏览器 + Electron）。差异只允许出现在壳里。

## 共享界面能用的东西

- React 组件自己的 props（例如 `isScratchDesktop`、`showOpenFilePicker`）。
- `scratch-gui/src/platform/host.js` 提供的三个方法：
  - `isDesktop()` — 是否跑在 Electron 壳里
  - `getPlatform()` — `'desktop'` / `'web'`
  - `getDesktopBridge()` — 桌面桥，Web 端返回 `null`

共享界面**不允许**直接写 `window.EditorPreload` / `window.PromptsPreload`。守卫脚本会拦：

```bash
node desktop/scripts/check-platform-boundary.mjs
```

## 桌面壳必须提供给界面的桥（`window.EditorPreload`）

| 方法 | 用途 |
| --- | --- |
| `isInitiallyFullscreen()` | 启动时是否全屏 |
| `getInitialFile()` / `getFile(id)` / `openedFile(id)` / `closedFile()` | 文件生命周期 |
| `showOpenFilePicker()` / `showSaveFilePicker()` | 打开、另存为 |
| `setLocale(locale)` | **同步**返回 `{strings}`，界面拿它填 prompt 文案 |
| `setChanged(flag)` | 标题栏的"未保存"标记 |
| `openNewWindow()` / `openAddonSettings()` / `openPackager()` / `openDesktopSettings()` | 开窗口 |
| `getDesktopSettings()` | **同步**返回设置对象，供设置页「桌面」分组 |
| `setDesktopSetting(key, value)` | 改一项桌面设置并落盘 |
| `enumerateMediaDevices()` | 枚举麦克风/摄像头，供桌面设置页 |
| `openUserData()` | 打开用户数据目录 |
| `openCrashDumps()` | 打开崩溃转储目录 |
| `getAdvancedCustomizations()` | 主题/用户脚本注入 |
| `setIsFullScreen(flag)` | 同步全屏状态 |

## 桌面壳必须提供给界面的桥（`window.SkyWindowControls`）

无边框窗口（菜单栏充当窗口标题栏）使用，只有桌面壳注入：

| 方法 | 用途 |
| --- | --- |
| `minimize()` / `toggleMaximize()` / `close()` | 右上角窗口按钮 |
| `isMaximized()` / `isFullscreen()` | 初始状态 |
| `onMaximizedChange(cb)` / `onFullscreenChange(cb)` | 状态变化（图标切换、全屏时隐藏按钮） |

## 网页壳必须提供的全局

网页入口 `scratch-gui/src/playground/render-interface.jsx` 负责：云变量徽章、项目输入、精选作品、addons、service worker。这些只属于网页壳，不塞进桌面。

## 加新差异时的规矩

1. 差异**先**加在壳里（`desktop/src-main`、`desktop/src-preload`、`desktop/src-renderer-webpack`，或者网页入口）。
2. 界面要读差异时，只通过 `platform/host.js` 暴露的方法 / props。
3. 跑守卫脚本 + 两端各截一张图对比，再提交。
