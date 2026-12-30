// 公共工具与常量：音乐播放器各组件/ reducer 共享，避免魔数与重复逻辑。

// 特殊来源 id：'builtin' = 内置曲库；'favorites' = 我的歌单（收藏列表）
export const SOURCE_BUILTIN = 'builtin';
export const SOURCE_FAVORITES = 'favorites';
// 主页视图（非真实歌单来源，仅用于侧栏选中态与右侧视图切换）
export const SOURCE_HOME = 'home';

// 网络歌单来源 id 前缀：'net-<网易云歌单 id>'。
// 仅表示「当前登录账号在网易云上的歌单」的会话期镜像：不写入 meta、不进 customSources，
// 因此不可重命名 / 删除 / 改头图，曲目也不参与本地收藏去重之外的持久化。
export const SOURCE_NET_PREFIX = 'net-';
export const buildNetSourceId = playlistId => `${SOURCE_NET_PREFIX}${playlistId}`;
export const isNetSourceId = id =>
    typeof id === 'string' && id.indexOf(SOURCE_NET_PREFIX) === 0;
export const netPlaylistIdOf = id =>
    (isNetSourceId(id) ? id.slice(SOURCE_NET_PREFIX.length) : '');

// 播放模式：manual=顺序播放（播完停止）、auto=列表循环、loop=单曲循环
export const PLAY_MODE = {
    MANUAL: 'manual',
    AUTO: 'auto',
    LOOP: 'loop'
};

// 曲目可排序字段白名单（与 track-list.jsx 表头列 key 一一对应）
export const SORT_KEYS = ['title', 'artist', 'album', 'seconds'];

// 收藏唯一键：title|artist|file（仅基于歌曲本身，与来源无关）。
// 同一首歌无论在哪个歌单（内置曲库/自定义/我的歌单）看到都判定为同一收藏；
// sourceId 仅作展示与追溯（favorites 记录里保留），不参与去重与状态判定。
export const buildFavoriteKey = (track) =>
    `${track.title}|${track.artist}|${track.file}`;

// 秒数格式化为 mm:ss（非法/负数统一归零）
export const fmtTime = function (sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};
