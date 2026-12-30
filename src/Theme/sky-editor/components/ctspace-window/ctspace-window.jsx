import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import PropTypes from 'prop-types';
import classNames from 'classnames';

import ThemedWindow from '../../../../components/tw-themed-window/themed-window.jsx';
import {
    createDriveShare,
    deleteDriveFile,
    driveWebUrl,
    fetchDriveDownloadUrl,
    fetchDriveFiles,
    fetchDriveUsage,
    formatBytes,
    formatDate,
    patchDriveFile,
    pointerDriveSession,
    replaceDriveFile,
    revokeDriveShare,
    uploadDriveFile
} from '../../../../lib/sky-pointerdrive-api.js';
import {accounts} from '../../../../../../skyeditor-account/src/index.js';
import notificationCenter from '../../../../lib/sky-notification-center.js';
import {exportProjectArchive} from '../../../../lib/project-formats/export-formats';
import {FORMAT} from '../../../../lib/project-formats/detect';
import {flushThumbnails} from '../../../../lib/sky-3d-thumbnails.js';
import {loadModelPreview} from '../../../../lib/sky-model-preview.js';
import {
    buildCloudImportOptions,
    isCloudSendCandidate,
    runCloudImportOption,
    writeCloudDragData
} from '../../../../lib/cloud-asset-dnd.js';
import pointerdriveIcon from './pointerdrive-logo.png';
import Icon from './ctspace-icons.jsx';
import styles from './ctspace-window.css';
import {t as skyT} from '../../lib/i18n.js';

const TYPE_META = {
    sb3: {label: '作品', icon: 'project'},
    model: {label: '3D 模型', icon: 'cube'},
    image: {label: '图片', icon: 'image'},
    audio: {label: '音频', icon: 'audio'},
    video: {label: '视频', icon: 'video'},
    sprite: {label: '角色', icon: 'user'},
    other: {label: '文件', icon: 'file'}
};

const TYPE_FILTERS = [
    {id: 'all', label: '全部文件', icon: 'grid'},
    {id: 'sb3', label: '作品', icon: 'project'},
    {id: 'model', label: '3D 模型', icon: 'cube'},
    {id: 'image', label: '图片', icon: 'image'},
    {id: 'audio', label: '音频', icon: 'audio'},
    {id: 'video', label: '视频', icon: 'video'},
    {id: 'sprite', label: '角色', icon: 'user'},
    {id: 'other', label: '其他', icon: 'file'}
];

const SORT_OPTIONS = [
    {value: 'recent', label: '最近上传'},
    {value: 'name', label: '文件名'},
    {value: 'size', label: '文件大小'},
    {value: 'oldest', label: '最早上传'}
];

const imageExt = /\.(avif|bmp|gif|jpe?g|png|svg|webp|ktx2|hdr|exr)$/i;
const modelExt = /\.(glb|gltf|obj|stl|fbx|mtl)$/i;
const audioExt = /\.(aac|flac|m4a|mp3|ogg|wav)$/i;
const videoExt = /\.(avi|m4v|mkv|mov|mp4|webm)$/i;
const spriteExt = /\.(sprite2|sprite3)$/i;
const projectExt = /\.(sb3|skye|skye3d|ocb|star|rj[23]?)$/i;
const modelMime = /^model\//i;

// 云盘开放接口没有公开的单文件上限；这里先挡在 100 MB，
// 避免浏览大模型时传到一半才被服务端拒绝，也避免耗尽剩余配额。
const MAX_DRIVE_FILE_BYTES = 100 * 1024 * 1024;

// 首次打开云盘时偶发 CORS 预检 / DNS 冷启动失败，自动重试两次再显示错误页。
const DRIVE_LOAD_RETRY_DELAYS = [600, 1200];
const isRetryableDriveLoadError = error => {
    if (!error) return false;
    const status = Number(error.status) || 0;
    if (status === 0) return true;
    return status === 408 || status === 425 || status === 429 || status >= 500;
};
const waitFor = ms => new Promise(resolve => window.setTimeout(resolve, ms));

const fileNameOf = file => (file && (file.filename || file.name)) || skyT("未命名文件");

const fileIdOf = file => String((file && (file.id != null ? file.id : file.shareId)) || '');

/** 指向云盘：分享状态以 token / url 为准，文件本身不再有 shareId 字段 */
const shareIdOf = file => (file && (file.shareToken || file.shareId || file.share)) || '';

const shareUrlOf = file => (file && file.shareUrl) || '';

const fileSizeOf = file => {
    const size = Number(file && file.size);
    return Number.isFinite(size) && size > 0 ? size : 0;
};

const fileDateOf = file => {
    const value = file && (file.createdAt || file.uploadedAt);
    const date = value ? new Date(value) : null;
    return date && !Number.isNaN(date.getTime()) ? date : null;
};

const typeFromName = name => {
    const value = String(name || '');
    if (projectExt.test(value)) return 'sb3';
    if (spriteExt.test(value)) return 'sprite';
    if (modelExt.test(value)) return 'model';
    if (imageExt.test(value)) return 'image';
    if (audioExt.test(value)) return 'audio';
    if (videoExt.test(value)) return 'video';
    return 'other';
};

const fileTypeOf = file => {
    const raw = String((file && file.fileType) || '').toLowerCase();
    if (TYPE_META[raw] && raw !== 'other') return raw;
    if (modelMime.test(String((file && file.mime) || ''))) return 'model';
    // 网关经常把 .sprite3 / .skye / .ocb 统一标成 other，按扩展名再识别一次。
    return typeFromName(fileNameOf(file));
};

/**
 * 指向云盘没有独立的 ACL：文件默认只有本人可见，
 * 「公开访问」= 已经生成分享链接（30 天有效），收回分享即回到仅自己可见。
 * 访问密码在开放 API 里没有对应能力，hasPassword 恒为 false，入口保留但不可用。
 */
const isPublicFile = file => Boolean(file && file.isPublic);
const hasPassword = () => false;

const formatRelativeTime = value => {
    if (!value) return skyT("时间未知");
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return skyT("时间未知");
    const now = new Date();
    const sameDay = date.getFullYear() === now.getFullYear() &&
        date.getMonth() === now.getMonth() &&
        date.getDate() === now.getDate();
    const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
    if (sameDay) return `今天 ${time}`;
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    if (date.getFullYear() === yesterday.getFullYear() &&
        date.getMonth() === yesterday.getMonth() &&
        date.getDate() === yesterday.getDate()) {
        return `昨天 ${time}`;
    }
    if (date.getFullYear() === now.getFullYear()) {
        return `${date.getMonth() + 1}月${date.getDate()}日`;
    }
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

const formatFullDate = value => {
    if (!value) return skyT("时间未知");
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? skyT("时间未知") : formatDate(date);
};

const copyText = async text => {
    if (!text) return false;
    try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(text);
            return true;
        }
    } catch (e) {
        // 非安全上下文/禁用剪贴板时走 execCommand 兜底
    }
    try {
        const input = document.createElement('textarea');
        input.value = text;
        input.setAttribute('readonly', 'readonly');
        input.style.position = 'fixed';
        input.style.opacity = '0';
        document.body.appendChild(input);
        input.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(input);
        return ok;
    } catch (e) {
        return false;
    }
};

const eventHasFiles = event => {
    const types = event && event.dataTransfer && event.dataTransfer.types;
    return Boolean(types && Array.from(types).indexOf('Files') !== -1);
};

const fileAccept = '.sb3,.skye,.skye3d,.ocb,.sprite2,.sprite3,.glb,.gltf,.obj,.stl,.fbx,.mtl,image/*,audio/*,video/*';

/**
 * 上传前校验单文件大小和剩余配额。
 * @param {File} file 待上传文件
 * @param {number} quotaLeft 剩余空间；0 表示容量未知
 * @returns {string} 错误文案，空串表示通过
 */
const uploadSizeError = (file, quotaLeft) => {
    const size = Number(file && file.size) || 0;
    if (size > MAX_DRIVE_FILE_BYTES) {
        return `单个文件不能超过 ${formatBytes(MAX_DRIVE_FILE_BYTES)}`;
    }
    if (quotaLeft > 0 && size > quotaLeft) {
        return `云盘剩余空间不足（剩余 ${formatBytes(quotaLeft)}）`;
    }
    return '';
};

const Dialog = ({
    title,
    description,
    children,
    footer,
    onClose,
    busy = false,
    width = 420
}) => {
    const rootRef = useRef(null);
    const closeRef = useRef(onClose);
    const busyRef = useRef(busy);
    closeRef.current = onClose;
    busyRef.current = busy;

    useEffect(() => {
        const previous = document.activeElement;
        const timer = window.setTimeout(() => {
            if (rootRef.current) rootRef.current.focus();
        }, 0);

        const handleKeyDown = event => {
            if (event.key === 'Escape' && !busyRef.current) {
                event.preventDefault();
                event.stopPropagation();
                closeRef.current();
                return;
            }
            if (event.key !== 'Tab' || !rootRef.current) return;
            const items = Array.from(rootRef.current.querySelectorAll(
                'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href]'
            )).filter(item => item.offsetParent !== null);
            if (!items.length) return;
            const first = items[0];
            const last = items[items.length - 1];
            const active = document.activeElement;
            if (event.shiftKey && (active === first || !rootRef.current.contains(active))) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && (active === last || !rootRef.current.contains(active))) {
                event.preventDefault();
                first.focus();
            }
        };

        document.addEventListener('keydown', handleKeyDown, true);
        return () => {
            window.clearTimeout(timer);
            document.removeEventListener('keydown', handleKeyDown, true);
            if (previous && typeof previous.focus === 'function') previous.focus();
        };
    }, []);

    return (
        <div
            className={styles.dialogBackdrop}
            onMouseDown={event => {
                if (event.target === event.currentTarget && !busyRef.current) closeRef.current();
            }}
            role="presentation"
        >
            <div
                aria-busy={busy || undefined}
                aria-label={title}
                aria-modal="true"
                className={styles.dialog}
                ref={rootRef}
                role="dialog"
                style={{maxWidth: width, outline: 'none'}}
                tabIndex={-1}
            >
                <div className={styles.dialogHead}>
                    <div>
                        <div className={styles.dialogEyebrow}>{skyT("指向云盘")}</div>
                        <h2>{title}</h2>
                        {description ? <p>{description}</p> : null}
                    </div>
                    <button
                        aria-label={skyT("关闭对话框")}
                        className={styles.iconButton}
                        disabled={busy}
                        onClick={() => closeRef.current()}
                        type="button"
                    >
                        <Icon name="close" size={16}/>
                    </button>
                </div>
                <div className={styles.dialogBody}>{children}</div>
                {footer ? <div className={styles.dialogFooter}>{footer}</div> : null}
            </div>
        </div>
    );
};

Dialog.propTypes = {
    busy: PropTypes.bool,
    children: PropTypes.node,
    description: PropTypes.string,
    footer: PropTypes.node,
    onClose: PropTypes.func.isRequired,
    title: PropTypes.string.isRequired,
    width: PropTypes.number
};

const SelectionCheckbox = ({checked, indeterminate = false, onChange, label, className}) => {
    const inputRef = useRef(null);
    useEffect(() => {
        if (inputRef.current) inputRef.current.indeterminate = indeterminate;
    }, [indeterminate]);

    return (
        <label
            className={classNames(styles.checkWrap, className)}
            onClick={event => event.stopPropagation()}
        >
            <input
                aria-label={label}
                checked={checked}
                onChange={event => onChange(event.target.checked)}
                ref={inputRef}
                type="checkbox"
            />
            <span aria-hidden="true" className={styles.checkbox}>
                <Icon name="check" size={11} strokeWidth={2.2}/>
                <i className={styles.checkboxDash}/>
            </span>
        </label>
    );
};

SelectionCheckbox.propTypes = {
    checked: PropTypes.bool.isRequired,
    className: PropTypes.string,
    indeterminate: PropTypes.bool,
    label: PropTypes.string.isRequired,
    onChange: PropTypes.func.isRequired
};

/**
 * 图片缩略图：指向云盘的下载地址是短时的，必须按需换取。
 * 进入视口才请求，避免一次列表把上百个 /download 打满限流。
 */
const LazyDrivePreview = ({file, large = false}) => {
    const id = fileIdOf(file);
    const type = fileTypeOf(file);
    const isImage = type === 'image';
    const isModel = type === 'model';
    const [url, setUrl] = useState('');
    const holderRef = useRef(null);

    useEffect(() => {
        setUrl('');
        if ((!isImage && !isModel) || !id || typeof IntersectionObserver === 'undefined') return undefined;
        const node = holderRef.current;
        if (!node) return undefined;
        let cancelled = false;
        const load = () => {
            fetchDriveDownloadUrl(id, true)
                .then(next => {
                    if (!next || cancelled) return null;
                    if (isImage) {
                        setUrl(next);
                        return null;
                    }
                    return loadModelPreview({url: next, name: fileNameOf(file), size: file.size, key: id})
                        .then(dataUrl => {
                            if (!cancelled && dataUrl) setUrl(dataUrl);
                        });
                })
                .catch(() => {
                    // 预览失败就保留文件类型图标
                });
        };
        const observer = new IntersectionObserver(entries => {
            if (entries.some(entry => entry.isIntersecting)) {
                observer.disconnect();
                load();
            }
        }, {rootMargin: '160px'});
        observer.observe(node);
        return () => {
            cancelled = true;
            observer.disconnect();
        };
    }, [id, isImage, isModel, fileNameOf(file), file.size]);

    return (
        <div className={classNames(styles.previewInner, large && styles.previewLarge)} ref={holderRef}>
            {url ? (
                <img
                    alt=""
                    className={styles.previewImage}
                    loading="lazy"
                    onError={() => setUrl('')}
                    src={url}
                />
            ) : null}
            {url ? null : (
                <span className={styles.fileGlyph} data-type={type}>
                    <Icon name={TYPE_META[type].icon} size={large ? 42 : 24}/>
                </span>
            )}
        </div>
    );
};

LazyDrivePreview.propTypes = {
    file: PropTypes.object.isRequired,
    large: PropTypes.bool
};

/**
 * 指向云盘窗口（原创客次元云盘）。
 * 界面沿用旧窗口；数据经 sky-pointerdrive-api 走本机网关（/pdrive）访问 Cloudreve v4 接口。
 */
const CtspaceWindow = ({vm, projectTitle, onClose}) => {
    const [session, setSession] = useState(() => pointerDriveSession.getSnapshot());
    const token = session.token;
    const user = session.user;
    // 2D 项目不应在云盘列表里看到 3D 模型；3D 项目才有「3D 模型」筛选项。
    const is3dProject = Boolean(vm && vm.runtime && vm.runtime.sky3d && vm.runtime.sky3d.enabled);

    // fileId -> {token, url}：开放 API 的列表不带分享状态，本地按操作记忆
    const [shares, setShares] = useState(() => new Map());
    const [loginBusy, setLoginBusy] = useState(false);
    const [files, setFiles] = useState(null);
    const [usage, setUsage] = useState(null);
    const [listBusy, setListBusy] = useState(false);
    const [loadError, setLoadError] = useState('');
    const [query, setQuery] = useState('');
    const [activeType, setActiveType] = useState('all');
    const [sortBy, setSortBy] = useState('recent');
    const [viewMode, setViewMode] = useState('grid');
    const [selectedIds, setSelectedIds] = useState(() => new Set());
    const [activeFileId, setActiveFileId] = useState('');
    const [uploads, setUploads] = useState([]);
    const [transferBusy, setTransferBusy] = useState(false);
    const [projectPreparing, setProjectPreparing] = useState(false);
    const [dragActive, setDragActive] = useState(false);
    const [replaceProgress, setReplaceProgress] = useState(null);
    const [dialog, setDialog] = useState(null);
    const [importPicker, setImportPicker] = useState(null);
    const [menu, setMenu] = useState(null);
    const [actionBusy, setActionBusy] = useState('');
    const [notice, setNotice] = useState(null);

    const mountedRef = useRef(true);
    const windowRef = useRef(null);
    const loadSeqRef = useRef(0);
    const transferBusyRef = useRef(false);
    const sharesRef = useRef(shares);
    const sharePendingRef = useRef(new Map());
    const reauthPromptedRef = useRef(false);
    const uploadAbortRef = useRef(null);
    const replaceAbortRef = useRef(null);
    const dragDepthRef = useRef(0);
    const fileInputRef = useRef(null);
    const replaceInputRef = useRef(null);
    const replaceTargetRef = useRef('');
    const noticeTimerRef = useRef(null);
    const dialogInputRef = useRef(null);
    const dialogConfirmRef = useRef(null);

    const showNotice = useCallback((text, isError = false) => {
        if (!mountedRef.current) return;
        setNotice({text, isError, key: Date.now()});
        if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = window.setTimeout(() => {
            if (mountedRef.current) setNotice(null);
        }, isError ? 6200 : 3200);
    }, []);

    /** 上传 / 删除结果同时进入编辑器右下角的全局通知中心 */
    const showGlobalNotice = useCallback((text, type = 'success', options = {}) => {
        if (!text) return;
        try {
            notificationCenter.show(text, type, {
                title: options.title || skyT("指向云盘"),
                key: options.key,
                duration: options.duration
            });
        } catch (error) {
            // 全局通知失败不影响云盘本身的操作结果
        }
    }, []);

    useEffect(() => {
        sharesRef.current = shares;
    }, [shares]);

    /** 把分享结果同时写回 shares 表和当前文件对象（列表不重载也能立刻变状态） */
    const applyShare = useCallback((fileId, share) => {
        const id = String(fileId || '');
        if (!id) return;
        setShares(previous => {
            const next = new Map(previous);
            if (share && share.url) next.set(id, share);
            else next.delete(id);
            sharesRef.current = next;
            return next;
        });
        setFiles(previous => (previous || []).map(file => {
            if (fileIdOf(file) !== id) return file;
            return {
                ...file,
                isPublic: Boolean(share && share.url),
                shareToken: (share && share.token) || '',
                shareUrl: (share && share.url) || ''
            };
        }));
    }, []);

    /**
     * 取分享链接：已有就复用，没有再创建（force=true 会先收回旧链接）。
     * 并发点击合并成同一个请求，避免同一文件生成多条链接。
     */
    const ensureShare = useCallback(async (file, options = {}) => {
        const id = fileIdOf(file);
        if (!id) throw new Error(skyT("缺少文件 id"));
        const current = sharesRef.current.get(id);
        if (current && current.url && !options.force) return current;
        const pending = sharePendingRef.current.get(id);
        if (pending && !options.force) return pending;

        const task = (async () => {
            if (current && current.token) {
                try {
                    await revokeDriveShare(current.token);
                } catch (error) {
                    // 旧链接失效失败不阻塞新链接生成
                }
            }
            const share = await createDriveShare(id);
            if (!share || !share.url) throw new Error(skyT("服务器没有返回分享链接"));
            applyShare(id, share);
            return share;
        })();
        sharePendingRef.current.set(id, task);
        try {
            return await task;
        } finally {
            if (sharePendingRef.current.get(id) === task) sharePendingRef.current.delete(id);
        }
    }, [applyShare]);

    const handleLogout = useCallback(() => {
        loadSeqRef.current += 1;
        if (uploadAbortRef.current) {
            uploadAbortRef.current.abort();
            uploadAbortRef.current = null;
        }
        if (replaceAbortRef.current) {
            replaceAbortRef.current.abort();
            replaceAbortRef.current = null;
        }
        transferBusyRef.current = false;
        pointerDriveSession.clear();
        setFiles(null);
        setUsage(null);
        setLoadError('');
        setQuery('');
        setActiveType('all');
        setSelectedIds(new Set());
        setActiveFileId('');
        setUploads([]);
        setShares(new Map());
        sharesRef.current = new Map();
        sharePendingRef.current.clear();
        reauthPromptedRef.current = false;
        setTransferBusy(false);
        setListBusy(false);
        setProjectPreparing(false);
        setDragActive(false);
        setReplaceProgress(null);
        setDialog(null);
        setMenu(null);
        setActionBusy('');
    }, []);

    const loadDrive = useCallback(async () => {
        if (!pointerDriveSession.getToken()) return;
        const seq = ++loadSeqRef.current;
        setListBusy(true);
        setLoadError('');
        const fetchSnapshot = () => Promise.all([
            fetchDriveFiles(1, 100),
            // 用量拿不到不该挡住文件列表
            fetchDriveUsage().catch(() => null)
        ]);
        try {
            let snapshot;
            for (let attempt = 0; attempt <= DRIVE_LOAD_RETRY_DELAYS.length; attempt += 1) {
                try {
                    // eslint-disable-next-line no-await-in-loop
                    snapshot = await fetchSnapshot();
                    break;
                } catch (error) {
                    if (!mountedRef.current || seq !== loadSeqRef.current) return;
                    const canRetry = attempt < DRIVE_LOAD_RETRY_DELAYS.length &&
                        isRetryableDriveLoadError(error);
                    if (!canRetry) throw error;
                    // 首次打开不立刻弹错误，先静默重连，避免用户看到“云盘没有连接上”。
                    // eslint-disable-next-line no-await-in-loop
                    await waitFor(DRIVE_LOAD_RETRY_DELAYS[attempt]);
                    if (!mountedRef.current || seq !== loadSeqRef.current) return;
                }
            }
            const [list, quota] = snapshot;
            if (!mountedRef.current || seq !== loadSeqRef.current) return;
            const items = Array.isArray(list) ? list : (list && (list.items || list.files)) || [];
            const shareMap = sharesRef.current;
            const nextFiles = (Array.isArray(items) ? items : []).map(file => {
                const share = shareMap.get(fileIdOf(file));
                if (!share || !share.url) return {...file, isPublic: false, shareToken: '', shareUrl: ''};
                return {...file, isPublic: true, shareToken: share.token || '', shareUrl: share.url};
            });
            setFiles(nextFiles);
            setUsage(quota || (list && list.usage) || null);
            const valid = new Set(nextFiles.map(fileIdOf));
            setSelectedIds(previous => {
                const next = new Set(Array.from(previous).filter(id => valid.has(id)));
                return next.size === previous.size ? previous : next;
            });
        } catch (error) {
            if (!mountedRef.current || seq !== loadSeqRef.current) return;
            if (error.status === 401) {
                handleLogout();
                showNotice(skyT("登录已过期，请重新登录"), true);
                return;
            }
            if (error.code === 'INSUFFICIENT_SCOPE' && !reauthPromptedRef.current) {
                // 会话权限不足：重新唤起指向云盘登录
                reauthPromptedRef.current = true;
                accounts.openLogin('pdrive').catch(() => {});
                return;
            }
            setLoadError(error.message || skyT("云盘加载失败"));
            showNotice(error.message || skyT("云盘加载失败"), true);
        } finally {
            if (mountedRef.current && seq === loadSeqRef.current) setListBusy(false);
        }
    }, [handleLogout, showNotice]);

    const handleApiFailure = useCallback((error, fallback) => {
        if (error && error.status === 401) {
            handleLogout();
            showNotice(skyT("登录已过期，请重新登录"), true);
            return true;
        }
        showNotice((error && error.message) || fallback, true);
        return false;
    }, [handleLogout, showNotice]);

    const handleCopy = useCallback(async (text, label) => {
        const ok = await copyText(text);
        if (mountedRef.current) {
            showNotice(ok ? (label || skyT("链接已复制")) : skyT("复制失败，请手动选择链接"), !ok);
        }
    }, [showNotice]);

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
            loadSeqRef.current += 1;
            if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
            if (uploadAbortRef.current) uploadAbortRef.current.abort();
            if (replaceAbortRef.current) replaceAbortRef.current.abort();
        };
    }, []);

    useEffect(() => pointerDriveSession.subscribe(setSession), []);

    useEffect(() => {
        if (!token) {
            setFiles(null);
            setUsage(null);
            setLoadError('');
            setSelectedIds(new Set());
            setActiveFileId('');
            setUploads([]);
            return;
        }
        setFiles(null);
        setUsage(null);
        setLoadError('');
        setSelectedIds(new Set());
        setActiveFileId('');
        setUploads([]);
        loadDrive();
    }, [token, loadDrive]);

    useEffect(() => {
        if (!token || user) return undefined;
        pointerDriveSession.refresh().catch(() => {
            // 网络错误保留本地登录态，云盘列表自己会给出可重试错误
        });
        return undefined;
    }, [token, user]);

    useEffect(() => {
        setSelectedIds(new Set());
    }, [activeType, query]);

    useEffect(() => {
        if (!is3dProject && activeType === 'model') setActiveType('all');
    }, [activeType, is3dProject]);

    useEffect(() => {
        if (!activeFileId) return undefined;
        if (files && !files.some(file => fileIdOf(file) === activeFileId)) {
            setActiveFileId('');
            return undefined;
        }
        if (!dialog) {
            const handleKeyDown = event => {
                if (event.key === 'Escape') {
                    event.preventDefault();
                    event.stopPropagation();
                    setActiveFileId('');
                }
            };
            document.addEventListener('keydown', handleKeyDown, true);
            return () => document.removeEventListener('keydown', handleKeyDown, true);
        }
        return undefined;
    }, [activeFileId, files, dialog]);

    useEffect(() => {
        if (!menu) return undefined;
        const handleKeyDown = event => {
            if (event.key === 'Escape') {
                event.preventDefault();
                setMenu(null);
            }
        };
        const closeOnResize = () => setMenu(null);
        document.addEventListener('keydown', handleKeyDown, true);
        window.addEventListener('resize', closeOnResize);
        return () => {
            document.removeEventListener('keydown', handleKeyDown, true);
            window.removeEventListener('resize', closeOnResize);
        };
    }, [menu]);

    const handleOpenLogin = async () => {
        if (loginBusy) return;
        setLoginBusy(true);
        try {
            const profile = await accounts.requireLogin('pdrive');
            if (!profile) return;
            showNotice(skyT("登录成功，正在同步云盘"));
        } catch (error) {
            showNotice(error.message || skyT("登录失败，请稍后重试"), true);
        } finally {
            if (mountedRef.current) setLoginBusy(false);
        }
    };

    const runUpload = useCallback(async (fileList, options = {}) => {
        const list = Array.from(fileList || []).filter(Boolean);
        if (!list.length) return;
        const ownsLock = !options.lockHeld;
        if (ownsLock) {
            if (transferBusyRef.current) {
                showNotice(skyT("正在传输文件，请稍候"), true);
                return;
            }
            transferBusyRef.current = true;
            setTransferBusy(true);
        }

        const batchId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const used = Math.max(0, Number(usage && usage.used) || 0);
        const limit = Math.max(0, Number(usage && usage.limit) || 0);
        const quotaLeft = Math.max(0, limit - used);
        let plannedBytes = 0;
        const entries = list.map((file, index) => ({
            key: `${batchId}-${index}`,
            name: file.name,
            size: file.size,
            progress: 0,
            status: 'queued',
            error: '',
            shareId: ''
        }));
        const validFiles = [];
        entries.forEach((entry, index) => {
            const file = list[index];
            const left = quotaLeft > 0 ? Math.max(0, quotaLeft - plannedBytes) : 0;
            const sizeError = uploadSizeError(file, left);
            if (sizeError) {
                entry.status = 'error';
                entry.error = sizeError;
                return;
            }
            plannedBytes += Number(file.size) || 0;
            validFiles.push({file, entry});
        });
        setUploads(previous => previous
            .filter(item => item.status === 'queued' || item.status === 'uploading' || item.status === 'error')
            .concat(entries));

        // 云盘按文件 id 认身份，同名不会覆盖。这里只提前说清楚，
        // 避免用户看到列表里出现两个同名文件以为是重复上传。
        const existingNames = new Set((files || []).map(item => item && item.name));
        const duplicated = entries.filter(entry => existingNames.has(entry.name));
        if (duplicated.length && typeof showNotice === 'function') {
            showNotice(`有 ${duplicated.length} 个同名文件，将作为新文件保存，不覆盖原文件`, false);
        }

        const controller = new AbortController();
        uploadAbortRef.current = controller;
        let succeeded = 0;
        let failed = entries.filter(item => item.status === 'error').length;
        let lastSaved = null;

        try {
            for (let index = 0; index < validFiles.length; index += 1) {
                if (!mountedRef.current || controller.signal.aborted) break;
                const {file, entry} = validFiles[index];
                setUploads(previous => previous.map(item => (
                    item.key === entry.key ? {...item, status: 'uploading', progress: 0, error: ''} : item
                )));
                try {
                    const saved = await uploadDriveFile(
                        file,
                        progress => {
                            if (!mountedRef.current) return;
                            setUploads(previous => previous.map(item => (
                                item.key === entry.key ? {...item, progress: Math.max(item.progress, progress)} : item
                            )));
                        },
                        controller.signal
                    );
                    succeeded += 1;
                    lastSaved = saved || lastSaved;
                    setUploads(previous => previous.map(item => (
                        item.key === entry.key ?
                            {...item, status: 'success', progress: 1, shareId: (saved && (saved.shareId || saved.id)) || ''} :
                            item
                    )));
                } catch (error) {
                    if (controller.signal.aborted) break;
                    if (error && error.status === 401) {
                        handleLogout();
                        showNotice(skyT("登录已过期，请重新登录"), true);
                        showGlobalNotice(skyT("登录已过期，云盘上传已中止，请重新登录"), 'error', {
                            title: skyT("云盘上传已中止"),
                            key: 'ctspace-upload'
                        });
                        break;
                    }
                    failed += 1;
                    setUploads(previous => previous.map(item => (
                        item.key === entry.key ?
                            {...item, status: 'error', error: error.message || skyT("上传失败")} :
                            item
                    )));
                }
            }
        } finally {
            if (uploadAbortRef.current === controller) uploadAbortRef.current = null;
            if (ownsLock) {
                transferBusyRef.current = false;
                if (mountedRef.current) setTransferBusy(false);
            }
        }

        if (!mountedRef.current || !pointerDriveSession.getToken()) return;
        if (succeeded > 0) await loadDrive();
        if (succeeded > 0 || failed > 0) {
            const message = failed > 0 ?
                `上传完成：${succeeded} 个成功，${failed} 个失败` :
                `已上传 ${succeeded} 个文件`;
            showNotice(message, failed > 0);
            showGlobalNotice(message, failed > 0 ? 'error' : 'success', {
                title: failed > 0 ? skyT("云盘上传未完成") : skyT("云盘上传完成"),
                key: 'ctspace-upload'
            });
        }
        if (options.autoCopy && lastSaved && lastSaved.id) {
            // 上传完成后不直接建链接，打开创建分享弹窗由用户确认
            setDialog({type: 'share', fileId: String(lastSaved.id), error: ''});
        }
    }, [handleCopy, handleLogout, loadDrive, showGlobalNotice, showNotice, usage]);

    const handleUploadFiles = event => {
        const input = event.target;
        const selected = input.files;
        input.value = '';
        if (selected && selected.length) runUpload(selected);
    };

    const handleUploadClick = () => {
        if (transferBusyRef.current || projectPreparing) {
            showNotice(skyT("正在传输文件，请稍候"), true);
            return;
        }
        if (fileInputRef.current) {
            fileInputRef.current.value = '';
            fileInputRef.current.click();
        }
    };

    const handleUploadCurrent = async () => {
        if (!vm) {
            showNotice(skyT("当前没有打开的项目"), true);
            return;
        }
        if (transferBusyRef.current || projectPreparing) {
            showNotice(skyT("正在传输文件，请稍候"), true);
            return;
        }
        transferBusyRef.current = true;
        setTransferBusy(true);
        setProjectPreparing(true);
        try {
            const base = String(projectTitle || skyT("未命名作品"))
                .replace(/[\\/:*?"<>|]/g, '-')
                .slice(0, 80);
            const runtime = vm.runtime;
            const is3d = Boolean(runtime && runtime.sky3d && runtime.sky3d.enabled);
            let blob = await vm.saveProjectSb3();
            if (!mountedRef.current) return;
            let ext = 'sb3';
            if (is3d) {
                // 3D 项目不能只传裸 sb3：补 sky.json + .thumbs/，否则云盘里只是一份
                // 原版 Scratch 认不出的半成品。
                flushThumbnails(vm);
                const thumbnails = (runtime.targets || [])
                    .filter(target => target && !target.isStage && target.space === 'content' && target.thumbnail)
                    .map(target => ({
                        targetId: target.id,
                        name: target.getName ? target.getName() : 'sprite',
                        dataUrl: target.thumbnail
                    }));
                blob = await exportProjectArchive(blob, FORMAT.SKYE3D, {
                    title: base,
                    mode: runtime.sky3d.mode,
                    thumbnails: thumbnails
                });
                ext = 'skye3d';
            }
            if (!mountedRef.current) return;
            const stamp = new Date();
            const suffix = `${stamp.getFullYear()}${String(stamp.getMonth() + 1).padStart(2, '0')}${String(stamp.getDate()).padStart(2, '0')}-${String(stamp.getHours()).padStart(2, '0')}${String(stamp.getMinutes()).padStart(2, '0')}`;
            const file = new File([blob], `${base}-${suffix}.${ext}`, {type: 'application/octet-stream'});
            await runUpload([file], {lockHeld: true, autoCopy: true});
        } catch (error) {
            showNotice(error.message || skyT("当前作品上传失败"), true);
            showGlobalNotice(error.message || skyT("当前作品上传失败"), 'error', {
                title: skyT("云盘上传失败"),
                key: 'ctspace-upload'
            });
        } finally {
            transferBusyRef.current = false;
            if (mountedRef.current) {
                setTransferBusy(false);
                setProjectPreparing(false);
            }
        }
    };

    const handleDragEnter = event => {
        if (!eventHasFiles(event)) return;
        event.preventDefault();
        dragDepthRef.current += 1;
        setDragActive(true);
    };

    const handleDragOver = event => {
        if (!eventHasFiles(event)) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    };

    const handleDragLeave = () => {
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) setDragActive(false);
    };

    const handleDrop = event => {
        if (!eventHasFiles(event)) return;
        event.preventDefault();
        dragDepthRef.current = 0;
        setDragActive(false);
        if (event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files.length) {
            runUpload(event.dataTransfer.files);
        }
    };

    const handleRequestReplace = file => {
        if (!file || transferBusyRef.current || projectPreparing || replaceProgress || actionBusy) {
            showNotice(skyT("当前有文件正在处理，请稍候"), true);
            return;
        }
        replaceTargetRef.current = fileIdOf(file);
        if (replaceInputRef.current) {
            replaceInputRef.current.value = '';
            replaceInputRef.current.click();
        }
    };

    const handleReplaceSelected = async event => {
        const input = event.target;
        const selected = input.files && input.files[0];
        input.value = '';
        const targetId = replaceTargetRef.current;
        replaceTargetRef.current = '';
        if (!selected || !targetId) return;
        const target = (files || []).find(file => fileIdOf(file) === targetId);
        if (!target) {
            showNotice(skyT("目标文件已不在列表中，请刷新后重试"), true);
            return;
        }
        const used = Math.max(0, Number(usage && usage.used) || 0);
        const limit = Math.max(0, Number(usage && usage.limit) || 0);
        const quotaLeft = Math.max(0, limit - used);
        // 覆盖上传也会先传新文件再删旧文件，替换本身不释放空间，按新文件大小校验。
        const sizeError = uploadSizeError(selected, quotaLeft);
        if (sizeError) {
            showNotice(sizeError, true);
            return;
        }
        const controller = new AbortController();
        replaceAbortRef.current = controller;
        setReplaceProgress({id: targetId, name: fileNameOf(target), fileName: selected.name, progress: 0});
        try {
            await replaceDriveFile(
                target.id != null ? target.id : targetId,
                selected,
                progress => {
                    if (mountedRef.current) {
                        setReplaceProgress(previous => (
                            previous && previous.id === targetId ?
                                {...previous, progress: Math.max(previous.progress, progress)} :
                                previous
                        ));
                    }
                },
                controller.signal
            );
            if (!mountedRef.current) return;
            applyShare(targetId, null);
            await loadDrive();
            showNotice(skyT("内容已替换；旧分享链接已随旧文件失效，需要重新生成"));
        } catch (error) {
            if (!controller.signal.aborted) handleApiFailure(error, skyT("覆盖上传失败"));
        } finally {
            if (replaceAbortRef.current === controller) replaceAbortRef.current = null;
            if (mountedRef.current) setReplaceProgress(null);
        }
    };

    const handleRefresh = () => {
        loadDrive();
    };

    const handleOpenWeb = () => {
        window.open(driveWebUrl(), '_blank', 'noopener,noreferrer');
    };

    const handleCopyShare = async file => {
        if (!file) return;
        try {
            const share = await ensureShare(file);
            if (share && share.url) await handleCopy(share.url, skyT("分享链接已复制（30 天有效）"));
        } catch (error) {
            handleApiFailure(error, skyT("获取分享链接失败"));
        }
    };

    const handleOpenShare = async file => {
        if (!file) return;
        try {
            const share = await ensureShare(file);
            if (share && share.url) window.open(share.url, '_blank', 'noopener,noreferrer');
        } catch (error) {
            handleApiFailure(error, skyT("打开分享页失败"));
        }
    };

    const handleDownload = async file => {
        if (!file) return;
        try {
            const url = await fetchDriveDownloadUrl(fileIdOf(file), false);
            if (!url) {
                showNotice(skyT("服务器没有返回下载地址"), true);
                return;
            }
            window.open(url, '_blank', 'noopener,noreferrer');
        } catch (error) {
            handleApiFailure(error, skyT("获取下载地址失败"));
        }
    };

    /**
     * 云盘 → 当前项目：先让用户选目标（角色 / 舞台 / 新角色 / 新项目），
     * 再下载。这样 3D 角色、2D 角色、舞台收不收文件，在下载前就能看清。
     * @param {object} file 云盘文件
     */
    const openImportPicker = file => {
        if (!file || transferBusy || projectPreparing || actionBusy) return;
        const options = buildCloudImportOptions(vm, file);
        if (!options.length) {
            showNotice(skyT("这个文件没有可用的导入目标"), true);
            return;
        }
        const firstEnabled = options.find(option => !option.disabled) || options[0];
        setImportPicker({
            fileId: fileIdOf(file),
            optionKey: firstEnabled.key,
            error: ''
        });
    };

    const handleImportConfirm = async () => {
        if (!importPicker || actionBusy) return;
        const file = allFiles.find(item => fileIdOf(item) === importPicker.fileId);
        if (!file) {
            setImportPicker(previous => (previous ? {...previous, error: skyT("文件已不在列表中，请刷新后重试")} : previous));
            return;
        }
        const option = buildCloudImportOptions(vm, file)
            .find(item => item.key === importPicker.optionKey);
        if (!option || option.disabled) {
            setImportPicker(previous => (previous ? {...previous, error: option ? option.hint : skyT("没有选择有效的导入目标")} : previous));
            return;
        }
        const id = fileIdOf(file);
        setActionBusy(`import:${id}`);
        setImportPicker(previous => (previous ? {...previous, error: ''} : previous));
        try {
            const message = await runCloudImportOption({
                vm,
                file,
                optionKey: option.key
            });
            showNotice(message);
            showGlobalNotice(message, 'success', {
                title: skyT("已导入当前项目"),
                key: `ctspace-import-${id}`
            });
            setImportPicker(null);
        } catch (error) {
            const message = (error && error.message) || skyT("导入当前项目失败");
            setImportPicker(previous => (previous ? {...previous, error: message} : previous));
            showNotice(message, true);
            showGlobalNotice(message, 'error', {
                title: skyT("导入当前项目失败"),
                key: `ctspace-import-error-${id}`,
                duration: 7000
            });
        } finally {
            if (mountedRef.current) setActionBusy('');
        }
    };

    const handleTogglePublic = async file => {
        if (!file || actionBusy) return;
        const id = fileIdOf(file);
        setActionBusy(`public:${id}`);
        try {
            if (isPublicFile(file)) {
                const token = shareIdOf(file);
                if (token) await revokeDriveShare(token);
                applyShare(id, null);
                showNotice(skyT("已收回分享链接，文件仅自己可见"));
            } else {
                // 指向云盘没有独立 ACL：「公开」= 生成一条 30 天有效的分享链接
                const share = await ensureShare(file, {force: true});
                showNotice(
                    share && share.requiresPayment ?
                        skyT("已生成分享链接；该链接可能需要付费后才能访问") :
                        skyT("已生成分享链接，30 天内任何人可通过链接访问")
                );
            }
        } catch (error) {
            handleApiFailure(error, skyT("更新分享状态失败"));
        } finally {
            if (mountedRef.current) setActionBusy('');
        }
    };

    const openRename = file => {
        if (!file) return;
        setDialog({type: 'rename', fileId: fileIdOf(file), value: fileNameOf(file), error: ''});
    };

    const openPassword = () => {
        // 功能入口保留，但指向云盘的开放接口没有「访问密码」这一能力
        showNotice(skyT("指向云盘暂不支持访问密码：分享链接 30 天有效，收回分享即可限制访问"), true);
    };

    const openDelete = fileIds => {
        const ids = (Array.isArray(fileIds) ? fileIds : [fileIds])
            .map(file => (file && typeof file === 'object' ? fileIdOf(file) : String(file || '')))
            .filter(Boolean);
        if (!ids.length) return;
        setDialog({type: 'confirm', action: 'delete', fileIds: ids, error: ''});
    };

    const openRegenerate = file => {
        if (!file) return;
        setDialog({type: 'confirm', action: 'regenerate', fileIds: [fileIdOf(file)], error: ''});
    };

    const handleDialogValue = event => {
        const value = event.target.value;
        setDialog(previous => (previous ? {...previous, value, error: ''} : previous));
    };

    const handleDialogSubmit = async () => {
        if (!dialog || actionBusy) return;
        const snapshot = dialog;
        if (snapshot.type === 'rename') {
            const value = String(snapshot.value || '').trim();
            if (!value) {
                setDialog(previous => (previous ? {...previous, error: skyT("文件名不能为空")} : previous));
                return;
            }
            if (value.length > 200) {
                setDialog(previous => (previous ? {...previous, error: skyT("文件名不能超过 200 个字符")} : previous));
                return;
            }
            setActionBusy('rename');
            try {
                await patchDriveFile(snapshot.fileId, {filename: value});
                await loadDrive();
                setDialog(null);
                showNotice(skyT("文件已重命名"));
            } catch (error) {
                if (error.status === 401) {
                    handleLogout();
                    showNotice(skyT("登录已过期，请重新登录"), true);
                } else {
                    setDialog(previous => (previous ? {...previous, error: error.message || skyT("重命名失败")} : previous));
                }
            } finally {
                if (mountedRef.current) setActionBusy('');
            }
            return;
        }

        if (snapshot.type === 'password') {
            // 指向云盘没有访问密码能力，入口只保留说明
            setDialog(previous => (previous ? {...previous, error: skyT("指向云盘暂不支持访问密码")} : previous));
            return;
        }

        const fileIds = snapshot.fileIds || [];
        if (snapshot.action === 'regenerate') {
            setActionBusy('regenerate');
            try {
                const target = (files || []).find(file => fileIdOf(file) === String(fileIds[0]));
                if (!target) throw new Error(skyT("文件已不在列表中，请刷新后重试"));
                await ensureShare(target, {force: true});
                setDialog(null);
                showNotice(skyT("已生成新的分享链接，旧链接已失效"));
            } catch (error) {
                if (error.status === 401) {
                    handleLogout();
                    showNotice(skyT("登录已过期，请重新登录"), true);
                } else {
                    setDialog(previous => (previous ? {...previous, error: error.message || skyT("更换分享链接失败")} : previous));
                }
            } finally {
                if (mountedRef.current) setActionBusy('');
            }
            return;
        }

        setActionBusy('delete');
        let deleted = 0;
        let failed = 0;
        try {
            for (const id of fileIds) {
                try {
                    await deleteDriveFile(id);
                    deleted += 1;
                } catch (error) {
                    if (error.status === 401) {
                        handleLogout();
                        showNotice(skyT("登录已过期，请重新登录"), true);
                        showGlobalNotice(skyT("登录已过期，云盘删除已中止，请重新登录"), 'error', {
                            title: skyT("云盘删除已中止"),
                            key: 'ctspace-delete'
                        });
                        return;
                    }
                    failed += 1;
                }
            }
            await loadDrive();
            setSelectedIds(new Set());
            setActiveFileId('');
            setDialog(null);
            const message = failed > 0 ?
                `已删除 ${deleted} 个文件，${failed} 个失败` :
                `已删除 ${deleted} 个文件`;
            showNotice(message, failed > 0);
            showGlobalNotice(message, failed > 0 ? 'error' : 'success', {
                title: failed > 0 ? skyT("云盘删除未完成") : skyT("云盘删除完成"),
                key: 'ctspace-delete'
            });
        } finally {
            if (mountedRef.current) setActionBusy('');
        }
    };

    const handleSelection = (id, checked) => {
        setSelectedIds(previous => {
            const next = new Set(previous);
            if (checked) next.add(id);
            else next.delete(id);
            return next;
        });
    };

    const handleSelectAll = checked => {
        setSelectedIds(checked ? new Set(visibleFiles.map(fileIdOf).filter(Boolean)) : new Set());
    };

    const handleClearUploads = () => {
        setUploads(previous => previous.filter(item => item.status === 'uploading' || item.status === 'queued'));
    };

    const handleClearFilters = () => {
        setQuery('');
        setActiveType('all');
    };

    const allFiles = useMemo(() => {
        const raw = Array.isArray(files) ? files : [];
        // 2D 项目看不到 3D 模型；模型文件对 2D 角色不是可用资源。
        return is3dProject ? raw : raw.filter(file => fileTypeOf(file) !== 'model');
    }, [files, is3dProject]);
    const menuFile = useMemo(
        () => (menu ? allFiles.find(file => fileIdOf(file) === menu.fileId) || null : null),
        [allFiles, menu]
    );

    const handleCreateShare = async () => {
        if (!dialog || dialog.type !== 'share' || actionBusy) return;
        const target = allFiles.find(file => fileIdOf(file) === String(dialog.fileId));
        if (!target) {
            setDialog(previous => (previous ? {...previous, error: skyT("文件已不在列表中，请刷新后重试")} : previous));
            return;
        }
        setActionBusy('share');
        try {
            await ensureShare(target);
            showNotice(skyT("分享链接已创建，30 天内有效"));
        } catch (error) {
            if (error.status === 401) {
                handleLogout();
                showNotice(skyT("登录已过期，请重新登录"), true);
            } else {
                setDialog(previous => (previous ? {...previous, error: error.message || skyT("创建分享链接失败")} : previous));
            }
        } finally {
            if (mountedRef.current) setActionBusy('');
        }
    };
    const typeCounts = useMemo(() => {
        const counts = {all: allFiles.length};
        allFiles.forEach(file => {
            const type = fileTypeOf(file);
            counts[type] = (counts[type] || 0) + 1;
        });
        return counts;
    }, [allFiles]);

    const visibleTypeFilters = useMemo(
        () => TYPE_FILTERS.filter(item => item.id !== 'model' || is3dProject),
        [is3dProject]
    );

    const visibleFiles = useMemo(() => {
        const keyword = query.trim().toLowerCase();
        const filtered = allFiles.filter(file => {
            if (activeType !== 'all' && fileTypeOf(file) !== activeType) return false;
            if (keyword && !fileNameOf(file).toLowerCase().includes(keyword)) return false;
            return true;
        });
        return filtered.sort((left, right) => {
            if (sortBy === 'name') return fileNameOf(left).localeCompare(fileNameOf(right), 'zh-Hans-CN');
            if (sortBy === 'size') return fileSizeOf(right) - fileSizeOf(left);
            const leftDate = fileDateOf(left);
            const rightDate = fileDateOf(right);
            const leftTime = leftDate ? leftDate.getTime() : 0;
            const rightTime = rightDate ? rightDate.getTime() : 0;
            return sortBy === 'oldest' ? leftTime - rightTime : rightTime - leftTime;
        });
    }, [allFiles, activeType, query, sortBy]);

    const selectedFiles = useMemo(
        () => allFiles.filter(file => selectedIds.has(fileIdOf(file))),
        [allFiles, selectedIds]
    );
    const selectedCount = selectedFiles.length;
    const activeFile = allFiles.find(file => fileIdOf(file) === activeFileId) || null;
    const activeFilter = visibleTypeFilters.find(item => item.id === activeType) || visibleTypeFilters[0];
    const visibleSize = visibleFiles.reduce((sum, file) => sum + fileSizeOf(file), 0);
    const allVisibleSelected = visibleFiles.length > 0 && visibleFiles.every(file => selectedIds.has(fileIdOf(file)));
    const someVisibleSelected = visibleFiles.some(file => selectedIds.has(fileIdOf(file)));

    const usedBytes = Math.max(0, Number(usage && usage.used) || 0);
    const limitBytes = Math.max(0, Number(usage && usage.limit) || 0);
    const remainingBytes = Math.max(0, limitBytes - usedBytes);
    const usagePercent = limitBytes > 0 ? Math.min(100, Math.round((usedBytes / limitBytes) * 100)) : 0;

    const uploading = uploads.some(item => item.status === 'uploading' || item.status === 'queued');
    const uploadSuccess = uploads.filter(item => item.status === 'success').length;
    const uploadFailed = uploads.filter(item => item.status === 'error').length;
    const uploadDone = uploadSuccess + uploadFailed;
    const busy = transferBusy || projectPreparing;

    const displayName = (user && (user.nickname || user.username || user.name)) || skyT("指向云盘用户");
    const avatarLetter = String(displayName).trim().slice(0, 1).toUpperCase() || 'C';

    const openDetails = file => {
        setMenu(null);
        setActiveFileId(fileIdOf(file));
    };

    /** 在鼠标位置打开文件右键菜单，并把菜单夹在窗口内 */
    const openFileMenu = (file, x, y) => {
        if (!file) return;
        const frame = windowRef.current ? windowRef.current.getBoundingClientRect() : null;
        const left0 = frame ? frame.left : 0;
        const top0 = frame ? frame.top : 0;
        const maxLeft = (frame ? frame.width : window.innerWidth) - 216;
        const maxTop = (frame ? frame.height : window.innerHeight) - 350;
        const left = Math.max(8, Math.min((Number(x) || 0) - left0, maxLeft));
        const top = Math.max(8, Math.min((Number(y) || 0) - top0, maxTop));
        setMenu({fileId: fileIdOf(file), x: left, y: top});
    };

    /** 「更多」按钮没有鼠标坐标，从按钮右下角展开 */
    const openFileMenuFromButton = (file, event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        openFileMenu(file, rect.right - 200, rect.bottom + 6);
    };

    const openShareDialog = file => {
        if (!file) return;
        setMenu(null);
        setDialog({type: 'share', fileId: fileIdOf(file), error: ''});
    };

    const renderPreview = (file, large = false) => (
        <LazyDrivePreview file={file} large={large}/>
    );

    // 只有真正的文件可以拖；文件夹和按钮不启动拖放，避免误触复选框。
    const handleFileDragStart = (event, file) => {
        const target = event.target;
        if (target && typeof target.closest === 'function' && target.closest('button, input, label')) {
            event.preventDefault();
            return;
        }
        if (!writeCloudDragData(event.dataTransfer, file)) {
            event.preventDefault();
        }
    };

    const renderCard = file => {
        const id = fileIdOf(file);
        const selected = selectedIds.has(id);
        const meta = TYPE_META[fileTypeOf(file)];
        return (
            <div
                aria-label={`查看 ${fileNameOf(file)} 详情`}
                className={classNames(styles.fileCard, selected && styles.fileCardSelected)}
                data-file-id={id}
                draggable={Boolean(id)}
                key={id || fileNameOf(file)}
                onClick={() => openDetails(file)}
                onContextMenu={event => {
                    event.preventDefault();
                    openFileMenu(file, event.clientX, event.clientY);
                }}
                onDragStart={event => handleFileDragStart(event, file)}
                onKeyDown={event => {
                    if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        openDetails(file);
                    }
                }}
                role="button"
                tabIndex={0}
            >
                <div className={styles.cardPreview}>
                    {renderPreview(file)}
                    <SelectionCheckbox
                        checked={selected}
                        label={`选择 ${fileNameOf(file)}`}
                        onChange={checked => handleSelection(id, checked)}
                    />
                    <button
                        aria-label={`更多操作：${fileNameOf(file)}`}
                        className={styles.cardMore}
                        onClick={event => {
                            event.stopPropagation();
                            openFileMenuFromButton(file, event);
                        }}
                        type="button"
                    >
                        <Icon name="more" size={16} strokeWidth={2.2}/>
                    </button>
                    {hasPassword(file) ? (
                        <span className={styles.cardFlag} title={skyT("需要访问密码")}>
                            <Icon name="lock" size={11}/>
                        </span>
                    ) : null}
                    {!isPublicFile(file) ? (
                        <span className={styles.cardFlag} title={skyT("还没有分享链接")}>
                            <Icon name="user" size={11}/>
                        </span>
                    ) : null}
                </div>
                <div className={styles.cardInfo}>
                    <div className={styles.cardName} title={fileNameOf(file)}>{fileNameOf(file)}</div>
                    <div className={styles.cardMeta}>
                        <span>{meta.label}</span>
                        <span className={styles.metaDot}>·</span>
                        <span>{formatBytes(fileSizeOf(file))}</span>
                    </div>
                    <div className={styles.cardDate}>{formatRelativeTime(fileDateOf(file))}</div>
                </div>
            </div>
        );
    };

    const renderRow = file => {
        const id = fileIdOf(file);
        const selected = selectedIds.has(id);
        const meta = TYPE_META[fileTypeOf(file)];
        return (
            <div
                className={classNames(styles.fileRow, selected && styles.fileRowSelected)}
                data-file-id={id}
                draggable={Boolean(id)}
                key={id || fileNameOf(file)}
                onClick={() => openDetails(file)}
                onContextMenu={event => {
                    event.preventDefault();
                    openFileMenu(file, event.clientX, event.clientY);
                }}
                onDragStart={event => handleFileDragStart(event, file)}
                onKeyDown={event => {
                    if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        openDetails(file);
                    }
                }}
                role="button"
                tabIndex={0}
            >
                <div className={styles.rowCheck}>
                    <SelectionCheckbox
                        checked={selected}
                        label={`选择 ${fileNameOf(file)}`}
                        onChange={checked => handleSelection(id, checked)}
                    />
                </div>
                <div className={styles.rowName}>
                    <div className={styles.rowIcon}>{renderPreview(file)}</div>
                    <div className={styles.rowNameText}>
                        <div className={styles.rowTitle} title={fileNameOf(file)}>{fileNameOf(file)}</div>
                        <div className={styles.rowSub}>
                            {hasPassword(file) ? (
                                <span className={styles.rowBadge}><Icon name="lock" size={10}/>{skyT("密码")}</span>
                            ) : null}
                            {!isPublicFile(file) ? (
                                <span className={styles.rowBadge}><Icon name="user" size={10}/>{skyT("未分享")}</span>
                            ) : null}
                            {isPublicFile(file) ? <span>{skyT("已分享")}</span> : null}
                        </div>
                    </div>
                </div>
                <span className={styles.rowType}>{meta.label}</span>
                <span className={styles.rowMeta}>{formatBytes(fileSizeOf(file))}</span>
                <span className={styles.rowMeta}>{formatRelativeTime(fileDateOf(file))}</span>
                <button
                    aria-label={`更多操作：${fileNameOf(file)}`}
                    className={styles.rowMore}
                    onClick={event => {
                        event.stopPropagation();
                        openFileMenuFromButton(file, event);
                    }}
                    type="button"
                >
                    <Icon name="more" size={16} strokeWidth={2.2}/>
                </button>
            </div>
        );
    };

    const renderSkeleton = () => (
        <div className={styles.fileGrid}>
            {[0, 1, 2, 3, 4, 5].map(item => (
                <div className={styles.skeletonCard} key={item}>
                    <div className={styles.skeletonPreview}/>
                    <div className={styles.skeletonLine}/>
                    <div className={styles.skeletonLineShort}/>
                </div>
            ))}
        </div>
    );

    const renderEmpty = () => {
        const filtered = Boolean(query.trim()) || activeType !== 'all';
        if (filtered) {
            return (
                <div className={styles.emptyState}>
                    <div className={styles.emptyIcon}><Icon name="search" size={28}/></div>
                    <h2>{skyT("没有找到匹配的文件")}</h2>
                    <p>{skyT("换个关键词，或者回到全部文件继续浏览。")}</p>
                    <button className={styles.secondaryButton} onClick={handleClearFilters} type="button">
                        {skyT("清除筛选")}
                    </button>
                </div>
            );
        }
        return (
            <div className={styles.emptyState}>
                <div className={styles.emptyIcon}><Icon name="cloud" size={34}/></div>
                <h2>{skyT("云盘还是空的")}</h2>
                <p>{skyT("把作品、图片或素材拖进来，之后可以直接拿到长期链接。")}</p>
                <div className={styles.emptyActions}>
                    <button
                        className={styles.primaryButton}
                        disabled={busy}
                        onClick={handleUploadClick}
                        type="button"
                    >
                        <Icon name="upload" size={15}/>
                        {skyT("上传文件")}
                    </button>
                    <button
                        className={styles.secondaryButton}
                        disabled={busy}
                        onClick={handleUploadCurrent}
                        type="button"
                    >
                        <Icon name="project" size={15}/>
                        {projectPreparing ? skyT("正在打包…") : skyT("上传当前作品")}
                    </button>
                </div>
                <span className={styles.emptyHint}>{skyT("也可以直接拖拽文件到这里")}</span>
            </div>
        );
    };

    const renderError = () => (
        <div className={styles.emptyState}>
            <div className={classNames(styles.emptyIcon, styles.emptyIconError)}>
                <Icon name="warning" size={30}/>
            </div>
            <h2>{skyT("云盘暂时没有连接上")}</h2>
            <p>{loadError || skyT("请检查网络后重试。")}</p>
            <button className={styles.secondaryButton} onClick={handleRefresh} type="button">
                {skyT("重新加载")}
            </button>
        </div>
    );

    const renderQueue = () => {
        const activeUpload = uploads.find(item => item.status === 'uploading');
        return (
            <div aria-live="polite" className={styles.uploadPanel}>
                <div className={styles.uploadHead}>
                    <div>
                        <strong>{uploading ? (activeUpload ? `正在上传 ${uploadDone + 1} / ${uploads.length}` : skyT("准备上传")) : skyT("上传队列")}</strong>
                        <span>{uploading ? activeUpload && activeUpload.name : `${uploadSuccess} 个成功${uploadFailed ? ` · ${uploadFailed} 个失败` : ''}`}</span>
                    </div>
                    <button
                        aria-label={skyT("清除已完成的上传")}
                        className={styles.queueClear}
                        disabled={uploading}
                        onClick={handleClearUploads}
                        type="button"
                    >
                        {skyT("清除")}
                    </button>
                </div>
                <div className={styles.uploadList}>
                    {uploads.map(item => (
                        <div className={styles.uploadItem} key={item.key}>
                            <div className={styles.uploadItemTop}>
                                <span className={styles.uploadItemName} title={item.name}>{item.name}</span>
                                <span className={classNames(
                                    styles.uploadState,
                                    item.status === 'error' && styles.uploadStateError,
                                    item.status === 'success' && styles.uploadStateSuccess
                                )}>
                                    {item.status === 'success' ? skyT("完成") : null}
                                    {item.status === 'error' ? skyT("失败") : null}
                                    {item.status === 'uploading' ? `${Math.round(item.progress * 100)}%` : null}
                                    {item.status === 'queued' ? skyT("等待") : null}
                                </span>
                            </div>
                            <div className={styles.uploadTrack}>
                                <span
                                    className={classNames(
                                        styles.uploadFill,
                                        item.status === 'error' && styles.uploadFillError
                                    )}
                                    style={{width: `${Math.round((item.status === 'success' ? 1 : item.progress) * 100)}%`}}
                                />
                            </div>
                            {item.error ? <div className={styles.uploadError}>{item.error}</div> : null}
                        </div>
                    ))}
                </div>
            </div>
        );
    };

    const renderSelectionBar = () => (
        <div className={styles.selectionBar}>
            <div className={styles.selectionInfo}>
                <span>{selectedCount}</span>
                <strong>{skyT("已选择")}</strong>
            </div>
            <div className={styles.selectionActions}>
                <button
                    className={styles.selectionCancel}
                    onClick={() => setSelectedIds(new Set())}
                    type="button"
                >
                    {skyT("取消选择")}
                </button>
                <button
                    className={styles.selectionDelete}
                    disabled={Boolean(actionBusy)}
                    onClick={() => openDelete(Array.from(selectedIds))}
                    type="button"
                >
                    <Icon name="trash" size={14}/>
                    {skyT("删除")}
                </button>
            </div>
        </div>
    );

    const renderDetails = () => {
        if (!activeFile) return null;
        const shareUrl = shareUrlOf(activeFile);
        const fileActionBusy = Boolean(actionBusy);
        return (
            <>
                <div
                    className={styles.drawerScrim}
                    onMouseDown={() => {
                        if (!replaceProgress) setActiveFileId('');
                    }}
                    role="presentation"
                />
                <aside aria-label={skyT("文件详情")} className={styles.drawer}>
                    <div className={styles.drawerHead}>
                        <div>
                            <div className={styles.drawerEyebrow}>{skyT("文件详情")}</div>
                            <h2>{skyT("管理这个文件")}</h2>
                        </div>
                        <button
                            aria-label={skyT("关闭文件详情")}
                            className={styles.iconButton}
                            disabled={Boolean(replaceProgress)}
                            onClick={() => setActiveFileId('')}
                            type="button"
                        >
                            <Icon name="close" size={16}/>
                        </button>
                    </div>
                    <div className={styles.drawerScroll}>
                        <div className={styles.drawerPreview}>{renderPreview(activeFile, true)}</div>
                        <h3 className={styles.drawerName} title={fileNameOf(activeFile)}>{fileNameOf(activeFile)}</h3>
                        <p className={styles.drawerMeta}>
                            {TYPE_META[fileTypeOf(activeFile)].label} · {formatBytes(fileSizeOf(activeFile))} · {formatFullDate(fileDateOf(activeFile))}
                        </p>
                        <div className={styles.badgeRow}>
                            <span className={styles.statusBadge}>
                                <Icon name={isPublicFile(activeFile) ? 'globe' : 'user'} size={12}/>
                                {isPublicFile(activeFile) ? skyT("已生成分享链接") : skyT("仅自己可见")}
                            </span>
                        </div>

                        <section className={styles.drawerSection}>
                            <div className={styles.sectionLabel}>{skyT("对外链接")}</div>
                            {shareUrl ? (
                                <div className={styles.linkField}>
                                    <code title={shareUrl}>{shareUrl}</code>
                                    <button aria-label={skyT("复制分享链接")} className={styles.fieldButton} onClick={() => handleCopyShare(activeFile)} type="button">
                                        <Icon name="copy" size={14}/>
                                    </button>
                                </div>
                            ) : (
                                <div className={styles.protectedNote}>
                                    <Icon name="link" size={13}/>
                                    <span>{skyT("还没有分享链接；生成后 30 天内任何拿到链接的人都能访问。")}</span>
                                </div>
                            )}
                            <div className={styles.linkActions}>
                                {shareUrl ? (
                                    <button className={styles.textAction} onClick={() => handleOpenShare(activeFile)} type="button">
                                        <Icon name="external" size={13}/>
                                        {skyT("打开分享页")}
                                    </button>
                                ) : (
                                    <button className={styles.textAction} onClick={() => openShareDialog(activeFile)} type="button">
                                        <Icon name="link" size={13}/>
                                        {skyT("创建分享链接")}
                                    </button>
                                )}
                                <button className={styles.textAction} onClick={() => handleDownload(activeFile)} type="button">
                                    <Icon name="download" size={13}/>
                                    {skyT("下载文件")}
                                </button>
                            </div>
                        </section>

                        {replaceProgress && replaceProgress.id === fileIdOf(activeFile) ? (
                            <div className={styles.replaceStatus}>
                                <div>
                                    <Icon name="replace" size={14}/>
                                    <span>{skyT("正在覆盖上传 ·")} {Math.round(replaceProgress.progress * 100)}%</span>
                                </div>
                                <small>{replaceProgress.fileName}</small>
                                <div className={styles.uploadTrack}>
                                    <span className={styles.uploadFill} style={{width: `${Math.round(replaceProgress.progress * 100)}%`}}/>
                                </div>
                            </div>
                        ) : null}

                        <section className={styles.drawerSection}>
                            <div className={styles.sectionLabel}>{skyT("操作")}</div>
                            <div className={styles.actionList}>
                                {isCloudSendCandidate(fileNameOf(activeFile)) ? (
                                    <button
                                        disabled={fileActionBusy || busy}
                                        onClick={() => openImportPicker(activeFile)}
                                        type="button"
                                    >
                                        <Icon name="arrowUpRight" size={15}/>
                                        <span>{skyT("导入到当前项目")}</span>
                                        <small>{skyT("选择角色、舞台或新项目")}</small>
                                    </button>
                                ) : null}
                                <button disabled={fileActionBusy || busy} onClick={() => openRename(activeFile)} type="button">
                                    <Icon name="edit" size={15}/>
                                    <span>{skyT("重命名")}</span>
                                    <small>{skyT("只修改显示名称")}</small>
                                </button>
                                <button disabled={fileActionBusy || busy || Boolean(replaceProgress)} onClick={() => handleRequestReplace(activeFile)} type="button">
                                    <Icon name="replace" size={15}/>
                                    <span>{skyT("覆盖上传")}</span>
                                    <small>{skyT("重新上传后替换旧文件")}</small>
                                </button>
                                <button disabled={fileActionBusy || busy} onClick={openPassword} type="button">
                                    <Icon name="lock" size={15}/>
                                    <span>{skyT("访问密码")}</span>
                                    <small>{skyT("指向云盘暂不支持")}</small>
                                </button>
                                <button
                                    disabled={fileActionBusy || busy}
                                    onClick={() => (isPublicFile(activeFile) ? handleTogglePublic(activeFile) : openShareDialog(activeFile))}
                                    type="button"
                                >
                                    <Icon name={isPublicFile(activeFile) ? 'user' : 'globe'} size={15}/>
                                    <span>{isPublicFile(activeFile) ? skyT("收回分享链接") : skyT("创建分享链接")}</span>
                                    <small>{isPublicFile(activeFile) ? skyT("收回后仅自己可见") : skyT("弹窗生成，30 天有效")}</small>
                                </button>
                                <button disabled={fileActionBusy || busy} onClick={() => openRegenerate(activeFile)} type="button">
                                    <Icon name="refresh" size={15}/>
                                    <span>{skyT("更换分享链接")}</span>
                                    <small>{skyT("旧链接立即失效")}</small>
                                </button>
                            </div>
                        </section>

                        <section className={styles.drawerDanger}>
                            <button
                                className={styles.dangerGhost}
                                disabled={fileActionBusy || busy}
                                onClick={() => openDelete(activeFile)}
                                type="button"
                            >
                                <Icon name="trash" size={14}/>
                                {skyT("删除文件")}
                            </button>
                        </section>
                    </div>
                </aside>
            </>
        );
    };

    const renderContextMenu = () => {
        if (!menu || !menuFile) return null;
        const file = menuFile;
        const shareUrl = shareUrlOf(file);
        const run = action => () => {
            setMenu(null);
            action();
        };
        return (
            <div
                className={styles.menuLayer}
                onContextMenu={event => event.preventDefault()}
                onMouseDown={() => setMenu(null)}
                role="presentation"
            >
                <div
                    aria-label={`${fileNameOf(file)} 的操作`}
                    className={styles.menu}
                    onMouseDown={event => event.stopPropagation()}
                    role="menu"
                    style={{left: menu.x, top: menu.y}}
                >
                    <div className={styles.menuHead} title={fileNameOf(file)}>{fileNameOf(file)}</div>
                    <button className={styles.menuItem} onClick={run(() => openDetails(file))} role="menuitem" type="button">
                        <Icon name="eye" size={14}/>
                        {skyT("打开详情")}
                    </button>
                    {isCloudSendCandidate(fileNameOf(file)) ? (
                        <button
                            className={styles.menuItem}
                            disabled={Boolean(actionBusy) || busy}
                            onClick={run(() => openImportPicker(file))}
                            role="menuitem"
                            type="button"
                        >
                            <Icon name="arrowUpRight" size={14}/>
                            {skyT("导入到当前项目…")}
                        </button>
                    ) : null}
                    <button className={styles.menuItem} onClick={run(() => handleDownload(file))} role="menuitem" type="button">
                        <Icon name="download" size={14}/>
                        {skyT("下载文件")}
                    </button>
                    {shareUrl ? (
                        <>
                            <button className={styles.menuItem} onClick={run(() => handleCopyShare(file))} role="menuitem" type="button">
                                <Icon name="copy" size={14}/>
                                {skyT("复制分享链接")}
                            </button>
                            <button className={styles.menuItem} onClick={run(() => handleOpenShare(file))} role="menuitem" type="button">
                                <Icon name="external" size={14}/>
                                {skyT("打开分享页")}
                            </button>
                            <button className={styles.menuItem} onClick={run(() => openRegenerate(file))} role="menuitem" type="button">
                                <Icon name="refresh" size={14}/>
                                {skyT("更换分享链接")}
                            </button>
                            <button className={styles.menuItem} onClick={run(() => handleTogglePublic(file))} role="menuitem" type="button">
                                <Icon name="user" size={14}/>
                                {skyT("收回分享链接")}
                            </button>
                        </>
                    ) : (
                        <button className={styles.menuItem} onClick={run(() => openShareDialog(file))} role="menuitem" type="button">
                            <Icon name="link" size={14}/>
                            {skyT("创建分享链接")}
                        </button>
                    )}
                    <div className={styles.menuSeparator} role="separator"/>
                    <button className={styles.menuItem} onClick={run(() => openRename(file))} role="menuitem" type="button">
                        <Icon name="edit" size={14}/>
                        {skyT("重命名")}
                    </button>
                    <button
                        className={styles.menuItem}
                        disabled={Boolean(replaceProgress) || busy}
                        onClick={run(() => handleRequestReplace(file))}
                        role="menuitem"
                        type="button"
                    >
                        <Icon name="replace" size={14}/>
                        {skyT("覆盖上传")}
                    </button>
                    <div className={styles.menuSeparator} role="separator"/>
                    <button
                        className={classNames(styles.menuItem, styles.menuItemDanger)}
                        onClick={run(() => openDelete(file))}
                        role="menuitem"
                        type="button"
                    >
                        <Icon name="trash" size={14}/>
                        {skyT("删除文件")}
                    </button>
                </div>
            </div>
        );
    };

    const renderDialog = () => {
        if (!dialog) return null;
        const isRename = dialog.type === 'rename';
        const isPassword = dialog.type === 'password';
        const isShare = dialog.type === 'share';
        const isRegenerate = dialog.type === 'confirm' && dialog.action === 'regenerate';
        const target = dialog.fileId ? allFiles.find(file => fileIdOf(file) === String(dialog.fileId)) : null;
        const targetName = target ? fileNameOf(target) : '';
        const shareUrl = target ? shareUrlOf(target) : '';
        const isBusy = Boolean(actionBusy);
        let title = skyT("重命名文件");
        let description = skyT("只修改云盘中的显示名称，分享链接不受影响。");
        let confirmLabel = skyT("保存名称");
        if (isPassword) {
            title = skyT("访问密码");
            description = skyT("指向云盘的开放接口没有访问密码能力，这个入口暂时只保留说明。");
            confirmLabel = skyT("知道了");
        } else if (isShare) {
            title = skyT("创建分享链接");
            description = skyT("生成一条 30 天有效的分享链接，任何拿到链接的人都能访问。");
            confirmLabel = skyT("生成链接");
        } else if (isRegenerate) {
            title = skyT("更换分享链接？");
            description = skyT("旧链接会立即失效，已经发出去的链接需要重新分享。");
            confirmLabel = skyT("更换链接");
        } else if (dialog.type === 'confirm') {
            const count = (dialog.fileIds || []).length;
            title = count > 1 ? `删除 ${count} 个文件？` : skyT("删除这个文件？");
            description = skyT("文件会立即从云盘移除，已生成的分享链接也会失效，此操作不可撤销。");
            confirmLabel = skyT("删除文件");
        }

        let footer;
        if (isShare) {
            footer = shareUrl ? (
                <>
                    <button
                        className={styles.ghostButton}
                        disabled={isBusy}
                        onClick={() => setDialog(null)}
                        type="button"
                    >
                        {skyT("完成")}
                    </button>
                    <button
                        className={styles.primaryButton}
                        disabled={isBusy}
                        onClick={() => handleCopyShare(target)}
                        type="button"
                    >
                        {skyT("复制链接")}
                    </button>
                </>
            ) : (
                <>
                    <button
                        className={styles.ghostButton}
                        disabled={isBusy}
                        onClick={() => setDialog(null)}
                        type="button"
                    >
                        {skyT("取消")}
                    </button>
                    <button
                        className={styles.primaryButton}
                        disabled={isBusy}
                        onClick={handleCreateShare}
                        ref={dialogConfirmRef}
                        type="button"
                    >
                        {isBusy ? skyT("生成中…") : confirmLabel}
                    </button>
                </>
            );
        } else {
            footer = (
                <>
                    <button
                        className={styles.ghostButton}
                        disabled={isBusy}
                        onClick={() => setDialog(null)}
                        type="button"
                    >
                        {skyT("取消")}
                    </button>
                    <button
                        className={dialog.type === 'confirm' ? styles.dangerButton : styles.primaryButton}
                        disabled={isBusy || (isRename && !String(dialog.value || '').trim())}
                        onClick={handleDialogSubmit}
                        ref={dialogConfirmRef}
                        type="button"
                    >
                        {isBusy ? skyT("处理中…") : confirmLabel}
                    </button>
                </>
            );
        }

        return (
            <Dialog
                busy={isBusy}
                description={description}
                footer={footer}
                onClose={() => setDialog(null)}
                title={title}
                width={dialog.type === 'confirm' ? 430 : 440}
            >
                {isShare ? (
                    target ? (
                        <div className={styles.shareBody}>
                            <div className={styles.shareTarget}>
                                <span className={styles.shareTargetIcon}><Icon name="link" size={16}/></span>
                                <div className={styles.shareTargetText}>
                                    <strong title={targetName}>{targetName}</strong>
                                    <span>
                                        {TYPE_META[fileTypeOf(target)].label} · {formatBytes(fileSizeOf(target))}
                                    </span>
                                </div>
                            </div>
                            {shareUrl ? (
                                <>
                                    <div className={styles.linkField}>
                                        <code title={shareUrl}>{shareUrl}</code>
                                        <button
                                            aria-label={skyT("复制分享链接")}
                                            className={styles.fieldButton}
                                            onClick={() => handleCopyShare(target)}
                                            type="button"
                                        >
                                            <Icon name="copy" size={14}/>
                                        </button>
                                    </div>
                                    <p className={styles.shareHint}>
                                        {skyT("链接 30 天后失效；收回或重新生成后，旧链接会立即失效。")}
                                    </p>
                                    <div className={styles.shareActions}>
                                        <button
                                            className={styles.textAction}
                                            onClick={() => {
                                                setDialog(null);
                                                openRegenerate(target);
                                            }}
                                            type="button"
                                        >
                                            <Icon name="refresh" size={13}/>
                                            {skyT("重新生成")}
                                        </button>
                                    </div>
                                </>
                            ) : (
                                <p className={styles.shareHint}>
                                    {skyT("生成后 30 天内有效。文件本身仍然只有你自己可见，拿到链接的人可以打开或下载。")}
                                </p>
                            )}
                        </div>
                    ) : (
                        <p className={styles.shareHint}>{skyT("文件已不在列表中，请刷新后重试。")}</p>
                    )
                ) : null}
                {isRename ? (
                    <input
                        aria-label={skyT("新文件名")}
                        className={styles.dialogInput}
                        onChange={handleDialogValue}
                        onKeyDown={event => {
                            if (event.key === 'Enter') handleDialogSubmit();
                        }}
                        ref={dialogInputRef}
                        value={dialog.value || ''}
                    />
                ) : null}
                {isPassword ? (
                    <div className={styles.dialogField}>
                        <input
                            aria-label={skyT("访问密码")}
                            autoComplete="new-password"
                            className={styles.dialogInput}
                            onChange={handleDialogValue}
                            onKeyDown={event => {
                                if (event.key === 'Enter') handleDialogSubmit();
                            }}
                            placeholder={hasPassword(target) ? skyT("留空保存将取消密码") : skyT("输入访问密码，可留空")}
                            ref={dialogInputRef}
                            type="password"
                            value={dialog.value || ''}
                        />
                        {hasPassword(target) ? <small>{skyT("当前文件已有密码，留空保存即可取消。")}</small> : null}
                    </div>
                ) : null}
                {dialog.type === 'confirm' ? (
                    <div className={styles.confirmSummary}>
                        <div className={styles.confirmIcon}>
                            <Icon name={isRegenerate ? 'refresh' : 'trash'} size={18}/>
                        </div>
                        <div>
                            <strong>{isRegenerate ? targetName : (dialog.fileIds || []).length > 1 ? `${(dialog.fileIds || []).length} 个文件` : targetName}</strong>
                            <span>{isRegenerate ? skyT("更换后旧链接立即失效") : skyT("删除后无法从回收站恢复")}</span>
                        </div>
                    </div>
                ) : null}
                {dialog.error ? (
                    <div className={styles.dialogError}>
                        <Icon name="warning" size={14}/>
                        {dialog.error}
                    </div>
                ) : null}
            </Dialog>
        );
    };

    const renderImportDialog = () => {
        if (!importPicker) return null;
        const file = allFiles.find(item => fileIdOf(item) === importPicker.fileId);
        if (!file) {
            return (
                <Dialog
                    description={skyT("文件可能已经被删除或刷新掉了。")}
                    footer={(
                        <button className={styles.primaryButton} onClick={() => setImportPicker(null)} type="button">
                            {skyT("关闭")}
                        </button>
                    )}
                    onClose={() => setImportPicker(null)}
                    title={skyT("文件已不在列表中")}
                >
                    <p className={styles.shareHint}>{skyT("刷新云盘后再试一次。")}</p>
                </Dialog>
            );
        }
        const options = buildCloudImportOptions(vm, file);
        const selected = options.find(option => option.key === importPicker.optionKey);
        const isBusy = Boolean(actionBusy);
        const isProject = selected && selected.kind === 'project';
        const isNewRole = selected && selected.kind === 'new-role';
        const targetHint = isProject ?
            skyT("在新标签页打开，当前项目保持不变。") :
            (isNewRole ? skyT("会作为新角色加入当前项目。") : skyT("选择文件要进入的角色、舞台，或直接创建新目标。"));
        return (
            <Dialog
                busy={isBusy}
                description={`${fileNameOf(file)} · ${TYPE_META[fileTypeOf(file)].label}`}
                footer={(
                    <>
                        <button
                            className={styles.ghostButton}
                            disabled={isBusy}
                            onClick={() => setImportPicker(null)}
                            type="button"
                        >
                            {skyT("取消")}
                        </button>
                        <button
                            className={styles.primaryButton}
                            disabled={isBusy || !selected || selected.disabled}
                            onClick={handleImportConfirm}
                            type="button"
                        >
                            {isBusy ? skyT("处理中…") : (isProject ? skyT("打开新项目") : (isNewRole ? skyT("创建角色") : skyT("导入")))}
                        </button>
                    </>
                )}
                onClose={() => {
                    if (!isBusy) setImportPicker(null);
                }}
                title={isProject ? skyT("导入为新项目") : (isNewRole ? skyT("导入为新角色") : skyT("导入当前项目"))}
                width={470}
            >
                <div className={styles.importPickerHead}>
                    <span className={styles.importPickerIcon}>
                        <Icon name={TYPE_META[fileTypeOf(file)].icon} size={16}/>
                    </span>
                    <div>
                        <strong>{fileNameOf(file)}</strong>
                        <small>{targetHint}</small>
                    </div>
                </div>
                <div
                    aria-label={skyT("选择导入目标")}
                    className={styles.importPickerList}
                    role="radiogroup"
                >
                    {options.map(option => (
                        <button
                            aria-checked={option.key === importPicker.optionKey}
                            className={classNames(
                                styles.importPickerOption,
                                option.key === importPicker.optionKey && styles.importPickerOptionActive
                            )}
                            disabled={option.disabled || isBusy}
                            key={option.key}
                            onClick={() => setImportPicker(previous => (
                                previous ? {...previous, optionKey: option.key, error: ''} : previous
                            ))}
                            role="radio"
                            type="button"
                        >
                            <span className={styles.importPickerOptionIcon}>
                                <Icon name={option.icon} size={15}/>
                            </span>
                            <span className={styles.importPickerOptionText}>
                                <strong>{option.label}</strong>
                                <small>{option.hint}</small>
                            </span>
                            {option.meta ? (
                                <span className={styles.importPickerOptionMeta}>{option.meta}</span>
                            ) : null}
                            <span className={styles.importPickerOptionMark}>
                                {option.key === importPicker.optionKey ? <Icon name="check" size={13}/> : null}
                            </span>
                        </button>
                    ))}
                </div>
                {importPicker.error ? (
                    <div className={styles.dialogError}>
                        <Icon name="warning" size={14}/>
                        <span>{importPicker.error}</span>
                    </div>
                ) : null}
            </Dialog>
        );
    };

    const renderLogin = () => (
        <div className={styles.login}>
            <div className={styles.loginBrandPanel}>
                <div className={styles.loginBrandTop}>
                    <img alt="" className={styles.loginLogo} src={pointerdriveIcon}/>
                    <span className={styles.loginBrandName}>{skyT("指向云盘")}</span>
                    <span className={styles.loginBrandPill}>{skyT("云盘")}</span>
                </div>
                <div className={styles.loginHero}>
                    <div className={styles.loginEyebrow}>POINTERDRIVE</div>
                    <h1>{skyT("把作品与素材，放在随时可用的云端。")}</h1>
                    <p>{skyT("用指向云盘账号登录，在编辑器里管理文件、分享作品，不用离开当前项目。")}</p>
                    <div className={styles.loginFeatures}>
                        <div>
                            <span><Icon name="link" size={15}/></span>
                            <strong>{skyT("分享链接")}</strong>
                            <small>{skyT("生成后 30 天内可访问")}</small>
                        </div>
                        <div>
                            <span><Icon name="refresh" size={15}/></span>
                            <strong>{skyT("随时更换")}</strong>
                            <small>{skyT("旧链接一键收回")}</small>
                        </div>
                        <div>
                            <span><Icon name="lock" size={15}/></span>
                            <strong>{skyT("编辑器内登录")}</strong>
                            <small>{skyT("不跳转网页，密码不落地")}</small>
                        </div>
                    </div>
                </div>
                <div className={styles.loginBrandFoot}>cloud.ctspace.xyz/drive</div>
            </div>
            <div className={styles.loginMain}>
                <div className={styles.loginCard}>
                    <div className={styles.loginCardIcon}><Icon name="cloud" size={24}/></div>
                    <div className={styles.loginEyebrow}>WELCOME BACK</div>
                    <h2>{skyT("登录指向云盘")}</h2>
                    <p>{skyT("用指向云盘账号登录后，可以查看云盘文件、上传当前作品，并管理分享链接。")}</p>
                    <button
                        className={styles.loginButton}
                        disabled={loginBusy}
                        onClick={handleOpenLogin}
                        type="button"
                    >
                        {loginBusy ? skyT("正在唤起登录…") : skyT("登录")}
                        {!loginBusy ? <Icon name="arrowUpRight" size={15}/> : null}
                    </button>
                    <span className={styles.loginFootnote}>{skyT("登录状态与「设置 → 账号」共用")}</span>
                </div>
            </div>
        </div>
    );

    return (
        <ThemedWindow
            defaultHeight={720}
            defaultWidth={1120}
            flushBody
            icon={pointerdriveIcon}
            iconColor
            id="skyCtspaceWindow"
            onClose={onClose}
            title={skyT("指向云盘")}
            windowId="skyCtspaceWindow"
        >
            <div className={styles.window} data-ctspace-root data-ctspace-view={token ? 'app' : 'login'} data-drawer-open={activeFile ? 'true' : undefined} ref={windowRef}>
                {!token ? renderLogin() : (
                    <div className={styles.app}>
                        <aside className={styles.sidebar}>
                            <div className={styles.brandRow}>
                                <div className={styles.brandMark}><img alt="" src={pointerdriveIcon}/></div>
                                <div className={styles.brandText}>
                                    <strong>{skyT("指向云盘")}</strong>
                                    <span>{skyT("云盘")}</span>
                                </div>
                                <button
                                    aria-label={skyT("打开指向云盘网页版")}
                                    className={styles.webButton}
                                    onClick={handleOpenWeb}
                                    title={skyT("打开网页版")}
                                    type="button"
                                >
                                    <Icon name="external" size={15}/>
                                </button>
                            </div>

                            <div className={styles.uploadGroup}>
                                <button
                                    className={styles.uploadPrimary}
                                    disabled={busy}
                                    onClick={handleUploadClick}
                                    type="button"
                                >
                                    <Icon name="upload" size={16}/>
                                    <span>{skyT("上传文件")}</span>
                                </button>
                                <button
                                    aria-label={skyT("上传当前作品")}
                                    className={styles.uploadSecondary}
                                    disabled={busy}
                                    onClick={handleUploadCurrent}
                                    title={is3dProject ? skyT("把当前 3D 项目打包成 .skye3d 上传") : skyT("把当前项目打包成 .sb3 上传")}
                                    type="button"
                                >
                                    <Icon name="project" size={15}/>
                                    <span>{projectPreparing ? skyT("正在打包…") : skyT("上传当前作品")}</span>
                                </button>
                            </div>

                            <nav aria-label={skyT("云盘分类")} className={styles.nav}>
                                <div className={styles.navLabel}>{skyT("文件")}</div>
                                {visibleTypeFilters.map(item => (
                                    <button
                                        aria-current={activeType === item.id ? 'page' : undefined}
                                        className={classNames(styles.navItem, activeType === item.id && styles.navItemActive)}
                                        data-filter-id={item.id}
                                        key={item.id}
                                        onClick={() => setActiveType(item.id)}
                                        title={item.label}
                                        type="button"
                                    >
                                        <Icon name={item.icon} size={17}/>
                                        <span className={styles.navText}>{item.label}</span>
                                        <span className={styles.navCount}>{typeCounts[item.id] || 0}</span>
                                    </button>
                                ))}
                            </nav>

                            <div className={styles.sidebarSpacer}/>

                            <div className={styles.storageCard}>
                                <div className={styles.storageTop}>
                                    <span>{skyT("存储空间")}</span>
                                    {limitBytes > 0 ? <strong>{usagePercent}%</strong> : null}
                                </div>
                                {limitBytes > 0 ? (
                                    <>
                                        <div className={styles.storageValue}>
                                            {formatBytes(usedBytes)}
                                            <span>/ {formatBytes(limitBytes)}</span>
                                        </div>
                                        <div
                                            aria-label={`已使用 ${usagePercent}% 存储空间`}
                                            aria-valuemax={100}
                                            aria-valuemin={0}
                                            aria-valuenow={usagePercent}
                                            className={classNames(styles.storageBar, usagePercent >= 90 && styles.storageBarCritical)}
                                            role="progressbar"
                                        >
                                            <span style={{width: `${usagePercent}%`}}/>
                                        </div>
                                        <div className={styles.storageHint}>{skyT("剩余")} {formatBytes(remainingBytes)}</div>
                                    </>
                                ) : (
                                    <div className={styles.storageUnknown}>{skyT("容量信息暂不可用")}</div>
                                )}
                            </div>

                            <div className={styles.accountRow}>
                                <div className={styles.avatar}>{avatarLetter}</div>
                                <div className={styles.accountText}>
                                    <strong title={displayName}>{displayName}</strong>
                                    <span>{skyT("个人云盘")}</span>
                                </div>
                                <button
                                    aria-label={skyT("退出登录")}
                                    className={styles.logoutButton}
                                    disabled={busy}
                                    onClick={handleLogout}
                                    title={skyT("退出登录")}
                                    type="button"
                                >
                                    <Icon name="logout" size={15}/>
                                </button>
                            </div>
                        </aside>

                        <main
                            className={styles.main}
                            onDragEnter={handleDragEnter}
                            onDragLeave={handleDragLeave}
                            onDragOver={handleDragOver}
                            onDrop={handleDrop}
                        >
                            <header className={styles.topbar}>
                                <div className={styles.breadcrumb}>
                                    <span>{skyT("云盘")}</span>
                                    <span className={styles.breadcrumbSlash}>/</span>
                                    <strong>{activeFilter.label}</strong>
                                </div>
                                <div className={styles.topActions}>
                                    <div className={styles.searchBox}>
                                        <Icon name="search" size={15}/>
                                        <input
                                            aria-label={skyT("搜索云盘文件")}
                                            onChange={event => setQuery(event.target.value)}
                                            placeholder={skyT("搜索文件名")}
                                            spellCheck={false}
                                            type="search"
                                            value={query}
                                        />
                                        {query ? (
                                            <button
                                                aria-label={skyT("清除搜索")}
                                                className={styles.searchClear}
                                                onClick={() => setQuery('')}
                                                type="button"
                                            >
                                                <Icon name="close" size={13}/>
                                            </button>
                                        ) : null}
                                    </div>
                                    <button
                                        aria-label={skyT("刷新云盘")}
                                        className={classNames(styles.iconButton, listBusy && styles.iconButtonSpin)}
                                        disabled={listBusy}
                                        onClick={handleRefresh}
                                        title={skyT("刷新")}
                                        type="button"
                                    >
                                        <Icon name="refresh" size={16}/>
                                    </button>
                                </div>
                            </header>

                            <div className={styles.pageHeader}>
                                <div className={styles.pageTitleBlock}>
                                    <h1>{activeFilter.label}</h1>
                                    <p>
                                        {visibleFiles.length} {skyT("个文件")}
                                        {query.trim() ? ` · 搜索“${query.trim()}”` : ''}
                                        {visibleFiles.length ? ` · ${formatBytes(visibleSize)}` : ''}
                                    </p>
                                </div>
                                <div className={styles.pageTools}>
                                    <label className={styles.sortSelect}>
                                        <span>{skyT("排序")}</span>
                                        <select
                                            aria-label={skyT("排序方式")}
                                            onChange={event => setSortBy(event.target.value)}
                                            value={sortBy}
                                        >
                                            {SORT_OPTIONS.map(option => (
                                                <option key={option.value} value={option.value}>{option.label}</option>
                                            ))}
                                        </select>
                                        <Icon name="chevronDown" size={13}/>
                                    </label>
                                    <div aria-label={skyT("视图切换")} className={styles.viewSwitch} role="group">
                                        <button
                                            aria-label={skyT("网格视图")}
                                            aria-pressed={viewMode === 'grid'}
                                            className={viewMode === 'grid' ? styles.viewActive : undefined}
                                            onClick={() => setViewMode('grid')}
                                            title={skyT("网格视图")}
                                            type="button"
                                        >
                                            <Icon name="grid" size={15}/>
                                        </button>
                                        <button
                                            aria-label={skyT("列表视图")}
                                            aria-pressed={viewMode === 'list'}
                                            className={viewMode === 'list' ? styles.viewActive : undefined}
                                            onClick={() => setViewMode('list')}
                                            title={skyT("列表视图")}
                                            type="button"
                                        >
                                            <Icon name="list" size={16}/>
                                        </button>
                                    </div>
                                </div>
                            </div>

                            {loadError && files !== null ? (
                                <div className={styles.inlineError}>
                                    <Icon name="warning" size={14}/>
                                    <span>{loadError}</span>
                                    <button onClick={handleRefresh} type="button">{skyT("重试")}</button>
                                </div>
                            ) : null}

                            {selectedCount > 0 ? renderSelectionBar() : null}

                            {replaceProgress ? (
                                <div className={styles.replaceBanner}>
                                    <div className={styles.replaceBannerText}>
                                        <Icon name="replace" size={15}/>
                                        <strong>{skyT("正在覆盖上传")}</strong>
                                        <span>{replaceProgress.name}</span>
                                    </div>
                                    <span>{Math.round(replaceProgress.progress * 100)}%</span>
                                    <div className={styles.replaceTrack}>
                                        <span style={{width: `${Math.round(replaceProgress.progress * 100)}%`}}/>
                                    </div>
                                </div>
                            ) : null}

                            <div className={styles.fileArea}>
                                {files === null && listBusy ? renderSkeleton() : null}
                                {files === null && !listBusy && loadError ? renderError() : null}
                                {files !== null && visibleFiles.length === 0 ? renderEmpty() : null}
                                {files !== null && visibleFiles.length > 0 && viewMode === 'grid' ? (
                                    <div className={styles.fileGrid}>{visibleFiles.map(renderCard)}</div>
                                ) : null}
                                {files !== null && visibleFiles.length > 0 && viewMode === 'list' ? (
                                    <div className={styles.fileList}>
                                        <div className={styles.listHead}>
                                            <div className={styles.rowCheck}>
                                                <SelectionCheckbox
                                                    checked={allVisibleSelected}
                                                    indeterminate={!allVisibleSelected && someVisibleSelected}
                                                    label={skyT("选择当前视图中的全部文件")}
                                                    onChange={handleSelectAll}
                                                />
                                            </div>
                                            <span className={styles.listHeadName}>{skyT("名称")}</span>
                                            <span className={styles.listHeadType}>{skyT("类型")}</span>
                                            <span className={styles.listHeadMeta}>{skyT("大小")}</span>
                                            <span className={styles.listHeadMeta}>{skyT("上传时间")}</span>
                                            <span/>
                                        </div>
                                        {visibleFiles.map(renderRow)}
                                    </div>
                                ) : null}

                                {dragActive ? (
                                    <div className={styles.dropOverlay}>
                                        <div className={styles.dropCard}>
                                            <div className={styles.dropIcon}><Icon name="upload" size={26}/></div>
                                            <strong>{skyT("松开以上传文件")}</strong>
                                            <span>{skyT("支持作品、3D 模型、图片、音频和视频")}</span>
                                        </div>
                                    </div>
                                ) : null}
                            </div>

                            <footer className={styles.statusBar}>
                                <span>{visibleFiles.length} / {allFiles.length} {skyT("个文件")}</span>
                                <span>{formatBytes(visibleSize)}</span>
                                <span className={styles.statusRight}>
                                    {listBusy ? skyT("正在同步…") : (loadError ? skyT("同步失败") : skyT("已同步"))}
                                </span>
                            </footer>

                            {activeFile ? renderDetails() : null}
                        </main>

                        {uploads.length > 0 ? renderQueue() : null}
                    </div>
                )}

                <input
                    accept={fileAccept}
                    className={styles.hiddenInput}
                    multiple
                    onChange={handleUploadFiles}
                    ref={fileInputRef}
                    type="file"
                />
                <input
                    className={styles.hiddenInput}
                    onChange={handleReplaceSelected}
                    ref={replaceInputRef}
                    type="file"
                />

                {notice ? (
                    <div
                        aria-live={notice.isError ? 'assertive' : 'polite'}
                        className={classNames(styles.toast, notice.isError ? styles.toastError : styles.toastSuccess)}
                        key={notice.key}
                        role={notice.isError ? 'alert' : 'status'}
                    >
                        <Icon name={notice.isError ? 'warning' : 'check'} size={15}/>
                        <span>{notice.text}</span>
                    </div>
                ) : null}

                {renderContextMenu()}
                {renderDialog()}
                {renderImportDialog()}
            </div>
        </ThemedWindow>
    );
};

CtspaceWindow.propTypes = {
    onClose: PropTypes.func,
    projectTitle: PropTypes.string,
    vm: PropTypes.shape({
        editingTarget: PropTypes.object,
        emitTargetsUpdate: PropTypes.func,
        runtime: PropTypes.object,
        saveProjectSb3: PropTypes.func.isRequired
    })
};

export default CtspaceWindow;
