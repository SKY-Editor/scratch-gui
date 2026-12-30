import PropTypes from 'prop-types';
import React from 'react';
import classNames from 'classnames';
import bindAll from 'lodash.bindall';

import SkyScrollbar from './sky-scrollbar.jsx';
import styles from './sky-scrollbar.css';

const MIN_THUMB_HEIGHT = 32;
const DEFAULT_FADE = 180;
const DEFAULT_HIDE_DELAY = 120;

/**
 * 开箱即用的滚动容器：wrap + 滚动区 + 统一滚动条
 *
 * 与 <SkyScrollbar> 共用同一份外观与行为，差别只是它自己提供滚动区，
 * 适合新建面板；接管已有容器请直接用 <SkyScrollbar target={el}>。
 *
 * 用法：<SkyScrollContainer className={styles.list} mode="hover" insetX={4}>...</SkyScrollContainer>
 */
class SkyScrollContainer extends React.Component {
    constructor (props) {
        super(props);
        this.state = {el: null};
        bindAll(this, ['handleRef']);
    }

    handleRef (node) {
        if (node !== this.state.el) this.setState({el: node});
    }

    render () {
        const {
            children,
            className,
            contentGap,
            contentStyle,
            fadeDuration,
            hideDelay,
            insetX,
            insetY,
            light,
            minThumbHeight,
            mode,
            style,
            thumbWidth,
            thumbWidthActive,
            trackWidth,
            wrapClassName,
            zIndex
        } = this.props;
        // 内容与滚动条之间的留白：用内联样式写，避免被业务 CSS 的 padding 简写覆盖
        const viewStyle = {...contentStyle};
        if (typeof contentGap === 'number' && contentGap > 0) {
            viewStyle.paddingRight = contentGap;
        }
        return (
            <div
                className={classNames(styles.skyScrollWrap, wrapClassName)}
                data-sky-scrollbar-wrap=""
                style={style}
            >
                <div
                    className={classNames(styles.skyScrollView, className)}
                    data-sky-scrollbar={'none'}
                    style={viewStyle}
                    ref={this.handleRef}
                >
                    {children}
                </div>
                <SkyScrollbar
                    fadeDuration={fadeDuration}
                    hideDelay={hideDelay}
                    insetX={insetX}
                    insetY={insetY}
                    light={light}
                    minThumbHeight={minThumbHeight}
                    mode={mode}
                    target={this.state.el}
                    thumbWidth={thumbWidth}
                    thumbWidthActive={thumbWidthActive}
                    trackWidth={trackWidth}
                    zIndex={zIndex}
                />
            </div>
        );
    }
}

SkyScrollContainer.propTypes = {
    children: PropTypes.node,
    className: PropTypes.string,
    contentGap: PropTypes.number,
    contentStyle: PropTypes.object,
    fadeDuration: PropTypes.number,
    hideDelay: PropTypes.number,
    insetX: PropTypes.number,
    insetY: PropTypes.number,
    light: PropTypes.bool,
    minThumbHeight: PropTypes.number,
    mode: PropTypes.oneOf(['always', 'hover']),
    style: PropTypes.object,
    thumbWidth: PropTypes.number,
    thumbWidthActive: PropTypes.number,
    trackWidth: PropTypes.number,
    wrapClassName: PropTypes.string,
    zIndex: PropTypes.number
};

SkyScrollContainer.defaultProps = {
    children: null,
    className: '',
    contentGap: 20,
    contentStyle: null,
    fadeDuration: DEFAULT_FADE,
    hideDelay: DEFAULT_HIDE_DELAY,
    insetX: 6,
    insetY: 6,
    light: false,
    minThumbHeight: MIN_THUMB_HEIGHT,
    mode: 'always',
    style: null,
    thumbWidth: 4,
    thumbWidthActive: 8,
    trackWidth: 10,
    wrapClassName: '',
    zIndex: 3
};

export default SkyScrollContainer;
