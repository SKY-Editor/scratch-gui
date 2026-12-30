/**
 * 桌面设置页 —— 把原 TurboWarp Desktop 下拉框里的桌面选项收进 SKY 设置窗口。
 * 所有读写都走 platform/host.js 暴露的桌面桥；Web 端不会渲染本页。
 */
import classNames from 'classnames';
import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';

import pageStyles from '../../../../components/menu-bar/settings-menu.css';
import desktopIcon from '../../../../components/menu-bar/tw-desktop-icon.svg';
import {getDesktopBridge} from '../../../../platform/host.js';
import {Check} from './settings-widgets';
import {SkyDropdownMenu} from '../../../../components/sky-popover/sky-popover.jsx';
import styles from './desktop-tab.css';
import {t as skyT} from '../../lib/i18n.js';

const UPDATE_OPTIONS = [
    {id: 'unstable', label: '所有更新（含测试版）'},
    {id: 'stable', label: '稳定版更新'},
    {id: 'security', label: '仅安全更新'},
    {id: 'never', label: '从不检查'}
];

const CRASH_DUMP_OPTIONS = [
    {id: 'none', label: '不保存'},
    {id: 'local', label: '保存到本机'}
];

const SelectSetting = ({options, value, onChange, disabled, ariaLabel}) => {
    const [open, setOpen] = useState(false);
    const wrapRef = useRef(null);
    const current = options.find(option => option.id === value) || options[0];
    const handleToggle = useCallback(() => {
        if (!disabled) setOpen(state => !state);
    }, [disabled]);
    const handleSelect = useCallback(id => () => {
        onChange(id);
        setOpen(false);
    }, [onChange]);

    return (
        <div
            ref={wrapRef}
            className={styles.selectWrap}
        >
            <button
                type="button"
                aria-label={ariaLabel}
                aria-haspopup="listbox"
                aria-expanded={open}
                className={classNames(styles.selectButton, {
                    [styles.selectButtonDisabled]: disabled
                })}
                disabled={disabled}
                onClick={handleToggle}
            >
                <span className={styles.selectValue}>{current ? current.label : ''}</span>
                <span className={classNames(styles.selectCaret, {
                    [styles.selectCaretOpen]: open
                })}>{'▾'}</span>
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
                        {option.label}
                    </div>
                ))}
            </SkyDropdownMenu>
        </div>
    );
};

SelectSetting.propTypes = {
    ariaLabel: PropTypes.string,
    disabled: PropTypes.bool,
    onChange: PropTypes.func.isRequired,
    options: PropTypes.arrayOf(PropTypes.shape({
        id: PropTypes.string.isRequired,
        label: PropTypes.string.isRequired
    })).isRequired,
    value: PropTypes.string
};

const ToggleSetting = ({label, hint, checked, disabled, onChange}) => (
    <label className={classNames(styles.toggleRow, {[styles.toggleDisabled]: disabled})}>
        <span className={styles.rowCopy}>
            <span className={styles.rowLabel}>{label}</span>
            {hint ? <span className={styles.rowHint}>{hint}</span> : null}
        </span>
        <input
            type="checkbox"
            className={styles.toggleInput}
            checked={!!checked}
            disabled={disabled}
            onChange={event => onChange(event.target.checked)}
        />
    </label>
);

ToggleSetting.propTypes = {
    checked: PropTypes.bool,
    disabled: PropTypes.bool,
    hint: PropTypes.node,
    label: PropTypes.node,
    onChange: PropTypes.func.isRequired
};

const DesktopTab = () => {
    const bridge = getDesktopBridge();
    const [settings, setSettings] = useState(null);
    const [devices, setDevices] = useState([]);
    const [deviceError, setDeviceError] = useState('');
    const [loadError, setLoadError] = useState('');

    useEffect(() => {
        if (!bridge || typeof bridge.getDesktopSettings !== 'function') {
            setLoadError(skyT("当前运行环境不是桌面端，桌面设置不可用。"));
            return;
        }
        try {
            setSettings(bridge.getDesktopSettings() || {});
        } catch (error) {
            setLoadError(skyT("读取桌面设置失败，请重启编辑器后再试。"));
        }
    }, [bridge]);

    useEffect(() => {
        if (!bridge) return undefined;
        let disposed = false;
        const load = async () => {
            try {
                const list = typeof bridge.enumerateMediaDevices === 'function' ?
                    await bridge.enumerateMediaDevices() :
                    await navigator.mediaDevices.enumerateDevices();
                if (!disposed) setDevices(Array.isArray(list) ? list : []);
            } catch (error) {
                if (!disposed) setDeviceError(String(error && error.message ? error.message : error));
            }
        };
        load();
        return () => {
            disposed = true;
        };
    }, [bridge]);

    const change = useCallback((key, value) => {
        setSettings(previous => ({...previous, [key]: value}));
        if (bridge && typeof bridge.setDesktopSetting === 'function') {
            Promise.resolve(bridge.setDesktopSetting(key, value)).catch(() => {
                // 保存失败时保留界面值，下次打开设置会重新读取磁盘值。
            });
        }
    }, [bridge]);

    const microphoneOptions = useMemo(() => {
        const options = [{id: '', label: skyT("系统默认")}];
        devices.filter(device => device.kind === 'audioinput').forEach(device => {
            options.push({
                id: device.deviceId,
                label: device.label || skyT("未命名麦克风")
            });
        });
        return options;
    }, [devices]);

    const cameraOptions = useMemo(() => {
        const options = [{id: '', label: skyT("系统默认")}];
        devices.filter(device => device.kind === 'videoinput').forEach(device => {
            options.push({
                id: device.deviceId,
                label: device.label || skyT("未命名摄像头")
            });
        });
        return options;
    }, [devices]);

    if (loadError) {
        return (
            <div className={classNames(pageStyles.windowSettings, styles.page)}>
                <div className={styles.unavailable}>{loadError}</div>
            </div>
        );
    }

    if (!settings) {
        return (
            <div className={classNames(pageStyles.windowSettings, styles.page)}>
                <div className={styles.unavailable}>{skyT("正在读取桌面设置…")}</div>
            </div>
        );
    }

    return (
        <div className={classNames(pageStyles.windowSettings, styles.page)}>
            <div className={pageStyles.windowSectionHeader}>
                <img
                    className={pageStyles.windowTabIcon}
                    src={desktopIcon}
                    draggable={false}
                    width={16}
                    height={16}
                    alt=""
                />
                {skyT("桌面设置")}
                <div className={pageStyles.windowSectionDivider} />
            </div>
            <p className={styles.intro}>
                {skyT("这些选项由 SKYEditor 桌面壳提供，Web 端不会显示；改动会立即写入桌面配置文件。")}
            </p>

            <section className={styles.section}>
                <div className={styles.sectionTitle}>{skyT("更新")}</div>
                <div className={styles.row}>
                    <div className={styles.rowCopy}>
                        <div className={styles.rowLabel}>{skyT("检查更新")}</div>
                        <div className={styles.rowHint}>
                            {settings.updateCheckerAllowed ?
                                skyT("选择接收哪一类版本更新。") :
                                skyT("当前版本未启用更新检查，因此此项固定不可用。")}
                        </div>
                    </div>
                    <SelectSetting
                        ariaLabel={skyT("检查更新")}
                        disabled={!settings.updateCheckerAllowed}
                        options={UPDATE_OPTIONS}
                        value={settings.updateChecker || 'stable'}
                        onChange={value => change('updateChecker', value)}
                    />
                </div>
            </section>

            <section className={styles.section}>
                <div className={styles.sectionTitle}>{skyT("音视频设备")}</div>
                <div className={styles.row}>
                    <div className={styles.rowCopy}>
                        <div className={styles.rowLabel}>{skyT("麦克风")}</div>
                        <div className={styles.rowHint}>{skyT("项目里的录音、音量检测等积木会使用这个输入设备。")}</div>
                    </div>
                    <SelectSetting
                        ariaLabel={skyT("麦克风")}
                        options={microphoneOptions}
                        value={settings.microphone || ''}
                        onChange={value => change('microphone', value || null)}
                    />
                </div>
                <div className={styles.row}>
                    <div className={styles.rowCopy}>
                        <div className={styles.rowLabel}>{skyT("摄像头")}</div>
                        <div className={styles.rowHint}>{skyT("视频侦测等积木会使用这个摄像头。")}</div>
                    </div>
                    <SelectSetting
                        ariaLabel={skyT("摄像头")}
                        options={cameraOptions}
                        value={settings.camera || ''}
                        onChange={value => change('camera', value || null)}
                    />
                </div>
                {deviceError ? (
                    <div className={styles.warning}>{skyT("设备列表读取失败：{p0}", {p0: deviceError})}</div>
                ) : null}
            </section>

            <section className={styles.section}>
                <div className={styles.sectionTitle}>{skyT("性能与兼容")}</div>
                <ToggleSetting
                    checked={settings.hardwareAcceleration}
                    hint={skyT("关闭后使用软件渲染；需要重启编辑器才能生效。")}
                    label={skyT("硬件加速")}
                    onChange={value => change('hardwareAcceleration', value)}
                />
                <ToggleSetting
                    checked={settings.backgroundThrottling}
                    hint={skyT("关闭后，窗口在后台时仍保持满帧运行，但会增加资源占用。")}
                    label={skyT("后台节流")}
                    onChange={value => change('backgroundThrottling', value)}
                />
                <ToggleSetting
                    checked={settings.bypassCORS}
                    hint={skyT("允许加载扩展和素材时绕过跨域限制；仅在明确需要时开启。")}
                    label={skyT("绕过 CORS")}
                    onChange={value => change('bypassCORS', value)}
                />
                <ToggleSetting
                    checked={settings.spellchecker}
                    hint={skyT("控制文本框和输入框的系统拼写检查。")}
                    label={skyT("拼写检查")}
                    onChange={value => change('spellchecker', value)}
                />
                <ToggleSetting
                    checked={settings.exitFullscreenOnEscape}
                    hint={skyT("全屏时按 Esc 退出全屏。")}
                    label={skyT("Esc 退出全屏")}
                    onChange={value => change('exitFullscreenOnEscape', value)}
                />
                <ToggleSetting
                    checked={settings.richPresence}
                    disabled={!settings.richPresenceAvailable}
                    hint={settings.richPresenceAvailable ?
                        skyT("在 Discord 等平台显示正在编辑的项目。") :
                        skyT("当前系统或环境不支持 Rich Presence。")}
                    label={'Rich Presence'}
                    onChange={value => change('richPresence', value)}
                />
            </section>

            <section className={styles.section}>
                <div className={styles.sectionTitle}>{skyT("诊断与维护")}</div>
                <div className={styles.row}>
                    <div className={styles.rowCopy}>
                        <div className={styles.rowLabel}>{skyT("崩溃转储")}</div>
                        <div className={styles.rowHint}>{skyT("崩溃时是否在本机保存转储文件；下次启动生效。")}</div>
                    </div>
                    <SelectSetting
                        ariaLabel={skyT("崩溃转储")}
                        options={CRASH_DUMP_OPTIONS}
                        value={settings.crashDumps || 'none'}
                        onChange={value => change('crashDumps', value)}
                    />
                </div>
                <div className={styles.buttonRow}>
                    <button
                        type="button"
                        className={styles.secondaryButton}
                        onClick={() => bridge && bridge.openUserData && bridge.openUserData()}
                    >
                        {skyT("打开用户数据目录")}
                    </button>
                    <button
                        type="button"
                        className={styles.secondaryButton}
                        onClick={() => bridge && bridge.openCrashDumps && bridge.openCrashDumps()}
                    >
                        {skyT("打开崩溃转储目录")}
                    </button>
                </div>
            </section>
        </div>
    );
};

export {DesktopTab};
