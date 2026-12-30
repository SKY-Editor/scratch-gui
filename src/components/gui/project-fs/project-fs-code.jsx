// SKYEditor：项目文件管理 —— 代码编辑窗口
// 用于项目 .js（工程 JSON）与 SVG 造型/背景的源码编辑：
// 读取文本，保存时通过 onSave 写回造型或重新加载工程。
// 没有 onSave 时退化为只读查看。
import classNames from 'classnames';
import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useState} from 'react';
import {createPortal} from 'react-dom';

import ThemedWindow from '../../tw-themed-window/themed-window.jsx';
import codeIcon from '../icon--code.svg';
import styles from './project-fs.css';
import {t as skyT} from '../../../Theme/sky-editor/lib/i18n.js';

// 默认尺寸固定为绝对像素，避免全屏/非全屏打开同一文件时窗口大小不同。
const WINDOW_WIDTH = 820;
const WINDOW_HEIGHT = 600;

const computeWindowSize = () => ({width: WINDOW_WIDTH, height: WINDOW_HEIGHT});

const ProjectFsCode = ({fileName, source, error, description, readOnly, onSave, onClose}) => {
    const size = computeWindowSize();
    const hasSource = typeof source === 'string' && source.length > 0;
    const canSave = hasSource && !readOnly && typeof onSave === 'function';
    const [draft, setDraft] = useState(hasSource ? source : '');
    const [saveError, setSaveError] = useState(null);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        setDraft(hasSource ? source : '');
        setSaveError(null);
    }, [source, hasSource]);

    const handleDraftChange = useCallback(event => {
        setDraft(event.target.value);
    }, []);

    const handleSave = useCallback(async () => {
        if (!canSave || saving) return;
        setSaveError(null);
        setSaving(true);
        try {
            const result = await onSave(draft);
            if (result && result.ok === false) {
                setSaveError(result.error || skyT("保存失败"));
                return;
            }
            onClose();
        } catch (e) {
            setSaveError((e && e.message) || skyT("保存失败"));
        } finally {
            setSaving(false);
        }
    }, [canSave, draft, onClose, onSave, saving]);

    const windowNode = (
        <ThemedWindow
            windowId={readOnly ? 'project-fs-code-preview' : 'project-fs-code'}
            title={`${fileName || skyT("代码")} · ${readOnly ? skyT("预览") : skyT("编辑代码")}`}
            icon={codeIcon}
            onClose={onClose}
            defaultWidth={size.width}
            defaultHeight={size.height}
            flushBody
        >
            <div className={styles.sourceBody}>
                <div className={styles.sourceBanner}>
                    {readOnly ?
                        (error || description || skyT("只读预览；需要修改请关闭后用右键「编辑代码」打开。")) :
                        (canSave ?
                            (description || skyT("直接编辑源码；保存后会写回当前文件。")) :
                            (error || skyT("当前文件暂不支持编辑，仅可查看。")))}
                </div>
                {hasSource ? (
                    <textarea
                        className={styles.sourceEditor}
                        value={draft}
                        onChange={handleDraftChange}
                        readOnly={!canSave}
                        spellCheck={false}
                        wrap="off"
                        aria-label={skyT("{p0} 源码", {p0: fileName || skyT("代码")})}
                    />
                ) : (
                    <div className={styles.sourceEmpty}>
                        {error || skyT("没有可显示的源码。")}
                    </div>
                )}
                <div className={styles.sourceFooter}>
                    <span className={styles.sourceError}>{saveError || ''}</span>
                    <button
                        type="button"
                        className={styles.sourceButton}
                        onClick={onClose}
                    >
                        {skyT("关闭")}
                    </button>
                    {canSave ? (
                        <button
                            type="button"
                            className={classNames(styles.sourceButton, styles.sourceButtonPrimary)}
                            onClick={handleSave}
                            disabled={saving}
                        >
                            {saving ? skyT("保存中…") : skyT("保存")}
                        </button>
                    ) : null}
                </div>
            </div>
        </ThemedWindow>
    );

    if (typeof document === 'undefined') return windowNode;
    return createPortal(windowNode, document.body);
};

ProjectFsCode.propTypes = {
    fileName: PropTypes.string,
    source: PropTypes.string,
    error: PropTypes.string,
    description: PropTypes.string,
    readOnly: PropTypes.bool,
    onSave: PropTypes.func,
    onClose: PropTypes.func.isRequired
};

ProjectFsCode.defaultProps = {
    fileName: '',
    source: null,
    error: null,
    description: null,
    readOnly: false,
    onSave: null
};

export default ProjectFsCode;
