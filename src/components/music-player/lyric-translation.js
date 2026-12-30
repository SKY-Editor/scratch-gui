// 歌词翻译：外语判断、网易云翻译歌词对齐、自动翻译兜底与本地缓存。
// 云曲目优先使用网易云返回的 tlyric；没有提供翻译的曲目（本地歌词、导入歌词等）
// 走自动翻译，并把结果按「原文歌词哈希」缓存，切歌后不再重复请求。
const CACHE_KEY = 'sky-editor-music-player:translation-cache:v1';
const CACHE_LIMIT = 240;
const FETCH_TIMEOUT_MS = 12000;
const MAX_CHUNK_CHARS = 420;
const MAX_CHUNK_LINES = 16;
const MAX_SINGLE_LINE_CHARS = 480;

const CREDIT_RE = /^(作词|作詞|作曲|编曲|編曲|制作人|製作人|监制|監製|混音|母带|母帶|出品|发行|發行|词|曲|lyricist|composer|arranger|producer|mix(?:ing)?|master(?:ing)?|written by|produced by)\s*[:：]/i;

let memoryCache = null;

const hasLocalStorage = () => {
    try {
        return typeof window !== 'undefined' && !!window.localStorage;
    } catch (err) {
        return false;
    }
};

const readCache = () => {
    if (memoryCache) return memoryCache;
    memoryCache = {};
    if (!hasLocalStorage()) return memoryCache;
    try {
        const raw = window.localStorage.getItem(CACHE_KEY);
        const parsed = raw ? JSON.parse(raw) : null;
        if (parsed && typeof parsed === 'object') {
            Object.keys(parsed).forEach(key => {
                const entry = parsed[key];
                if (entry && typeof entry.translation === 'string' && entry.translation) {
                    memoryCache[key] = {
                        translation: entry.translation,
                        at: typeof entry.at === 'number' ? entry.at : 0
                    };
                }
            });
        }
    } catch (err) {
        memoryCache = {};
    }
    return memoryCache;
};

const writeCache = cache => {
    memoryCache = cache;
    if (!hasLocalStorage()) return;
    try {
        window.localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
    } catch (err) {}
};

const trimCache = cache => {
    const keys = Object.keys(cache);
    if (keys.length <= CACHE_LIMIT) return cache;
    keys.sort((a, b) => (cache[a].at || 0) - (cache[b].at || 0));
    const drop = keys.length - CACHE_LIMIT;
    for (let i = 0; i < drop; i++) delete cache[keys[i]];
    return cache;
};

export const clearTranslationCache = () => {
    memoryCache = {};
    if (!hasLocalStorage()) return;
    try {
        window.localStorage.removeItem(CACHE_KEY);
    } catch (err) {}
};

const normalizeLyrics = lyrics => String(lyrics || '').replace(/\r\n?/g, '\n').trim();

// 用原文歌词内容生成稳定缓存键（FNV-1a 32 位 + 长度，避免不同歌词碰撞）
export const getLyricsTranslationKey = lyrics => {
    const text = normalizeLyrics(lyrics);
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
    }
    return `${(hash >>> 0).toString(36)}-${text.length}`;
};

export const getCachedLyricTranslation = key => {
    if (!key) return '';
    const entry = readCache()[key];
    return entry && typeof entry.translation === 'string' ? entry.translation : '';
};

export const setCachedLyricTranslation = (key, translation) => {
    if (!key || !translation) return;
    const cache = readCache();
    cache[key] = {translation: String(translation), at: Date.now()};
    writeCache(trimCache(cache));
};

const isLetterChar = ch => {
    const c = ch.codePointAt(0);
    return (c >= 0x0041 && c <= 0x005A) || (c >= 0x0061 && c <= 0x007A) ||
        (c >= 0x00C0 && c <= 0x024F) || (c >= 0x0370 && c <= 0x052F) ||
        (c >= 0x0590 && c <= 0x06FF) || (c >= 0x0900 && c <= 0x097F) ||
        (c >= 0x0E00 && c <= 0x0E7F) || (c >= 0x1E00 && c <= 0x1EFF) ||
        (c >= 0x3040 && c <= 0x30FF) || (c >= 0xAC00 && c <= 0xD7AF) ||
        (c >= 0x3400 && c <= 0x4DBF) || (c >= 0x4E00 && c <= 0x9FFF) ||
        (c >= 0xF900 && c <= 0xFAFF) || (c >= 0x20000 && c <= 0x2FA1F);
};

const isHanChar = ch => {
    const c = ch.codePointAt(0);
    return (c >= 0x3400 && c <= 0x4DBF) || (c >= 0x4E00 && c <= 0x9FFF) ||
        (c >= 0xF900 && c <= 0xFAFF) || (c >= 0x20000 && c <= 0x2FA1F);
};

const stripTimestamps = line => String(line || '').replace(/^\[[^\]]*\]\s*/g, '').trim();

// 外语歌词判断：按有效文字里的汉字占比计算，中文歌（即使夹几句英文）仍视为中文，
// 英文、日文、韩文、俄文等非中文歌词返回 true；纯音乐/无文字歌词返回 false。
export const isForeignLyrics = lyrics => {
    if (!lyrics || typeof lyrics !== 'string') return false;
    const text = lyrics.split(/\r?\n/).map(stripTimestamps).filter(Boolean).join(' ');
    if (!text) return false;
    let letters = 0;
    let han = 0;
    for (const ch of text) {
        if (isLetterChar(ch)) {
            letters++;
            if (isHanChar(ch)) han++;
        }
    }
    if (letters < 2) return false;
    return (han / letters) < 0.2;
};

const parseTimedLines = lyrics => {
    const out = [];
    const lines = String(lyrics || '').split(/\r?\n/);
    lines.forEach(line => {
        const match = /^\[(\d{1,2}):(\d{1,2})(?:\.(\d{1,3}))?\]\s*(.*)$/.exec(line.trim());
        if (!match) return;
        const seconds = Number(match[1]) * 60 + Number(match[2]) + (match[3] ? Number(`0.${match[3]}`) : 0);
        out.push({time: seconds, text: match[4].trim()});
    });
    out.sort((a, b) => a.time - b.time);
    return out;
};

const formatLrcTime = time => {
    const totalMs = Math.max(0, Math.round(time * 1000));
    const minutes = Math.floor(totalMs / 60000);
    const seconds = Math.floor((totalMs % 60000) / 1000);
    const ms = totalMs % 1000;
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
};

const decodeEntities = input => String(input || '')
    .replace(/&#(\d+);/g, (m, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

const requestMyMemory = async text => {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent('Autodetect|zh-CN')}`;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS) : 0;
    try {
        const response = await fetch(url, {
            method: 'GET',
            signal: controller ? controller.signal : undefined
        });
        if (!response || !response.ok) throw new Error('translation http error');
        const data = await response.json();
        const raw = data && data.responseData && data.responseData.translatedText;
        if (!raw || typeof raw !== 'string') throw new Error('translation empty');
        if (/MYMEMORY WARNING|QUERY LENGTH LIMIT EXCEEDED|INVALID LANGUAGE PAIR|PLEASE SELECT TWO DISTINCT LANGUAGES/i.test(raw)) {
            throw new Error('translation rejected');
        }
        return decodeEntities(raw).replace(/\r\n?/g, '\n').trim();
    } finally {
        if (timer) clearTimeout(timer);
    }
};

const translateChunk = async lines => {
    if (!lines.length) return [];
    if (lines.length === 1) {
        try {
            const single = lines[0].slice(0, MAX_SINGLE_LINE_CHARS);
            return [await requestMyMemory(single)];
        } catch (err) {
            return [''];
        }
    }
    const joined = lines.join('\n');
    if (joined.length <= MAX_CHUNK_CHARS) {
        try {
            const raw = await requestMyMemory(joined);
            const parts = raw.split('\n').map(s => s.trim());
            if (parts.length === lines.length) return parts;
        } catch (err) {}
    }
    const mid = Math.ceil(lines.length / 2);
    const left = await translateChunk(lines.slice(0, mid));
    const right = await translateChunk(lines.slice(mid));
    return left.concat(right);
};

// 按行翻译并去重：重复歌词（副歌等）只请求一次，按原行位置还原
const translateLines = async rawLines => {
    const unique = [];
    const seen = Object.create(null);
    const indexMap = rawLines.map(line => {
        const key = String(line || '').trim();
        if (!key) return -1;
        if (seen[key] === undefined) {
            seen[key] = unique.length;
            unique.push(key);
        }
        return seen[key];
    });
    const results = new Array(unique.length).fill('');
    const chunks = [];
    let current = [];
    let currentLen = 0;
    unique.forEach((line, index) => {
        const extra = line.length + (current.length ? 1 : 0);
        if (current.length && (current.length >= MAX_CHUNK_LINES || currentLen + extra > MAX_CHUNK_CHARS)) {
            chunks.push(current);
            current = [];
            currentLen = 0;
        }
        current.push(index);
        currentLen += line.length + (current.length > 1 ? 1 : 0);
    });
    if (current.length) chunks.push(current);
    for (const chunk of chunks) {
        const translated = await translateChunk(chunk.map(index => unique[index]));
        chunk.forEach((uniqueIndex, k) => {
            results[uniqueIndex] = translated[k] ? String(translated[k]).trim() : '';
        });
    }
    return indexMap.map(index => (index >= 0 ? results[index] : ''));
};

// 自动翻译整首歌词：LRC 会输出同时间轴的翻译 LRC，纯文本则按原行数逐行返回
export const translateLyricsAuto = async lyrics => {
    const source = String(lyrics || '').replace(/\r\n?/g, '\n');
    if (!isForeignLyrics(source)) return '';
    const timed = parseTimedLines(source);
    if (timed.length) {
        const sourceLines = timed.map(entry => (
            !entry.text || CREDIT_RE.test(entry.text) ? '' : entry.text
        ));
        const translated = await translateLines(sourceLines);
        const out = [];
        timed.forEach((entry, index) => {
            const text = translated[index];
            if (text) out.push(`[${formatLrcTime(entry.time)}]${text}`);
        });
        if (!out.length) throw new Error('lyric translation empty');
        return out.join('\n');
    }
    const lines = source.split('\n');
    const sourceLines = lines.map(line => {
        const trimmed = line.trim();
        return !trimmed || CREDIT_RE.test(trimmed) ? '' : trimmed;
    });
    const translated = await translateLines(sourceLines);
    if (!translated.some(Boolean)) throw new Error('lyric translation empty');
    return lines.map((line, index) => translated[index] || '').join('\n');
};

// 把翻译与原文逐行对齐：时间轴歌词按时间就近匹配（网易云 tlyric 与 lrc 时间戳一致），
// 纯文本歌词按行号一一对应；返回的数组与原文解析后的歌词行一一对应。
export const alignTranslationLines = (lyrics, translation) => {
    const source = String(lyrics || '').replace(/\r\n?/g, '\n');
    const trans = String(translation || '').replace(/\r\n?/g, '\n');
    if (!source || !trans) return [];
    const originalTimed = parseTimedLines(source);
    if (originalTimed.length) {
        const transTimed = parseTimedLines(trans);
        if (transTimed.length) {
            let j = 0;
            return originalTimed.map(entry => {
                while (j < transTimed.length && transTimed[j].time < entry.time - 0.6) j++;
                if (j < transTimed.length &&
                    Math.abs(transTimed[j].time - entry.time) <= 0.6 &&
                    transTimed[j].text) {
                    return transTimed[j].text;
                }
                return '';
            });
        }
        const plainTrans = trans.split('\n').map(stripTimestamps).filter(Boolean);
        return plainTrans.length === originalTimed.length ? plainTrans : [];
    }
    const transLines = trans.split('\n');
    return source.split('\n').map((line, index) => (
        !line.trim() || CREDIT_RE.test(line.trim()) ? '' : String(transLines[index] || '').trim()
    ));
};