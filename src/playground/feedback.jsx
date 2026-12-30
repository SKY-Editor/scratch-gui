/**
 * 独立反馈页（feedback.html）
 * 作品页、无效嵌入页等编辑器之外的反馈入口都跳到这里；
 * 内容与编辑器里的反馈窗口同源（FeedbackPage）。
 */
import React from 'react';

import FeedbackPage from '../components/feedback-page/feedback-page.jsx';
import {BUG_CATEGORIES} from '../components/feedback-page/feedback-email.js';
import styles from '../components/feedback-page/feedback-page.css';
import render from './app-target';

// 独立页面没有编辑器框架写 <html data-ui-dark>，这里按系统偏好决定明暗，
// 保证与 SE 的深色 / 浅色观感一致。
const applyTheme = () => {
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    if (prefersDark) document.documentElement.setAttribute('data-ui-dark', 'true');
    document.body.style.margin = '0';
    document.body.style.background = prefersDark ? '#15181d' : '#f2f5f9';
};

applyTheme();

// 支持外部入口通过 ?create=1&category=... 直接打开创建反馈表单并预填问题位置
const feedbackParams = new URLSearchParams(window.location.search);
const requestedCategory = feedbackParams.get('category') || '';
const initialFormValues = BUG_CATEGORIES.includes(requestedCategory) ? {category: requestedCategory} : null;
const autoCreateForm = feedbackParams.get('create') === '1';

render((
    <div className={styles.standalone}>
        <FeedbackPage
            autoCreateForm={autoCreateForm}
            initialFormValues={initialFormValues}
        />
    </div>
));
