/**
 * AdvancedFeaturesTab —— 设置窗口页面（advanced-features-tab.jsx）。
 * 2026-11-18 刀7 自 settings-window.jsx 拆出；由 SettingsWindow 壳按 tab 渲染，
 * intl / 页面级 props 由壳透传，接口与拆分前一致。
 * 2026-12-03 新增「绘图引擎」设置：scratch-paint / skyeditor-paint 二选一。
 */
import React, {useState, useEffect, useRef, useCallback} from 'react';
import {FormattedMessage, defineMessages} from 'react-intl';
import PropTypes from 'prop-types';
import classNames from 'classnames';
import styles from '../../../../components/menu-bar/settings-menu.css';
import {audioEditorStyleOptions, messages} from './settings-messages';
import {Check} from './settings-widgets';
import {SkyDropdownMenu} from '../../../../components/sky-popover/sky-popover.jsx';
import advancedIcon from '../../../../components/menu-bar/tw-advanced.svg';
import layoutIcon from '../../../../components/menu-bar/tw-layout.svg';

const paintMessages = defineMessages({
    label: {
        id: 'tw.settingsWindow.paintEngineLabel',
        defaultMessage: '绘图引擎'
    },
    scratch: {
        id: 'tw.settingsWindow.paintEngineScratch',
        defaultMessage: 'Scratch 原版'
    },
    sky: {
        id: 'tw.settingsWindow.paintEngineSky',
        defaultMessage: 'SKYEditor 专业绘图'
    },
    hint: {
        id: 'tw.settingsWindow.paintEngineHint',
        defaultMessage: '切换后立即生效，造型页工具栏按钮保持不变；已有造型会以可编辑图层重新解析。'
    }
});

const paintEngineOptions = [
    {id: 'scratch', message: paintMessages.scratch},
    {id: 'sky', message: paintMessages.sky}
];

// 通用下拉：按钮 + Portal 菜单
const SettingDropdown = ({options, value, onChange}) => {
    const [open, setOpen] = useState(false);
    const wrapRef = useRef(null);
    const current = options.find(option => option.id === value) || options[0];

    const handleToggle = useCallback(() => setOpen(state => !state), []);
    const handleSelect = useCallback(id => () => {
        onChange(id);
        setOpen(false);
    }, [onChange]);

    useEffect(() => {
        if (!open) return;
        const handleMouseDown = e => {
            if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
        };
        document.addEventListener('mousedown', handleMouseDown);
        return () => document.removeEventListener('mousedown', handleMouseDown);
    }, [open]);

    return (
        <div
            ref={wrapRef}
            className={styles.languageDropdown}
        >
            <button
                className={styles.languageDropdownButton}
                onClick={handleToggle}
            >
                <span><FormattedMessage {...current.message} /></span>
                <span
                    className={classNames(styles.languageDropdownCaret, {
                        [styles.languageDropdownCaretOpen]: open
                    })}
                >
                    {'▾'}
                </span>
            </button>
            <SkyDropdownMenu
                open={open}
                anchorRef={wrapRef}
            >
                {options.map(option => (
                    <div
                        key={option.id}
                        className="window-option"
                        onClick={handleSelect(option.id)}
                    >
                        <Check selected={value === option.id} />
                        <FormattedMessage {...option.message} />
                    </div>
                ))}
            </SkyDropdownMenu>
        </div>
    );
};

SettingDropdown.propTypes = {
    options: PropTypes.array.isRequired,
    value: PropTypes.string,
    onChange: PropTypes.func.isRequired
};

const AdvancedFeaturesTab = ({
    audioEditorStyle,
    onChangeAudioEditorStyle,
    paintEngine,
    onChangePaintEngine
}) => (
    <div className={styles.windowSettings}>
        <div className={styles.windowSectionHeader}>
            <img
                className={styles.windowTabIcon}
                src={advancedIcon}
                draggable={false}
                width={16}
                height={16}
                alt=""
            />
            <FormattedMessage {...messages.advancedFeaturesTab} />
            <div className={styles.windowSectionDivider} />
        </div>

        <div
            className={styles.windowSectionHeader}
            data-settings-anchor="advanced-audio-editor"
        >
            <img
                className={styles.windowTabIcon}
                src={layoutIcon}
                draggable={false}
                width={16}
                height={16}
                alt=""
            />
            <FormattedMessage {...messages.audioEditorStyleLabel} />
            <div className={styles.windowSectionDivider} />
        </div>
        <SettingDropdown
            options={[
                {id: 'scratch', message: audioEditorStyleOptions.scratch},
                {id: 'advanced', message: audioEditorStyleOptions.advanced}
            ]}
            value={audioEditorStyle}
            onChange={onChangeAudioEditorStyle}
        />

        <div
            className={styles.windowSectionHeader}
            data-settings-anchor="advanced-paint-engine"
            style={{marginTop: 12}}
        >
            <img
                className={styles.windowTabIcon}
                src={advancedIcon}
                draggable={false}
                width={16}
                height={16}
                alt=""
            />
            <FormattedMessage {...paintMessages.label} />
            <div className={styles.windowSectionDivider} />
        </div>
        <SettingDropdown
            options={paintEngineOptions}
            value={paintEngine}
            onChange={onChangePaintEngine}
        />
        <div style={{marginTop: 6, opacity: 0.7, fontSize: 11, lineHeight: 1.6}}>
            <FormattedMessage {...paintMessages.hint} />
        </div>
    </div>
);

AdvancedFeaturesTab.propTypes = {
    audioEditorStyle: PropTypes.string,
    onChangeAudioEditorStyle: PropTypes.func,
    paintEngine: PropTypes.string,
    onChangePaintEngine: PropTypes.func
};

export {AdvancedFeaturesTab};
