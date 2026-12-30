/**
 * 兼容转发层
 * ---------------------------------------------------------------------------
 * Bilup 侧的调用方（lib/git/browser-git.js、workspace/adapter.js 等）按
 * `lib/api/restore-points.js` 这个路径引用还原点 API，而 SKYEditor 自己的
 * 调用方（tw-restore-point-modal、tw-restore-point-manager）用的是
 * `lib/tw-restore-point-api.js`。
 *
 * 两边其实共用同一个 IndexedDB（TW_RestorePoints v2）与同一份实现，
 * 这里只做默认导出转发，绝不复制第二份实现——否则会出现两个模块各自
 * 缓存状态、互相看不见对方写入的还原点。
 */
export {default} from '../tw-restore-point-api.js';
