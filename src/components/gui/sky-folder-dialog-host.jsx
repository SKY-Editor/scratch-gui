import PropTypes from 'prop-types';
import React, {useEffect, useState} from 'react';

import ThemedWindow from '../tw-themed-window/themed-window.jsx';
import folderIcon from '../../addons/addons/folders/folder.svg';
import skyFolderDialog from './sky-folder-dialog-bridge.js';
import styles from './sky-folder-dialog-host.css';

const DEFAULT_TITLE = '文件夹';

/**
 * 文件夹弹窗宿主：订阅 sky-folder-dialog-bridge，用 ThemedWindow 渲染。
 *
 * 只在有请求时挂载窗口；窗口外壳随主题走（SKY → Win11 窗口，TW → 官方弹窗），
 * 因此 Scratch 原版角色区/造型区下的新建、重命名、非法名称提示都使用同一套
 * SKYEditor 窗口体系，不再经过 addons/modal.js 的 Scratch DOM。
 */
const SkyFolderDialogHost = () => {
    const [request, setRequest] = useState(skyFolderDialog.getCurrent());

    useEffect(() => {
        const unsubscribe = skyFolderDialog.subscribe(setRequest);
        return unsubscribe;
    }, []);

    if (!request) return null;

    return (
        <SkyFolderDialogWindow
            key={request.id}
            request={request}
        />
    );
};

const SkyFolderDialogWindow = ({request}) => {
    const [value, setValue] = useState(request.defaultValue);
    const isPrompt = request.kind === 'prompt';

    const handleCancel = () => {
        skyFolderDialog.cancel(request.id);
    };

    const handleSubmit = event => {
        if (event) event.preventDefault();
        skyFolderDialog.submit(request.id, isPrompt ? value : true);
    };

    const handleKeyDown = event => {
        if (event.key === 'Escape') {
            event.preventDefault();
            handleCancel();
        }
    };

    return (
        <ThemedWindow
            windowId="folder-dialog"
            title={request.title || DEFAULT_TITLE}
            icon={folderIcon}
            width={460}
            height={request.height || (isPrompt ? 240 : 200)}
            onClose={handleCancel}
            disableMaximize
            disableResize
            disableMinimize
            flushBody
        >
            <form
                className={styles.root}
                onKeyDown={handleKeyDown}
                onSubmit={handleSubmit}
            >
                <div
                    className={styles.message}
                    id="sky-folder-dialog-message"
                >
                    {request.message}
                </div>
                {isPrompt ? (
                    <input
                        aria-labelledby="sky-folder-dialog-message"
                        className={styles.input}
                        onChange={event => setValue(event.target.value)}
                        spellCheck={false}
                        type="text"
                        value={value}
                    />
                ) : null}
                <div className={styles.buttonRow}>
                    <button
                        className={styles.cancelButton}
                        onClick={handleCancel}
                        type="button"
                    >
                        {request.cancelText}
                    </button>
                    <button
                        className={styles.okButton}
                        type="submit"
                    >
                        {request.confirmText}
                    </button>
                </div>
            </form>
        </ThemedWindow>
    );
};

SkyFolderDialogWindow.propTypes = {
    request: PropTypes.shape({
        id: PropTypes.number.isRequired,
        kind: PropTypes.oneOf(['prompt', 'confirm']).isRequired,
        title: PropTypes.string,
        message: PropTypes.string,
        defaultValue: PropTypes.string,
        confirmText: PropTypes.string,
        cancelText: PropTypes.string
    }).isRequired
};

export default SkyFolderDialogHost;
