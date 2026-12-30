import PropTypes from 'prop-types';
import React from 'react';

import ThemedWindow from '../tw-themed-window/themed-window.jsx';
import FeedbackForm from '../feedback-page/feedback-form.jsx';
import feedbackIcon from './feedback-icon.svg';

// 创建反馈窗口：反馈窗口里点「创建反馈」后另开一个独立窗口。
// 高度按完整表单预留并随编辑器视口高度收敛，默认尺寸下表单内容不需要滚动；
// 窗口管理器负责与反馈窗口的焦点、层级和最小化。
const getFormWindowHeight = () => {
    if (typeof window === 'undefined') return 760;
    return Math.max(560, Math.min(760, window.innerHeight - 84));
};

const FeedbackFormWindow = ({initialValues, onClose, onSubmitted}) => (
    <ThemedWindow
        id="feedbackFormWindow"
        title={'创建反馈'}
        icon={feedbackIcon}
        width={760}
        height={getFormWindowHeight()}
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
            data-sky-feedback-window-scroll="form"
        >
            <FeedbackForm
                compact
                initialValues={initialValues}
                onBack={onClose}
                onSubmit={onSubmitted}
            />
        </div>
    </ThemedWindow>
);

FeedbackFormWindow.propTypes = {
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
    onClose: PropTypes.func.isRequired,
    onSubmitted: PropTypes.func.isRequired
};

FeedbackFormWindow.defaultProps = {
    initialValues: null
};

export default FeedbackFormWindow;
