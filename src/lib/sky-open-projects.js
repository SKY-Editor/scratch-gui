/**
 * SKYEditor：打开项目列表桥
 *
 * 顶部项目标签页的状态在 ProjectTabsContainer（class state）里，文件管理器是
 * 另一个窗口，不能直接读它的 state。这里只做单向广播：
 * - 容器发布「当前打开了哪些项目、哪个是激活项目」；
 * - 文件管理器订阅后渲染「工作区」页面；
 * - 文件管理器请求激活某个项目时，容器执行切标签。
 *
 * 不保存完整快照，也不反向持有 VM，避免把两个窗口耦合成一份状态。
 */

let snapshot = {
    projects: [],
    activeProjectId: null,
    busy: false
};
const projectListeners = new Set();
const activateListeners = new Set();
const createListeners = new Set();
// 每个项目标签自己的文件管理器位置。只存「根目录以下的文件夹名」，
// 不存节点 id，树重建或角色顺序变化后仍能按名称找回同一目录。
// 值为 null 表示最后停在「工作区」。
const projectPaths = new Map();

const emitProjects = () => {
    projectListeners.forEach(listener => {
        try {
            listener(snapshot);
        } catch (e) {
            // 单个监听器异常不影响编辑器
        }
    });
};

export const publishOpenProjects = ({projects, activeProjectId, busy}) => {
    snapshot = {
        projects: Array.isArray(projects) ? projects.map(project => ({...project})) : [],
        activeProjectId: activeProjectId || null,
        busy: !!busy
    };
    // 标签关闭后清掉对应路径，避免下次复用 tab id 时继承旧项目的位置。
    const openIds = new Set(snapshot.projects.map(project => project.id));
    projectPaths.forEach((path, projectId) => {
        if (!openIds.has(projectId)) projectPaths.delete(projectId);
    });
    emitProjects();
};

export const getOpenProjects = () => snapshot;

export const setOpenProjectPath = (projectId, path) => {
    if (!projectId) return;
    projectPaths.set(projectId, Array.isArray(path) ? path.slice() : null);
};

export const getOpenProjectPath = projectId => {
    if (!projectId || !projectPaths.has(projectId)) return null;
    const path = projectPaths.get(projectId);
    return Array.isArray(path) ? path.slice() : null;
};

export const hasOpenProjectPath = projectId => !!projectId && projectPaths.has(projectId);

export const subscribeOpenProjects = listener => {
    if (typeof listener !== 'function') return () => {};
    projectListeners.add(listener);
    listener(snapshot);
    return () => {
        projectListeners.delete(listener);
    };
};

export const requestActivateOpenProject = projectId => {
    if (!projectId) return;
    activateListeners.forEach(listener => {
        try {
            listener(projectId);
        } catch (e) {
            // 切换失败由容器自行回滚，不阻塞文件管理器
        }
    });
};

export const subscribeActivateOpenProject = listener => {
    if (typeof listener !== 'function') return () => {};
    activateListeners.add(listener);
    return () => {
        activateListeners.delete(listener);
    };
};

/**
 * 新建项目桥（R18）：让 SKY Agent 在不直接依赖 ProjectTabsContainer 的情况下，
 * 请求编辑器按指定名称与类型（2d / 3d / sky3d）新建项目并拿到新标签信息。
 * 返回 Promise<{ok: boolean, id?: string, title?: string, kind?: string, error?: string}>
 */
export const subscribeCreateOpenProject = listener => {
    if (typeof listener !== 'function') return () => {};
    createListeners.add(listener);
    return () => {
        createListeners.delete(listener);
    };
};

export const requestCreateOpenProject = ({name = '', type = '2d'} = {}) => {
    if (createListeners.size === 0) {
        return Promise.resolve({ok: false, error: '当前编辑器没有接入新建项目通道'});
    }
    return new Promise(resolve => {
        let settled = false;
        const finish = result => {
            if (settled) return;
            settled = true;
            resolve(result && typeof result === 'object'
                ? result
                : {ok: false, error: '新建项目失败'});
        };
        createListeners.forEach(listener => {
            try {
                listener({name, type, resolve: finish});
            } catch (error) {
                finish({ok: false, error: error && error.message ? error.message : String(error)});
            }
        });
        // 兜底：监听器没有调用 resolve 时避免 Agent 工具无限等待
        setTimeout(() => finish({ok: false, error: '新建项目超时'}), 15000);
    });
};
