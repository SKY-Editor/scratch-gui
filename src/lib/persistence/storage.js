/**
 * 兼容层：Bilup 的 lib/git 通过 `../persistence/storage` 取全局 storage 单例。
 * SKYEditor 的等价单例是 `src/lib/storage.js`，这里直接转发，避免复制一份
 * 会与主 storage 分叉的第二实例（分叉会导致内置素材缓存/资源加载不一致）。
 */
import storage from '../storage';

export default storage;
