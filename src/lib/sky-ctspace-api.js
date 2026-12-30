/**
 * 创客次元（forum.ctspace.xyz）云盘 —— 编辑器侧薄封装
 * ---------------------------------------------------------------------------
 * 认证/会话复用仓库根目录的 skyeditor-account（与「设置 → 账号」同一个 apiClient /
 * sessionManager），这里不再自建 token 存储，避免两处登录态打架。
 *
 * 请求一律走同源 `/api`（webpack devServer.proxy 转发到 forum.ctspace.xyz）：
 * 站点对本地来源不返回预检 CORS 头，浏览器直连绝对地址会被拦，
 * 同源代理同时也能让 sl-session 会话 Cookie 落在本机同源下。
 *
 * 本文件只补两件事：
 *   1. 云盘 REST（用量 / 列表 / 删除 / 上传）；
 *   2. 登录用的 PoW 求解（纯 JS SHA-256，比 WebCrypto 逐次 await 快两个数量级）。
 * ---------------------------------------------------------------------------
 */
import {
    CREATOR_BASE_URL,
    apiClient,
    sessionManager,
    setApiBaseUrl
} from '../../../skyeditor-account/src/index.js';

/** 站点根地址（用于「分享页 / 网页版」等对外链接） */
export const CTSPACE_BASE = CREATOR_BASE_URL.replace(/\/api\/?$/, '');

/** 同源 API 前缀；apiClient 若还是默认绝对地址就切到同源代理 */
const SAME_ORIGIN_BASE = '/api';
if (/^https?:\/\//i.test(apiClient.baseUrl || '')) {
    setApiBaseUrl(SAME_ORIGIN_BASE);
}

export class CtspaceApiError extends Error {
    constructor (message, status, payload) {
        super(message);
        this.name = 'CtspaceApiError';
        this.status = status;
        this.payload = payload;
    }
}

/* ---------------- 云盘 REST ---------------- */

const request = async (path, options) => {
    try {
        return await apiClient.request(path, options);
    } catch (error) {
        throw new CtspaceApiError(error.message || '请求失败', error.status || 0, error.data);
    }
};

export const fetchDriveUsage = () => request('/drive/usage');

export const fetchDriveFiles = (page = 1, pageSize = 100) =>
    request(`/drive/files?page=${page}&pageSize=${pageSize}`);

export const deleteDriveFile = id => request(`/drive/files/${id}`, {method: 'DELETE'});

export const patchDriveFile = (id, patch) =>
    request(`/drive/files/${id}`, {method: 'PATCH', body: patch});

/** 更换分享链接：旧 shareId 立即失效，返回新的 shareId。 */
export const regenerateDriveShare = id =>
    request(`/drive/files/${id}/regenerate`, {method: 'POST'});

/** 直链：长期有效，覆盖上传后 shareId 不变；对外复制的必须是绝对地址（不能依赖本地代理） */
export const driveRawUrl = (shareId, download = false) =>
    `${CTSPACE_BASE}/api/drive/raw/${shareId}${download ? '?download=1' : ''}`;

/** 对外分享页：站点 `/c/<shareId>`；不是返回 JSON 的 `/api/drive/share/<shareId>`。 */
export const driveSharePageUrl = shareId => `${CTSPACE_BASE}/c/${shareId}`;

export const driveWebUrl = () => `${CTSPACE_BASE}/drive`;

/** 拼站内相对路径为绝对地址（/uploads/xxx → https://forum.ctspace.xyz/uploads/xxx） */
export const absoluteUrl = url => {
    if (!url) return '';
    if (/^https?:\/\//i.test(url)) return url;
    return `${CTSPACE_BASE}${url.startsWith('/') ? '' : '/'}${url}`;
};

/**
 * 带进度的 multipart 上传。XHR 只为拿上传进度；AbortSignal 用于窗口关闭或退出登录
 * 时终止仍在传输的请求，避免后台继续占带宽、也避免迟到结果回写旧界面。
 */
const uploadWithProgress = (path, form, onProgress, signal) => new Promise((resolve, reject) => {
    if (signal && signal.aborted) {
        reject(new CtspaceApiError('上传已取消', 0));
        return;
    }

    const xhr = new XMLHttpRequest();
    let settled = false;
    const handleAbort = () => {
        try {
            xhr.abort();
        } catch (e) {
            // 已经结束时 abort 会抛错，忽略即可
        }
    };
    const cleanup = () => {
        if (signal) signal.removeEventListener('abort', handleAbort);
    };
    const fail = error => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
    };
    const succeed = payload => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(payload);
    };

    xhr.open('POST', `${SAME_ORIGIN_BASE}${path}`);
    xhr.withCredentials = true;
    const token = sessionManager.getToken() || apiClient.getToken();
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    if (xhr.upload && typeof onProgress === 'function') {
        xhr.upload.onprogress = event => {
            if (event.lengthComputable) onProgress(event.loaded / event.total);
        };
    }
    xhr.onload = () => {
        let payload = null;
        try {
            payload = JSON.parse(xhr.responseText);
        } catch (e) {
            payload = xhr.responseText;
        }
        if (xhr.status >= 200 && xhr.status < 300) {
            succeed(payload);
            return;
        }
        const message = (payload && (payload.message || payload.error)) || `上传失败（HTTP ${xhr.status}）`;
        fail(new CtspaceApiError(Array.isArray(message) ? message.join('；') : String(message), xhr.status, payload));
    };
    xhr.onerror = () => fail(new CtspaceApiError('上传中断，请检查网络', 0));
    xhr.onabort = () => fail(new CtspaceApiError('上传已取消', 0));
    if (signal) signal.addEventListener('abort', handleAbort, {once: true});
    xhr.send(form);
});

/**
 * 上传文件到云盘。中文文件名必须走 `name` 字段
 * （multipart 原始文件名会被 latin1 解码成乱码）。
 */
export const uploadDriveFile = (file, onProgress, signal) => {
    const form = new FormData();
    form.append('file', file);
    form.append('name', file.name);
    return uploadWithProgress('/drive/upload', form, onProgress, signal);
};

/** 覆盖上传：换内容不换直链；文件名与 shareId 均由服务端保留。 */
export const replaceDriveFile = (id, file, onProgress, signal) => {
    const form = new FormData();
    form.append('file', file);
    return uploadWithProgress(`/drive/files/${id}/replace`, form, onProgress, signal);
};

/* ---------------- 登录 PoW ---------------- */

const K256 = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
];

/** 只处理 ASCII 输入（challenge 是十六进制串 + ':' + 数字） */
const sha256Hex = input => {
    const bytes = new Uint8Array(input.length);
    for (let i = 0; i < input.length; i += 1) bytes[i] = input.charCodeAt(i) & 0xff;

    const bitLength = bytes.length * 8;
    const withPadding = new Uint8Array(((bytes.length + 9 + 63) >> 6) << 6);
    withPadding.set(bytes);
    withPadding[bytes.length] = 0x80;
    const view = new DataView(withPadding.buffer);
    view.setUint32(withPadding.length - 4, bitLength >>> 0, false);
    view.setUint32(withPadding.length - 8, Math.floor(bitLength / 0x100000000), false);

    const hash = [
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
        0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
    ];
    const w = new Uint32Array(64);
    const rotr = (value, bits) => (value >>> bits) | (value << (32 - bits));

    for (let offset = 0; offset < withPadding.length; offset += 64) {
        for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(offset + i * 4, false);
        for (let i = 16; i < 64; i += 1) {
            const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
            const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
            w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
        }
        let [a, b, c, d, e, f, g, h] = hash;
        for (let i = 0; i < 64; i += 1) {
            const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
            const ch = (e & f) ^ (~e & g);
            const temp1 = (h + s1 + ch + K256[i] + w[i]) >>> 0;
            const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
            const maj = (a & b) ^ (a & c) ^ (b & c);
            const temp2 = (s0 + maj) >>> 0;
            h = g; g = f; f = e;
            e = (d + temp1) >>> 0;
            d = c; c = b; b = a;
            a = (temp1 + temp2) >>> 0;
        }
        hash[0] = (hash[0] + a) >>> 0;
        hash[1] = (hash[1] + b) >>> 0;
        hash[2] = (hash[2] + c) >>> 0;
        hash[3] = (hash[3] + d) >>> 0;
        hash[4] = (hash[4] + e) >>> 0;
        hash[5] = (hash[5] + f) >>> 0;
        hash[6] = (hash[6] + g) >>> 0;
        hash[7] = (hash[7] + h) >>> 0;
    }
    return hash.map(value => value.toString(16).padStart(8, '0')).join('');
};

/**
 * 解工作量证明：找最小 nonce 使 sha256(`${challenge}:${nonce}`) 以 difficulty 个 0 开头。
 * difficulty 目前为 4（约 6.5 万次哈希），纯 JS 同步算约 0.1–0.3s。
 */
export const solvePow = (challenge, difficulty = 4) => {
    const prefix = '0'.repeat(difficulty);
    for (let nonce = 0; nonce < 1e8; nonce += 1) {
        if (sha256Hex(`${challenge}:${nonce}`).startsWith(prefix)) return String(nonce);
    }
    throw new CtspaceApiError('人机验证计算失败，请刷新验证码重试', 0);
};

/* ---------------- 展示辅助 ---------------- */

export const formatBytes = bytes => {
    const value = Number(bytes) || 0;
    if (value < 1024) return `${value} B`;
    const units = ['KB', 'MB', 'GB', 'TB'];
    let size = value / 1024;
    let unit = 0;
    while (size >= 1024 && unit < units.length - 1) {
        size /= 1024;
        unit += 1;
    }
    return `${size >= 10 ? size.toFixed(0) : size.toFixed(1)} ${units[unit]}`;
};

export const formatDate = value => {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    const pad = num => String(num).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
        `${pad(date.getHours())}:${pad(date.getMinutes())}`;
};
