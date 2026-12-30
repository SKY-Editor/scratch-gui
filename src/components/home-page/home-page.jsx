import classNames from 'classnames';
import PropTypes from 'prop-types';
import React from 'react';

import styles from './home-page.css';

const NewProjectIcon = () => (
    <svg
        aria-hidden="true"
        height="16"
        viewBox="0 0 16 16"
        width="16"
    >
        <path
            d="M9 1.5H4.2A1.7 1.7 0 0 0 2.5 3.2v9.6a1.7 1.7 0 0 0 1.7 1.7h7.6a1.7 1.7 0 0 0 1.7-1.7V6"
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
            strokeWidth="1.2"
        />
        <path
            d="M11.4 1.6v4M9.4 3.6h4"
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
            strokeWidth="1.2"
        />
    </svg>
);

const OpenProjectIcon = () => (
    <svg
        aria-hidden="true"
        height="16"
        viewBox="0 0 16 16"
        width="16"
    >
        <path
            d="M1.8 12.4V4.6a1 1 0 0 1 1-1h3.1l1.3 1.6h5a1 1 0 0 1 1 1v6.2a1 1 0 0 1-1 1H2.8a1 1 0 0 1-1-1z"
            fill="none"
            stroke="currentColor"
            strokeLinejoin="round"
            strokeWidth="1.2"
        />
        <path
            d="M8 12V7.4M6.2 9.2 8 7.4l1.8 1.8"
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.2"
        />
    </svg>
);

const ClockIcon = () => (
    <svg
        aria-hidden="true"
        height="16"
        viewBox="0 0 16 16"
        width="16"
    >
        <circle
            cx="8"
            cy="8"
            fill="none"
            r="6"
            stroke="currentColor"
            strokeWidth="1.2"
        />
        <path
            d="M8 4.6V8l2.6 1.7"
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.2"
        />
    </svg>
);

const ProjectFileIcon = () => (
    <svg
        aria-hidden="true"
        height="16"
        viewBox="0 0 16 16"
        width="16"
    >
        <path
            d="M3.4 1.8h6.4l2.8 2.8v9.6H3.4z"
            fill="none"
            stroke="currentColor"
            strokeLinejoin="round"
            strokeWidth="1.2"
        />
        <path
            d="M9.6 1.9v2.8H12.3"
            fill="none"
            stroke="currentColor"
            strokeLinejoin="round"
            strokeWidth="1.2"
        />
    </svg>
);

/**
 * SKYEditor 首页（仿 VS Code 欢迎页）。
 *
 * 这是从备份 DOM/CSS 恢复的原设计，不再使用之前重做的大标题工作台。
 * 页面现在放在 GUI 主内容区里，通过绝对定位占满项目标签栏以下区域；
 * 编辑器内容由 gui.css 在首页激活时隐藏，Dock 保持可见、可操作。
 */
class HomePage extends React.Component {
    constructor (props) {
        super(props);
        this.handleNewProject = this.handleNewProject.bind(this);
        this.handlePickFile = this.handlePickFile.bind(this);
        this.handleFileChange = this.handleFileChange.bind(this);
        this.handleShowRecent = this.handleShowRecent.bind(this);
        this.handleOpenRecent = this.handleOpenRecent.bind(this);
        this.setFileInput = this.setFileInput.bind(this);
        this.setRecentSection = this.setRecentSection.bind(this);
        this.flashTimer = null;
    }

    componentWillUnmount () {
        if (this.flashTimer) {
            clearTimeout(this.flashTimer);
            this.flashTimer = null;
        }
    }

    handleNewProject () {
        if (this.props.onNewProject) this.props.onNewProject();
    }

    handlePickFile () {
        if (this.fileInput) this.fileInput.click();
    }

    handleFileChange (event) {
        const file = event.target.files && event.target.files[0];
        // 清空 value，保证连续两次选同一个文件也能触发 change
        event.target.value = '';
        if (file && this.props.onOpenProjectFile) this.props.onOpenProjectFile(file);
    }

    handleOpenRecent (event) {
        const tabId = event.currentTarget.dataset.tabId;
        if (tabId && this.props.onSelectTab) this.props.onSelectTab(tabId);
    }

    handleShowRecent () {
        const section = this.recentSection;
        if (!section) return;
        const reduceMotion = window.matchMedia &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        section.scrollIntoView({
            behavior: reduceMotion ? 'auto' : 'smooth',
            block: 'nearest'
        });
        section.classList.remove(styles.recentFlash);
        // 重启动画：强制一次回流后再加类
        void section.offsetWidth;
        section.classList.add(styles.recentFlash);
        if (this.flashTimer) clearTimeout(this.flashTimer);
        this.flashTimer = setTimeout(() => {
            if (this.recentSection) this.recentSection.classList.remove(styles.recentFlash);
        }, 1300);
    }

    setFileInput (node) {
        this.fileInput = node;
    }

    setRecentSection (node) {
        this.recentSection = node;
    }

    render () {
        const {activeId, hasDock, projectTabs} = this.props;
        return (
            <div
                className={classNames(
                    styles.home,
                    hasDock ? styles.homeWithDock : null
                )}
                data-sky-home-page=""
            >
                <input
                    accept={'.sb3,.sb2,.sb,.star,.rj,.rj2,.rj3,.ocb,.skye,.skye3d'}
                    className={styles.fileInput}
                    onChange={this.handleFileChange}
                    ref={this.setFileInput}
                    type={'file'}
                />
                <div className={styles.scroll}>
                    <div className={styles.inner}>
                        <h1 className={styles.title}>{'SKYEditor'}</h1>
                        <div className={styles.columns}>
                            <section className={styles.mainColumn}>
                                <h2 className={styles.sectionTitle}>{'启动'}</h2>
                                <ul className={styles.actionList}>
                                    <li>
                                        <button
                                            className={styles.action}
                                            type={'button'}
                                            onClick={this.handleNewProject}
                                        >
                                            <span
                                                aria-hidden="true"
                                                className={styles.actionIcon}
                                            >
                                                <NewProjectIcon />
                                            </span>
                                            <span className={styles.actionText}>{'新建项目'}</span>
                                        </button>
                                    </li>
                                    <li>
                                        <button
                                            className={styles.action}
                                            type={'button'}
                                            onClick={this.handlePickFile}
                                        >
                                            <span
                                                aria-hidden="true"
                                                className={styles.actionIcon}
                                            >
                                                <OpenProjectIcon />
                                            </span>
                                            <span className={styles.actionText}>
                                                {'从电脑打开项目'}
                                            </span>
                                        </button>
                                    </li>
                                    <li>
                                        <button
                                            className={styles.action}
                                            type={'button'}
                                            onClick={this.handleShowRecent}
                                        >
                                            <span
                                                aria-hidden="true"
                                                className={styles.actionIcon}
                                            >
                                                <ClockIcon />
                                            </span>
                                            <span className={styles.actionText}>{'最近项目'}</span>
                                        </button>
                                    </li>
                                </ul>
                            </section>
                            <section
                                className={styles.sideColumn}
                                ref={this.setRecentSection}
                            >
                                <h2 className={styles.sectionTitle}>{'最近项目'}</h2>
                                {projectTabs.length > 0 ? (
                                    <ul className={styles.recentList}>
                                        {projectTabs.map(tab => (
                                            <li key={tab.id}>
                                                <button
                                                    className={styles.recentItem}
                                                    data-tab-id={tab.id}
                                                    onClick={this.handleOpenRecent}
                                                    title={tab.title || '未命名作品'}
                                                    type={'button'}
                                                >
                                                    <span
                                                        aria-hidden="true"
                                                        className={styles.recentIcon}
                                                    >
                                                        <ProjectFileIcon />
                                                    </span>
                                                    <span className={styles.recentName}>
                                                        {tab.title || '未命名作品'}
                                                    </span>
                                                    {tab.dirty ? (
                                                        <span
                                                            className={styles.recentDirty}
                                                            title={'有未保存的修改'}
                                                        />
                                                    ) : null}
                                                    {tab.id === activeId ? (
                                                        <span className={styles.recentActive}>
                                                            {'当前'}
                                                        </span>
                                                    ) : null}
                                                </button>
                                            </li>
                                        ))}
                                    </ul>
                                ) : (
                                    <p className={styles.empty}>{'暂无最近项目。'}</p>
                                )}
                            </section>
                        </div>
                    </div>
                </div>
            </div>
        );
    }
}

HomePage.propTypes = {
    activeId: PropTypes.string,
    hasDock: PropTypes.bool,
    onNewProject: PropTypes.func,
    onOpenProjectFile: PropTypes.func,
    onSelectTab: PropTypes.func,
    projectTabs: PropTypes.arrayOf(PropTypes.shape({
        id: PropTypes.string,
        title: PropTypes.string,
        dirty: PropTypes.bool
    }))
};

HomePage.defaultProps = {
    hasDock: false,
    projectTabs: []
};

export default HomePage;
