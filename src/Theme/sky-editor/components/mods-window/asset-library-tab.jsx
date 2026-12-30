/**
 * SKY Mods → 素材库（2026-12-12 第二轮重绘）
 * ---------------------------------------------------------------------------
 * 数据仍复用编辑器自带的异步分包（tw-async-libraries）：
 *   sprites / costumes / backdrops / sounds 四份 JSON，内容与原生「添加角色 /
 *   造型 / 背景 / 声音」完全一致，不新造数据源。
 *
 * 本轮改动（用户口径）：
 *   · 左侧栏结构与扩展库对齐：收藏 / 自定义素材库 / 全部素材 / 常规{三个来源} / 自定义；
 *   · 原来的「角色·造型·声音」分类移到右上角下拉，并补上「背景」；
 *   · 网格与扩展库同一套：固定 240×260 卡片（12:13）+ 240px 轨道 auto-fill，
 *     缩略图区固定 2:1 且 contain 完整显示不裁切，窗口缩放时只重排列数、不重建卡片；
 *   · 卡片重做：点图片看大图预览；底部「添加」按钮默认加给当前选中角色，
 *     右侧小箭头展开弹窗指定目标（角色 / 背景板）；卡片其余部分不触发添加；
 *   · 长按图片 320ms 进入拖拽，拖到底部目标条上的角色（或背景板）松手即添加；
 *   · 分批加载：每段 60 个，滚到底自动追加（与扩展库同一套）；清单未就绪时铺同样的占位骨架卡。
 *
 * 插入逻辑走 VM 的公开 API：
 *   addSprite(JSON) / addCostume(md5ext, obj, targetId, 2) / addBackdrop(md5ext, obj) /
 *   addSound(obj, targetId)——都支持指定目标，不需要切 editingTarget。
 * ---------------------------------------------------------------------------
 */
import classNames from 'classnames';
import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import VM from 'scratch-vm';

import {
    getBackdropLibrary,
    getCostumeLibrary,
    getSoundLibrary,
    getSpriteLibrary
} from '../../../../lib/libraries/tw-async-libraries';
import randomizeSpritePosition from '../../../../lib/randomize-sprite-position';
import soundIcon from '../../../../components/library-item/lib-icon--sound.svg';
// SKY Editor：缩略图走本地缓存，第二次打开素材库不再逐张等网络
import CachedImage from '../../../../components/thumb-cache/cached-image.jsx';
import navAllIcon from '../../../../components/library/mods-nav-icons/all.svg';
import navSpriteIcon from '../../../../components/library/mods-nav-icons/sprite.svg';
import navCostumeIcon from '../../../../components/library/mods-nav-icons/costume.svg';
import navBackdropIcon from '../../../../components/library/mods-nav-icons/backdrop.svg';
import navSoundIcon from '../../../../components/library/mods-nav-icons/sound.svg';
import navStarIcon from '../../../../components/library/mods-nav-icons/star.svg';
import navFolderIcon from '../../../../components/library/mods-nav-icons/folder-plus.svg';

import ModsSidebar from './mods-sidebar.jsx';
import styles from './mods-window.css';
import {t as skyT} from '../../lib/i18n.js';

const CATEGORIES = [
    {
        id: 'sprites',
        label: '角色',
        icon: navSpriteIcon,
        loader: getSpriteLibrary,
        empty: '没有匹配的角色'
    },
    {
        id: 'costumes',
        label: '造型',
        icon: navCostumeIcon,
        loader: getCostumeLibrary,
        empty: '没有匹配的造型'
    },
    {
        id: 'backdrops',
        label: '背景',
        icon: navBackdropIcon,
        loader: getBackdropLibrary,
        empty: '没有匹配的背景'
    },
    {
        id: 'sounds',
        label: '声音',
        icon: navSoundIcon,
        loader: getSoundLibrary,
        empty: '没有匹配的声音'
    }
];

const CATEGORY_BY_ID = CATEGORIES.reduce((map, category) => {
    map[category.id] = category;
    return map;
}, {});

// 右上角类型下拉：全部 + 四个类型
const TYPE_OPTIONS = [
    {id: 'all', label: '全部', icon: navAllIcon},
    ...CATEGORIES.map(category => ({id: category.id, label: category.label, icon: category.icon}))
];

// 左右两侧栏里的「常规」来源；label 不再带「素材库」后缀，品牌色与扩展库同一套
const SOURCES = [
    {id: 'src-scratch', label: 'Scratch', color: '#FF7B26'},
    {id: 'src-turbowarp', label: 'TurboWarp', color: '#FF4C4C'},
    {id: 'src-skyeditor', label: 'SKYEditor', color: '#1C86FF'}
];

// 一次先渲这么多张卡，滚到底自动追加一批（与扩展库同一口径）
const PAGE_SIZE = 60;
const FAVORITES_STORAGE_KEY = 'sky-editor.asset-favorites';

// 与 library-item 同一套缩略图取源（原生库也是这个地址），素材本身仍在 Scratch CDN
const ASSET_HOST = 'https://cdn.assets.scratch.mit.edu/internalapi/asset/';
const getThumbnail = item => {
    const md5ext = item.costumes ? (item.costumes[0] && item.costumes[0].md5ext) : item.md5ext;
    if (!md5ext) return soundIcon;
    // 声音的 md5ext 指 wav，不是图片，用图标占位
    return /\.(wav|mp3|ogg)$/i.test(md5ext) ? soundIcon : `${ASSET_HOST}${md5ext}/get/`;
};

const assetIdentity = item => {
    if (!item) return '';
    if (item.costumes && item.costumes[0]) return item.costumes[0].md5ext || item.name;
    return item.md5ext || item.name;
};
const assetKey = (categoryId, item) => `${categoryId}:${assetIdentity(item)}`;

const matchesQuery = (item, query) => {
    if (!query) return true;
    const keyword = query.trim().toLowerCase();
    if (!keyword) return true;
    if (typeof item.name === 'string' && item.name.toLowerCase().includes(keyword)) return true;
    if (Array.isArray(item.tags) && item.tags.some(
        tag => String(tag).toLowerCase().includes(keyword)
    )) return true;
    return false;
};

// 造型 / 背景共用同一份 costume 对象结构
const toCostumeObject = item => ({
    name: item.name,
    assetId: item.assetId || String(item.md5ext || '').split('.')[0],
    dataFormat: item.dataFormat || String(item.md5ext || '').split('.').pop(),
    md5ext: item.md5ext,
    rotationCenterX: item.rotationCenterX,
    rotationCenterY: item.rotationCenterY,
    bitmapResolution: item.bitmapResolution || 1
});

const toSoundObject = item => ({
    name: item.name,
    format: item.dataFormat || '',
    md5: item.md5ext,
    rate: item.rate,
    sampleCount: item.sampleCount
});

const readFavorites = () => {
    try {
        const parsed = JSON.parse(window.localStorage.getItem(FAVORITES_STORAGE_KEY));
        return Array.isArray(parsed) ? parsed.filter(item => typeof item === 'string') : [];
    } catch (error) {
        return [];
    }
};

/* 单张素材卡。
   做成 React.memo：素材库一屏几十张，任何一张的图片加载失败 / 收藏 / 忙碌状态变化
   都不该让整页 60 张重渲染（这是之前「角色一加载就卡」的主因之一）。 */
const AssetCard = React.memo(({
    category,
    item,
    favorite,
    busy,
    broken,
    onAdd,
    onBroken,
    onPreview,
    onStar,
    onTargetPick,
    onThumbPointerDown
}) => {
    const isSound = category.id === 'sounds';
    const key = assetKey(category.id, item);
    return (
        <div className={styles.assetCard}>
            <div className={styles.assetThumbWrap}>
                <button
                    className={styles.assetThumbBtn}
                    onClick={() => onPreview(category.id, item)}
                    onPointerDown={event => onThumbPointerDown(event, category.id, item)}
                    title={category.id === 'sprites' ?
                        skyT("点击预览") :
                        skyT("点击预览，长按可拖到指定角色")}
                    type="button"
                >
                    <CachedImage
                        className={classNames(styles.assetThumb, {
                            [styles.assetThumbSound]: isSound
                        })}
                        deferNative
                        placeholderClassName={styles.assetThumbSkeleton}
                        src={getThumbnail(item)}
                        draggable={false}
                        alt=""
                        onError={() => onBroken(key)}
                    />
                    <span
                        className={styles.assetThumbFallback}
                        style={broken ? undefined : {display: 'none'}}
                    >
                        {String(item.name || '?')
                            .slice(0, 1)
                            .toUpperCase()}
                    </span>
                </button>
                <button
                    aria-pressed={favorite}
                    className={classNames(styles.assetStar, {
                        [styles.assetStarOn]: favorite
                    })}
                    onClick={() => onStar(category.id, item)}
                    title={favorite ? skyT("取消收藏") : skyT("收藏")}
                    type="button"
                >
                    <span className={styles.assetStarGlyph} />
                </button>
            </div>
            <div className={styles.assetBody}>
                <span
                    className={styles.assetName}
                    title={item.name}
                >
                    {item.name}
                </span>
                <span className={styles.assetMeta}>{category.label}</span>
                <div className={styles.assetActions}>
                    <button
                        className={styles.assetAdd}
                        disabled={busy}
                        onClick={() => onAdd(category.id, item)}
                        title={category.id === 'sprites' ? skyT("作为新角色加入") : skyT("添加到当前选中的角色")}
                        type="button"
                    >
                        {busy ? skyT("添加中") : skyT("添加")}
                    </button>
                    <button
                        aria-label={skyT("选择添加目标")}
                        className={styles.assetCaret}
                        disabled={busy}
                        onClick={() => onTargetPick(category.id, item)}
                        title={category.id === 'sprites' ?
                            skyT("把这个角色的造型添加到现有角色 / 背景板") :
                            skyT("选择添加到哪个角色 / 背景板")}
                        type="button"
                    >
                        <span className={styles.assetCaretGlyph} />
                    </button>
                </div>
            </div>
        </div>
    );
});

AssetCard.propTypes = {
    broken: PropTypes.bool,
    busy: PropTypes.bool,
    category: PropTypes.shape({
        id: PropTypes.string.isRequired,
        label: PropTypes.string,
        icon: PropTypes.string
    }).isRequired,
    favorite: PropTypes.bool,
    item: PropTypes.shape({
        name: PropTypes.string
    }).isRequired,
    onAdd: PropTypes.func.isRequired,
    onBroken: PropTypes.func.isRequired,
    onPreview: PropTypes.func.isRequired,
    onStar: PropTypes.func.isRequired,
    onTargetPick: PropTypes.func.isRequired,
    onThumbPointerDown: PropTypes.func.isRequired
};

/* 加载骨架卡：与扩展库同款「2:1 头图 + 两行文案 + 底部按钮」结构，
   固定 240×260（12:13），避免 Grid 行高在 intrinsic 阶段塌陷导致骨架卡纵向重叠。
   整个网格标记为滚动条扫描跳过子树，窗口缩放结束重测滚动条时不再遍历每张卡。 */
const AssetSkeletonGrid = ({count}) => (
    <div
        className={styles.assetGrid}
        data-sky-scrollbar-ignore-subtree=""
    >
        {Array.from({length: count}, (_, index) => (
            <div
                aria-hidden="true"
                className={styles.assetSkeleton}
                key={`asset-skeleton-${index}`}
            >
                <div className={styles.assetSkeletonThumb} />
                <div className={styles.assetSkeletonBody}>
                    <div className={styles.assetSkeletonTitle} />
                    <div className={styles.assetSkeletonLine} />
                    <div className={styles.assetSkeletonBtn} />
                </div>
            </div>
        ))}
    </div>
);

AssetSkeletonGrid.propTypes = {
    count: PropTypes.number.isRequired
};

const SKELETON_COUNT = 12;

const getRequestedAssetType = request => (
    request && CATEGORY_BY_ID[request.assetType] ? request.assetType : 'all'
);

const AssetLibraryTab = ({vm, request}) => {
    const [view, setView] = useState('all');
    const [typeFilter, setTypeFilter] = useState(() => getRequestedAssetType(request));
    const [typeMenuOpen, setTypeMenuOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [items, setItems] = useState({});
    const [loading, setLoading] = useState({});
    const [toast, setToast] = useState(null);
    const [busyKey, setBusyKey] = useState('');
    const [visible, setVisible] = useState(PAGE_SIZE);
    const [favorites, setFavorites] = useState(readFavorites);
    // 大图预览：{categoryId, item}
    const [preview, setPreview] = useState(null);
    // 指定目标弹窗：{categoryId, item}
    const [targetPicker, setTargetPicker] = useState(null);
    // 长按拖拽：{categoryId, item, x, y, overTarget}
    const [dragState, setDragState] = useState(null);
    // 缩略图取不到时（Scratch 素材 CDN 在国内网络常被墙）退回首字占位
    const [brokenThumbs, setBrokenThumbs] = useState({});

    const busyRef = useRef('');
    const typeMenuRef = useRef(null);
    const scrollRef = useRef(null);

    // ── 数据：四类一次性拉起（侧栏计数需要总量），已加载过的复用分包缓存 ──
    useEffect(() => {
        CATEGORIES.forEach(category => {
            if (items[category.id] || loading[category.id]) return;
            setLoading(state => ({...state, [category.id]: true}));
            Promise.resolve(category.loader())
                .then(data => {
                    setItems(state => ({...state, [category.id]: Array.isArray(data) ? data : []}));
                })
                .catch(() => {
                    setItems(state => ({...state, [category.id]: []}));
                })
                .then(() => {
                    setLoading(state => ({...state, [category.id]: false}));
                });
        });
    }, [items, loading]);

    useEffect(() => {
        if (!toast) return () => {};
        const timer = setTimeout(() => setToast(null), toast.error ? 3600 : 1800);
        return () => clearTimeout(timer);
    }, [toast]);

    // 收藏落盘
    useEffect(() => {
        try {
            window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(favorites));
        } catch (error) {
            // 隐私模式等写不进去就只做会话内收藏，不影响使用
        }
    }, [favorites]);

    // 换视图 / 换类型 / 改搜索都从第一批重新铺，并回到顶部
    useEffect(() => {
        setVisible(PAGE_SIZE);
        if (scrollRef.current) scrollRef.current.scrollTop = 0;
    }, [view, typeFilter, query]);

    // 外部入口（添加角色 / 造型 / 背景 / 声音）打开时，直接落到对应类型的完整列表
    useEffect(() => {
        if (!request) return;
        setView('all');
        setTypeFilter(getRequestedAssetType(request));
        setQuery('');
        setTypeMenuOpen(false);
        setPreview(null);
        setTargetPicker(null);
        if (scrollRef.current) scrollRef.current.scrollTop = 0;
    }, [request]);

    // 类型下拉：外点关闭
    useEffect(() => {
        if (!typeMenuOpen) return () => {};
        const onDown = event => {
            if (typeMenuRef.current && !typeMenuRef.current.contains(event.target)) {
                setTypeMenuOpen(false);
            }
        };
        document.addEventListener('mousedown', onDown);
        return () => document.removeEventListener('mousedown', onDown);
    }, [typeMenuOpen]);

    // ── 滚到底自动追加一批 ──
    const visibleRef = useRef(visible);
    visibleRef.current = visible;
    const totalRef = useRef(0);
    useEffect(() => {
        const el = scrollRef.current;
        if (!el) return () => {};
        let frame = 0;
        const onScroll = () => {
            if (frame) return;
            frame = requestAnimationFrame(() => {
                frame = 0;
                if (visibleRef.current >= Math.max(totalRef.current, PAGE_SIZE)) return;
                const remaining = el.scrollHeight - el.scrollTop - el.clientHeight;
                if (remaining > 320) return;
                setVisible(count => count + PAGE_SIZE);
            });
        };
        el.addEventListener('scroll', onScroll, {passive: true});
        return () => {
            el.removeEventListener('scroll', onScroll);
            if (frame) cancelAnimationFrame(frame);
        };
    }, []);

    const favoriteSet = useMemo(() => new Set(favorites), [favorites]);

    const toggleFavorite = useCallback((categoryId, item) => {
        const key = assetKey(categoryId, item);
        setFavorites(list => (
            list.indexOf(key) === -1 ?
                list.concat(key) :
                list.filter(entry => entry !== key)
        ));
    }, []);

    // 缩略图失败事件一帧可能来几十条：先记进 ref，再用一帧合并成一次 setState，
    // 否则每张失败都会触发整页重渲染（角色一加载就卡的主因之一）。
    const brokenRef = useRef(null);
    if (!brokenRef.current) brokenRef.current = new Set();
    const brokenFrame = useRef(0);
    const markBroken = useCallback(key => {
        if (!key || brokenRef.current.has(key)) return;
        brokenRef.current.add(key);
        if (brokenFrame.current) return;
        brokenFrame.current = requestAnimationFrame(() => {
            brokenFrame.current = 0;
            const next = {};
            brokenRef.current.forEach(entry => {
                next[entry] = true;
            });
            setBrokenThumbs(next);
        });
    }, []);

    const openTargetPicker = useCallback((categoryId, item) => {
        setTargetPicker({categoryId, item});
    }, []);

    // 各分类过滤后的清单（收藏视图只保留已收藏）
    const filteredByCategory = useMemo(() => {
        const result = {};
        CATEGORIES.forEach(category => {
            let list = items[category.id] || [];
            if (view === 'favorites') {
                list = list.filter(item => favoriteSet.has(assetKey(category.id, item)));
            }
            result[category.id] = list.filter(item => matchesQuery(item, query));
        });
        return result;
    }, [items, query, view, favoriteSet]);

    const loadedCapable = view === 'src-turbowarp' || view === 'src-skyeditor' ? false : true;

    const sections = useMemo(() => {
        if (view === 'custom' || !loadedCapable) return [];
        return CATEGORIES.filter(category => typeFilter === 'all' || category.id === typeFilter);
    }, [view, typeFilter, loadedCapable]);

    const totalFiltered = sections.reduce(
        (sum, category) => sum + filteredByCategory[category.id].length,
        0
    );
    // 供滚动自动加载判断「还有没有剩余」
    totalRef.current = totalFiltered;

    const totalAll = CATEGORIES.reduce((sum, category) => sum + (items[category.id] || []).length, 0);
    const allLoading = CATEGORIES.some(category => loading[category.id]);
    const hasLoadingSection = sections.some(category => loading[category.id] && !items[category.id]);

    // ── 插入 ──
    const describeTarget = useCallback(targetId => {
        const target = targetId ? vm.runtime.getTargetById(targetId) : null;
        if (!target) return '';
        return target.isStage ? skyT("背景板") : target.getName();
    }, [vm]);

    const insertAsset = useCallback((categoryId, item, targetId) => {
        const key = assetKey(categoryId, item);
        if (busyRef.current === key) return;
        busyRef.current = key;
        setBusyKey(key);

        const fallbackTarget = vm.editingTarget ? vm.editingTarget.id : '';
        const stage = vm.runtime.getTargetForStage();
        const stageId = stage ? stage.id : '';
        // 背景默认进背景板；被拖到某个角色上时按「造型」加给那个角色
        const backdropHost = targetId && targetId !== stageId ?
            vm.runtime.getTargetById(targetId) :
            null;

        let work;
        let targetName = '';
        if (categoryId === 'sprites') {
            // 带目标：把这个角色的造型加到现有角色 / 背景板上；
            // 不带目标（点「添加」）：仍是作为新角色放进舞台。
            const look = item.costumes && item.costumes[0];
            const host = targetId ? vm.runtime.getTargetById(targetId) : null;
            if (host && look && look.md5ext) {
                work = vm.addCostume(look.md5ext, toCostumeObject(look), host.id, 2 /* optVersion */);
                targetName = describeTarget(host.id) || host.getName();
            } else {
                randomizeSpritePosition(item);
                work = vm.addSprite(JSON.stringify(item));
            }
        } else if (categoryId === 'backdrops') {
            if (backdropHost) {
                work = vm.addCostume(item.md5ext, toCostumeObject(item), backdropHost.id, 2);
                targetName = backdropHost.getName();
            } else {
                work = vm.addBackdrop(item.md5ext, toCostumeObject(item));
                targetName = skyT("背景板");
            }
        } else if (categoryId === 'costumes') {
            const costumeTargetId = targetId || fallbackTarget;
            work = vm.addCostume(
                item.md5ext,
                toCostumeObject(item),
                costumeTargetId,
                2 /* optVersion */
            );
            targetName = describeTarget(costumeTargetId) || skyT("当前角色");
        } else {
            const soundTargetId = targetId || fallbackTarget;
            work = vm.addSound(toSoundObject(item), soundTargetId);
            targetName = describeTarget(soundTargetId) || skyT("当前角色");
        }

        // 素材本体走 Scratch CDN，网络不通时 vm 的 Promise 可能一直挂着；
        // 加一层超时，避免按钮永远处于「添加中」。
        let timeoutId = null;
        const timeout = new Promise((resolve, reject) => {
            timeoutId = setTimeout(() => reject(new Error('timeout')), 15000);
        });

        Promise.race([Promise.resolve(work), timeout])
            .then(() => {
                if (categoryId === 'sprites') {
                    setToast({text: targetName ?
                        skyT("已把「{p0}」的造型添加到「{p1}」", {p0: item.name, p1: targetName}) :
                        skyT("已把角色「{p0}」放进舞台", {p0: item.name})});
                } else {
                    setToast({text: skyT("已把「{p0}」添加到「{p1}」", {p0: item.name, p1: targetName})});
                }
            })
            .catch(() => {
                setToast({
                    text: skyT("没加成：素材本体要从 Scratch 素材 CDN 下载，当前网络取不到。原版素材库也是同一个源。"),
                    error: true
                });
            })
            .then(() => {
                if (timeoutId) clearTimeout(timeoutId);
                busyRef.current = '';
                setBusyKey('');
            });
    }, [describeTarget, vm]);

    // 目标清单：角色 + 背景板（背景板 = 舞台）
    const getTargetList = useCallback(() => {
        const stage = vm.runtime.getTargetForStage();
        const sprites = vm.runtime.targets
            .filter(target => target.isOriginal && !target.isStage)
            .map(target => ({id: target.id, name: target.getName(), isStage: false}));
        return {
            sprites,
            stage: stage ? {id: stage.id, name: skyT("背景板"), isStage: true} : null
        };
    }, [vm]);

    // ── 长按拖拽 ──
    const pressTimer = useRef(0);
    const pressInfo = useRef(null);
    const suppressClick = useRef(false);
    const dragStateRef = useRef(null);
    dragStateRef.current = dragState;

    const cancelPress = useCallback(() => {
        if (pressTimer.current) {
            clearTimeout(pressTimer.current);
            pressTimer.current = 0;
        }
        pressInfo.current = null;
    }, []);

    const handleThumbPointerDown = useCallback((event, categoryId, item) => {
        // 角色是新建角色，没有「给哪个角色」的概念，不启用拖拽
        if (categoryId === 'sprites') return;
        if (event.button !== undefined && event.button !== 0) return;
        pressInfo.current = {
            x: event.clientX,
            y: event.clientY,
            categoryId,
            item
        };
        cancelPressTimerOnly();
        pressTimer.current = setTimeout(() => {
            const info = pressInfo.current;
            if (!info) return;
            suppressClick.current = true;
            setDragState({
                categoryId: info.categoryId,
                item: info.item,
                x: info.x,
                y: info.y,
                overTarget: ''
            });
            // 拖拽结束后紧跟着的那一次 click 要吞掉，但不能一直吞——
            // 指针在别处松手时不会产生 click，这里兜底复位。
            window.setTimeout(() => {
                suppressClick.current = false;
            }, 600);
        }, 320);
        function cancelPressTimerOnly () {
            if (pressTimer.current) clearTimeout(pressTimer.current);
            pressTimer.current = 0;
        }
    }, []);

    useEffect(() => {
        const onMove = event => {
            const pending = pressInfo.current;
            if (pending && !dragStateRef.current) {
                const dx = event.clientX - pending.x;
                const dy = event.clientY - pending.y;
                if (Math.hypot(dx, dy) > 8) cancelPress();
                return;
            }
            if (!dragStateRef.current) return;
            const node = document.elementFromPoint(event.clientX, event.clientY);
            const chip = node && node.closest ? node.closest('[data-sky-asset-target]') : null;
            setDragState(state => (state ? {
                ...state,
                x: event.clientX,
                y: event.clientY,
                overTarget: chip ? chip.getAttribute('data-sky-asset-target') : ''
            } : state));
        };
        const onUp = event => {
            cancelPress();
            const drag = dragStateRef.current;
            if (!drag) return;
            const node = document.elementFromPoint(event.clientX, event.clientY);
            const chip = node && node.closest ? node.closest('[data-sky-asset-target]') : null;
            let targetId = chip ? chip.getAttribute('data-sky-asset-target') : '';
            if (!targetId && node && node.closest) {
                // 兼容拖到真实的角色列表项上（窗口没挡住时）
                const spriteItem = node.closest('[data-sky-drop-target]');
                if (spriteItem) targetId = spriteItem.getAttribute('data-sky-drop-target');
            }
            if (targetId) insertAsset(drag.categoryId, drag.item, targetId);
            setDragState(null);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
        return () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
        };
    }, [cancelPress, insertAsset]);

    useEffect(() => () => {
        cancelPress();
        if (brokenFrame.current) cancelAnimationFrame(brokenFrame.current);
    }, [cancelPress]);

    const handleThumbClick = useCallback((categoryId, item) => {
        if (suppressClick.current) {
            suppressClick.current = false;
            return;
        }
        setPreview({categoryId, item});
    }, []);

    // ── 侧栏 ──
    const sidebarBlocks = useMemo(() => [
        {
            type: 'item',
            id: 'favorites',
            label: skyT("收藏"),
            icon: navStarIcon,
            badge: favorites.length > 0 ? favorites.length : null
        },
        {
            type: 'item',
            id: 'custom',
            label: skyT("自定义素材库"),
            icon: navFolderIcon
        },
        {
            type: 'item',
            id: 'all',
            label: skyT("全部素材"),
            icon: navAllIcon,
            badge: totalAll > 0 ? totalAll : null
        },
        {
            type: 'group',
            id: 'regular',
            label: skyT("常规"),
            items: SOURCES.map(source => ({
                id: source.id,
                label: source.label,
                color: source.color,
                // 现阶段只有 Scratch 这一路有数据，另外两个来源先留入口
                badge: source.id === 'src-scratch' && totalAll > 0 ? totalAll : null
            }))
        },
        {
            type: 'group',
            id: 'custom-sources',
            label: skyT("自定义"),
            items: [],
            emptyText: skyT("暂无自定义素材")
        }
    ], [favorites.length, totalAll]);

    const typeLabel = (TYPE_OPTIONS.find(option => option.id === typeFilter) || TYPE_OPTIONS[0]).label;
    const currentSource = SOURCES.find(source => source.id === view);
    const pageTitle = view === 'favorites' ?
        skyT("收藏") :
        (view === 'custom' ? skyT("自定义素材库") :
            (currentSource ? currentSource.label : skyT("全部素材")));

    // 分批：一次铺 60 张（跨段落合计），不是每段各 60——
    // 开面板时最多只挂 60 张卡，滚到底再加 60 张。
    const visiblePlan = useMemo(() => {
        let budget = visible;
        return sections.map(category => {
            const list = filteredByCategory[category.id];
            const take = Math.max(0, Math.min(list.length, budget));
            budget -= take;
            return {category, list, shown: list.slice(0, take)};
        });
    }, [sections, filteredByCategory, visible]);

    const shownTotal = visiblePlan.reduce((sum, plan) => sum + plan.shown.length, 0);

    const renderSection = plan => {
        const {category, list, shown} = plan;
        const isLoading = loading[category.id] && !items[category.id];
        if (view === 'favorites' && list.length === 0) return null;
        if (!isLoading && list.length === 0) {
            if (typeFilter !== 'all') {
                return (
                    <div
                        className={styles.assetHint}
                        key={`empty-${category.id}`}
                    >
                        {query ? category.empty : skyT("这个分类还没有素材")}
                    </div>
                );
            }
            return null;
        }
        // 预算用完了的后续段落先不挂载，滚下去再出现（也避免底部一排空标题）
        if (!isLoading && shown.length === 0) return null;
        return (
            <div
                className={styles.assetSection}
                key={category.id}
            >
                {typeFilter === 'all' ? (
                    <div className={styles.assetSectionHead}>
                        <img
                            alt=""
                            className={styles.assetSectionIcon}
                            draggable={false}
                            src={category.icon}
                        />
                        <span>{category.label}</span>
                        <span className={styles.assetSectionCount}>
                            {items[category.id] ? list.length : skyT("载入中")}
                        </span>
                    </div>
                ) : null}
                {isLoading && list.length === 0 && (
                    <AssetSkeletonGrid count={typeFilter === 'all' ? 6 : SKELETON_COUNT} />
                )}
                {shown.length > 0 && (
                    <div
                        className={styles.assetGrid}
                        data-sky-scrollbar-ignore-subtree=""
                    >
                        {shown.map(item => {
                            const key = assetKey(category.id, item);
                            return (
                                <AssetCard
                                    broken={Boolean(brokenThumbs[key])}
                                    busy={busyKey === key}
                                    category={category}
                                    favorite={favoriteSet.has(key)}
                                    item={item}
                                    key={`${category.id}-${assetIdentity(item)}`}
                                    onAdd={insertAsset}
                                    onBroken={markBroken}
                                    onPreview={handleThumbClick}
                                    onStar={toggleFavorite}
                                    onTargetPick={openTargetPicker}
                                    onThumbPointerDown={handleThumbPointerDown}
                                />
                            );
                        })}
                    </div>
                )}
            </div>
        );
    };

    const pickerTargets = targetPicker ? getTargetList() : null;
    const pickerCategory = targetPicker ? CATEGORY_BY_ID[targetPicker.categoryId] : null;
    const pickerList = pickerTargets ? (
        (targetPicker.categoryId === 'backdrops' && pickerTargets.stage ? [pickerTargets.stage] : [])
            .concat(pickerTargets.sprites)
            .concat(targetPicker.categoryId !== 'backdrops' && pickerTargets.stage ? [pickerTargets.stage] : [])
    ) : [];
    const previewCategory = preview ? CATEGORY_BY_ID[preview.categoryId] : null;

    return (
        <div className={styles.page}>
            <ModsSidebar
                active={view}
                blocks={sidebarBlocks}
                onSelect={setView}
            />
            <div className={styles.pageBody}>
                <div className={styles.pageHeader}>
                    <div className={styles.assetHeaderLead}>
                        <span className={styles.pageTitle}>{pageTitle}</span>
                        {view !== 'custom' && loadedCapable ? (
                            <span className={styles.pageCount}>{totalFiltered}</span>
                        ) : null}
                    </div>
                    <div className={styles.assetHeaderRight}>
                        <input
                            className={styles.pageSearch}
                            placeholder={skyT("搜索素材名或标签")}
                            type="text"
                            value={query}
                            onChange={event => setQuery(event.target.value)}
                        />
                        <div
                            className={styles.assetTypeWrap}
                            ref={typeMenuRef}
                        >
                            <button
                                aria-expanded={typeMenuOpen}
                                className={styles.assetTypeBtn}
                                onClick={() => setTypeMenuOpen(open => !open)}
                                type="button"
                            >
                                <span>{typeLabel}</span>
                                <span className={styles.assetCaretGlyph} />
                            </button>
                            {typeMenuOpen && (
                                <div className={styles.assetTypeMenu}>
                                    {TYPE_OPTIONS.map(option => (
                                        <button
                                            className={classNames(styles.assetTypeItem, {
                                                [styles.assetTypeItemActive]: typeFilter === option.id
                                            })}
                                            key={option.id}
                                            onClick={() => {
                                                setTypeFilter(option.id);
                                                setTypeMenuOpen(false);
                                            }}
                                            type="button"
                                        >
                                            <img
                                                alt=""
                                                className={styles.assetTypeIcon}
                                                draggable={false}
                                                src={option.icon}
                                            />
                                            <span>{option.label}</span>
                                            {typeFilter === option.id && (
                                                <span className={styles.assetTypeCheck}>{'\u2713'}</span>
                                            )}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                </div>

                {view === 'custom' ? (
                    <div className={styles.assetCustomPage}>
                        <span className={styles.assetCustomIcon} />
                        <span className={styles.assetCustomTitle}>{skyT("还没有自定义素材库")}</span>
                        <span className={styles.assetCustomDesc}>
                            {skyT("之后可以把自建的素材清单挂在这里，像扩展库那样按库分类；当前先保留入口。")}
                        </span>
                    </div>
                ) : (
                    <div
                        className={styles.assetScroll}
                        ref={scrollRef}
                    >
                        {!loadedCapable ? (
                            <div className={styles.assetEmptySource}>
                                <span className={styles.assetEmptySourceTitle}>
                                    {skyT("{p0}暂未收录素材", {p0: pageTitle})}
                                </span>
                                <span className={styles.assetEmptySourceDesc}>
                                    {skyT("这一路的数据源还没接入，先按结构留出入口；现有素材都在「Scratch」和「全部素材」里。")}
                                </span>
                            </div>
                        ) : null}
                        {loadedCapable && view !== 'all' && typeFilter !== 'all' && totalFiltered === 0 &&
                            !allLoading ? (
                            <div className={styles.assetHint}>
                                {query ? skyT("没有匹配的素材") : skyT("这里还没有素材")}
                            </div>
                        ) : null}
                        {loadedCapable && view === 'all' && !allLoading && totalFiltered === 0 ? (
                            <div className={styles.assetHint}>
                                {query ? skyT("没有匹配的素材") : skyT("素材清单还没拉下来，检查下网络")}
                            </div>
                        ) : null}
                        {loadedCapable && view === 'favorites' && totalFiltered === 0 && !allLoading ? (
                            <div className={styles.assetEmptySource}>
                                <span className={styles.assetEmptySourceTitle}>{skyT("还没有收藏的素材")}</span>
                                <span className={styles.assetEmptySourceDesc}>
                                    {skyT("点卡片左上角的星形图标收藏，收藏会记在本机，下次打开还在。")}
                                </span>
                            </div>
                        ) : null}
                        {loadedCapable && (totalFiltered > 0 || hasLoadingSection) ?
                            visiblePlan.map(renderSection) : null}
                        {loadedCapable && shownTotal < totalFiltered ? (
                            <div className={styles.assetMore}>
                                {skyT("已加载 {p0} / {p1}，继续向下滚动自动加载", {p0: shownTotal, p1: totalFiltered})}
                            </div>
                        ) : null}
                    </div>
                )}

                {toast && (
                    <div className={classNames(styles.assetToast, {
                        [styles.assetToastError]: toast.error
                    })}>
                        {toast.text}
                    </div>
                )}

                {/* 大图预览 */}
                {preview && (
                    <div
                        className={styles.assetPreview}
                        onClick={() => setPreview(null)}
                    >
                        <div
                            className={styles.assetPreviewInner}
                            onClick={event => event.stopPropagation()}
                        >
                            <div className={styles.assetPreviewStage}>
                                <CachedImage
                                    className={classNames(styles.assetPreviewImage, {
                                        [styles.assetPreviewImageSound]: preview.categoryId === 'sounds'
                                    })}
                                    src={getThumbnail(preview.item)}
                                    alt={preview.item.name}
                                    draggable={false}
                                />
                            </div>
                            <div className={styles.assetPreviewBar}>
                                <span className={styles.assetPreviewName}>{preview.item.name}</span>
                                <span className={styles.assetPreviewType}>{previewCategory.label}</span>
                                <button
                                    className={styles.assetPreviewClose}
                                    onClick={() => setPreview(null)}
                                    type="button"
                                >
                                    {skyT("关闭")}
                                </button>
                            </div>
                        </div>
                    </div>
                )}

                {/* 指定目标弹窗 */}
                {targetPicker && pickerTargets && (
                    <div
                        className={styles.assetSheetBackdrop}
                        onClick={() => setTargetPicker(null)}
                    >
                        <div
                            className={styles.assetSheet}
                            onClick={event => event.stopPropagation()}
                        >
                            <div className={styles.assetSheetHead}>
                                <span className={styles.assetSheetTitle}>
                                    {targetPicker.categoryId === 'sprites' ?
                                        skyT("把「{p0}」的造型添加到", {p0: targetPicker.item.name}) :
                                        skyT("把「{p0}」添加到", {p0: targetPicker.item.name})}
                                </span>
                                <button
                                    className={styles.assetSheetClose}
                                    onClick={() => setTargetPicker(null)}
                                    type="button"
                                >
                                    {'×'}
                                </button>
                            </div>
                            <div className={styles.assetTargetList}>
                                {pickerList.map(target => (
                                    <button
                                        className={styles.assetTargetItem}
                                        key={target.id}
                                        onClick={() => {
                                            insertAsset(targetPicker.categoryId, targetPicker.item, target.id);
                                            setTargetPicker(null);
                                        }}
                                        type="button"
                                    >
                                        <span className={styles.assetTargetDot} />
                                        <span className={styles.assetTargetName}>{target.name}</span>
                                    </button>
                                ))}
                                {pickerList.length === 0 && (
                                    <div className={styles.assetTargetEmpty}>
                                        {skyT("当前作品里还没有角色，先在舞台上新建一个角色，再回来指定目标。")}
                                    </div>
                                )}
                            </div>
                            <div className={styles.assetSheetHint}>
                                {targetPicker.categoryId === 'sprites' ?
                                    skyT("当前类型：角色；这里选目标是把它的造型加过去，直接点卡片上的「添加」才是作为新角色。") :
                                    skyT("当前类型：{p0}；也可以按住卡片图片，拖到底部的角色上松手。", {p0: pickerCategory.label})}
                            </div>
                        </div>
                    </div>
                )}

                {/* 长按拖拽：底部目标条 + 跟随指针的缩略图 */}
                {dragState && (() => {
                    const targets = getTargetList();
                    const chips = dragState.categoryId === 'backdrops' && targets.stage ?
                        [targets.stage].concat(targets.sprites) :
                        targets.sprites.concat(targets.stage ? [targets.stage] : []);
                    return (
                        <React.Fragment>
                            <div
                                className={styles.assetDragGhost}
                                style={{left: dragState.x, top: dragState.y}}
                            >
                                <CachedImage
                                    src={getThumbnail(dragState.item)}
                                    alt=""
                                    draggable={false}
                                />
                            </div>
                            <div className={styles.assetDragBar}>
                                <span className={styles.assetDragHint}>{skyT("拖到目标上松手")}</span>
                                <div className={styles.assetDragTargets}>
                                    {chips.map(target => (
                                        <button
                                            className={classNames(styles.assetTargetChip, {
                                                [styles.assetTargetChipOver]: dragState.overTarget === target.id
                                            })}
                                            data-sky-asset-target={target.id}
                                            key={target.id}
                                            type="button"
                                        >
                                            {target.isStage ? skyT("背景板") : target.name}
                                        </button>
                                    ))}
                                    {chips.length === 0 && (
                                        <span className={styles.assetDragHint}>{skyT("当前作品里还没有角色")}</span>
                                    )}
                                </div>
                            </div>
                        </React.Fragment>
                    );
                })()}
            </div>
        </div>
    );
};

AssetLibraryTab.propTypes = {
    request: PropTypes.shape({
        tab: PropTypes.string,
        assetType: PropTypes.oneOf(['sprites', 'costumes', 'backdrops', 'sounds']),
        token: PropTypes.any
    }),
    vm: PropTypes.instanceOf(VM).isRequired
};

export default AssetLibraryTab;
