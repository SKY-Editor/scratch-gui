// SKYEditor：背包数据共享仓库
// 底部背包栏（containers/backpack.jsx）与文件管理器「背包」分类共用同一份数据，
// 无论在哪一边新增 / 重命名 / 删除 / 刷新，另一边都会实时同步。
import {
    getBackpackContents,
    saveBackpackObject,
    deleteBackpackObject,
    updateBackpackObject,
    LOCAL_API
} from '../backpack-api';

const ITEMS_PER_PAGE = 20;
const MAX_LOAD_PAGES = 100;

let config = {
    host: LOCAL_API,
    token: null,
    username: null
};

let state = {
    contents: [],
    loading: false,
    loaded: false,
    error: false,
    moreToLoad: false,
    itemsPerPage: ITEMS_PER_PAGE
};

let requestSeq = 0;
const listeners = new Set();

const emit = () => {
    listeners.forEach(listener => {
        try {
            listener(state);
        } catch (e) {
            // 单个订阅者异常不能影响其它视图同步
        }
    });
};

const setState = partial => {
    state = Object.assign({}, state, partial);
    emit();
};

const estimateBase64Size = body => {
    if (!body || typeof body !== 'string') return undefined;
    const trimmed = body.trim();
    if (!trimmed) return 0;
    // 只对纯粹的 base64 内容估算；URL / 相对路径等未知大小不伪造
    if (!/^[A-Za-z0-9+/=\s]+$/.test(trimmed)) return undefined;
    const compact = trimmed.replace(/\s+/g, '');
    if (compact.length < 4 || compact.length % 4 !== 0) return undefined;
    const padding = compact.endsWith('==') ? 2 : (compact.endsWith('=') ? 1 : 0);
    return Math.max(0, Math.floor((compact.length * 3) / 4) - padding);
};

export const normalizeBackpackItem = item => {
    if (!item || typeof item !== 'object') return item;
    if (typeof item.size === 'number' && isFinite(item.size) && item.size >= 0) return item;
    const bodyData = item.bodyData;
    let size;
    if (bodyData && typeof bodyData.byteLength === 'number') {
        size = bodyData.byteLength;
    } else {
        size = estimateBase64Size(item.body);
    }
    if (typeof size === 'number') {
        return Object.assign({}, item, {size});
    }
    return item;
};

export const configureBackpack = next => {
    if (!next) return;
    const host = next.host !== undefined ? next.host : config.host;
    const token = next.token !== undefined ? next.token : config.token;
    const username = next.username !== undefined ? next.username : config.username;
    if (host === config.host && token === config.token && username === config.username) return;
    config = {host, token, username};
    // 连接目标变了，下次读取重新拉取
    requestSeq += 1;
    setState({loaded: false, contents: [], moreToLoad: false, error: false, loading: false});
};

export const getBackpackState = () => state;

export const subscribeBackpack = listener => {
    if (typeof listener !== 'function') return () => {};
    listeners.add(listener);
    return () => listeners.delete(listener);
};

const canLoad = () => Boolean((config.token && config.username) || config.host === LOCAL_API);

export const loadBackpackContents = ({reset = true, loadAll = true} = {}) => {
    if (!canLoad()) return Promise.resolve(state.contents);
    const seq = ++requestSeq;
    const limit = state.itemsPerPage || ITEMS_PER_PAGE;
    const collected = reset ? [] : state.contents.slice();

    setState({
        loading: true,
        error: false,
        moreToLoad: false,
        ...(reset ? {contents: []} : {})
    });

    const fetchPage = offset => getBackpackContents({
        host: config.host,
        token: config.token,
        username: config.username,
        offset,
        limit
    }).then(batch => {
        if (seq !== requestSeq) return state.contents;
        const list = Array.isArray(batch) ? batch : [];
        list.forEach(item => collected.push(normalizeBackpackItem(item)));
        const more = list.length === limit;
        const pages = limit > 0 ? Math.ceil(collected.length / limit) : 0;
        if (loadAll && more && pages < MAX_LOAD_PAGES) {
            return fetchPage(offset + list.length);
        }
        setState({
            contents: collected,
            moreToLoad: more,
            loading: false,
            loaded: true,
            error: false
        });
        return collected;
    }).catch(error => {
        if (seq !== requestSeq) return state.contents;
        const message = error && error.message ? error.message : `${error}`;
        setState({
            loading: false,
            loaded: false,
            error: message
        });
        return state.contents;
    });

    return fetchPage(reset ? 0 : collected.length);
};

export const ensureBackpackLoaded = ({loadAll = true} = {}) => {
    if (state.loading) return Promise.resolve(state.contents);
    if (state.loaded && !state.moreToLoad) return Promise.resolve(state.contents);
    if (state.loaded && state.moreToLoad) {
        return loadBackpackContents({reset: false, loadAll});
    }
    return loadBackpackContents({reset: true, loadAll});
};

export const refreshBackpack = () => loadBackpackContents({reset: true, loadAll: true});

export const loadMoreBackpack = () => {
    if (state.loading) return Promise.resolve(state.contents);
    if (!state.moreToLoad) return Promise.resolve(state.contents);
    return loadBackpackContents({reset: false, loadAll: true});
};

export const saveBackpackPayload = payload => {
    if (!payload) return Promise.resolve(null);
    setState({loading: true, error: false});
    return saveBackpackObject({
        host: config.host,
        token: config.token,
        username: config.username,
        ...payload
    }).then(rawItem => {
        const item = normalizeBackpackItem(rawItem);
        const existingIds = new Set(state.contents.map(o => String(o.id)));
        setState({
            loading: false,
            error: false,
            loaded: true,
            contents: existingIds.has(String(item.id)) ? state.contents : [item].concat(state.contents)
        });
        return item;
    }).catch(error => {
        const message = error && error.message ? error.message : `${error}`;
        setState({loading: false, error: message});
        return null;
    });
};

export const deleteBackpackItem = id => {
    setState({loading: true, error: false});
    return deleteBackpackObject({
        host: config.host,
        token: config.token,
        username: config.username,
        id
    }).then(() => {
        setState({
            loading: false,
            error: false,
            contents: state.contents.filter(o => String(o.id) !== String(id))
        });
        return true;
    }).catch(error => {
        const message = error && error.message ? error.message : `${error}`;
        setState({loading: false, error: message});
        return false;
    });
};

export const renameBackpackItem = (id, name) => {
    const trimmed = typeof name === 'string' ? name.trim() : '';
    if (!trimmed) return Promise.resolve(false);
    setState({loading: true, error: false});
    return updateBackpackObject({
        host: config.host,
        token: config.token,
        username: config.username,
        id,
        name: trimmed
    }).then(rawItem => {
        setState({
            loading: false,
            error: false,
            contents: state.contents.map(item => (
                String(item.id) === String(id) ?
                    normalizeBackpackItem(Object.assign({}, item, rawItem || {}, {name: trimmed})) :
                    item
            ))
        });
        return true;
    }).catch(error => {
        const message = error && error.message ? error.message : `${error}`;
        setState({loading: false, error: message});
        return false;
    });
};

export const addBackpackItems = items => {
    if (!Array.isArray(items) || items.length === 0) return;
    const existingIds = new Set(state.contents.map(item => String(item.id)));
    const freshItems = items
        .filter(item => item && item.id !== undefined && !existingIds.has(String(item.id)))
        .map(normalizeBackpackItem)
        .sort((a, b) => Number(b.id) - Number(a.id));
    if (!freshItems.length) return;
    setState({contents: [...freshItems, ...state.contents], loaded: true});
};

const dispatchBackpackEvent = (name, detail) => {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(new CustomEvent(name, {detail}));
};

export const requestBackpackRename = id => {
    dispatchBackpackEvent('sky-backpack-request-rename', {id});
};

export const requestBackpackDelete = id => {
    dispatchBackpackEvent('sky-backpack-request-delete', {id});
};