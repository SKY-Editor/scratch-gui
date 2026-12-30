import React from 'react';
import PropTypes from 'prop-types';
import {FormattedMessage} from 'react-intl';

import styles from './framerate-indicator.css';

const FramerateIndicator = ({framerate, interpolation, onClick}) => (
    <React.Fragment>
        {/* 固定输出「数字 + FPS」：FPS 是通用缩写，不随界面语言翻译；
            任何帧率（30 / 60 / 自定义）都常显，便于随时确认当前运行帧率。
            点击打开调试器并定位到性能页。 */}
        <button
            className={`${styles.framerateContainer} ${styles.framerateButton}`}
            title="FPS"
            type="button"
            onClick={onClick}
        >
            <span className={styles.framerateLabel}>
                {`${framerate} FPS`}
            </span>
        </button>
        {interpolation && (
            <div className={styles.framerateContainer}>
                <div className={styles.framerateLabel}>
                    <FormattedMessage
                        defaultMessage="Interpolation"
                        description="Label to indicate interpolation is enabled"
                        id="tw.interpolationEnabled"
                    />
                </div>
            </div>
        )}
    </React.Fragment>
);

FramerateIndicator.propTypes = {
    framerate: PropTypes.number,
    interpolation: PropTypes.bool,
    onClick: PropTypes.func
};

export default FramerateIndicator;
