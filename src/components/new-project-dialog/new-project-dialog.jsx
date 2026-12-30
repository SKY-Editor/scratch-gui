import classNames from 'classnames';
import PropTypes from 'prop-types';
import React from 'react';

import styles from './new-project-dialog.css';

/**
 * 「新建项目」弹窗：把全部可用的新建格式收在一处。
 *
 * 除了文件菜单里的「新建」二级菜单（快速创建），编辑器里其它新建入口
 * （标签栏「+」、首页「新建项目」）都先弹这个窗，再按所选格式建标签。
 */
const FORMATS = [
    {
        kind: '2d',
        title: 'Scratch 项目',
        hint: '传统的 2D Scratch 项目',
        icon: (
            <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
                <rect
                    fill="none"
                    height="14"
                    rx="2"
                    stroke="currentColor"
                    strokeWidth="1.4"
                    width="18"
                    x="3"
                    y="5"
                />
                <path
                    d="M3 16.5h18M8 5v11.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.2"
                />
            </svg>
        )
    },
    {
        kind: '3d',
        title: '3D 项目',
        hint: '新的 3D 项目，兼容 OcbEditor',
        badge: '测试',
        icon: (
            <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
                <path
                    d="M12 2.8 20.4 7v10L12 21.2 3.6 17V7z"
                    fill="none"
                    stroke="currentColor"
                    strokeLinejoin="round"
                    strokeWidth="1.4"
                />
                <path
                    d="M3.8 7.1 12 11.5l8.2-4.4M12 11.5v9.5"
                    fill="none"
                    stroke="currentColor"
                    strokeLinejoin="round"
                    strokeWidth="1.2"
                />
            </svg>
        )
    },
    {
        kind: 'sky3d',
        title: 'SKY 3D',
        hint: '3D 引擎管内容，原版 Scratch 管界面，同一个舞台叠加',
        badge: '测试',
        icon: (
            <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
                <g transform="translate(0.6 3.4) scale(0.74)">
                    <path
                        d="M12 2.8 20.4 7v10L12 21.2 3.6 17V7z"
                        fill="none"
                        stroke="currentColor"
                        strokeLinejoin="round"
                        strokeWidth="1.8"
                    />
                    <path
                        d="M3.8 7.1 12 11.5l8.2-4.4M12 11.5v9.5"
                        fill="none"
                        stroke="currentColor"
                        strokeLinejoin="round"
                        strokeWidth="1.6"
                    />
                </g>
                <rect
                    fill="#ffffff"
                    height="7"
                    rx="1.4"
                    stroke="currentColor"
                    strokeWidth="1.3"
                    width="9"
                    x="13.6"
                    y="2.6"
                />
                <path
                    d="M13.8 5.6h8.6"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1"
                />
            </svg>
        )
    }
];

class NewProjectDialog extends React.Component {
    constructor (props) {
        super(props);
        this.handleKeyDown = this.handleKeyDown.bind(this);
        this.handleBackdrop = this.handleBackdrop.bind(this);
        this.handlePick = this.handlePick.bind(this);
    }

    componentDidMount () {
        document.addEventListener('keydown', this.handleKeyDown);
    }

    componentWillUnmount () {
        document.removeEventListener('keydown', this.handleKeyDown);
    }

    handleKeyDown (event) {
        if (event.key === 'Escape') {
            event.stopPropagation();
            this.props.onClose();
        }
    }

    handleBackdrop (event) {
        if (event.target === event.currentTarget) this.props.onClose();
    }

    handlePick (kind) {
        if (this.props.busy) return;
        this.props.onPick(kind);
    }

    render () {
        if (!this.props.open) return null;
        const {busy, onClose} = this.props;
        return (
            <div
                className={styles.overlay}
                data-sky-new-project-dialog=""
                onMouseDown={this.handleBackdrop}
            >
                <div
                    aria-labelledby={'sky-new-project-title'}
                    aria-modal={'true'}
                    className={styles.panel}
                    role={'dialog'}
                >
                    <div className={styles.header}>
                        <div>
                            <h2 className={styles.title} id={'sky-new-project-title'}>
                                {'新建项目'}
                            </h2>
                            <p className={styles.subtitle}>{'选择一种项目格式，在新标签页里开始'}</p>
                        </div>
                        <button
                            aria-label={'关闭'}
                            className={styles.close}
                            type={'button'}
                            onClick={onClose}
                        >
                            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                                <path
                                    d="M1 1l8 8M9 1L1 9"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeLinecap="round"
                                    strokeWidth="1.5"
                                />
                            </svg>
                        </button>
                    </div>

                    <div className={styles.formats}>
                        {FORMATS.map((format, index) => {
                            const blocked = busy || Boolean(format.disabled);
                            return (
                                <button
                                    key={format.kind}
                                    autoFocus={index === 0}
                                    className={classNames(styles.format, {
                                        [styles.formatBusy]: blocked,
                                        [styles.formatDisabled]: Boolean(format.disabled)
                                    })}
                                    disabled={blocked}
                                    type={'button'}
                                    onClick={() => this.handlePick(format.kind)}
                                >
                                    <span className={styles.formatIcon} aria-hidden="true">
                                        {format.icon}
                                    </span>
                                    <span className={styles.formatTitle}>
                                        {format.title}
                                        {format.badge ? (
                                            <span className={styles.badge}>{format.badge}</span>
                                        ) : null}
                                    </span>
                                    <span className={styles.formatHint}>{format.hint}</span>
                                </button>
                            );
                        })}
                    </div>
                </div>
            </div>
        );
    }
}

NewProjectDialog.propTypes = {
    busy: PropTypes.bool,
    onClose: PropTypes.func,
    onPick: PropTypes.func,
    open: PropTypes.bool
};

NewProjectDialog.defaultProps = {
    busy: false,
    open: false
};

export default NewProjectDialog;
