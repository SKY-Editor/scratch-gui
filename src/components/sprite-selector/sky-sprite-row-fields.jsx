import PropTypes from 'prop-types';
import React from 'react';
import {FormattedMessage} from 'react-intl';
import {Check, ChevronDown, ChevronRight, Folder, FolderOpen, X} from 'lucide-react';

import styles from './sprite-selector.css';

const commitOnEnter = (event, commit) => {
    if (event.key === 'Enter') {
        event.preventDefault();
        commit();
        event.currentTarget.blur();
    } else if (event.key === 'Escape') {
        event.preventDefault();
        event.currentTarget.blur();
    }
};

/**
 * 角色行里的名称：平时只显示文本，双击才进入编辑。
 * 输入态保留 Scratch 的改名能力：回车 / 失焦提交，Esc 放弃。
 * 右键菜单的“重命名”通过 renameToken 触发同一套编辑态。
 */
class SkySpriteName extends React.Component {
    constructor (props) {
        super(props);
        this.state = {
            editing: false,
            value: props.name || ''
        };
        this.input = null;
        this.cancelled = false;
        this.handleChange = this.handleChange.bind(this);
        this.handleFocus = this.handleFocus.bind(this);
        this.handleBlur = this.handleBlur.bind(this);
        this.handleKeyDown = this.handleKeyDown.bind(this);
        this.handleDoubleClick = this.handleDoubleClick.bind(this);
        this.handleDisplayMouseDown = this.handleDisplayMouseDown.bind(this);
        this.handleInputMouseDown = this.handleInputMouseDown.bind(this);
        this.handleClick = this.handleClick.bind(this);
        this.startEditing = this.startEditing.bind(this);
        this.commit = this.commit.bind(this);
    }
    componentDidUpdate (prevProps, prevState) {
        if (this.props.renameToken &&
            this.props.renameToken !== prevProps.renameToken) {
            this.startEditing();
        }
        if (this.state.editing && !prevState.editing && this.input) {
            this.input.focus();
            this.input.select();
        }
    }
    startEditing () {
        this.cancelled = false;
        this.props.onSelect(this.props.id);
        this.setState({
            editing: true,
            value: this.props.name || ''
        });
    }
    handleDoubleClick (e) {
        e.stopPropagation();
        this.startEditing();
    }
    handleDisplayMouseDown (e) {
        // 双击时第二次按下不再触发拖拽；单击仍冒泡给角色行完成选中。
        if (e.detail > 1) e.stopPropagation();
    }
    handleInputMouseDown (e) {
        // 名称输入框不应该触发角色拖拽排序
        e.stopPropagation();
    }
    handleClick (e) {
        e.stopPropagation();
    }
    handleChange (e) {
        this.setState({value: e.target.value});
    }
    handleFocus () {
        this.props.onSelect(this.props.id);
    }
    handleBlur () {
        if (this.cancelled) {
            this.cancelled = false;
            return;
        }
        this.commit();
    }
    handleKeyDown (e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            this.commit();
        } else if (e.key === 'Escape') {
            e.preventDefault();
            this.cancelled = true;
            this.setState({
                editing: false,
                value: this.props.name || ''
            });
        }
    }
    commit () {
        const nextName = this.state.value.trim();
        if (nextName && nextName !== this.props.name) {
            this.props.onChangeName(nextName);
        }
        this.setState({
            editing: false,
            value: nextName || this.props.name || ''
        });
    }
    render () {
        if (this.state.editing) {
            return (
                <input
                    ref={input => {
                        this.input = input;
                    }}
                    className={styles.seNameInput}
                    spellCheck={false}
                    title={this.props.name}
                    type="text"
                    value={this.state.value}
                    onBlur={this.handleBlur}
                    onChange={this.handleChange}
                    onClick={this.handleClick}
                    onFocus={this.handleFocus}
                    onKeyDown={this.handleKeyDown}
                    onMouseDown={this.handleInputMouseDown}
                />
            );
        }
        return (
            <span
                className={`${styles.seNameText} ${styles.seSpriteName}`}
                title={this.props.name}
                onDoubleClick={this.handleDoubleClick}
                onMouseDown={this.handleDisplayMouseDown}
            >
                {this.props.name}
            </span>
        );
    }
}

SkySpriteName.propTypes = {
    id: PropTypes.string.isRequired,
    name: PropTypes.string.isRequired,
    onChangeName: PropTypes.func.isRequired,
    onSelect: PropTypes.func.isRequired,
    renameToken: PropTypes.number
};

/**
 * SKYEditor 版文件夹行里的名称。
 * 文件管理器风格：左侧展开箭头 + 文件夹图标，名称双击才进入编辑；
 * 新建文件夹后由 renameToken 直接进入编辑态。
 */
class SkyFolderName extends React.Component {
    constructor (props) {
        super(props);
        this.state = {
            editing: false,
            value: props.folder || ''
        };
        this.input = null;
        this.cancelled = false;
        this.handleChange = this.handleChange.bind(this);
        this.handleBlur = this.handleBlur.bind(this);
        this.handleKeyDown = this.handleKeyDown.bind(this);
        this.handleDoubleClick = this.handleDoubleClick.bind(this);
        this.handleDisplayMouseDown = this.handleDisplayMouseDown.bind(this);
        this.handleInputMouseDown = this.handleInputMouseDown.bind(this);
        this.handleClick = this.handleClick.bind(this);
        this.startEditing = this.startEditing.bind(this);
        this.cancelEditing = this.cancelEditing.bind(this);
        this.commit = this.commit.bind(this);
    }
    componentDidMount () {
        if (this.props.renameToken) this.startEditing();
    }
    componentDidUpdate (prevProps, prevState) {
        if (this.props.renameToken &&
            this.props.renameToken !== prevProps.renameToken) {
            this.startEditing();
        }
        if (this.props.folder !== prevProps.folder && !this.state.editing) {
            this.setState({value: this.props.folder || ''});
        }
        if (this.state.editing && !prevState.editing && this.input) {
            this.input.focus();
            this.input.select();
        }
    }
    startEditing () {
        this.cancelled = false;
        this.setState({
            editing: true,
            value: this.props.folder || ''
        });
    }
    handleDoubleClick (e) {
        e.stopPropagation();
        this.startEditing();
    }
    handleDisplayMouseDown (e) {
        if (e.detail > 1) e.stopPropagation();
    }
    handleInputMouseDown (e) {
        e.stopPropagation();
    }
    handleClick (e) {
        e.stopPropagation();
    }
    handleChange (e) {
        this.setState({value: e.target.value});
    }
    handleBlur () {
        if (this.cancelled) {
            this.cancelled = false;
            return;
        }
        this.commit();
    }
    handleKeyDown (e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            this.commit();
        } else if (e.key === 'Escape') {
            e.preventDefault();
            this.cancelEditing();
        }
    }
    cancelEditing () {
        this.cancelled = true;
        this.setState({
            editing: false,
            value: this.props.folder || ''
        });
        if (this.props.onRenameCancel) this.props.onRenameCancel();
    }
    commit () {
        const nextName = this.state.value.trim();
        if (!nextName || nextName === this.props.folder) {
            this.cancelEditing();
            return;
        }
        const accepted = this.props.onRenameFolder(this.props.folder, nextName);
        if (accepted === false) {
            if (this.input) {
                this.input.focus();
                this.input.select();
            }
            return;
        }
        this.setState({
            editing: false,
            value: nextName
        });
    }
    render () {
        const {editing, value} = this.state;
        const {folder, open} = this.props;
        return (
            <span
                className={styles.seFolderName}
                data-sky-folder-name="true"
                title={folder}
                onDoubleClick={this.handleDoubleClick}
                onMouseDown={this.handleDisplayMouseDown}
            >
                <span className={styles.seFolderChevron}>
                    {open ? (
                        <ChevronDown
                            aria-hidden="true"
                            size={12}
                            strokeWidth={2}
                        />
                    ) : (
                        <ChevronRight
                            aria-hidden="true"
                            size={12}
                            strokeWidth={2}
                        />
                    )}
                </span>
                {open ? (
                    <FolderOpen
                        aria-hidden="true"
                        className={styles.seFolderIcon}
                        size={16}
                        strokeWidth={1.7}
                    />
                ) : (
                    <Folder
                        aria-hidden="true"
                        className={styles.seFolderIcon}
                        size={16}
                        strokeWidth={1.7}
                    />
                )}
                {editing ? (
                    <input
                        ref={input => {
                            this.input = input;
                        }}
                        aria-label={folder}
                        className={styles.seFolderNameInput}
                        spellCheck={false}
                        type="text"
                        value={value}
                        onBlur={this.handleBlur}
                        onChange={this.handleChange}
                        onClick={this.handleClick}
                        onKeyDown={this.handleKeyDown}
                        onMouseDown={this.handleInputMouseDown}
                    />
                ) : (
                    <span className={styles.seFolderLabel}>{folder}</span>
                )}
            </span>
        );
    }
}

SkyFolderName.propTypes = {
    folder: PropTypes.string.isRequired,
    onRenameCancel: PropTypes.func,
    onRenameFolder: PropTypes.func.isRequired,
    open: PropTypes.bool,
    renameToken: PropTypes.number
};

/**
 * 新建文件夹的临时输入行：不参与拖拽排序，提交后才写入 VM。
 */
const SkyFolderDraftRow = props => {
    const inputRef = React.useRef(null);
    React.useEffect(() => {
        if (inputRef.current) {
            inputRef.current.focus();
            inputRef.current.select();
        }
    }, []);
    const commit = () => {
        props.onCommit(props.value);
    };
    const cancel = () => {
        props.onCancel();
    };
    return (
        <div
            className={styles.seFolderDraftRow}
            data-sky-folder-draft="true"
            onMouseDown={e => e.stopPropagation()}
        >
            <span className={styles.seFolderChevron} />
            <Folder
                aria-hidden="true"
                className={styles.seFolderIcon}
                size={16}
                strokeWidth={1.7}
            />
            <input
                ref={inputRef}
                aria-label={props.placeholder}
                className={styles.seFolderDraftInput}
                placeholder={props.placeholder}
                spellCheck={false}
                type="text"
                value={props.value}
                onBlur={commit}
                onChange={e => props.onChange(e.target.value)}
                onKeyDown={e => {
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        commit();
                    } else if (e.key === 'Escape') {
                        e.preventDefault();
                        cancel();
                    }
                }}
            />
            <button
                aria-label="确认"
                className={styles.seFolderDraftButton}
                type="button"
                onMouseDown={e => e.preventDefault()}
                onClick={commit}
            >
                <Check
                    aria-hidden="true"
                    size={14}
                    strokeWidth={2}
                />
            </button>
            <button
                aria-label="取消"
                className={styles.seFolderDraftButton}
                type="button"
                onMouseDown={e => e.preventDefault()}
                onClick={cancel}
            >
                <X
                    aria-hidden="true"
                    size={14}
                    strokeWidth={2}
                />
            </button>
        </div>
    );
};

SkyFolderDraftRow.propTypes = {
    onCancel: PropTypes.func.isRequired,
    onChange: PropTypes.func.isRequired,
    onCommit: PropTypes.func.isRequired,
    placeholder: PropTypes.string,
    value: PropTypes.string.isRequired
};

/**
 * 单个数值框：本地缓存输入，提交时才写入 VM，避免每敲一个字符就重建角色列表。
 */
class SkyNumberField extends React.Component {
    constructor (props) {
        super(props);
        this.state = {value: props.value};
        this.handleChange = this.handleChange.bind(this);
        this.handleFocus = this.handleFocus.bind(this);
        this.handleBlur = this.handleBlur.bind(this);
        this.handleKeyDown = this.handleKeyDown.bind(this);
        this.handleMouseDown = this.handleMouseDown.bind(this);
        this.handleClick = this.handleClick.bind(this);
        this.commit = this.commit.bind(this);
    }
    componentDidUpdate (prevProps) {
        if (prevProps.value !== this.props.value &&
            this.input !== document.activeElement) {
            this.setState({value: this.props.value});
        }
    }
    handleChange (e) {
        this.setState({value: e.target.value});
    }
    handleFocus () {
        this.props.onSelect(this.props.id);
        this.setState({value: this.props.value});
    }
    handleBlur () {
        this.commit();
    }
    handleKeyDown (e) {
        commitOnEnter(e, this.commit);
        if (e.key === 'Escape') {
            this.setState({value: this.props.value});
        }
    }
    handleMouseDown (e) {
        // 防止点击输入框被角色卡片的拖拽识别器当成拖拽
        e.stopPropagation();
    }
    handleClick (e) {
        e.stopPropagation();
    }
    commit () {
        const parsed = parseFloat(this.state.value);
        if (isFinite(parsed)) {
            this.props.onCommit(parsed);
        } else {
            this.setState({value: this.props.value});
        }
    }
    render () {
        return (
            <label className={styles.seField}>
                <span className={styles.seFieldLabel}>{this.props.label}</span>
                <input
                    ref={input => {
                        this.input = input;
                    }}
                    className={styles.seFieldInput}
                    inputMode="decimal"
                    type="number"
                    value={this.state.value}
                    onBlur={this.handleBlur}
                    onChange={this.handleChange}
                    onClick={this.handleClick}
                    onFocus={this.handleFocus}
                    onKeyDown={this.handleKeyDown}
                    onMouseDown={this.handleMouseDown}
                />
            </label>
        );
    }
}

SkyNumberField.propTypes = {
    id: PropTypes.string.isRequired,
    label: PropTypes.node.isRequired,
    onCommit: PropTypes.func.isRequired,
    onSelect: PropTypes.func.isRequired,
    value: PropTypes.oneOfType([PropTypes.number, PropTypes.string]).isRequired
};

const SkySpriteRowFields = props => {
    const {
        direction,
        id,
        is3d,
        onChangeDirection,
        onChangeSize,
        onChangeVisibility,
        onChangeX,
        onChangeY,
        onChangeZ,
        onSelect,
        size,
        visible,
        x,
        y,
        z
    } = props;
    return (
        <div
            className={styles.seRowFields}
            onClick={e => e.stopPropagation()}
            onMouseDown={e => e.stopPropagation()}
            onTouchStart={e => e.stopPropagation()}
        >
            <SkyNumberField
                id={id}
                label="x"
                value={Math.round(x)}
                onCommit={onChangeX}
                onSelect={onSelect}
            />
            <SkyNumberField
                id={id}
                label="y"
                value={Math.round(y)}
                onCommit={onChangeY}
                onSelect={onSelect}
            />
            {is3d ? (
                <SkyNumberField
                    id={id}
                    label="z"
                    value={Math.round(z)}
                    onCommit={onChangeZ}
                    onSelect={onSelect}
                />
            ) : null}
            <SkyNumberField
                id={id}
                label={<FormattedMessage
                    defaultMessage="Size"
                    description="Label for the sprite size field"
                    id="gui.SpriteInfo.size"
                />}
                value={Math.round(size)}
                onCommit={onChangeSize}
                onSelect={onSelect}
            />
            <SkyNumberField
                id={id}
                label={<FormattedMessage
                    defaultMessage="Direction"
                    description="Label for the sprite direction field"
                    id="gui.SpriteInfo.direction"
                />}
                value={Math.round(direction)}
                onCommit={onChangeDirection}
                onSelect={onSelect}
            />
            <button
                className={styles.seVisibilityButton}
                title={visible ? '隐藏' : '显示'}
                type="button"
                onClick={e => {
                    e.stopPropagation();
                    onSelect(id);
                    onChangeVisibility(!visible);
                }}
                onMouseDown={e => e.stopPropagation()}
            >
                <svg
                    aria-hidden="true"
                    viewBox="0 0 16 16"
                    width="14"
                    height="14"
                >
                    <path
                        d="M8 3.5c3.1 0 5.4 2.1 6.3 3.9.2.4.2.8 0 1.2-.9 1.8-3.2 3.9-6.3 3.9S2.6 10.4 1.7 8.6a1.4 1.4 0 0 1 0-1.2C2.6 5.6 4.9 3.5 8 3.5Z"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.3"
                    />
                    <circle
                        cx="8"
                        cy="8"
                        r="1.9"
                        fill="currentColor"
                    />
                    {visible ? null : (
                        <path
                            d="M3 13 13 3"
                            fill="none"
                            stroke="currentColor"
                            strokeLinecap="round"
                            strokeWidth="1.5"
                        />
                    )}
                </svg>
            </button>
        </div>
    );
};

SkySpriteRowFields.propTypes = {
    direction: PropTypes.number,
    id: PropTypes.string.isRequired,
    is3d: PropTypes.bool,
    onChangeDirection: PropTypes.func.isRequired,
    onChangeSize: PropTypes.func.isRequired,
    onChangeVisibility: PropTypes.func.isRequired,
    onChangeX: PropTypes.func.isRequired,
    onChangeY: PropTypes.func.isRequired,
    onChangeZ: PropTypes.func,
    onSelect: PropTypes.func.isRequired,
    size: PropTypes.number,
    visible: PropTypes.bool,
    x: PropTypes.number,
    y: PropTypes.number,
    z: PropTypes.number
};

export {SkyFolderDraftRow, SkyFolderName, SkySpriteName, SkySpriteRowFields};
