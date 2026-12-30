/**
 * SKYEditor扩展制作器（独立窗口外壳）
 *
 * 左侧扩展库侧栏的「制作扩展」按钮打开本窗口：
 *   - 窗口内是零构建纯静态应用 /static/skyeditor-extensions-editor/index.html（同源 iframe）
 *   - 右上角「在新标签页打开」用新标签页打开同一应用（保留 window.opener 以便热重载）
 *   - 监听应用发来的 postMessage（sky-extension-hot-reload），把编译好的扩展代码
 *     以 data: URL 形式直接装进当前 VM，实现 FSC 之外的热重载闭环
 */
import PropTypes from 'prop-types';
import React, {useCallback, useContext, useEffect, useRef, useState} from 'react';

import ThemedWindow from '../../../../components/tw-themed-window/themed-window.jsx';
import {Win11WindowInteractionContext} from '../win11-window/win11-window.jsx';
import extensionsIcon from './extensions-editor-icon.svg';
import styles from './extensions-editor-window.css';

const APP_RELATIVE_PATH = 'static/skyeditor-extensions-editor/index.html';

const resolveAppUrl = query => {
    try {
        const url = new URL(APP_RELATIVE_PATH, document.baseURI);
        if (query) url.search = query;
        return url.href;
    } catch (e) {
        return `/${APP_RELATIVE_PATH}${query ? `?${query}` : ''}`;
    }
};

/**
 * 安全刷新工作区积木：首页（未打开项目）时 vm.editingTarget 为空，
 * 直接调用 vm.emitWorkspaceUpdate() 会抛出 "reading 'variables'" 异常。
 */
const safeEmitWorkspaceUpdate = vm => {
    if (!vm || typeof vm.emitWorkspaceUpdate !== 'function' || !vm.editingTarget) return;
    try {
        vm.emitWorkspaceUpdate();
    } catch (error) {
        console.warn('[SKY扩展制作器] 刷新工作区积木失败：', error);
    }
};

/**
 * 从 VM 中卸载某个已加载的扩展（兼容沙箱 / 非沙箱两条加载路径）。
 * 逻辑与 containers/extension-library.jsx 的 unloadExtension 保持一致：
 * 这个 fork 的 extensionManager 没有 removeExtension，只能清理 runtime 与映射表。
 */
const unloadExtensionById = (vm, extensionId) => {
    if (!vm || !extensionId) return false;
    const extensionManager = vm.extensionManager;
    const runtime = vm.runtime;
    try {
        if (extensionManager && typeof extensionManager.removeExtension === 'function') {
            extensionManager.removeExtension(extensionId);
            safeEmitWorkspaceUpdate(vm);
            return true;
        }
        if (!runtime) return false;
        if (Array.isArray(runtime._blockInfo)) {
            const index = runtime._blockInfo.findIndex(info => info && info.id === extensionId);
            if (index !== -1) {
                const info = runtime._blockInfo[index];
                const blocks = Array.isArray(info.blocks) ? info.blocks : [];
                blocks.forEach(block => {
                    const opcode = block && block.info && block.info.opcode;
                    if (!opcode) return;
                    if (runtime._primitives) delete runtime._primitives[opcode];
                    if (runtime._hats) delete runtime._hats[opcode];
                });
                runtime._blockInfo.splice(index, 1);
            }
        }
        if (extensionManager && extensionManager._loadedExtensions &&
            typeof extensionManager._loadedExtensions.forEach === 'function') {
            const staleKeys = [];
            extensionManager._loadedExtensions.forEach((value, key) => {
                if (key === extensionId || (value && value.id === extensionId)) {
                    staleKeys.push(key);
                }
            });
            staleKeys.forEach(key => extensionManager._loadedExtensions.delete(key));
            if (staleKeys.length === 0) extensionManager._loadedExtensions.delete(extensionId);
        }
        if (extensionManager && extensionManager._loadedExtensionsById &&
            typeof extensionManager._loadedExtensionsById.delete === 'function') {
            extensionManager._loadedExtensionsById.delete(extensionId);
        }
        safeEmitWorkspaceUpdate(vm);
        return true;
    } catch (error) {
        console.warn('[SKY扩展制作器] 卸载旧扩展失败：', error);
        return false;
    }
};

/**
 * 窗口内容：放在 ThemedWindow / Win11Window 内部，才能拿到外壳提供的
 * Win11WindowInteractionContext（bringToFront）。
 */
const SkyExtensionsEditorContent = ({vm}) => {
    const {bringToFront} = useContext(Win11WindowInteractionContext);
    const iframeRef = useRef(null);
    const statusTimerRef = useRef(null);
    const [frameLoaded, setFrameLoaded] = useState(false);
    const [loadError, setLoadError] = useState(false);
    const [appUrl] = useState(() => resolveAppUrl('embedded=1'));
    const [statusText, setStatusText] = useState('');

    // iframe 内的点击事件不会冒泡到宿主窗口，窗口就收不到根节点的
    // onMouseDownCapture，表现为点制作器页面内容时无法置顶。这里给同源
    // iframe 文档补一层捕获热区：在页面自身处理点击前先通知 Win11 外壳 bringToFront。
    // iframe 可能在 React onLoad 之后仍被导航替换文档，所以同时监听原生 load
    // 并做一次文档同步，确保监听始终挂在当前正在显示的文档上。
    useEffect(() => {
        const frame = iframeRef.current;
        if (!frame) return undefined;
        let attachedDoc = null;
        let detach = null;

        const syncFrameFocus = () => {
            let frameDoc = null;
            try {
                frameDoc = frame.contentDocument;
            } catch (e) {
                frameDoc = null;
            }
            if (!frameDoc || frameDoc === attachedDoc) return;
            if (detach) {
                detach();
                detach = null;
            }
            attachedDoc = frameDoc;
            const handleFramePointerDown = () => {
                bringToFront();
            };
            frameDoc.addEventListener('pointerdown', handleFramePointerDown, true);
            frameDoc.addEventListener('mousedown', handleFramePointerDown, true);
            detach = () => {
                try {
                    frameDoc.removeEventListener('pointerdown', handleFramePointerDown, true);
                    frameDoc.removeEventListener('mousedown', handleFramePointerDown, true);
                } catch (e) {
                    // iframe 文档已卸载时忽略
                }
            };
        };

        syncFrameFocus();
        frame.addEventListener('load', syncFrameFocus);
        const syncTimer = window.setInterval(syncFrameFocus, 300);
        return () => {
            frame.removeEventListener('load', syncFrameFocus);
            window.clearInterval(syncTimer);
            if (detach) detach();
        };
    }, [bringToFront]);

    const flashStatus = useCallback(text => {
        setStatusText(text);
        if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
        statusTimerRef.current = setTimeout(() => {
            statusTimerRef.current = null;
            setStatusText('');
        }, 3200);
    }, []);

    useEffect(() => () => {
        if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
    }, []);

    // 把编译好的扩展代码装进当前 VM（热重载）
    const applyHotReload = useCallback(async payload => {
        if (!vm || !vm.extensionManager) {
            return {success: false, error: '编辑器 VM 未就绪，无法热重载扩展'};
        }
        const code = payload && typeof payload.code === 'string' ? payload.code : '';
        if (!code.trim()) {
            return {success: false, error: '扩展代码为空'};
        }
        const extensionId = String((payload && payload.extensionId) || 'skyExtension');
        const manager = vm.extensionManager;
        try {
            // 先卸载旧版本（忽略失败——旧版本可能从未加载过）
            try {
                unloadExtensionById(vm, extensionId);
            } catch (ignored) {
                // 忽略
            }
            // 每次热重载追加时间戳注释，让 data: URL 不同，避免被判定为“已加载”而跳过
            const stamped = `${code}\n// sky-ext-hot-reload ${Date.now()}`;
            const dataUrl = `data:text/javascript;charset=utf-8,${encodeURIComponent(stamped)}`;

            // 生成代码使用 Scratch.extensions.unsandboxed，需要临时让安全策略放行 data: URL
            const securityManager = manager.securityManager;
            let patched = false;
            let hadOwnSandboxMode = false;
            let originalSandboxMode = null;
            if (securityManager && typeof securityManager.getSandboxMode === 'function') {
                hadOwnSandboxMode = Object.prototype.hasOwnProperty.call(
                    securityManager, 'getSandboxMode'
                );
                originalSandboxMode = securityManager.getSandboxMode;
                try {
                    securityManager.getSandboxMode = () => 'unsandboxed';
                    patched = true;
                } catch (e) {
                    patched = false;
                }
            }
            try {
                await manager.loadExtensionURL(dataUrl);
            } finally {
                if (patched && securityManager) {
                    try {
                        if (hadOwnSandboxMode) {
                            securityManager.getSandboxMode = originalSandboxMode;
                        } else {
                            delete securityManager.getSandboxMode;
                        }
                    } catch (e) {
                        // 忽略恢复失败
                    }
                }
            }
            safeEmitWorkspaceUpdate(vm);
            if (vm.runtime && typeof vm.runtime.emitProjectChanged === 'function') {
                try {
                    vm.runtime.emitProjectChanged();
                } catch (e) {
                    // 忽略项目变更广播失败（首页没有项目时可能不可用）
                }
            }
            flashStatus('已热重载到当前项目');
            return {success: true};
        } catch (error) {
            console.error('[SKY扩展制作器] 热重载失败：', error);
            flashStatus('热重载失败');
            return {
                success: false,
                error: (error && error.message) ? error.message : String(error)
            };
        }
    }, [vm, flashStatus]);

    // 监听应用（窗口内 iframe 或新标签页）发来的消息
    useEffect(() => {
        const handleMessage = event => {
            const data = event && event.data;
            if (!data || typeof data !== 'object') return;
            const frame = iframeRef.current;
            const fromEmbedded = frame && frame.contentWindow && event.source === frame.contentWindow;
            if (!fromEmbedded) return; // 内嵌窗口只接受自己 iframe 的消息
            if (data.type !== 'sky-extension-hot-reload') return;
            applyHotReload(data).then(result => {
                if (event.source && typeof event.source.postMessage === 'function') {
                    try {
                        event.source.postMessage({
                            type: 'sky-extension-hot-reload-result',
                            requestId: data.requestId || null,
                            success: !!(result && result.success),
                            error: (result && result.error) || null
                        }, window.location.origin);
                    } catch (e) {
                        // 忽略回包失败
                    }
                }
            });
        };
        window.addEventListener('message', handleMessage);
        return () => window.removeEventListener('message', handleMessage);
    }, [applyHotReload]);

    const handleOpenNewTab = useCallback(() => {
        const url = resolveAppUrl('standalone=1');
        try {
            window.open(url, '_blank');
        } catch (e) {
            flashStatus('无法打开新标签页');
        }
    }, [flashStatus]);

    const handleFrameLoad = useCallback(() => {
        setFrameLoaded(true);
        setLoadError(false);
    }, []);

    const handleFrameError = useCallback(() => {
        setLoadError(true);
    }, []);

    const handleReloadFrame = useCallback(() => {
        setFrameLoaded(false);
        setLoadError(false);
        const frame = iframeRef.current;
        if (frame) {
            try {
                frame.src = resolveAppUrl(`embedded=1&t=${Date.now()}`);
            } catch (e) {
                // 忽略
            }
        }
    }, []);

    return (
        <div className={styles.window}>
            <div className={styles.toolbar}>
                <span className={styles.toolbarTitle}>{'SKYEditor扩展制作器'}</span>
                {statusText ? (
                    <span className={styles.toolbarHint}>{statusText}</span>
                ) : (
                    <span className={styles.toolbarHint}>
                        {'独立应用 · 兼容 .ab / .js'}
                    </span>
                )}
                <button
                    type="button"
                    className={styles.toolbarButton}
                    onClick={handleReloadFrame}
                    title={'重新载入制作器界面'}
                >
                    <svg viewBox="0 0 16 16" aria-hidden="true">
                        <path d="M13 8a5 5 0 1 1-1.5-3.6"/>
                        <path d="M13 2.6v2.7h-2.7"/>
                    </svg>
                    <span>{'刷新'}</span>
                </button>
                <button
                    type="button"
                    className={styles.toolbarButton}
                    onClick={handleOpenNewTab}
                    title={'在新标签页打开完整制作器（可同时用于热重载）'}
                >
                    <svg viewBox="0 0 16 16" aria-hidden="true">
                        <path d="M8.6 3H13v4.4"/>
                        <path d="M13 3 7.4 8.6"/>
                        <path d="M12 9.6V12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h2.4"/>
                    </svg>
                    <span>{'在新标签页打开'}</span>
                </button>
            </div>
            <div className={styles.frameHost}>
                <iframe
                    ref={iframeRef}
                    className={styles.frame}
                    src={appUrl}
                    title={'SKYEditor扩展制作器'}
                    allow={'clipboard-read; clipboard-write'}
                    onLoad={handleFrameLoad}
                    onError={handleFrameError}
                />
                {(!frameLoaded && !loadError) && (
                    <div className={styles.loadingMask}>
                        <div className={styles.spinner}/>
                        <div>{'正在载入 SKYEditor扩展制作器…'}</div>
                    </div>
                )}
                {loadError && (
                    <div className={styles.errorBox}>
                        <div className={styles.errorTitle}>{'制作器界面加载失败'}</div>
                        <div>
                            {'未找到 /static/skyeditor-extensions-editor/index.html，'}
                            {'请确认开发服务器已就绪（或重新执行生产构建）。'}
                        </div>
                        <button
                            type="button"
                            className={styles.toolbarButton}
                            onClick={handleReloadFrame}
                        >
                            <span>{'重试'}</span>
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
};

const SkyExtensionsEditorWindow = ({vm, onClose}) => (
    <ThemedWindow
        id="skyExtensionsEditorWindow"
        title={'SKYEditor扩展制作器'}
        onClose={onClose}
        icon={extensionsIcon}
        width={1280}
        height={820}
        flushBody
    >
        <SkyExtensionsEditorContent vm={vm} />
    </ThemedWindow>
);

SkyExtensionsEditorContent.propTypes = {
    vm: PropTypes.shape({
        extensionManager: PropTypes.object,
        runtime: PropTypes.object,
        emitWorkspaceUpdate: PropTypes.func
    })
};

SkyExtensionsEditorWindow.propTypes = {
    vm: PropTypes.shape({
        extensionManager: PropTypes.object,
        runtime: PropTypes.object,
        emitWorkspaceUpdate: PropTypes.func
    }),
    onClose: PropTypes.func
};

export default SkyExtensionsEditorWindow;