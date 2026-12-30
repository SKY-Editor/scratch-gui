// SKYEditor：文件 / 文件夹「属性」窗口
//
// 独立于文件管理器主窗口的小窗口（同一 appId = project-fs），
// 因此可以多开，并统一归到 Dock 上的文件管理器图标下；
// Dock 的多窗口背板与悬停预览会自动把它们的数量算进去。
import PropTypes from 'prop-types';
import React, {useCallback} from 'react';

import ThemedWindow from '../../tw-themed-window/themed-window.jsx';
import styles from './project-fs.css';
import windowIcon from '../icon--sky-files.svg';
import {t as skyT} from '../../../Theme/sky-editor/lib/i18n.js';

const PropertiesRow = ({label, value, mono}) => (
    <div className={styles.propertiesRow}>
        <span className={styles.propertiesLabel}>{label}</span>
        <span
            className={mono ? `${styles.propertiesValue} ${styles.propertiesValueMono}` : styles.propertiesValue}
            title={typeof value === 'string' ? value : null}
        >
            {value}
        </span>
    </div>
);

PropertiesRow.propTypes = {
    label: PropTypes.string.isRequired,
    value: PropTypes.string,
    mono: PropTypes.bool
};

PropertiesRow.defaultProps = {
    value: '',
    mono: false
};

const ProjectFsProperties = ({
    windowId,
    name,
    typeLabel,
    rows,
    thumbnail,
    initialOffset,
    onClose
}) => {
    const height = 176 + (rows.length * 26) + 58;
    // 标题栏关闭按钮调用时不会带参数，这里把 windowId 补回去，
    // 否则父级 filter 拿不到 key，窗口会卡在 closing 动画里不卸载。
    const handleClose = useCallback(() => onClose(windowId), [onClose, windowId]);
    return (
        <ThemedWindow
            windowId={windowId}
            appId="project-fs"
            title={skyT("属性 · {p0}", {p0: name})}
            icon={windowIcon}
            defaultWidth={392}
            defaultHeight={height}
            disableMaximize
            disableResize
            initialOffset={initialOffset}
            flushBody
            onClose={handleClose}
        >
            <div
                className={styles.propertiesBody}
                data-sky-project-fs=""
                data-sky-project-fs-properties=""
            >
                <div className={styles.propertiesHeader}>
                    {thumbnail ? (
                        <img
                            alt=""
                            className={styles.propertiesThumb}
                            draggable={false}
                            src={thumbnail}
                        />
                    ) : (
                        <span className={styles.propertiesThumbPlaceholder} />
                    )}
                    <div className={styles.propertiesHeading}>
                        <div
                            className={styles.propertiesName}
                            title={name}
                        >
                            {name}
                        </div>
                        <div className={styles.propertiesType}>{typeLabel}</div>
                    </div>
                </div>
                <div className={styles.propertiesDivider} />
                <div className={styles.propertiesList}>
                    {rows.map(row => (
                        <PropertiesRow
                            key={row.label}
                            label={row.label}
                            mono={row.mono}
                            value={row.value}
                        />
                    ))}
                </div>
                <div className={styles.propertiesFooter}>
                    <button
                        className={styles.propertiesButton}
                        onClick={handleClose}
                        type="button"
                    >
                        {skyT("确定")}
                    </button>
                </div>
            </div>
        </ThemedWindow>
    );
};

ProjectFsProperties.propTypes = {
    windowId: PropTypes.string.isRequired,
    name: PropTypes.string.isRequired,
    typeLabel: PropTypes.string,
    rows: PropTypes.arrayOf(PropTypes.shape({
        label: PropTypes.string.isRequired,
        value: PropTypes.string,
        mono: PropTypes.bool
    })).isRequired,
    thumbnail: PropTypes.string,
    initialOffset: PropTypes.shape({
        x: PropTypes.number,
        y: PropTypes.number
    }),
    onClose: PropTypes.func.isRequired
};

ProjectFsProperties.defaultProps = {
    typeLabel: '',
    thumbnail: null,
    initialOffset: null
};

export default ProjectFsProperties;
