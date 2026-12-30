/**
 * 主题色设置控件（设置窗口「外观 → 主题」与 Agent 功能卡片共用同一组件）
 * ---------------------------------------------------------------------------
 * 同一份 JSX / 样式类 / 图标 / 选项 / 行为，保证 Agent 卡片里嵌进去的是设置
 * 窗口里真实的那一个按钮，而不是仿制品。
 */
import React, {useState, useEffect, useRef} from 'react';
import {FormattedMessage} from 'react-intl';
import PropTypes from 'prop-types';
import classNames from 'classnames';
import styles from '../../../../components/menu-bar/settings-menu.css';
import {messages} from './settings-messages';
import {Check} from './settings-widgets';
import {accentOptions, ColorIcon} from '../../../../lib/themes/accent-options.jsx';
import {SkyDropdownMenu} from '../../../../components/sky-popover/sky-popover.jsx';
import rainbowIcon from '../../../../components/menu-bar/tw-accent-rainbow.svg';

const ThemeAccentControl = ({
    theme,
    onChangeTheme,
    anchor = 'theme-accent',
    testIdPrefix = ''
}) => {
    const [menuOpen, setMenuOpen] = useState(false);
    const menuRef = useRef(null);

    useEffect(() => {
        if (!menuOpen) return undefined;
        const handleMouseDown = e => {
            if (menuRef.current && !menuRef.current.contains(e.target)) {
                setMenuOpen(false);
            }
        };
        document.addEventListener('mousedown', handleMouseDown);
        return () => document.removeEventListener('mousedown', handleMouseDown);
    }, [menuOpen]);

    const currentAccent = accentOptions[theme.accent] ?
        <FormattedMessage {...accentOptions[theme.accent]} /> :
        theme.accent;

    return (
        <React.Fragment>
            <div
                className={styles.windowSectionHeader}
                data-settings-anchor={anchor || undefined}
            >
                <img
                    className={styles.windowTabIcon}
                    src={rainbowIcon}
                    draggable={false}
                    width={16}
                    height={16}
                    alt=""
                />
                <FormattedMessage {...messages.accentTab} />
                <div className={styles.windowSectionDivider} />
            </div>
            <div
                ref={menuRef}
                className={styles.languageDropdown}
            >
                <button
                    type="button"
                    className={styles.languageDropdownButton}
                    data-testid={testIdPrefix ? `${testIdPrefix}-trigger` : undefined}
                    onClick={() => setMenuOpen(open => !open)}
                >
                    <span>{currentAccent}</span>
                    <span
                        className={classNames(styles.languageDropdownCaret, {
                            [styles.languageDropdownCaretOpen]: menuOpen
                        })}
                    >
                        {'▾'}
                    </span>
                </button>
                <SkyDropdownMenu
                    open={menuOpen}
                    anchorRef={menuRef}
                >
                    {Object.keys(accentOptions).map(id => (
                        <div
                            key={id}
                            className={styles.windowOption}
                            data-testid={testIdPrefix ? `${testIdPrefix}-option-${id}` : undefined}
                            // eslint-disable-next-line react/jsx-no-bind
                            onClick={() => {
                                onChangeTheme(theme.set('accent', id));
                                setMenuOpen(false);
                            }}
                        >
                            <Check selected={theme.accent === id} />
                            <ColorIcon id={id} />
                            <FormattedMessage {...accentOptions[id]} />
                        </div>
                    ))}
                </SkyDropdownMenu>
            </div>
        </React.Fragment>
    );
};

ThemeAccentControl.propTypes = {
    theme: PropTypes.object.isRequired,
    onChangeTheme: PropTypes.func.isRequired,
    anchor: PropTypes.string,
    testIdPrefix: PropTypes.string
};

export default ThemeAccentControl;
export {ThemeAccentControl};