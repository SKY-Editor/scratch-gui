/**
 * WallpaperTab —— 设置窗口「外观 → 壁纸」（wallpaper-tab.jsx）。
 * 积木区壁纸：上传图片替换积木区默认背景、重置回默认背景、开关积木区点状网格。
 * 设置由 lib/blocks-wallpaper.js 持久化并通过 <html> 属性 / CSS 变量即时生效。
 */
import React, {useCallback, useEffect, useRef, useState} from 'react';
import classNames from 'classnames';
import pageStyles from '../../../../components/menu-bar/settings-menu.css';
import styles from './wallpaper-tab.css';
import wallpaperIcon from '../../../../components/menu-bar/tw-wallpaper.svg';
import {t as skyT} from '../../lib/i18n.js';
import {
    BLOCKS_WALLPAPER_CHANGED_EVENT,
    detectBlocksGridEnabled,
    detectBlocksWallpaper,
    persistBlocksGridEnabled,
    persistBlocksWallpaper,
    prepareBlocksWallpaperFile
} from '../../../../lib/blocks-wallpaper.js';

const ERROR_MESSAGES = {
    'not-image': '请选择图片文件（支持 JPG、PNG、WebP、GIF 等常见格式）。',
    'empty-file': '未选择图片文件，请重新选择。',
    'too-large': '图片过大或压缩后仍超出本地存储，请换一张更小的图片。',
    'decode-failed': '图片读取失败，请换一张图片重试。',
    'read-failed': '图片读取失败，请换一张图片重试。'
};

const UploadIcon = () => (
    <svg
        aria-hidden="true"
        width="15"
        height="15"
        viewBox="0 0 16 16"
        fill="none"
    >
        <path
            d="M8 10.5V2.5M8 2.5 5.2 5.3M8 2.5l2.8 2.8M2.5 10.2v1.9c0 .77.63 1.4 1.4 1.4h8.2c.77 0 1.4-.63 1.4-1.4v-1.9"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.4"
        />
    </svg>
);

const ResetIcon = () => (
    <svg
        aria-hidden="true"
        width="15"
        height="15"
        viewBox="0 0 16 16"
        fill="none"
    >
        <path
            d="M3.1 6.7A5.1 5.1 0 1 1 4.6 11.3M3.1 3.2v3.5h3.5"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.4"
        />
    </svg>
);

const GridGlyph = () => (
    <span
        aria-hidden="true"
        className={styles.sectionGlyph}
    >
        <svg
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="currentColor"
        >
            <circle
                cx="4"
                cy="4"
                r="1.35"
            />
            <circle
                cx="8"
                cy="4"
                r="1.35"
            />
            <circle
                cx="12"
                cy="4"
                r="1.35"
            />
            <circle
                cx="4"
                cy="8"
                r="1.35"
            />
            <circle
                cx="8"
                cy="8"
                r="1.35"
            />
            <circle
                cx="12"
                cy="8"
                r="1.35"
            />
            <circle
                cx="4"
                cy="12"
                r="1.35"
            />
            <circle
                cx="8"
                cy="12"
                r="1.35"
            />
            <circle
                cx="12"
                cy="12"
                r="1.35"
            />
        </svg>
    </span>
);

const WallpaperTab = () => {
    const [wallpaper, setWallpaper] = useState(() => detectBlocksWallpaper());
    const [gridEnabled, setGridEnabled] = useState(() => detectBlocksGridEnabled());
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const fileInputRef = useRef(null);
    const busyRef = useRef(false);
    busyRef.current = busy;

    // 外部（其它窗口 / Storage 事件 / 设置变更事件）修改后即时刷新本页状态
    useEffect(() => {
        const sync = () => {
            setWallpaper(detectBlocksWallpaper());
            setGridEnabled(detectBlocksGridEnabled());
        };
        window.addEventListener(BLOCKS_WALLPAPER_CHANGED_EVENT, sync);
        window.addEventListener('sky-settings-changed', sync);
        window.addEventListener('storage', sync);
        return () => {
            window.removeEventListener(BLOCKS_WALLPAPER_CHANGED_EVENT, sync);
            window.removeEventListener('sky-settings-changed', sync);
            window.removeEventListener('storage', sync);
        };
    }, []);

    const handlePickFile = useCallback(() => {
        if (busyRef.current) return;
        setError('');
        const input = fileInputRef.current;
        if (!input) return;
        // 先清空 value，用户重新选择同一张图片时也能触发 change
        input.value = '';
        input.click();
    }, []);

    const handleFileChange = useCallback(async event => {
        const file = event.target.files && event.target.files[0];
        event.target.value = '';
        if (!file) return;
        setBusy(true);
        setError('');
        try {
            const dataUrl = await prepareBlocksWallpaperFile(file);
            const saved = persistBlocksWallpaper(dataUrl);
            if (saved) {
                setWallpaper(dataUrl);
            } else {
                setError(skyT('壁纸已应用，但保存到本地失败：图片可能过大，刷新后会恢复默认背景。'));
                setWallpaper(dataUrl);
            }
        } catch (prepareError) {
            const code = prepareError && prepareError.message ? prepareError.message : '';
            setError(skyT(ERROR_MESSAGES[code] || '图片处理失败，请换一张图片重试。'));
        } finally {
            setBusy(false);
        }
    }, []);

    const handleReset = useCallback(() => {
        if (busyRef.current) return;
        setError('');
        persistBlocksWallpaper('');
        setWallpaper('');
    }, []);

    const handleToggleGrid = useCallback(() => {
        const next = !gridEnabled;
        persistBlocksGridEnabled(next);
        setGridEnabled(next);
    }, [gridEnabled]);

    return (
        <div
            className={classNames(pageStyles.windowSettings, styles.page)}
            data-wallpaper-tab="true"
        >
            <div
                className={pageStyles.windowSectionHeader}
                data-settings-anchor="wallpaper-blocks"
            >
                <img
                    className={pageStyles.windowTabIcon}
                    src={wallpaperIcon}
                    draggable={false}
                    width={16}
                    height={16}
                    alt=""
                />
                {skyT('积木区壁纸')}
                <div className={pageStyles.windowSectionDivider} />
            </div>
            <div className={styles.wallpaperCard}>
                <div className={styles.previewColumn}>
                    <div
                        className={styles.preview}
                        data-wallpaper-preview="true"
                        data-wallpaper-active={wallpaper ? 'custom' : 'default'}
                    >
                        {wallpaper ? (
                            <img
                                alt=""
                                className={styles.previewImage}
                                data-wallpaper-preview-image="true"
                                draggable={false}
                                src={wallpaper}
                            />
                        ) : (
                            <span className={styles.previewEmpty}>{skyT('默认背景')}</span>
                        )}
                        <span
                            aria-hidden="true"
                            className={classNames(
                                styles.previewDots,
                                gridEnabled ? styles.previewDotsVisible : null
                            )}
                            data-wallpaper-preview-grid="true"
                            data-grid-enabled={gridEnabled ? 'true' : 'false'}
                        />
                    </div>
                    <div className={styles.previewCaption}>
                        {gridEnabled ? skyT('预览 · 网格已开启') : skyT('预览 · 网格已关闭')}
                    </div>
                </div>
                <div className={styles.controls}>
                    <div className={styles.controlsHead}>
                        <span className={styles.controlsTitle}>{skyT('背景图片')}</span>
                        <span
                            className={classNames(
                                styles.statusBadge,
                                wallpaper ? styles.statusBadgeActive : null
                            )}
                            data-wallpaper-status={wallpaper ? 'custom' : 'default'}
                        >
                            {wallpaper ? skyT('已应用') : skyT('默认')}
                        </span>
                    </div>
                    <div className={styles.controlsDesc}>
                        {skyT('上传一张图片作为积木区背景，图片会居中铺满整个积木区。')}
                    </div>
                    <div className={styles.actions}>
                        <button
                            className={styles.primaryButton}
                            data-wallpaper-upload="true"
                            disabled={busy}
                            onClick={handlePickFile}
                            type="button"
                        >
                            <UploadIcon />
                            {busy ? skyT('正在处理…') : skyT('上传图片')}
                        </button>
                        <button
                            className={styles.secondaryButton}
                            data-wallpaper-reset="true"
                            disabled={busy || !wallpaper}
                            onClick={handleReset}
                            type="button"
                        >
                            <ResetIcon />
                            {skyT('重置背景')}
                        </button>
                        <input
                            ref={fileInputRef}
                            accept="image/*"
                            className={styles.hiddenInput}
                            data-wallpaper-file-input="true"
                            onChange={handleFileChange}
                            type="file"
                        />
                    </div>
                    {error ? (
                        <div
                            className={styles.error}
                            role="alert"
                            data-wallpaper-error="true"
                        >
                            {error}
                        </div>
                    ) : null}
                    <div className={styles.hint}>
                        {skyT('支持 JPG、PNG、WebP、GIF 等常见图片格式；图片会自动压缩后保存在本地。')}
                    </div>
                </div>
            </div>

            <div
                className={pageStyles.windowSectionHeader}
                data-settings-anchor="wallpaper-grid"
            >
                <GridGlyph />
                {skyT('网格')}
                <div className={pageStyles.windowSectionDivider} />
            </div>
            <div className={styles.settingRow}>
                <div className={styles.settingText}>
                    <div className={styles.settingTitle}>{skyT('显示网格')}</div>
                    <div className={styles.settingDesc}>
                        {skyT('在积木区显示点状网格；关闭后只隐藏网格点，不影响积木拖拽与程序运行。')}
                    </div>
                </div>
                <button
                    aria-checked={gridEnabled}
                    aria-label={skyT('显示网格')}
                    className={classNames(styles.switch, gridEnabled ? styles.switchOn : null)}
                    data-wallpaper-grid-toggle="true"
                    onClick={handleToggleGrid}
                    role="switch"
                    type="button"
                >
                    <span
                        aria-hidden="true"
                        className={styles.switchThumb}
                    />
                </button>
            </div>
        </div>
    );
};

export {WallpaperTab};
export default WallpaperTab;
