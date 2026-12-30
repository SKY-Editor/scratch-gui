// 云端（网易云）歌曲歌词按需加载与本地缓存。
// 云端接口返回的首页推荐 / 搜索 / 网络歌单曲目默认不带 LRC；播放到某一首云曲时，
// 根据曲目携带的网易云 id（或外链 URL 中的 id）懒加载歌词，避免一次性请求整个歌单。
// 缓存放在独立的 localStorage key 中并限制条数：离线/再次播放直接命中，不重复请求。
import {withCookie} from '../../../../skyeditor-account/src/index.js';

export const LYRICS_CACHE_KEY = 'sky-editor-music-player:lyrics-cache:v1';
const CACHE_LIMIT = 300;
const FETCH_TIMEOUT_MS = 12000;

let memoryCache = null;

const hasStorage = () => {
    try {
        return typeof window !== 'undefined' && !!window.localStorage;
    } catch (e) {
        return false;
    }
};

const readCache = () => {
    if (memoryCache) return memoryCache;
    memoryCache = {};
    if (!hasStorage()) return memoryCache;
    try {
        const raw = window.localStorage.getItem(LYRICS_CACHE_KEY);
        const data = raw ? JSON.parse(raw) : null;
        if (data && typeof data === 'object' && !Array.isArray(data)) {
            Object.keys(data).forEach(id => {
                const entry = data[id];
                if (entry && typeof entry.lyrics === 'string') {
                    memoryCache[id] = {
                        lyrics: entry.lyrics,
                        translation: typeof entry.translation === 'string' ? entry.translation : '',
                        at: Number(entry.at) || 0
                    };
                }
            });
        }
    } catch (e) {
        memoryCache = {};
    }
    return memoryCache;
};

const writeCache = cache => {
    memoryCache = cache;
    try {
        if (hasStorage()) {
            window.localStorage.setItem(LYRICS_CACHE_KEY, JSON.stringify(cache));
        }
    } catch (e) {
        // 配额满 / 隐私模式：内存缓存仍然可用，静默降级
    }
};

// 从曲目对象提取网易云歌曲 id：优先 neteaseId，其次从外链播放地址解析
// （落盘后的自建歌单/收藏曲目可能不含 neteaseId，但 file 仍是 outer/url?id=xxx）。
export const getNeteaseSongId = track => {
    if (!track || typeof track !== 'object') return null;
    const direct = track.neteaseId;
    if (direct !== undefined && direct !== null && /^\d+$/.test(String(direct))) {
        return String(direct);
    }
    const file = typeof track.file === 'string' ? track.file : '';
    if (!file) return null;
    const m = file.match(/music\.163\.com\/song\/media\/outer\/url\?(?:[^#]*&)?id=(\d+)/) ||
        file.match(/music\.163\.com\/[^#]*[?&#]id=(\d+)/);
    return m ? m[1] : null;
};

// 返回 {lyrics, translation, at} 或 null；lyrics 为空字符串表示「已请求过但无歌词/纯音乐」
export const getCachedLyrics = id => {
    const key = id === undefined || id === null ? '' : String(id);
    if (!key) return null;
    const entry = readCache()[key];
    return entry ? {
        lyrics: entry.lyrics,
        translation: entry.translation || '',
        at: entry.at
    } : null;
};

// 清空云端歌词缓存（「一键清除本地数据」时与播放器元数据一起清理）
export const clearLyricsCache = () => {
    memoryCache = {};
    try {
        if (hasStorage()) window.localStorage.removeItem(LYRICS_CACHE_KEY);
    } catch (e) {
        // 忽略存储不可用
    }
};

export const setCachedLyrics = (id, lyrics, translation = '') => {
    const key = id === undefined || id === null ? '' : String(id);
    if (!key) return;
    const cache = readCache();
    cache[key] = {
        lyrics: typeof lyrics === 'string' ? lyrics : '',
        translation: typeof translation === 'string' ? translation : '',
        at: Date.now()
    };
    const keys = Object.keys(cache);
    if (keys.length > CACHE_LIMIT) {
        keys.sort((a, b) => (cache[a].at || 0) - (cache[b].at || 0));
        keys.slice(0, keys.length - CACHE_LIMIT).forEach(oldId => {
            delete cache[oldId];
        });
    }
    writeCache(cache);
};

// 请求网易云歌词与翻译歌词（tlyric）：nolyric / uncollected / 空 lrc 均返回空字符串。
// 网易云会为多数外语歌附带中文翻译 tlyric；没有 tlyric 时由自动翻译兜底。
export const fetchNeteaseLyricsWithTranslation = async id => {
    const key = id === undefined || id === null ? '' : String(id);
    if (!key) return {lyrics: '', translation: ''};
    const url = withCookie(
        `/netease/api/song/lyric?id=${encodeURIComponent(key)}&lv=-1&kv=-1&tv=-1`
    );
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS) : 0;
    try {
        const res = await fetch(url, controller ? {signal: controller.signal} : undefined);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (!data || data.nolyric || data.uncollected) return {lyrics: '', translation: ''};
        const lrc = data.lrc && data.lrc.lyric;
        const tlyric = data.tlyric && data.tlyric.lyric;
        return {
            lyrics: typeof lrc === 'string' ? lrc.trim() : '',
            translation: typeof tlyric === 'string' ? tlyric.trim() : ''
        };
    } finally {
        if (timer) clearTimeout(timer);
    }
};

// 兼容旧调用：仅取原歌词
export const fetchNeteaseLyrics = async id => {
    const result = await fetchNeteaseLyricsWithTranslation(id);
    return result.lyrics;
};