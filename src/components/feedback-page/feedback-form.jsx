/**
 * 「创建反馈」表单。
 *
 * 与反馈页同源：编辑器内的 FeedbackFormWindow 和独立页面 feedback.html 的弹窗都复用本组件。
 * 填写并校验通过后，会把内容整理成一封邮件并交由上层关闭表单窗口、在反馈窗口显示结果视图；
 * 系统邮件客户端由结果视图在打勾动画接近结束时拉起。
 */
import classNames from 'classnames';
import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useRef, useState} from 'react';

import {
    BUG_CATEGORIES,
    FEEDBACK_EMAIL,
    FEEDBACK_LIMITS,
    FEEDBACK_TYPES,
    FREQUENCY_OPTIONS,
    INITIAL_FEEDBACK_VALUES,
    buildFeedbackEmail,
    normalizeFeedbackValues,
    validateFeedbackForm
} from './feedback-email.js';
import styles from './feedback-page.css';
import {t as skyT} from '../../Theme/sky-editor/lib/i18n.js';

const BACK_ICON = (
    <svg
        width="16"
        height="16"
        viewBox="0 0 16 16"
        aria-hidden="true"
    >
        <path
            d="M9.8 3.2 5 8l4.8 4.8"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
        />
    </svg>
);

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

const CHEVRON_ICON = (
    <svg
        width="14"
        height="14"
        viewBox="0 0 14 14"
        aria-hidden="true"
    >
        <path
            d="m3.5 5.2 3.5 3.6 3.5-3.6"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
        />
    </svg>
);

const FIELD_ORDER = ['category', 'title', 'description', 'email', 'contact'];
let submissionSequence = 0;

const FeedbackForm = ({compact, onBack, initialValues, onSubmit}) => {
    const [values, setValues] = useState(() => {
        if (!initialValues) return {...INITIAL_FEEDBACK_VALUES};
        return {...INITIAL_FEEDBACK_VALUES, ...normalizeFeedbackValues(initialValues)};
    });
    const [errors, setErrors] = useState({});

    const categoryRef = useRef(null);
    const titleRef = useRef(null);
    const descriptionRef = useRef(null);
    const emailRef = useRef(null);
    const contactRef = useRef(null);

    useEffect(() => {
        if (categoryRef.current) categoryRef.current.focus();
    }, []);

    const updateField = useCallback((name, value) => {
        setValues(prev => ({...prev, [name]: value}));
        setErrors(prev => {
            if (!prev[name]) return prev;
            const next = {...prev};
            delete next[name];
            return next;
        });
    }, []);

    const handleFieldChange = useCallback(event => {
        const target = event.target;
        const value = target.type === 'checkbox' ? target.checked : target.value;
        updateField(target.name, value);
    }, [updateField]);

    const handleTypeClick = useCallback(event => {
        if (!event.target || !event.target.closest) return;
        const button = event.target.closest('button[data-feedback-type]');
        if (!button) return;
        updateField('type', button.getAttribute('data-feedback-type'));
    }, [updateField]);

    const handleSubmit = useCallback(event => {
        event.preventDefault();
        const normalized = normalizeFeedbackValues(values);
        const nextErrors = validateFeedbackForm(normalized);
        setErrors(nextErrors);

        const firstInvalid = FIELD_ORDER.find(name => nextErrors[name]);
        if (firstInvalid) {
            const refs = {
                category: categoryRef,
                title: titleRef,
                description: descriptionRef,
                email: emailRef,
                contact: contactRef
            };
            if (refs[firstInvalid].current) refs[firstInvalid].current.focus();
            return;
        }

        const email = buildFeedbackEmail(normalized, new Date());
        submissionSequence += 1;
        const submissionId = `${Date.now().toString(36)}-${submissionSequence.toString(36)}`;
        onSubmit({...email, payload: normalized, submissionId});
    }, [onSubmit, values]);

    return (
        <div
            className={classNames(styles.formView, compact && styles.formViewCompact)}
            data-sky-feedback-form="edit"
        >
            <div className={styles.formHeader}>
                <div className={styles.formTitleRow}>
                    <button
                        type="button"
                        className={styles.backButton}
                        onClick={onBack}
                    >
                        {BACK_ICON}
                        {skyT('返回反馈页')}
                    </button>
                    <h2
                        id="sky-feedback-form-title"
                        className={styles.formTitle}
                    >{skyT('创建反馈')}</h2>
                </div>
                <p className={styles.formIntro}>
                    {skyT('请尽量完整地填写下面的信息；带 * 的为必填项。')}
                </p>
            </div>

            <form
                className={styles.formCard}
                onSubmit={handleSubmit}
                noValidate
                aria-labelledby="sky-feedback-form-title"
            >
                <div className={styles.field}>
                    <span
                        className={styles.label}
                        id="sky-feedback-type-label"
                    >{skyT('反馈类型')}</span>
                    <div
                        className={styles.chips}
                        role="radiogroup"
                        aria-labelledby="sky-feedback-type-label"
                        onClick={handleTypeClick}
                    >
                        {FEEDBACK_TYPES.map(type => {
                            const active = values.type === type.id;
                            return (
                                <button
                                    key={type.id}
                                    type="button"
                                    role="radio"
                                    aria-checked={active}
                                    className={classNames(styles.chip, active && styles.chipActive)}
                                    data-feedback-type={type.id}
                                >
                                    {skyT(type.label)}
                                </button>
                            );
                        })}
                    </div>
                </div>

                <div className={styles.formRow}>
                    <div className={styles.field}>
                        <div className={styles.labelRow}>
                            <label
                                className={styles.label}
                                htmlFor="sky-feedback-category"
                            >
                                {skyT('出现问题的内容 / 位置')}
                                <span
                                    className={styles.requiredMark}
                                    aria-hidden="true"
                                >{' *'}</span>
                            </label>
                            <span className={styles.counter}>{skyT('必填')}</span>
                        </div>
                        <div className={styles.selectWrap}>
                            <select
                                id="sky-feedback-category"
                                name="category"
                                ref={categoryRef}
                                className={classNames(styles.select, errors.category && styles.controlError)}
                                value={values.category}
                                onChange={handleFieldChange}
                                aria-required="true"
                                aria-invalid={errors.category ? 'true' : 'false'}
                                aria-describedby={errors.category ? 'sky-feedback-category-error' : null}
                            >
                                <option value="">{skyT('请选择出现问题的内容 / 位置')}</option>
                                {BUG_CATEGORIES.map(category => (
                                    <option
                                        key={category}
                                        value={category}
                                    >{skyT(category)}</option>
                                ))}
                            </select>
                            <span
                                className={styles.selectChevron}
                                aria-hidden="true"
                            >{CHEVRON_ICON}</span>
                        </div>
                        {errors.category ? (
                            <span
                                id="sky-feedback-category-error"
                                className={styles.fieldError}
                                role="alert"
                            >
                                {skyT(errors.category)}
                            </span>
                        ) : null}
                    </div>

                    <div className={styles.field}>
                        <div className={styles.labelRow}>
                            <label
                                className={styles.label}
                                htmlFor="sky-feedback-frequency"
                            >
                                {skyT('复现频率')}
                                <span className={styles.optionalMark}>{skyT('（选填）')}</span>
                            </label>
                        </div>
                        <div className={styles.selectWrap}>
                            <select
                                id="sky-feedback-frequency"
                                name="frequency"
                                className={styles.select}
                                value={values.frequency}
                                onChange={handleFieldChange}
                            >
                                <option value="">{skyT('请选择（选填）')}</option>
                                {FREQUENCY_OPTIONS.map(option => (
                                    <option
                                        key={option.id}
                                        value={option.id}
                                    >{skyT(option.label)}</option>
                                ))}
                            </select>
                            <span
                                className={styles.selectChevron}
                                aria-hidden="true"
                            >{CHEVRON_ICON}</span>
                        </div>
                    </div>
                </div>

                <div className={styles.field}>
                    <div className={styles.labelRow}>
                        <label
                            className={styles.label}
                            htmlFor="sky-feedback-title"
                        >
                            {skyT('反馈标题')}
                            <span
                                className={styles.requiredMark}
                                aria-hidden="true"
                            >{' *'}</span>
                        </label>
                        <span className={styles.counter}>
                            {`${values.title.length} / ${FEEDBACK_LIMITS.TITLE_MAX}`}
                        </span>
                    </div>
                    <input
                        id="sky-feedback-title"
                        name="title"
                        ref={titleRef}
                        type="text"
                        className={classNames(styles.input, errors.title && styles.controlError)}
                        value={values.title}
                        maxLength={FEEDBACK_LIMITS.TITLE_MAX}
                        placeholder={skyT('用一句话概括问题，例如：拖动积木后位置偏移')}
                        onChange={handleFieldChange}
                        aria-required="true"
                        aria-invalid={errors.title ? 'true' : 'false'}
                        aria-describedby={errors.title ? 'sky-feedback-title-error' : null}
                    />
                    {errors.title ? (
                        <span
                            id="sky-feedback-title-error"
                            className={styles.fieldError}
                            role="alert"
                        >
                            {skyT(errors.title)}
                        </span>
                    ) : null}
                </div>

                <div className={styles.field}>
                    <div className={styles.labelRow}>
                        <label
                            className={styles.label}
                            htmlFor="sky-feedback-description"
                        >
                            {skyT('具体内容描述')}
                            <span
                                className={styles.requiredMark}
                                aria-hidden="true"
                            >{' *'}</span>
                        </label>
                        <span className={styles.counter}>
                            {`${values.description.length} / ${FEEDBACK_LIMITS.DESCRIPTION_MAX}`}
                        </span>
                    </div>
                    <textarea
                        id="sky-feedback-description"
                        name="description"
                        ref={descriptionRef}
                        className={classNames(styles.textarea, errors.description && styles.controlError)}
                        value={values.description}
                        maxLength={FEEDBACK_LIMITS.DESCRIPTION_MAX}
                        rows={5}
                        placeholder={skyT('请描述具体现象、复现步骤，以及期望结果与实际结果；如有报错提示也请一并粘贴在这里。')}
                        onChange={handleFieldChange}
                        aria-required="true"
                        aria-invalid={errors.description ? 'true' : 'false'}
                        aria-describedby={errors.description ? 'sky-feedback-description-error' : null}
                    />
                    {errors.description ? (
                        <span
                            id="sky-feedback-description-error"
                            className={styles.fieldError}
                            role="alert"
                        >
                            {skyT(errors.description)}
                        </span>
                    ) : null}
                </div>

                <div className={styles.formRow}>
                    <div className={styles.field}>
                        <div className={styles.labelRow}>
                            <label
                                className={styles.label}
                                htmlFor="sky-feedback-email"
                            >
                                {skyT('反馈者邮箱')}
                                <span
                                    className={styles.requiredMark}
                                    aria-hidden="true"
                                >{' *'}</span>
                            </label>
                        </div>
                        <input
                            id="sky-feedback-email"
                            name="email"
                            ref={emailRef}
                            type="email"
                            inputMode="email"
                            autoComplete="email"
                            className={classNames(styles.input, errors.email && styles.controlError)}
                            value={values.email}
                            maxLength={FEEDBACK_LIMITS.EMAIL_MAX}
                            placeholder="name@example.com"
                            onChange={handleFieldChange}
                            aria-required="true"
                            aria-invalid={errors.email ? 'true' : 'false'}
                            aria-describedby={errors.email ? 'sky-feedback-email-error' : null}
                        />
                        {errors.email ? (
                            <span
                                id="sky-feedback-email-error"
                                className={styles.fieldError}
                                role="alert"
                            >
                                {skyT(errors.email)}
                            </span>
                        ) : null}
                    </div>

                    <div className={styles.field}>
                        <div className={styles.labelRow}>
                            <label
                                className={styles.label}
                                htmlFor="sky-feedback-contact"
                            >
                                {skyT('其他联系方式')}
                                <span className={styles.optionalMark}>{skyT('（选填）')}</span>
                            </label>
                            <span className={styles.counter}>
                                {`${values.contact.length} / ${FEEDBACK_LIMITS.CONTACT_MAX}`}
                            </span>
                        </div>
                        <input
                            id="sky-feedback-contact"
                            name="contact"
                            ref={contactRef}
                            type="text"
                            className={classNames(styles.input, errors.contact && styles.controlError)}
                            value={values.contact}
                            maxLength={FEEDBACK_LIMITS.CONTACT_MAX}
                            placeholder={skyT('QQ / 微信 / B 站昵称等')}
                            onChange={handleFieldChange}
                            aria-invalid={errors.contact ? 'true' : 'false'}
                            aria-describedby={errors.contact ? 'sky-feedback-contact-error' : null}
                        />
                        {errors.contact ? (
                            <span
                                id="sky-feedback-contact-error"
                                className={styles.fieldError}
                                role="alert"
                            >
                                {skyT(errors.contact)}
                            </span>
                        ) : null}
                    </div>
                </div>

                <label
                    className={styles.checkRow}
                    htmlFor="sky-feedback-env"
                >
                    <input
                        id="sky-feedback-env"
                        name="includeEnv"
                        type="checkbox"
                        className={styles.checkbox}
                        checked={values.includeEnv}
                        onChange={handleFieldChange}
                    />
                    <span>
                        {skyT('附带运行环境信息（编辑器版本、页面地址、浏览器与系统），便于定位问题')}
                    </span>
                </label>

                <div className={styles.formNotice}>
                    <span className={styles.noticeIcon}>{MAIL_ICON}</span>
                    <span>
                        {skyT('提交后会打开系统默认邮件客户端，并自动填入表单内容，收件人为 {p0}。请在邮件客户端中确认并点击发送。', {p0: FEEDBACK_EMAIL})}
                    </span>
                </div>

                <div className={styles.formActions}>
                    <button
                        type="button"
                        className={classNames(styles.secondary, styles.formButton)}
                        onClick={onBack}
                    >
                        {skyT('取消')}
                    </button>
                    <button
                        type="submit"
                        className={classNames(styles.primary, styles.formButton)}
                    >
                        {MAIL_ICON}
                        {skyT('发送反馈')}
                    </button>
                </div>
            </form>
        </div>
    );
};

FeedbackForm.propTypes = {
    compact: PropTypes.bool,
    initialValues: PropTypes.shape({
        category: PropTypes.string,
        contact: PropTypes.string,
        description: PropTypes.string,
        email: PropTypes.string,
        frequency: PropTypes.string,
        includeEnv: PropTypes.bool,
        title: PropTypes.string,
        type: PropTypes.string
    }),
    onBack: PropTypes.func.isRequired,
    onSubmit: PropTypes.func.isRequired
};

FeedbackForm.defaultProps = {
    compact: false,
    initialValues: null
};

export default FeedbackForm;
