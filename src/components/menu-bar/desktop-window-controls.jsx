import React, {useCallback, useEffect, useState} from 'react';
import {getWindowControls} from '../../platform/host.js';
import styles from './desktop-window-controls.css';

// 桌面壳专用：无边框窗口的最小化 / 最大化 / 关闭。
// 只在 Electron 里渲染（Web 端 getWindowControls() 返回 null，不出现）。
const DesktopWindowControls = () => {
    const api = getWindowControls();
    const [maximized, setMaximized] = useState(false);
    const [fullscreen, setFullscreen] = useState(false);

    useEffect(() => {
        if (!api) {
            return undefined;
        }
        let disposed = false;
        if (typeof api.isMaximized === 'function') {
            api.isMaximized().then(value => {
                if (!disposed) setMaximized(!!value);
            }).catch(() => {});
        }
        if (typeof api.isFullscreen === 'function') {
            api.isFullscreen().then(value => {
                if (!disposed) setFullscreen(!!value);
            }).catch(() => {});
        }
        if (typeof api.onMaximizedChange === 'function') {
            api.onMaximizedChange(value => {
                if (!disposed) setMaximized(!!value);
            });
        }
        if (typeof api.onFullscreenChange === 'function') {
            api.onFullscreenChange(value => {
                if (!disposed) setFullscreen(!!value);
            });
        }
        return () => {
            disposed = true;
        };
    }, [api]);

    const handleMinimize = useCallback(() => {
        if (api && typeof api.minimize === 'function') api.minimize();
    }, [api]);
    const handleToggleMaximize = useCallback(() => {
        if (api && typeof api.toggleMaximize === 'function') api.toggleMaximize();
    }, [api]);
    const handleClose = useCallback(() => {
        if (api && typeof api.close === 'function') api.close();
    }, [api]);

    if (!api || fullscreen) {
        return null;
    }

    return (
        <div className={styles.controls} data-sky-window-controls="">
            <button
                type="button"
                className={styles.control}
                aria-label="最小化"
                title="最小化"
                onClick={handleMinimize}
            >
                <svg viewBox="0 0 16 16" aria-hidden="true">
                    <path d="M3.5 8h9" />
                </svg>
            </button>
            <button
                type="button"
                className={styles.control}
                aria-label={maximized ? '还原' : '最大化'}
                title={maximized ? '还原' : '最大化'}
                data-state={maximized ? 'maximized' : 'normal'}
                onClick={handleToggleMaximize}
            >
                {maximized ? (
                    <svg viewBox="0 0 16 16" aria-hidden="true">
                        <rect x="5.5" y="3.5" width="7" height="7" rx="0.6" />
                        <path d="M3.5 5.5v6a1 1 0 0 0 1 1h6" />
                    </svg>
                ) : (
                    <svg viewBox="0 0 16 16" aria-hidden="true">
                        <rect x="3.5" y="3.5" width="9" height="9" rx="0.8" />
                    </svg>
                )}
            </button>
            <button
                type="button"
                className={`${styles.control} ${styles.close}`}
                aria-label="关闭"
                title="关闭"
                onClick={handleClose}
            >
                <svg viewBox="0 0 16 16" aria-hidden="true">
                    <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
                </svg>
            </button>
        </div>
    );
};

export default DesktopWindowControls;
