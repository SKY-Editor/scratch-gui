/**
 * 文件夹弹窗桥（纯 DOM，addon 侧调用）
 * ---------------------------------------------------------------------------
 * `folders` 插件运行在 React 之外，无法直接渲染 <ThemedWindow>。这里提供
 * window.__skyFolderDialog，把“新建/重命名文件夹”等输入确认请求交给 React
 * 侧 SkyFolderDialogHost，由它使用与设置窗口相同的 ThemedWindow 渲染：
 *
 *   - SKYEditor 主题 → Win11 窗口外壳；
 *   - TurboWarp 主题 → ThemedWindow 自带的官方 Modal 外壳。
 *
 * 因此文件夹弹窗不再经过 src/addons/modal.js 的 Scratch/TurboWarp DOM 结构。
 * 宿主未挂载时返回 null，addon 侧回退到 addon.tab.prompt/confirm，保证插件
 * 在非 SKYEditor 宿主中仍可正常工作。
 */
const subscribers = new Set();
let requestCounter = 0;
let currentRequest = null;
const queue = [];

const emit = () => {
    subscribers.forEach(listener => {
        listener(currentRequest);
    });
};

const makeRequest = (kind, options) => {
    const source = options || {};
    return {
        id: ++requestCounter,
        kind,
        title: typeof source.title === 'string' ? source.title : '',
        message: typeof source.message === 'string' ? source.message : '',
        defaultValue: typeof source.defaultValue === 'string' ? source.defaultValue : '',
        confirmText: typeof source.confirmText === 'string' ? source.confirmText : '确定',
        cancelText: typeof source.cancelText === 'string' ? source.cancelText : '取消',
        height: typeof source.height === 'number' ? source.height : null,
        resolve: null
    };
};

const enqueue = (kind, options) => new Promise(resolve => {
    const request = makeRequest(kind, options);
    request.resolve = resolve;
    if (currentRequest) {
        queue.push(request);
    } else {
        currentRequest = request;
        emit();
    }
});

const settle = (id, result) => {
    if (!currentRequest || currentRequest.id !== id) return false;
    const finished = currentRequest;
    // 先切换当前请求，再 resolve：调用方在 then 里立刻发起下一个文件夹
    // 弹窗时，不会看到旧的 currentRequest。
    currentRequest = queue.shift() || null;
    finished.resolve(result);
    emit();
    return true;
};

const skyFolderDialog = {
    /**
     * 输入框窗口。
     * @param {{title?: string, message?: string, defaultValue?: string,
     *          confirmText?: string, cancelText?: string}} options 弹窗文案。
     * @returns {Promise<string|null>} 确认返回输入值，取消返回 null。
     */
    prompt (options) {
        return enqueue('prompt', options);
    },

    /**
     * 确认窗口。
     * @param {{title?: string, message?: string,
     *          confirmText?: string, cancelText?: string}} options 弹窗文案。
     * @returns {Promise<boolean>} 确认 true，取消 false。
     */
    confirm (options) {
        return enqueue('confirm', options);
    },

    /**
     * 宿主提交入口（只应由 SkyFolderDialogHost 调用）。
     */
    submit (id, value) {
        return settle(id, value);
    },

    /**
     * 宿主取消入口（只应由 SkyFolderDialogHost 调用）。
     */
    cancel (id) {
        const request = currentRequest;
        if (!request || request.id !== id) return false;
        return settle(id, request.kind === 'confirm' ? false : null);
    },

    getCurrent () {
        return currentRequest;
    },

    subscribe (listener) {
        subscribers.add(listener);
        listener(currentRequest);
        return () => {
            subscribers.delete(listener);
        };
    }
};

if (typeof window !== 'undefined') {
    window.__skyFolderDialog = skyFolderDialog;
}

export default skyFolderDialog;
