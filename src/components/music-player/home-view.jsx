import React, {memo, useCallback, useEffect, useRef, useState} from 'react';
import styles from './music-player.css';
import {PlayIcon, SearchIcon, CloseIcon, PlusIcon, HeartIcon, HeartFilledIcon, NextIcon, InfoIcon} from './icons.jsx';
import {buildFavoriteKey} from './utils';
import {t as skyT} from '../../Theme/sky-editor/lib/i18n.js';

// 主页视图：内容全部来自网易云音乐公开接口（经 devServer 的 /netease 反代，同源免 CORS），
// 版式参照网易云首页（热门推荐 / 推荐歌单 / 榜单），但配色只取编辑器主题变量，不写死竞品红。
// 版块文案属于网易云内容语境，随内容一起保持中文，不新增 i18n 文案键（既有约定）。
const API = '/netease';

// 网易云图片：强制 https，并按需带上尺寸参数减小体积
const httpsUrl = url => (url ? String(url).replace(/^http:\/\//, 'https://') : '');
const sized = (url, size = 200) => (url ? `${httpsUrl(url)}?param=${size}y${size}` : '');

const fetchJSON = async url => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
};

const artistOf = song => {
    const list = song.ar || song.artists || [];
    return list.map(a => a && a.name).filter(Boolean).join(' / ');
};

// 网易云曲目 → 播放器曲目对象：音源与「从网易云添加」保持同一条路径（外链 mp3）
const toTrack = song => {
    const album = song.al || song.album || {};
    return {
        title: song.name || skyT("未知曲目"),
        artist: artistOf(song) || skyT("未知歌手"),
        album: album.name || skyT("网易云音乐"),
        seconds: Math.round((song.dt || song.duration || 0) / 1000),
        cover: sized(album.picUrl, 200),
        c1: '#8a8f99',
        c2: '#b9bec7',
        file: `https://music.163.com/song/media/outer/url?id=${song.id}.mp3`,
        neteaseId: song.id
    };
};

// 搜索结果时长（秒 → m:ss）
const fmtDuration = seconds => {
    const total = Math.max(0, Math.round(Number(seconds) || 0));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

// 曲库搜索：主接口用新版 cloudsearch/pc，失败回退旧版 search/get/web（两者 result.songs 结构一致）。
// 两条路径都拿不到曲目时抛出最后一次错误，由调用方呈现失败文案。
const searchSongs = async keyword => {
    const q = encodeURIComponent(keyword);
    const urls = [
        `${API}/api/cloudsearch/pc?s=${q}&type=1&offset=0&limit=40&total=true`,
        `${API}/api/search/get/web?s=${q}&type=1&offset=0&limit=40&total=true`
    ];
    let lastError = null;
    for (let i = 0; i < urls.length; i += 1) {
        try {
            const data = await fetchJSON(urls[i]);
            const list = ((data && data.result && data.result.songs) || [])
                .filter(song => song && song.id);
            if (list.length) return list;
        } catch (e) {
            lastError = e;
        }
    }
    if (lastError) throw lastError;
    return [];
};

// 播放量统一压到「万 / 亿」，与网易云首页角标一致
const fmtCount = n => {
    const v = Number(n) || 0;
    if (v < 10000) return String(v);
    if (v < 100000000) return skyT("{p0}万", {p0: (v / 10000).toFixed(1)});
    return skyT("{p0}亿", {p0: (v / 100000000).toFixed(1)});
};

// 首页内容长期缓存：只存渲染/播放实际需要的字段，避免网易云歌单原始大对象撑爆 localStorage；
// 进入主页优先读缓存，不自动重拉，用户通过侧栏全局刷新按钮手动更新。
const HOME_CACHE_KEY = 'sky-music-home-cache-v1';

const compactHomeSong = song => {
    const album = song.al || song.album || {};
    const artists = song.ar || song.artists || [];
    return {
        id: song.id,
        name: song.name || '',
        picUrl: song.picUrl || album.picUrl || '',
        ar: artists.map(a => a && a.name).filter(Boolean).map(name => ({name})),
        al: {name: album.name || '', picUrl: album.picUrl || ''},
        dt: song.dt || song.duration || 0
    };
};

const buildHomeCache = ({news, playlists, ranks}) => ({
    v: 1,
    updatedAt: Date.now(),
    news: (news || []).slice(0, 6).map(compactHomeSong),
    playlists: (playlists || []).slice(0, 9).map(item => ({
        id: item.id,
        name: item.name || '',
        picUrl: item.picUrl || '',
        playCount: item.playCount || 0
    })),
    ranks: (ranks || []).slice(0, 4).map(item => ({
        id: item.id,
        name: item.name || '',
        coverImgUrl: item.coverImgUrl || '',
        updateFrequency: item.updateFrequency || ''
    }))
});

const readHomeCache = () => {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    try {
        const raw = window.localStorage.getItem(HOME_CACHE_KEY);
        if (!raw) return null;
        const data = JSON.parse(raw);
        if (!data || typeof data !== 'object') return null;
        const news = Array.isArray(data.news)
            ? data.news.filter(item => item && item.id).slice(0, 6)
            : [];
        const playlists = Array.isArray(data.playlists)
            ? data.playlists.filter(item => item && item.id).slice(0, 9)
            : [];
        const ranks = Array.isArray(data.ranks)
            ? data.ranks.filter(item => item && item.id).slice(0, 4)
            : [];
        if (!news.length && !playlists.length && !ranks.length) return null;
        return {news, playlists, ranks, updatedAt: data.updatedAt || 0};
    } catch (e) {
        return null;
    }
};

const writeHomeCache = data => {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
        window.localStorage.setItem(HOME_CACHE_KEY, JSON.stringify(buildHomeCache(data)));
    } catch (e) {
        // 存储空间不足/被禁用时静默跳过，不影响主页在线加载与播放
    }
};

/* 加载占位：闪烁骨架，保证板块标题与卡片网格先位 */
const SKELETON_RANKS = 4;
const SKELETON_SONGS = 6;
const SKELETON_PLAYLISTS = 9;

const skelList = n => [...Array.from({length: n}).keys()];

const SkelBlock = ({className}) => (
    <span className={`${styles.homeSkelBlock} ${className || ''}`} />
);

const SkelCards = ({count}) => (
    <div className={styles.homeCards}>
        {skelList(count).map(i => (
            <div key={i} className={styles.homeSkelCard}>
                <SkelBlock className={styles.homeSkelCover} />
                <SkelBlock className={styles.homeSkelLine} />
            </div>
        ))}
    </div>
);

const SkelSongs = ({count}) => (
    <div className={styles.homeSongs}>
        {skelList(count).map(i => (
            <div key={i} className={styles.homeSkelSong}>
                <SkelBlock className={styles.homeSkelThumb} />
                <span className={styles.homeSkelMeta}>
                    <SkelBlock className={styles.homeSkelLine} />
                    <SkelBlock className={styles.homeSkelLineShort} />
                </span>
            </div>
        ))}
    </div>
);

const SkelSection = ({title, note, children}) => (
    <div className={styles.homeSection}>
        <div className={styles.homeSectionHead}>
            <span className={styles.homeSectionTitle}>{title}</span>
            {note ? <span className={styles.homeSectionNote}>{note}</span> : null}
        </div>
        {children}
    </div>
);

const HomeSkeleton = () => (
    <>
        <SkelSection title={skyT("榜单")} note={skyT("点击封面播放榜内曲目")}>
            <SkelCards count={SKELETON_RANKS} />
        </SkelSection>
        <SkelSection title={skyT("热门推荐")} note={skyT("点击任意一首即可播放")}>
            <SkelSongs count={SKELETON_SONGS} />
        </SkelSection>
        <SkelSection title={skyT("推荐歌单")} note={skyT("点击封面开始播放")}>
            <SkelCards count={SKELETON_PLAYLISTS} />
        </SkelSection>
    </>
);

const HomeView = memo(function HomeView ({
    onPlayQueue,
    onAddSong,
    favoriteKeys,
    onToggleFavorite,
    onQueueNext,
    onTrackInfo,
    refreshTick = 0,
    onRefreshEnd
}) {
    // 首帧同步读缓存：有缓存时直接渲染内容，不闪骨架、不重复请求；
    // 无缓存时才进入 loading → 拉取 → 写入长期缓存。
    const [initialCache] = useState(readHomeCache);
    const [news, setNews] = useState(() => (initialCache ? initialCache.news : []));
    const [playlists, setPlaylists] = useState(() => (initialCache ? initialCache.playlists : []));
    const [ranks, setRanks] = useState(() => (initialCache ? initialCache.ranks : []));
    const [loading, setLoading] = useState(() => !initialCache);
    const [error, setError] = useState('');
    // 入场动画周期：仅在手动刷新/重试时递增，使稳定的 home-stage 重挂并重播动画；
    // 加载完成、缓存命中都不改它，因此中途拿到数据不会打断正在播放的入场动画。
    const [stageCycle, setStageCycle] = useState(0);
    const [pendingId, setPendingId] = useState(null);
    const [hint, setHint] = useState('');
    // 搜索态（v17）：q=输入框内容；active=进入结果视图（清空输入即退出，回到主页原貌）
    const [q, setQ] = useState('');
    const [keyword, setKeyword] = useState('');
    const [active, setActive] = useState(false);
    const [searching, setSearching] = useState(false);
    const [results, setResults] = useState([]);
    const [searchError, setSearchError] = useState('');
    const homeRef = useRef(null);
    const aliveRef = useRef(true);
    const hasDataRef = useRef(!!initialCache);
    const requestSeqRef = useRef(0);
    const manualRefreshRef = useRef(false);
    const lastRefreshTickRef = useRef(refreshTick);
    const onRefreshEndRef = useRef(onRefreshEnd);
    onRefreshEndRef.current = onRefreshEnd;
    const hintTimerRef = useRef(null);
    const inputRef = useRef(null);

    const showHint = useCallback(text => {
        setHint(text);
        if (hintTimerRef.current) clearTimeout(hintTimerRef.current);
        hintTimerRef.current = setTimeout(() => setHint(''), 2600);
    }, []);

    const clearSearch = useCallback(() => {
        setQ('');
        setKeyword('');
        setActive(false);
        setResults([]);
        setSearchError('');
        setSearching(false);
    }, []);

    const load = useCallback(async ({refresh = false, replay = false} = {}) => {
        const seq = requestSeqRef.current + 1;
        requestSeqRef.current = seq;
        if (replay) {
            if (homeRef.current) homeRef.current.scrollTop = 0;
            setStageCycle(cycle => cycle + 1);
        }
        if (refresh) {
            clearSearch();
            setPendingId(null);
            if (hintTimerRef.current) {
                clearTimeout(hintTimerRef.current);
                hintTimerRef.current = null;
            }
            setHint('');
        }
        const hadData = hasDataRef.current;
        if (!hadData) {
            setLoading(true);
            setError('');
        } else if (refresh) {
            setError('');
        }
        try {
            const [newsRes, playlistRes, rankRes] = await Promise.all([
                fetchJSON(`${API}/api/personalized/newsong`),
                fetchJSON(`${API}/api/personalized/playlist?limit=9`),
                fetchJSON(`${API}/api/toplist/detail`)
            ]);
            if (!aliveRef.current || requestSeqRef.current !== seq) return;
            const newsList = ((newsRes && newsRes.result) || [])
                .slice(0, 6)
                .map(item => item.song || item)
                .filter(song => song && song.id);
            const playlistList = ((playlistRes && playlistRes.result) || [])
                .filter(item => item && item.id)
                .slice(0, 9);
            const rankList = ((rankRes && rankRes.list) || [])
                .filter(item => item && item.id)
                .slice(0, 4);
            if (!newsList.length && !playlistList.length && !rankList.length) {
                throw new Error(skyT("网易云音乐没有返回内容"));
            }
            setNews(newsList);
            setPlaylists(playlistList);
            setRanks(rankList);
            hasDataRef.current = true;
            writeHomeCache({news: newsList, playlists: playlistList, ranks: rankList});
        } catch (e) {
            if (!aliveRef.current || requestSeqRef.current !== seq) return;
            const message = e && e.message ? e.message : skyT("网络请求失败");
            // 已有内容时刷新失败保留旧内容，只给轻提示，避免整页被打回错误态
            if (hadData) {
                showHint(skyT("主页刷新失败：{p0}", {p0: message}));
            } else {
                setError(message);
            }
        } finally {
            if (aliveRef.current && requestSeqRef.current === seq) {
                setLoading(false);
                if (refresh) {
                    manualRefreshRef.current = false;
                    if (onRefreshEndRef.current) onRefreshEndRef.current();
                }
            }
        }
    }, [clearSearch, showHint]);

    // 首次挂载：有缓存直接展示缓存，不重新拉取；无缓存才请求并展示骨架
    useEffect(() => {
        aliveRef.current = true;
        if (!initialCache) {
            load({refresh: false});
        }
        return () => {
            aliveRef.current = false;
            requestSeqRef.current += 1;
            if (hintTimerRef.current) {
                clearTimeout(hintTimerRef.current);
                hintTimerRef.current = null;
            }
            if (manualRefreshRef.current) {
                manualRefreshRef.current = false;
                if (onRefreshEndRef.current) onRefreshEndRef.current();
            }
        };
    }, [initialCache, load]);

    // 全局刷新按钮：重播入场动画并强制重新拉取最新首页内容
    useEffect(() => {
        if (refreshTick === lastRefreshTickRef.current) return;
        lastRefreshTickRef.current = refreshTick;
        manualRefreshRef.current = true;
        load({refresh: true, replay: true});
    }, [refreshTick, load]);

    // 热门推荐：整块列表作为播放队列，点击第 index 首开始播放
    const playNews = useCallback(index => {
        const queue = news.map(toTrack).filter(t => t.file);
        if (!queue.length) return;
        onPlayQueue(queue, Math.max(0, Math.min(index, queue.length - 1)));
    }, [news, onPlayQueue]);

    // 歌单 / 榜单：点开时拉取详情里的曲目，作为新的播放队列
    const playCollection = useCallback(async item => {
        if (!item || pendingId) return;
        setPendingId(item.id);
        try {
            const data = await fetchJSON(`${API}/api/v1/playlist/detail?id=${item.id}&n=1000`);
            const tracks = (data && data.playlist && data.playlist.tracks) || [];
            const queue = tracks.filter(t => t && t.id).slice(0, 60).map(toTrack);
            if (!queue.length) throw new Error('empty');
            onPlayQueue(queue, 0);
        } catch (e) {
            showHint(skyT("该歌单暂时取不到曲目，请稍后再试"));
        } finally {
            setPendingId(null);
        }
    }, [onPlayQueue, pendingId, showHint]);

    // ——— 顶部搜索栏（v17）：搜索网易云曲库，结果可播放、可加入歌单 ———
    // 主接口 cloudsearch / pc（新版搜索），失败时回退旧版 search / get / web，两者返回结构相同
    const runSearch = useCallback(async () => {
        const kw = q.trim();
        if (!kw) {
            clearSearch();
            if (inputRef.current) inputRef.current.focus();
            return;
        }
        setActive(true);
        setKeyword(kw);
        setSearching(true);
        setSearchError('');
        try {
            const list = await searchSongs(kw);
            if (!aliveRef.current) return;
            setResults(list);
            if (!list.length) setSearchError(skyT("没有搜到相关歌曲，换个关键词试试"));
        } catch (e) {
            if (!aliveRef.current) return;
            setResults([]);
            setSearchError(skyT("搜索失败：{p0}", {p0: e && e.message ? e.message : skyT("网络请求失败")}));
        } finally {
            if (aliveRef.current) setSearching(false);
        }
    }, [clearSearch, q]);

    const handleKeywordChange = useCallback(e => {
        const value = e.target.value;
        setQ(value);
        // 输入被清空 → 立刻退出结果态，回到主页原貌
        if (!value.trim()) {
            setActive(false);
            setKeyword('');
            setResults([]);
            setSearchError('');
            setSearching(false);
        }
    }, []);

    // 播放搜索结果：整份结果作为播放队列，点击第 index 首开播
    const playSearchResult = useCallback(index => {
        const queue = results.map(toTrack).filter(t => t.file);
        if (!queue.length) return;
        onPlayQueue(queue, Math.max(0, Math.min(index, queue.length - 1)));
    }, [onPlayQueue, results]);

    // 加入歌单：把网易云曲目交给上层弹「选择目标歌单」菜单（入参带原始事件用于菜单定位）
    const addSearchResult = useCallback((song, event) => {
        if (!onAddSong) return;
        onAddSong(toTrack(song), event);
    }, [onAddSong]);

    // 下一首播放：用当前整份搜索结果作为临时队列入插播队列，播完后回到原队列
    const queueSearchNext = useCallback((track, event) => {
        if (event) event.stopPropagation();
        if (!onQueueNext) return;
        const queue = results.map(toTrack).filter(t => t.file);
        if (!queue.length) return;
        const index = queue.findIndex(t => t.neteaseId === track.neteaseId && t.file === track.file);
        onQueueNext(queue, index >= 0 ? index : 0);
    }, [onQueueNext, results]);

    // 收藏搜索结果：与本地曲目共用同一份收藏数据（唯一键 title|artist|file）
    const toggleSearchFavorite = useCallback((track, event) => {
        if (event) event.stopPropagation();
        if (!onToggleFavorite) return;
        onToggleFavorite(track);
    }, [onToggleFavorite]);

    // 歌曲信息弹窗：复用播放器统一的曲目信息对话框
    const showSearchInfo = useCallback((song, event) => {
        if (event) event.stopPropagation();
        if (!onTrackInfo) return;
        onTrackInfo(toTrack(song));
    }, [onTrackInfo]);

    return (
        <div className={styles.home} ref={homeRef}>
            <div key={stageCycle} className={styles.homeStage}>
            {/* 搜索栏固定在内容区顶部（榜单板块之上），主页内容加载失败时仍可用 */}
            <div className={styles.homeSearchBar}>
                <span className={styles.homeSearchIcon}><SearchIcon size={15} /></span>
                <input
                    ref={inputRef}
                    className={styles.homeSearchInput}
                    value={q}
                    placeholder={skyT("搜索网易云音乐：歌曲 / 歌手 / 专辑")}
                    onChange={handleKeywordChange}
                    onKeyDown={e => {
                        if (e.key === 'Enter') {
                            e.preventDefault();
                            runSearch();
                        } else if (e.key === 'Escape') {
                            clearSearch();
                        }
                    }}
                    spellCheck={false}
                />
                {q ? (
                    <button
                        className={styles.homeSearchClear}
                        onClick={clearSearch}
                        title={skyT("清空")}
                        type="button"
                    >
                        <CloseIcon size={12} />
                    </button>
                ) : null}
                <button
                    className={styles.homeSearchSubmit}
                    onClick={runSearch}
                    type="button"
                >
                    {skyT("搜索")}
                </button>
            </div>

            {active ? (
                <div key={`search-${keyword}`} className={styles.homeSearchPanel}>
                    <div className={styles.homeSectionHead}>
                        <span className={styles.homeSectionTitle}>{skyT("搜索「")}{keyword}」</span>
                        <span className={styles.homeSectionNote}>
                            {searching
                                ? skyT("搜索中…")
                                : (results.length ? skyT("{p0} 首，点击任意一首播放", {p0: results.length}) : '')}
                        </span>
                    </div>
                    {searching ? (
                        <div className={styles.homeSearchStatus}>{skyT("正在搜索「")}{keyword}」…</div>
                    ) : searchError ? (
                        <div className={styles.homeSearchStatus}>{searchError}</div>
                    ) : (
                        <div className={styles.homeSearchList}>
                            {results.map((song, index) => {
                                const album = song.al || song.album || {};
                                const track = toTrack(song);
                                const isFavorite = !!(favoriteKeys && favoriteKeys.has(buildFavoriteKey(track)));
                                return (
                                    <div
                                        key={song.id}
                                        className={styles.homeSearchRow}
                                        style={{'--mp-i': Math.min(index, 12)}}
                                        onClick={() => playSearchResult(index)}
                                        title={`${song.name} - ${artistOf(song) || skyT("未知歌手")}`}
                                    >
                                        <span className={styles.homeSearchIndex}>
                                            {String(index + 1).padStart(2, '0')}
                                        </span>
                                        <span className={styles.homeSearchThumb}>
                                            {album.picUrl ? (
                                                <img src={sized(album.picUrl, 80)} alt="" />
                                            ) : null}
                                            <span className={styles.homeSearchThumbPlay}>
                                                <PlayIcon size={12} />
                                            </span>
                                        </span>
                                        <span className={styles.homeSearchMeta}>
                                            <span className={styles.homeSearchName}>{song.name}</span>
                                            <span className={styles.homeSearchSub}>
                                                {artistOf(song) || skyT("未知歌手")}
                                                {album.name ? ` · ${album.name}` : ''}
                                            </span>
                                        </span>
                                        <span className={styles.homeSearchTime}>
                                            {fmtDuration((song.dt || song.duration || 0) / 1000)}
                                        </span>
                                        <span className={styles.homeSearchActions}>
                                            <button
                                                className={isFavorite
                                                    ? `${styles.homeSearchAction} ${styles.homeSearchActionActive}`
                                                    : styles.homeSearchAction}
                                                onClick={e => toggleSearchFavorite(track, e)}
                                                title={isFavorite ? skyT("取消收藏") : skyT("收藏")}
                                                type="button"
                                            >
                                                {isFavorite ? <HeartFilledIcon size={14} /> : <HeartIcon size={14} />}
                                            </button>
                                            <button
                                                className={styles.homeSearchAction}
                                                onClick={e => queueSearchNext(track, e)}
                                                title={skyT("下一首播放")}
                                                type="button"
                                            >
                                                <NextIcon size={14} />
                                            </button>
                                            <button
                                                className={styles.homeSearchAdd}
                                                onClick={e => {
                                                    e.stopPropagation();
                                                    addSearchResult(song, e);
                                                }}
                                                title={skyT("加入歌单")}
                                                type="button"
                                            >
                                                <PlusIcon size={13} />
                                            </button>
                                            <button
                                                className={styles.homeSearchAction}
                                                onClick={e => showSearchInfo(song, e)}
                                                title={skyT("歌曲信息")}
                                                type="button"
                                            >
                                                <InfoIcon size={14} />
                                            </button>
                                        </span>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            ) : null}
            {/* 结果态只显示搜索结果，主页三板块让位；清空输入即回到这里 */}
            {!active && loading && <HomeSkeleton />}

            {!active && !loading && error && (
                <div className={styles.homeError}>
                    <span>{skyT("主页内容加载失败（")}{error}）</span>
                    <button className={styles.homeRetry} onClick={() => load({replay: true})}>{skyT("重新加载")}</button>
                </div>
            )}

            {!active && !loading && !error && (
                <>
                    {ranks.length > 0 && (
                        <div className={styles.homeSection}>
                            <div className={styles.homeSectionHead}>
                                <span className={styles.homeSectionTitle}>{skyT("榜单")}</span>
                                <span className={styles.homeSectionNote}>{skyT("点击封面播放榜内曲目")}</span>
                            </div>
                            <div className={styles.homeCards}>
                                {ranks.map((item, index) => (
                                    <div
                                        key={item.id}
                                        className={styles.homeCard}
                                        style={{'--mp-i': index}}
                                    >
                                        <div
                                            className={styles.homeCardCover}
                                            onClick={() => playCollection(item)}
                                        >
                                            <img src={sized(item.coverImgUrl, 300)} alt="" />
                                            <span className={styles.homeCardMask}>
                                                {pendingId === item.id
                                                    ? <span className={styles.homeCardBusy}>{skyT("载入中")}</span>
                                                    : <PlayIcon size={18} />}
                                            </span>
                                        </div>
                                        <div className={styles.homeCardName}>{item.name}</div>
                                        <div className={styles.homeCardNote}>
                                            {item.updateFrequency || skyT("实时更新")}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {news.length > 0 && (
                        <div className={styles.homeSection}>
                            <div className={styles.homeSectionHead}>
                                <span className={styles.homeSectionTitle}>{skyT("热门推荐")}</span>
                                <span className={styles.homeSectionNote}>{skyT("点击任意一首即可播放")}</span>
                            </div>
                            <div className={styles.homeSongs}>
                                {news.map((song, index) => (
                                    <div
                                        key={song.id}
                                        className={styles.homeSong}
                                        style={{'--mp-i': Math.min(index, 12)}}
                                        onClick={() => playNews(index)}
                                        title={`${song.name} - ${artistOf(song) || skyT("未知歌手")}`}
                                    >
                                        <div className={styles.homeSongCover}>
                                            {song.picUrl || (song.al && song.al.picUrl) ? (
                                                <img
                                                    src={sized(song.picUrl || (song.al && song.al.picUrl), 100)}
                                                    alt=""
                                                />
                                            ) : null}
                                            <span className={styles.homeSongPlay}>
                                                <PlayIcon size={16} />
                                            </span>
                                        </div>
                                        <div className={styles.homeSongMeta}>
                                            <div className={styles.homeSongName}>{song.name}</div>
                                            <div className={styles.homeSongArtist}>
                                                {artistOf(song) || skyT("未知歌手")}
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {playlists.length > 0 && (
                        <div className={styles.homeSection}>
                            <div className={styles.homeSectionHead}>
                                <span className={styles.homeSectionTitle}>{skyT("推荐歌单")}</span>
                                <span className={styles.homeSectionNote}>{skyT("点击封面开始播放")}</span>
                            </div>
                            <div className={styles.homeCards}>
                                {playlists.map((item, index) => (
                                    <div
                                        key={item.id}
                                        className={styles.homeCard}
                                        style={{'--mp-i': Math.min(index + 4, 12)}}
                                    >
                                        <div
                                            className={styles.homeCardCover}
                                            onClick={() => playCollection(item)}
                                        >
                                            <img src={sized(item.picUrl, 300)} alt="" />
                                            <span className={styles.homeCardMask}>
                                                {pendingId === item.id
                                                    ? <span className={styles.homeCardBusy}>{skyT("载入中")}</span>
                                                    : <PlayIcon size={18} />}
                                            </span>
                                            {item.playCount
                                                ? (
                                                    <span className={styles.homeCardCount}>
                                                        {fmtCount(item.playCount)}
                                                    </span>
                                                )
                                                : null}
                                        </div>
                                        <div className={styles.homeCardName}>{item.name}</div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </>
            )}
            </div>

            {hint && <div className={styles.homeToast}>{hint}</div>}
        </div>
    );
});

export default HomeView;
