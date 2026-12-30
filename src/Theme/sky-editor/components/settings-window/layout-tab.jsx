/**
 * LayoutTab —— 设置窗口页面（layout-tab.jsx）。
 * 2026-11-18 刀7 自 settings-window.jsx 拆出；由 SettingsWindow 壳按 tab 渲染，
 * intl / 页面级 props 由壳透传，接口与拆分前一致。
 */
import React, {useState, useEffect, useRef} from 'react';
import {FormattedMessage} from 'react-intl';
import PropTypes from 'prop-types';
import classNames from 'classnames';
import styles from '../../../../components/menu-bar/settings-menu.css';
import {messages, menuBarPositionOptions, windowButtonStyleOptions, tabLayoutOptions, editorUiLayoutOptions, spritePaneStyleOptions, costumePaneStyleOptions, contextMenuStyleOptions, categoryIconStyleOptions, startupPageOptions} from './settings-messages';
import {Check} from './settings-widgets';
import {
    detectWindowButtonStyle,
    persistWindowButtonStyle,
    detectStartupPage,
    persistStartupPage,
    SKY_FOLDER_MODE_NAME,
    SKY_FOLDER_MODE_NATIVE,
    detectSkyFolderMode,
    applySkyFolderMode
} from '../../../../lib/sky-settings-store.js';
import skyFolderDialog from '../../../../components/gui/sky-folder-dialog-bridge.js';
import {SkyDropdownMenu} from '../../../../components/sky-popover/sky-popover.jsx';
import check from '../../../../components/menu-bar/check.svg';
import desktopIcon from '../../../../components/menu-bar/tw-desktop-icon.svg';
import menuBarIcon from '../../../../components/menu-bar/tw-menu-bar.svg';
import tabsIcon from '../../../../components/menu-bar/tw-tabs.svg';
import contextMenuIcon from '../../../../components/menu-bar/tw-context-menu.svg';
import folderIcon from '../../../../addons/addons/folders/folder.svg';
import {t as skyT} from '../../lib/i18n.js';


const LayoutTab = ({
    menuBarPosition,
    onChangeMenuBarPosition,
    tabLayout,
    onChangeTabLayout,
    editorUiLayout,
    onChangeEditorUiLayout,
    spritePaneStyle,
    onChangeSpritePaneStyle,
    costumePaneStyle,
    onChangeCostumePaneStyle,
    contextMenuStyle,
    onChangeContextMenuStyle,
    categoryIconStyle,
    onChangeCategoryIconStyle
}) => {
    const [positionMenuOpen, setPositionMenuOpen] = useState(false);
    const positionMenuRef = useRef(null);
    const [tabLayoutMenuOpen, setTabLayoutMenuOpen] = useState(false);
    const tabLayoutMenuRef = useRef(null);
    const [editorUiLayoutOpen, setEditorUiLayoutOpen] = useState(false);
    const editorUiLayoutRef = useRef(null);
    const [spritePaneStyleOpen, setSpritePaneStyleOpen] = useState(false);
    const spritePaneStyleRef = useRef(null);
    const [costumePaneStyleOpen, setCostumePaneStyleOpen] = useState(false);
    const costumePaneStyleRef = useRef(null);
    const [contextMenuStyleOpen, setContextMenuStyleOpen] = useState(false);
    const contextMenuStyleRef = useRef(null);
    const [windowButtonStyle, setWindowButtonStyle] = useState(() => detectWindowButtonStyle());
    const [windowButtonStyleOpen, setWindowButtonStyleOpen] = useState(false);
    const windowButtonStyleRef = useRef(null);
    const [startupPage, setStartupPage] = useState(() => detectStartupPage());
    const [startupPageOpen, setStartupPageOpen] = useState(false);
    const startupPageRef = useRef(null);
    const [skyFolderMode, setSkyFolderMode] = useState(() => detectSkyFolderMode());

    useEffect(() => {
        if (!positionMenuOpen && !tabLayoutMenuOpen && !editorUiLayoutOpen && !spritePaneStyleOpen &&
            !costumePaneStyleOpen && !contextMenuStyleOpen && !windowButtonStyleOpen && !startupPageOpen) return undefined;
        const handleMouseDown = e => {
            if (positionMenuRef.current && !positionMenuRef.current.contains(e.target)) {
                setPositionMenuOpen(false);
            }
            if (tabLayoutMenuRef.current && !tabLayoutMenuRef.current.contains(e.target)) {
                setTabLayoutMenuOpen(false);
            }
            if (editorUiLayoutRef.current && !editorUiLayoutRef.current.contains(e.target)) {
                setEditorUiLayoutOpen(false);
            }
            if (spritePaneStyleRef.current && !spritePaneStyleRef.current.contains(e.target)) {
                setSpritePaneStyleOpen(false);
            }
            if (costumePaneStyleRef.current && !costumePaneStyleRef.current.contains(e.target)) {
                setCostumePaneStyleOpen(false);
            }
            if (contextMenuStyleRef.current && !contextMenuStyleRef.current.contains(e.target)) {
                setContextMenuStyleOpen(false);
            }
            if (windowButtonStyleRef.current && !windowButtonStyleRef.current.contains(e.target)) {
                setWindowButtonStyleOpen(false);
            }
            if (startupPageRef.current && !startupPageRef.current.contains(e.target)) {
                setStartupPageOpen(false);
            }
        };
        document.addEventListener('mousedown', handleMouseDown);
        return () => document.removeEventListener('mousedown', handleMouseDown);
    }, [positionMenuOpen, tabLayoutMenuOpen, editorUiLayoutOpen, spritePaneStyleOpen, costumePaneStyleOpen, contextMenuStyleOpen, windowButtonStyleOpen, startupPageOpen]);

    const positionOptions = [
        {id: 'left', message: menuBarPositionOptions.left},
        {id: 'center', message: menuBarPositionOptions.center}
    ];
    const currentPosition = positionOptions.find(o => o.id === menuBarPosition) ||
        positionOptions[1];

    const tabLayoutOptionsList = [
        {id: 'vertical', message: tabLayoutOptions.vertical},
        {id: 'horizontal', message: tabLayoutOptions.horizontal}
    ];
    const currentTabLayout = tabLayoutOptionsList.find(o => o.id === tabLayout) ||
        tabLayoutOptionsList[0];

    const editorUiLayoutOptionsList = [
        {id: 'turbowarp', message: editorUiLayoutOptions.turbowarp},
        {id: 'gandi3', message: editorUiLayoutOptions.gandi3}
    ];
    const currentEditorUiLayout = editorUiLayoutOptionsList.find(o => o.id === editorUiLayout) ||
        editorUiLayoutOptionsList[0];

    const spritePaneStyleOptionsList = [
        {id: 'scratch', message: spritePaneStyleOptions.scratch},
        {id: 'se', message: spritePaneStyleOptions.se}
    ];
    const currentSpritePaneStyle = spritePaneStyleOptionsList.find(o => o.id === spritePaneStyle) ||
        spritePaneStyleOptionsList[0];

    const costumePaneStyleOptionsList = [
        {id: 'scratch', message: costumePaneStyleOptions.scratch},
        {id: 'se', message: costumePaneStyleOptions.se}
    ];
    const currentCostumePaneStyle = costumePaneStyleOptionsList.find(o => o.id === costumePaneStyle) ||
        costumePaneStyleOptionsList[0];

    const contextMenuStyleOptionsList = [
        {id: 'tw', message: contextMenuStyleOptions.tw},
        {id: 'se', message: contextMenuStyleOptions.se}
    ];
    const currentContextMenuStyle = contextMenuStyleOptionsList.find(o => o.id === contextMenuStyle) ||
        contextMenuStyleOptionsList[0];

    const windowButtonStyleOptionsList = [
        {id: 'windows', message: windowButtonStyleOptions.windows},
        {id: 'mac', message: windowButtonStyleOptions.mac}
    ];
    const currentWindowButtonStyle = windowButtonStyleOptionsList.find(o => o.id === windowButtonStyle) ||
        windowButtonStyleOptionsList[0];

    const startupPageOptionsList = [
        {id: 'home', message: startupPageOptions.home},
        {id: 'new', message: startupPageOptions.newProject},
        {id: 'last', message: startupPageOptions.lastProject}
    ];
    const currentStartupPage = startupPageOptionsList.find(o => o.id === startupPage) ||
        startupPageOptionsList[0];

    const isNativeSkyFolderMode = skyFolderMode === SKY_FOLDER_MODE_NATIVE;

    const handleToggleSkyFolderMode = async () => {
        const nextMode = isNativeSkyFolderMode ? SKY_FOLDER_MODE_NAME : SKY_FOLDER_MODE_NATIVE;
        const enabling = nextMode === SKY_FOLDER_MODE_NATIVE;
        const warning = enabling ? messages.skyFolderModeWarningEnable : messages.skyFolderModeWarningDisable;
        let confirmed = false;
        try {
            confirmed = await skyFolderDialog.confirm({
                title: messages.skyFolderModeWarningTitle.defaultMessage,
                message: warning.defaultMessage,
                confirmText: skyT("继续切换"),
                cancelText: skyT("取消"),
                height: 360
            });
        } catch (error) {
            confirmed = false;
        }
        if (!confirmed) return;
        setSkyFolderMode(nextMode);
        applySkyFolderMode(nextMode);
    };

    return (
        <div className={styles.windowSettings}>
            <div
                className={styles.windowSectionHeader}
                data-settings-anchor="layout-menubar-position"
            >
                <img
                    className={styles.windowTabIcon}
                    src={menuBarIcon}
                    draggable={false}
                    width={16}
                    height={16}
                    alt=""
                />
                <FormattedMessage {...messages.menuBarPositionLabel} />
                <div className={styles.windowSectionDivider} />
            </div>
            <div
                ref={positionMenuRef}
                className={styles.languageDropdown}
            >
                <button
                    className={styles.languageDropdownButton}
                    onClick={() => setPositionMenuOpen(open => !open)}
                >
                    <span><FormattedMessage {...currentPosition.message} /></span>
                    <span
                        className={classNames(styles.languageDropdownCaret, {
                            [styles.languageDropdownCaretOpen]: positionMenuOpen
                        })}
                    >
                        {'▾'}
                    </span>
                </button>
                <SkyDropdownMenu
                        open={positionMenuOpen}
                        anchorRef={positionMenuRef}
                    >

                        {positionOptions.map(option => (
                            <div
                                key={option.id}
                                className={styles.windowOption}
                                // eslint-disable-next-line react/jsx-no-bind
                                onClick={() => {
                                    onChangeMenuBarPosition(option.id);
                                    setPositionMenuOpen(false);
                                }}
                            >
                                <Check selected={menuBarPosition === option.id} />
                                <FormattedMessage {...option.message} />
                            </div>
                        ))}
                                        </SkyDropdownMenu>
            </div>
            <div
                className={styles.windowSectionHeader}
                data-settings-anchor="layout-tab-layout"
            >
                <img
                    className={styles.windowTabIcon}
                    src={tabsIcon}
                    draggable={false}
                    width={16}
                    height={16}
                    alt=""
                />
                <FormattedMessage {...messages.tabLayoutLabel} />
                <div className={styles.windowSectionDivider} />
            </div>
            <div
                ref={tabLayoutMenuRef}
                className={styles.languageDropdown}
            >
                <button
                    className={styles.languageDropdownButton}
                    onClick={() => setTabLayoutMenuOpen(open => !open)}
                >
                    <span><FormattedMessage {...currentTabLayout.message} /></span>
                    <span
                        className={classNames(styles.languageDropdownCaret, {
                            [styles.languageDropdownCaretOpen]: tabLayoutMenuOpen
                        })}
                    >
                        {'▾'}
                    </span>
                </button>
                <SkyDropdownMenu
                        open={tabLayoutMenuOpen}
                        anchorRef={tabLayoutMenuRef}
                    >

                        {tabLayoutOptionsList.map(option => (
                            <div
                                key={option.id}
                                className={styles.windowOption}
                                // eslint-disable-next-line react/jsx-no-bind
                                onClick={() => {
                                    onChangeTabLayout(option.id);
                                    setTabLayoutMenuOpen(false);
                                }}
                            >
                                <Check selected={tabLayout === option.id} />
                                <FormattedMessage {...option.message} />
                            </div>
                        ))}
                                        </SkyDropdownMenu>
            </div>
            <div
                className={styles.windowSectionHeader}
                data-settings-anchor="layout-editor-ui-layout"
            >
                <svg
                    className={styles.windowTabIcon}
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
                        d="M5.7 2.5v11M10.3 2.5v11"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.3"
                    />
                </svg>
                <FormattedMessage {...messages.editorUiLayoutLabel} />
                <div className={styles.windowSectionDivider} />
            </div>
            <div
                ref={editorUiLayoutRef}
                className={styles.languageDropdown}
            >
                <button
                    className={styles.languageDropdownButton}
                    onClick={() => setEditorUiLayoutOpen(open => !open)}
                >
                    <span><FormattedMessage {...currentEditorUiLayout.message} /></span>
                    <span
                        className={classNames(styles.languageDropdownCaret, {
                            [styles.languageDropdownCaretOpen]: editorUiLayoutOpen
                        })}
                    >
                        {'▾'}
                    </span>
                </button>
                <SkyDropdownMenu
                    open={editorUiLayoutOpen}
                    anchorRef={editorUiLayoutRef}
                >
                    {editorUiLayoutOptionsList.map(option => (
                        <div
                            key={option.id}
                            className={styles.windowOption}
                            // eslint-disable-next-line react/jsx-no-bind
                            onClick={() => {
                                onChangeEditorUiLayout(option.id);
                                setEditorUiLayoutOpen(false);
                            }}
                        >
                            <Check selected={(editorUiLayout || 'turbowarp') === option.id} />
                            <FormattedMessage {...option.message} />
                        </div>
                    ))}
                </SkyDropdownMenu>
            </div>
            <div
                className={styles.windowSectionHeader}
                data-settings-anchor="layout-sprite-pane"
            >
                <svg
                    className={styles.windowTabIcon}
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
                <FormattedMessage {...messages.spritePaneStyleLabel} />
                <div className={styles.windowSectionDivider} />
            </div>
            <div
                ref={spritePaneStyleRef}
                className={styles.languageDropdown}
            >
                <button
                    className={styles.languageDropdownButton}
                    onClick={() => setSpritePaneStyleOpen(open => !open)}
                >
                    <span><FormattedMessage {...currentSpritePaneStyle.message} /></span>
                    <span
                        className={classNames(styles.languageDropdownCaret, {
                            [styles.languageDropdownCaretOpen]: spritePaneStyleOpen
                        })}
                    >
                        {'▾'}
                    </span>
                </button>
                <SkyDropdownMenu
                    open={spritePaneStyleOpen}
                    anchorRef={spritePaneStyleRef}
                >
                    {spritePaneStyleOptionsList.map(option => (
                        <div
                            key={option.id}
                            className={styles.windowOption}
                            // eslint-disable-next-line react/jsx-no-bind
                            onClick={() => {
                                onChangeSpritePaneStyle(option.id);
                                setSpritePaneStyleOpen(false);
                            }}
                        >
                            <Check selected={spritePaneStyle === option.id} />
                            <FormattedMessage {...option.message} />
                        </div>
                    ))}
                </SkyDropdownMenu>
            </div>
            <div
                className={styles.windowSectionHeader}
                data-settings-anchor="layout-costume-pane"
            >
                <svg
                    className={styles.windowTabIcon}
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
                <FormattedMessage {...messages.costumePaneStyleLabel} />
                <div className={styles.windowSectionDivider} />
            </div>
            <div
                ref={costumePaneStyleRef}
                className={styles.languageDropdown}
            >
                <button
                    className={styles.languageDropdownButton}
                    onClick={() => setCostumePaneStyleOpen(open => !open)}
                >
                    <span><FormattedMessage {...currentCostumePaneStyle.message} /></span>
                    <span
                        className={classNames(styles.languageDropdownCaret, {
                            [styles.languageDropdownCaretOpen]: costumePaneStyleOpen
                        })}
                    >
                        {'▾'}
                    </span>
                </button>
                <SkyDropdownMenu
                    open={costumePaneStyleOpen}
                    anchorRef={costumePaneStyleRef}
                >
                    {costumePaneStyleOptionsList.map(option => (
                        <div
                            key={option.id}
                            className={styles.windowOption}
                            // eslint-disable-next-line react/jsx-no-bind
                            onClick={() => {
                                onChangeCostumePaneStyle(option.id);
                                setCostumePaneStyleOpen(false);
                            }}
                        >
                            <Check selected={costumePaneStyle === option.id} />
                            <FormattedMessage {...option.message} />
                        </div>
                    ))}
                </SkyDropdownMenu>
            </div>
            <div
                className={styles.windowSectionHeader}
                data-settings-anchor="layout-startup-page"
            >
                <svg
                    className={styles.windowTabIcon}
                    width={16}
                    height={16}
                    viewBox="0 0 16 16"
                    aria-hidden="true"
                >
                    <path
                        d="M4.6 2.8a.8.8 0 0 1 1.22-.68l7.1 4.6a.8.8 0 0 1 0 1.36l-7.1 4.6A.8.8 0 0 1 4.6 12z"
                        fill="currentColor"
                    />
                </svg>
                <FormattedMessage {...messages.startupPageLabel} />
                <div className={styles.windowSectionDivider} />
            </div>
            <div
                ref={startupPageRef}
                className={styles.languageDropdown}
            >
                <button
                    className={styles.languageDropdownButton}
                    onClick={() => setStartupPageOpen(open => !open)}
                >
                    <span><FormattedMessage {...currentStartupPage.message} /></span>
                    <span
                        className={classNames(styles.languageDropdownCaret, {
                            [styles.languageDropdownCaretOpen]: startupPageOpen
                        })}
                    >
                        {'▾'}
                    </span>
                </button>
                <SkyDropdownMenu
                        open={startupPageOpen}
                        anchorRef={startupPageRef}
                    >

                        {startupPageOptionsList.map(option => (
                            <div
                                key={option.id}
                                className={styles.windowOption}
                                // eslint-disable-next-line react/jsx-no-bind
                                onClick={() => {
                                    setStartupPage(option.id);
                                    persistStartupPage(option.id);
                                    setStartupPageOpen(false);
                                }}
                            >
                                <Check selected={startupPage === option.id} />
                                <FormattedMessage {...option.message} />
                            </div>
                        ))}
                                        </SkyDropdownMenu>
            </div>
            <div
                className={styles.windowSectionHeader}
                data-settings-anchor="layout-context-menu"
            >
                <img
                    className={styles.windowTabIcon}
                    src={contextMenuIcon}
                    draggable={false}
                    width={16}
                    height={16}
                    alt=""
                />
                <FormattedMessage {...messages.contextMenuStyleLabel} />
                <div className={styles.windowSectionDivider} />
            </div>
            <div
                ref={contextMenuStyleRef}
                className={styles.languageDropdown}
            >
                <button
                    className={styles.languageDropdownButton}
                    onClick={() => setContextMenuStyleOpen(open => !open)}
                >
                    <span><FormattedMessage {...currentContextMenuStyle.message} /></span>
                    <span
                        className={classNames(styles.languageDropdownCaret, {
                            [styles.languageDropdownCaretOpen]: contextMenuStyleOpen
                        })}
                    >
                        {'▾'}
                    </span>
                </button>
                <SkyDropdownMenu
                        open={contextMenuStyleOpen}
                        anchorRef={contextMenuStyleRef}
                    >

                        {contextMenuStyleOptionsList.map(option => (
                            <div
                                key={option.id}
                                className={styles.windowOption}
                                // eslint-disable-next-line react/jsx-no-bind
                                onClick={() => {
                                    onChangeContextMenuStyle(option.id);
                                    setContextMenuStyleOpen(false);
                                }}
                            >
                                <Check selected={contextMenuStyle === option.id} />
                                <FormattedMessage {...option.message} />
                            </div>
                        ))}
                                        </SkyDropdownMenu>
            </div>
            <div
                className={styles.windowSectionHeader}
                data-settings-anchor="layout-window-buttons"
            >
                <img
                    className={styles.windowTabIcon}
                    src={desktopIcon}
                    draggable={false}
                    width={16}
                    height={16}
                    alt=""
                />
                <FormattedMessage {...messages.windowButtonStyleLabel} />
                <div className={styles.windowSectionDivider} />
            </div>
            <div
                ref={windowButtonStyleRef}
                className={styles.languageDropdown}
            >
                <button
                    className={styles.languageDropdownButton}
                    onClick={() => setWindowButtonStyleOpen(open => !open)}
                >
                    <span><FormattedMessage {...currentWindowButtonStyle.message} /></span>
                    <span
                        className={classNames(styles.languageDropdownCaret, {
                            [styles.languageDropdownCaretOpen]: windowButtonStyleOpen
                        })}
                    >
                        {'▾'}
                    </span>
                </button>
                <SkyDropdownMenu
                        open={windowButtonStyleOpen}
                        anchorRef={windowButtonStyleRef}
                    >

                        {windowButtonStyleOptionsList.map(option => (
                            <div
                                key={option.id}
                                className={styles.windowOption}
                                onClick={() => {
                                    setWindowButtonStyle(option.id);
                                    persistWindowButtonStyle(option.id);
                                    setWindowButtonStyleOpen(false);
                                }}
                            >
                                <Check selected={windowButtonStyle === option.id} />
                                <FormattedMessage {...option.message} />
                            </div>
                        ))}
                                        </SkyDropdownMenu>
            </div>
            <div
                className={styles.windowSectionHeader}
                data-settings-anchor="layout-category-icons"
            >
                <svg
                    className={styles.windowTabIcon}
                    width={16}
                    height={16}
                    viewBox="0 0 16 16"
                    aria-hidden="true"
                >
                    <circle
                        cx="8"
                        cy="8"
                        r="6"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.3"
                    />
                    <circle
                        cx="8"
                        cy="8"
                        r="2.2"
                        fill="currentColor"
                    />
                </svg>
                <FormattedMessage {...messages.categoryIconStyleLabel} />
                <div className={styles.windowSectionDivider} />
            </div>
            <div className={styles.skyFolderModeRow}>
                <button
                    aria-label={messages.categoryIconStyleLabel.defaultMessage}
                    aria-pressed={categoryIconStyle === 'modern'}
                    className={classNames(styles.skyFolderModeToggle, {
                        [styles.skyFolderModeToggleOn]: categoryIconStyle === 'modern'
                    })}
                    data-category-icon-style={categoryIconStyle}
                    onClick={() => onChangeCategoryIconStyle(
                        categoryIconStyle === 'modern' ? 'classic' : 'modern'
                    )}
                    type="button"
                >
                    <strong><FormattedMessage
                        {...(categoryIconStyle === 'modern'
                            ? categoryIconStyleOptions.modern
                            : categoryIconStyleOptions.classic)}
                    /></strong>
                </button>
            </div>
            <div className={styles.windowSectionHeader}>
                <img
                    className={styles.windowTabIcon}
                    src={folderIcon}
                    draggable={false}
                    width={16}
                    height={16}
                    alt=""
                />
                <FormattedMessage {...messages.skyFolderModeLabel} />
                <div className={styles.windowSectionDivider} />
            </div>
            <div className={styles.skyFolderModeRow}>
                <button
                    aria-label={messages.skyFolderModeLabel.defaultMessage}
                    aria-pressed={isNativeSkyFolderMode}
                    className={classNames(styles.skyFolderModeToggle, {
                        [styles.skyFolderModeToggleOn]: isNativeSkyFolderMode
                    })}
                    onClick={handleToggleSkyFolderMode}
                    type="button"
                >
                    <strong><FormattedMessage
                        {...(isNativeSkyFolderMode ? messages.skyFolderModeOn : messages.skyFolderModeOff)}
                    /></strong>
                </button>
            </div>
            <div className={styles.skyFolderModeHelp}>
                <div><FormattedMessage {...messages.skyFolderModeNativeHelp} /></div>
                <div><FormattedMessage {...messages.skyFolderModeNameHelp} /></div>
                <div><FormattedMessage {...messages.skyFolderModeCompatibility} /></div>
                <div className={styles.skyFolderModeRisk}>
                    <FormattedMessage {...messages.skyFolderModeRisk} />
                </div>
            </div>
        </div>
    );
};

LayoutTab.propTypes = {
    menuBarPosition: PropTypes.string,
    onChangeMenuBarPosition: PropTypes.func,
    tabLayout: PropTypes.string,
    onChangeTabLayout: PropTypes.func,
    editorUiLayout: PropTypes.string,
    onChangeEditorUiLayout: PropTypes.func,
    spritePaneStyle: PropTypes.string,
    onChangeSpritePaneStyle: PropTypes.func,
    costumePaneStyle: PropTypes.string,
    onChangeCostumePaneStyle: PropTypes.func,
    contextMenuStyle: PropTypes.string,
    onChangeContextMenuStyle: PropTypes.func,
    categoryIconStyle: PropTypes.string,
    onChangeCategoryIconStyle: PropTypes.func
};

export {LayoutTab};
