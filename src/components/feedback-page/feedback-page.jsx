import classNames from 'classnames';
import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useRef, useState} from 'react';
import ReactDOM from 'react-dom';

import FeedbackForm from './feedback-form.jsx';
import FeedbackResult from './feedback-result.jsx';
import styles from './feedback-page.css';
import {copyText, FEEDBACK_BILIBILI_URL, FEEDBACK_EMAIL} from './feedback-email.js';
import {t as skyT} from '../../Theme/sky-editor/lib/i18n.js';

/**
 * SKYEditor 反馈页内容。
 * 同一份组件两处使用：
 *   1. 编辑器里由 FeedbackWindow 装进 Win11 窗口；点「创建反馈」由外部再开一个独立的表单窗口；
 *   2. 独立页面 feedback.html（作品页、无效嵌入页等外部入口跳转过来）；点「创建反馈」在当前页面上弹出表单窗口。
 * 页面提供「创建反馈」表单（填写后通过默认邮件客户端发往官方邮箱），
 * 以及官方邮箱、B 站私信两个直接联系渠道。纯色、无渐变，跟随 SKYEditor 明暗皮肤。
 */

export {FEEDBACK_EMAIL, FEEDBACK_BILIBILI_URL};

const MAIL_ICON = (
    <svg
        width="18"
        height="18"
        viewBox="0 0 18 18"
        aria-hidden="true"
    >
        <rect
            x="1.6"
            y="3.4"
            width="14.8"
            height="11.2"
            rx="2"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
        />
        <path
            d="M2.6 5.2 9 9.9l6.4-4.7"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
        />
    </svg>
);

const CHAT_ICON = (
    <svg
        width="18"
        height="18"
        viewBox="0 0 18 18"
        aria-hidden="true"
    >
        <path
            d="M2 9.2c0-3.4 3.1-6 7-6s7 2.6 7 6-3.1 6-7 6c-.8 0-1.6-.1-2.3-.3L3.4 16l.7-3.1C2.8 11.8 2 10.6 2 9.2Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinejoin="round"
        />
        <circle
            cx="6.4"
            cy="9.2"
            r="0.9"
            fill="currentColor"
        />
        <circle
            cx="9"
            cy="9.2"
            r="0.9"
            fill="currentColor"
        />
        <circle
            cx="11.6"
            cy="9.2"
            r="0.9"
            fill="currentColor"
        />
    </svg>
);

const CREATE_ICON = (
    <svg
        width="16"
        height="16"
        viewBox="0 0 16 16"
        aria-hidden="true"
    >
        <path
            d="M3 8h10M8 3v10"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
        />
    </svg>
);

const FeedbackPage = ({
    compact,
    onCreateFeedback,
    onEditResult,
    result,
    autoCreateForm,
    initialFormValues
}) => {
    const [copied, setCopied] = useState(false);
    const [standaloneFormOpen, setStandaloneFormOpen] = useState(!!autoCreateForm && !onCreateFeedback);
    const [standaloneFormInitialValues, setStandaloneFormInitialValues] = useState(initialFormValues || null);
    const [standaloneResult, setStandaloneResult] = useState(null);
    const createButtonRef = useRef(null);
    const activeResult = result || standaloneResult;

    const handleCopyEmail = useCallback(() => {
        copyText(FEEDBACK_EMAIL).then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1600);
        });
    }, []);

    const handleOpenForm = useCallback(() => {
        if (onCreateFeedback) {
            onCreateFeedback();
            return;
        }
        setStandaloneFormInitialValues(null);
        setStandaloneFormOpen(true);
    }, [onCreateFeedback]);

    const closeStandaloneForm = useCallback(() => {
        setStandaloneFormOpen(false);
        if (typeof window === 'undefined') return;
        window.requestAnimationFrame(() => {
            if (createButtonRef.current) createButtonRef.current.focus();
        });
    }, []);

    const handleStandaloneFormSubmit = useCallback(prepared => {
        setStandaloneFormOpen(false);
        setStandaloneFormInitialValues(null);
        setStandaloneResult(prepared);
    }, []);

    const handleEditActiveResult = useCallback(() => {
        if (!activeResult) return;
        if (onEditResult) {
            onEditResult(activeResult.payload);
            return;
        }
        setStandaloneFormInitialValues(activeResult.payload || null);
        setStandaloneFormOpen(true);
    }, [activeResult, onEditResult]);

    const handleModalBackdropClick = useCallback(event => {
        if (event.target === event.currentTarget) closeStandaloneForm();
    }, [closeStandaloneForm]);

    useEffect(() => {
        if (!standaloneFormOpen || typeof document === 'undefined') return;
        const handleKeyDown = event => {
            if (event.key === 'Escape') closeStandaloneForm();
        };
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        window.addEventListener('keydown', handleKeyDown);
        return () => {
            document.body.style.overflow = previousOverflow;
            window.removeEventListener('keydown', handleKeyDown);
        };
    }, [standaloneFormOpen, closeStandaloneForm]);

    const standaloneFormModal = standaloneFormOpen && typeof document !== 'undefined' ? ReactDOM.createPortal(
        <div
            className={styles.modalBackdrop}
            data-sky-feedback-modal=""
            onClick={handleModalBackdropClick}
        >
            <div
                className={styles.modalWindow}
                data-sky-feedback-modal-window=""
                role="dialog"
                aria-modal="true"
                aria-labelledby="sky-feedback-form-title"
            >
                <FeedbackForm
                    compact
                    initialValues={standaloneFormInitialValues}
                    onBack={closeStandaloneForm}
                    onSubmit={handleStandaloneFormSubmit}
                />
            </div>
        </div>,
        document.body
    ) : null;

    if (activeResult) {
        return (
            <React.Fragment>
                <div
                    className={classNames(styles.page, styles.resultView, compact && styles.pageCompact)}
                    data-sky-feedback-page=""
                    data-sky-feedback-page-view="result"
                    data-sky-feedback-result=""
                >
                    <FeedbackResult
                        key={activeResult.submissionId || activeResult.mailto || 'feedback-result'}
                        result={activeResult}
                        onEdit={handleEditActiveResult}
                    />
                </div>
                {standaloneFormModal}
            </React.Fragment>
        );
    }

    return (
        <React.Fragment>
            <div
                className={compact ? `${styles.page} ${styles.pageCompact}` : styles.page}
                data-sky-feedback-page=""
                data-sky-feedback-page-view="main"
            >
                <header className={styles.header}>
                    <div className={styles.headerRow}>
                        <div className={styles.headerMain}>
                            <div className={styles.eyebrow}>
                                <span
                                    className={styles.dot}
                                    aria-hidden="true"
                                />
                                {skyT('SKYEditor · 反馈')}
                            </div>
                            <h1 className={styles.title}>{skyT('有问题，直接找我们')}</h1>
                            <p className={styles.subtitle}>
                                {skyT('遇到 bug、想要新功能，或者觉得哪里可以更好用，都可以通过下面任意一个官方渠道告诉我们。也可以点击「创建反馈」填写表单，通过邮件发送给我们。')}
                            </p>
                        </div>
                        <button
                            type="button"
                            className={styles.createButton}
                            onClick={handleOpenForm}
                            ref={createButtonRef}
                            data-sky-feedback-create=""
                        >
                            {CREATE_ICON}
                            {skyT('创建反馈')}
                        </button>
                    </div>
                </header>

                <div className={styles.channels}>
                    <section className={styles.card}>
                        <div className={styles.cardHead}>
                            <span className={styles.cardIcon}>{MAIL_ICON}</span>
                            <div className={styles.cardText}>
                                <h2 className={styles.cardTitle}>{skyT('官方邮箱')}</h2>
                                <p className={styles.cardHint}>{skyT('适合详细描述问题、附带截图或作品文件')}</p>
                            </div>
                        </div>
                        <p className={styles.value}>{FEEDBACK_EMAIL}</p>
                        <div className={styles.actions}>
                            <a
                                className={styles.primary}
                                href={
                                    `mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent(skyT('SKYEditor 反馈'))}`
                                }
                            >
                                {skyT('写邮件')}
                            </a>
                            <button
                                type="button"
                                className={styles.secondary}
                                onClick={handleCopyEmail}
                            >
                                {copied ? skyT('已复制') : skyT('复制邮箱')}
                            </button>
                        </div>
                    </section>

                    <section className={styles.card}>
                        <div className={styles.cardHead}>
                            <span className={styles.cardIcon}>{CHAT_ICON}</span>
                            <div className={styles.cardText}>
                                <h2 className={styles.cardTitle}>{skyT('B 站私信')}</h2>
                                <p className={styles.cardHint}>{skyT('适合快速提问、临时沟通，看到就会回')}</p>
                            </div>
                        </div>
                        <p className={styles.value}>{skyT('哔哩哔哩 · 官方账号')}</p>
                        <div className={styles.actions}>
                            <a
                                className={styles.primary}
                                href={FEEDBACK_BILIBILI_URL}
                                rel="noopener noreferrer"
                                target="_blank"
                            >
                                {skyT('打开私信')}
                            </a>
                        </div>
                    </section>
                </div>

                <footer className={styles.tips}>
                    <p className={styles.tipsTitle}>{skyT('带上这些信息，问题会解决得更快')}</p>
                    <ul className={styles.tipsList}>
                        <li>{skyT('出问题的页面与功能（编辑器 / 作品页 / 设置 …）')}</li>
                        <li>{skyT('复现步骤，能稳定复现最好')}</li>
                        <li>{skyT('浏览器与操作系统版本')}</li>
                    </ul>
                </footer>
            </div>
            {standaloneFormModal}
        </React.Fragment>
    );
};

FeedbackPage.propTypes = {
    compact: PropTypes.bool,
    onCreateFeedback: PropTypes.func,
    onEditResult: PropTypes.func,
    result: PropTypes.shape({
        body: PropTypes.string,
        mailto: PropTypes.string,
        payload: PropTypes.object,
        submissionId: PropTypes.string,
        subject: PropTypes.string,
        to: PropTypes.string
    }),
    autoCreateForm: PropTypes.bool,
    initialFormValues: PropTypes.shape({
        category: PropTypes.string,
        contact: PropTypes.string,
        description: PropTypes.string,
        email: PropTypes.string,
        frequency: PropTypes.string,
        includeEnv: PropTypes.bool,
        title: PropTypes.string,
        type: PropTypes.string
    })
};

FeedbackPage.defaultProps = {
    compact: false,
    onCreateFeedback: null,
    onEditResult: null,
    result: null,
    autoCreateForm: false,
    initialFormValues: null
};

export default FeedbackPage;
