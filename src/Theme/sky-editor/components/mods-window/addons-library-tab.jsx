/**
 * SKY Mods → 插件库
 * ---------------------------------------------------------------------------
 * 内容仍然是 addons/settings 的 AddonSettingsComponent（与「插件」窗口同一个
 * 组件、同一份 addon 清单），这里只在外层补一列分类侧栏：
 *   · 侧栏骨架与「扩展库」「素材库」完全同一套（mods-sidebar.jsx），
 *     视觉口径对齐设置窗口左侧栏；
 *   · 分类层级与扩展库一致：一个「所有」独立项 + 若干可折叠分类；
 *   · 这一版先只把「所有」接通，其余分类给出空态占位，方便后续一档一档接。
 * ---------------------------------------------------------------------------
 */
import classNames from 'classnames';
import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';

import AddonSettingsComponent from '../../../../addons/settings/settings.jsx';
import {SOURCE_COLORS} from '../../../../containers/extension-library.jsx';
import navAllIcon from '../../../../components/library/mods-nav-icons/all.svg';
import navFlaskIcon from '../../../../components/library/mods-nav-icons/flask.svg';
import navFolderIcon from '../../../../components/library/mods-nav-icons/folder-plus.svg';
import navStarIcon from '../../../../components/library/mods-nav-icons/star.svg';

import ModsSidebar from './mods-sidebar.jsx';
import styles from './mods-window.css';
import {t as skyT} from '../../lib/i18n.js';

// 「常规」里的插件来源库：品牌色与扩展库的 SOURCE_COLORS 同一套
const PLUGIN_SOURCES = [
    {id: 'src-turbowarp', label: 'TurboWarp', color: SOURCE_COLORS.tw},
    {id: 'src-skyeditor', label: 'SKYEditor', color: SOURCE_COLORS.skyeditor},
    {id: 'src-02engine', label: '02Engine', color: SOURCE_COLORS.ztengine},
    {id: 'src-astra', label: 'AstraEditor', color: SOURCE_COLORS.astra},
    {id: 'src-bilup', label: 'Bilup', color: SOURCE_COLORS.bilup},
    {id: 'src-remixwarp', label: 'RemixWarp', color: SOURCE_COLORS.remixwarp}
];

// 与扩展库同一套层级：独立项 + 分类分组。
// 这一版只有「所有插件」接通，其余入口先给空态占位。
const BLOCKS = [
    {
        type: 'item',
        id: 'favorites',
        label: '收藏',
        icon: navStarIcon
    },
    {
        type: 'item',
        id: 'custom',
        label: '自定义插件库',
        icon: navFolderIcon
    },
    {
        type: 'item',
        id: 'all',
        label: '所有插件',
        icon: navAllIcon
    },
    {
        type: 'item',
        id: 'experimental',
        label: '实验性扩展',
        icon: navFlaskIcon
    },
    {
        type: 'group',
        id: 'regular',
        label: '常规',
        items: PLUGIN_SOURCES.map(source => ({
            id: source.id,
            label: source.label,
            color: source.color
        }))
    },
    {
        type: 'group',
        id: 'custom-group',
        label: '自定义',
        items: [],
        emptyText: '暂无自定义插件'
    }
];

// 「所有插件」右上角的显示范围
const SCOPE_OPTIONS = [
    {id: 'all', label: '全部'},
    {id: 'enabled', label: '已启用'},
    {id: 'disabled', label: '未启用'}
];

// 空态文案取分类名
const LABELS = {};
BLOCKS.forEach(block => {
    if (block.type === 'group') {
        block.items.forEach(item => {
            LABELS[item.id] = item.label;
        });
    } else {
        LABELS[block.id] = block.label;
    }
});

const AddonsLibraryTab = ({onExportSettings, onReload, request}) => {
    const [active, setActive] = useState('all');
    // 显示范围：全部 / 已启用 / 未启用（只作用于右侧插件面板）
    const [statusFilter, setStatusFilter] = useState('all');
    const [scopeOpen, setScopeOpen] = useState(false);
    const scopeRef = useRef(null);

    const handleExport = useCallback(settings => {
        onExportSettings(settings);
    }, [onExportSettings]);

    // 顶栏「插件」等外部入口打开时回到完整插件列表，避免停留在此前的占位分类或筛选里
    useEffect(() => {
        if (!request) return;
        setActive('all');
        setStatusFilter('all');
        setScopeOpen(false);
    }, [request]);

    useEffect(() => {
        if (!scopeOpen) return undefined;
        const onPointerDown = event => {
            if (scopeRef.current && !scopeRef.current.contains(event.target)) setScopeOpen(false);
        };
        document.addEventListener('pointerdown', onPointerDown);
        return () => document.removeEventListener('pointerdown', onPointerDown);
    }, [scopeOpen]);

    const scopeLabel = (SCOPE_OPTIONS.find(option => option.id === statusFilter) || SCOPE_OPTIONS[0]).label;
    const scopeControl = (
        <div
            className={styles.assetTypeWrap}
            ref={scopeRef}
        >
            <button
                aria-expanded={scopeOpen}
                className={styles.assetTypeBtn}
                onClick={() => setScopeOpen(open => !open)}
                title={skyT("选择显示范围")}
                type="button"
            >
                <span>{skyT("显示：{p0}", {p0: scopeLabel})}</span>
                <span className={styles.assetCaretGlyph} />
            </button>
            {scopeOpen && (
                <div className={styles.assetTypeMenu}>
                    {SCOPE_OPTIONS.map(option => (
                        <button
                            className={classNames(styles.assetTypeItem, {
                                [styles.assetTypeItemActive]: statusFilter === option.id
                            })}
                            key={option.id}
                            onClick={() => {
                                setStatusFilter(option.id);
                                setScopeOpen(false);
                            }}
                            type="button"
                        >
                            <span>{option.label}</span>
                            {statusFilter === option.id && (
                                <span className={styles.assetTypeCheck}>{'\u2713'}</span>
                            )}
                        </button>
                    ))}
                </div>
            )}
        </div>
    );

    const empty = useMemo(() => {
        const label = LABELS[active] || active;
        const isExperimental = active === 'experimental';
        return (
            <div className={styles.empty}>
                <img
                    alt=""
                    className={styles.emptyIcon}
                    draggable={false}
                    src={navFlaskIcon}
                />
                <div className={styles.emptyTitle}>
                    {isExperimental ? skyT("暂无实验性插件") : skyT("「{p0}」还没接进来", {p0: label})}
                </div>
                <div className={styles.emptyDesc}>
                    {isExperimental ?
                        skyT("实验性插件会单独收在这里，不影响「所有插件」里的常规列表。") :
                        skyT("这一版先把左侧栏骨架跑通，各家插件清单随后接入。现在可以切回「所有插件」查看完整插件列表。")}
                </div>
            </div>
        );
    }, [active]);

    return (
        <div className={styles.page}>
            <ModsSidebar
                active={active}
                blocks={BLOCKS}
                onSelect={setActive}
            />
            <div className={styles.pageBody}>
                {/* 插件面板常驻挂载：切走只隐藏，保住搜索词、展开态与滚动位置 */}
                <div
                    className={classNames(styles.addonsStage, 'sky-mods-plugin-cards', {
                        [styles.addonsStageHidden]: active !== 'all'
                    })}
                >
                    <AddonSettingsComponent
                        headerExtra={scopeControl}
                        onExportSettings={handleExport}
                        onReload={onReload}
                        statusFilter={statusFilter}
                    />
                </div>
                {active !== 'all' && empty}
            </div>
        </div>
    );
};

AddonsLibraryTab.propTypes = {
    onExportSettings: PropTypes.func.isRequired,
    onReload: PropTypes.func.isRequired,
    request: PropTypes.shape({
        tab: PropTypes.string,
        token: PropTypes.any
    })
};

export default AddonsLibraryTab;
