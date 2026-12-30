/**
 * AboutTab —— 设置窗口 · 关于页。
 *
 * 展示编辑器版本、SKY Studio 项目说明与贡献名单入口；
 * 贡献名单复用编辑器内置的 Credits 数据，以独立窗口呈现。
 * 视觉保持 SKYEditor 设置页的既定规范：中性色、纯色底、发丝线、8pt 间距。
 */
import classNames from 'classnames';
import React from 'react';
import ReactDOM from 'react-dom';

import pageStyles from '../../../../components/menu-bar/settings-menu.css';
import creditsIcon from '../../../../components/menu-bar/icon--credits.svg';
import ThemedWindow from '../../../../components/tw-themed-window/themed-window.jsx';
import {APP_NAME, APP_VERSION} from '../../../../lib/brand.js';
import CreditsWindow from './credits-window.jsx';
import styles from './about-tab.css';
import {t as skyT} from '../../lib/i18n.js';

const versionParts = APP_VERSION.split(' ');
const VERSION_CHANNEL = versionParts.length > 1 ? versionParts[0] : '';
const VERSION_NUMBER = versionParts.length > 1 ? versionParts[1] : APP_VERSION;
const VERSION_EDITION = versionParts.slice(2).join(' ');

const AboutTab = () => {
    const [creditsOpen, setCreditsOpen] = React.useState(false);
    const creditsButtonRef = React.useRef(null);
    const openCredits = React.useCallback(() => setCreditsOpen(true), []);
    const closeCredits = React.useCallback(() => {
        setCreditsOpen(false);
        window.requestAnimationFrame(() => {
            if (creditsButtonRef.current) {
                creditsButtonRef.current.focus();
            }
        });
    }, []);

    return (
        <div className={classNames(pageStyles.windowSettings, styles.aboutPage)}>
            <div className={styles.content}>
                <section className={styles.heroCard}>
                    <div className={styles.identity}>
                        <div className={styles.appIcon}>
                            <img
                                src={`${process.env.ROOT || ''}images/skyeditor-logo.svg`}
                                alt=""
                                draggable={false}
                            />
                        </div>
                        <div className={styles.identityText}>
                            <h1 className={styles.name}>{APP_NAME}</h1>
                            <p className={styles.tagline}>{skyT("愿此行，终抵群星")}</p>
                        </div>
                    </div>

                    <section
                        aria-label={skyT("编辑器版本 {p0}", {p0: APP_VERSION})}
                        className={styles.versionBlock}
                    >
                        <div className={styles.versionHead}>
                            <span className={styles.versionLabel}>
                                {skyT("编辑器版本")}
                            </span>
                        </div>
                        <div className={styles.versionValue}>
                            {VERSION_CHANNEL ? (
                                <span className={styles.versionPrefix}>{VERSION_CHANNEL}</span>
                            ) : null}
                            <span className={styles.versionNumber}>{VERSION_NUMBER}</span>
                            {VERSION_EDITION ? (
                                <span className={styles.versionState}>{VERSION_EDITION}</span>
                            ) : null}
                        </div>
                        <p className={styles.versionNote}>
                            {skyT("反馈问题时可以附上此版本号，便于定位问题。")}
                        </p>
                    </section>
                </section>

                <div className={styles.metaGrid}>
                    <div className={styles.metaItem}>
                        <span className={styles.metaLabel}>{skyT("运行内核")}</span>
                        <span className={styles.metaValue}>{'TurboWarp'}</span>
                    </div>
                    <div className={styles.metaItem}>
                        <span className={styles.metaLabel}>{skyT("开源许可")}</span>
                        <span className={styles.metaValue}>{'GPL-3.0'}</span>
                    </div>
                </div>

                <section className={styles.projectCard}>
                    <h2 className={styles.projectTitle}>{skyT("关于 SKYEditor")}</h2>
                    <p className={styles.projectDescription}>
                        {skyT("SKYEditor 是一款由")}{' '}
                        <a
                            href="https://sky-studio-io.github.io/"
                            rel="noreferrer"
                            target="_blank"
                        >
                            {'SKY Studio'}
                        </a>
                        {' '}{skyT("基于 TurboWarp 等开源项目二次开发的 Scratch IDE 编辑器。")}
                    </p>
                    <p className={styles.projectDescription}>
                        {skyT("SKYEditor 不属于 Scratch、Scratch 团队或 Scratch 基金会。")}
                    </p>
                    <p className={styles.projectDescription}>
                        {skyT("Scratch 是 Scratch 基金会的一个项目。它可以在")}
                        <a
                            href="https://scratch.org/"
                            rel="noreferrer"
                            target="_blank"
                        >
                            {'https://scratch.org/'}
                        </a>
                        {' '}{skyT("免费使用。")}
                    </p>
                </section>

                <button
                    aria-haspopup="dialog"
                    className={styles.creditsEntry}
                    type="button"
                    ref={creditsButtonRef}
                    onClick={openCredits}
                >
                    <span className={styles.creditsIcon}>
                        <img
                            src={creditsIcon}
                            draggable={false}
                            width={18}
                            height={18}
                            alt=""
                        />
                    </span>
                    <span className={styles.creditsText}>
                        <span className={styles.creditsTitle}>{skyT("贡献名单")}</span>
                        <span className={styles.creditsDescription}>
                            {skyT("查看开发者、协助工具与参考项目")}
                        </span>
                    </span>
                    <span className={styles.creditsAction}>{skyT("打开窗口")}</span>
                </button>
            </div>

            {creditsOpen ? ReactDOM.createPortal(
                <ThemedWindow
                    flushBody
                    height={620}
                    icon={creditsIcon}
                    id="creditsWindow"
                    title={skyT("贡献名单")}
                    width={860}
                    onClose={closeCredits}
                >
                    <CreditsWindow />
                </ThemedWindow>,
                document.body
            ) : null}
        </div>
    );
};

export {AboutTab};
