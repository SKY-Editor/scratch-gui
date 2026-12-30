/**
 * FontTab —— 设置窗口「外观 → 字体」（font-tab.jsx）。
 * 用户上传字体文件后切换编辑器界面默认字体，支持预览、当前字体信息与重置。
 * 字体加载 / 持久化 / 界面字体样式下发逻辑见 lib/custom-font.js。
 */
import React, {useCallback, useEffect, useRef, useState} from 'react';
import classNames from 'classnames';
import pageStyles from '../../../../components/menu-bar/settings-menu.css';
import styles from './font-tab.css';
import fontIcon from '../../../../components/menu-bar/tw-font.svg';
import {t as skyT} from '../../lib/i18n.js';
import {
    CUSTOM_FONT_CHANGED_EVENT,
    applyCustomFontFromStorage,
    getCustomFontInfo,
    persistCustomFontFile,
    resetCustomFont
} from '../../../../lib/custom-font.js';

const ERROR_MESSAGES = {
    'empty-file': '未选择字体文件，请重新选择。',
    'not-font': '请选择有效的字体文件（支持 TTF、OTF、WOFF、WOFF2 格式）。',
    'too-large': '字体文件过大（超过 64MB），请换一个更小的字体文件。',
    'decode-failed': '字体文件解析失败，请确认文件未损坏或换一个字体重试。',
    'read-failed': '字体文件读取失败，请重新选择。',
    'save-failed': '字体已应用，但保存到本地失败，刷新后会恢复默认字体。'
};

const formatFileSize = bytes => {
    const size = Number(bytes) || 0;
    if (size <= 0) return '';
    if (size < 1024) return `${size} B`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
    return `${(size / (1024 * 1024)).toFixed(2)} MB`;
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

const FontTab = () => {
    const [fontInfo, setFontInfo] = useState(() => getCustomFontInfo());
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const fileInputRef = useRef(null);
    const busyRef = useRef(false);
    busyRef.current = busy;

    useEffect(() => {
        let alive = true;
        const sync = () => {
            if (alive) setFontInfo(getCustomFontInfo());
        };
        window.addEventListener(CUSTOM_FONT_CHANGED_EVENT, sync);
        // 首次进入页面时启动恢复任务尚未完成时，等待其结果并刷新展示
        applyCustomFontFromStorage().then(info => {
            if (alive) setFontInfo(info || getCustomFontInfo());
        });
        return () => {
            alive = false;
            window.removeEventListener(CUSTOM_FONT_CHANGED_EVENT, sync);
        };
    }, []);

    const handlePickFile = useCallback(() => {
        if (busyRef.current) return;
        setError('');
        const input = fileInputRef.current;
        if (!input) return;
        // 清空 value，重复选择同一个文件也能触发 change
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
            const info = await persistCustomFontFile(file);
            setFontInfo(info);
        } catch (uploadError) {
            const code = uploadError && uploadError.message ? uploadError.message : '';
            if (code === 'save-failed') {
                setFontInfo(getCustomFontInfo());
            }
            setError(skyT(ERROR_MESSAGES[code] || '字体加载失败，请确认上传的是有效的字体文件。'));
        } finally {
            setBusy(false);
        }
    }, []);

    const handleReset = useCallback(async () => {
        if (busyRef.current) return;
        setBusy(true);
        setError('');
        try {
            await resetCustomFont();
            setFontInfo(null);
        } finally {
            setBusy(false);
        }
    }, []);

    const fileSizeText = fontInfo ? formatFileSize(fontInfo.size) : '';

    return (
        <div
            className={classNames(pageStyles.windowSettings, styles.page)}
            data-font-tab="true"
        >
            <div
                className={pageStyles.windowSectionHeader}
                data-settings-anchor="font-custom"
            >
                <img
                    className={pageStyles.windowTabIcon}
                    src={fontIcon}
                    draggable={false}
                    width={16}
                    height={16}
                    alt=""
                />
                {skyT('编辑器字体')}
                <div className={pageStyles.windowSectionDivider} />
            </div>

            <div className={styles.fontCard}>
                <div className={styles.previewColumn}>
                    <div
                        className={styles.previewBox}
                        data-font-preview="true"
                        data-font-preview-active={fontInfo ? 'custom' : 'default'}
                    >
                        <div
                            className={styles.previewBig}
                            data-font-preview-big="true"
                        >
                            {skyT('Aa 字体预览')}
                        </div>
                        <div className={styles.previewLine}>
                            {skyT('SKYEditor 让创意自由生长')}
                        </div>
                        <div className={styles.previewLine}>
                            {skyT('积木编程 · 0123456789')}
                        </div>
                    </div>
                    <div
                        className={styles.previewCaption}
                        data-font-caption="true"
                    >
                        {fontInfo ? skyT('预览 · 已应用自定义字体') : skyT('预览 · 默认字体')}
                    </div>
                </div>

                <div className={styles.controls}>
                    <div className={styles.controlsHead}>
                        <span className={styles.controlsTitle}>{skyT('自定义字体')}</span>
                        <span
                            className={classNames(
                                styles.statusBadge,
                                fontInfo ? styles.statusBadgeActive : null
                            )}
                            data-font-status={fontInfo ? 'custom' : 'default'}
                        >
                            {fontInfo ? skyT('已应用') : skyT('默认')}
                        </span>
                    </div>
                    <div className={styles.controlsDesc}>
                        {skyT('上传字体文件后，编辑器默认使用的字体将切换为该字体。')}
                    </div>
                    <div
                        className={styles.currentFile}
                        data-font-current-file="true"
                    >
                        {fontInfo ? (
                            <React.Fragment>
                                <span
                                    className={styles.fileName}
                                    title={fontInfo.name}
                                >
                                    {fontInfo.name}
                                </span>
                                {fileSizeText ? (
                                    <span className={styles.fileMeta}>{fileSizeText}</span>
                                ) : null}
                            </React.Fragment>
                        ) : (
                            <span className={styles.filePlaceholder}>
                                {skyT('当前使用编辑器默认字体')}
                            </span>
                        )}
                    </div>
                    <div className={styles.actions}>
                        <button
                            className={styles.primaryButton}
                            data-font-upload="true"
                            disabled={busy}
                            onClick={handlePickFile}
                            type="button"
                        >
                            <UploadIcon />
                            {busy ? skyT('正在加载…') : skyT('上传字体')}
                        </button>
                        <button
                            className={styles.secondaryButton}
                            data-font-reset="true"
                            disabled={busy || !fontInfo}
                            onClick={handleReset}
                            type="button"
                        >
                            <ResetIcon />
                            {skyT('重置字体')}
                        </button>
                        <input
                            ref={fileInputRef}
                            accept=".ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2"
                            className={styles.hiddenInput}
                            data-font-file-input="true"
                            onChange={handleFileChange}
                            type="file"
                        />
                    </div>
                    {error ? (
                        <div
                            className={styles.error}
                            data-font-error="true"
                            role="alert"
                        >
                            {error}
                        </div>
                    ) : null}
                    <div className={styles.hint}>
                        {skyT('支持 TTF、OTF、WOFF、WOFF2 格式；字体文件保存在本地，刷新或重新打开后仍然生效。')}
                    </div>
                    <div className={styles.note}>
                        {skyT('应用于编辑器界面文字；代码编辑区、终端和积木文字保持各自的专用字体，确保编程与运行不受影响。')}
                    </div>
                </div>
            </div>
        </div>
    );
};

export {FontTab};
export default FontTab;
