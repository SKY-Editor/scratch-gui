/**
 * 项目级空间裁剪：把含 3D 内容的作品降级成纯 2D 项目。
 *
 * 背景：导入是当前 3D 隔离体系里唯一的缺口。用户停留在 2D 标签页时，
 * 一旦拖入 .skye3d / 带 3D 角色的 .sb3 / .ocb，原先的链路会把整个
 * 项目静默升级成 3D，既改变当前项目类型，也让人误以为导入的是 2D。
 *
 * 这里只做“减法”，不改 2D 内容：
 *   - 移除 3D 角色（space=content / kind=3d / 只有 sky3d 的旧角色）；
 *   - 保留舞台与全部 2D 角色；
 *   - 从保留角色上剥掉残留的 3D 资产、3D 标记与 sky3d_* 积木；
 *   - 移除 project.sky3d 场景与 extensions 里的 sky3d；
 *   - 返回一份可展示的导入报告。
 */

const SKY3D_BLOCK_PREFIX = 'sky3d_';

const isSky3dBlock = block => Boolean(block) &&
    typeof block.opcode === 'string' &&
    block.opcode.indexOf(SKY3D_BLOCK_PREFIX) === 0;

const isContentTarget = target => {
    if (!target || target.isStage) return false;
    if (target.space === 'content') return true;
    if (target.kind === '3d') return true;
    // OCB 适配器不会写 space/kind，只写 sky3d；这种旧角色也按 3D 内容处理。
    return !target.space && Boolean(target.sky3d);
};

const countSky3dBlocks = target => {
    if (!target || !target.blocks || typeof target.blocks !== 'object') return 0;
    return Object.keys(target.blocks).reduce((count, blockId) => (
        count + (isSky3dBlock(target.blocks[blockId]) ? 1 : 0)
    ), 0);
};

const assetFileName = item => {
    if (!item) return '';
    if (typeof item === 'string') return item;
    if (typeof item.md5ext === 'string' && item.md5ext) return item.md5ext;
    if (typeof item.assetId === 'string' && typeof item.dataFormat === 'string') {
        return `${item.assetId}.${item.dataFormat}`;
    }
    return '';
};

const collectTargetAssetNames = target => {
    const names = [];
    if (!target) return names;
    ['costumes', 'sounds', 'textures'].forEach(key => {
        const list = target[key];
        if (!Array.isArray(list)) return;
        list.forEach(item => {
            const name = assetFileName(item);
            if (name) names.push(name.toLowerCase());
        });
    });
    return names;
};

/**
 * 删除一个角色上的 sky3d_* 积木，并修复顶层的 next 链和被删块所在输入。
 * 只处理最常见的块结构：next 链 + inputs 里的单块引用。
 * @param {object} target 角色对象
 * @returns {number} 删除的积木数量
 */
const removeSky3dBlocks = target => {
    if (!target || !target.blocks || typeof target.blocks !== 'object') return 0;
    const blocks = target.blocks;
    const removed = {};
    Object.keys(blocks).forEach(blockId => {
        if (isSky3dBlock(blocks[blockId])) {
            removed[blockId] = blocks[blockId];
            delete blocks[blockId];
        }
    });
    const count = Object.keys(removed).length;
    if (!count) return 0;

    Object.keys(blocks).forEach(blockId => {
        const block = blocks[blockId];
        if (!block || typeof block !== 'object') return;

        if (block.next && removed[block.next]) {
            let next = removed[block.next].next;
            while (next && removed[next]) next = removed[next].next;
            block.next = next || null;
        }

        if (block.inputs && typeof block.inputs === 'object') {
            Object.keys(block.inputs).forEach(inputName => {
                const input = block.inputs[inputName];
                if (!Array.isArray(input)) return;
                if (typeof input[1] === 'string' && removed[input[1]]) {
                    // 单块输入被移除后回填空槽，避免留下指向已删除块的 id。
                    block.inputs[inputName] = [1, [4, '']];
                }
            });
        }
    });

    if (target.comments && typeof target.comments === 'object') {
        Object.keys(target.comments).forEach(commentId => {
            const comment = target.comments[commentId];
            if (comment && comment.blockId && removed[comment.blockId]) {
                delete target.comments[commentId];
            }
        });
    }

    return count;
};

const stripTarget3dState = (target, report) => {
    if (!target) return;
    if (Array.isArray(target.models)) {
        report.removedModels += target.models.length;
        delete target.models;
    }
    if (Array.isArray(target.textures)) {
        report.removedTextures += target.textures.length;
        delete target.textures;
    }
    if (target.sky3d) delete target.sky3d;
    if (target.space) delete target.space;
    if (target.kind === '3d') delete target.kind;
};

const buildMessage = report => {
    const parts = [];
    if (report.removedTargets) parts.push(`${report.removedTargets} 个 3D 角色`);
    if (report.removedModels) parts.push(`${report.removedModels} 个模型`);
    if (report.removedTextures) parts.push(`${report.removedTextures} 张贴图`);
    if (report.removedScene) parts.push('3D 场景');
    if (report.removedBlocks) parts.push(`${report.removedBlocks} 个 3D 积木`);
    if (report.removedMonitors) parts.push(`${report.removedMonitors} 个 3D 监视器`);
    const detail = parts.length ? parts.join('、') : '3D 内容';
    return `当前是 2D 项目，已移除 ${detail}，保留 ${report.keptTargets} 个 2D 角色。`;
};

/**
 * 把项目对象裁剪成纯 2D。会原地修改传入对象。
 * @param {object} project 标准 sb3 项目对象
 * @returns {object} 导入报告
 */
const trimProjectTo2d = project => {
    const report = {
        changed: false,
        removedTargets: 0,
        removedTargetNames: [],
        removedModels: 0,
        removedTextures: 0,
        removedBlocks: 0,
        removedScene: false,
        removedExtensions: 0,
        removedMonitors: 0,
        removedAssetNames: [],
        keptAssetNames: [],
        keptTargets: 0,
        message: ''
    };
    if (!project || !Array.isArray(project.targets)) return report;

    const kept = [];
    project.targets.forEach(target => {
        if (!target) return;
        if (isContentTarget(target)) {
            report.changed = true;
            report.removedTargets += 1;
            report.removedTargetNames.push(target.name || '未命名 3D 角色');
            report.removedModels += Array.isArray(target.models) ? target.models.length : 0;
            report.removedTextures += Array.isArray(target.textures) ? target.textures.length : 0;
            report.removedBlocks += countSky3dBlocks(target);
            collectTargetAssetNames(target).forEach(name => report.removedAssetNames.push(name));
            return;
        }
        kept.push(target);
    });

    project.targets = kept;

    kept.forEach(target => {
        if (!target) return;
        const blocks = removeSky3dBlocks(target);
        if (blocks) {
            report.removedBlocks += blocks;
            report.changed = true;
        }
        const models = Array.isArray(target.models) ? target.models.length : 0;
        const textures = Array.isArray(target.textures) ? target.textures.length : 0;
        if (models || textures || target.sky3d || target.space) report.changed = true;
        if (Array.isArray(target.textures)) {
            target.textures.forEach(item => {
                const name = assetFileName(item);
                if (name) report.removedAssetNames.push(name.toLowerCase());
            });
        }
        stripTarget3dState(target, report);
    });

    if (project.sky3d) {
        delete project.sky3d;
        report.removedScene = true;
        report.changed = true;
    }

    if (Array.isArray(project.extensions) && project.extensions.indexOf('sky3d') !== -1) {
        project.extensions = project.extensions.filter(extension => extension !== 'sky3d');
        report.removedExtensions += 1;
        report.changed = true;
    }

    if (Array.isArray(project.monitors)) {
        const removedNames = new Set(report.removedTargetNames);
        const before = project.monitors.length;
        project.monitors = project.monitors.filter(monitor => {
            if (!monitor) return false;
            if (typeof monitor.opcode === 'string' &&
                monitor.opcode.indexOf(SKY3D_BLOCK_PREFIX) === 0) return false;
            if (monitor.spriteName && removedNames.has(monitor.spriteName)) return false;
            return true;
        });
        report.removedMonitors = before - project.monitors.length;
        if (report.removedMonitors) report.changed = true;
    }

    // 保留角色实际还会用到的素材文件名，供打包端决定哪些旧素材可以删。
    const keptAssets = [];
    kept.forEach(target => {
        ['costumes', 'sounds'].forEach(key => {
            if (!Array.isArray(target[key])) return;
            target[key].forEach(item => {
                const name = assetFileName(item);
                if (name) keptAssets.push(name.toLowerCase());
            });
        });
    });
    report.keptAssetNames = Array.from(new Set(keptAssets));
    report.removedAssetNames = Array.from(new Set(report.removedAssetNames));
    report.keptTargets = kept.filter(target => !target.isStage).length;
    report.message = buildMessage(report);

    return report;
};

export {
    trimProjectTo2d
};
