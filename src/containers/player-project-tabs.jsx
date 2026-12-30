import PropTypes from 'prop-types';
import React from 'react';

import ProjectTabs from '../components/project-tabs/project-tabs.jsx';
import {peekTabSession, requestOpenTab} from '../lib/sky-tab-session';

const HOME_TAB = {id: 'home', kind: 'home', title: '首页', dirty: false};

const getEditorUrl = () => `${process.env.ROOT || ''}editor.html`;

const buildTabs = session => {
    const sourceTabs = session && Array.isArray(session.tabs) ? session.tabs : [];
    const tabs = sourceTabs.map((tab, index) => ({
        id: tab.id || `tab-${index + 1}`,
        kind: tab.kind === 'home' ? 'home' : 'project',
        title: tab.title || (tab.kind === 'home' ? '首页' : '未命名作品'),
        dirty: !!tab.dirty
    }));
    const home = tabs.find(tab => tab.kind === 'home') || HOME_TAB;
    return tabs.some(tab => tab.kind === 'home') ? tabs : [home].concat(tabs);
};

/**
 * 作品页面顶部的项目标签栏。
 *
 * 作品页是独立文档（index.html），没有编辑器里的 ProjectTabsContainer，
 * 所以这里只读上一次离开编辑器时暂存的标签页会话，把它画成同一条标签栏：
 *   - 从编辑器「查看作品页面」过来时，当前项目标签处于激活态；
 *   - 点其他项目标签先记录目标 tabId，再回到 editor.html，由编辑器恢复会话并激活它；
 *   - 「+」回编辑器并打开新建作品格式弹窗。
 * 关闭、右键菜单、拖动排序仍只在编辑器里提供，避免在作品页修改内存外的会话。
 */
class PlayerProjectTabs extends React.Component {
    constructor (props) {
        super(props);
        const tabs = buildTabs(props.session);
        const activeId = props.session && props.session.activeId &&
            tabs.some(tab => tab.id === props.session.activeId) ?
            props.session.activeId : HOME_TAB.id;
        this.state = {
            tabs,
            activeId
        };
        this.mounted = false;
        this.handleSelectTab = this.handleSelectTab.bind(this);
        this.handleNewTab = this.handleNewTab.bind(this);
    }

    componentDidMount () {
        this.mounted = true;
        if (this.props.session) return;
        peekTabSession().then(record => {
            if (!this.mounted || !record || !record.tabs || !record.tabs.length) return;
            const tabs = buildTabs(record);
            const home = tabs.find(tab => tab.kind === 'home') || HOME_TAB;
            this.setState({tabs, activeId: home.id});
        });
    }

    componentWillUnmount () {
        this.mounted = false;
    }

    handleSelectTab (tabId) {
        const tab = this.state.tabs.find(item => item.id === tabId);
        if (!tab || tab.kind === 'home') return;
        requestOpenTab(tabId);
        window.location.assign(getEditorUrl());
    }

    handleNewTab () {
        window.location.assign(`${getEditorUrl()}?skyNew=1`);
    }

    render () {
        return (
            <ProjectTabs
                activeId={this.state.activeId}
                busy={false}
                navigationOnly
                tabs={this.state.tabs}
                onRequestNewInNewTab={this.handleNewTab}
                onSelectTab={this.handleSelectTab}
            />
        );
    }
}

PlayerProjectTabs.propTypes = {
    session: PropTypes.shape({
        activeId: PropTypes.string,
        tabs: PropTypes.array
    })
};

PlayerProjectTabs.defaultProps = {
    session: null
};

export default PlayerProjectTabs;
