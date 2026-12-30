
import {t as skyT} from '../../../Theme/sky-editor/lib/i18n.js';// SKYEditor：文件管理器重命名元信息
// 项目节点、角色目录（.sprite3）、造型/背景/音频文件共用同一套弹窗，
// 这里只负责把节点翻译成「重命名对象 + 输入框初始名称」。

const stripSuffix = (value, suffix) => {
    const raw = (value || '').trim();
    if (!suffix) return raw;
    const lower = raw.toLowerCase();
    const tail = `.${suffix}`.toLowerCase();
    return lower.endsWith(tail) ? raw.slice(0, raw.length - tail.length) : raw;
};

/**
 * @param {object} node 文件树节点或工作区项目卡片
 * @returns {?{kind: string, label: string, title: string, initialName: string}}
 */
export const getRenameInfo = node => {
    if (!node) return null;

    if (node.kind === 'project') {
        const projectTitle = (node.project && node.project.title) || node.name || '';
        return {
            kind: 'project',
            label: skyT("项目"),
            title: skyT("重命名项目"),
            initialName: stripSuffix(projectTitle, 'sb3')
        };
    }

    const payload = node.payload || null;
    if (node.kind === 'folder' && payload && payload.type === 'sprite3') {
        return {
            kind: 'sprite',
            label: skyT("角色"),
            title: skyT("重命名角色"),
            initialName: stripSuffix(node.name, 'sprite3')
        };
    }

    if (node.kind === 'file' && payload && payload.type === 'model') {
        return {
            kind: 'model',
            label: skyT("模型"),
            title: skyT("重命名模型"),
            initialName: stripSuffix(node.name, node.ext)
        };
    }

    if (node.kind === 'file' && payload && payload.type === 'asset') {
        if (payload.assetType === 'texture') {
            return {
                kind: 'texture',
                label: skyT("贴图"),
                title: skyT("重命名贴图"),
                initialName: stripSuffix(node.name, node.ext)
            };
        }
        const isSound = payload.assetType === 'sound';
        return {
            kind: isSound ? 'sound' : 'costume',
            label: isSound ? skyT("音频") : skyT("造型"),
            title: isSound ? skyT("重命名音频") : skyT("重命名造型"),
            initialName: stripSuffix(node.name, node.ext)
        };
    }

    return null;
};
