// SKYEditor：Terminal 命令引擎
// 职责：在浏览器内用 just-bash 提供文件/Git 命令，工作区直接映射文件管理器的作品文件树
//       （/workspace/<项目名>/...），终端修改文件后同步回当前作品。
// 说明：Git 命令仍复用 browser-git 的内部仓库（仅作为 Git 实现细节，
//       终端界面与默认工作区不再暴露该内部目录）。

import {Bash, InMemoryFs, defineCommand} from 'just-bash';

import {
    WORKSPACE_ROOT,
    applyWorkspaceChanges,
    buildWorkspaceSnapshot,
    diffWorkspaceFiles,
    formatPromptPath,
    promptLabel,
    readWorkspaceFromFs,
    safeSegment
} from '../terminal/terminal-workspace.js';
import {
    REPO_DIR,
    applyFractchWorkspace,
    deleteWorktreeFile,
    getDefaultAuthor,
    getFs,
    git,
    prepareFractchWorkspace
} from './browser-git';
import {formatStatusRows} from './status-format';
import {currentUser, setShellUser} from './shell-user';

const bytesEqual = (a, b) => {
    if (!a || !b || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
        if (a[i] !== b[i]) return false;
    }
    return true;
};

const safeGitPath = value => {
    const path = String(value || '').replace(/^\.\//, '');
    const parts = path.split('/');
    if (!path || path.startsWith('/') || parts.some(part => !part || part === '.' || part === '..') ||
        parts[0] === '.git') {
        throw new Error(`invalid path: ${value}`);
    }
    return path;
};

const statusLines = async () => {
    const matrix = await git.statusMatrix({fs: getFs(), dir: REPO_DIR});
    return formatStatusRows(matrix);
};

const stagePaths = async args => {
    const fs = getFs();
    const matrix = await git.statusMatrix({fs, dir: REPO_DIR});
    const requested = args.length === 0 || args.includes('.') || args.includes('-A') ?
        null : new Set(args.filter(arg => !arg.startsWith('-')).map(safeGitPath));
    let count = 0;
    for (const [filepath, , workdir] of matrix) {
        if (requested && !requested.has(filepath)) continue;
        if (workdir === 0) {
            await git.remove({fs, dir: REPO_DIR, filepath});
        } else {
            await git.add({fs, dir: REPO_DIR, filepath});
        }
        count += 1;
    }
    return count;
};

const SHELL_HELP = `SKY Terminal 版本 v1.0

  files      cat cp file find head ln ls md mkdir mv rm rmdir stat tail touch tree wc
  text       awk column comm cut diff expand fold grep join nl od paste rev rg sed sort
             split strings tac tee tr uniq xargs
  data       base64 gzip jq md5sum
  shell      alias bash clear date du echo env expr history hostname printf pwd readlink
             seq sleep timeout which whoami
  project    git (see: git help), info, whoami

Not available in the browser: curl, python3, sqlite3, tar and other host-only tools.
`;

const gitHelp = `Supported git commands:
  status, add, rm, commit, log, branch, checkout, diff --name-only,
  config, remote, rev-parse
Use SKYEditor's Version Control window for clone, pull, push, and merges.\n`;

const createGitCommand = state => defineCommand('git', async args => {
    if (typeof state.prepareGit === 'function') await state.prepareGit();
    const fs = getFs();
    const subcommand = args.shift() || 'help';
    state.usedGit = true;
    try {
        switch (subcommand) {
            case 'help':
            case '--help':
                return {stdout: gitHelp, stderr: '', exitCode: 0};
            case 'init':
                return {stdout: 'Repository already initialized\n', stderr: '', exitCode: 0};
            case 'status': { // eslint-disable-line no-case-declarations
                const branch = await git.currentBranch({fs, dir: REPO_DIR, fullname: false});
                const lines = await statusLines();
                const summary = lines.length ? `${lines.join('\n')}\n` : 'nothing to commit, working tree clean\n';
                return {
                    stdout: `On branch ${branch || '(detached)'}\n${summary}`,
                    stderr: '',
                    exitCode: 0
                };
            }
            case 'add': { // eslint-disable-line no-case-declarations
                const count = await stagePaths(args);
                return {stdout: `staged ${count} file${count === 1 ? '' : 's'}\n`, stderr: '', exitCode: 0};
            }
            case 'rm': { // eslint-disable-line no-case-declarations
                for (const value of args.filter(arg => !arg.startsWith('-'))) {
                    const filepath = safeGitPath(value);
                    await deleteWorktreeFile(filepath);
                    await git.remove({fs, dir: REPO_DIR, filepath});
                }
                state.worktreeChanged = true;
                return {stdout: '', stderr: '', exitCode: 0};
            }
            case 'commit': { // eslint-disable-line no-case-declarations
                const messageIndex = args.indexOf('-m');
                const message = messageIndex === -1 ? '' : args[messageIndex + 1];
                if (!message) throw new Error('usage: git commit -m "message"');
                const oid = await git.commit({
                    fs,
                    dir: REPO_DIR,
                    message,
                    author: getDefaultAuthor()
                });
                return {stdout: `[${oid.slice(0, 7)}] ${message}\n`, stderr: '', exitCode: 0};
            }
            case 'log': { // eslint-disable-line no-case-declarations
                const commits = await git.log({fs, dir: REPO_DIR, depth: 20});
                const oneline = args.includes('--oneline');
                const output = commits.map(({oid, commit}) => {
                    if (oneline) return `${oid.slice(0, 7)} ${commit.message.split('\n')[0]}`;
                    return `commit ${oid}\nAuthor: ${commit.author.name} <${commit.author.email}>\n\n    ${commit.message}`;
                }).join('\n');
                return {stdout: `${output}\n`, stderr: '', exitCode: 0};
            }
            case 'branch': { // eslint-disable-line no-case-declarations
                const current = await git.currentBranch({fs, dir: REPO_DIR, fullname: false});
                if (args[0] === '-d' && args[1]) {
                    await git.deleteBranch({fs, dir: REPO_DIR, ref: args[1]});
                    return {stdout: `Deleted branch ${args[1]}\n`, stderr: '', exitCode: 0};
                }
                if (args[0]) {
                    await git.branch({fs, dir: REPO_DIR, ref: args[0]});
                    return {stdout: '', stderr: '', exitCode: 0};
                }
                const branches = await git.listBranches({fs, dir: REPO_DIR});
                return {
                    stdout: `${branches.map(branch => `${branch === current ? '*' : ' '} ${branch}`).join('\n')}\n`,
                    stderr: '',
                    exitCode: 0
                };
            }
            case 'checkout': { // eslint-disable-line no-case-declarations
                if (!args[0]) throw new Error('usage: git checkout <branch>');
                await git.checkout({fs, dir: REPO_DIR, ref: args[0], force: true});
                state.worktreeChanged = true;
                return {stdout: `Switched to ${args[0]}\n`, stderr: '', exitCode: 0};
            }
            case 'diff': { // eslint-disable-line no-case-declarations
                const lines = await statusLines();
                const output = args.includes('--name-only') ? lines.map(line => line.slice(3)) : lines;
                return {stdout: `${output.join('\n')}${output.length ? '\n' : ''}`, stderr: '', exitCode: 0};
            }
            case 'config': { // eslint-disable-line no-case-declarations
                const path = args.filter(arg => !arg.startsWith('-'))[0];
                const value = args.filter(arg => !arg.startsWith('-'))[1];
                if (!path) throw new Error('usage: git config <key> [value]');
                if (typeof value === 'string') {
                    await git.setConfig({fs, dir: REPO_DIR, path, value});
                    return {stdout: '', stderr: '', exitCode: 0};
                }
                const result = await git.getConfig({fs, dir: REPO_DIR, path});
                return {stdout: result ? `${result}\n` : '', stderr: '', exitCode: result ? 0 : 1};
            }
            case 'remote': { // eslint-disable-line no-case-declarations
                const remotes = await git.listRemotes({fs, dir: REPO_DIR});
                const verbose = args.includes('-v');
                const lines = remotes.map(({remote, url}) => {
                    if (verbose) return `${remote}\t${url} (fetch)\n${remote}\t${url} (push)`;
                    return remote;
                });
                return {stdout: `${lines.join('\n')}${lines.length ? '\n' : ''}`, stderr: '', exitCode: 0};
            }
            case 'rev-parse': { // eslint-disable-line no-case-declarations
                if (args.includes('--abbrev-ref') && args.includes('HEAD')) {
                    const branch = await git.currentBranch({fs, dir: REPO_DIR, fullname: false});
                    return {stdout: `${branch || 'HEAD'}\n`, stderr: '', exitCode: 0};
                }
                const oid = await git.resolveRef({fs, dir: REPO_DIR, ref: args[0] || 'HEAD'});
                return {stdout: `${oid}\n`, stderr: '', exitCode: 0};
            }
            default:
                return {stdout: '', stderr: `git: '${subcommand}' is not supported here\n${gitHelp}`, exitCode: 1};
        }
    } catch (error) {
        return {stdout: '', stderr: `git: ${error.message || error}\n`, exitCode: 1};
    }
});

const LS_HELP = `ls: list directory contents (Windows dir style)

Usage: ls [OPTION]... [FILE]...
  -a            do not ignore entries starting with .
  -A            like -a, but do not list . and ..
  -d            list directories themselves, not their contents
  -f            do not sort
  -F            append indicator (/, @) to entries
  -h            human-readable sizes
  -l, -1        long / single-column listing (default)
  -r            reverse order while sorting
  -S            sort by file size, largest first
  -t            sort by modification time, newest first
`;

const createLsCommand = () => defineCommand('ls', async (args, ctx) => {
    const fs = ctx.fs;
    const cwd = ctx.cwd;

    const pad = n => String(n).padStart(2, '0');
    const formatDate = date => (
        `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())}  ${pad(date.getHours())}:${pad(date.getMinutes())}`
    );
    const formatHumanSize = bytes => {
        if (bytes < 1024) return `${bytes} B`;
        if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
        return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    };

    let showAll = false;
    let almostAll = false;
    let directoryOnly = false;
    let reverse = false;
    let sortBySize = false;
    let sortByTime = false;
    let classify = false;
    let humanReadable = false;
    let noSort = false;
    const paths = [];
    let literal = false;

    for (const arg of args) {
        if (literal) {
            paths.push(arg);
        } else if (arg === '--') {
            literal = true;
        } else if (arg === '--help') {
            return {stdout: LS_HELP, stderr: '', exitCode: 0};
        } else if (arg.startsWith('-') && arg !== '-') {
            for (const flag of arg.slice(1)) {
                switch (flag) {
                    case 'a': showAll = true; break;
                    case 'A': almostAll = true; break;
                    case 'd': directoryOnly = true; break;
                    case 'f': noSort = true; break;
                    case 'F': classify = true; break;
                    case 'h': humanReadable = true; break;
                    case 'l':
                    case '1': break;
                    case 'r': reverse = true; break;
                    case 'S': sortBySize = true; break;
                    case 't': sortByTime = true; break;
                    default:
                        return {stdout: '', stderr: `ls: invalid option -- '${flag}'\n`, exitCode: 2};
                }
            }
        } else {
            paths.push(arg);
        }
    }

    const targets = paths.length ? paths : ['.'];
    const out = [];
    const errors = [];

    const row = item => {
        const sizeField = item.isDirectory ?
            '<DIR>'.padEnd(13) :
            (humanReadable ? formatHumanSize(item.size) : item.size.toLocaleString('en-US')).padStart(13);
        const suffix = classify ?
            (item.isDirectory ? '/' : (item.isSymbolicLink ? '@' : '')) : '';
        return `${formatDate(item.mtime)}  ${sizeField}  ${item.name}${suffix}`;
    };

    for (const target of targets) {
        const absolute = fs.resolvePath(cwd, target);
        let stat;
        try {
            stat = await fs.stat(absolute);
        } catch (e) {
            errors.push(`ls: cannot access '${target}': ${e.message || e}`);
            continue;
        }

        if (!stat.isDirectory || directoryOnly) {
            if (targets.length > 1) out.push('', `${absolute}:`, '');
            out.push(row({
                name: target,
                isDirectory: stat.isDirectory,
                isSymbolicLink: stat.isSymbolicLink,
                size: stat.size,
                mtime: stat.mtime
            }));
            continue;
        }

        let dirents;
        try {
            dirents = fs.readdirWithFileTypes ?
                await fs.readdirWithFileTypes(absolute) :
                (await fs.readdir(absolute)).map(name => ({
                    name,
                    isFile: false,
                    isDirectory: false,
                    isSymbolicLink: false
                }));
        } catch (e) {
            errors.push(`ls: cannot open directory '${target}': ${e.message || e}`);
            continue;
        }

        const items = dirents
            .filter(entry => showAll || almostAll || !entry.name.startsWith('.'))
            .map(entry => ({
                name: entry.name,
                isDirectory: entry.isDirectory,
                isSymbolicLink: entry.isSymbolicLink,
                size: 0,
                mtime: new Date(0)
            }));
        for (const item of items) {
            try {
                const s = await fs.stat(fs.resolvePath(absolute, item.name));
                item.size = s.size;
                item.mtime = s.mtime;
            } catch (e) {
                // Keep the defaults when an entry disappears mid-listing.
            }
        }

        if (!noSort) {
            const byName = (a, b) => a.name.localeCompare(b.name);
            if (sortBySize) items.sort((a, b) => (b.size - a.size) || byName(a, b));
            else if (sortByTime) items.sort((a, b) => ((b.mtime - a.mtime) || byName(a, b)));
            else items.sort(byName);
            if (reverse) items.reverse();
        }

        if (targets.length > 1) out.push('', `${absolute}:`, '');
        else out.push(`Directory of ${absolute}`, '');
        for (const item of items) out.push(row(item));

        const fileCount = items.filter(i => !i.isDirectory).length;
        const dirCount = items.length - fileCount;
        const totalSize = items.filter(i => !i.isDirectory).reduce((sum, i) => sum + i.size, 0);
        const sizeText = humanReadable ? formatHumanSize(totalSize) : totalSize.toLocaleString('en-US');
        out.push(
            '',
            `     ${fileCount} File(s)      ${sizeText}${humanReadable ? '' : ' bytes'}`,
            `     ${dirCount} Dir(s)`
        );
    }

    return {
        stdout: out.length ? `${out.join('\n')}\n` : '',
        stderr: errors.length ? `${errors.join('\n')}\n` : '',
        exitCode: errors.length ? 2 : 0
    };
});

// Windows-style shorthand for mkdir.
const createMdCommand = () => defineCommand('md', async (args, ctx) => (
    ctx.exec('mkdir', {cwd: ctx.cwd, args})
));

const createTerminalSession = ({vm, projectTitle}) => {
    let title = projectTitle || '';
    let beforeSnapshot = buildWorkspaceSnapshot(vm, title);
    let files = Object.assign({}, beforeSnapshot.files);
    let dirs = beforeSnapshot.dirs.slice();
    let pending = null;
    let gitReadyPromise = null;

    const ensureGitReady = () => {
        if (!vm) return Promise.reject(new Error('当前没有打开作品'));
        if (!gitReadyPromise) {
            gitReadyPromise = prepareFractchWorkspace(vm).catch(error => {
                gitReadyPromise = null;
                throw error;
            });
        }
        return gitReadyPromise;
    };

    const refreshFromVm = (after, options) => {
        const nextSeed = buildWorkspaceSnapshot(vm, title);
        const preserveExtras = !!(options && options.preserveExtras) && !!after;
        const preservedFiles = {};
        const preservedDirs = [];
        if (preserveExtras) {
            Object.keys(after.files).forEach(path => {
                if (!Object.prototype.hasOwnProperty.call(nextSeed.files, path) &&
                    !Object.prototype.hasOwnProperty.call(beforeSnapshot.files, path)) {
                    preservedFiles[path] = after.files[path];
                }
            });
            after.dirs.forEach(dir => {
                if (nextSeed.dirs.indexOf(dir) === -1 && beforeSnapshot.dirs.indexOf(dir) === -1) {
                    preservedDirs.push(dir);
                }
            });
        }
        beforeSnapshot = Object.assign({}, nextSeed, {
            files: Object.assign({}, nextSeed.files, preservedFiles),
            dirs: Array.from(new Set(nextSeed.dirs.concat(preservedDirs)))
        });
        files = Object.assign({}, beforeSnapshot.files);
        dirs = beforeSnapshot.dirs.slice();
    };

    const infoText = cwd => {
        const project = beforeSnapshot.projectName || '未加载作品';
        const workspacePath = formatPromptPath(cwd || WORKSPACE_ROOT);
        const projectCount = Object.keys(files).length;
        return [
            'SKY Terminal 版本 v1.0',
            '',
            `  项目      ${project}`,
            `  工作区    ${workspacePath}`,
            `  用户      ${currentUser()}@skyeditor`,
            `  文件      ${projectCount}`,
            `  目录      ${dirs.length}`,
            '  Shell     just-bash (browser)',
            ''
        ].join('\n');
    };

    const run = async (command, cwd = WORKSPACE_ROOT) => {
        const rawCommand = String(command == null ? '' : command);
        const trimmed = rawCommand.trim();
        if (!trimmed) {
            return {stdout: '', stderr: '', exitCode: 0, cwd, worktreeChanged: false};
        }
        if (/^help\s*$/.test(trimmed)) {
            return {stdout: SHELL_HELP, stderr: '', exitCode: 0, cwd, worktreeChanged: false};
        }
        if (/^whoami\s*$/.test(trimmed)) {
            return {stdout: `${currentUser()}\n`, stderr: '', exitCode: 0, cwd, worktreeChanged: false};
        }

        const state = {
            usedGit: false,
            worktreeChanged: false,
            prepareGit: ensureGitReady
        };
        const usesGit = /(^|[;&|]\s*)git(\s|$)/.test(trimmed);
        if (usesGit) {
            await ensureGitReady();
        }

        const fs = new InMemoryFs(Object.assign({}, files));
        for (const dir of dirs) {
            try {
                await fs.mkdir(dir, {recursive: true});
            } catch (e) {
                // 已存在的目录 / 非法路径由后续命令自行报错。
            }
        }

        const bash = new Bash({
            cwd,
            fs,
            customCommands: [
                createGitCommand(state),
                defineCommand('info', async (args, ctx) => ({
                    stdout: infoText(ctx && ctx.cwd ? ctx.cwd : cwd),
                    stderr: '',
                    exitCode: 0
                })),
                createLsCommand(),
                createMdCommand()
            ]
        });

        const result = await bash.exec(rawCommand);
        const nextCwd = result.env && result.env.PWD ? result.env.PWD : cwd;

        if (state.usedGit) {
            if (state.worktreeChanged) {
                pending = {kind: 'git'};
                return {
                    ...result,
                    cwd: nextCwd,
                    worktreeChanged: true,
                    syncKind: 'git'
                };
            }
            return {...result, cwd: nextCwd, worktreeChanged: false};
        }

        const after = await readWorkspaceFromFs(fs);
        const diff = diffWorkspaceFiles(files, after.files);
        if (diff.hasChanges) {
            pending = {
                kind: 'files',
                before: beforeSnapshot,
                after
            };
            files = after.files;
            dirs = after.dirs;
            return {
                ...result,
                cwd: nextCwd,
                worktreeChanged: true,
                syncKind: 'files'
            };
        }
        files = after.files;
        dirs = after.dirs;
        return {...result, cwd: nextCwd, worktreeChanged: false};
    };

    const syncPending = async () => {
        const job = pending;
        pending = null;
        if (!job) return {changed: false, warnings: []};
        if (job.kind === 'git') {
            await applyFractchWorkspace(vm);
            refreshFromVm(null, {preserveExtras: false});
            return {changed: true, warnings: []};
        }
        const result = await applyWorkspaceChanges(vm, job.before, job.after);
        if (result && result.noProject) {
            files = job.after.files;
            dirs = job.after.dirs;
            beforeSnapshot = Object.assign({}, beforeSnapshot, {files, dirs});
            return result;
        }
        refreshFromVm(job.after, {preserveExtras: true});
        return result;
    };

    const setProjectTitle = nextTitle => {
        title = nextTitle || '';
    };

    return {
        run,
        syncPending,
        hasPending: () => !!pending,
        getInfoText: infoText,
        getProjectName: () => beforeSnapshot.projectName || safeSegment(title),
        getPrompt: (cwd) => `${promptLabel(cwd || WORKSPACE_ROOT)} `,
        getPromptPath: (cwd) => formatPromptPath(cwd || WORKSPACE_ROOT),
        refresh: () => refreshFromVm(null, {preserveExtras: false}),
        setProjectTitle,
        dispose: () => {
            pending = null;
            gitReadyPromise = null;
        }
    };
};

// 兼容旧调用方：单次命令接口（无 UI 会自动同步回作品）。
let legacySession = null;
let legacyVm = null;
let legacyTitle = null;
const runBrowserCommand = async (command, cwd = WORKSPACE_ROOT, options = {}) => {
    if (options && options.session) {
        const result = await options.session.run(command, cwd);
        if (result.worktreeChanged && options.session.hasPending()) {
            try {
                const sync = await options.session.syncPending();
                result.syncWarnings = sync.warnings || [];
            } catch (error) {
                result.syncError = error;
            }
        }
        return result;
    }
    if (!legacySession || legacyVm !== options.vm || legacyTitle !== options.projectTitle) {
        legacyVm = options.vm || null;
        legacyTitle = options.projectTitle || '';
        legacySession = createTerminalSession({vm: legacyVm, projectTitle: legacyTitle});
    }
    const result = await legacySession.run(command, cwd);
    if (result.worktreeChanged && legacySession.hasPending()) {
        try {
            const sync = await legacySession.syncPending();
            result.syncWarnings = sync.warnings || [];
        } catch (error) {
            result.syncError = error;
        }
    }
    return result;
};

export {
    createTerminalSession,
    runBrowserCommand,
    setShellUser,
    WORKSPACE_ROOT
};