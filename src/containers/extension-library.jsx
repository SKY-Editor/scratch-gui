import bindAll from 'lodash.bindall';
import PropTypes from 'prop-types';
import React from 'react';
import VM from 'scratch-vm';
import {connect} from 'react-redux';
import {defineMessages, injectIntl, intlShape} from 'react-intl';
import log from '../lib/log';

import extensionLibraryContent, {
    galleryError,
    galleryLoading,
    galleryMore
} from '../lib/libraries/extensions/index.jsx';
import skyFallbackExtensions from '../lib/libraries/extensions/sky-aggregated.js';
// SKY Editor：用户自定义扩展库源（添加/删除 + 自动探测清单地址）
import {
    addCustomSource,
    CUSTOM_SOURCE_TAG,
    fetchCustomSourceExtensions,
    readCustomSources,
    removeCustomSource
} from '../lib/libraries/extensions/custom-sources.js';
import extensionTags from '../lib/libraries/tw-extension-tags';

import LibraryComponent from '../components/library/library.jsx';
import extensionIcon from '../components/action-menu/icon--sprite.svg';

const messages = defineMessages({
    extensionTitle: {
        defaultMessage: 'Choose an Extension',
        description: 'Heading for the extension library',
        id: 'gui.extensionLibrary.chooseAnExtension'
    }
});

const toLibraryItem = extension => {
    if (typeof extension === 'object') {
        return ({
            rawURL: extension.iconURL || extensionIcon,
            ...extension
        });
    }
    return extension;
};

const translateGalleryItem = (extension, locale) => ({
    ...extension,
    name: extension.nameTranslations[locale] || extension.name,
    description: extension.descriptionTranslations[locale] || extension.description
});

// SKY Editor：删除（卸载）已安装扩展。
// scratch-vm 原版没有公开卸载 API，优先调用运行期补丁提供的 removeExtension；
// 没有该能力时按 runtime 内部结构安全降级：
// ① 从 runtime._blockInfo 移除该扩展信息并注销其 opcode 原语（普通积木 + 帽子积木）；
// ② 从 extensionManager._loadedExtensions 删除记录（isExtensionLoaded 依据此表）；
// ③ 触发 workspaceUpdate 让积木区重建工具箱，去掉该扩展分类。
// 返回是否成功卸载。
const unloadExtension = (vm, extensionId) => {
    if (!vm || !extensionId) return false;
    const extensionManager = vm.extensionManager;
    const runtime = vm.runtime;
    try {
        if (extensionManager && typeof extensionManager.removeExtension === 'function') {
            extensionManager.removeExtension(extensionId);
            if (typeof vm.emitWorkspaceUpdate === 'function') {
                vm.emitWorkspaceUpdate();
            }
            return true;
        }
        if (!runtime) return false;
        if (Array.isArray(runtime._blockInfo)) {
            const index = runtime._blockInfo.findIndex(info => info && info.id === extensionId);
            if (index !== -1) {
                const info = runtime._blockInfo[index];
                const blocks = Array.isArray(info.blocks) ? info.blocks : [];
                blocks.forEach(block => {
                    const opcode = block && block.info && block.info.opcode;
                    if (!opcode) return;
                    if (runtime._primitives) delete runtime._primitives[opcode];
                    if (runtime._hats) delete runtime._hats[opcode];
                });
                runtime._blockInfo.splice(index, 1);
            }
        }
        if (extensionManager && extensionManager._loadedExtensions &&
            typeof extensionManager._loadedExtensions.forEach === 'function') {
            // 键名在不同加载路径下可能是 extensionId，也可能是加载 URL，因此按「键或记录 id」双条件匹配删除
            const staleKeys = [];
            extensionManager._loadedExtensions.forEach((value, key) => {
                if (key === extensionId || (value && value.id === extensionId)) {
                    staleKeys.push(key);
                }
            });
            staleKeys.forEach(key => extensionManager._loadedExtensions.delete(key));
            if (staleKeys.length === 0) extensionManager._loadedExtensions.delete(extensionId);
        }
        if (extensionManager && extensionManager._loadedExtensionsById &&
            typeof extensionManager._loadedExtensionsById.delete === 'function') {
            extensionManager._loadedExtensionsById.delete(extensionId);
        }
        if (typeof vm.emitWorkspaceUpdate === 'function') {
            vm.emitWorkspaceUpdate();
        }
        return true;
    } catch (error) {
        log.error(error);
        return false;
    }
};

// SKY Editor 扩展库聚合数据源（对齐 02Engine 已验证实现，字段与 TW extensions-v0.json 一致）
// 各源均可独立失败：单源异常不影响其余来源，全部失败时走 sky-aggregated.js 离线兜底。
const SOURCE_02ENGINE = {
    url: 'https://extensions.02engine.02studio.xyz/extensions.json',
    map: data => data.extensions.map(extension => ({
        name: extension.name,
        nameTranslations: extension.nameTranslations || {},
        description: extension.description,
        descriptionTranslations: extension.descriptionTranslations || {},
        extensionId: extension.id,
        extensionURL: `https://extensions.02engine.02studio.xyz/extension/${extension.slug}.js`,
        iconURL: `https://extensions.02engine.02studio.xyz/image/${extension.image || 'images/unknown.svg'}`,
        tags: ['ztengine'],
        credits: [
            ...(extension.original || []),
            ...(extension.by || [])
        ].map(credit => {
            if (credit.link) {
                return (
                    <a
                        href={credit.link}
                        target="_blank"
                        rel="noreferrer"
                        key={credit.name}
                    >
                        {credit.name}
                    </a>
                );
            }
            return credit.name;
        }),
        docsURI: null,
        samples: extension.samples ? extension.samples.map(sample => ({
            href: `${process.env.ROOT}editor?project_url=https://extensions.02engine.02studio.xyz/samples/${encodeURIComponent(sample)}.sb3`,
            text: sample
        })) : null,
        incompatibleWithScratch: !extension.scratchCompatible,
        featured: false
    }))
};

// SKY Editor：PointerEditor 扩展库为内置来源（与 TurboWarp/02Engine 同级，归入「常规」分类），
// 其站点是扩展库网页，需借助 fetchCustomSourceExtensions 的探测逻辑定位真正的 JSON 清单。
const SOURCE_PEDITOR = {
    id: 'peditor',
    name: 'PointerEditor',
    url: 'https://peditor.ctspace.xyz/extensions',
    tag: 'peditor'
};

const SOURCE_TW = {
    url: 'https://extensions.turbowarp.org/generated-metadata/extensions-v0.json',
    map: data => data.extensions.map(extension => ({
        name: extension.name,
        nameTranslations: extension.nameTranslations || {},
        description: extension.description,
        descriptionTranslations: extension.descriptionTranslations || {},
        extensionId: extension.id,
        extensionURL: `https://extensions.turbowarp.org/${extension.slug}.js`,
        iconURL: `https://extensions.turbowarp.org/${extension.image || 'images/unknown.svg'}`,
        tags: ['tw'],
        credits: [
            ...(extension.original || []),
            ...(extension.by || [])
        ].map(credit => {
            if (credit.link) {
                return (
                    <a
                        href={credit.link}
                        target="_blank"
                        rel="noreferrer"
                        key={credit.name}
                    >
                        {credit.name}
                    </a>
                );
            }
            return credit.name;
        }),
        docsURI: extension.docs ? `https://extensions.turbowarp.org/${extension.slug}` : null,
        samples: extension.samples ? extension.samples.map(sample => ({
            href: `${process.env.ROOT}editor?project_url=https://extensions.turbowarp.org/samples/${encodeURIComponent(sample)}.sb3`,
            text: sample
        })) : null,
        incompatibleWithScratch: !extension.scratchCompatible,
        featured: false
    }))
};

// ─── 创客次元（forum.ctspace.xyz）扩展广场 ──────────────────────────────
// 开放 API：GET /api/extensions 返回 {items:[{id,title,summary,category,author,...}]}，
// 源码可取 https://<base>/api/extensions/<id>/raw.js（Content-Type: application/javascript，
// Access-Control-Allow-Origin: *），因此可以直接交给 vm.extensionManager.loadExtensionURL。
// 该站没有扩展封面图，iconURL 留空由库内统一兜底图顶替。
//
// 注意列表接口本身**不带** Access-Control-Allow-Origin：浏览器直连会在读 body 时
// 抛 "Failed to fetch"（Network 面板仍显示 200，很容易误判）。所以列表优先走同源
// `/api` 代理（webpack devServer.proxy），代理不可用时再退回绝对地址。
export const CTSPACE_BASE = 'https://forum.ctspace.xyz';
const CTSPACE_LIST_PATH = '/extensions?sort=score&page=1&pageSize=100';
/** 同源代理地址（loadExtensionURL 要求绝对地址，所以补 origin） */
const ctspaceRawUrl = id => (
    typeof window !== 'undefined' && window.location ?
        `${window.location.origin}/api/extensions/${id}/raw.js` :
        `/api/extensions/${id}/raw.js`
);
const mapCtspaceExtensions = data => (data.items || []).map(extension => ({
    name: extension.title,
    nameTranslations: {},
    description: extension.summary || '',
    descriptionTranslations: {},
    extensionId: `ctspace-${extension.id}`,
    // 源码也走同源代理：浏览器带 Origin 直连 forum.ctspace.xyz 会一直挂住不返回，
    // 代理下 1s 内就拿到（站点对跨源请求的响应不稳定）。
    // 注意 vm.extensionManager.loadExtensionURL 只接受绝对地址，这里补 origin。
    extensionURL: ctspaceRawUrl(extension.id),
    // 打包环境没有 devServer 代理时兜底
    fallbackURL: `${CTSPACE_BASE}/api/extensions/${extension.id}/raw.js`,
    iconURL: null,
    tags: ['ctspace'],
    credits: [
        (extension.author && (extension.author.nickname || extension.author.username)) || '创客次元'
    ],
    docsURI: null,
    samples: null,
    incompatibleWithScratch: false,
    featured: false
}));

const SOURCE_CTSPACE = {
    // 先走同源代理，打包环境下代理不存在时退回绝对地址
    url: `/api${CTSPACE_LIST_PATH}`,
    fallbackUrls: [`${CTSPACE_BASE}/api${CTSPACE_LIST_PATH}`],
    map: mapCtspaceExtensions
};

const SOURCE_SHARKPOOL = {
    url: 'https://sharkpoolextensions.02studio.xyz/Gallery%20Files/Extension-Keys.json',
    map: data => Object.entries(data.extensions).map(([slug, extension]) => ({
        name: slug,
        nameTranslations: {},
        description: extension.desc,
        descriptionTranslations: {},
        extensionId: slug,
        extensionURL: `https://sharkpoolextensions.02studio.xyz/extension-code/${extension.url}`,
        iconURL: `https://sharkpoolextensions.02studio.xyz/extension-thumbs/${extension.banner || 'images/unknown.svg'}`,
        tags: [...(extension.tags || []), 'sp'],
        credits: (extension.creator || '')
            .split(',')
            .map(creator => creator.trim())
            .filter(Boolean),
        docsURI: null,
        samples: null,
        incompatibleWithScratch: false,
        featured: false
    }))
};

// ─── rw-extensions.pages.dev 统一聚合索引（RemixWarp 扩展库）────────────────────
// 该站把各家编辑器扩展统一为标准 TW 画廊格式（extensionId/extensionURL/iconURL/tags/credits 等），
// 并附带 pages.dev 镜像 URL，覆盖 AstraEditor/Bilup/CY ScrExt Hub/Mistium/PenguinMod/Yesshape，
// 另含 RemixWarp 自有扩展。统一格式可直接消费，避免每家手写字段映射。
// rw 不覆盖的来源（TurboWarp 全量 / SharkPool / 02Engine 全量）仍走上方原站 SOURCE_*。
const RW_INDEX_URL = 'https://rw-extensions.pages.dev';
const RW_TAG_MAP = {
    'astraeditor': 'astra',
    'penguinmod': 'pm',
    'mistium': 'mist',
    'cy-scr-ext-hub': 'cy',
    'bilup': 'bilup',
    'yesshape': 'yesshape',
    'remixwarp': 'remixwarp'
};
const mapRwEntry = extension => {
    const sourceTag = (extension.tags || [])[0];
    return {
        name: extension.name,
        nameTranslations: extension.nameTranslations || {},
        description: extension.description || '',
        descriptionTranslations: extension.descriptionTranslations || {},
        extensionId: extension.extensionId,
        extensionURL: extension.extensionURL,
        iconURL: extension.iconURL || 'https://extensions.turbowarp.org/images/unknown.svg',
        tags: [RW_TAG_MAP[sourceTag] || sourceTag || 'tw'],
        credits: (extension.credits || []).map(credit => {
            if (credit && typeof credit === 'object') {
                if (credit.link) {
                    return (
                        <a
                            href={credit.link}
                            target="_blank"
                            rel="noreferrer"
                            key={credit.name}
                        >
                            {credit.name}
                        </a>
                    );
                }
                return credit.name;
            }
            return credit;
        }),
        docsURI: extension.docsURI || null,
        samples: extension.samples || null,
        incompatibleWithScratch: Boolean(extension.incompatibleWithScratch),
        featured: false
    };
};

// rw 统一索引子源：AstraEditor / Bilup / CY ScrExt Hub / Mistium / PenguinMod / Yesshape
const RW_SOURCES = [
    {key: 'astra', path: '/astraeditor/extensions-index.json'},
    {key: 'bilup', path: '/bilup/extensions-index.json'},
    {key: 'cy', path: '/cy-scr-ext-hub/extensions-index.json'},
    {key: 'mist', path: '/mistium/extensions-index.json'},
    {key: 'pm', path: '/penguinmod/extensions-index.json'},
    {key: 'yesshape', path: '/yesshape/extensions-index.json'}
].map(source => ({
    url: `${RW_INDEX_URL}${source.path}`,
    map: data => data.extensions.map(mapRwEntry)
}));

// RemixWarp 自有扩展：rw 根索引中 tag=remixwarp 的条目
const SOURCE_REMIXWARP = {
    url: `${RW_INDEX_URL}/extensions-index.json`,
    map: data => data.extensions
        .filter(extension => (extension.tags || []).includes('remixwarp'))
        .map(mapRwEntry)
};

let cachedGallery = null;

// customSources：用户在「自定义扩展库」中添加的源；任一源失败只少一个分组，不影响内置源。
const fetchLibrary = async (customSources = []) => {
    const safeFetch = async (source, defaultData = []) => {
        // fallbackUrls：同源代理优先、绝对地址兜底（或反之），任一如失败再试下一个
        const urls = [source.url, ...(source.fallbackUrls || [])];
        for (const url of urls) {
            try {
                const res = await fetch(url);
                if (!res.ok) {
                    throw new Error(`HTTP status ${res.status}`);
                }
                const data = source.raw ? await res.text() : await res.json();
                return source.map(data);
            } catch (error) {
                log.error(error);
            }
        }
        return defaultData;
    };

    const safeFetchCustom = async source => {
        try {
            return await fetchCustomSourceExtensions(source);
        } catch (error) {
            log.error(error);
            return [];
        }
    };

    const results = await Promise.allSettled([
        safeFetch(SOURCE_02ENGINE),
        safeFetch(SOURCE_TW),
        safeFetch(SOURCE_SHARKPOOL),
        // 创客次元的列表接口经代理转发要 15–30s（755KB），不能放进这批一起等：
        // 否则一个慢源会把整个扩展库拖住，切到「创客次元」分类时一片空白。
        // 它由 fetchCtspaceGallery 单独拉，返回后再追加进列表。
        safeFetchCustom(SOURCE_PEDITOR),
        ...RW_SOURCES.map(source => safeFetch(source)),
        safeFetch(SOURCE_REMIXWARP),
        ...customSources.map(source => safeFetchCustom(source))
    ]);

    const merged = results
        .filter(result => result.status === 'fulfilled')
        .flatMap(result => result.value);

    if (merged.length === 0) {
        throw new Error('All extension sources unavailable');
    }
    return merged;
};

/**
 * 创客次元扩展列表（慢源，单独拉）。
 * 走同源 /api 代理拿数据；代理不可用时退回绝对地址（站点对本地源不返回 ACAO，
 * 直连通常在读 body 时失败，所以顺序不能反）。结果缓存，避免每次开窗口等 20s。
 */
let ctspaceGallery = null;
let ctspacePending = null;
const CTSPACE_TIMEOUT = 75000;
// 慢源结果落 localStorage：第二次打开扩展库直接出卡片，不必再等 20–40s
const CTSPACE_CACHE_KEY = 'skyeditor:ctspace:extensions';
const CTSPACE_CACHE_TTL = 6 * 60 * 60 * 1000;
const readCtspaceCache = () => {
    try {
        const raw = window.localStorage.getItem(CTSPACE_CACHE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || !Array.isArray(parsed.items) || !parsed.items.length) return null;
        if (Date.now() - (parsed.t || 0) > CTSPACE_CACHE_TTL) return null;
        return parsed.items;
    } catch (error) {
        return null;
    }
};
const writeCtspaceCache = items => {
    try {
        window.localStorage.setItem(CTSPACE_CACHE_KEY, JSON.stringify({
            t: Date.now(),
            items
        }));
    } catch (error) {
        // 配额超了就算了，不影响功能
    }
};
try {
    ctspaceGallery = readCtspaceCache();
} catch (error) {
    ctspaceGallery = null;
}
const fetchCtspaceGallery = () => {
    if (ctspaceGallery) return Promise.resolve(ctspaceGallery);
    if (ctspacePending) return ctspacePending;
    const load = async () => {
        const urls = [SOURCE_CTSPACE.url, ...(SOURCE_CTSPACE.fallbackUrls || [])];
        for (const url of urls) {
            const controller = typeof AbortController === 'function' ? new AbortController() : null;
            const timer = controller ? setTimeout(() => controller.abort(), CTSPACE_TIMEOUT) : null;
            try {
                /* eslint-disable no-await-in-loop */
                const res = await fetch(url, controller ? {signal: controller.signal} : undefined);
                if (!res.ok) throw new Error(`HTTP status ${res.status}`);
                const data = await res.json();
                const items = SOURCE_CTSPACE.map(data) || [];
                ctspaceGallery = items;
                writeCtspaceCache(items);
                return items;
            } catch (error) {
                log.error(error);
            } finally {
                if (timer) clearTimeout(timer);
            }
        }
        return [];
    };
    ctspacePending = load().then(items => {
        ctspacePending = null;
        return items;
    });
    return ctspacePending;
};

// SKY Editor：Gandi3 官方扩展库（远程 webpack 扩展服务，由 VM 的 Gandi 接入模块解析）。
// 入口脚本约 1MB 且需要执行后再枚举注册表，和创客次元一样单独拉取、拿到后追加进主列表。
let gandiGallery = null;
let gandiPending = null;
const fetchGandiGallery = vm => {
    if (gandiGallery) return Promise.resolve(gandiGallery);
    if (gandiPending) return gandiPending;
    const manager = vm && vm.extensionManager;
    if (!manager || typeof manager.getGandiExtensionCatalog !== 'function') {
        return Promise.resolve([]);
    }
    gandiPending = manager.getGandiExtensionCatalog()
        .then(items => {
            const mapped = (items || []).map(item => ({
                ...item,
                tags: ['gandi', ...((item.tags || []).filter(tag => tag !== 'gandi'))],
                sourceTag: 'gandi'
            }));
            gandiGallery = mapped;
            gandiPending = null;
            return mapped;
        })
        .catch(error => {
            gandiPending = null;
            throw error;
        });
    return gandiPending;
};

// 聚合扩展的来源分组（顺序即展示顺序，标题与 tw-extension-tags 的 intlLabel 对应）。
// SKY Editor：各编辑器扩展库按来源分区展示，避免全部内容混在一起。
const SOURCE_GROUP_ORDER = [
    CUSTOM_SOURCE_TAG,
    'tw',
    'skyeditor',
    'ctspace',
    'gandi',
    'peditor',
    'ztengine',
    'astra',
    'pm',
    'mist',
    'sp',
    'bilup',
    'cy',
    'yesshape',
    'remixwarp'
];
const SOURCE_GROUP_LABELS = {
    [CUSTOM_SOURCE_TAG]: '自定义扩展库',
    tw: 'TurboWarp',
    ctspace: '创客次元',
    gandi: 'Gandi',
    peditor: 'PointerEditor',
    ztengine: '02Engine',
    astra: 'AstraEditor',
    pm: 'PenguinMod',
    mist: 'Mist',
    sp: 'SharkPool',
    bilup: 'Bilup',
    cy: 'CY ScrExt Hub',
    yesshape: 'Yesshape',
    remixwarp: 'RemixWarp'
};
const sourceGroupOf = item => {
    // 自定义源条目在抓取时已注入 customSourceId，统一归入「自定义扩展库」分组（组内再按库分小节）
    if (item && item.customSourceId) return CUSTOM_SOURCE_TAG;
    const sourceTag = (item.tags || []).find(tag => SOURCE_GROUP_LABELS[tag]);
    return SOURCE_GROUP_LABELS[sourceTag] ? sourceTag : 'tw';
};

// SKY Editor：扩展来源品牌色映射（卡片右下角来源标签底色）。
// 各来源均使用已确认的品牌色；自定义库单独用紫色区分。
export const SOURCE_COLORS = {
    scratch: '#FF7B26', // Scratch 官方橙
    tw: '#FF4C4C', // TurboWarp
    ctspace: '#3B70E4', // 创客次元（极光论坛）品牌蓝
    gandi: '#4B5563', // Gandi：中性深灰（贴合扩展库整体中性色规范）
    peditor: '#446ce0', // PointerEditor 品牌色
    skyeditor: '#1C86FF', // SKY Editor
    ztengine: '#00BAAD', // 02Engine
    astra: '#0099FF', // AstraEditor
    pm: '#51D3F4', // PenguinMod
    sp: '#00A6FF', // SharkPool
    bilup: '#75C1C4', // Bilup
    remixwarp: '#75C1C4', // RemixWarp 品牌青绿
    mist: '#B862BB', // MistWarp 品牌紫
    cy: '#5960C6', // CY ScrExt Hub 品牌蓝紫
    yesshape: '#267C45', // Yesshape 品牌绿
    [CUSTOM_SOURCE_TAG]: '#8B5CF6' // 用户自定义扩展库
};

// 为扩展数据项注入来源标签（sourceTag），供卡片右下角来源彩色标签使用。
// '---' 分隔符等非对象项原样透传，避免污染库结构。
const withSourceTag = (item, sourceTag) => (
    typeof item === 'object' && item !== null ? {...item, sourceTag} : item
);

class ExtensionLibrary extends React.PureComponent {
    constructor (props) {
        super(props);
        bindAll(this, [
            'handleItemSelect',
            'handleItemUninstall',
            'getInstalledIds',
            'loadGallery',
            'loadCtspaceExtras',
            'loadGandiExtras',
            'handleAddCustomSource',
            'handleRemoveCustomSource'
        ]);
        // SKY Editor：自定义扩展库源（localStorage 持久化，首次使用自动写入预置源）
        const customSources = readCustomSources();
        this.state = {
            gallery: cachedGallery,
            galleryError: null,
            galleryTimedOut: false,
            offline: false,
            customSources,
            gandiResolved: false,
            gandiFailed: false
        };
        this.galleryTimeout = null;
    }
    componentDidMount () {
        if (!this.state.gallery) {
            this.loadGallery(this.state.customSources);
        }
        // 创客次元是慢源，单独拉，拿到后再追加，不阻塞其它来源
        this.loadCtspaceExtras();
        // Gandi 官方扩展服务同样单独拉取，不阻塞其它来源
        this.loadGandiExtras();
    }
    componentWillUnmount () {
        clearTimeout(this.galleryTimeout);
    }
    // SKY Editor：创客次元扩展晚到 → 追加到当前列表（已合并过就跳过）
    loadCtspaceExtras () {
        fetchCtspaceGallery()
            .then(items => {
                this.ctspaceResolved = true;
                if (!items || items.length === 0) {
                    this.forceUpdate();
                    return;
                }
                this.pendingCtspace = items;
                this.setState(prev => {
                    if (!prev.gallery) return null;
                    if (prev.gallery.some(item => item && item.tags && item.tags.includes('ctspace'))) return null;
                    return {gallery: prev.gallery.concat(items)};
                });
            })
            .catch(error => {
                this.ctspaceResolved = true;
                log.error(error);
                this.forceUpdate();
            });
    }
    // SKY Editor：Gandi 扩展库晚到 → 追加到当前列表（已合并过就跳过）
    loadGandiExtras () {
        fetchGandiGallery(this.props.vm)
            .then(items => {
                this.pendingGandi = items;
                this.setState(prev => {
                    if (!prev.gallery) {
                        return {gandiResolved: true, gandiFailed: false};
                    }
                    if (prev.gallery.some(item => item && item.tags && item.tags.includes('gandi'))) {
                        return {gandiResolved: true, gandiFailed: false};
                    }
                    return {
                        gallery: prev.gallery.concat(items),
                        gandiResolved: true,
                        gandiFailed: false
                    };
                });
            })
            .catch(error => {
                log.error(error);
                this.setState({gandiResolved: true, gandiFailed: true});
            });
    }
    // SKY Editor：拉取全部扩展源（内置 + 自定义）。自定义源增删后重跑一次即可，无需刷新页面。
    loadGallery (customSources) {
        clearTimeout(this.galleryTimeout);
        this.galleryTimeout = setTimeout(() => {
            this.setState({
                galleryTimedOut: true
            });
        }, 750);

        fetchLibrary(customSources)
            .then(gallery => {
                // 创客次元 / Gandi 若先到（慢源），这里一起并进主列表
                const extras = [];
                if (this.pendingCtspace && this.pendingCtspace.length) extras.push(...this.pendingCtspace);
                if (this.pendingGandi && this.pendingGandi.length) extras.push(...this.pendingGandi);
                const merged = extras.length ? gallery.concat(extras) : gallery;
                cachedGallery = merged;
                this.setState({
                    gallery: merged,
                    galleryError: null,
                    offline: false
                });
                clearTimeout(this.galleryTimeout);
            })
            .catch(error => {
                log.error(error);
                this.setState({
                    galleryError: error,
                    offline: true
                });
                clearTimeout(this.galleryTimeout);
            });
    }
    // SKY Editor：新增自定义扩展库 → 写入 localStorage 并重新聚合
    handleAddCustomSource (source) {
        const result = addCustomSource(source);
        if (result.ok) {
            this.setState({
                customSources: result.sources,
                gallery: null,
                galleryError: null,
                offline: false,
                galleryTimedOut: false
            });
            this.loadGallery(result.sources);
        }
        return result;
    }
    // SKY Editor：删除自定义扩展库 → 写入 localStorage 并重新聚合
    handleRemoveCustomSource (id) {
        const result = removeCustomSource(id);
        this.setState({
            customSources: result.sources,
            gallery: null,
            galleryError: null,
            offline: false,
            galleryTimedOut: false
        });
        this.loadGallery(result.sources);
        return result;
    }
    handleItemSelect (item) {
        if (item.href) {
            return;
        }

        const extensionId = item.extensionId;

        if (extensionId === 'custom_extension') {
            this.props.onOpenCustomExtensionModal();
            return;
        }

        if (extensionId === 'procedures_enable_return') {
            this.props.onEnableProcedureReturns();
            this.props.onCategorySelected('myBlocks');
            return;
        }

        const url = item.extensionURL ? item.extensionURL : extensionId;
        if (!item.disabled) {
            if (this.props.vm.extensionManager.isExtensionLoaded(extensionId)) {
                this.props.onCategorySelected(extensionId);
            } else {
                // fallbackURL：创客次元源码先走同源代理，失败时再试绝对地址；
                // 每段都加超时，避免某个源一直挂住让卡片「点了没反应」。
                const candidates = [url, item.fallbackURL].filter(Boolean);
                const loadOne = target => Promise.race([
                    this.props.vm.extensionManager.loadExtensionURL(target),
                    new Promise((resolve, reject) => {
                        setTimeout(() => reject(new Error(
                            '扩展加载超时：该扩展源码没有向编辑器注册（可能是作者上传的空壳扩展）'
                        )), 20000);
                    })
                ]);
                const tryLoad = index => loadOne(candidates[index]).catch(error => {
                    if (index + 1 < candidates.length) return tryLoad(index + 1);
                    throw error;
                });
                // 远程扩展的 id 由扩展自己 getInfo().id 决定（创客次元不按 URL 命名），
                // 加载后取「新增的那个 id」来切分类，否则会切到空分类。
                const before = new Set(this.getInstalledIds());
                tryLoad(0)
                    .then(result => {
                        const after = this.getInstalledIds().filter(id => !before.has(id));
                        // Gandi 扩展会返回实际注册进运行时的扩展 ID（大小写/别名可能与卡片 ID 不同）
                        const loadedId = (typeof result === 'string' && result) ?
                            result :
                            (after.length === 1 ? after[0] : null);
                        this.props.onCategorySelected(loadedId || extensionId);
                    })
                    .catch(err => {
                        log.error(err);
                        const reason = err && err.message ? err.message : String(err);
                        // eslint-disable-next-line no-alert
                        alert(`扩展加载失败：${reason}`);
                    });
            }
        }
    }
    // SKY Editor：读取当前已安装（已加载）扩展 id 列表，供卡片按钮显示「安装」/「删除」。
    // 同时收集 Map 的 key 与记录自身的 id，兼容不同加载路径下的键名差异。
    getInstalledIds () {
        const vm = this.props.vm;
        const extensionManager = vm && vm.extensionManager;
        if (!extensionManager || !extensionManager._loadedExtensions) return [];
        const ids = [];
        try {
            extensionManager._loadedExtensions.forEach((value, key) => {
                ids.push(key);
                if (value && typeof value.id === 'string') ids.push(value.id);
            });
            // 创客次元的扩展 id 与库里的 item id 不同名，改按 URL 判定已安装，
            // 否则装完卡片还显示「安装」。
            const gallery = this.state.gallery || [];
            if (typeof extensionManager.isExtensionURLLoaded === 'function') {
                for (const item of gallery) {
                    if (item && item.extensionURL && item.extensionId &&
                        extensionManager.isExtensionURLLoaded(item.extensionURL)) {
                        ids.push(item.extensionId);
                    }
                }
            }
        } catch (error) {
            // ignore
        }
        return ids;
    }
    // SKY Editor：卡片「删除」按钮 → 卸载扩展并回到普通分类（该扩展分类已被移除）
    handleItemUninstall (item) {
        if (!item || !item.extensionId) return;
        const extensionId = item.extensionId;
        // 特殊项（自定义扩展入口 / 返回值积木）不是可卸载的扩展
        if (extensionId === 'custom_extension' || extensionId === 'procedures_enable_return') return;
        const uninstalled = unloadExtension(this.props.vm, extensionId);
        if (!uninstalled) {
            // eslint-disable-next-line no-alert
            alert('删除失败：当前运行环境未提供卸载扩展的接口。');
            return;
        }
        if (this.props.onCategorySelected) {
            this.props.onCategorySelected('motion');
        }
    }
    render () {
        let library = null;
        if (this.state.gallery || this.state.offline || this.state.galleryError || this.state.galleryTimedOut) {
            // SKY Editor：内置扩展统一标注来源 scratch（右下角来源彩色标签用）
            library = extensionLibraryContent.map(item => withSourceTag(toLibraryItem(item), 'scratch'));
            library.push('---');
            if (this.state.offline) {
                // 所有远程扩展源均不可用：改用 SKY 离线兜底清单（真实扩展快照，TW 画廊格式）
                library.push(toLibraryItem(galleryError));
                library.push('---');
                // 离线兜底项按来源分组标签注入 sourceTag
                library.push(...skyFallbackExtensions.map(item => (
                    withSourceTag(toLibraryItem(item), sourceGroupOf(item))
                )));
            } else if (this.state.gallery) {
                library.push(toLibraryItem(galleryMore));
                const locale = this.props.intl.locale;
                // 聚合扩展按来源分组标签注入 sourceTag（sectionTitle/分隔符保持原样）
                const galleryItems = this.state.gallery
                    .filter(i => i.extensionId !== 'faceSensing')
                    .map(i => translateGalleryItem(i, locale))
                    .map(toLibraryItem)
                    .map(item => withSourceTag(item, sourceGroupOf(item)));

                // SKY Editor：聚合扩展按来源分区（每组前插入分组标题，修复内容混在一起的问题）
                const groups = {};
                for (const item of galleryItems) {
                    const group = sourceGroupOf(item);
                    (groups[group] = groups[group] || []).push(item);
                }
                const grouped = [];
                const makeKey = (item, prefix) => (
                    item.key ? item : ({
                        ...item,
                        key: item.extensionId ?
                            `${prefix}-${item.extensionId}` :
                            `${prefix}-${item.rawURL || item.name || 'unknown'}`
                    })
                );
                for (const group of SOURCE_GROUP_ORDER) {
                    if (!groups[group] || groups[group].length === 0) continue;
                    // 自定义扩展库：组内按「库」再分小节，标题用库名，用户添加几个库就出现几个小节
                    if (group === CUSTOM_SOURCE_TAG) {
                        const bySource = new Map();
                        for (const item of groups[group]) {
                            const sourceId = item.customSourceId || CUSTOM_SOURCE_TAG;
                            if (!bySource.has(sourceId)) {
                                bySource.set(sourceId, {
                                    name: item.customSourceName || SOURCE_GROUP_LABELS[CUSTOM_SOURCE_TAG],
                                    items: []
                                });
                            }
                            bySource.get(sourceId).items.push(item);
                        }
                        for (const [sourceId, bucket] of bySource) {
                            grouped.push({
                                type: 'sectionTitle',
                                title: bucket.name,
                                tags: [CUSTOM_SOURCE_TAG],
                                key: `section-custom-${sourceId}`
                            });
                            grouped.push(...bucket.items.map(item => makeKey(item, `custom-${sourceId}`)));
                        }
                        continue;
                    }
                    grouped.push({
                        type: 'sectionTitle',
                        title: SOURCE_GROUP_LABELS[group],
                        tags: [group],
                        key: `section-${group}`
                    });
                    // 为每个扩展项注入来源分组前缀的唯一 key（`来源-extensionId`）：
                    // 不同来源存在大量同名扩展（如各家的 "Utilities"/"Text" 等），
                    // 若仅用 name 作 React key 会相互冲突，切换标签后再切回"所有"时
                    // React 会复用错位的组件实例，导致扩展位置显示错误。
                    // key 必须稳定唯一，"所有"视图与单来源视图之间才可正确 diff。
                    grouped.push(...groups[group].map(item => makeKey(item, group)));
                }
                // 创客次元列表接口很慢（10–60s）：还没回来时先放一个占位小节，
                // 免得切到「创客次元」分类看到一片空白，以为功能没做。
                if (!groups.ctspace && !this.ctspaceResolved) {
                    grouped.push({
                        type: 'sectionTitle',
                        title: SOURCE_GROUP_LABELS.ctspace,
                        tags: ['ctspace'],
                        key: 'section-ctspace-pending'
                    });
                    grouped.push({
                        name: '创客次元扩展加载中…',
                        nameTranslations: {},
                        description: '站点响应较慢，通常需要 10–60 秒；加载完会自动出现在这里',
                        descriptionTranslations: {},
                        extensionId: 'ctspace-pending',
                        extensionURL: null,
                        iconURL: null,
                        rawURL: extensionIcon,
                        tags: ['ctspace'],
                        credits: [],
                        docsURI: null,
                        samples: null,
                        incompatibleWithScratch: false,
                        featured: false,
                        disabled: true,
                        sourceTag: 'ctspace',
                        key: 'ctspace-pending'
                    });
                }
                // Gandi 官方扩展库：入口脚本 + 注册表约 1MB，尚未到达时显示占位小节；失败时给出可重试提示
                if (!groups.gandi && (!this.state.gandiResolved || this.state.gandiFailed)) {
                    const gandiFailed = this.state.gandiFailed;
                    grouped.push({
                        type: 'sectionTitle',
                        title: SOURCE_GROUP_LABELS.gandi,
                        tags: ['gandi'],
                        key: 'section-gandi-pending'
                    });
                    grouped.push({
                        name: gandiFailed ? 'Gandi 扩展库加载失败' : 'Gandi 扩展库加载中…',
                        nameTranslations: {},
                        description: gandiFailed ?
                            '请检查网络后重新打开扩展库' :
                            '正在读取 Gandi 官方扩展服务，加载完会自动出现在这里',
                        descriptionTranslations: {},
                        extensionId: gandiFailed ? 'gandi-error' : 'gandi-pending',
                        extensionURL: null,
                        iconURL: null,
                        rawURL: extensionIcon,
                        tags: ['gandi'],
                        credits: [],
                        docsURI: null,
                        samples: null,
                        incompatibleWithScratch: false,
                        featured: false,
                        disabled: true,
                        sourceTag: 'gandi',
                        key: gandiFailed ? 'gandi-error' : 'gandi-pending'
                    });
                }
                library.push(...grouped);
            } else if (this.state.galleryError) {
                library.push(toLibraryItem(galleryError));
            } else {
                library.push(toLibraryItem(galleryLoading));
            }
        }

        return (
            <LibraryComponent
                data={library}
                filterable
                persistableKey="extensionId"
                id="extensionLibrary"
                tags={extensionTags}
                title={this.props.intl.formatMessage(messages.extensionTitle)}
                icon={extensionIcon}
                windowed={this.props.uiTheme === 'sky-editor'}
                // SKY Mods：嵌进 Mods 窗口时只交出内容层（外壳由宿主窗口提供）
                embedded={this.props.embedded}
                visible={this.props.visible}
                theme={this.props.theme}
                sourceColors={SOURCE_COLORS}
                vm={this.props.vm}
                onItemSelected={this.handleItemSelect}
                onItemUninstall={this.handleItemUninstall}
                getInstalledIds={this.getInstalledIds}
                customSources={this.state.customSources}
                onAddCustomSource={this.handleAddCustomSource}
                onRemoveCustomSource={this.handleRemoveCustomSource}
                onRequestClose={this.props.onRequestClose}
            />
        );
    }
}

ExtensionLibrary.propTypes = {
    intl: intlShape.isRequired,
    // SKY Mods：嵌入模式（不渲染自带窗口外壳）
    embedded: PropTypes.bool,
    onCategorySelected: PropTypes.func,
    onEnableProcedureReturns: PropTypes.func,
    onOpenCustomExtensionModal: PropTypes.func,
    onRequestClose: PropTypes.func,
    uiTheme: PropTypes.string,
    // SKY Editor：主题对象（浅色/深色模式判定，透传给 LibraryComponent）
    theme: PropTypes.shape({
        gui: PropTypes.string
    }),
    visible: PropTypes.bool,
    vm: PropTypes.instanceOf(VM).isRequired // eslint-disable-line react/no-unused-prop-types
};

const mapStateToProps = state => ({
    uiTheme: state.scratchGui.uiTheme,
    // SKY Editor：浅色/深色模式判定源（与设置窗口一致：state.scratchGui.theme.theme.gui）
    theme: state.scratchGui.theme.theme
});

export default connect(mapStateToProps)(injectIntl(ExtensionLibrary));
