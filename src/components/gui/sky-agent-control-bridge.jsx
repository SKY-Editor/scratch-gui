/**
 * SKY Agent 功能卡片 · 真实编辑器控件桥
 * ---------------------------------------------------------------------------
 * 挂载在编辑器 React / Redux / Intl 上下文内：Agent 卡片通过
 * window.__SKY_EDITOR_CONTROLS__.mount(...) 提供宿主 DOM 节点与功能 id，
 * 这里用 createPortal 把设置窗口里同一套真实控件渲染进去。
 *
 * 因此卡片里的控件：
 *   - 与设置窗口使用同一套样式类、图标、文案、选项、Redux action 与持久化；
 *   - 点击直接生效，并与设置窗口 / 编辑器界面实时同步；
 *   - 不接收任何来自 AI 的样式 / 文案字段，AI 只决定显示哪个功能 id。
 */
import React, {useState, useEffect, useRef} from 'react';
import {createPortal} from 'react-dom';
import {connect} from 'react-redux';
import {FormattedMessage, defineMessages} from 'react-intl';
import PropTypes from 'prop-types';
import classNames from 'classnames';
import locales from '@turbowarp/scratch-l10n';

import settingsStyles from '../menu-bar/settings-menu.css';
import menuBarStyles from '../menu-bar/menu-bar.css';
import './sky-agent-control-bridge.css';

import {SkyDropdownMenu} from '../sky-popover/sky-popover.jsx';
import SettingsMenu from '../menu-bar/settings-menu.jsx';
import {Check, SquareColorIcon, ThemeCard} from '../../Theme/sky-editor/components/settings-window/settings-widgets.js';
import {messages, blockIcons, blockOptions, menuBarPositionOptions, tabLayoutOptions, spritePaneStyleOptions, costumePaneStyleOptions, contextMenuStyleOptions, audioEditorStyleOptions, menuBarThemeOptions, windowTabBarThemeOptions} from '../../Theme/sky-editor/components/settings-window/settings-messages.js';
import ThemeAccentControl from '../../Theme/sky-editor/components/settings-window/theme-accent-control.jsx';

import {THEME_PRESETS} from '../../lib/themes/presets.js';
import {GUI_DARK, GUI_LIGHT, BLOCKS_DARK, BLOCKS_HIGH_CONTRAST, BLOCKS_THREE} from '../../lib/themes/index.js';
import {persistTheme} from '../../lib/themes/themePersistance.js';
import {setTheme} from '../../reducers/theme.js';
import {selectLocale} from '../../reducers/locales.js';
import {setMenuBarPosition} from '../../reducers/menu-bar-position.js';
import {setTabLayout} from '../../reducers/tab-layout.js';
import {setSpritePaneStyle} from '../../reducers/sprite-pane-style.js';
import {setCostumePaneStyle} from '../../reducers/costume-pane-style.js';
import {setContextMenuStyle} from '../../reducers/context-menu-style.js';
import {setAudioEditorStyle} from '../../reducers/audio-editor-style.js';
import {setPaintEngine} from '../../reducers/paint-engine.js';
import {setUiTheme} from '../../Theme/public/ui-theme-reducer.js';
import {persistUiTheme} from '../../Theme/public/uiThemePersistance.js';
import {applyUiThemeChrome} from '../../editor-framework-core/theme-registry';

import {
    MENU_BAR_THEME_PLAIN,
    MENU_BAR_THEME_THEMED,
    WINDOW_TAB_BAR_THEME_THEMED,
    WINDOW_TAB_BAR_THEME_WHITE,
    detectMenuBarTheme,
    detectWindowTabBarTheme,
    persistMenuBarTheme,
    persistWindowTabBarTheme,
    persistMenuBarPosition,
    persistTabLayout,
    persistSpritePaneStyle,
    persistCostumePaneStyle,
    persistContextMenuStyle,
    applyContextMenuStyle,
    persistAudioEditorStyle,
    persistPaintEngine
} from '../../lib/sky-settings-store.js';

import {
    subscribeEditorControls,
    getEditorControlsSnapshot
} from './sky-agent-control-bus.js';

import threeIcon from '../menu-bar/tw-blocks-three.svg';
import lightModeIcon from '../menu-bar/tw-sun.svg';
import darkModeIcon from '../menu-bar/tw-moon.svg';
import themePaletteIcon from '../menu-bar/tw-theme-palette.svg';
import menuBarIcon from '../menu-bar/tw-menu-bar.svg';
import tabsIcon from '../menu-bar/tw-tabs.svg';
import contextMenuIcon from '../menu-bar/tw-context-menu.svg';
import layoutIcon from '../menu-bar/tw-layout.svg';
import advancedIcon from '../menu-bar/tw-advanced.svg';
import languageIcon from '../language-selector/language-icon.svg';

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
    }
});

const SpritePaneGlyph = () => (
    <svg
        className={settingsStyles.windowTabIcon}
        width={16}
        height={16}
        viewBox="0 0 16 16"
        aria-hidden="true"
    >
        <rect
            x="1.5"
            y="2.5"
            width="13"
            height="11"
            rx="2"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.3"
        />
        <path
            d="M1.5 6h13M5 6v7.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.3"
        />
    </svg>
);

const CostumePaneGlyph = () => (
    <svg
        className={settingsStyles.windowTabIcon}
        width={16}
        height={16}
        viewBox="0 0 16 16"
        aria-hidden="true"
    >
        <rect
            x="2.5"
            y="2.5"
            width="11"
            height="4.2"
            rx="1.2"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.3"
        />
        <rect
            x="2.5"
            y="9.3"
            width="11"
            height="4.2"
            rx="1.2"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.3"
        />
    </svg>
);

const SectionHeader = ({icon, label, anchor}) => (
    <div
        className={settingsStyles.windowSectionHeader}
        data-sky-embed-anchor={anchor || undefined}
    >
        {icon}
        <FormattedMessage {...label} />
        <div className={settingsStyles.windowSectionDivider} />
    </div>
);

SectionHeader.propTypes = {
    icon: PropTypes.node,
    label: PropTypes.shape({id: PropTypes.string, defaultMessage: PropTypes.string}).isRequired,
    anchor: PropTypes.string
};

/** 与设置窗口同构的下拉控件（按钮 + SkyDropdownMenu + Check） */
const SettingsDropdownControl = ({
    icon,
    label,
    options,
    value,
    onChange,
    testIdPrefix,
    renderOptionIcon,
    externalLabel
}) => {
    const [open, setOpen] = useState(false);
    const wrapRef = useRef(null);

    useEffect(() => {
        if (!open) return undefined;
        const onMouseDown = e => {
            if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
        };
        document.addEventListener('mousedown', onMouseDown);
        return () => document.removeEventListener('mousedown', onMouseDown);
    }, [open]);

    const current = options.find(option => option.id === value) || options[0];
    const renderLabel = item => {
        if (!item) return null;
        if (item.message) return <FormattedMessage {...item.message} />;
        return item.label;
    };
    const currentLabel = externalLabel !== undefined ? externalLabel : renderLabel(current);

    return (
        <React.Fragment>
            {label ? <SectionHeader icon={icon} label={label} /> : null}
            <div
                ref={wrapRef}
                className={settingsStyles.languageDropdown}
            >
                <button
                    type="button"
                    className={settingsStyles.languageDropdownButton}
                    data-testid={testIdPrefix ? `${testIdPrefix}-trigger` : undefined}
                    onClick={() => setOpen(state => !state)}
                >
                    <span>{currentLabel}</span>
                    <span
                        className={classNames(settingsStyles.languageDropdownCaret, {
                            [settingsStyles.languageDropdownCaretOpen]: open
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
                            className={settingsStyles.windowOption}
                            data-testid={testIdPrefix ? `${testIdPrefix}-option-${option.id}` : undefined}
                            onClick={() => {
                                onChange(option.id);
                                setOpen(false);
                            }}
                        >
                            <Check selected={value === option.id} />
                            {renderOptionIcon ? renderOptionIcon(option) : null}
                            {renderLabel(option)}
                        </div>
                    ))}
                </SkyDropdownMenu>
            </div>
        </React.Fragment>
    );
};

SettingsDropdownControl.propTypes = {
    icon: PropTypes.node,
    label: PropTypes.object,
    options: PropTypes.array.isRequired,
    value: PropTypes.string,
    onChange: PropTypes.func.isRequired,
    testIdPrefix: PropTypes.string,
    renderOptionIcon: PropTypes.func,
    externalLabel: PropTypes.node
};

/** 读取非 Redux 持久化设置（菜单栏 / 标签栏主题色）并监听外部变更 */
const usePersistedSkySetting = (detect, persist, eventKey) => {
    const [value, setValue] = useState(() => detect());
    useEffect(() => {
        const sync = event => {
            if (event && event.type === 'sky-settings-changed' &&
                event.detail && event.detail.key && event.detail.key !== eventKey) return;
            setValue(detect());
        };
        window.addEventListener('sky-settings-changed', sync);
        window.addEventListener('storage', sync);
        return () => {
            window.removeEventListener('sky-settings-changed', sync);
            window.removeEventListener('storage', sync);
        };
    }, [detect, eventKey]);
    const update = next => {
        persist(next);
        setValue(next);
    };
    return [value, update];
};

const EmbeddedSlice = ({theme, controlId, children}) => (
    <div
        className={classNames(settingsStyles.windowShell, 'sky-agent-settings-slice', {
            [settingsStyles.windowShellLight]: theme.gui === GUI_LIGHT
        })}
        data-sky-embed-control={controlId}
    >
        <div className={settingsStyles.windowSettings}>
            {children}
        </div>
    </div>
);

EmbeddedSlice.propTypes = {
    theme: PropTypes.object.isRequired,
    controlId: PropTypes.string.isRequired,
    children: PropTypes.node
};

const EmbeddedControlContent = props => {
    const {
        controlId,
        theme,
        uiTheme,
        locale,
        menuBarPosition,
        tabLayout,
        spritePaneStyle,
        costumePaneStyle,
        contextMenuStyle,
        audioEditorStyle,
        paintEngine,
        onChangeTheme,
        onChangeUiTheme,
        onChangeLanguage,
        onChangeMenuBarPosition,
        onChangeTabLayout,
        onChangeSpritePaneStyle,
        onChangeCostumePaneStyle,
        onChangeContextMenuStyle,
        onChangeAudioEditorStyle,
        onChangePaintEngine,
        onOpenSettings
    } = props;

    const [menuBarTheme, setMenuBarTheme] = usePersistedSkySetting(
        detectMenuBarTheme, persistMenuBarTheme, 'menuBarTheme'
    );
    const [windowTabBarTheme, setWindowTabBarTheme] = usePersistedSkySetting(
        detectWindowTabBarTheme, persistWindowTabBarTheme, 'windowTabBarTheme'
    );

    if (controlId === 'editor.openSettings') {
        return (
            <div
                className={classNames(menuBarStyles.menuBar, 'sky-agent-menubar-slice')}
                data-sky-embed-control={controlId}
                data-testid="sag-embed-settings-button"
            >
                <SettingsMenu
                    uiTheme="sky-editor"
                    canChangeTheme
                    canChangeLanguage
                    skyControlId={null}
                    embeddedTriggerTestId="sag-embed-settings-trigger"
                    onOpenSettingsWindow={tab => onOpenSettings(tab || 'account')}
                />
            </div>
        );
    }

    let content = null;

    switch (controlId) {
    case 'settings.theme.accent':
        content = (
            <ThemeAccentControl
                theme={theme}
                onChangeTheme={onChangeTheme}
                anchor={null}
                testIdPrefix="sag-embed-accent"
            />
        );
        break;
    case 'settings.theme.guiMode':
        content = (
            <React.Fragment>
                <SectionHeader
                    icon={
                        <img
                            className={settingsStyles.windowTabIcon}
                            src={themePaletteIcon}
                            draggable={false}
                            width={16}
                            height={16}
                            alt=""
                        />
                    }
                    label={messages.themeTab}
                />
                <div className={settingsStyles.themeCardRow}>
                    <ThemeCard
                        testId="sag-embed-gui-toggle"
                        selected={false}
                        onClick={() => onChangeTheme(theme.set(
                            'gui',
                            theme.gui === GUI_DARK ? GUI_LIGHT : GUI_DARK
                        ))}
                        icon={
                            <img
                                src={theme.gui === GUI_DARK ? lightModeIcon : darkModeIcon}
                                className={theme.gui === GUI_DARK ? undefined : settingsStyles.themeCardIconInvert}
                                draggable={false}
                                width={24}
                                height={24}
                                alt=""
                            />
                        }
                        label={
                            theme.gui === GUI_DARK ? (
                                <FormattedMessage
                                    defaultMessage="Switch To Light Mode"
                                    description="Menu item to change color scheme to light (it is currently dark)"
                                    id="tw.darkMode"
                                />
                            ) : (
                                <FormattedMessage
                                    defaultMessage="Switch To Dark Mode"
                                    description="Menu item to change color scheme to dark (it is currently light)"
                                    id="tw.lightMode"
                                />
                            )
                        }
                    />
                </div>
            </React.Fragment>
        );
        break;
    case 'settings.theme.preset':
        content = (
            <div className={settingsStyles.themeCardRow}>
                {THEME_PRESETS.map(preset => (
                    <ThemeCard
                        key={preset.id}
                        testId={`sag-embed-preset-${preset.id}`}
                        selected={uiTheme === preset.id}
                        onClick={() => onChangeUiTheme(preset.id)}
                        icon={<SquareColorIcon color={preset.iconColor} />}
                        label={<span>{preset.name}</span>}
                    />
                ))}
            </div>
        );
        break;
    case 'settings.theme.blocks':
        content = (
            <React.Fragment>
                <SectionHeader
                    icon={
                        <img
                            className={settingsStyles.windowTabIcon}
                            src={threeIcon}
                            draggable={false}
                            width={16}
                            height={16}
                            alt=""
                        />
                    }
                    label={messages.blocksTab}
                />
                <div className={settingsStyles.themeCardRow}>
                    {[BLOCKS_THREE, BLOCKS_HIGH_CONTRAST, BLOCKS_DARK].map(id => (
                        <ThemeCard
                            key={id}
                            testId={`sag-embed-block-${id}`}
                            selected={theme.blocks === id}
                            onClick={() => onChangeTheme(theme.set('blocks', id))}
                            icon={
                                <img
                                    src={blockIcons[id]}
                                    draggable={false}
                                    width={24}
                                    height={24}
                                    alt=""
                                />
                            }
                            label={<FormattedMessage {...blockOptions[id]} />}
                        />
                    ))}
                </div>
            </React.Fragment>
        );
        break;
    case 'settings.theme.menuBar':
        content = (
            <SettingsDropdownControl
                icon={
                    <img
                        className={settingsStyles.windowTabIcon}
                        src={menuBarIcon}
                        draggable={false}
                        width={16}
                        height={16}
                        alt=""
                    />
                }
                label={messages.menuBarThemeLabel}
                options={[
                    {id: MENU_BAR_THEME_THEMED, message: menuBarThemeOptions.themed},
                    {id: MENU_BAR_THEME_PLAIN, message: menuBarThemeOptions.plain}
                ]}
                value={menuBarTheme}
                onChange={setMenuBarTheme}
                testIdPrefix="sag-embed-menu-bar-theme"
            />
        );
        break;
    case 'settings.theme.windowTabBar':
        content = (
            <SettingsDropdownControl
                icon={
                    <img
                        className={settingsStyles.windowTabIcon}
                        src={tabsIcon}
                        draggable={false}
                        width={16}
                        height={16}
                        alt=""
                    />
                }
                label={messages.windowTabBarThemeLabel}
                options={[
                    {id: WINDOW_TAB_BAR_THEME_THEMED, message: windowTabBarThemeOptions.themed},
                    {id: WINDOW_TAB_BAR_THEME_WHITE, message: windowTabBarThemeOptions.white}
                ]}
                value={windowTabBarTheme}
                onChange={setWindowTabBarTheme}
                testIdPrefix="sag-embed-window-tab-theme"
            />
        );
        break;
    case 'settings.layout.menuBarPosition':
        content = (
            <SettingsDropdownControl
                icon={
                    <img
                        className={settingsStyles.windowTabIcon}
                        src={menuBarIcon}
                        draggable={false}
                        width={16}
                        height={16}
                        alt=""
                    />
                }
                label={messages.menuBarPositionLabel}
                options={[
                    {id: 'left', message: menuBarPositionOptions.left},
                    {id: 'center', message: menuBarPositionOptions.center}
                ]}
                value={menuBarPosition}
                onChange={onChangeMenuBarPosition}
                testIdPrefix="sag-embed-menu-position"
            />
        );
        break;
    case 'settings.layout.tabLayout':
        content = (
            <SettingsDropdownControl
                icon={
                    <img
                        className={settingsStyles.windowTabIcon}
                        src={tabsIcon}
                        draggable={false}
                        width={16}
                        height={16}
                        alt=""
                    />
                }
                label={messages.tabLayoutLabel}
                options={[
                    {id: 'vertical', message: tabLayoutOptions.vertical},
                    {id: 'horizontal', message: tabLayoutOptions.horizontal}
                ]}
                value={tabLayout}
                onChange={onChangeTabLayout}
                testIdPrefix="sag-embed-tab-layout"
            />
        );
        break;
    case 'settings.layout.spritePaneStyle':
        content = (
            <SettingsDropdownControl
                icon={<SpritePaneGlyph />}
                label={messages.spritePaneStyleLabel}
                options={[
                    {id: 'scratch', message: spritePaneStyleOptions.scratch},
                    {id: 'se', message: spritePaneStyleOptions.se}
                ]}
                value={spritePaneStyle}
                onChange={onChangeSpritePaneStyle}
                testIdPrefix="sag-embed-sprite-pane"
            />
        );
        break;
    case 'settings.layout.costumePaneStyle':
        content = (
            <SettingsDropdownControl
                icon={<CostumePaneGlyph />}
                label={messages.costumePaneStyleLabel}
                options={[
                    {id: 'scratch', message: costumePaneStyleOptions.scratch},
                    {id: 'se', message: costumePaneStyleOptions.se}
                ]}
                value={costumePaneStyle}
                onChange={onChangeCostumePaneStyle}
                testIdPrefix="sag-embed-costume-pane"
            />
        );
        break;
    case 'settings.layout.contextMenuStyle':
        content = (
            <SettingsDropdownControl
                icon={
                    <img
                        className={settingsStyles.windowTabIcon}
                        src={contextMenuIcon}
                        draggable={false}
                        width={16}
                        height={16}
                        alt=""
                    />
                }
                label={messages.contextMenuStyleLabel}
                options={[
                    {id: 'tw', message: contextMenuStyleOptions.tw},
                    {id: 'se', message: contextMenuStyleOptions.se}
                ]}
                value={contextMenuStyle}
                onChange={onChangeContextMenuStyle}
                testIdPrefix="sag-embed-context-menu"
            />
        );
        break;
    case 'settings.advancedFeatures.audioEditorStyle':
        content = (
            <SettingsDropdownControl
                icon={
                    <img
                        className={settingsStyles.windowTabIcon}
                        src={layoutIcon}
                        draggable={false}
                        width={16}
                        height={16}
                        alt=""
                    />
                }
                label={messages.audioEditorStyleLabel}
                options={[
                    {id: 'scratch', message: audioEditorStyleOptions.scratch},
                    {id: 'advanced', message: audioEditorStyleOptions.advanced}
                ]}
                value={audioEditorStyle}
                onChange={onChangeAudioEditorStyle}
                testIdPrefix="sag-embed-audio-editor"
            />
        );
        break;
    case 'settings.advancedFeatures.paintEngine':
        content = (
            <SettingsDropdownControl
                icon={
                    <img
                        className={settingsStyles.windowTabIcon}
                        src={advancedIcon}
                        draggable={false}
                        width={16}
                        height={16}
                        alt=""
                    />
                }
                label={paintMessages.label}
                options={[
                    {id: 'scratch', message: paintMessages.scratch},
                    {id: 'sky', message: paintMessages.sky}
                ]}
                value={paintEngine}
                onChange={onChangePaintEngine}
                testIdPrefix="sag-embed-paint-engine"
            />
        );
        break;
    case 'settings.language.locale': {
        const localeOptions = Object.keys(locales).map(code => ({
            id: code,
            label: locales[code].name
        }));
        const currentLanguageName = locales[locale] ? locales[locale].name : locale;
        content = (
            <SettingsDropdownControl
                icon={
                    <img
                        className={settingsStyles.windowTabIcon}
                        src={languageIcon}
                        draggable={false}
                        width={16}
                        height={16}
                        alt=""
                    />
                }
                label={messages.languageTab}
                options={localeOptions}
                value={locale}
                externalLabel={currentLanguageName}
                onChange={onChangeLanguage}
                testIdPrefix="sag-embed-language"
            />
        );
        break;
    }
    default:
        content = null;
    }

    if (!content) return null;

    return (
        <EmbeddedSlice theme={theme} controlId={controlId}>
            {content}
        </EmbeddedSlice>
    );
};

EmbeddedControlContent.propTypes = {
    controlId: PropTypes.string.isRequired,
    theme: PropTypes.object.isRequired,
    uiTheme: PropTypes.string,
    locale: PropTypes.string,
    menuBarPosition: PropTypes.string,
    tabLayout: PropTypes.string,
    spritePaneStyle: PropTypes.string,
    costumePaneStyle: PropTypes.string,
    contextMenuStyle: PropTypes.string,
    audioEditorStyle: PropTypes.string,
    paintEngine: PropTypes.string,
    onChangeTheme: PropTypes.func.isRequired,
    onChangeUiTheme: PropTypes.func.isRequired,
    onChangeLanguage: PropTypes.func.isRequired,
    onChangeMenuBarPosition: PropTypes.func.isRequired,
    onChangeTabLayout: PropTypes.func.isRequired,
    onChangeSpritePaneStyle: PropTypes.func.isRequired,
    onChangeCostumePaneStyle: PropTypes.func.isRequired,
    onChangeContextMenuStyle: PropTypes.func.isRequired,
    onChangeAudioEditorStyle: PropTypes.func.isRequired,
    onChangePaintEngine: PropTypes.func.isRequired,
    onOpenSettings: PropTypes.func.isRequired
};

const mapStateToProps = state => ({
    theme: state.scratchGui.theme.theme,
    uiTheme: state.scratchGui.uiTheme,
    locale: state.locales.locale,
    menuBarPosition: state.scratchGui.menuBarPosition,
    tabLayout: state.scratchGui.tabLayout,
    spritePaneStyle: state.scratchGui.spritePaneStyle,
    costumePaneStyle: state.scratchGui.costumePaneStyle,
    contextMenuStyle: state.scratchGui.contextMenuStyle,
    audioEditorStyle: state.scratchGui.audioEditorStyle,
    paintEngine: state.scratchGui.paintEngine
});

const mapDispatchToProps = dispatch => ({
    onChangeTheme: theme => {
        dispatch(setTheme(theme));
        persistTheme(theme);
    },
    onChangeUiTheme: themeId => {
        dispatch(setUiTheme(themeId));
        persistUiTheme(themeId);
        applyUiThemeChrome(themeId);
    },
    onChangeLanguage: locale => {
        dispatch(selectLocale(locale));
    },
    onChangeMenuBarPosition: position => {
        dispatch(setMenuBarPosition(position));
        persistMenuBarPosition(position);
    },
    onChangeTabLayout: layout => {
        dispatch(setTabLayout(layout));
        persistTabLayout(layout);
    },
    onChangeSpritePaneStyle: style => {
        dispatch(setSpritePaneStyle(style));
        persistSpritePaneStyle(style);
    },
    onChangeCostumePaneStyle: style => {
        dispatch(setCostumePaneStyle(style));
        persistCostumePaneStyle(style);
    },
    onChangeContextMenuStyle: style => {
        dispatch(setContextMenuStyle(style));
        persistContextMenuStyle(style);
        applyContextMenuStyle(style);
    },
    onChangeAudioEditorStyle: style => {
        dispatch(setAudioEditorStyle(style));
        persistAudioEditorStyle(style);
    },
    onChangePaintEngine: engine => {
        dispatch(setPaintEngine(engine));
        persistPaintEngine(engine);
    },
    onOpenSettings: tab => {
        document.dispatchEvent(new CustomEvent('sky-open-settings', {
            detail: {tab: tab || 'account', anchor: ''}
        }));
    }
});

const ConnectedEmbeddedControl = connect(mapStateToProps, mapDispatchToProps)(EmbeddedControlContent);

/** 常驻编辑器根部的桥组件：只渲染各个挂载点的 Portal，不产生额外 DOM */
const SkyAgentControlBridge = () => {
    const [slots, setSlots] = useState(() => getEditorControlsSnapshot());
    useEffect(() => {
        const sync = () => setSlots(getEditorControlsSnapshot());
        sync();
        return subscribeEditorControls(sync);
    }, []);
    return (
        <React.Fragment>
            {slots.map(slot => (
                slot && slot.host
                    ? createPortal(
                        <ConnectedEmbeddedControl
                            key={slot.slotId}
                            controlId={slot.controlId}
                        />,
                        slot.host,
                        slot.slotId
                    )
                    : null
            ))}
        </React.Fragment>
    );
};

export default SkyAgentControlBridge;