/**
 * SKYEditor「运行」窗口命令表
 * ---------------------------------------------------------------------------
 * 这里只描述「输入什么」和「打开哪个功能」，具体的窗口开关由 sky-run-dialog
 * 通过 props 注入，避免运行窗口和设置 / 文件管理 / 终端各自维护第二套实现。
 *
 * 后续新增命令时优先在这里补一条：
 *   - aliases 用于精确匹配，可同时写英文与中文别名；
 *   - label / description 只用于下拉建议；
 *   - id 对应 sky-run-dialog 里的动作分支。
 */
export const SKY_RUN_COMMANDS = [
    {
        id: 'terminal',
        display: 'cmd',
        label: '终端',
        aliases: ['cmd', 'cmd.exe', 'terminal', '终端'],
        description: '打开浏览器虚拟终端'
    },
    {
        id: 'settings',
        display: 'settings',
        label: '设置',
        aliases: ['setting', 'settings', '设置'],
        description: '打开设置窗口'
    },
    {
        id: 'files',
        display: 'file',
        label: '文件管理',
        aliases: ['file', 'files', 'explorer', '文件'],
        description: '打开当前作品的文件管理'
    },
    {
        id: 'about',
        display: 'about',
        label: '关于',
        aliases: ['about', '关于'],
        description: '打开“设置 > 关于”'
    },
    {
        id: 'account',
        display: 'account',
        label: '账号',
        aliases: ['account', '账号'],
        description: '打开“设置 > 账号”'
    }
];

export const normalizeRunCommand = value => String(
    value === null || typeof value === 'undefined' ? '' : value
)
    .trim()
    .toLowerCase();

export const findRunCommand = value => {
    const normalized = normalizeRunCommand(value);
    if (!normalized) return null;
    return SKY_RUN_COMMANDS.find(command => command.aliases.some(
        alias => alias.toLowerCase() === normalized
    )) || null;
};

// 下拉建议里只展示可读的英文入口，不把 cmd.exe / 中文别名堆成一行。
export const getRunCommandAliasLabel = command => (
    command && command.display ? command.display : ''
);
