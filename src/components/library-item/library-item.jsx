import {FormattedMessage, intlShape, defineMessages} from 'react-intl';
import PropTypes from 'prop-types';
import React from 'react';
import bindAll from 'lodash.bindall';

import Box from '../box/box.jsx';
import PlayButton from '../../containers/play-button.jsx';
import styles from './library-item.css';
import classNames from 'classnames';
// SKY Editor：卡片缩略图走本地缓存（第二次打开直接读 CacheStorage，不再等网络）
import CachedImage from '../thumb-cache/cached-image.jsx';

import bluetoothIconURL from './bluetooth.svg';
import internetConnectionIconURL from './internet-connection.svg';
import favoriteInactiveIcon from './favorite-inactive.svg';
import favoriteActiveIcon from './favorite-active.svg';

const messages = defineMessages({
    favorite: {
        defaultMessage: 'Favorite',
        description: 'Alt text of icon in costume, sound, and extension libraries to mark an item as favorite.',
        id: 'tw.favorite'
    },
    unfavorite: {
        defaultMessage: 'Unfavorite',
        description: 'Alt text of icon in costume, sound, and extension libraries to unmark an item as favorite.',
        id: 'tw.unfavorite'
    }
});

// SKY Editor：扩展来源显示名映射（卡片右下角来源彩色标签文案）。
// 与 extension-library.jsx 的 sourceTag 注入值对应；无映射时回退显示 sourceTag 原值。
const SOURCE_LABELS = {
    scratch: 'Scratch',
    tw: 'TurboWarp',
    ctspace: '创客次元',
    gandi: 'Gandi',
    peditor: 'PointerEditor',
    skyeditor: 'SKY Editor',
    ztengine: '02Engine',
    astra: 'AstraEditor',
    pm: 'PenguinMod',
    sp: 'SharkPool',
    bilup: 'Bilup',
    remixwarp: 'RemixWarp',
    mist: 'Mist',
    cy: 'CY ScrExt Hub',
    yesshape: 'Yesshape',
    // SKY Editor：用户自定义扩展库来源标签
    custom: '自定义'
};

// SKY Editor：图标加载失败时的兜底占位图（自定义扩展库的图标地址常出现 404/503）
const FALLBACK_ICON = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="372" viewBox="0 0 600 372">' +
    '<rect width="600" height="372" fill="#2D2D2D"/>' +
    '<rect x="250" y="152" width="100" height="68" rx="10" fill="none" stroke="#8A8A8A" stroke-width="4"/>' +
    '<circle cx="276" cy="172" r="7" fill="#8A8A8A"/>' +
    '<path d="M256 208l22-22 16 16 12-12 20 22z" fill="#8A8A8A"/>' +
    '</svg>'
)}`;
const handleIconError = e => {
    // 兼容两种来源：真实 React 事件（currentTarget）、缓存层回调（target/currentTarget）。
    // 任何一方缺失都直接退出——图标加载失败不该把整个编辑器拖进崩溃页。
    const img = (e && (e.currentTarget || e.target)) || null;
    if (!img || !img.dataset) return;
    if (img.dataset.fallbackApplied) return;
    img.dataset.fallbackApplied = '1';
    img.src = FALLBACK_ICON;
};

/* eslint-disable react/prefer-stateless-function */
class LibraryItemComponent extends React.PureComponent {
    constructor (props) {
        super(props);
        bindAll(this, ['handleImageError', 'handleImageLoad']);
        this.state = {imageFailed: false, imageLoaded: false};
    }
    // SKY Editor：素材缩略图（尤其 Scratch 素材 CDN）加载失败/很慢时，图片位显示名称首字占位，
    // 避免整片卡片只剩余白；图片真正加载完成后再把占位收掉。仅 skyWindow 场景启用。
    handleImageLoad () {
        if (!this.state.imageLoaded) this.setState({imageLoaded: true});
    }
    // 占位模式下不做「替换成深色通用图」的兜底，保留首字占位更贴近 SKY 素材库观感
    handleImageError (e) {
        if (this.props.showFallback) {
            if (!this.state.imageFailed) this.setState({imageFailed: true});
            return;
        }
        handleIconError(e);
    }
    render () {
        const favoriteMessage = this.props.intl.formatMessage(
            this.props.favorite ? messages.unfavorite : messages.favorite
        );
        const favorite = (
            <button
                className={classNames(
                    styles.favoriteButton,
                    {[styles.favoriteButtonActive]: this.props.favorite}
                )}
                onClick={this.props.onFavorite}
                title={favoriteMessage}
                aria-label={favoriteMessage}
            >
                <img
                    src={this.props.favorite ? favoriteActiveIcon : favoriteInactiveIcon}
                    className={styles.favoriteIcon}
                    draggable={false}
                    alt={favoriteMessage}
                />
            </button>
        );

        // SKY Editor 窗口化扩展库：忽略 featured，所有扩展（含内置扩展）统一渲染为同一种
        // 上图下文长卡，杜绝大卡小卡混排导致的“每个卡片样式都不一样”。非窗口化（其他主题）
        // 仍保留原版 featured 精选大卡行为。
        const isFeatured = this.props.featured && !this.props.windowed;

        // SKY Editor R81：窗口化扩展库卡片按 Gandi3 扩展库样式渲染（大封面 + 封面左下叠放图标 +
        // 左对齐标题/说明/作者 + 全宽安装按钮 + 悬停抬升）。点击卡片主体或标题打开扩展详情预览，
        // 安装 / 卸载仍只由底部按钮触发（按钮点击不冒泡到卡片）。
        if (this.props.windowed) {
            const sourceLabel = this.props.sourceTag ?
                (SOURCE_LABELS[this.props.sourceTag] || this.props.sourceTag) : '';
            const credits = this.props.credits || [];
            const cardTitle = typeof this.props.name === 'string' ? this.props.name : undefined;
            const openPreview = this.props.onPreview ?
                () => this.props.onPreview(this.props.id) : null;
            const handleCardClick = e => {
                if (!openPreview) return;
                const target = e.target;
                if (target && typeof target.closest === 'function' && target.closest('a, button')) return;
                openPreview();
            };
            return (
                <article
                    className={classNames(
                        'sky-library-card',
                        'sky-gandi-card',
                        {
                            'is-installed': this.props.installed,
                            'is-disabled': this.props.disabled
                        }
                    )}
                    onClick={handleCardClick}
                    data-sky-scrollbar-ignore-subtree=""
                >
                    <span className="sky-gandi-ring" aria-hidden="true" />
                    <span className="sky-gandi-spot" aria-hidden="true" />
                    <div className="sky-gandi-cover">
                        <CachedImage
                            className="sky-gandi-art"
                            loading="lazy"
                            src={this.props.iconURL}
                            draggable={false}
                            onError={handleIconError}
                        />
                        <span className="sky-gandi-sheen" aria-hidden="true" />
                    </div>
                    {this.props.insetIconURL ? (
                        <span className="sky-gandi-inset">
                            <img
                                src={this.props.insetIconURL}
                                alt=""
                                draggable={false}
                                onError={e => {
                                    const wrap = e.currentTarget.parentNode;
                                    if (wrap) wrap.style.display = 'none';
                                }}
                            />
                        </span>
                    ) : null}
                    <button
                        type="button"
                        className={classNames('sky-gandi-fav', {'is-on': this.props.favorite})}
                        onClick={this.props.onFavorite}
                        title={favoriteMessage}
                        aria-label={favoriteMessage}
                        aria-pressed={Boolean(this.props.favorite)}
                    >
                        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                            <path
                                d="M12 2.6l2.9 5.9 6.5.95-4.7 4.58 1.1 6.47L12 17.44 6.2 20.5l1.1-6.47L2.6 9.45l6.5-.95L12 2.6z"
                                fill="currentColor"
                            />
                        </svg>
                    </button>
                    <div className="sky-gandi-body">
                        <div className="sky-gandi-name">
                            <button
                                type="button"
                                className="sky-gandi-title"
                                title={cardTitle}
                                onClick={e => {
                                    e.stopPropagation();
                                    if (openPreview) openPreview();
                                }}
                            >
                                {this.props.name}
                            </button>
                            {this.props.docsURI && /^https?:\/\//i.test(this.props.docsURI) ? (
                                <a
                                    className="sky-gandi-doc"
                                    href={this.props.docsURI}
                                    target="_blank"
                                    rel="noreferrer"
                                    title="说明文档"
                                    aria-label="说明文档"
                                    onClick={e => e.stopPropagation()}
                                >
                                    <svg width="13" height="13" viewBox="0 0 24 24" aria-hidden="true">
                                        <path
                                            d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5zm0 2.5L16.5 8H14V5.5z"
                                            fill="currentColor"
                                        />
                                    </svg>
                                </a>
                            ) : null}
                            {sourceLabel ? (
                                <span
                                    className="sky-gandi-flag"
                                    style={this.props.sourceColor ?
                                        {'--sky-flag-dot': this.props.sourceColor} : null}
                                >
                                    {sourceLabel}
                                </span>
                            ) : null}
                        </div>
                        <div className="sky-gandi-desc">
                            {this.props.description}
                        </div>
                        <div className="sky-gandi-by">
                            {credits.map((credit, index) => (
                                <React.Fragment key={index}>
                                    {index > 0 ? <span className="sky-gandi-by-sep">·</span> : null}
                                    {credit}
                                </React.Fragment>
                            ))}
                        </div>
                        <button
                            type="button"
                            className={classNames(
                                'sky-gandi-btn',
                                {
                                    'is-installed': this.props.installed,
                                    'is-disabled': this.props.disabled
                                }
                            )}
                            disabled={this.props.disabled}
                            onClick={this.props.onEnable}
                            onKeyPress={e => e.stopPropagation()}
                        >
                            {this.props.href ? ('访问') : (this.props.installed ? (
                                <React.Fragment>
                                    <span className="sky-gandi-btn-idle">已安装</span>
                                    <span className="sky-gandi-btn-hot">卸载</span>
                                </React.Fragment>
                            ) : '安装')}
                        </button>
                    </div>
                </article>
            );
        }

        // SKY Editor 窗口化扩展库：卡片本身不再承担「点击即安装」的角色——
        // 安装/删除只由底部按钮触发；因此 windowed 下不挂 role/tabIndex/点击/回车，
        // 避免用户误点卡片就把扩展装上。其他主题（非 windowed）保持原行为不变。
        return isFeatured ? (
            <div
                className={classNames(
                    styles.libraryItem,
                    styles.featuredItem,
                    {
                        [styles.disabled]: this.props.disabled
                    },
                    typeof this.props.extensionId === 'string' ? styles.libraryItemExtension : null,
                    this.props.hidden ? styles.hidden : null
                )}
                onClick={this.props.onClick}
            >
                <div className={styles.featuredImageContainer}>
                    {this.props.disabled ? (
                        <div className={styles.comingSoonText}>
                            <FormattedMessage
                                defaultMessage="Coming Soon"
                                description="Label for extensions that are not yet implemented"
                                id="gui.extensionLibrary.comingSoon"
                            />
                        </div>
                    ) : null}
                    <img
                        className={styles.featuredImage}
                        loading="lazy"
                        draggable={false}
                        src={this.props.iconURL}
                    />
                </div>
                {this.props.insetIconURL ? (
                    <div className={styles.libraryItemInsetImageContainer}>
                        <img
                            className={styles.libraryItemInsetImage}
                            src={this.props.insetIconURL}
                            draggable={false}
                        />
                    </div>
                ) : null}
                <div
                    className={typeof this.props.extensionId === 'string' ?
                        classNames(styles.featuredExtensionText, styles.featuredText) : styles.featuredText
                    }
                >
                    <span className={styles.libraryItemName}>{this.props.name}</span>
                    <br />
                    <span className={styles.featuredDescription}>{this.props.description}</span>
                </div>

                {(this.props.docsURI || this.props.samples) && (
                    <div className={styles.extensionLinks}>
                        {this.props.docsURI && (
                            <a
                                href={this.props.docsURI}
                                target="_blank"
                                rel="noreferrer"
                            >
                                <FormattedMessage
                                    defaultMessage="Documentation"
                                    // eslint-disable-next-line max-len
                                    description="Appears in the extension list. Links to additional extension documentation."
                                    id="tw.documentation"
                                />
                            </a>
                        )}

                        {this.props.samples && (
                            <a
                                href={this.props.samples[0].href}
                                target="_blank"
                                rel="noreferrer"
                            >
                                <FormattedMessage
                                    defaultMessage="Sample project"
                                    // eslint-disable-next-line max-len
                                    description="Appears in the extension list. Links to a sample project for an extension."
                                    id="tw.sample"
                                />
                            </a>
                        )}
                    </div>
                )}

                {this.props.credits && this.props.credits.length > 0 && (
                    <div className={styles.extensionLinks}>
                        <div>
                            <FormattedMessage
                                defaultMessage="Created by:"
                                description="Appears in the extension list. Followed by a list of names."
                                id="tw.createdBy"
                            />
                            {' '}
                            {this.props.credits.map((credit, index) => (
                                <React.Fragment key={index}>
                                    {credit}
                                    {index !== this.props.credits.length - 1 && (
                                        ', '
                                    )}
                                </React.Fragment>
                            ))}
                        </div>
                    </div>
                )}

                {this.props.bluetoothRequired || this.props.internetConnectionRequired || this.props.collaborator ? (
                    <div className={styles.featuredExtensionMetadata}>
                        <div className={styles.featuredExtensionRequirement}>
                            {this.props.bluetoothRequired || this.props.internetConnectionRequired ? (
                                <div>
                                    <div>
                                        <FormattedMessage
                                            defaultMessage="Requires"
                                            description="Label for extension hardware requirements"
                                            id="gui.extensionLibrary.requires"
                                        />
                                    </div>
                                    <div
                                        className={styles.featuredExtensionMetadataDetail}
                                    >
                                        {this.props.bluetoothRequired ? (
                                            <img
                                                src={bluetoothIconURL}
                                                draggable={false}
                                            />
                                        ) : null}
                                        {this.props.internetConnectionRequired ? (
                                            <img
                                                src={internetConnectionIconURL}
                                                draggable={false}
                                            />
                                        ) : null}
                                    </div>
                                </div>
                            ) : null}
                        </div>
                        <div className={styles.featuredExtensionCollaboration}>
                            {this.props.collaborator ? (
                                <div>
                                    <div>
                                        <FormattedMessage
                                            defaultMessage="Collaboration with"
                                            description="Label for extension collaboration"
                                            id="gui.extensionLibrary.collaboration"
                                        />
                                    </div>
                                    <div
                                        className={styles.featuredExtensionMetadataDetail}
                                    >
                                        {this.props.collaborator}
                                    </div>
                                </div>
                            ) : null}
                        </div>
                    </div>
                ) : null}

                {favorite}
            </div>
        ) : (
            <Box
                className={classNames(
                    styles.libraryItem,
                    'sky-library-card', {
                        [styles.hidden]: this.props.hidden
                    }
                )}
                role={this.props.windowed ? null : 'button'}
                tabIndex={this.props.windowed ? null : '0'}
                onBlur={this.props.onBlur}
                onClick={this.props.windowed ? null : this.props.onClick}
                onFocus={this.props.onFocus}
                onKeyPress={this.props.windowed ? null : this.props.onKeyPress}
                onMouseEnter={this.props.showPlayButton ? null : this.props.onMouseEnter}
                onMouseLeave={this.props.showPlayButton ? null : this.props.onMouseLeave}
            >
                {/* Layers of wrapping is to prevent layout thrashing on animation */}
                <Box className={styles.libraryItemImageContainerWrapper}>
                    <Box
                        className={styles.libraryItemImageContainer}
                        onMouseEnter={this.props.showPlayButton ? this.props.onMouseEnter : null}
                        onMouseLeave={this.props.showPlayButton ? this.props.onMouseLeave : null}
                    >
                        <CachedImage
                            className={styles.libraryItemImage}
                            loading="lazy"
                            src={this.props.iconURL}
                            draggable={false}
                            style={this.state.imageFailed ? {visibility: 'hidden'} : null}
                            onLoad={this.props.showFallback ? this.handleImageLoad : null}
                            onError={this.handleImageError}
                        />
                        {this.props.showFallback && !this.state.imageLoaded ? (
                            <span className={styles.libraryItemFallback}>
                                {String(this.props.name || '?').slice(0, 1).toUpperCase()}
                            </span>
                        ) : null}
                    </Box>
                    {this.props.windowed && this.props.sourceTag ? (
                        /* SKY Editor：来源彩色标签（卡片图片区右下角，胶囊+深色下边框，仿 TW settings_tag）。
                           仅 windowed 模式渲染；背景色由上层 sourceColors 映射注入，无值时透明 */
                        <span
                            className={styles.skySourceTag}
                            style={this.props.sourceColor ? {backgroundColor: this.props.sourceColor} : null}
                        >
                            {SOURCE_LABELS[this.props.sourceTag] || this.props.sourceTag}
                        </span>
                    ) : null}
                </Box>
                <span className={styles.libraryItemName}>{this.props.name}</span>
                {this.props.windowed ? (
                    /* SKY Editor 窗口化扩展库：普通方卡也展示简介/开发者/文档/示例（有则显示） */
                    <div className={styles.skyCardInfo}>
                        {this.props.description ? (
                            <div className={styles.skyCardDescription}>
                                {this.props.description}
                            </div>
                        ) : null}
                        {this.props.credits && this.props.credits.length > 0 ? (
                            <div className={styles.skyCardCredits}>
                                <FormattedMessage
                                    defaultMessage="Created by:"
                                    description="Appears in the extension list. Followed by a list of names."
                                    id="tw.createdBy"
                                />
                                {' '}
                                {this.props.credits.map((credit, index) => (
                                    <React.Fragment key={index}>
                                        {credit}
                                        {index !== this.props.credits.length - 1 ? (
                                            ', '
                                        ) : null}
                                    </React.Fragment>
                                ))}
                            </div>
                        ) : null}
                        {(this.props.docsURI || this.props.samples) ? (
                            <div className={styles.skyCardLinks}>
                                {this.props.docsURI ? (
                                    <a
                                        href={this.props.docsURI}
                                        target="_blank"
                                        rel="noreferrer"
                                    >
                                        <FormattedMessage
                                            defaultMessage="Documentation"
                                            // eslint-disable-next-line max-len
                                            description="Appears in the extension list. Links to additional extension documentation."
                                            id="tw.documentation"
                                        />
                                    </a>
                                ) : null}
                                {this.props.samples ? (
                                    <a
                                        href={this.props.samples[0].href}
                                        target="_blank"
                                        rel="noreferrer"
                                    >
                                        <FormattedMessage
                                            defaultMessage="Sample project"
                                            // eslint-disable-next-line max-len
                                            description="Appears in the extension list. Links to a sample project for an extension."
                                            id="tw.sample"
                                        />
                                    </a>
                                ) : null}
                            </div>
                        ) : null}
                    </div>
                ) : null}
                {this.props.showPlayButton ? (
                    <PlayButton
                        isPlaying={this.props.isPlaying}
                        onPlay={this.props.onPlay}
                        onStop={this.props.onStop}
                    />
                ) : null}

                {this.props.windowed ? (
                    /* SKY Editor 窗口化扩展库：卡片底部操作区。
                       ①「安装/删除」按钮：未安装显示「安装」，已安装显示「删除」（再次点击即卸载）；
                       ② 只有按钮能添加/删除扩展，卡片其余区域点击不再触发安装。
                       按钮区横向布局，配合卡片固定高度用 margin-top:auto 贴底 */
                    <div className={styles.skyLibraryFooter}>
                        <button
                            type="button"
                            className={classNames(
                                styles.skyLibraryEnableButton,
                                {'sky-library-enable-button-installed': this.props.installed}
                            )}
                            onClick={this.props.onEnable}
                            onKeyPress={e => e.stopPropagation()}
                        >
                            {this.props.installed ? '删除' : '安装'}
                        </button>
                        {favorite}
                    </div>
                ) : (
                    favorite
                )}
            </Box>
        );
    }
}
/* eslint-enable react/prefer-stateless-function */


LibraryItemComponent.propTypes = {
    intl: intlShape,
    bluetoothRequired: PropTypes.bool,
    collaborator: PropTypes.string,
    description: PropTypes.oneOfType([
        PropTypes.string,
        PropTypes.node
    ]),
    disabled: PropTypes.bool,
    extensionId: PropTypes.string,
    featured: PropTypes.bool,
    hidden: PropTypes.bool,
    iconURL: PropTypes.string,
    insetIconURL: PropTypes.string,
    internetConnectionRequired: PropTypes.bool,
    isPlaying: PropTypes.bool,
    name: PropTypes.oneOfType([
        PropTypes.string,
        PropTypes.node
    ]),
    credits: PropTypes.arrayOf(PropTypes.oneOfType([
        PropTypes.string,
        PropTypes.node
    ])),
    docsURI: PropTypes.string,
    // SKY Editor：外部链接型扩展库入口卡片（非可安装扩展），底部按钮显示「访问」
    href: PropTypes.string,
    samples: PropTypes.arrayOf(PropTypes.shape({
        href: PropTypes.string,
        text: PropTypes.string
    })),
    favorite: PropTypes.bool,
    // SKY Editor：是否已安装（决定底部按钮显示「删除」还是「安装」）
    installed: PropTypes.bool,
    onEnable: PropTypes.func,
    onFavorite: PropTypes.func,
    onBlur: PropTypes.func.isRequired,
    onClick: PropTypes.func.isRequired,
    onFocus: PropTypes.func.isRequired,
    onKeyPress: PropTypes.func.isRequired,
    onMouseEnter: PropTypes.func.isRequired,
    onMouseLeave: PropTypes.func.isRequired,
    // SKY Editor R81：点击窗口化扩展卡片打开详情预览
    onPreview: PropTypes.func,
    onPlay: PropTypes.func.isRequired,
    onStop: PropTypes.func.isRequired,
    showPlayButton: PropTypes.bool,
    // SKY Editor：缩略图未加载完成时显示名称首字占位（原生素材库窗口化时启用）
    showFallback: PropTypes.bool,
    sourceTag: PropTypes.string,
    sourceColor: PropTypes.string,
    windowed: PropTypes.bool
};

LibraryItemComponent.defaultProps = {
    disabled: false,
    installed: false,
    showPlayButton: false
};

export default LibraryItemComponent;
