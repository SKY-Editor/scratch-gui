/**
 * 远程协作窗口（SKYEditor 风格）
 * ---------------------------------------------------------------------------
 * 协作能力本身仍在 addon `remote-cooperation` 里（信令、成员、CRDT 快照同步、
 * Bilup 兼容层），本文件只换「容器」：原来是积木区的第 4 个标签页，现在是一个
 * 独立窗口，从顶栏「工具 → 远程协作」打开。
 *
 * 为什么是搬节点而不是重写 UI：
 *   - addon 的 DOM（.sa-remote-coop）自带完整状态与事件（房间、成员、开关、
 *     远端快照列表），重写成 React 等于把整套同步逻辑再实现一遍；
 *   - addon 需要一个常驻挂载点保持连接不中断，gui.jsx 里保留了一个不可见的
 *     `skyRemoteCoopPanel` 作为它的家；
 *   - 窗口打开时把这个根节点搬进窗口 body，关闭时原样搬回——节点引用不变，
 *     事件监听、滚动位置、输入框内容全部保留，连接也不会因为开关窗口而断开。
 *
 * 外观：窗口自带标题栏，所以隐藏 addon 面板里重复的标题与它自己的关闭按钮，
 * 只保留右侧连接状态胶囊。
 * ---------------------------------------------------------------------------
 */
import PropTypes from 'prop-types';
import React, {useEffect, useRef, useState} from 'react';

import ThemedWindow from '../../../../components/tw-themed-window/themed-window.jsx';

import styles from './remote-coop-window.css';
import {t as skyT} from '../../lib/i18n.js';

// addon 侧按这个类名找挂载点（gui.jsx 里的隐藏宿主），不要改
const SOURCE_SELECTOR = '[class*="skyRemoteCoopPanel"]';

const RemoteCoopWindow = ({onClose}) => {
    const hostRef = useRef(null);
    const [status, setStatus] = useState('attaching');

    useEffect(() => {
        let cancelled = false;
        let timer = null;
        let attempts = 0;
        let source = null;
        let node = null;

        const attach = () => {
            if (cancelled) return;
            const host = hostRef.current;
            if (!host) return;

            const container = document.querySelector(SOURCE_SELECTOR);
            const child = container ? container.firstElementChild : null;
            if (!child) {
                attempts += 1;
                // addon 加载是异步的：给它约 5 秒把面板建出来
                if (attempts > 25) {
                    setStatus('missing');
                    return;
                }
                timer = setTimeout(attach, 200);
                return;
            }

            source = container;
            node = child;
            host.appendChild(node);
            setStatus('ready');
        };

        attach();

        return () => {
            cancelled = true;
            if (timer) clearTimeout(timer);
            // 窗口关闭：把节点原样送回隐藏宿主，协作连接与面板状态都不动
            if (node && source && node.parentNode === hostRef.current) {
                source.appendChild(node);
            }
        };
    }, []);

    return (
        <ThemedWindow
            flushBody
            height={680}
            id="remoteCoopWindow"
            onClose={onClose}
            title={skyT("远程协作")}
            width={560}
        >
            <div className={styles.body}>
                <div
                    className={styles.host}
                    ref={hostRef}
                />
                {status !== 'ready' && (
                    <div className={styles.state}>
                        {status === 'missing' ?
                            (
                                <React.Fragment>
                                    <div className={styles.stateTitle}>{skyT("协作面板没有出现")}</div>
                                    <div className={styles.stateDetail}>
                                        {skyT("远程协作插件可能被停用了。到「插件」里重新启用 Remote Cooperation 后再打开这个窗口。")}
                                    </div>
                                </React.Fragment>
                            ) :
                            (
                                <div className={styles.stateDetail}>{skyT("正在载入协作面板…")}</div>
                            )}
                    </div>
                )}
            </div>
        </ThemedWindow>
    );
};

RemoteCoopWindow.propTypes = {
    onClose: PropTypes.func.isRequired
};

export default RemoteCoopWindow;
