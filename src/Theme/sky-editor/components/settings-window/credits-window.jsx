/**
 * 贡献名单窗口。
 *
 * 名单按项目实际情况维护：开发者、协助工具、其他编辑器。
 * 开发者带个人主页链接；协助工具与其他编辑器在收录官网的情况下可直接点击跳转，
 * 尚未确认官网的项目保持纯文本（不渲染为链接）。
 */
import React from 'react';
import PropTypes from 'prop-types';

import SkyScrollContainer from '../../../../components/sky-scrollbar/sky-scroll-container.jsx';
import {APP_NAME} from '../../../../lib/brand.js';
import styles from './credits-window.css';
import {t as skyT} from '../../lib/i18n.js';

const developer = {
    mark: '科',
    name: '科研swr',
    role: 'SKYEditor 唯一开发人员',
    homepage: {
        label: 'Bilibili',
        href: 'https://space.bilibili.com/2106027047'
    }
};

const assistants = [
    {name: 'DeepSeekHarness', href: 'https://www.deepseek.com/harness/'},
    {name: 'WorkBuddy', href: 'https://www.workbuddy.cn'},
    {name: 'TRAE', href: 'https://www.trae.cn'},
    {name: '豆包', href: 'https://www.doubao.com'},
    {name: 'Marvis', href: 'https://marvis.qq.com'}
];

const editors = [
    {name: 'Scratch', href: 'https://scratch.mit.edu'},
    {name: 'TurboWarp', href: 'https://turbowarp.org'},
    {name: 'PenguinMod', href: 'https://penguinmod.com'},
    {name: 'Gandi', href: 'https://www.ccw.site/'},
    {name: 'Gandi 3', href: 'https://gandi.kuke.ink/'},
    {name: '02Engine', href: 'https://02engine.org'},
    {name: 'ClipCC', href: 'https://codingclip.com'},
    {name: 'AstraEditor', href: 'https://editors.astras.top/'},
    {name: 'MistWarp', href: 'https://warp.mistium.com'},
    {name: 'Bilup', href: 'https://www.bilup.org'},
    {name: 'RemixWarp', href: 'https://remixwarp.top'},
    {name: 'CYSOEditor'},
    {name: 'OcbEditor', href: 'https://ocbe.cc.cd/'},
    {name: 'Start Editor'},
    {name: 'PointerEditor', href: 'https://peditor.ctspace.xyz'}
];

const ExternalIcon = ({className}) => (
    <svg
        aria-hidden="true"
        className={className || styles.chipExternal}
        focusable="false"
        viewBox="0 0 10 10"
    >
        <path
            d="M5.9 1.2h2.9v2.9M8.8 1.2 5.1 4.9M8 5.7v2.5a.6.6 0 0 1-.6.6H1.8a.6.6 0 0 1-.6-.6V2.7a.6.6 0 0 1 .6-.6h2.4"
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.1"
        />
    </svg>
);

ExternalIcon.propTypes = {
    className: PropTypes.string
};

const Chip = ({className, href, name, children}) => {
    const label = (
        <React.Fragment>
            {children}
            <span className={styles.chipName}>{name}</span>
            {href ? <ExternalIcon /> : null}
        </React.Fragment>
    );

    if (!href) {
        return <span className={className}>{label}</span>;
    }

    return (
        <a
            className={`${className} ${styles.chipLink}`}
            href={href}
            rel="noopener noreferrer"
            target="_blank"
            title={skyT("打开 {p0} 官网", {p0: name})}
        >
            {label}
        </a>
    );
};

Chip.propTypes = {
    children: PropTypes.node,
    className: PropTypes.string,
    href: PropTypes.string,
    name: PropTypes.string.isRequired
};

const CreditsWindow = () => (
    <div className={styles.creditsWindow}>
        <header className={styles.header}>
            <span className={styles.eyebrow}>{'CREDITS'}</span>
            <h1 className={styles.title}>{skyT("贡献名单")}</h1>
            <p className={styles.intro}>
                {skyT("{p0} 由科研swr 与 AI 工具共同开发，并受益于以下开源编辑器项目。", {p0: APP_NAME})}
            </p>
        </header>
        <SkyScrollContainer
            className={styles.scrollView}
            contentGap={14}
            mode="hover"
            style={{flex: '1 1 auto'}}
            wrapClassName={styles.scrollWrap}
        >
            <div className={styles.content}>
                <section className={styles.section}>
                    <div className={styles.sectionHeader}>
                        <h2>{skyT("开发者")}</h2>
                        <span className={styles.sectionHint}>{skyT("1 人")}</span>
                    </div>
                    <div className={styles.developerCard}>
                        <span
                            aria-hidden="true"
                            className={styles.developerMark}
                        >
                            {developer.mark}
                        </span>
                        <div className={styles.developerInfo}>
                            <div className={styles.developerName}>{developer.name}</div>
                            <div className={styles.developerRole}>{developer.role}</div>
                        </div>
                        <span className={styles.developerBadge}>{skyT("开发者")}</span>
                        <a
                            className={styles.developerLink}
                            href={developer.homepage.href}
                            rel="noopener noreferrer"
                            target="_blank"
                            title={developer.homepage.href}
                        >
                            <span>{developer.homepage.label}</span>
                            <ExternalIcon className={styles.developerLinkIcon} />
                        </a>
                    </div>
                </section>

                <section className={styles.section}>
                    <div className={styles.sectionHeader}>
                        <h2>{skyT("协助")}</h2>
                        <span className={styles.sectionHint}>{skyT("AI 工具")}</span>
                    </div>
                    <div className={styles.toolGrid}>
                        {assistants.map(tool => (
                            <Chip
                                className={styles.toolChip}
                                href={tool.href}
                                key={tool.name}
                                name={tool.name}
                            >
                                <span
                                    aria-hidden="true"
                                    className={styles.toolDot}
                                />
                            </Chip>
                        ))}
                    </div>
                </section>

                <section className={styles.section}>
                    <div className={styles.sectionHeader}>
                        <h2>{skyT("其他编辑器")}</h2>
                        <span className={styles.sectionHint}>{skyT("按项目发布顺序")}</span>
                    </div>
                    <div className={styles.projectGrid}>
                        {editors.map(editor => (
                            <Chip
                                className={styles.projectChip}
                                href={editor.href}
                                key={editor.name}
                                name={editor.name}
                            />
                        ))}
                    </div>
                </section>

                <p className={styles.note}>
                    {skyT("编辑器与工具名称可点击进入对应官网；少量项目暂无公开官网，仅列名称。")}
                </p>
            </div>
        </SkyScrollContainer>
    </div>
);

export default CreditsWindow;
