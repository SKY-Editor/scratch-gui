import bindAll from 'lodash.bindall';
import PropTypes from 'prop-types';
import React from 'react';
import omit from 'lodash.omit';
import {connect} from 'react-redux';

/**
 * Higher Order Component to give components the ability to react to drag overs
 * and drops of objects stored in the assetDrag redux state.
 *
 * Example: You want to enable MyComponent to receive drops from a drag type
 *    Wrapped = DropAreaHOC([...dragTypes])(
 *      <MyComponent />
 *    )
 *
 * MyComponent now receives 2 new props
 *      containerRef: a ref that must be set on the container element
 *      dragOver: boolean if an asset is being dragged above the component
 *
 * Use the wrapped component:
 *    <Wrapped onDrop={yourDropHandler} />
 *
 * NB: This HOC _only_ works with objects that drag using the assetDrag reducer.
 *     This _does not_ handle drags for blocks coming from the workspace.
 *
 * SKYEditor 修复：不再缓存拖拽开始时的矩形（那只在那一刻有效，拖拽过程中
 * 背包展开/收起、窗口缩放都会让矩形过期），改为每次用当前 DOM 的实时矩形
 * 判定；并在拖拽结束时用真实松手坐标兜底，避免快速拖入、最后一帧没有
 * mousemove 时漏掉 drop。
 *
 * @param {Array.<string>} dragTypes Types to respond to, from DragConstants
 * @returns {function} The HOC, specialized for those drag types
 */
const DropAreaHOC = function (dragTypes) {
    /**
     * Return the HOC, specialized for the dragTypes
     * @param {React.Component} WrappedComponent component to receive drop behaviors
     * @returns {React.Component} component with drag over/drop behavior
     */
    return function (WrappedComponent) {
        class DropAreaWrapper extends React.Component {
            constructor (props) {
                super(props);
                bindAll(this, [
                    'setRef',
                    'handleReleasePoint',
                    'getLiveRect',
                    'hitTest'
                ]);

                this.state = {
                    dragOver: false
                };

                this.ref = null;
                this.lastOffset = null;
                this.releasePoint = null;
            }

            componentDidMount () {
                // 捕获阶段记录真实松手坐标：mousedown 时才绑定的 DragRecognizer
                // 会在同一次 mouseup 里把 dragging 置为 false，Redux props 更新时
                // 已经拿不到松手坐标了。
                window.addEventListener('mouseup', this.handleReleasePoint, true);
                window.addEventListener('touchend', this.handleReleasePoint, true);
                window.addEventListener('touchcancel', this.handleReleasePoint, true);
            }

            componentWillUnmount () {
                window.removeEventListener('mouseup', this.handleReleasePoint, true);
                window.removeEventListener('touchend', this.handleReleasePoint, true);
                window.removeEventListener('touchcancel', this.handleReleasePoint, true);
            }

            componentWillReceiveProps (newProps) {
                const prev = this.props.dragInfo || {};
                const next = newProps.dragInfo || {};
                const wasDragging = !!prev.dragging;
                const isDragging = !!next.dragging;
                const dragType = next.dragType || prev.dragType;
                const relevant = dragTypes.includes(dragType);

                if (isDragging && relevant) {
                    const point = next.currentOffset || prev.currentOffset;
                    if (point) this.lastOffset = point;
                    const inside = this.hitTest(point || this.releasePoint);
                    if (inside !== this.state.dragOver) {
                        this.setState({dragOver: inside});
                    }
                    return;
                }

                if (!isDragging && wasDragging) {
                    // 先看 live 命中，再看 dragOver 状态；松手坐标优先级最高，
                    // 覆盖“拖得很快/最后一帧没有 mousemove”的情况。
                    const releaseHit = this.hitTest(this.releasePoint);
                    const lastHit = this.hitTest(this.lastOffset || prev.currentOffset);
                    const shouldDrop = relevant && (releaseHit || this.state.dragOver || lastHit);
                    this.lastOffset = null;
                    this.releasePoint = null;
                    if (shouldDrop) {
                        if (this.state.dragOver) this.setState({dragOver: false});
                        if (typeof newProps.onDrop === 'function') newProps.onDrop(prev);
                    } else if (this.state.dragOver) {
                        this.setState({dragOver: false});
                    }
                    return;
                }

                if (!isDragging && this.state.dragOver) {
                    this.lastOffset = null;
                    this.releasePoint = null;
                    this.setState({dragOver: false});
                }
            }

            handleReleasePoint (event) {
                if (!this.props.dragInfo || !this.props.dragInfo.dragging) return;
                if (!event) return;
                const touch = event.changedTouches && event.changedTouches[0];
                if (touch) {
                    this.releasePoint = {x: touch.clientX, y: touch.clientY};
                } else if (typeof event.clientX === 'number' && typeof event.clientY === 'number') {
                    this.releasePoint = {x: event.clientX, y: event.clientY};
                }
            }

            getLiveRect () {
                if (!this.ref || typeof this.ref.getBoundingClientRect !== 'function') return null;
                const rect = this.ref.getBoundingClientRect();
                if (!rect || rect.width <= 0 || rect.height <= 0) return null;
                return rect;
            }

            hitTest (point) {
                if (!point || typeof point.x !== 'number' || typeof point.y !== 'number') {
                    return false;
                }
                const rect = this.getLiveRect();
                if (!rect) return false;
                return point.x >= rect.left && point.x <= rect.right &&
                    point.y >= rect.top && point.y <= rect.bottom;
            }

            setRef (el) {
                this.ref = el;
                if (this.props.componentRef) {
                    this.props.componentRef(this.ref);
                }
            }

            render () {
                const componentProps = omit(this.props, ['onDrop', 'dragInfo', 'componentRef']);
                return (
                    <WrappedComponent
                        containerRef={this.setRef}
                        dragOver={this.state.dragOver}
                        {...componentProps}
                    />
                );
            }
        }

        DropAreaWrapper.propTypes = {
            componentRef: PropTypes.func,
            dragInfo: PropTypes.shape({
                currentOffset: PropTypes.shape({
                    x: PropTypes.number,
                    y: PropTypes.number
                }),
                dragType: PropTypes.string,
                dragging: PropTypes.bool,
                index: PropTypes.number,
                payload: PropTypes.any
            }),
            onDrop: PropTypes.func
        };

        const mapStateToProps = state => ({
            dragInfo: state.scratchGui.assetDrag
        });

        const mapDispatchToProps = () => ({});

        return connect(
            mapStateToProps,
            mapDispatchToProps
        )(DropAreaWrapper);
    };
};

export default DropAreaHOC;