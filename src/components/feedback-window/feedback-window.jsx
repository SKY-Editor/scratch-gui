import PropTypes from 'prop-types';
import React from 'react';

import ThemedWindow from '../tw-themed-window/themed-window.jsx';
import FeedbackPage from '../feedback-page/feedback-page.jsx';
import feedbackIcon from './feedback-icon.svg';

// 反馈窗口：编辑器里点「SKYEditor 反馈」打开。
// 外壳交给 ThemedWindow（SKYEditor 主题 = Win11 窗口，TurboWarp 等主题 = 官方弹窗），
// 内容统一是 FeedbackPage，和独立页面 feedback.html 完全同源。
// 点「创建反馈」会通过 onOpenForm 另开 FeedbackFormWindow，不在本窗口里切换视图。
const FeedbackWindow = ({onClose, onOpenForm, onEditResult, result}) => (
    <ThemedWindow
        id="feedbackWindow"
        title={'反馈'}
        icon={feedbackIcon}
        width={680}
        height={470}
        onClose={onClose}
        disableMaximize
        flushBody
    >
        <div
            style={{
                height: '100%',
                overflow: 'auto',
                boxSizing: 'border-box'
            }}
            data-sky-feedback-window-scroll="main"
        >
            <FeedbackPage
                compact
                result={result}
                onCreateFeedback={onOpenForm}
                onEditResult={onEditResult}
            />
        </div>
    </ThemedWindow>
);

FeedbackWindow.propTypes = {
    onClose: PropTypes.func.isRequired,
    onOpenForm: PropTypes.func.isRequired,
    onEditResult: PropTypes.func.isRequired,
    result: PropTypes.shape({
        body: PropTypes.string,
        mailto: PropTypes.string,
        payload: PropTypes.object,
        submissionId: PropTypes.string,
        subject: PropTypes.string,
        to: PropTypes.string
    })
};

FeedbackWindow.defaultProps = {
    result: null
};

export default FeedbackWindow;
