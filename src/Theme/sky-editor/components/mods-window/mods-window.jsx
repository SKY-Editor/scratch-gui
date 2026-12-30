/**
 * SKY Mods 窗口（扩展 / 插件 / 素材库统一入口）
 * ---------------------------------------------------------------------------
 * 一个把「扩展 / 插件 / 素材库」收进同一扇窗的中控台。
 * 顶栏「插件」、积木区的扩展按钮、「+ 选择角色/造型/背景/声音」等原本分开的
 * 入口在 SKYEditor 主题下统一打开这里，并自动切到对应页签。
 *
 * 三个页签的内容都是"实装"，不是跳转：
 *   · 扩展 —— 直接挂载 containers/extension-library（同一份聚合数据源、同一套
 *             安装/卸载、收藏、自定义扩展库），只是 embedded 掉了它自带的窗口外壳；
 *             安装后分类高亮、启用返回值积木通过 document 事件转交给 Blocks 容器；
 *   · 插件 —— addons-library-tab.jsx：左侧分类栏 + addons/settings 面板；
 *   · 素材库 —— asset-library-tab.jsx：左侧分类栏 + 内置角色/造型/声音，点击即插入。
 *
 * 三页共用一套皮：色阶对齐「插件」窗口（--ad-*），左侧栏骨架对齐设置窗口
 * （.window-sidebar / .window-category / .window-tab），令牌见 mods-window.css。
 *
 * 页签懒挂载：只有访问过的页签才渲染，避免一开窗就把 Addons 全量清单和素材
 * 分包都拉起来。
 * ---------------------------------------------------------------------------
 */
import React, {useCallback, useEffect, useState} from 'react';
import PropTypes from 'prop-types';
import classNames from 'classnames';
import {connect} from 'react-redux';
import VM from 'scratch-vm';

import ThemedWindow from '../../../../components/tw-themed-window/themed-window.jsx';
import ExtensionLibrary from '../../../../containers/extension-library.jsx';
import downloadBlob from '../../../../lib/download-blob.js';
import {
    enableSkyModsProcedureReturns,
    selectSkyModsExtensionCategory
} from '../../../../lib/sky-mods.js';
import {activateTab} from '../../../../reducers/editor-tab.js';
import {openCustomExtensionModal} from '../../../../reducers/modals.js';

import AddonsLibraryTab from './addons-library-tab.jsx';
import AssetLibraryTab from './asset-library-tab.jsx';
import modsIcon from './mods-icon.svg';
import styles from './mods-window.css';

const TABS = [
    {id: 'extensions', label: '扩展库'},
    {id: 'addons', label: '插件库'},
    {id: 'assets', label: '素材库'}
];

const getRequestedTab = request => (
    TABS.some(tab => tab.id === (request && request.tab)) ?
        request.tab :
        'extensions'
);

const onExportAddonSettings = settings => {
    const blob = new Blob([JSON.stringify(settings)]);
    downloadBlob('turbowarp-addon-settings.json', blob);
};

const ModsWindow = ({
    vm,
    onClose,
    onActivateCodeTab,
    onOpenCustomExtensionModal,
    request
}) => {
    const [activeTab, setActiveTab] = useState(() => getRequestedTab(request));
    // 访问过的页签才挂载；挂载后切走只隐藏，保住筛选/滚动/搜索态
    const [mounted, setMounted] = useState(() => ({[getRequestedTab(request)]: true}));

    const handleSelectTab = useCallback(id => {
        setActiveTab(id);
        setMounted(state => (state[id] ? state : {...state, [id]: true}));
    }, []);

    // 外部入口（顶栏插件/扩展按钮/添加角色...）每次唤起都会带新的 request 对象，切到目标页签
    useEffect(() => {
        if (!request) return;
        handleSelectTab(getRequestedTab(request));
    }, [request, handleSelectTab]);

    // 装好扩展后回到积木区，并在 Blocks 容器里选中新扩展分类
    const handleCategorySelected = useCallback(categoryId => {
        onActivateCodeTab();
        selectSkyModsExtensionCategory(categoryId);
    }, [onActivateCodeTab]);

    // 扩展库里的「返回值积木」切换，转交给 Blocks 容器的原实现
    const handleEnableProcedureReturns = useCallback(() => {
        enableSkyModsProcedureReturns();
    }, []);

    const renderPane = (id, node) => {
        if (!mounted[id]) return null;
        return (
            <div
                className={classNames(
                    styles.pane,
                    'sky-mods-pane',
                    `sky-mods-pane-${id}`,
                    {[styles.paneHidden]: activeTab !== id}
                )}
            >
                {node}
            </div>
        );
    };

    return (
        <ThemedWindow
            id="skyModsWindow"
            title={'SKY Mods'}
            onClose={onClose}
            icon={modsIcon}
            width={1000}
            height={680}
            flushBody
        >
            <div className={styles.window}>
                <div className={styles.header}>
                    <div className={styles.tabs}>
                        {TABS.map(tab => (
                            <button
                                key={tab.id}
                                type="button"
                                className={classNames(styles.tab, {
                                    [styles.tabActive]: activeTab === tab.id
                                })}
                                onClick={() => handleSelectTab(tab.id)}
                            >
                                {tab.label}
                            </button>
                        ))}
                    </div>
                </div>

                <div className={styles.content}>
                    {renderPane('extensions', (
                        <ExtensionLibrary
                            embedded
                            visible
                            vm={vm}
                            onCategorySelected={handleCategorySelected}
                            onEnableProcedureReturns={handleEnableProcedureReturns}
                            onOpenCustomExtensionModal={onOpenCustomExtensionModal}
                            onRequestClose={() => {}}
                        />
                    ))}
                    {renderPane('addons', (
                        <AddonsLibraryTab
                            request={request && request.tab === 'addons' ? request : null}
                            onExportSettings={onExportAddonSettings}
                            onReload={() => location.reload()}
                        />
                    ))}
                    {renderPane('assets', (
                        <AssetLibraryTab
                            request={request && request.tab === 'assets' ? request : null}
                            vm={vm}
                        />
                    ))}
                </div>
            </div>
        </ThemedWindow>
    );
};

ModsWindow.propTypes = {
    onActivateCodeTab: PropTypes.func,
    onClose: PropTypes.func.isRequired,
    onOpenCustomExtensionModal: PropTypes.func,
    request: PropTypes.shape({
        tab: PropTypes.oneOf(['extensions', 'addons', 'assets']),
        assetType: PropTypes.string,
        token: PropTypes.any
    }),
    vm: PropTypes.instanceOf(VM).isRequired
};

const mapDispatchToProps = dispatch => ({
    onActivateCodeTab: () => dispatch(activateTab(0)),
    onOpenCustomExtensionModal: () => dispatch(openCustomExtensionModal())
});

export default connect(null, mapDispatchToProps)(ModsWindow);
