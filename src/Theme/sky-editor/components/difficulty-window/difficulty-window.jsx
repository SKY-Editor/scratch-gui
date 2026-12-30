import classNames from 'classnames';
import PropTypes from 'prop-types';
import React, {useCallback, useMemo, useState} from 'react';
import VM from 'scratch-vm';

import ThemedWindow from '../../../../components/tw-themed-window/themed-window.jsx';
import downloadBlob from '../../../../lib/download-blob.js';
import {analyzeProjectDifficulty} from '../../../../lib/sky-project-difficulty.js';
import {canvasToBlob, copyImageBlob} from '../../../../lib/sky-image-share.js';
import notificationCenter from '../../../../lib/sky-notification-center.js';
import {createDifficultyCard} from './share-card.js';
import difficultyIcon from './difficulty-icon.svg';
import styles from './difficulty-window.css';
import {t as skyT} from '../../lib/i18n.js';

const safeFilename = title => (
    String(title || skyT("未命名项目"))
        .replace(/[\\/:*?"<>|]/g, '-')
        .trim() || skyT("未命名项目")
);

const DifficultyWindow = ({vm, projectTitle, onClose}) => {
    const [analysis, setAnalysis] = useState(() => analyzeProjectDifficulty(vm));
    const [busy, setBusy] = useState(false);

    const cardCanvas = useMemo(() => createDifficultyCard({
        projectTitle: projectTitle || skyT("未命名项目"),
        analysis
    }), [projectTitle, analysis]);
    const cardUrl = useMemo(() => cardCanvas.toDataURL('image/png'), [cardCanvas]);

    const handleRefresh = useCallback(() => {
        setAnalysis(analyzeProjectDifficulty(vm));
    }, [vm]);

    const handleDownload = useCallback(async () => {
        if (busy) return;
        setBusy(true);
        try {
            const blob = await canvasToBlob(cardCanvas);
            downloadBlob(skyT("{p0}-项目难度.png", {p0: safeFilename(projectTitle)}), blob);
            notificationCenter.success(skyT("项目难度分享卡已下载。"), {
                key: 'difficulty-share',
                title: skyT("分享卡已生成"),
                duration: 3200
            });
        } catch (error) {
            notificationCenter.error(skyT("分享卡生成失败，请稍后重试。"), {
                key: 'difficulty-share',
                title: skyT("生成失败"),
                duration: 4200
            });
        } finally {
            setBusy(false);
        }
    }, [busy, cardCanvas, projectTitle]);

    const handleCopy = useCallback(async () => {
        if (busy) return;
        setBusy(true);
        try {
            const blob = await canvasToBlob(cardCanvas);
            const copied = await copyImageBlob(blob);
            const preview = (
                <span className={styles.notice}>
                    <img
                        className={styles.noticeImage}
                        src={cardUrl}
                        alt=""
                    />
                    <span>
                        {copied ? skyT("已复制到剪贴板，可直接发送给朋友。") :
                            skyT("当前浏览器未开放图片剪贴板，可下载分享卡。")}
                    </span>
                </span>
            );

            if (copied) {
                notificationCenter.success(preview, {
                    key: 'difficulty-share',
                    title: skyT("项目难度分享卡已复制"),
                    duration: 4200
                });
            } else {
                notificationCenter.warning(preview, {
                    key: 'difficulty-share',
                    title: skyT("分享卡已生成"),
                    duration: 7000,
                    action: {
                        label: skyT("下载 PNG"),
                        onClick: () => downloadBlob(skyT("{p0}-项目难度.png", {p0: safeFilename(projectTitle)}), blob)
                    }
                });
            }
        } catch (error) {
            notificationCenter.error(skyT("分享卡生成失败，请稍后重试。"), {
                key: 'difficulty-share',
                title: skyT("生成失败"),
                duration: 4200
            });
        } finally {
            setBusy(false);
        }
    }, [busy, cardCanvas, cardUrl, projectTitle]);

    const stats = [
        [skyT("积木"), analysis.blockCount],
        [skyT("脚本"), analysis.scriptCount],
        [skyT("角色"), analysis.spriteCount],
        [skyT("造型"), analysis.costumeCount],
        [skyT("变量"), analysis.variableCount],
        [skyT("扩展"), analysis.extensionCount]
    ];

    return (
        <ThemedWindow
            id="skyDifficultyWindow"
            title={skyT("项目难度")}
            onClose={onClose}
            icon={difficultyIcon}
            width={920}
            height={640}
        >
            <div className={styles.window}>
                <header className={styles.header}>
                    <div>
                        <div className={styles.eyebrow}>{'PROJECT DIFFICULTY'}</div>
                        <h1 className={styles.title}>{skyT("项目难度")}</h1>
                        <p className={styles.subtitle}>
                            {skyT("基于 Dr.Scratch 七维评估，把作品拆成一张可分享的难度卡片。")}
                        </p>
                    </div>
                    <button
                        type="button"
                        className={styles.refresh}
                        onClick={handleRefresh}
                        title={skyT("重新分析当前项目")}
                    >
                        {skyT("重新分析")}
                    </button>
                </header>

                <div className={styles.body}>
                    <section className={styles.previewPane}>
                        <img
                            className={styles.cardImage}
                            src={cardUrl}
                            alt={skyT("项目难度分享卡预览")}
                        />
                        <div className={styles.previewMeta}>{skyT("分享卡预览 · 1200 × 630")}</div>
                    </section>

                    <aside className={styles.detailPane}>
                        <div className={styles.scoreHeader}>
                            <span
                                className={styles.levelDot}
                                style={{backgroundColor: analysis.level.color}}
                            />
                            <span className={styles.levelLabel}>{analysis.level.label}</span>
                            <span className={styles.scoreValue}>{analysis.percent}</span>
                            <span className={styles.scoreUnit}>{'/ 100'}</span>
                        </div>
                        <div className={styles.scoreNote}>
                            {skyT("Dr.Scratch {p0} / {p1} · 难度指数", {p0: analysis.score, p1: analysis.maxScore})}
                        </div>

                        <div className={styles.statGrid}>
                            {stats.map(([label, value]) => (
                                <div
                                    key={label}
                                    className={styles.statCard}
                                >
                                    <span className={styles.statValue}>{value}</span>
                                    <span className={styles.statLabel}>{label}</span>
                                </div>
                            ))}
                        </div>

                        <div className={styles.dimensionTitle}>{skyT("七维评估")}</div>
                        <div className={styles.dimensions}>
                            {analysis.dimensions.map(dimension => (
                                <div
                                    key={dimension.id}
                                    className={styles.dimensionRow}
                                >
                                    <span className={styles.dimensionLabel}>{dimension.label}</span>
                                    <span className={styles.dimensionDots}>
                                        {[0, 1, 2].map(index => (
                                            <span
                                                key={index}
                                                className={classNames(styles.dimensionDot, {
                                                    [styles.dimensionDotFilled]: index < dimension.value
                                                })}
                                            />
                                        ))}
                                    </span>
                                </div>
                            ))}
                        </div>
                    </aside>
                </div>

                <footer className={styles.footer}>
                    <div className={styles.footerTip}>
                        {skyT("统计原始角色，克隆体不重复计数。修改作品后点「重新分析」。")}
                    </div>
                    <div className={styles.actions}>
                        <button
                            type="button"
                            className={styles.secondaryButton}
                            disabled={busy}
                            onClick={handleDownload}
                        >
                            {skyT("下载 PNG")}
                        </button>
                        <button
                            type="button"
                            className={styles.primaryButton}
                            disabled={busy}
                            onClick={handleCopy}
                        >
                            {busy ? skyT("处理中…") : skyT("复制分享卡")}
                        </button>
                    </div>
                </footer>
            </div>
        </ThemedWindow>
    );
};

DifficultyWindow.propTypes = {
    onClose: PropTypes.func.isRequired,
    projectTitle: PropTypes.string,
    vm: PropTypes.instanceOf(VM).isRequired
};

DifficultyWindow.defaultProps = {
    projectTitle: ''
};

export default DifficultyWindow;
