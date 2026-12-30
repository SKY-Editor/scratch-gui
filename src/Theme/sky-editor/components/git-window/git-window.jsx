/**
 * Git 仓库窗口（SKYEditor 风格）
 * ---------------------------------------------------------------------------
 * 引擎来自 lib/git（isomorphic-git + LightningFS，随 Bilup 移植，GPL-3.0 同源），
 * 本文件只负责界面：所有仓库读写都走 lib/git/ops，界面不直接碰 isomorphic-git。
 *
 * 标签页：更改 / 历史 / 分支 / 差异 / 远程 / 说明
 *   - 更改：暂存区 + 工作区两段，逐条暂存/取消暂存，提交（Conventional 提交信息），
 *           撤销上次提交、删除仓库（两步确认，不弹原生 confirm）
 *   - 历史：最近提交，可检出某次提交（进入游离 HEAD）
 *   - 分支：创建 / 切换 / 删除
 *   - 差异：按文件看 HEAD ↔ 工作区的逐行 diff
 *   - 远程：添加 / 移除远程，fetch / pull / push
 *
 * 约定：窗口只消费 ops.getState() 的推送，不再自己维护第二份仓库状态，
 * 避免出现「菜单栏和窗口说法不一致」的老问题。
 * ---------------------------------------------------------------------------
 */
import React, {useCallback, useEffect, useMemo, useState} from 'react';
import PropTypes from 'prop-types';
import classNames from 'classnames';
import {connect} from 'react-redux';

import ThemedWindow from '../../../../components/tw-themed-window/themed-window.jsx';
import ThemedButton from '../../../../components/tw-themed-button/themed-button.jsx';
import SkyScrollContainer from '../../../../components/sky-scrollbar/sky-scroll-container.jsx';
import gitIcon from './git-icon.svg';
import styles from './git-window.css';

import ops from '../../../../lib/git/ops/index.js';
import {
    canCommit,
    currentBranch,
    defaultRemoteName,
    hasConflicts,
    isInitialized
} from '../../../../lib/git/state/selectors.js';
import {getDefaultAuthor, readHeadFile, readWorktreeFile} from '../../../../lib/git/browser-git.js';
import {computeLineDiff} from '../../../../lib/git/git-diff.js';
import {t as skyT} from '../../lib/i18n.js';

const TABS = [
    {id: 'changes', label: '更改'},
    {id: 'history', label: '历史'},
    {id: 'branches', label: '分支'},
    {id: 'diff', label: '差异'},
    {id: 'remote', label: '远程'},
    {id: 'about', label: '说明'}
];

const CHANGE_LABELS = {
    modified: '已修改',
    added: '新增',
    untracked: '未跟踪',
    deleted: '已删除',
    renamed: '重命名'
};

const CHANGE_CLASSES = {
    modified: styles.changeModified,
    added: styles.changeAdded,
    untracked: styles.changeUntracked,
    deleted: styles.changeDeleted,
    renamed: styles.changeRenamed
};

const formatTime = timestamp => {
    if (!timestamp) return '';
    const date = new Date(timestamp * 1000);
    if (Number.isNaN(date.getTime())) return '';
    const pad = value => String(value).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
        `${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

const shortOid = oid => (oid ? oid.slice(0, 7) : '');

const decodeText = data => {
    if (data === null || typeof data === 'undefined') return '';
    if (typeof data === 'string') return data;
    try {
        return new TextDecoder().decode(data);
    } catch (e) {
        return '';
    }
};

const GitWindow = ({vm, projectId, onClose}) => {
    const [state, setState] = useState(() => ops.getState());
    const [tab, setTab] = useState('changes');
    const [message, setMessage] = useState('');
    const [branchName, setBranchName] = useState('');
    const [remoteName, setRemoteName] = useState('origin');
    const [remoteUrl, setRemoteUrl] = useState('');
    const [diffFile, setDiffFile] = useState(null);
    const [diffData, setDiffData] = useState(null);
    const [diffBusy, setDiffBusy] = useState(false);
    const [pendingConfirm, setPendingConfirm] = useState(null);

    const repoProjectId = projectId || 'local-project';
    const author = useMemo(() => getDefaultAuthor(), []);
    const branch = currentBranch(state);
    const initialized = isInitialized(state);
    const changes = state.changes || [];
    const stagedChanges = changes.filter(change => change.staged);
    const unstagedChanges = changes.filter(change => change.unstaged);
    const busy = Boolean(state.op);
    const remote = defaultRemoteName(state);

    // 订阅引擎状态：窗口不再保留第二份仓库状态
    useEffect(() => {
        const unsubscribe = ops.subscribe(setState);
        return unsubscribe;
    }, []);

    // 打开窗口即刷新（不自动建仓库：初始化由用户显式触发）
    useEffect(() => {
        let cancelled = false;
        const load = async () => {
            try {
                await ops.refreshRepository({vm, projectId: repoProjectId});
                if (!cancelled && isInitialized(ops.getState())) {
                    await ops.refreshHistory({});
                    await ops.refreshRemotes();
                }
            } catch (e) {
                // 错误已写入 store，界面统一展示
            }
        };
        void load();
        return () => {
            cancelled = true;
        };
    }, [vm, repoProjectId]);

    const run = useCallback(async task => {
        try {
            await task();
            return true;
        } catch (e) {
            return false;
        }
    }, []);

    const handleInit = useCallback(() => run(() =>
        ops.initRepository({vm, projectId: repoProjectId, author})
    ), [run, vm, repoProjectId, author]);

    const handleStage = useCallback(filepath => run(() =>
        ops.stageFiles({vm, filepaths: filepath})
    ), [run, vm]);

    const handleUnstage = useCallback(filepath => run(() =>
        ops.unstageFiles({vm, filepaths: filepath})
    ), [run, vm]);

    const handleStageAll = useCallback(() => run(() => ops.stageAllFiles({vm})), [run, vm]);

    const handleUnstageAll = useCallback(() => run(() => ops.unstageAllFiles({vm})), [run, vm]);

    const handleCommit = useCallback(async () => {
        const text = message.trim();
        if (!text) return;
        const ok = await run(() => ops.commit({vm, message: text, author}));
        if (ok) setMessage('');
    }, [message, run, vm, author]);

    const handleCommitAll = useCallback(async () => {
        const text = message.trim();
        if (!text) return;
        const ok = await run(() => ops.commit({
            vm,
            message: text,
            author,
            all: true
        }));
        if (ok) setMessage('');
    }, [message, run, vm, author]);

    const handleUndoCommit = useCallback(() => {
        if (pendingConfirm !== 'undo') {
            setPendingConfirm('undo');
            return;
        }
        setPendingConfirm(null);
        void run(() => ops.undoLastCommit({vm}));
    }, [pendingConfirm, run, vm]);

    const handleDeleteRepo = useCallback(() => {
        if (pendingConfirm !== 'delete-repo') {
            setPendingConfirm('delete-repo');
            return;
        }
        setPendingConfirm(null);
        void run(() => ops.deleteRepository());
    }, [pendingConfirm, run]);

    const handleCreateBranch = useCallback(async () => {
        const name = branchName.trim();
        if (!name) return;
        const ok = await run(() => ops.createBranch({ref: name}));
        if (ok) setBranchName('');
    }, [branchName, run]);

    const handleCheckoutBranch = useCallback(ref => run(() =>
        ops.checkoutBranch({vm, ref})
    ), [run, vm]);

    const handleDeleteBranch = useCallback(ref => {
        const key = `branch:${ref}`;
        if (pendingConfirm !== key) {
            setPendingConfirm(key);
            return;
        }
        setPendingConfirm(null);
        void run(() => ops.deleteBranch({ref}));
    }, [pendingConfirm, run]);

    const handleCheckoutCommit = useCallback(oid => run(() =>
        ops.checkoutCommit({vm, oid})
    ), [run, vm]);

    const handleAddRemote = useCallback(async () => {
        const name = remoteName.trim();
        const url = remoteUrl.trim();
        if (!name || !url) return;
        const ok = await run(() => ops.addRemoteEntry({vm, name, url}));
        if (ok) setRemoteUrl('');
    }, [remoteName, remoteUrl, run, vm]);

    const handleRemoveRemote = useCallback(name => {
        const key = `remote:${name}`;
        if (pendingConfirm !== key) {
            setPendingConfirm(key);
            return;
        }
        setPendingConfirm(null);
        void run(() => ops.removeRemoteEntry({vm, name}));
    }, [pendingConfirm, run, vm]);

    const handleFetch = useCallback(() => run(() =>
        ops.fetchRemote({remote: remote || 'origin'})
    ), [run, remote]);

    const handlePull = useCallback(() => run(() =>
        ops.pullBranch({vm, remote: remote || 'origin', author})
    ), [run, vm, remote, author]);

    const handlePush = useCallback(() => run(() =>
        ops.pushBranch({vm, remote: remote || 'origin', branch})
    ), [run, vm, remote, branch]);

    const loadDiff = useCallback(async filepath => {
        setDiffFile(filepath);
        setDiffBusy(true);
        try {
            const before = await readHeadFile(filepath);
            let after = '';
            try {
                after = decodeText(await readWorktreeFile(filepath));
            } catch (e) {
                after = '';
            }
            const result = await computeLineDiff(before || '', after || '');
            setDiffData(result);
        } catch (e) {
            setDiffData({error: e && e.message ? e.message : String(e)});
        } finally {
            setDiffBusy(false);
        }
    }, []);

    const renderBanner = () => {
        if (state.error) {
            return (
                <div className={classNames(styles.banner, styles.bannerError)}>
                    {state.error.message || String(state.error.code || skyT("操作失败"))}
                </div>
            );
        }
        if (state.notice && state.notice.kind === 'committed') {
            return <div className={classNames(styles.banner, styles.bannerNotice)}>{skyT("已提交")}</div>;
        }
        return null;
    };

    const renderEmptyRepo = () => (
        <div className={styles.emptyState}>
            <div className={styles.emptyTitle}>{skyT("这个项目还没有 Git 仓库")}</div>
            <div className={styles.emptyHint}>
                {skyT("初始化后，项目的每个角色、造型、声音都会变成工作树里的文件，") +
                    skyT("之后每次提交都会记录一份完整快照，可随时回滚到任意一次提交。")}
            </div>
            <div className={styles.emptyActions}>
                <ThemedButton
                    variant="primary"
                    onClick={handleInit}
                >{skyT("初始化仓库")}</ThemedButton>
            </div>
            <div className={styles.emptyHint}>
                {skyT("仓库保存在浏览器的本地文件系统（IndexedDB）中，不上传任何服务器。")}
            </div>
        </div>
    );

    const renderChangeRow = (change, staged) => {
        const isRenamed = change.description === 'renamed';
        return (
            <div
                className={styles.changeRow}
                key={`${staged ? 's' : 'u'}-${change.filepath}`}
            >
                <span className={classNames(styles.changeBadge, CHANGE_CLASSES[change.description])}>
                    {CHANGE_LABELS[change.description] || change.description}
                </span>
                <span
                    className={styles.changePath}
                    title={change.filepath}
                >
                    {isRenamed ? `${change.oldPath} → ${change.filepath}` : change.filepath}
                </span>
                <button
                    className={styles.linkButton}
                    type="button"
                    onClick={() => (staged ? handleUnstage(change.filepath) : handleStage(change.filepath))}
                >
                    {staged ? skyT("取消暂存") : skyT("暂存")}
                </button>
            </div>
        );
    };

    const renderChanges = () => (
        <div className={styles.tabBody}>
            {hasConflicts(state) ? (
                <div className={classNames(styles.banner, styles.bannerError)}>
                    {skyT("存在未解决的合并冲突，先解决冲突再提交。")}
                </div>
            ) : null}

            <div className={styles.section}>
                <div className={styles.sectionHeader}>
                    <span className={styles.sectionTitle}>
                        {skyT("暂存的更改")}
                        <span className={styles.count}>{stagedChanges.length}</span>
                    </span>
                    <button
                        className={styles.linkButton}
                        type="button"
                        onClick={handleUnstageAll}
                        disabled={stagedChanges.length === 0 || busy}
                    >{skyT("全部取消暂存")}</button>
                </div>
                <div className={styles.list}>
                    {stagedChanges.length === 0 ? (
                        <div className={styles.listEmpty}>{skyT("没有已暂存的更改")}</div>
                    ) : stagedChanges.map(change => renderChangeRow(change, true))}
                </div>
            </div>

            <div className={styles.section}>
                <div className={styles.sectionHeader}>
                    <span className={styles.sectionTitle}>
                        {skyT("更改")}
                        <span className={styles.count}>{unstagedChanges.length}</span>
                    </span>
                    <button
                        className={styles.linkButton}
                        type="button"
                        onClick={handleStageAll}
                        disabled={unstagedChanges.length === 0 || busy}
                    >{skyT("全部暂存")}</button>
                </div>
                <div className={styles.list}>
                    {unstagedChanges.length === 0 ? (
                        <div className={styles.listEmpty}>{skyT("工作区干净，没有未提交的更改")}</div>
                    ) : unstagedChanges.map(change => renderChangeRow(change, false))}
                </div>
            </div>

            <div className={styles.commitBox}>
                <textarea
                    className={styles.commitInput}
                    placeholder={skyT("提交信息，例如：feat: 新增跳跃手感")}
                    rows={3}
                    value={message}
                    onChange={e => setMessage(e.target.value)}
                />
                <div className={styles.commitActions}>
                    <span className={styles.authorHint}>{skyT("提交者：{p0} <{p1}>", {p0: author.name, p1: author.email})}</span>
                    <ThemedButton
                        variant="primary"
                        disabled={!canCommit(state) || !message.trim() || busy}
                        onClick={handleCommit}
                    >{skyT("提交 {p0} 个文件", {p0: stagedChanges.length})}</ThemedButton>
                    <ThemedButton
                        variant="secondary"
                        disabled={!initialized || busy || changes.length === 0 || !message.trim()}
                        onClick={handleCommitAll}
                        title={skyT("忽略暂存区，直接提交全部更改")}
                    >{skyT("全部提交")}</ThemedButton>
                </div>
            </div>

            <div className={styles.dangerZone}>
                <div className={styles.dangerRow}>
                    <div>
                        <div className={styles.dangerTitle}>{skyT("撤销上次提交")}</div>
                        <div className={styles.dangerHint}>
                            {skyT("把分支回退一次提交，并在最上方追加一条 “Undo: …” 记录；不会删除历史。")}
                        </div>
                    </div>
                    <ThemedButton
                        variant="secondary"
                        disabled={!initialized || busy}
                        onClick={handleUndoCommit}
                    >{pendingConfirm === 'undo' ? skyT("再次点击确认") : skyT("撤销上次提交")}</ThemedButton>
                </div>
                <div className={styles.dangerRow}>
                    <div>
                        <div className={styles.dangerTitle}>{skyT("删除仓库")}</div>
                        <div className={styles.dangerHint}>
                            {skyT("清空浏览器中的仓库与全部提交历史，当前项目内容不受影响。")}
                        </div>
                    </div>
                    <ThemedButton
                        variant="danger"
                        disabled={!initialized || busy}
                        onClick={handleDeleteRepo}
                    >{pendingConfirm === 'delete-repo' ? skyT("再次点击确认删除") : skyT("删除仓库")}</ThemedButton>
                </div>
            </div>
        </div>
    );

    const renderHistory = () => {
        const commits = state.commits || [];
        if (commits.length === 0) {
            return <div className={styles.listEmpty}>{skyT("还没有提交记录")}</div>;
        }
        return (
            <div className={styles.tabBody}>
                <div className={styles.list}>
                    {commits.map(commit => {
                        const info = commit.commit || {};
                        const commitAuthor = info.author || {};
                        const summary = (info.message || '').split('\n')[0];
                        return (
                            <div
                                className={styles.commitRow}
                                key={commit.oid}
                            >
                                <div className={styles.commitMain}>
                                    <div className={styles.commitSummary}>{summary || skyT("(无提交信息)")}</div>
                                    <div className={styles.commitMeta}>
                                        <span className={styles.oid}>{shortOid(commit.oid)}</span>
                                        <span>{commitAuthor.name || ''}</span>
                                        <span>{formatTime(commitAuthor.timestamp)}</span>
                                    </div>
                                </div>
                                <button
                                    className={styles.linkButton}
                                    type="button"
                                    onClick={() => handleCheckoutCommit(commit.oid)}
                                    disabled={busy}
                                >{skyT("检出")}</button>
                            </div>
                        );
                    })}
                </div>
                <div className={styles.hint}>{
                    skyT("检出历史提交会进入游离 HEAD（只读状态），需要继续修改时请切换回某个分支。")
                }</div>
            </div>
        );
    };

    const renderBranches = () => {
        const branches = state.branches || [];
        return (
            <div className={styles.tabBody}>
                <div className={styles.section}>
                    <div className={styles.sectionHeader}>
                        <span className={styles.sectionTitle}>{skyT("本地分支")}</span>
                    </div>
                    <div className={styles.list}>
                        {branches.length === 0 ? (
                            <div className={styles.listEmpty}>{skyT("还没有分支")}</div>
                        ) : branches.map(name => {
                            const isCurrent = name === branch;
                            return (
                                <div
                                    className={styles.changeRow}
                                    key={name}
                                >
                                    <span className={classNames(styles.branchDot, {
                                        [styles.branchDotActive]: isCurrent
                                    })}
                                    />
                                    <span className={styles.changePath}>{name}</span>
                                    {isCurrent ? <span className={styles.currentTag}>{skyT("当前")}</span> : (
                                        <button
                                            className={styles.linkButton}
                                            type="button"
                                            onClick={() => handleCheckoutBranch(name)}
                                            disabled={busy}
                                        >{skyT("切换")}</button>
                                    )}
                                    {!isCurrent ? (
                                        <button
                                            className={classNames(styles.linkButton, styles.dangerLink)}
                                            type="button"
                                            onClick={() => handleDeleteBranch(name)}
                                            disabled={busy}
                                        >{pendingConfirm === `branch:${name}` ? skyT("确认删除") : skyT("删除")}</button>
                                    ) : null}
                                </div>
                            );
                        })}
                    </div>
                </div>
                <div className={styles.inlineForm}>
                    <input
                        className={styles.input}
                        placeholder={skyT("新分支名，例如 feature/level-2")}
                        value={branchName}
                        onChange={e => setBranchName(e.target.value)}
                    />
                    <ThemedButton
                        variant="secondary"
                        disabled={!initialized || busy || !branchName.trim()}
                        onClick={handleCreateBranch}
                    >{skyT("创建分支")}</ThemedButton>
                </div>
                <div className={styles.hint}>{
                    skyT("分支基于当前 HEAD 创建。切换分支会把对应提交的项目内容读回编辑器（会先自动建一个还原点）。")
                }</div>
            </div>
        );
    };

    const renderDiffLines = () => {
        if (diffBusy) return <div className={styles.listEmpty}>{skyT("正在计算差异…")}</div>;
        if (!diffData) return <div className={styles.listEmpty}>{skyT("在上方选择一个文件查看差异")}</div>;
        if (diffData.error) return <div className={styles.listEmpty}>{diffData.error}</div>;
        const hunks = diffData.hunks || [];
        if (hunks.length === 0) return <div className={styles.listEmpty}>{skyT("与上次提交相比没有文本差异")}</div>;
        return (
            <div className={styles.diffBody}>
                {hunks.map((hunk, hunkIndex) => (
                    <div
                        className={styles.diffHunk}
                        key={`hunk-${hunkIndex}`}
                    >
                        <div className={styles.diffHunkHeader}>{
                            `@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@`
                        }</div>
                        {hunk.changes.map((line, lineIndex) => (
                            <div
                                className={classNames(styles.diffLine, {
                                    [styles.diffAdd]: line.type === 'add',
                                    [styles.diffRemove]: line.type === 'remove'
                                })}
                                key={`line-${lineIndex}`}
                            >
                                <span className={styles.diffSign}>{
                                    line.type === 'add' ? '+' : (line.type === 'remove' ? '−' : ' ')
                                }</span>
                                <span className={styles.diffText}>{line.content}</span>
                            </div>
                        ))}
                    </div>
                ))}
            </div>
        );
    };

    const renderDiff = () => (
        <div className={styles.tabBody}>
            <div className={styles.filePicker}>
                {changes.length === 0 ? (
                    <span className={styles.listEmpty}>{skyT("没有可对比的更改")}</span>
                ) : changes.map(change => (
                    <button
                        className={classNames(styles.fileChip, {
                            [styles.fileChipActive]: diffFile === change.filepath
                        })}
                        key={change.filepath}
                        type="button"
                        onClick={() => loadDiff(change.filepath)}
                    >{change.filepath}</button>
                ))}
            </div>
            <div className={styles.diffPanel}>{renderDiffLines()}</div>
        </div>
    );

    const renderRemote = () => {
        const remotes = state.remotes || [];
        const upstream = state.upstream || {};
        return (
            <div className={styles.tabBody}>
                <div className={styles.section}>
                    <div className={styles.sectionHeader}>
                        <span className={styles.sectionTitle}>{skyT("远程仓库")}</span>
                    </div>
                    <div className={styles.list}>
                        {remotes.length === 0 ? (
                            <div className={styles.listEmpty}>{skyT("还没有配置远程仓库")}</div>
                        ) : remotes.map(item => (
                            <div
                                className={styles.changeRow}
                                key={item.name}
                            >
                                <span className={styles.changePath}>{`${item.name}  ${item.url}`}</span>
                                <button
                                    className={classNames(styles.linkButton, styles.dangerLink)}
                                    type="button"
                                    onClick={() => handleRemoveRemote(item.name)}
                                    disabled={busy}
                                >{pendingConfirm === `remote:${item.name}` ? skyT("确认移除") : skyT("移除")}</button>
                            </div>
                        ))}
                    </div>
                </div>

                <div className={styles.inlineForm}>
                    <input
                        className={classNames(styles.input, styles.inputNarrow)}
                        placeholder={skyT("名称")}
                        value={remoteName}
                        onChange={e => setRemoteName(e.target.value)}
                    />
                    <input
                        className={styles.input}
                        placeholder={skyT("仓库地址 https://…")}
                        value={remoteUrl}
                        onChange={e => setRemoteUrl(e.target.value)}
                    />
                    <ThemedButton
                        variant="secondary"
                        disabled={!initialized || busy || !remoteName.trim() || !remoteUrl.trim()}
                        onClick={handleAddRemote}
                    >{skyT("添加远程")}</ThemedButton>
                </div>

                <div className={styles.remoteActions}>
                    <ThemedButton
                        variant="secondary"
                        disabled={!initialized || busy || remotes.length === 0}
                        onClick={handleFetch}
                    >{skyT("获取（fetch）")}</ThemedButton>
                    <ThemedButton
                        variant="secondary"
                        disabled={!initialized || busy || remotes.length === 0 || !branch}
                        onClick={handlePull}
                    >{skyT("拉取（pull）")}</ThemedButton>
                    <ThemedButton
                        variant="primary"
                        disabled={!initialized || busy || remotes.length === 0 || !branch}
                        onClick={handlePush}
                    >{skyT("推送（push）")}</ThemedButton>
                </div>

                <div className={styles.hint}>{
                    skyT("跟踪：{p0} / {p1}　", {p0: upstream.remote || '—', p1: upstream.branch || '—'}) +
                    skyT("领先 {p0}　", {p0: upstream.ahead === null || typeof upstream.ahead === 'undefined' ? '—' : upstream.ahead}) +
                    skyT("落后 {p0}", {p0: upstream.behind === null || typeof upstream.behind === 'undefined' ? '—' : upstream.behind})
                }</div>
                <div className={styles.hint}>{
                    skyT("私有仓库需要账号授权：当前先支持公开仓库的匿名读写。")
                }</div>
            </div>
        );
    };

    const renderAbout = () => (
        <div className={styles.tabBody}>
            <div className={styles.aboutBlock}>
                <div className={styles.aboutTitle}>{skyT("关于 Git 版本管理")}</div>
                <p className={styles.aboutText}>
                    {skyT("仓库把项目拆成可逐行比较的文本文件（角色、积木、变量），") +
                        skyT("因此每次提交都能看到“到底改了哪一行”，而不是只知道文件大小变了。")}
                </p>
                <p className={styles.aboutText}>
                    {skyT("仓库保存在当前浏览器的本地文件系统里，随浏览器数据一起存在；") +
                        skyT("换浏览器或清除站点数据会丢失提交历史，重要节点请同时用「保存到文件」导出 sb3。")}
                </p>
                <p className={styles.aboutText}>
                    {skyT("引擎为 isomorphic-git + LightningFS，参考 Bilup（GPL-3.0）实现移植，") +
                        skyT("界面与交互按 SKYEditor 主题重写。")}
                </p>
            </div>
        </div>
    );

    const renderBody = () => {
        if (!initialized) return renderEmptyRepo();
        switch (tab) {
        case 'history': return renderHistory();
        case 'branches': return renderBranches();
        case 'diff': return renderDiff();
        case 'remote': return renderRemote();
        case 'about': return renderAbout();
        default: return renderChanges();
        }
    };

    return (
        <ThemedWindow
            id="gitWindow"
            title={skyT("Git 仓库")}
            onClose={onClose}
            icon={gitIcon}
            width={780}
            height={560}
            flushBody
        >
            <div className={styles.window}>
                <div className={styles.header}>
                    <div className={styles.repoLine}>
                        <span className={styles.repoName}>{skyT("本地仓库")}</span>
                        {initialized && branch ? (
                            <span className={styles.branchTag}>{branch}</span>
                        ) : null}
                        {state.repo && state.repo.detached ? (
                            <span className={styles.detachedTag}>{skyT("游离 HEAD")}</span>
                        ) : null}
                        {busy && state.op ? (
                            <span className={styles.opTag}>{state.op.message || skyT("处理中…")}</span>
                        ) : null}
                    </div>
                    <div className={styles.tabs}>
                        {TABS.map(item => (
                            <button
                                className={classNames(styles.tab, {
                                    [styles.tabActive]: tab === item.id
                                })}
                                key={item.id}
                                type="button"
                                onClick={() => setTab(item.id)}
                            >{item.label}</button>
                        ))}
                    </div>
                </div>
                {renderBanner()}
                <SkyScrollContainer
                    className={styles.content}
                    contentGap={12}
                    insetY={8}
                    mode="hover"
                    wrapClassName={styles.contentWrap}
                >
                    {renderBody()}
                </SkyScrollContainer>
            </div>
        </ThemedWindow>
    );
};

GitWindow.propTypes = {
    vm: PropTypes.object,
    projectId: PropTypes.string,
    onClose: PropTypes.func.isRequired
};

const mapStateToProps = state => ({
    vm: state.scratchGui.vm,
    projectId: state.scratchGui.projectState && state.scratchGui.projectState.projectId ?
        state.scratchGui.projectState.projectId : null
});

export default connect(mapStateToProps)(GitWindow);
