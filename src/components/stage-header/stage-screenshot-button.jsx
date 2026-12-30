import classNames from 'classnames';
import PropTypes from 'prop-types';
import React, {useCallback, useState} from 'react';
import VM from 'scratch-vm';

import Button from '../button/button.jsx';
import downloadBlob from '../../lib/download-blob.js';
import notificationCenter from '../../lib/sky-notification-center.js';
import {copyImageBlob, dataUrlToBlob} from '../../lib/sky-image-share.js';
import screenshotIcon from './icon--screenshot.svg';
import styles from './stage-header.css';

const formatTimestamp = () => {
    const now = new Date();
    const pad = value => String(value).padStart(2, '0');
    return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${
        pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
};

/**
 * 舞台截图按钮。
 *
 * 逻辑对照 Bilup 的 canvas-screenshot addon：
 * 1. 通过 Scratch Renderer 的 requestSnapshot 获取舞台画面；
 * 2. 把 PNG 写入系统剪贴板；
 * 3. 在右下角显示带预览图的浮条通知；
 * 4. 浏览器禁止图片剪贴板时，保留下载 PNG 的兜底操作。
 * @returns {React.ReactNode} 截图按钮
 */
const StageScreenshotButton = ({vm}) => {
    const [busy, setBusy] = useState(false);

    const takeScreenshot = useCallback(async () => {
        if (busy) return;
        const renderer = vm && vm.renderer;
        if (!renderer || typeof renderer.requestSnapshot !== 'function') {
            notificationCenter.error('舞台还没有准备好，暂时无法截图。', {
                key: 'stage-screenshot',
                title: '截图失败',
                duration: 4200
            });
            return;
        }

        setBusy(true);
        try {
            const dataUrl = await new Promise((resolve, reject) => {
                const timeout = window.setTimeout(() => {
                    reject(new Error('舞台截图超时'));
                }, 5000);
                renderer.requestSnapshot(uri => {
                    window.clearTimeout(timeout);
                    resolve(uri);
                });
            });

            if (!dataUrl) throw new Error('舞台截图为空');

            const blob = await dataUrlToBlob(dataUrl);
            const filename = `舞台截图-${formatTimestamp()}.png`;
            const copied = await copyImageBlob(blob);
            const preview = (
                <span className={styles.screenshotNotice}>
                    <img
                        className={styles.screenshotPreview}
                        src={dataUrl}
                        alt=""
                    />
                    <span>
                        {copied ? '已复制到剪贴板，可直接粘贴到聊天窗口。' :
                            '当前浏览器未开放图片剪贴板，可下载截图后分享。'}
                    </span>
                </span>
            );

            if (copied) {
                notificationCenter.success(preview, {
                    key: 'stage-screenshot',
                    title: '舞台截图已复制',
                    duration: 4200
                });
            } else {
                notificationCenter.warning(preview, {
                    key: 'stage-screenshot',
                    title: '舞台截图已生成',
                    duration: 7000,
                    action: {
                        label: '下载 PNG',
                        onClick: () => downloadBlob(filename, blob)
                    }
                });
            }
        } catch (error) {
            notificationCenter.error('舞台截图失败，请稍后重试。', {
                key: 'stage-screenshot',
                title: '截图失败',
                duration: 4200
            });
        } finally {
            setBusy(false);
        }
    }, [busy, vm]);

    return (
        <div className={styles.screenshotButton}>
            <Button
                aria-label="截图并复制到剪贴板"
                className={classNames(styles.stageButton, {
                    [styles.stageButtonBusy]: busy
                })}
                disabled={busy}
                onClick={takeScreenshot}
                title={busy ? '正在生成截图…' : '截图并复制到剪贴板'}
            >
                <img
                    alt=""
                    className={styles.stageButtonIcon}
                    draggable={false}
                    src={screenshotIcon}
                />
            </Button>
        </div>
    );
};

StageScreenshotButton.propTypes = {
    vm: PropTypes.instanceOf(VM).isRequired
};

export default StageScreenshotButton;
