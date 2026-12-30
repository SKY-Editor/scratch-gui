/**
 * PointerDrive（指向云盘 · Cloudreve v4）—— 编辑器侧适配层
 * ---------------------------------------------------------------------------
 * 2026-12 云盘升级：旧开放接口 https://cloud.ctspace.xyz/drive/api/open/v1 已下线
 * （整条路由回源成前端静态页、无 CORS），服务端整体换成了自建 Cloudreve 4.20。
 *
 * 新链路：
 *   本文件（页面侧） → 同源 /pdrive/* 本机网关（skyeditor-pdrive/gateway.cjs）
 *                   → https://cloud.ctspace.xyz/api/v4/*
 *
 *   · 账号：统一账号中心 `pdrive` 提供方，凭证只有一个网关签发的 sessionId；
 *     access_token / refresh_token 只存在网关进程里，由网关注入与续期，
 *     本文件拿不到、也不保存任何云盘令牌；
 *   · 接口：Cloudreve v4 的 /api/v4（响应包络 {code,msg,data,correlation_id}，
 *     code===0 为成功，401 表示会话失效）；
 *   · 文件标识：v4 用 URI（cloudreve://my/...）定位文件，归一化后的 id 就是 URI。
 *
 * 窗口层仍然按旧的数据形状取值（id/name/size/createdAt/used/limit…），
 * 这样 UI 结构不用重做，只把数据源换成新协议。
 *
 * 已接入的 v4 能力：
 *   登录 / 会话 / 文件列表 / 容量 / 删除（进回收站） / 重命名 /
 *   上传（分片经网关转发，单文件上限由云盘存储策略决定，同名自动改名不覆盖）/
 *   覆盖上传（追加新主版本，URI 不变） / 创建与收回分享（30 天有效）/
 *   下载与内联预览（POST /file/url 换带签名的临时地址，浏览器直连云盘内容路由）。
 */
import {
    accounts,
    PDRIVE_PROVIDER_ID,
    pdriveGatewayRequest,
    pdriveGatewayUploadChunk,
    fetchPdriveSession
} from '../../../skyeditor-account/src/index.js';

/** 指向云盘在统一账号中心里的提供方 id */
export const PDRIVE_PROVIDER = PDRIVE_PROVIDER_ID;

/** 指向云盘站点地址（仅在补全站内相对地址时使用；接口本身一律经本机网关） */
const DRIVE_ORIGIN = 'https://cloud.ctspace.xyz';

/** 网页版入口（仍然有效，仅用于「打开网页版」按钮） */
export const POINTERDRIVE_PORTAL = 'https://cloud.ctspace.xyz/drive/';

/** 文件 URI 的根目录（Cloudreve v4 的 my 存储策略） */
const ROOT_URI = 'cloudreve://my';

/** 分享链接有效期：30 天（与窗口文案「30 天有效」一致） */
const SHARE_TTL_SECONDS = 30 * 24 * 60 * 60;

/** 云盘文件名上限为 255 字节；这里留出余量，按 200 字节截断 */
const NAME_BYTE_LIMIT = 200;

/**
 * 常见资源 MIME。浏览器对 .glb / .obj 这类扩展经常给空 type，
 * 只靠 file.type 会让服务端把所有模型都记成 octet-stream，列表和下载端
 * 就没法按类型分派；上传前用扩展名兜底。
 */
const MIME_BY_EXT = {
    glb: 'model/gltf-binary',
    gltf: 'model/gltf+json',
    obj: 'model/obj',
    stl: 'model/stl',
    fbx: 'application/octet-stream',
    mtl: 'model/mtl',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    gif: 'image/gif',
    svg: 'image/svg+xml',
    ktx2: 'image/ktx2',
    hdr: 'image/vnd.radiance',
    exr: 'image/x-exr'
};

/**
 * 按文件名推断 MIME；只用于上传元数据，不改动文件内容。
 * @param {string} name 文件名
 * @returns {string} MIME，未知返回空串
 */
export const guessDriveMime = name => {
    const match = /\.([a-z0-9]+)$/i.exec(String(name || ''));
    if (!match) return '';
    return MIME_BY_EXT[match[1].toLowerCase()] || '';
};

export class PointerDriveError extends Error {
    constructor (message, status, payload) {
        super(message);
        this.name = 'PointerDriveError';
        this.status = status || 0;
        this.payload = payload || null;
        this.code = (payload && (payload.code || (payload.error && payload.error.code))) || '';
    }
}

/* ---------------- 会话（复用统一账号中心 pdrive 提供方） ---------------- */

const snapshot = () => {
    const account = accounts.getAccount(PDRIVE_PROVIDER_ID);
    const credential = (account && account.credential) || null;
    return {
        token: (credential && credential.sessionId) || '',
        user: (account && account.profile) || null,
        scope: ''
    };
};

const currentSessionId = () => snapshot().token;

export const pointerDriveSession = {
    getSnapshot: () => snapshot(),
    /* 已登录时返回网关 sessionId（不是云盘令牌，云盘令牌只在网关进程里） */
    getToken: () => snapshot().token,
    subscribe: listener => accounts.subscribe(() => listener(snapshot())),
    clear: () => accounts.logout(PDRIVE_PROVIDER_ID),
    /**
     * 让网关用当前会话向上游校验一次并刷新账号资料。
     * 会话失效（401）时清掉本地登录态；网络错误保留本地登录态并抛出。
     * @returns {Promise<object|null>} 账号资料或 null
     */
    async refresh () {
        const credential = accounts.getCredential(PDRIVE_PROVIDER_ID);
        if (!credential || !credential.sessionId) return null;
        try {
            const result = await fetchPdriveSession(credential.sessionId);
            const profile = (result && result.profile) || null;
            if (!profile) return null;
            accounts.updateProfile(PDRIVE_PROVIDER_ID, profile);
            return profile;
        } catch (error) {
            if (error && error.status === 401) {
                await accounts.logout(PDRIVE_PROVIDER_ID);
                return null;
            }
            throw error;
        }
    }
};

/* ---------------- 请求 ---------------- */

/** Cloudreve v4 错误码 → 中文提示（其余回退到上游 msg） */
const ERROR_TEXT_BY_CODE = {
    401: '登录已过期，请重新登录',
    403: '没有权限执行此操作',
    404: '文件不存在或已被删除',
    203: '需要输入二次验证码',
    409: '操作冲突，请刷新后重试',
    40001: '请求参数不正确',
    40004: '同名文件已存在',
    40005: '下载链接已过期，请重试',
    40007: '当前账号组不允许此操作',
    40011: '上传会话已过期，请重试',
    40012: '上传分片序号不正确',
    40013: '上传分片长度不一致，请重试',
    40016: '上级目录不存在',
    40017: '账号已被禁用',
    40044: '文件不存在或已被删除',
    40049: '文件太大，超出云盘允许的大小',
    40050: '云盘不允许上传该类型的文件',
    40051: '云盘容量不足',
    40052: '文件名不合法',
    40053: '根目录受保护，无法执行此操作',
    40054: '同名文件正在上传中，请稍后再试',
    40058: '分享链接不存在或已失效',
    40073: '该资源正被其他操作占用，请稍后再试',
    40074: '一次操作的文件数量过多',
    40076: '文件已被其他操作更新，请刷新后重试',
    40077: '文件内容不存在',
    40078: '文件已被删除',
    40082: '只有文件所有者可以执行此操作',
    40083: '该操作需要付费或升级套餐',
    40089: '当前登录凭证权限不足，请重新登录'
};

const statusOfCode = code => {
    if (code === 401 || code === 403 || code === 404 || code === 429) return code;
    if (code >= 500 && code < 600) return code;
    return 400;
};

/**
 * 经网关调用一个 /api/v4 接口，返回包络里的 data。
 * @param {string} apiPath 形如 /file、/user/capacity
 * @param {object} [options] {method, query, body}
 */
const request = async (apiPath, options = {}) => {
    const sessionId = currentSessionId();
    if (!sessionId) {
        throw new PointerDriveError('请先登录指向云盘账号', 401, {code: 'NO_ACCOUNT'});
    }
    const method = options.method || 'GET';
    let payload;
    try {
        payload = await pdriveGatewayRequest(sessionId, method, apiPath, {
            query: options.query || '',
            body: options.body
        });
    } catch (error) {
        // 网关层错误（连接失败 / 会话失效 / 参数非法）
        throw new PointerDriveError(
            (error && error.message) || '无法连接指向云盘，请检查网络',
            (error && error.status) || 0,
            (error && error.payload) || null
        );
    }
    const code = payload && typeof payload.code === 'number' ? payload.code : 0;
    if (code !== 0) {
        const message = ERROR_TEXT_BY_CODE[code] || (payload && payload.msg) || `请求失败（${code}）`;
        throw new PointerDriveError(String(message), statusOfCode(code), payload);
    }
    return payload ? payload.data : null;
};

/* ---------------- 展示辅助（与窗口原有格式保持一致） ---------------- */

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

/* ---------------- 文件 ---------------- */

/* 最近一次列目录拿到的存储策略（上传会话需要其中的 id 作为 policy_id） */
let cachedStoragePolicy = null;
/* 最近一次列目录看到的根目录名称集合（上传前避开同名，云端仍冲突时再拉全量） */
let knownRootNames = null;

/* Cloudreve v4 的 type 字段：兼容数字枚举与字符串两种序列化 */
const isFolderItem = item => {
    if (!item) return false;
    const type = item.type;
    if (type === 'folder' || type === 'dir' || type === 'folder_shared') return true;
    if (type === 1) return true;
    if (item.is_dir === true) return true;
    return false;
};

/* v4 文件对象 → 窗口层沿用的旧形状 */
const normalizeFile = item => {
    const source = item || {};
    const name = String(source.name || source.filename || '未命名文件');
    const hasId = source.id !== null && typeof source.id !== 'undefined';
    const uri = String(source.path || source.uri || (hasId ? source.id : ''));
    const mime = String(source.mime || guessDriveMime(name) || '');
    return {
        id: uri,
        uri,
        name,
        filename: name,
        type: 'file',
        isFolder: false,
        size: Number(source.size) || 0,
        mime,
        createdAt: source.created_at || source.createdAt || source.uploaded_at || null,
        updatedAt: source.updated_at || source.updatedAt || null,
        parentId: null
    };
};

const filesFrom = data => {
    if (Array.isArray(data)) return data;
    if (!data) return [];
    return data.files || data.items || data.list || [];
};

/* 根目录列目录的查询串（列表与上传前拉全量名称共用） */
const buildRootListQuery = (page, pageSize) => {
    const params = new URLSearchParams();
    params.set('uri', ROOT_URI);
    params.set('page', String(page));
    params.set('page_size', String(pageSize));
    params.set('order_by', 'updated_at');
    params.set('order_direction', 'desc');
    return params.toString();
};

/* 记住列目录响应里的存储策略（上传会话需要其中的 id 作为 policy_id） */
const cacheStoragePolicy = data => {
    if (data && data.storage_policy) cachedStoragePolicy = data.storage_policy;
};

/**
 * 列根目录文件（只列文件，不列文件夹——窗口层目前是扁平文件列表）。
 * 顺带缓存存储策略（上传会话的 policy_id）与根目录已有名称（上传时避开同名）。
 * @param {number} [page=1] 页码
 * @param {number} [pageSize=100] 每页条数
 * @returns {Promise<object[]>} 归一化后的文件列表
 */
export const fetchDriveFiles = async (page = 1, pageSize = 100) => {
    const limit = Math.max(1, Math.min(200, Number(pageSize) || 100));
    const pageNo = Math.max(1, Number(page) || 1);
    const data = await request('/file', {query: buildRootListQuery(pageNo, limit)});
    cacheStoragePolicy(data);
    const raw = filesFrom(data);
    if (pageNo === 1) knownRootNames = new Set();
    if (knownRootNames) {
        raw.forEach(item => {
            const itemName = item && item.name ? String(item.name) : '';
            if (itemName) knownRootNames.add(itemName);
        });
    }
    return raw
        .filter(item => item && !isFolderItem(item))
        .map(normalizeFile)
        .filter(item => Boolean(item.id));
};

/* 分页拉全根目录已有名称（本地上传改名判断用；最多翻 20 页，避免异常分页拖死） */
const fetchAllRootNames = async () => {
    const names = new Set();
    for (let page = 1; page <= 20; page += 1) {
        // eslint-disable-next-line no-await-in-loop
        const data = await request('/file', {query: buildRootListQuery(page, 200)});
        cacheStoragePolicy(data);
        const items = filesFrom(data);
        items.forEach(item => {
            const itemName = item && item.name ? String(item.name) : '';
            if (itemName) names.add(itemName);
        });
        const pagination = (data && data.pagination) || {};
        const total = Number(pagination.total_items) || 0;
        const returnedSize = Number(pagination.page_size) || 200;
        if (!items.length) break;
        // 上游可能把 page_size 截到更小，按实际返回的 page_size 判断是否还有下一页
        if (total > 0 ? page * returnedSize >= total : items.length < returnedSize) break;
    }
    knownRootNames = names;
    return names;
};

/* 取第一个是有限数字的候选字段 */
const pickNumber = (source, keys) => {
    if (!source || typeof source !== 'object') return 0;
    for (let i = 0; i < keys.length; i += 1) {
        const raw = source[keys[i]];
        if (raw === null || typeof raw === 'undefined') continue;
        const value = Number(raw);
        if (Number.isFinite(value)) return value;
    }
    return 0;
};

/* 已用 / 总容量（GET /user/capacity → {used, total}） */
export const fetchDriveUsage = async () => {
    const data = await request('/user/capacity');
    const source = (data && (data.capacity || data.usage || data)) || {};
    const used = pickNumber(source, ['used', 'used_bytes', 'usedBytes', 'used_storage', 'storage_used']);
    const limit = pickNumber(source, ['total', 'total_bytes', 'totalBytes', 'total_storage', 'capacity', 'quota']);
    return {used, limit, raw: data};
};

/* ---------------- 文件操作 ---------------- */

/* 根目录下某名称对应的文件 URI（文件名做百分号编码，v4 用 URI 定位文件） */
const uriOfRootName = name => `${ROOT_URI}/${encodeURIComponent(name)}`;

/* 从文件 URI 取回展示用文件名（最后一段解码） */
const nameFromUri = uri => {
    const raw = String(uri || '');
    const segment = raw.slice(raw.lastIndexOf('/') + 1);
    try {
        return decodeURIComponent(segment);
    } catch (e) {
        return segment;
    }
};

/* 把可能返回的相对地址 / 站内地址补全为浏览器可直接访问的地址 */
const absolutizeDriveUrl = raw => {
    const value = String(raw || '');
    if (!value) return '';
    try {
        const parsed = new URL(value, DRIVE_ORIGIN);
        // 签名下载、分享页、直链都由 cloud.ctspace.xyz 提供；服务端 SiteURL 配错时也强制纠正
        if (/^\/(?:api\/v4\/|s\/|f\/)/.test(parsed.pathname)) {
            return `${DRIVE_ORIGIN}${parsed.pathname}${parsed.search}`;
        }
        return parsed.toString();
    } catch (e) {
        return value;
    }
};

/* 字符串的 UTF-8 字节数（云盘按字节限制文件名长度） */
const byteLengthOf = text => {
    const value = String(text || '');
    let bytes = 0;
    for (let i = 0; i < value.length; i += 1) {
        const code = value.charCodeAt(i);
        if (code < 0x80) bytes += 1;
        else if (code < 0x800) bytes += 2;
        else if (code >= 0xd800 && code <= 0xdbff) {
            bytes += 4;
            i += 1;
        } else bytes += 3;
    }
    return bytes;
};

/* 按 UTF-8 字节预算截断纯文本（不保留扩展名） */
const truncateTextBytes = (text, budget) => {
    const value = String(text || '');
    if (byteLengthOf(value) <= budget) return value;
    let out = '';
    let bytes = 0;
    for (let i = 0; i < value.length; i += 1) {
        const code = value.charCodeAt(i);
        let char = value.charAt(i);
        let cost = 3;
        if (code < 0x80) cost = 1;
        else if (code < 0x800) cost = 2;
        else if (code >= 0xd800 && code <= 0xdbff && i + 1 < value.length) {
            char += value.charAt(i + 1);
            cost = 4;
        }
        if (bytes + cost > budget) break;
        out += char;
        bytes += cost;
        if (cost === 4) i += 1;
    }
    return out;
};

/* 把文件名拆成 [主体, 扩展名]（只把最后一个短后缀当扩展名） */
const splitNameExt = name => {
    const value = String(name || '');
    const dot = value.lastIndexOf('.');
    if (dot > 0 && value.length - dot <= 17) return [value.slice(0, dot), value.slice(dot)];
    return [value, ''];
};

/* 按字节上限截断文件名，保留扩展名 */
const truncateName = (name, limit) => {
    const value = String(name || '');
    if (byteLengthOf(value) <= limit) return value;
    const [base, ext] = splitNameExt(value);
    const budget = Math.max(1, limit - byteLengthOf(ext));
    const head = truncateTextBytes(base, budget).trim();
    return `${head || '未命名文件'}${ext}`;
};

/* 从文件名取小写扩展名（不含点） */
const extOf = name => {
    const match = /\.([a-z0-9]+)$/i.exec(String(name || ''));
    return match ? match[1].toLowerCase() : '';
};

/* 名称里云盘不接受的字符：路径分隔符、Windows 保留符号、控制字符 */
const isIllegalNameChar = ch => {
    const code = ch.charCodeAt(0);
    if (code < 0x20 || code === 0x7f) return true;
    return '\\/:*?"<>|'.indexOf(ch) !== -1;
};

/* 云盘不接受的字符替换成下划线并限制长度；保证能通过上游 validateFileName */
const sanitizeDriveName = raw => {
    const value = String(raw || '');
    let name = '';
    for (let i = 0; i < value.length; i += 1) {
        const ch = value.charAt(i);
        name += isIllegalNameChar(ch) ? '_' : ch;
    }
    name = name.trim();
    if (!name || name === '.' || name === '..') name = '未命名文件';
    return truncateName(name, NAME_BYTE_LIMIT);
};

/* 重命名时的名称校验（与云盘规则一致，提前给出中文提示） */
const assertValidDriveName = name => {
    const value = String(name || '').trim();
    if (!value) throw new PointerDriveError('文件名不能为空', 400, {code: 'INVALID_NAME'});
    if (byteLengthOf(value) >= 256) {
        throw new PointerDriveError('文件名过长（云盘限制 255 字节，约 85 个汉字）', 400, {code: 'INVALID_NAME'});
    }
    let illegal = value === '.' || value === '..';
    for (let i = 0; i < value.length && !illegal; i += 1) {
        if (isIllegalNameChar(value.charAt(i))) illegal = true;
    }
    if (illegal) {
        throw new PointerDriveError('文件名不能包含 \\ / : * ? " < > | 等字符', 400, {code: 'INVALID_NAME'});
    }
};

/* 同名改名：照片.png → 照片 (1).png */
const uniqueDriveName = (name, usedNames) => {
    if (!usedNames || !usedNames.has(name)) return name;
    const [base, ext] = splitNameExt(name);
    for (let i = 1; i < 1000; i += 1) {
        const tail = ` (${i})`;
        const budget = Math.max(1, NAME_BYTE_LIMIT - byteLengthOf(tail) - byteLengthOf(ext));
        const candidate = `${truncateTextBytes(base, budget).trim()}${tail}${ext}`;
        if (!usedNames.has(candidate)) return candidate;
    }
    return `${truncateTextBytes(base, 80)} (${Date.now()})${ext}`;
};

/* 规范化后缀列表（兼容数组与逗号分隔字符串，去掉前导点） */
const suffixList = value => {
    const items = Array.isArray(value) ? value : (typeof value === 'string' ? value.split(/[,;\s]+/) : []);
    const result = [];
    items.forEach(item => {
        const text = String(item || '').toLowerCase();
        const cleaned = text.replace(/^\./, '');
        if (cleaned) result.push(cleaned);
    });
    return result;
};

/* 上传前按云盘存储策略做本地预检，给出比上游更易懂的中文提示 */
const assertUploadAllowed = (policy, name, size) => {
    if (!policy) return;
    const maxSize = Number(policy.max_size) || 0;
    if (maxSize > 0 && size > maxSize) {
        throw new PointerDriveError(
            `文件过大（${formatBytes(size)}），云盘单文件上限为 ${formatBytes(maxSize)}`,
            400,
            {code: 'FILE_TOO_LARGE'}
        );
    }
    const ext = extOf(name);
    const allowed = suffixList(policy.allowed_suffix);
    const denied = suffixList(policy.denied_suffix);
    if (allowed.length > 0 && allowed.indexOf(ext) === -1) {
        throw new PointerDriveError(
            `云盘不允许上传该类型文件（${ext ? `.${ext}` : '无扩展名'}）`,
            400,
            {code: 'FILE_TYPE_NOT_ALLOWED'}
        );
    }
    if (denied.indexOf(ext) !== -1) {
        throw new PointerDriveError(`云盘不允许上传该类型文件（.${ext}）`, 400, {
            code: 'FILE_TYPE_NOT_ALLOWED'
        });
    }
};

/* 取上传需要用的存储策略（优先复用列目录响应里缓存的那份） */
const ensureStoragePolicy = async () => {
    if (cachedStoragePolicy) return cachedStoragePolicy;
    const data = await request('/file', {query: buildRootListQuery(1, 1)});
    cacheStoragePolicy(data);
    return cachedStoragePolicy;
};

/**
 * 删除云盘文件（默认进云盘回收站，可在网页版恢复）。
 * @param {string} id 文件 URI
 * @returns {Promise<void>} 无返回值
 */
export const deleteDriveFile = async id => {
    const uri = String(id || '');
    if (!uri) throw new PointerDriveError('缺少要删除的文件标识', 400, {code: 'INVALID_INPUT'});
    await request('/file', {method: 'DELETE', body: {uris: [uri]}});
    if (knownRootNames) knownRootNames.delete(nameFromUri(uri));
};

/**
 * 重命名云盘文件（窗口层只传 filename）。
 * @param {string} id 文件 URI
 * @param {object} [patch] 修改内容，目前只支持 {filename}
 * @returns {Promise<object>} 归一化后的文件对象
 */
export const patchDriveFile = async (id, patch = {}) => {
    const uri = String(id || '');
    if (!uri) throw new PointerDriveError('缺少要重命名的文件标识', 400, {code: 'INVALID_INPUT'});
    const nextName = String((patch && patch.filename) || '').trim();
    assertValidDriveName(nextName);
    const data = await request('/file/rename', {method: 'POST', body: {uri, new_name: nextName}});
    if (knownRootNames) {
        knownRootNames.delete(nameFromUri(uri));
        knownRootNames.add(nextName);
    }
    const fallback = {path: uri, name: nextName};
    return normalizeFile(Object.assign(fallback, data && typeof data === 'object' ? data : {}));
};

/* ---------------- 上传（新建 / 覆盖） ---------------- */

/* 按会话给出的分片大小把文件切成 [{index, start, end}]；chunk_size 为 0 表示整文件一片 */
const planChunks = (size, chunkSize) => {
    const total = Math.max(0, Number(size) || 0);
    const perChunk = Number(chunkSize) || 0;
    if (perChunk <= 0 || perChunk >= total) return [{index: 0, start: 0, end: total}];
    const chunks = [];
    for (let start = 0, index = 0; start < total; start += perChunk, index += 1) {
        chunks.push({index, start, end: Math.min(total, start + perChunk)});
    }
    return chunks;
};

/* 取消上传会话（尽力而为；失败不能覆盖导致取消的原始错误） */
const cancelUploadSession = async (uploadSessionId, uri) => {
    if (!uploadSessionId || !uri) return;
    try {
        await request('/file/upload', {method: 'DELETE', body: {id: uploadSessionId, uri}});
    } catch (e) {
        // 会话已过期或上传刚完成时上游会直接报错，这里忽略
    }
};

/* 构造与 fetch 约定一致的「已取消」错误 */
const abortedError = () => {
    const error = new Error('已取消上传');
    error.name = 'AbortError';
    error.status = 0;
    return error;
};

/**
 * 走完整条上传链路：PUT /file/upload 建会话 → 逐片 POST 二进制分片 → 服务端收齐自动完成。
 * @param {object} task 上传任务
 * @param {string} task.uri 目标文件 URI
 * @param {File} task.file 文件对象
 * @param {string} task.mime MIME 类型
 * @param {object} [task.policy] 存储策略（可空）
 * @param {string} [task.entityType] "version" 表示给已有文件追加新版本
 * @param {Function} [task.onProgress] 进度回调 (0~1)
 * @param {AbortSignal} [task.signal] 取消信号
 * @returns {Promise<string>} 上传完成后文件在云盘里的 URI
 */
const uploadToDrive = async task => {
    const {uri, file, mime, policy, entityType, onProgress, signal} = task;
    const sessionId = currentSessionId();
    if (!sessionId) throw new PointerDriveError('请先登录指向云盘账号', 401, {code: 'NO_ACCOUNT'});
    const size = Number(file && file.size) || 0;

    const createBody = {
        uri,
        size,
        last_modified: Number(file && file.lastModified) || Date.now(),
        mime_type: mime || 'application/octet-stream'
    };
    if (policy && policy.id) createBody.policy_id = policy.id;
    if (entityType) createBody.entity_type = entityType;

    const session = await request('/file/upload', {method: 'PUT', body: createBody});
    const uploadSessionId = session && session.session_id ? String(session.session_id) : '';
    if (!uploadSessionId) {
        throw new PointerDriveError('云盘没有返回上传会话，请稍后重试', 502, {code: 'BAD_UPLOAD_SESSION'});
    }
    const targetUri = String(session.uri || uri);
    if (Array.isArray(session.upload_urls) && session.upload_urls.length > 0) {
        // 对象存储直传（签名直连第三方）无法经本机网关完成，明确告知而不是假装上传成功
        await cancelUploadSession(uploadSessionId, targetUri);
        throw new PointerDriveError(
            '当前云盘的存储策略不支持在编辑器内上传，请联系云盘管理员',
            400,
            {code: 'UPLOAD_NOT_SUPPORTED'}
        );
    }

    const chunks = planChunks(size, session.chunk_size);
    const progressState = {done: 0, last: 0};
    const report = ratio => {
        if (typeof onProgress !== 'function') return;
        const value = Math.max(0, Math.min(1, ratio));
        if (value <= progressState.last) return;
        progressState.last = value;
        onProgress(value);
    };
    const makeChunkProgress = chunkSize => (loaded, total) => {
        const inChunk = total > 0 ? Math.min(loaded, total) / total : 0;
        const uploaded = progressState.done + (inChunk * chunkSize);
        const ratio = size > 0 ? uploaded / size : 0.5;
        report(Math.min(ratio, 0.995));
    };

    try {
        for (let i = 0; i < chunks.length; i += 1) {
            if (signal && signal.aborted) throw abortedError();
            const chunk = chunks[i];
            const chunkSize = chunk.end - chunk.start;
            const blob = chunk.start === 0 && chunk.end >= size ? file : file.slice(chunk.start, chunk.end);
            // eslint-disable-next-line no-await-in-loop
            const reply = await pdriveGatewayUploadChunk(sessionId, uploadSessionId, chunk.index, blob, {
                signal,
                onProgress: makeChunkProgress(chunkSize)
            });
            const code = reply && typeof reply.code === 'number' ? reply.code : 0;
            if (code !== 0) {
                const message = ERROR_TEXT_BY_CODE[code] || (reply && reply.msg) || `上传失败（${code}）`;
                throw new PointerDriveError(String(message), statusOfCode(code), reply);
            }
            progressState.done += chunkSize;
            if (size > 0) report(Math.min(progressState.done / size, 0.995));
        }
    } catch (error) {
        await cancelUploadSession(uploadSessionId, targetUri);
        if (error && error.name === 'AbortError') throw abortedError();
        if (error instanceof PointerDriveError) throw error;
        throw new PointerDriveError(
            (error && error.message) || '上传失败，请稍后重试',
            (error && error.status) || 0,
            (error && error.payload) || null
        );
    }
    report(1);
    return targetUri;
};

/**
 * 上传一个新文件到云盘根目录。
 * 同名文件不覆盖：自动改名为「名称 (1).扩展名」，与窗口「同名文件将作为新文件保存」的提示一致。
 * @param {File} file 浏览器 File
 * @param {Function} [onProgress] 进度回调 (0~1)
 * @param {AbortSignal} [signal] 取消信号
 * @returns {Promise<object>} 归一化后的新文件对象（id 为文件 URI）
 */
export const uploadDriveFile = async (file, onProgress, signal) => {
    if (!file) throw new PointerDriveError('没有选择要上传的文件', 400, {code: 'INVALID_INPUT'});
    const size = Number(file.size) || 0;
    const policy = await ensureStoragePolicy();
    const originalName = sanitizeDriveName(file.name);
    let name = uniqueDriveName(originalName, knownRootNames);
    assertUploadAllowed(policy, name, size);
    const mime = guessDriveMime(name) || String(file.type || '') || 'application/octet-stream';

    let savedUri;
    try {
        savedUri = await uploadToDrive({
            uri: uriOfRootName(name),
            file,
            mime,
            policy,
            onProgress,
            signal
        });
    } catch (error) {
        const isConflict = error instanceof PointerDriveError && error.code === 40004;
        const isAborted = Boolean(error && error.name === 'AbortError');
        if (!isConflict || isAborted) throw error;
        // 本地缓存的名称不全（根目录文件超过一页）→ 拉全量名称后改名重试一次
        const names = await fetchAllRootNames();
        const renamed = uniqueDriveName(originalName, names);
        if (renamed === name) throw error;
        name = renamed;
        assertUploadAllowed(policy, name, size);
        savedUri = await uploadToDrive({
            uri: uriOfRootName(name),
            file,
            mime,
            policy,
            onProgress,
            signal
        });
    }
    if (knownRootNames) knownRootNames.add(name);
    const now = new Date().toISOString();
    return normalizeFile({path: savedUri, name, size, mime, created_at: now, updated_at: now});
};

/**
 * 覆盖上传：给已有文件追加一个新版本（新内容成为主版本，文件 URI / id 保持不变）。
 * @param {string} id 目标文件 URI
 * @param {File} file 新内容
 * @param {Function} [onProgress] 进度回调 (0~1)
 * @param {AbortSignal} [signal] 取消信号
 * @returns {Promise<object>} 归一化后的文件对象
 */
export const replaceDriveFile = async (id, file, onProgress, signal) => {
    const uri = String(id || '');
    if (!uri) throw new PointerDriveError('缺少要覆盖的目标文件', 400, {code: 'INVALID_INPUT'});
    if (!file) throw new PointerDriveError('没有选择要上传的文件', 400, {code: 'INVALID_INPUT'});
    const size = Number(file.size) || 0;
    const name = nameFromUri(uri);
    const policy = await ensureStoragePolicy();
    assertUploadAllowed(policy, name, size);
    const mime = guessDriveMime(name) || String(file.type || '') || 'application/octet-stream';
    const savedUri = await uploadToDrive({
        uri,
        file,
        mime,
        policy,
        entityType: 'version',
        onProgress,
        signal
    });
    const now = new Date().toISOString();
    return normalizeFile({path: savedUri || uri, name, size, mime, created_at: now, updated_at: now});
};

/* ---------------- 分享 ---------------- */

/**
 * 给云盘文件生成一条 30 天有效的公开分享链接（已有分享会被更新/复用）。
 * @param {string} id 文件 URI
 * @returns {Promise<{token:string, url:string}>} token 为分享 id，url 为可打开的短链
 */
export const createDriveShare = async id => {
    const uri = String(id || '');
    if (!uri) throw new PointerDriveError('缺少要分享的文件标识', 400, {code: 'INVALID_INPUT'});
    const data = await request('/share', {
        method: 'PUT',
        body: {
            uri,
            is_private: false,
            downloads: 0,
            expire: SHARE_TTL_SECONDS,
            share_view: false,
            show_readme: false
        }
    });
    const raw = typeof data === 'string' ? data : (data && (data.url || data.link)) || '';
    const url = absolutizeDriveUrl(raw);
    const match = /\/s\/([^/?#]+)/.exec(url);
    const token = match ? match[1] : '';
    return {token, url};
};

/**
 * 收回分享链接（分享已不存在时视为已收回）。
 * @param {string} token 分享 id（createDriveShare 返回的 token）
 * @returns {Promise<void>} 无返回值
 */
export const revokeDriveShare = async token => {
    const shareId = String(token || '');
    if (!shareId) return;
    try {
        await request(`/share/${encodeURIComponent(shareId)}`, {method: 'DELETE'});
    } catch (error) {
        if (error && (error.status === 404 || error.code === 404 || error.code === 40058)) return;
        throw error;
    }
};

/* ---------------- 下载 / 预览 ---------------- */

/**
 * 换取带签名的临时下载 / 预览地址（由云盘内容路由直接提供，页面里可直接 fetch 或用作 <img src>）。
 * @param {string} id 文件 URI
 * @param {boolean} [inline=false] true 为内联预览（图片、3D 模型），false 为附件下载
 * @returns {Promise<string>} 带签名的绝对地址
 */
export const fetchDriveDownloadUrl = async (id, inline = false) => {
    const uri = String(id || '');
    if (!uri) throw new PointerDriveError('缺少要下载的文件标识', 400, {code: 'INVALID_INPUT'});
    const data = await request('/file/url', {
        method: 'POST',
        body: {uris: [uri], download: !inline, skip_error: false}
    });
    const urls = (data && data.urls) || [];
    const first = urls[0];
    const raw = typeof first === 'string' ? first : (first && first.url);
    const url = absolutizeDriveUrl(raw);
    if (!url) throw new PointerDriveError('服务器没有返回下载地址', 502, {code: 'NO_DOWNLOAD_URL'});
    return url;
};

export const driveWebUrl = () => POINTERDRIVE_PORTAL;
