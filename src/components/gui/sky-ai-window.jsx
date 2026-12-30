import PropTypes from 'prop-types';
import {connect} from 'react-redux';
import React, {useEffect, useRef, useState} from 'react';

// 主题感知窗口：SKYEditor 主题 → Win11 窗口外壳；TurboWarp 主题 → 官方 Modal 弹窗。
// SKY 新增功能在官方主题下必须以官方形态出现，故一律走 ThemedWindow，禁止直接用 Win11Window。
import ThemedWindow from '../tw-themed-window/themed-window.jsx';
import {buildProjectFileTree} from './project-fs/project-fs-tree.js';
import {createSkyEditorApi} from '../../lib/sky-editor-api.js';
import {accounts} from '../../../../skyeditor-account/src/index.js';

import skyAiIcon from './icon--sky-ai.svg';

// skyeditor-agent UMD 脚本路径：经 scratch-gui 静态目录（static/ 由 server.js 托管）
const AGENT_SCRIPT_URL = '/static/skyeditor-agent.js';
// 默认尺寸交给统一窗口壳（ThemedWindow）管理，与 Packager / 设置窗口同源。
// 数值取参考图（2560×1440 物理像素、DPR 1.25 → 2048×1152 CSS 视口）实测换算：
//   窗口外框 1426×878 物理 px → 1141×702 CSS px。
// 这里必须使用绝对像素，不能按当前视口比例计算；否则全屏与非全屏打开
// SKY Agent 会得到两套不同尺寸。
const AGENT_DEFAULT_WIDTH = 1141;
const AGENT_DEFAULT_HEIGHT = 702;

// R8：Agent 运行时跨窗口生命周期保留。关闭 Agent 窗口只卸载 UI，不销毁 kernel/stack/通道，
// 正在进行的思考、模型请求与工具循环继续在后台运行；再次打开窗口时重新挂载 UI 到同一运行时。
let persistentAgent = null;
// Agent 账号授权：Agent 侧把同意记录写在本机 localStorage，桥接层取凭证前二次校验，
// 未获授权时绝不把创客次元 token 暴露给 Agent。
const AGENT_ACCOUNT_GRANT_KEY = 'sky-agent-account-grant-v1';

const normalizeAgentAccountProfile = profile => {
    if (!profile || typeof profile !== 'object') return null;
    const id = profile.id != null ? String(profile.id) : '';
    const username = typeof profile.username === 'string' ? profile.username : '';
    const nickname = typeof profile.nickname === 'string' ? profile.nickname : '';
    const avatar = typeof profile.avatar === 'string' ? profile.avatar : '';
    if (!id && !username && !nickname) return null;
    return {
        id,
        username,
        nickname,
        name: (nickname || username || '').trim(),
        avatar
    };
};

const readAgentAccountGrant = () => {
    try {
        const raw = window.localStorage.getItem(AGENT_ACCOUNT_GRANT_KEY);
        if (!raw) return null;
        const data = JSON.parse(raw);
        if (!data || data.version !== 1 || !data.accountKey) return null;
        return data;
    } catch (e) {
        return null;
    }
};

const createSkyAgentAccountBridge = () => ({
    providerId: 'ctspace',
    providerName: '创客次元',
    getSnapshot() {
        const loggedIn = accounts.isLoggedIn('ctspace');
        const profile = loggedIn ? normalizeAgentAccountProfile(accounts.getProfile('ctspace')) : null;
        return {loggedIn: Boolean(loggedIn && profile), profile};
    },
    subscribe(listener) {
        return accounts.subscribe(() => {
            try {
                listener();
            } catch (e) {
                // 忽略单个监听器异常
            }
        });
    },
    openLogin() {
        return accounts.openLogin('ctspace', {mode: 'login'});
    },
    getCredential() {
        const loggedIn = accounts.isLoggedIn('ctspace');
        const profile = loggedIn ? normalizeAgentAccountProfile(accounts.getProfile('ctspace')) : null;
        const accountKey = profile ? String(profile.id || profile.username || '').trim() : '';
        const grant = readAgentAccountGrant();
        if (!accountKey || !grant || grant.accountKey !== accountKey) return null;
        const credential = accounts.getCredential('ctspace');
        return credential ? {...credential} : null;
    },
    logout() {
        return accounts.logout('ctspace');
    }
});

let skyAgentAccountBridge = null;
const getSkyAgentAccountBridge = () => {
    if (!skyAgentAccountBridge) skyAgentAccountBridge = createSkyAgentAccountBridge();
    return skyAgentAccountBridge;
};

// 宿主实时上下文：持久化运行时里的 host / editor API 通过它取最新 vm、标题、状态与回调，
// 避免窗口重开后闭包引用到上一次挂载的旧 ref。
const agentLive = {
    vm: null,
    dispatch: null,
    getState: () => ({}),
    getProjectTitle: () => '',
    getWorkspaceTree: () => null,
    reveal: () => false
};

// 加载态/失败提示文案：跟随编辑器语言（agent 内容区由 agent 自身 i18n 负责）
const BOOT_TEXT = {
    'zh-cn': {
        starting: 'SKY Agent 正在启动…',
        noApi: 'skyeditor-agent 加载失败：未找到 window.SkyEditorAgent',
        bridgeFail: 'EditorBridge 初始化失败：',
        mountFail: 'SkyEditorAgent.mount 失败：',
        scriptFail: 'skyeditor-agent 脚本加载失败：/static/skyeditor-agent.js'
    },
    en: {
        starting: 'Starting SKY Agent…',
        noApi: 'skyeditor-agent failed to load: window.SkyEditorAgent not found',
        bridgeFail: 'Failed to initialize EditorBridge: ',
        mountFail: 'SkyEditorAgent.mount failed: ',
        scriptFail: 'Failed to load skyeditor-agent script: /static/skyeditor-agent.js'
    },
    'zh-tw': {
        starting: 'SKY Agent 正在啟動…',
        noApi: 'skyeditor-agent 載入失敗：找不到 window.SkyEditorAgent',
        bridgeFail: 'EditorBridge 初始化失敗：',
        mountFail: 'SkyEditorAgent.mount 失敗：',
        scriptFail: 'skyeditor-agent 指令碼載入失敗：/static/skyeditor-agent.js'
    },
    ja: {
        starting: 'SKY Agent を起動しています…',
        noApi: 'skyeditor-agent の読み込みに失敗しました：window.SkyEditorAgent が見つかりません',
        bridgeFail: 'EditorBridge の初期化に失敗しました：',
        mountFail: 'SkyEditorAgent.mount に失敗しました：',
        scriptFail: 'skyeditor-agent スクリプトの読み込みに失敗しました：/static/skyeditor-agent.js'
    },
    ko: {
        starting: 'SKY Agent 시작 중…',
        noApi: 'skyeditor-agent 로드 실패: window.SkyEditorAgent를 찾을 수 없습니다',
        bridgeFail: 'EditorBridge 초기화 실패: ',
        mountFail: 'SkyEditorAgent.mount 실패: ',
        scriptFail: 'skyeditor-agent 스크립트 로드 실패: /static/skyeditor-agent.js'
    },
    ru: {
        starting: 'SKY Agent запускается…',
        noApi: 'Не удалось загрузить skyeditor-agent: window.SkyEditorAgent не найден',
        bridgeFail: 'Не удалось инициализировать EditorBridge: ',
        mountFail: 'Ошибка SkyEditorAgent.mount: ',
        scriptFail: 'Не удалось загрузить скрипт skyeditor-agent: /static/skyeditor-agent.js'
    }
};

const resolveBootText = locale => {
    const lower = String(locale || '').toLowerCase();
    if (lower === 'zh' || lower.startsWith('zh-hans') || lower === 'zh-cn') return BOOT_TEXT['zh-cn'];
    if (lower.startsWith('zh')) return BOOT_TEXT['zh-tw'];
    if (lower.startsWith('ja')) return BOOT_TEXT.ja;
    if (lower.startsWith('ko')) return BOOT_TEXT.ko;
    if (lower.startsWith('ru')) return BOOT_TEXT.ru;
    if (lower.startsWith('en')) return BOOT_TEXT.en;
    return BOOT_TEXT.en;
};

// 内容容器：外壳负责标题栏/三按钮/拖拽/缩放，这里只负责把 agent 根节点撑满
const CONTENT_STYLE = {
    display: 'flex',
    flexDirection: 'column',
    flex: '1 1 auto',
    minHeight: 0,
    height: '100%',
    position: 'relative'
};

// agent 挂载宿主节点：createRoot 独占此节点，窗口打开期间的加载动画由 React 兄弟节点渲染，
// 两者互不干扰（避免 createRoot 清空 React 子节点后卸载期 removeChild 报错）。
const MOUNT_STYLE = {
    flex: '1 1 auto',
    minWidth: 0,
    minHeight: 0,
    display: 'flex',
    flexDirection: 'column',
    position: 'relative'
};

// 窗口打开加载态：与 agent 内部加载动画同一套视觉（品牌折面标 + 三点弱脉冲，纯色、圆润、
// 无渐变 / 无玻璃拟态 / 无弹跳；缓动 cubic-bezier(.2,.8,.2,1) 与 agent 的 --sea-ease 同值）。
// 样式用内联 <style> 注入：宿主页面此时尚未加载 agent 的 ai-window.css，不能依赖其类名。
const BOOT_CSS = `
.sky-agent-boot {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  user-select: none;
  --sky-agent-dot-idle: 0.32;
  animation: sky-agent-boot-in 160ms cubic-bezier(.2,.8,.2,1) both;
}
.sky-agent-boot-body {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  color: #3b86e0;
}
.sky-agent-boot-mark svg {
  display: block;
  width: 20px;
  height: 20px;
}
.sky-agent-boot-dots {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.sky-agent-boot-dots i {
  display: block;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: currentColor;
  opacity: var(--sky-agent-dot-idle);
  animation: sky-agent-boot-pulse 1080ms cubic-bezier(.2,.8,.2,1) infinite;
}
.sky-agent-boot-dots i:nth-child(2) { animation-delay: 150ms; }
.sky-agent-boot-dots i:nth-child(3) { animation-delay: 300ms; }
.sky-agent-boot-label {
  font-size: 12.5px;
  line-height: 1.2;
  letter-spacing: 0.2px;
  color: #44423f;
}
.sky-agent-boot-error {
  font-size: 12.5px;
  color: #b3261e;
  padding: 0 24px;
  text-align: center;
}
@keyframes sky-agent-boot-pulse {
  0%, 100% { opacity: var(--sky-agent-dot-idle); }
  45% { opacity: 1; }
}
@keyframes sky-agent-boot-in {
  from { opacity: 0; }
  to { opacity: 1; }
}
html[data-ui-dark="true"] .sky-agent-boot { --sky-agent-dot-idle: 0.72; }
html[data-ui-dark="true"] .sky-agent-boot-body { color: #7ab4fc; }
html[data-ui-dark="true"] .sky-agent-boot-label { color: #cfcfcf; }
html[data-ui-dark="true"] .sky-agent-boot-error { color: #f2b8b5; }
@media (prefers-reduced-motion: reduce) {
  .sky-agent-boot { animation: none !important; }
  .sky-agent-boot-dots i { animation: none !important; opacity: 0.72; }
}
`;

// 加载中的品牌标记：与 agent 侧 SeaLoader 的折面标同一路径，保证窗口打开 → 内容接管视觉连续
const BOOT_MARK = (
    <span className="sky-agent-boot-mark" aria-hidden="true">
        <svg
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.4"
            viewBox="0 0 16 16"
        >
            <path d="M8 1.9 13.6 5v6L8 14.1 2.4 11V5z" />
            <path d="M8 8v6.1M8 8 13.6 5M8 8 2.4 5" />
        </svg>
    </span>
);

// SKY Agent 窗口：外壳统一走 ThemedWindow（与 Packager / 设置窗口同款），
// 标题栏、最小化/最大化/关闭三按钮、拖拽、缩放、Esc 关窗、焦点置顶
// 全部由外壳提供；agent 端以 chrome:false 只渲染内容区。
const SkyAiWindow = ({onClose, vm, locale, projectTitle, onReveal, dispatch, editorState}) => {
    const bootText = resolveBootText(locale);
    const contentRef = useRef(null);
    // agent 独占挂载节点（createRoot 目标）
    const mountRef = useRef(null);

  // 滚动收口：agent 自己的容器已是唯一滚动容器（.sea-window 内部滚动），
  // 宿主 Win11Window 的 body 层不该再滚 —— 否则窗口右侧会同时出现「宿主自绘条 + 内容条」。
  // 这里给最近的窗口 body 打上 sea-win-body-fit（CSS 里同时有 :has 兜底），卸载时还原。
  useEffect(() => {
    const host = mountRef.current;
    if (!host || typeof host.closest !== 'function') {
      return undefined;
    }
    const bodyEl = host.closest('[class*="win11-body"]');
    if (!bodyEl) {
      return undefined;
    }
    bodyEl.classList.add('sea-win-body-fit');
    return () => {
      bodyEl.classList.remove('sea-win-body-fit');
    };
  }, []);
    // 打开期加载态：loading（脚本/启动中）→ done（agent 已接管，animation 卸载）｜error（失败文案）
    const [boot, setBoot] = useState({state: 'loading', text: bootText.starting});
    const vmRef = useRef(vm);
    vmRef.current = vm;
    // 项目标题变化的频率低，但 effect 只跑一次；用 ref 让 host 每次取到最新标题。
    const projectTitleRef = useRef(projectTitle);
    projectTitleRef.current = projectTitle;
    // R5：file.reveal 的宿主桥（文件管理器定位）。同样用 ref，避免 effect 重跑重建整条 v3 栈。
    const onRevealRef = useRef(onReveal);
    onRevealRef.current = onReveal;
    // 编辑器 API 注册表读取当前设置值用的状态快照；每次渲染更新 ref，避免重跑挂载 effect。
    const editorStateRef = useRef(editorState);
    editorStateRef.current = editorState || {};
    // 同步到模块级实时上下文（持久化运行时的 host / editor API 每次调用都读这里）
    agentLive.vm = vmRef.current;
    agentLive.dispatch = dispatch;
    agentLive.getState = () => editorStateRef.current;
    agentLive.getProjectTitle = () => projectTitleRef.current;
    agentLive.getWorkspaceTree = () => buildProjectFileTree(vmRef.current, projectTitleRef.current);
    agentLive.reveal = node => {
        const reveal = onRevealRef.current;
        if (typeof reveal !== 'function' || !node || !node.id) return false;
        reveal(node.id);
        return {nodeId: node.id};
    };
    // 窗口壳只在挂载时读取一次 defaultWidth/defaultHeight；固定值保证
    // 全屏与非全屏下打开 SKY Agent 的窗口尺寸完全一致。
    const defaultSize = {width: AGENT_DEFAULT_WIDTH, height: AGENT_DEFAULT_HEIGHT};

useEffect(() => {
        const host = mountRef.current;

        let disposed = false;
        let agentInstance = null;

        // 失败/异常统一走加载态文案（不再直接改 DOM，避免与 createRoot 抢同一节点）
        const showMessage = text => {
            if (!disposed) setBoot({state: 'error', text});
        };

        const startAgent = api => {
            if (disposed) return;
            if (!api || typeof api.mount !== 'function') {
                showMessage(bootText.noApi);
                return;
            }
            let bridge;
            try {
                // bridge 为真实 EditorBridge 实例，包装 scratch-vm（来自 redux
                // state.scratchGui.vm），向 SKY Agent 提供项目读取 / 舞台快照能力。
                const EditorBridge = api.EditorBridge;
                if (typeof EditorBridge === 'function') {
                    bridge = new EditorBridge(agentLive.vm);
                } else {
                    bridge = {vm: agentLive.vm};
                }
            } catch (e) {
                showMessage(`${bootText.bridgeFail}${e.message}`);
                return;
            }
            if (!persistentAgent) {
                try {
                    // Agent v3（R0）：把真实 vm 适配成 Host，先跑通只读能力。
                    // R8：运行时常驻页面生命周期，关闭窗口只卸载 UI，不销毁运行时。
                    if (typeof api.createKernel === 'function' && typeof api.createEditorHost === 'function') {
                        const editorApi = createSkyEditorApi({
                            vm: agentLive.vm,
                            dispatch: agentLive.dispatch,
                            getState: agentLive.getState
                        });
                        const kernelHost = api.createEditorHost({
                            vm: agentLive.vm,
                            getProjectTitle: agentLive.getProjectTitle,
                            getWorkspaceTree: agentLive.getWorkspaceTree,
                            // R5：file.reveal → 打开文件管理器并选中节点（gui.jsx 的 handleSkySearchOpenFile）
                            onReveal: node => agentLive.reveal(node),
                            // 功能卡片 / editor.* 能力：编辑器设置、功能入口与设置窗口定位
                            editor: editorApi
                        });
                        const kernelInstance = api.createKernel({host: kernelHost});
                        persistentAgent = {
                            kernel: kernelInstance,
                            kernelHost,
                            channel: null,
                            offRevisionBroadcast: null
                        };
                        // R1：上下文 / Token / 模型 / Runtime 一次组装，挂在 kernel.stack 上。
                        // 这里没有配置任何 Provider，chat 会明确返回 E_MODEL_NOT_CONFIGURED，
                        // 不会伪造模型输出；设置页保存的接入配置在这里恢复。
                        if (typeof api.createAgentStack === 'function') {
                            // R5：会话持久化。优先 IndexedDB，不可用时降级 localStorage。
                            let sessionStore = null;
                            try {
                                if (typeof api.createSessionStore === 'function') {
                                    if (typeof api.createIndexedDbBackend === 'function' && typeof indexedDB !== 'undefined') {
                                        sessionStore = api.createSessionStore({backend: api.createIndexedDbBackend()});
                                    } else if (typeof api.createLocalStorageBackend === 'function') {
                                        sessionStore = api.createSessionStore({backend: api.createLocalStorageBackend()});
                                    }
                                }
                            } catch (e) {
                                console.warn('[sky-agent-v3] 会话存储不可用:', e);
                                sessionStore = null;
                            }
                            // R5：旧版 localStorage 会话迁移（保留旧键 30 天；失败不阻塞启动）
                            try {
                                const storage = window.localStorage;
                                if (typeof api.cleanupLegacySessions === 'function') api.cleanupLegacySessions({storage});
                                if (typeof api.migrateLegacySessions === 'function') {
                                    api.migrateLegacySessions({storage, store: sessionStore})
                                        .then(result => {
                                            if (result && result.error) {
                                                console.warn('[sky-agent-v3] 旧会话迁移失败（已保留旧数据）:', result.error);
                                            } else if (result && result.migrated) {
                                                console.info('[sky-agent-v3] 已迁移旧会话:', result.migrated);
                                            }
                                        })
                                        .catch(e => console.warn('[sky-agent-v3] 旧会话迁移异常:', e));
                                }
                            } catch (e) {
                                console.warn('[sky-agent-v3] 旧会话迁移检查失败:', e);
                            }
                            // R5/R11：Electron 桌面宿主（window.skyAgentHost）存在时，密钥走主进程 safeStorage；
                            // 浏览器降级用 localStorage 持久化（刷新/关闭重开保留，并自动迁移旧 sessionStorage 密钥）。
                            const hasDesktopHost = typeof window !== 'undefined' &&
                                window.skyAgentHost && window.skyAgentHost.secrets;
                            kernelInstance.stack = api.createAgentStack({
                                kernel: kernelInstance,
                                secretStoreKind: hasDesktopHost ? 'skyAgentHost' : 'local',
                                sessionStore
                            });
                            if (typeof api.loadModelConfig === 'function') {
                                const saved = api.loadModelConfig();
                                if (saved) {
                                    saved.providers.forEach(provider => {
                                        try {
                                            kernelInstance.stack.registry.addProvider({
                                                ...provider,
                                                headers: {}
                                            });
                                        } catch (e) {
                                            // 单条坏配置不阻断窗口启动，设置页会重新校验
                                            console.warn('[sky-agent-v3] 恢复 Provider 失败:', provider.id, e);
                                        }
                                    });
                                    if (saved.routing) {
                                        kernelInstance.stack.registry.setRouting(saved.routing);
                                    }
                                    // Electron：把 Provider 引用的密钥从主进程 safeStorage 预加载进内存缓存
                                    if (hasDesktopHost && typeof kernelInstance.stack.secretStore.hydrate === 'function') {
                                        const refs = saved.providers.map(provider => provider.apiKeyRef).filter(Boolean);
                                        kernelInstance.stack.secretStore.hydrate(refs).catch(() => {});
                                    }
                                }
                            }
                            if (kernelInstance.stack.persistence && typeof kernelInstance.stack.persistence.restore === 'function') {
                                kernelInstance.stack.persistence.restore().catch(e => {
                                    console.warn('[sky-agent-v3] 会话恢复失败:', e);
                                });
                            }
                            // R5：多窗口通道（Electron → skyAgentHost IPC；浏览器 → BroadcastChannel）
                            if (typeof api.createAgentChannel === 'function' && typeof api.createDefaultTransport === 'function') {
                                try {
                                    const transport = api.createDefaultTransport({name: 'sky-agent'});
                                    if (transport) {
                                        const agentChannel = api.createAgentChannel({
                                            windowId: `win-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
                                            transport
                                        });
                                        agentChannel.start();
                                        kernelInstance.stack.channel = agentChannel;
                                        kernelInstance.agentChannel = agentChannel;
                                        persistentAgent.channel = agentChannel;
                                        // 写能力提交后 revision++ → 通知其它窗口
                                        if (kernelInstance.eventBus && typeof kernelInstance.eventBus.on === 'function') {
                                            persistentAgent.offRevisionBroadcast = kernelInstance.eventBus.on('revision.changed', payload => {
                                                try {
                                                    agentChannel.announceRevision(payload && payload.revision, {
                                                        projectKey: agentLive.getProjectTitle() || ''
                                                    });
                                                } catch (e) {
                                                    // 广播失败不影响写入结果
                                                }
                                            });
                                        }
                                    }
                                } catch (e) {
                                    console.warn('[sky-agent-v3] 多窗口通道初始化失败:', e);
                                }
                            }
                        }
                        window.__SKY_AGENT_V3__ = kernelInstance;
                    }
                } catch (e) {
                    // v3 还在 R0，不阻塞旧版 Agent 窗口启动。
                    console.warn('[sky-agent-v3] 初始化失败:', e);
                }
            } else {
                // 重开窗口：复用同一 kernel / stack（后台运行中的对话与工具循环不受影响）
                window.__SKY_AGENT_V3__ = persistentAgent.kernel;
            }
            try {
                // chrome:false —— 不再让 agent 自绘标题栏，只输出内容区
                agentInstance = api.mount(host, bridge, {
                    chrome: false,
                    locale,
                    projectTitle: agentLive.getProjectTitle(),
                    accountBridge: getSkyAgentAccountBridge()
                });
                // agent 首屏已交给 React 渲染，撤掉打开期动画（agent 内部自带首屏加载态接续）
                setBoot(prev => (prev.state === 'error' ? prev : {state: 'done', text: ''}));
            } catch (e) {
                showMessage(`${bootText.mountFail}${e.message}`);
            }
        };

        if (persistentAgent && window.SkyEditorAgent) {
            startAgent(window.SkyEditorAgent);
        } else {
            // 动态加载 skyeditor-agent UMD 脚本（<script> 标签）。
            // 缓存防护：脚本 URL 追加构建版本参数（见下方 /__sky_build），
            // 避免普通模式（非无痕）复用旧 JS 缓存导致"改了不生效"。
            const appendScriptWithVersion = suffix => {
                if (disposed) return;
                if (window.SkyEditorAgent) {
                    startAgent(window.SkyEditorAgent);
                    return;
                }
                const script = document.createElement('script');
                script.async = true;
                script.src = `${AGENT_SCRIPT_URL}?v=${encodeURIComponent(suffix)}`;
                script.onload = () => {
                    if (disposed) return;
                    startAgent(window.SkyEditorAgent);
                };
                script.onerror = () => showMessage(bootText.scriptFail);
                document.head.appendChild(script);
            };

            // /__sky_build 由 server.js 依据 bundle mtime+size 生成构建版本号；
            // 接口不可用时退化为时间戳，保证每次打开都取最新脚本。
            fetch('/__sky_build', {cache: 'no-store'})
                .then(response => (response.ok ? response.json() : null))
                .then(data => appendScriptWithVersion((data && data.buildId) || Date.now()))
                .catch(() => appendScriptWithVersion(Date.now()));
        }

        return () => {
            disposed = true;
            // R8：只卸载窗口 UI；persistentAgent（kernel/stack/通道/脚本）保留，
            // 正在后台思考或回答的会话继续运行，重开窗口时重新挂载 UI 到同一运行时。
            if (agentInstance && typeof agentInstance.unmount === 'function') {
                try {
                    agentInstance.unmount();
                } catch (e) {
                    // 卸载期异常不应阻塞窗口关闭
                }
            }
            agentInstance = null;
        };
    }, []);

    return (
        <ThemedWindow
            windowId="sky-agent"
            defaultHeight={defaultSize.height}
            defaultWidth={defaultSize.width}
            icon={skyAiIcon}
            onClose={onClose}
            title="SKY Agent"
            flushBody
        >
            <div
                ref={contentRef}
                style={CONTENT_STYLE}
            >
                {/* agent 独占节点：createRoot 目标，React 不在此节点内放任何子元素 */}
                <div
                    ref={mountRef}
                    style={MOUNT_STYLE}
                />
                {boot.state !== 'done' && (
                    <div
                        aria-busy={boot.state === 'loading'}
                        aria-live="polite"
                        className="sky-agent-boot"
                        role="status"
                    >
                        <style>{BOOT_CSS}</style>
                        {boot.state === 'loading' ? (
                            <React.Fragment>
                                <span className="sky-agent-boot-body">
                                    {BOOT_MARK}
                                    <span className="sky-agent-boot-dots" aria-hidden="true">
                                        <i />
                                        <i />
                                        <i />
                                    </span>
                                </span>
                                <span className="sky-agent-boot-label">{boot.text}</span>
                            </React.Fragment>
                        ) : (
                            <span className="sky-agent-boot-error">{boot.text}</span>
                        )}
                    </div>
                )}
            </div>
        </ThemedWindow>
    );
};

SkyAiWindow.propTypes = {
    onClose: PropTypes.func.isRequired,
    vm: PropTypes.instanceOf(PropTypes.any), // scratch-vm 实例（redux state.scratchGui.vm）
    locale: PropTypes.string, // 编辑器当前语言（redux state.locales.locale）
    projectTitle: PropTypes.string, // 当前项目标题（redux state.scratchGui.projectTitle）
    onReveal: PropTypes.func // 文件管理器定位桥（nodeId → void）
};

export default connect(state => ({
    locale: (state.locales && state.locales.locale) || null,
    projectTitle: (state.scratchGui && state.scratchGui.projectTitle) || '',
    editorState: {
        theme: state.scratchGui && state.scratchGui.theme && state.scratchGui.theme.theme,
        uiTheme: state.scratchGui && state.scratchGui.uiTheme,
        menuBarPosition: state.scratchGui && state.scratchGui.menuBarPosition,
        tabLayout: state.scratchGui && state.scratchGui.tabLayout,
        spritePaneStyle: state.scratchGui && state.scratchGui.spritePaneStyle,
        costumePaneStyle: state.scratchGui && state.scratchGui.costumePaneStyle,
        contextMenuStyle: state.scratchGui && state.scratchGui.contextMenuStyle,
        audioEditorStyle: state.scratchGui && state.scratchGui.audioEditorStyle,
        paintEngine: state.scratchGui && state.scratchGui.paintEngine,
        locale: state.locales && state.locales.locale
    }
}), dispatch => ({dispatch}))(SkyAiWindow);
