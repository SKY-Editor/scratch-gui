/* SKY Editor：扩展 / 素材缩略图的本地缓存
   目的：同一张图第二次打开 SKY Mods 不再走网络，面板出图明显更快。

   两层：
   1) CacheStorage（跨会话，落盘）：首次加载成功后把 blob 存进命名缓存；
   2) 内存 Map（同会话）：存 objectURL，重复渲染同一张图零等待。

   任何一步失败（跨域取不到、离线、非安全上下文没有 caches）都静默回退，
   由调用方决定是保留原生 <img> 还是显示占位，不会让页面卡住。
*/

const CACHE_NAME = 'sky-mods-thumbs-v1';
// 缓存条目上限：超出后按插入顺序淘汰最旧的（Cache.keys() 返回插入顺序）
const MAX_ENTRIES = 600;
// 内存里最多留多少个 objectURL（再多就回收最早的，避免占内存）
const MAX_MEMORY = 1500;
// 单张超过 1MB 的不进缓存（扩展图标一般几十 KB，超过多半不是图标）
const MAX_BLOB_BYTES = 1024 * 1024;

const memory = new Map();
const pending = new Map();
// 本会话里已经失败过的地址：不再重试，避免每次挂载/滚动都重新发一轮会超时的请求
const failed = new Set();
// 按域名熔断：同一台 CDN 连续失败 3 次基本就是这台机器到不了（例如 scratch 素材
// CDN 在部分网络下完全不可达）。之后同域名的图直接判失败，不再每条都等超时，
// 否则一屏 60 张图要轮着等 8 秒，看起来就是「一直转圈 + 很卡」。
const hostFailures = new Map();
const blockedHosts = new Set();
const HOST_FAILURE_LIMIT = 3;

const hostOf = url => {
    try {
        return new URL(url).host;
    } catch (error) {
        return '';
    }
};

const noteFailure = url => {
    failed.add(url);
    const host = hostOf(url);
    if (!host) return;
    const count = (hostFailures.get(host) || 0) + 1;
    hostFailures.set(host, count);
    if (count >= HOST_FAILURE_LIMIT) blockedHosts.add(host);
};

export const isThumbHostBlocked = url => {
    if (!isCacheableThumb(url)) return false;
    return blockedHosts.has(hostOf(url));
};

// 并发闸门：素材库一屏几十张图，同时打几十个 fetch 会把连接池占满、
// 连编辑器自己的资源都要排队（表现就是“整页卡住”）。这里最多同时 4 个。
const MAX_CONCURRENT = 4;
// 单张图 8 秒取不到就放弃（断网 / 被墙时请求会一直挂着）
const FETCH_TIMEOUT = 5000;
let activeCount = 0;
const waitQueue = [];

const schedule = task => new Promise((resolve, reject) => {
    const run = () => {
        activeCount++;
        task()
            .then(resolve, reject)
            .then(() => {
                activeCount--;
                const next = waitQueue.shift();
                if (next) next();
            });
    };
    if (activeCount < MAX_CONCURRENT) {
        run();
    } else {
        waitQueue.push(run);
    }
});

const canUseCache = () => typeof caches !== 'undefined' && typeof fetch === 'function';

export const isCacheableThumb = url => typeof url === 'string' && /^https?:\/\//i.test(url);

const remember = (url, objectURL) => {
    if (memory.size >= MAX_MEMORY) {
        const oldestKey = memory.keys().next().value;
        const oldestURL = memory.get(oldestKey);
        memory.delete(oldestKey);
        try {
            URL.revokeObjectURL(oldestURL);
        } catch (error) {
            // ignore
        }
    }
    memory.set(url, objectURL);
};

const prune = cache => cache.keys()
    .then(keys => {
        if (keys.length <= MAX_ENTRIES) return null;
        const drop = keys.slice(0, keys.length - MAX_ENTRIES);
        return Promise.all(drop.map(key => cache.delete(key)));
    })
    .catch(() => null);

export const getCachedThumb = url => {
    if (!isCacheableThumb(url)) return Promise.resolve(url);
    if (memory.has(url)) return Promise.resolve(memory.get(url));
    if (failed.has(url)) return Promise.resolve(null);
    if (isThumbHostBlocked(url)) return Promise.resolve(null);
    if (pending.has(url)) return pending.get(url);
    if (!canUseCache()) return Promise.resolve(url);

    const task = schedule(async () => {
        // 排队期间同域名可能已经被熔断：轮到执行时再确认一次，直接失败，
        // 不要让剩下的几十张图继续一张一张等 8 秒超时。
        if (failed.has(url) || isThumbHostBlocked(url)) throw new Error('thumb skipped');
        const cache = await caches.open(CACHE_NAME);
        let response = await cache.match(url);
        if (!response) {
            const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
            const timer = controller ? setTimeout(() => controller.abort(), FETCH_TIMEOUT) : 0;
            let fetched = null;
            try {
                fetched = await fetch(url, {
                    mode: 'cors',
                    credentials: 'omit',
                    signal: controller ? controller.signal : undefined
                });
            } finally {
                if (timer) clearTimeout(timer);
            }
            if (!fetched || !fetched.ok) throw new Error('thumb fetch failed');
            const blob = await fetched.blob();
            if (!blob || !blob.size) throw new Error('thumb empty');
            if (blob.size > MAX_BLOB_BYTES) throw new Error('thumb too large');
            const type = blob.type || 'image/png';
            // 只缓存真正的图片，避免把错误页/HTML 当图存下来
            if (!/^image\//i.test(type)) throw new Error('not an image');
            response = new Response(blob, {headers: {'Content-Type': type}});
            cache.put(url, response.clone())
                .then(() => prune(cache))
                .catch(() => null);
        }
        const blob = await response.blob();
        if (!blob || !blob.size) throw new Error('thumb empty');
        const objectURL = URL.createObjectURL(blob);
        remember(url, objectURL);
        return objectURL;
    })
        .catch(() => {
            noteFailure(url);
            return null;
        })
        .then(result => {
            pending.delete(url);
            return result;
        });

    pending.set(url, task);
    return task;
};

// 预取：给下一批卡片的图片先取一遍，滚下去时基本已经在缓存里
export const warmThumbnails = urls => {
    if (!Array.isArray(urls)) return;
    urls.forEach(url => {
        if (url) getCachedThumb(url);
    });
};

// 手动清缓存（调试用：控制台执行 SKYClearThumbCache()）
export const clearThumbCache = () => {
    memory.forEach(objectURL => {
        try {
            URL.revokeObjectURL(objectURL);
        } catch (error) {
            // ignore
        }
    });
    memory.clear();
    pending.clear();
    if (!canUseCache()) return Promise.resolve(false);
    return caches.delete(CACHE_NAME).catch(() => false);
};

if (typeof window !== 'undefined') {
    window.SKYClearThumbCache = clearThumbCache;
}
