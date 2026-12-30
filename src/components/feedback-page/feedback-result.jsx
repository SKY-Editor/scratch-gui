/**
 * 反馈提交后的结果视图。
 *
 * 表单提交并拉起系统邮件客户端后，表单窗口会立即关闭，在反馈窗口 / 独立反馈页
 * 中显示本视图：确认已自动拉起邮件、保留「修改内容」与「手动拉起邮件」入口，
 * 并在提示文案内提供「复制邮件内容」兜底。每次提交都会重新挂载本组件，先播放
 * 打勾按压动画，并在动画接近结束时再自动拉起系统邮件客户端。
 */
import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useRef, useState} from 'react';

import {copyText, openMailto} from './feedback-email.js';
import styles from './feedback-page.css';
import {t as skyT} from '../../Theme/sky-editor/lib/i18n.js';

const MAIL_ICON = (
    <svg
        width="16"
        height="16"
        viewBox="0 0 16 16"
        aria-hidden="true"
    >
        <rect
            x="1.7"
            y="3.2"
            width="12.6"
            height="9.6"
            rx="1.8"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
        />
        <path
            d="M2.4 4.6 8 8.8l5.6-4.2"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
        />
    </svg>
);

const CHECK_ICON = (
    <svg
        width="18"
        height="18"
        viewBox="0 0 18 18"
        aria-hidden="true"
    >
        <path
            className={styles.resultCheckPath}
            d="m4.2 9.2 3.1 3.1 6.5-6.7"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            pathLength="1"
        />
    </svg>
);

// 打勾按压动画延迟 80ms 开始、总时长 1000ms；在动画快要播完时（距页面出现约 960ms）拉起系统邮件客户端。
const MAILTO_OPEN_DELAY_MS = 960;

const FeedbackResult = ({result, onEdit}) => {
    const [copiedBody, setCopiedBody] = useState(false);
    const headingRef = useRef(null);
    const copyTimerRef = useRef(null);
    const mailTimerRef = useRef(null);

    useEffect(() => {
        if (headingRef.current) headingRef.current.focus();
        if (result && result.mailto) {
            mailTimerRef.current = window.setTimeout(() => {
                mailTimerRef.current = null;
                openMailto(result.mailto);
            }, MAILTO_OPEN_DELAY_MS);
        }
        return () => {
            if (mailTimerRef.current) window.clearTimeout(mailTimerRef.current);
            if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
        };
    }, [result]);

    const clearPendingMailto = useCallback(() => {
        if (mailTimerRef.current) {
            window.clearTimeout(mailTimerRef.current);
            mailTimerRef.current = null;
        }
    }, []);

    const handleReopen = useCallback(() => {
        clearPendingMailto();
        if (result && result.mailto) openMailto(result.mailto);
    }, [clearPendingMailto, result]);

    const handleCopyBody = useCallback(() => {
        if (!result || !result.body) return;
        copyText(result.body).then(() => {
            setCopiedBody(true);
            if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
            copyTimerRef.current = window.setTimeout(() => setCopiedBody(false), 1800);
        });
    }, [result]);

    const handleEdit = useCallback(() => {
        clearPendingMailto();
        if (onEdit) onEdit();
    }, [clearPendingMailto, onEdit]);

    return (
        <section
            className={styles.resultCard}
            data-sky-feedback-result-card=""
            aria-labelledby="sky-feedback-result-title"
        >
            <div className={styles.resultHead}>
                <div
                    className={styles.resultIcon}
                    aria-hidden="true"
                >
                    {CHECK_ICON}
                </div>
                <h2
                    id="sky-feedback-result-title"
                    className={styles.resultTitle}
                    ref={headingRef}
                    tabIndex={-1}
                >{skyT('已自动拉起您的系统邮件')}</h2>
            </div>

            <div className={styles.resultLetter}>
                <p
                    className={styles.resultThanks}
                    data-sky-feedback-thanks=""
                >{skyT('感谢反馈')}</p>
                <p
                    className={styles.resultSignature}
                    data-sky-feedback-signature=""
                >{skyT('—— SKY Studio &SKYEditor 团队')}</p>
            </div>

            <p className={styles.resultHint}>
                {skyT('如果没有自动打开邮件客户端，可点击「打开邮件客户端」重试，或')}
                <button
                    type="button"
                    className={styles.resultInlineButton}
                    onClick={handleCopyBody}
                    data-sky-feedback-copy=""
                >{copiedBody ? skyT('已复制邮件内容') : skyT('复制邮件内容')}</button>
                {skyT('后手动发送。')}
            </p>

            <div className={styles.resultActions}>
                <button
                    type="button"
                    className={`${styles.secondary} ${styles.formButton}`}
                    onClick={handleEdit}
                    data-sky-feedback-edit=""
                >{skyT('修改内容')}</button>
                <button
                    type="button"
                    className={`${styles.primary} ${styles.formButton}`}
                    onClick={handleReopen}
                    data-sky-feedback-reopen=""
                >
                    {MAIL_ICON}
                    {skyT('手动拉起邮件')}
                </button>
            </div>
        </section>
    );
};

FeedbackResult.propTypes = {
    result: PropTypes.shape({
        body: PropTypes.string,
        mailto: PropTypes.string
    }).isRequired,
    onEdit: PropTypes.func
};

FeedbackResult.defaultProps = {
    onEdit: null
};

export default FeedbackResult;
