/**
 * SKY Editor R81：Gandi3 风格扩展详情预览弹窗。
 *
 * 结构对齐 Gandi3 ExtensionDetail：
 *   左栏：封面大图 + 叠在封面左下角的小图标、标题、分类标签、说明、作者、说明文档、底部安装按钮；
 *   右栏：“积木 + 数量”标题与滚动预览区，使用离屏 Blockly 真实绘制积木（BlockShelf 思路）。
 * 支持点击遮罩 / 右上角关闭按钮 / Esc 关闭，Tab 焦点锁在弹窗内。
 */

import React, {Fragment, useEffect, useRef, useState} from 'react';
import ReactDOM from 'react-dom';
import PropTypes from 'prop-types';

import {loadExtensionPreview, renderPreviewThumbnails, PREVIEW_SCALE} from './extension-preview';

const PREVIEW_BATCH = 14;

const CloseIcon = () => (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
        <path
            d="M6 6l12 12M18 6L6 18"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
        />
    </svg>
);

const DocIcon = () => (
    <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
        <path
            d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5zm0 2.5L16.5 8H14V5.5z"
            fill="currentColor"
        />
    </svg>
);

const StarIcon = () => (
    <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true">
        <path
            d="M12 2.6l2.9 5.9 6.5.95-4.7 4.58 1.1 6.47L12 17.44 6.2 20.5l1.1-6.47L2.6 9.45l6.5-.95L12 2.6z"
            fill="currentColor"
        />
    </svg>
);

const firstLetterOf = name => {
    if (typeof name === 'string' && name.trim()) return name.trim().slice(0, 1).toUpperCase();
    return 'E';
};

const stringifyLabel = name => {
    if (typeof name === 'string') return name;
    if (typeof name === 'number') return String(name);
    return '扩展详情';
};

const normalizeCredits = item => {
    const list = [];
    if (Array.isArray(item.credits)) {
        item.credits.forEach(credit => {
            if (credit === null || credit === undefined || credit === '') return;
            list.push(credit);
        });
    }
    if (item.collaborator && !list.length) list.push(item.collaborator);
    return list;
};

/* 右栏：真实绘制的积木预览（分批加载 + IntersectionObserver 提前追加） */
const PreviewBlockShelf = ({preview}) => {
    const items = preview.items || [];
    const [visibleCount, setVisibleCount] = useState(PREVIEW_BATCH);
    const [thumbs, setThumbs] = useState([]);
    const [error, setError] = useState('');
    const shelfRef = useRef(null);
    const sentinelRef = useRef(null);
    const thumbsRef = useRef([]);

    // 卸载时释放离屏工作区里的积木节点
    useEffect(() => () => {
        thumbsRef.current.forEach(thumb => {
            try {
                thumb.dispose();
            } catch (err) {
                // ignore
            }
        });
        thumbsRef.current = [];
    }, []);

    // 当前可见范围内新增的积木：进入注册的积木定义作用域内绘制，画完立刻恢复定义
    useEffect(() => {
        const wanted = Math.min(items.length, visibleCount);
        const blockItems = [];
        for (let i = 0; i < wanted; i++) {
            if (items[i] && items[i].kind === 'block') blockItems.push(items[i]);
        }
        const already = thumbsRef.current.length;
        if (blockItems.length <= already || error) return undefined;
        let cancelled = false;
        // 放到下一帧，避免弹窗开场动画和同步 Blockly 注入挤在同一帧
        const raf = requestAnimationFrame(() => {
            if (cancelled) return;
            let fresh = [];
            try {
                fresh = renderPreviewThumbnails(preview, blockItems.slice(already));
            } catch (err) {
                if (!cancelled) setError(err && err.message ? err.message : '积木预览绘制失败');
                return;
            }
            if (cancelled) {
                fresh.forEach(thumb => thumb.dispose());
                return;
            }
            if (fresh.length) {
                thumbsRef.current = thumbsRef.current.concat(fresh);
                setThumbs(thumbsRef.current.slice());
            }
        });
        return () => {
            cancelled = true;
            cancelAnimationFrame(raf);
        };
    }, [items, visibleCount, preview, error]);

    // 哨兵进入视野时再放下一批
    useEffect(() => {
        if (visibleCount >= items.length) return undefined;
        if (typeof IntersectionObserver === 'undefined') {
            setVisibleCount(items.length);
            return undefined;
        }
        const root = shelfRef.current;
        const sentinel = sentinelRef.current;
        if (!root || !sentinel) return undefined;
        const observer = new IntersectionObserver(entries => {
            if (entries.some(entry => entry.isIntersecting)) {
                setVisibleCount(count => Math.min(items.length, count + PREVIEW_BATCH));
            }
        }, {root, rootMargin: '0px 0px 360px 0px'});
        observer.observe(sentinel);
        return () => observer.disconnect();
    }, [items, visibleCount]);

    if (error) {
        return (
            <div className="sky-extdet-note" role="status">
                <strong>无法预览</strong>
                <span>{error}</span>
            </div>
        );
    }

    let blockIndex = 0;
    const rendered = [];
    const upto = Math.min(items.length, visibleCount);
    for (let i = 0; i < upto; i++) {
        const entry = items[i];
        if (!entry) continue;
        if (entry.kind === 'block') {
            const thumb = thumbs[blockIndex];
            blockIndex++;
            if (!thumb) continue;
            const width = Math.max(1, Math.round(thumb.width * PREVIEW_SCALE));
            const height = Math.max(1, Math.round(thumb.height * PREVIEW_SCALE));
            rendered.push(
                <div
                    className="sky-extdet-row is-block"
                    key={`block-${i}`}
                >
                    <svg
                        className="sky-extdet-thumb"
                        width={width}
                        height={height}
                        viewBox={`${thumb.x} ${thumb.y} ${thumb.width} ${thumb.height}`}
                        aria-hidden="true"
                    >
                        <use href={`#${thumb.id}`} />
                    </svg>
                </div>
            );
        } else if (entry.kind === 'label') {
            rendered.push(
                <div
                    className="sky-extdet-row is-label"
                    key={`label-${i}`}
                >
                    {entry.text}
                </div>
            );
        } else if (entry.kind === 'button') {
            rendered.push(
                <div
                    className="sky-extdet-row is-button"
                    key={`button-${i}`}
                >
                    <span className="sky-extdet-chip">{entry.text}</span>
                </div>
            );
        }
    }

    return (
        <div
            className="sky-extdet-shelf"
            ref={shelfRef}
        >
            {rendered}
            {visibleCount < items.length ? (
                <div
                    className="sky-extdet-sentinel"
                    ref={sentinelRef}
                    aria-hidden="true"
                />
            ) : null}
        </div>
    );
};

PreviewBlockShelf.propTypes = {
    preview: PropTypes.object.isRequired
};

const ExtensionDetail = ({
    item,
    installed,
    favorite,
    sourceLabel,
    sourceColor,
    vm,
    light,
    onClose,
    onInstall,
    onUninstall,
    onToggleFavorite
}) => {
    const dialogRef = useRef(null);
    const [coverFailed, setCoverFailed] = useState(false);
    const [previewState, setPreviewState] = useState({status: 'loading', preview: null, error: ''});
    const [retryTick, setRetryTick] = useState(0);

    const itemKey = item.extensionId || item.rawURL || stringifyLabel(item.name);

    // Esc 关闭 + 焦点锁在弹窗内；卸载时把焦点还给卡片
    useEffect(() => {
        const previous = document.activeElement;
        const dialog = dialogRef.current;
        if (dialog) {
            try {
                dialog.focus({preventScroll: true});
            } catch (error) {
                dialog.focus();
            }
        }
        const handleKeyDown = event => {
            if (event.key === 'Escape' || event.key === 'Esc') {
                event.preventDefault();
                event.stopPropagation();
                onClose();
                return;
            }
            if (event.key !== 'Tab') return;
            const node = dialogRef.current;
            if (!node) return;
            const focusable = Array.from(node.querySelectorAll(
                'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), ' +
                'textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
            )).filter(el => el.getClientRects().length > 0);
            if (!focusable.length) {
                event.preventDefault();
                node.focus();
                return;
            }
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            const active = document.activeElement;
            if (event.shiftKey) {
                if (active === first || active === node) {
                    event.preventDefault();
                    last.focus();
                }
            } else if (active === last) {
                event.preventDefault();
                first.focus();
            }
        };
        document.addEventListener('keydown', handleKeyDown, true);
        return () => {
            document.removeEventListener('keydown', handleKeyDown, true);
            if (previous && typeof previous.focus === 'function' && document.contains(previous)) {
                try {
                    previous.focus({preventScroll: true});
                } catch (error) {
                    previous.focus();
                }
            }
        };
    }, [onClose]);

    // 加载积木预览：已安装读取运行时；未安装的内置扩展用无副作用假运行时读取 getInfo
    useEffect(() => {
        let alive = true;
        setPreviewState({status: 'loading', preview: null, error: ''});
        loadExtensionPreview(item, vm, {timeout: installed ? 1400 : 0})
            .then(result => {
                if (!alive) return;
                if (result && result.status === 'ready') {
                    setPreviewState({status: 'ready', preview: result, error: ''});
                } else if (installed) {
                    setPreviewState({
                        status: 'failed',
                        preview: null,
                        error: '扩展积木尚未加载完成，请稍后重试'
                    });
                } else {
                    setPreviewState({status: 'locked', preview: null, error: ''});
                }
            })
            .catch(error => {
                if (!alive) return;
                setPreviewState({
                    status: 'failed',
                    preview: null,
                    error: error && error.message ? error.message : '无法预览该扩展的积木'
                });
            });
        return () => {
            alive = false;
        };
    }, [itemKey, installed, retryTick, vm]); // eslint-disable-line react-hooks/exhaustive-deps

    const coverSrc = item.rawURL || item.iconURL || '';
    const titleText = stringifyLabel(item.name);
    const credits = normalizeCredits(item);
    const tags = [];
    if (sourceLabel) tags.push({key: 'source', text: sourceLabel});
    if (item.bluetoothRequired) tags.push({key: 'bluetooth', text: '蓝牙', subtle: true});
    if (item.internetConnectionRequired) tags.push({key: 'internet', text: '需要联网', subtle: true});

    const isLinkAction = Boolean(item.href && !installed);
    const actionDisabled = Boolean(item.disabled);
    let buttonLabel = '安装';
    if (installed) buttonLabel = '已安装';
    else if (isLinkAction) buttonLabel = '打开';

    const handleAction = () => {
        if (actionDisabled) return;
        if (installed) {
            if (onUninstall) onUninstall();
        } else if (onInstall) {
            onInstall();
        }
    };

    const preview = previewState.preview;
    const blockCount = preview ? preview.blockCount : null;

    // 弹窗挂到 body 顶层：避免被窗口内自绘滚动条等高层叠元素压住，同时与 Gandi 详情弹窗一样
    // 以整页遮罩呈现。主题令牌由 .sky-extdet-backdrop / .is-light 提供，不依赖窗口祖先。
    const content = (
        <div
            className={`sky-extdet-backdrop${light ? ' is-light' : ''}`}
            onMouseDown={event => {
                if (event.target === event.currentTarget) onClose();
            }}
        >
            <section
                className="sky-extdet"
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-label={`${titleText} 扩展详情`}
                tabIndex={-1}
            >
                <button
                    type="button"
                    className="sky-extdet-close"
                    aria-label="关闭"
                    title="关闭"
                    onClick={onClose}
                >
                    <CloseIcon />
                </button>

                <div className="sky-extdet-info">
                    <div className="sky-extdet-cover">
                        {coverSrc && !coverFailed ? (
                            <img
                                className="sky-extdet-cover-art"
                                src={coverSrc}
                                alt=""
                                draggable={false}
                                onError={() => setCoverFailed(true)}
                            />
                        ) : (
                            <span className="sky-extdet-cover-fallback" aria-hidden="true">
                                {firstLetterOf(item.name)}
                            </span>
                        )}
                        {item.insetIconURL ? (
                            <span className="sky-extdet-inset">
                                <img
                                    src={item.insetIconURL}
                                    alt=""
                                    draggable={false}
                                    onError={event => {
                                        const wrap = event.currentTarget.parentNode;
                                        if (wrap) wrap.style.display = 'none';
                                    }}
                                />
                            </span>
                        ) : null}
                    </div>

                    <div className="sky-extdet-title-row">
                        <h2 className="sky-extdet-title">{item.name}</h2>
                        {onToggleFavorite ? (
                            <button
                                type="button"
                                className={`sky-extdet-fav${favorite ? ' is-on' : ''}`}
                                aria-pressed={Boolean(favorite)}
                                aria-label={favorite ? '取消收藏' : '收藏'}
                                title={favorite ? '取消收藏' : '收藏'}
                                onClick={onToggleFavorite}
                            >
                                <StarIcon />
                            </button>
                        ) : null}
                    </div>

                    {tags.length ? (
                        <div className="sky-extdet-tags">
                            {tags.map(tag => (
                                <span
                                    key={tag.key}
                                    className={`sky-extdet-tag${tag.subtle ? ' is-subtle' : ''}`}
                                    style={tag.key === 'source' && sourceColor ? {'--sky-tag-dot': sourceColor} : null}
                                >
                                    {tag.text}
                                </span>
                            ))}
                        </div>
                    ) : null}

                    <p className="sky-extdet-desc">{item.description}</p>

                    {credits.length ? (
                        <div className="sky-extdet-meta">
                            <span className="sky-extdet-meta-key">作者</span>
                            <span className="sky-extdet-meta-val">
                                {credits.map((credit, index) => (
                                    <Fragment key={index}>
                                        {index > 0 ? <span className="sky-extdet-meta-sep">·</span> : null}
                                        {credit}
                                    </Fragment>
                                ))}
                            </span>
                        </div>
                    ) : null}

                    {item.docsURI && /^https?:\/\//i.test(item.docsURI) ? (
                        <a
                            className="sky-extdet-doc"
                            href={item.docsURI}
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            <DocIcon />
                            <span>说明文档</span>
                        </a>
                    ) : null}

                    <button
                        type="button"
                        className={
                            `sky-gandi-btn sky-extdet-install` +
                            `${installed ? ' is-installed' : ''}` +
                            `${actionDisabled ? ' is-disabled' : ''}`
                        }
                        disabled={actionDisabled}
                        onClick={handleAction}
                    >
                        {installed ? (
                            <Fragment>
                                <span className="sky-gandi-btn-idle">已安装</span>
                                <span className="sky-gandi-btn-hot">卸载</span>
                            </Fragment>
                        ) : buttonLabel}
                    </button>
                </div>

                <div className="sky-extdet-blocks">
                    <div className="sky-extdet-blocks-head">
                        <span className="sky-extdet-blocks-title">积木</span>
                        {blockCount ? (
                            <span className="sky-extdet-count">{blockCount}</span>
                        ) : null}
                    </div>
                    {previewState.status === 'loading' ? (
                        <div className="sky-extdet-note is-loading" role="status">
                            <span className="sky-extdet-dots" aria-hidden="true">
                                <i /><i /><i />
                            </span>
                            <span>加载中…</span>
                        </div>
                    ) : null}
                    {previewState.status === 'locked' ? (
                        <div className="sky-extdet-note" role="status">
                            <strong>安装后可预览</strong>
                            <span>安装该扩展后即可在这里查看它的积木。</span>
                        </div>
                    ) : null}
                    {previewState.status === 'failed' ? (
                        <div className="sky-extdet-note" role="status">
                            <strong>无法预览</strong>
                            <span>{previewState.error}</span>
                            <button
                                type="button"
                                className="sky-extdet-retry"
                                onClick={() => setRetryTick(tick => tick + 1)}
                            >
                                重试
                            </button>
                        </div>
                    ) : null}
                    {previewState.status === 'ready' && preview ? (
                        <PreviewBlockShelf preview={preview} />
                    ) : null}
                </div>
            </section>
        </div>
    );

    if (typeof document === 'undefined' || !document.body) return content;
    return ReactDOM.createPortal(content, document.body);
};

ExtensionDetail.propTypes = {
    favorite: PropTypes.bool,
    installed: PropTypes.bool,
    item: PropTypes.object.isRequired,
    light: PropTypes.bool,
    onClose: PropTypes.func.isRequired,
    onInstall: PropTypes.func,
    onToggleFavorite: PropTypes.func,
    onUninstall: PropTypes.func,
    sourceColor: PropTypes.string,
    sourceLabel: PropTypes.string,
    vm: PropTypes.object
};

export default ExtensionDetail;