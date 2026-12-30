/**
 * 导出格式选项（导出窗口 / 还原点下载共用）
 * ---------------------------------------------------------------------------
 * 一处定义格式名称、后缀、说明与推荐标记，避免两个入口各写一份后漂移。
 * 真正的内容转写仍统一走 export-formats.js 的 exportProjectArchive。
 */
import {FORMAT} from './detect';

/**
 * 项目空间类型（还原点缓存与导出格式限制共用）。
 * 纯 3D 没有 mode 字段，混合项目显式写 mode: 'hybrid'。
 */
export const PROJECT_KIND = {
    TWO_D: '2d',
    THREE_D: '3d',
    HYBRID: 'hybrid'
};

export const PROJECT_KIND_LABELS = {
    [PROJECT_KIND.TWO_D]: '2D 项目',
    [PROJECT_KIND.THREE_D]: '3D 项目',
    [PROJECT_KIND.HYBRID]: '混合项目'
};

/**
 * 归一化项目类型字符串；无法识别时返回空串，交给调用方决定回退。
 * @param {*} value 原始值
 * @returns {'2d'|'3d'|'hybrid'|''} 归一化后的类型
 */
export const normalizeProjectKind = value => {
    if (value === PROJECT_KIND.TWO_D || value === '2D') return PROJECT_KIND.TWO_D;
    if (value === PROJECT_KIND.THREE_D || value === '3D') return PROJECT_KIND.THREE_D;
    if (value === PROJECT_KIND.HYBRID || value === 'sky3d' || value === 'mixed' || value === 'mixed3d') {
        return PROJECT_KIND.HYBRID;
    }
    return '';
};

/**
 * 从 project.json / project 对象判断项目类型，判定口径与
 * project-tabs.currentProjectKind 保持一致：顶层 sky3d 必须 enabled。
 * @param {string|ArrayBuffer|ArrayBufferView|object} projectData 项目数据
 * @returns {'2d'|'3d'|'hybrid'} 项目类型
 */
export const detectProjectKindFromProjectData = projectData => {
    let project = projectData;
    try {
        if (typeof project === 'string') {
            project = JSON.parse(project.replace(/^\uFEFF/, ''));
        } else if (project instanceof ArrayBuffer) {
            project = JSON.parse(new TextDecoder('utf-8').decode(new Uint8Array(project)));
        } else if (ArrayBuffer.isView(project)) {
            project = JSON.parse(new TextDecoder('utf-8').decode(project));
        }
    } catch (e) {
        return PROJECT_KIND.TWO_D;
    }
    if (!project || typeof project !== 'object') return PROJECT_KIND.TWO_D;
    const scene = project.sky3d;
    if (!scene || typeof scene !== 'object' || !scene.enabled) return PROJECT_KIND.TWO_D;
    return scene.mode === 'hybrid' ? PROJECT_KIND.HYBRID : PROJECT_KIND.THREE_D;
};

/**
 * 从 VM runtime 判断当前项目类型。
 * @param {object} runtime scratch-vm runtime
 * @returns {'2d'|'3d'|'hybrid'} 项目类型
 */
export const getProjectKindFromRuntime = runtime => {
    const scene = runtime && runtime.sky3d;
    if (!scene || typeof scene !== 'object' || !scene.enabled) return PROJECT_KIND.TWO_D;
    return scene.mode === 'hybrid' ? PROJECT_KIND.HYBRID : PROJECT_KIND.THREE_D;
};

export const EXPORT_FORMAT_OPTIONS = [
    {
        value: FORMAT.SB3,
        extension: '.sb3',
        badge: 'sb3',
        title: 'Scratch 3 标准项目',
        description: '多数Scratch编辑器的统用格式',
        tip: '.sb3 是最通用的格式，分享给别人或不确定对方用什么编辑器时优先选它。',
        recommended: true
    },
    {
        value: FORMAT.SKYE,
        extension: '.skye',
        badge: 'skye',
        title: 'SKYEditor项目',
        description: 'SKYEditor 的 2D 专属格式',
        tip: '.skye 保留 SKYEditor 项目清单，三方 Scratch 编辑器仍可打开（会丢掉 SKY 专属字段）。'
    },
    {
        value: FORMAT.SKYE3D,
        extension: '.skye3d',
        badge: 'skye3d',
        title: 'SKY 3D 项目',
        description: 'SKYEditor 的 3D / 混合专属格式',
        tip: '.skye3d 是 3D 与混合项目唯一可用的导出格式，模型、贴图、空间标签和角色缩略图会一起打包。',
        recommended: true
    },
    {
        value: FORMAT.STAR,
        extension: '.star',
        badge: 'star',
        title: 'StartEditor项目',
        description: 'Start Editor的专用格式',
        tip: '.star 为 Bilup 专用格式，需要通用分享时请改用 .sb3。'
    },
    {
        value: FORMAT.RJ,
        extension: '.rj',
        badge: 'rj',
        title: 'RemixWarp 项目',
        description: 'RemixWarp 作品（JSON 分片）',
        tip: '.rj 为 RemixWarp 专用格式：manifest + tables + 角色/积木 JSON 分片，需要通用分享时请改用 .sb3。'
    },
    {
        value: FORMAT.RJ2,
        extension: '.rj2',
        badge: 'rj2',
        title: 'RemixWarp XML 项目',
        description: 'XML 项目',
        tip: '.rj2 与 .rj 结构一致，但积木分片改为 XML（blocks/{i}.xml），方便直接查看与修改脚本结构。'
    },
    {
        value: FORMAT.RJ3,
        extension: '.rj3',
        badge: 'rj3',
        title: 'RemixWarp AI 友好项目',
        description: 'AI 友好作品（按角色分目录）',
        tip: '.rj3 使用 RJ-Index 索引表，并按角色分目录存放造型、声音、积木 XML 与代码，适合 AI 阅读与改稿，也可在 RemixWarp 打开。'
    },
    {
        value: FORMAT.OCB,
        extension: '.ocb',
        badge: 'ocb',
        title: 'OcbEditor 项目',
        description: 'OcbEditor / OpenWarp 的项目格式',
        tip: '.ocb 可被 OcbEditor / OpenWarp 打开；GLB/glTF/OBJ/STL/FBX 模型装不进去，带模型的 3D 角色请用 .skye3d。'
    }
];

export const getExportOption = value => (
    EXPORT_FORMAT_OPTIONS.find(option => option.value === value) || EXPORT_FORMAT_OPTIONS[0]
);

/**
 * 按项目类型挑可选格式。
 *
 * 3D / 混合项目**不给** .sb3 / .star / .rj / .rj2 / .rj3 出口：这几个容器表达不了 3D，
 * 存出去就是静默丢内容（原风险 A1）。
 * 纯 3D 额外给 .ocb（基础几何体角色可以写出去）；混合项目没有 .ocb 的
 * 两层叠加表达，仍然只有 .skye3d。
 * @param {'2d'|'3d'} kind 项目类型
 * @param {'pure'|'hybrid'} [mode] 3D 项目模式
 * @returns {Array<object>} 可选格式
 */
export const getExportOptionsFor = (kind, mode) => {
    if (kind !== '3d') {
        return EXPORT_FORMAT_OPTIONS.filter(option => option.value !== FORMAT.SKYE3D);
    }
    const allowed = [FORMAT.SKYE3D];
    if (mode !== 'hybrid') allowed.push(FORMAT.OCB);
    return EXPORT_FORMAT_OPTIONS.filter(option => allowed.indexOf(option.value) !== -1);
};

/**
 * 按还原点缓存下来的项目类型挑可选下载格式。
 * 2D：除 .skye3d 外的通用格式；纯 3D：.skye3d / .ocb；混合：仅 .skye3d。
 * @param {'2d'|'3d'|'hybrid'|string} projectKind 项目类型
 * @returns {Array<object>} 可选格式
 */
export const getExportOptionsForProjectKind = projectKind => {
    const kind = normalizeProjectKind(projectKind);
    if (kind === PROJECT_KIND.HYBRID) return getExportOptionsFor(PROJECT_KIND.THREE_D, 'hybrid');
    if (kind === PROJECT_KIND.THREE_D) return getExportOptionsFor(PROJECT_KIND.THREE_D, 'pure');
    return getExportOptionsFor(PROJECT_KIND.TWO_D);
};

/**
 * 清理文件名里的非法字符，避免 Windows / macOS 上无法落盘。
 * @param {string} value 原始名称
 * @returns {string} 可安全落盘的文件名（不含扩展名）
 */
export const sanitizeExportFilename = value => {
    const raw = typeof value === 'string' ? value : '';
    const cleaned = raw.replace(/[\\/:*?"<>|]/g, ' ').trim();
    return cleaned || 'project';
};
