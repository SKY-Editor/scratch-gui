/**
 * SKYEditor 错误代码总表
 *
 * 这里是**唯一真源**：错误代码、名称、原因、检查步骤、终端别名和自动匹配规则
 * 全部集中在本文件。`crash-diagnostics.js` 只负责运行（采集、分类、生成报告），
 * 不再自己维护一份目录，避免"改了一处、另一处还是旧的"。
 *
 * 代码分段（段号只表示归属，不代表顺序）：
 *   SKY-UI-xxxx       界面与 React 层（含调试器性能页布局）
 *   SKY-BLOCKS-xxxx   积木 / Blockly
 *   SKY-VM-xxxx       虚拟机运行时
 *   SKY-PROJ-xxxx     项目格式、导入导出、素材
 *   SKY-3D-xxxx       3D 引擎、模型、贴图、缩略图、坐标、3D 项目格式
 *   SKY-RENDER-xxxx   2D 渲染器（scratch-render / WebGL）
 *   SKY-FS-xxxx       文件管理（项目结构树、下载）
 *   SKY-TERM-xxxx     终端、/repo 工作区、Git
 *   SKY-NET / STORAGE / EXT / PAINT / MANUAL / UNKNOWN
 *
 * 加一条新错误时只需要在下面补一个对象，终端别名、错误代码表、崩溃页、
 * 自动分类会同时生效。字段说明：
 *   code      代码，必须唯一
 *   category  分类名（终端按分类分组显示）
 *   title     一句话名称，崩溃页黄字位置显示
 *   severity  高 / 中 / 低 / 信息 / 未知
 *   summary   这段是"到底发生了什么"，写给用户看
 *   causes    可能原因（3~5 条）
 *   checks    建议检查（3~5 条，必须可操作）
 *   aliases   终端 execute/editor end-<别名> 可直接触发的名字
 *   module    归属模块，用于自动分类加权：3d / vm / gui / terminal / blocks / paint / storage / project / fs / extension / net
 *   match     自动分类使用的正则，只在**脱敏后**的文本上匹配（URL 和 .js 文件名会被剔除）。
 *             可包含 head / action / stack / source 四类信号：head=4、action=3、
 *             stack=2、source=3、module=5。声明了 head 的规则必须先命中 head 才
 *             会计分（action / stack 只做佐证，不能单独定类）；minScore 可进一步
 *             要求上下文达到最低分（避免单个通用词误判整类错误）
 *   related   相关的错误代码，崩溃页和日志里会一起列出来
 */

const CODE_ENTRIES = [
    // ── 界面与 React ────────────────────────────────────────────────
    {
        code: 'SKY-UI-0001',
        category: '界面渲染',
        title: 'React 界面渲染失败',
        severity: '高',
        summary: 'React 在渲染组件树时抛出了异常，编辑器界面无法继续绘制。',
        causes: [
            '组件收到的 props 或 state 为空、类型不正确',
            '项目数据缺少字段，导致列表、舞台或属性面板读取失败',
            '最近修改的组件存在未捕获的边界条件',
            '第三方 UI 组件在当前浏览器环境下不兼容'
        ],
        checks: [
            '查看日志中的“组件堆栈”，定位最内层的业务组件',
            '回忆崩溃前最后打开的面板、项目或设置项',
            '检查最近一次代码改动是否涉及该组件的渲染分支',
            '尝试新建项目；如果首页也崩溃，优先检查全局组件或主题代码'
        ],
        aliases: ['ui', 'react', 'render', '界面', '渲染', '界面渲染', '功能', '页面'],
        module: 'gui',
        match: {
            head: [/element type is invalid/i, /undefined is not a function/i],
            action: [/渲染/, /render/i],
            source: [/^react$/i]
        },
        related: ['SKY-UI-0003', 'SKY-UI-0009', 'SKY-3D-0006']
    },
    {
        code: 'SKY-UI-0002',
        category: '组件生命周期',
        title: '组件生命周期执行失败',
        severity: '高',
        summary: '组件在挂载、更新或卸载阶段执行生命周期代码时发生异常。',
        causes: [
            'componentDidMount / useEffect 中访问了尚未初始化的对象',
            '异步回调在组件卸载后继续更新状态',
            'ResizeObserver、requestAnimationFrame 等监听器未正确清理'
        ],
        checks: [
            '查看错误堆栈中是否出现 componentDidMount、useEffect 或 update',
            '检查崩溃前是否快速切换了项目、主题或窗口',
            '确认异步任务是否有 disposed / cancelled 保护'
        ],
        aliases: ['lifecycle', 'component', 'useeffect', '生命周期', '组件', '挂载'],
        module: 'gui',
        match: {head: [/componentDidMount/i, /useEffect/i], action: [/生命周期/]},
        related: ['SKY-UI-0004']
    },
    {
        code: 'SKY-UI-0003',
        category: '界面渲染',
        title: '渲染过程中修改了状态',
        severity: '中',
        summary: '组件在 render 阶段更新了全局状态，React 因此丢弃了这一帧并可能反复重渲染。',
        causes: [
            '在 render 里 dispatch 了 Redux action',
            '在 render 里调用了会触发订阅的方法',
            '组件把“计算”写成了“写状态”'
        ],
        checks: [
            '搜索该组件的 render / 函数体里是否有 dispatch 或 setState',
            '把副作用移到 componentDidMount 或 useEffect',
            '确认订阅回调没有在渲染期同步触发'
        ],
        aliases: ['setstate', 'state-update', '状态更新', '渲染中更新', 'state'],
        module: 'gui',
        match: {head: [/Cannot update during an existing state transition/i], action: [/状态更新/]},
        related: ['SKY-UI-0001']
    },
    {
        code: 'SKY-UI-0004',
        category: '组件生命周期',
        title: '组件卸载后仍在更新',
        severity: '中',
        summary: '组件已经卸载，异步任务仍尝试更新它的状态或访问它的 DOM。',
        causes: [
            '请求 / 定时器 / 帧回调没有在卸载时取消',
            '闭包持有已经销毁的组件实例',
            '窗口被关闭后后台任务仍在跑'
        ],
        checks: [
            '确认组件卸载时清理了定时器、监听器和请求',
            '给异步回调加 mounted 判断',
            '检查崩溃前是否关闭了某个窗口或切换了项目'
        ],
        aliases: ['unmounted', 'disposed', '卸载', '销毁'],
        module: 'gui',
        match: {head: [/unmounted component/i, /after unmount/i], action: [/卸载/]},
        related: ['SKY-UI-0002']
    },
    {
        code: 'SKY-UI-0005',
        category: '主题与窗口',
        title: '主题或窗口层异常',
        severity: '中',
        summary: '主题样式、窗口管理器或层叠上下文在处理时失败，表现为窗口错位、透明或盖住内容。',
        causes: [
            '主题 CSS 变量缺失或class 名冲突',
            '窗口 z-index / portal 容器被移除',
            '多套主题组件同时挂载'
        ],
        checks: [
            '确认崩溃前是否切换过主题或窗口布局',
            '检查 DOM 里是否有残留的旧主题根节点',
            '临时切回默认主题，看问题是否消失'
        ],
        aliases: ['theme', 'window', '主题', '窗口', '皮肤'],
        module: 'gui',
        match: {head: [/theme/i, /z-index/i], action: [/主题/, /窗口/]},
        related: ['SKY-UI-0001']
    },

    {
        code: 'SKY-UI-0006',
        category: '界面渲染',
        title: '扩展库图标加载失败处理异常',
        severity: '中',
        summary: '扩展卡片的图标加载失败后，兜底处理函数读取了不存在的事件节点，在错误回调里又抛出一个 TypeError，最终升级成崩溃页。图标失败本身不该影响编辑器。',
        causes: [
            '扩展图标地址 404 / 超时，触发图片 onError',
            'CachedImage 的失败回调只传了 {target}，没有 currentTarget',
            'handleIconError 直接读 e.currentTarget.dataset，没有判空',
            '滚动扩展库时大量卡片同时进入视口，失败回调集中触发，问题被放大'
        ],
        checks: [
            '在日志里搜索 reading \'dataset\' 和 handleIconError',
            '断网或屏蔽图标 CDN 后滚动扩展库，确认是否复现',
            '检查 CachedImage fail() 传给 onError 的参数是否包含 currentTarget',
            '确认 handleIconError 使用 currentTarget || target，并在节点缺失时直接返回',
            '终端执行 execute/error library-icon 查看这条错误，或 end-library-icon 复现'
        ],
        aliases: [
            'library-icon', 'icon-error', 'dataset', 'handleIconError',
            '扩展库图标', '图标加载失败', '图标错误'
        ],
        module: 'gui',
        match: {
            head: [/reading 'dataset'/i, /reading "dataset"/i],
            stack: [/handleIconError/i, /LibraryItemComponent\.handleImageError/i],
            action: [/扩展库/, /素材库/, /图标/]
        },
        related: ['SKY-UNKNOWN-0001', 'SKY-EXT-0001', 'SKY-NET-0001']
    },

    {
        code: 'SKY-UI-0007',
        category: '调试器与布局',
        title: '性能页拖动布局失败',
        severity: '中',
        summary: '调试器性能页编辑布局时，拖动卡片经过其它卡片，代码把卡片数据对象当成 DOM 元素去加落点高亮 class，读到 undefined.classList，抛出 TypeError 并进入崩溃页。',
        causes: [
            'updateDropTarget 里直接调用 dropTarget.classList.add，但 dropTarget 是卡片数据对象，不是 DOM 元素',
            '卡片数据对象只保存 key / size / rect，DOM 元素保存在 card.element 上，没有 classList',
            '拖动第一次命中另一张卡片时就会触发，通常在松手前中断整个编辑器'
        ],
        checks: [
            '日志里搜索 reading \'add\'、updateDropTarget、sa-perf-card-drop-target',
            '打开调试器性能页，右键进入编辑布局，拖动任意卡片经过另一张卡片复现',
            '确认 updateDropTarget / clearDropTarget 使用 dropTarget.element.classList，而不是 dropTarget.classList',
            '终端执行 execute/error debugger-layout 查看本说明，或 execute/editor end-debugger-layout 复现'
        ],
        aliases: [
            'debugger-layout', 'performance-layout', 'drop-target', 'updateDropTarget',
            '性能布局', '拖动布局', '布局拖动', '性能页拖动'
        ],
        module: 'gui',
        match: {
            head: [/reading 'add'/i, /reading "add"/i],
            stack: [/updateDropTarget/i],
            action: [/性能/, /布局/, /调试器/, /拖动/]
        },
        related: ['SKY-UI-0001', 'SKY-EXT-0001', 'SKY-UNKNOWN-0001']
    },

    {
        code: 'SKY-UI-0008',
        category: '键盘与输入',
        title: '键盘事件缺少 key 导致崩溃',
        severity: '中',
        summary: 'keydown 监听在输入法组合输入或合成事件里拿到没有 key 的事件，直接 toLowerCase() 抛 TypeError 并弹崩溃页。触发点是 FindBar.eventKeyDown。',
        causes: [
            '输入法组合输入（中文候选词）或浏览器合成 keydown 时 e.key 为 undefined',
            '事件由 iframe、窗口管理器或测试脚本合成派发，只带了少量字段',
            'FindBar.eventKeyDown 在 document 捕获阶段直接 e.key.toLowerCase()，没有类型判断',
            '窗口菜单、暂停快捷键等其它全局 keydown 监听存在同类写法'
        ],
        checks: [
            '在日志里搜索 reading \'toLowerCase\' 与 FindBar.eventKeyDown',
            '在 Agent 设置页的 API Key / 模型名称输入框用中文输入法输入，确认不再弹出崩溃页',
            '确认 eventKeyDown 先把 key 归一化为字符串，为空时直接 return',
            '终端执行 execute/error keyboard-key 查看本说明',
            '终端执行 execute/editor end-keyboard-key 可触发同类蓝屏（仅测试用）'
        ],
        aliases: [
            'keyboard-key', 'keydown', 'key-missing', 'find-bar', 'event-keydown',
            '键盘', '按键', '键盘事件', '输入法', '搜索栏'
        ],
        module: 'gui',
        match: {
            head: [/reading 'toLowerCase'/i, /reading "toLowerCase"/i],
            stack: [/FindBar\.eventKeyDown/i, /eventKeyDown/i],
            action: [/键盘/, /按键/, /输入/, /搜索/]
        },
        related: ['SKY-UI-0001', 'SKY-UNKNOWN-0001']
    },

    {
        code: 'SKY-UI-0009',
        category: '界面渲染',
        title: 'React Hook 或模块导出不可用',
        severity: '高',
        summary: 'React 组件渲染或前端模块调用时使用了当前环境不存在的 Hook / 导出成员。' +
            'webpack 编译后的函数调用会表现为 TypeError: Object(...) is not a function，' +
            '顶层错误边界因此进入崩溃页。',
        causes: [
            '在 React 17 等旧版本环境中调用了 React 18 才有的 Hook（如 useSyncExternalStore、useId、useTransition）',
            '命名导入的成员在目标模块中不存在（构建时通常伴随 export ... was not found 警告）',
            'CommonJS / ESM 模块互操作导致导入结果为 undefined 或非函数',
            '热更新时浏览器执行了修改过程中的旧中间编译产物'
        ],
        checks: [
            '在错误信息中搜索 Object(...) is not a function，并查看“组件堆栈”最内层的业务组件',
            '核对该组件从 react 导入的 Hook 是否与当前 React 版本兼容（本编辑器为 React 17）',
            '检查构建输出是否出现 export ... was not found 警告，并核对导入路径',
            '刷新页面排除热更新中间态；如果只在某次修改后出现，回退最近改动验证',
            '终端执行 execute/error react-hook-export 查看本说明'
        ],
        aliases: [
            'react-hook', 'hook-export', 'object-not-function', 'useSyncExternalStore',
            '模块导出', 'Hook 不可用', 'Object(...) is not a function'
        ],
        module: 'gui',
        match: {
            head: [
                /Object\(\.\.\.\) is not a function/i,
                /Invalid hook call/i,
                /\buse(?:SyncExternalStore|InsertionEffect|DeferredValue)\b.*(?:not a function|undefined)/i,
                /\buse(?:Id|Transition)\b.*(?:not a function|undefined)/i
            ],
            stack: [/renderWithHooks/i, /mountIndeterminateComponent/i, /beginWork/i, /performUnitOfWork/i],
            action: [/渲染/, /render/i],
            source: [/^react$/i]
        },
        related: ['SKY-UI-0001', 'SKY-EXT-0001', 'SKY-UNKNOWN-0001']
    },

    // ── 积木 / Blockly ─────────────────────────────────────────────
    {
        code: 'SKY-BLOCKS-0001',
        category: '代码块引擎',
        title: 'Blockly 代码块引擎加载失败',
        severity: '高',
        summary: '积木编辑器依赖的 Blockly 资源没有成功加载或初始化。',
        causes: [
            '懒加载的 scratch-blocks 脚本被浏览器缓存、代理或网络拦截',
            '构建产物缺失或版本不匹配',
            '浏览器禁用了 Web Worker、动态 import 或所需 API'
        ],
        checks: [
            '打开开发者工具的 Network，确认 scratch-blocks 相关脚本是否 200',
            '强制刷新并清除缓存后重试',
            '更换浏览器或关闭拦截脚本的扩展后重试',
            '如果只在某个项目出现，尝试导出项目并新建项目对比'
        ],
        aliases: ['blocks', 'blockly', 'scratch-blocks', 'codeblocks', '积木', '代码块', '代码块引擎', '代码'],
        module: 'blocks',
        match: {head: [/blockly/i, /scratch-blocks/i], stack: [/Blockly\./], action: [/代码块/]},
        related: ['SKY-BLOCKS-0002', 'SKY-BLOCKS-0003']
    },
    {
        code: 'SKY-BLOCKS-0002',
        category: '代码块引擎',
        title: '积木工具箱生成失败',
        severity: '高',
        summary: '按角色类型生成工具箱（toolbox）时失败，积木区可能空白或停在上一组积木上。',
        causes: [
            '角色类型 / 空间标记缺失，工具箱分支没有命中',
            '工具箱 XML 里引用了未注册的积木类型',
            '切换角色时工具箱正在重建，旧引用已被销毁'
        ],
        checks: [
            '确认当前选中角色的类型（2D / 3D）是否正常',
            '在控制台搜索“未注册的积木”类警告',
            '切换到另一个角色再切回来，确认是否复现',
            '如果是 3D 角色，检查 3D 运动积木是否已注册到 VM'
        ],
        aliases: ['toolbox', '工具箱', '积木区', '分类'],
        module: 'blocks',
        match: {head: [/toolbox/i, /\bxml\b/i], action: [/工具箱/]},
        related: ['SKY-BLOCKS-0001', 'SKY-3D-0043']
    },
    {
        code: 'SKY-BLOCKS-0003',
        category: '代码块引擎',
        title: '积木拖拽或注入异常',
        severity: '中',
        summary: '把积木拖进工作区、或把积木从背包/别的角色复制过来时失败。',
        causes: [
            '拖拽通道上的闸门拒绝了这次投放（空间不匹配）',
            '目标角色的工作区尚未就绪',
            '积木 XML 与当前 VM 版本不兼容'
        ],
        checks: [
            '看右下角是否有“没有造型 / 空间不匹配”一类提示',
            '确认目标角色是否刚被创建或刚切换过',
            '重新拖一次并观察控制台是否有闸门拒绝日志'
        ],
        aliases: ['drag', 'drop', 'inject', '拖拽', '投放', '注入'],
        module: 'blocks',
        match: {head: [/\bdrag(?:ging)?\b/i, /\bdrop(?:ped|ping)?\b/i], action: [/拖拽/, /投放/]},
        related: ['SKY-BLOCKS-0002']
    },
    {
        code: 'SKY-BLOCKS-0004',
        category: '代码块引擎',
        title: '积木组件方法绑定失败',
        severity: '高',
        summary: 'Blocks 组件在构造函数里用 lodash.bindAll 批量绑定事件方法时，' +
            '列表中的某个方法名在实例上不存在或不是函数；lodash 的 createWrap 随即抛出 ' +
            'TypeError: Expected a function，积木区无法挂载并进入崩溃页。' +
            '本次日志发生在分割积木区功能开发中途的热更新阶段：bindAll 已登记新增交互方法，' +
            '但对应方法实现尚未进入当前编译模块，属于开发中途的瞬态错误；' +
            '此前该类错误没有匹配规则，被归为 SKY-UNKNOWN-0001。',
        causes: [
            'bindAll 列表中登记的方法名在 Blocks 上不存在、拼写不一致或不是函数',
            '开发热更新（HMR）时先编译了 bindAll 列表、对应方法实现还没写进当前模块，或编辑到一半触发了自动刷新',
            '最近新增的交互方法没有写进 class，或浏览器仍在运行旧版本的构建产物',
            'lodash.bindAll / createWrap 收到 undefined 等非函数值'
        ],
        checks: [
            '核对 src/containers/blocks.jsx 构造函数 bindAll 列表中的每个方法名，确认类上都有对应实现',
            '开发环境出现时等待 Webpack 编译完成并强制刷新页面；生产环境重新构建后确认没有旧 chunk 缓存',
            '查看错误堆栈是否包含 createWrap → apply → new Blocks，确认是 Blocks 方法绑定阶段失败',
            '终端执行 execute/error SKY-BLOCKS-0004 查看说明，或 execute/editor end-blocks-bind 复现并验证崩溃页与终端输出'
        ],
        aliases: ['blocks-bind', 'bindall', 'bind-all', 'blocks-bindall', '积木绑定', '方法绑定', '积木组件绑定'],
        module: 'blocks',
        match: {stack: [/createWrap/i]},
        related: ['SKY-BLOCKS-0001', 'SKY-UI-0002']
    },

    // ── 虚拟机 ─────────────────────────────────────────────────────
    {
        code: 'SKY-VM-0001',
        category: '虚拟机运行时',
        title: 'Scratch VM 运行时异常',
        severity: '高',
        summary: '项目运行时、角色或积木执行阶段抛出了未处理异常。',
        causes: [
            '项目文件结构损坏或包含不兼容的扩展积木',
            '扩展在加载或执行时访问了不存在的角色、变量或素材',
            '运行中的脚本触发了浏览器不支持的 API'
        ],
        checks: [
            '查看日志中的错误消息和 VM 状态（是否已加载、当前角色）',
            '尝试不运行项目，只打开编辑器是否仍然崩溃',
            '禁用最近启用的扩展或 Mods 后重试',
            '用备份的 .sb3 文件打开，确认是否为项目数据问题'
        ],
        aliases: ['vm', 'runtime', 'target', '虚拟机', '运行时', '角色', '脚本'],
        module: 'vm',
        match: {
            head: [/\btarget\b/i, /\bruntime\b/i],
            stack: [/Target\./, /Runtime\./],
            action: [/虚拟机/],
            minScore: 6
        },
        related: ['SKY-VM-0004', 'SKY-VM-0003']
    },
    {
        code: 'SKY-VM-0002',
        category: '项目读写',
        title: '项目加载或保存失败',
        severity: '高',
        summary: '项目文件在解析、导入、保存或导出过程中失败。',
        causes: [
            '项目文件不是有效的 .sb3 / project.json',
            '素材缺失、压缩包损坏或文件体积超过浏览器限制',
            '浏览器存储空间不足，保存时写入失败'
        ],
        checks: [
            '确认原项目文件可以正常打开，并保留一份未修改的备份',
            '查看日志中的文件名、错误消息和浏览器存储状态',
            '尝试导出当前未保存文件，避免继续覆盖原文件',
            '清理浏览器站点数据后再试，但先备份项目'
        ],
        aliases: [
            'project', 'project-load', 'project-save', 'sb3',
            '作品', '项目', '项目加载', '项目保存', '内容', '导入', '导出', '读写'
        ],
        module: 'project',
        match: {head: [/project\.json/i, /sb3/i, /zip/i], action: [/项目/, /导入/, /导出/]},
        related: ['SKY-PROJ-0001', 'SKY-3D-0050']
    },
    {
        code: 'SKY-VM-0003',
        category: '虚拟机运行时',
        title: '角色创建或克隆失败',
        severity: '高',
        summary: '新建角色、复制角色或“克隆自己”时失败，可能表现为角色缺失或脚本断掉。',
        causes: [
            '角色数据缺少必需字段（造型、脚本、变量）',
            '克隆数量达到上限',
            '角色空间 / 类型标记异常，创建分支没有命中'
        ],
        checks: [
            '确认是“新建”“复制”还是“克隆自己”触发的',
            '看角色列表里是否多出一个空角色',
            '克隆相关的检查克隆上限（Scratch 默认 300）',
            '导出项目再读回，确认是否与存档有关'
        ],
        aliases: ['clone', 'sprite-create', '克隆', '角色创建', '新建角色'],
        module: 'vm',
        match: {head: [/clone/i], action: [/克隆/, /新建角色/]},
        related: ['SKY-3D-0042', 'SKY-VM-0001']
    },
    {
        code: 'SKY-VM-0004',
        category: '虚拟机运行时',
        title: '积木执行抛出异常',
        severity: '中',
        summary: '某块积木在运行时抛错，脚本被中断，其余脚本继续运行。',
        causes: [
            '积木参数类型不对（例如把文字当坐标）',
            '访问了已删除的角色、变量或素材',
            '积木依赖的对象在当前项目状态下不存在'
        ],
        checks: [
            '查看日志里的积木 opcode 和参数',
            '用单步 / 分段运行的方式定位是哪一块积木',
            '确认该积木是否属于 3D 分类，且当前角色类型匹配'
        ],
        aliases: ['block-exec', 'opcode', '积木执行', '脚本报错'],
        module: 'vm',
        match: {head: [/opcode/i], stack: [/executeBlock/, /BlockUtility/]},
        related: ['SKY-VM-0001', 'SKY-3D-0043']
    },
    {
        code: 'SKY-VM-0005',
        category: '虚拟机运行时',
        title: '角色序列化字段缺失',
        severity: '中',
        summary: '角色转成存档结构时缺少必需字段，读回后可能变成“半残”角色。',
        causes: [
            '新增字段只在写入端加、读取端没有兜底',
            '角色由扩展或导入流程手工构造，绕过了标准创建',
            '旧项目迁移没有覆盖到这种角色'
        ],
        checks: [
            '导出项目，用压缩工具看 project.json 里该角色缺哪个字段',
            '确认该角色是新建的、导入的还是旧项目里的',
            '对比同类型正常角色的字段差异'
        ],
        aliases: ['serialize', 'tojson', '序列化', '字段缺失'],
        module: 'vm',
        match: {head: [/serialize/i, /toJSON/i], action: [/序列化/]},
        related: ['SKY-PROJ-0001', 'SKY-3D-0041']
    },

    // ── 项目格式与素材 ──────────────────────────────────────────────
    {
        code: 'SKY-PROJ-0001',
        category: '项目格式',
        title: '项目文件结构损坏',
        severity: '高',
        summary: 'project.json 缺少必需字段、结构不合法，或版本标记无法识别。',
        causes: [
            '文件被外部工具改坏或被截断',
            '来自其他编辑器导出的非标准 sb3',
            '保存过程中断，写出了半个文件'
        ],
        checks: [
            '用压缩工具打开项目包，确认 project.json 存在且能解析',
            '对比备份文件的大小和修改时间',
            '尝试用备份替换后打开'
        ],
        aliases: ['format', 'json', '格式', '结构', '损坏'],
        module: 'project',
        match: {head: [/JSON\.parse/i, /Unexpected token/i], action: [/结构/, /格式/]},
        related: ['SKY-VM-0002', 'SKY-PROJ-0002']
    },
    {
        code: 'SKY-PROJ-0002',
        category: '项目格式',
        title: '素材缺失或损坏',
        severity: '高',
        summary: '项目引用的造型、声音、模型或贴图在包内找不到，或解码失败。',
        causes: [
            '素材文件被手工删除或改名',
            'md5ext 与包内文件名不一致',
            '下载 / 传输过程中素材被截断'
        ],
        checks: [
            '在项目包里核对 md5ext 与实际文件名',
            '确认是哪个角色、哪个槽位引用了缺失素材',
            '从备份恢复该素材，或让角色改用现有素材'
        ],
        aliases: ['asset', 'costume-missing', '素材', '缺失', '造型丢失', '声音丢失'],
        module: 'project',
        match: {head: [/asset/i, /md5/i], action: [/素材/, /造型/, /声音/]},
        related: ['SKY-3D-0020', 'SKY-PROJ-0001']
    },
    {
        code: 'SKY-PROJ-0003',
        category: '项目格式',
        title: '保存或导出中断',
        severity: '高',
        summary: '保存 / 导出流程在中途失败，可能没有产出文件，或产出的文件不完整。',
        causes: [
            '浏览器存储配额耗尽',
            '素材体积过大，序列化时内存不足',
            '用户在中途关闭了窗口或切换了项目'
        ],
        checks: [
            '先尝试“另存为”导出到本地，避免继续覆盖',
            '查看浏览器存储占用',
            '留意导出大模型项目时的内存占用'
        ],
        aliases: ['save', 'export', '保存', '导出', '另存为'],
        module: 'project',
        match: {head: [/saveProject/i, /quota/i], action: [/保存/, /导出/]},
        related: ['SKY-STORAGE-0002', 'SKY-3D-0051']
    },
    {
        code: 'SKY-PROJ-0004',
        category: '项目格式',
        title: '导入格式不受支持',
        severity: '中',
        summary: '导入的文件不是当前编辑器能识别的格式，或与当前项目类型冲突。',
        causes: [
            '把 .skye3d 拖进了纯 2D 项目',
            '文件扩展名与实际内容不符',
            '导入的是角色 / 素材而不是完整项目'
        ],
        checks: [
            '确认文件真实类型（压缩包内是否有 project.json）',
            '确认当前标签页的项目类型',
            '改用“导入角色”或新建对应类型项目后再试'
        ],
        aliases: ['import', 'unsupported', '导入格式', '不支持'],
        module: 'project',
        match: {head: [/unsupported/i, /invalid file/i], action: [/导入/]},
        related: ['SKY-VM-0002', 'SKY-3D-0050']
    },
    {
        code: 'SKY-PROJ-0005',
        category: '项目格式',
        title: '角色包打包或解包失败',
        severity: '中',
        summary: '.sprite3 在打包导出或解包导入时失败。',
        causes: [
            '角色引用的素材在内存里已经释放',
            '模型 / 贴图资产没有正确写进包',
            '包内 project.json 结构与新版不兼容'
        ],
        checks: [
            '确认失败发生在导出还是导入',
            '解压 .sprite3 检查内部文件清单',
            '确认该角色是 2D 还是 3D，两者打包内容不同'
        ],
        aliases: ['sprite3', 'sprite-pack', '角色包', '打包'],
        module: 'project',
        match: {head: [/sprite3/i], action: [/角色包/, /打包/]},
        related: ['SKY-PROJ-0002', 'SKY-3D-0033']
    },

    // ── 3D 引擎 ────────────────────────────────────────────────────
    {
        code: 'SKY-3D-0001',
        category: '3D 引擎',
        title: 'WebGL 上下文创建失败',
        severity: '高',
        summary: '3D 视图需要 WebGL，但当前设备或浏览器没能创建上下文，3D 舞台不可用。',
        causes: [
            '显卡驱动 / 浏览器禁用了硬件加速',
            '同一页面创建的 WebGL 上下文数量超过上限',
            '远程桌面、虚拟机或省电模式下没有可用的 GPU'
        ],
        checks: [
            '在浏览器设置里打开硬件加速后重启浏览器',
            '访问 chrome://gpu 查看 WebGL 是否可用',
            '关闭其他占用大量 WebGL 的标签页',
            '如果是远程桌面，尝试在本机打开'
        ],
        aliases: ['webgl', 'context', 'gpu', '3d-init', '上下文', '显卡'],
        module: '3d',
        match: {
            head: [/WebGL/i, /\bwebgl2\b/i, /context lost/i, /\bgetContext\s*\(/i, /\b3D context\b/i],
            action: [/3D/, /WebGL/]
        },
        related: ['SKY-3D-0002', 'SKY-RENDER-0001']
    },
    {
        code: 'SKY-3D-0002',
        category: '3D 引擎',
        title: 'WebGL 上下文丢失',
        severity: '高',
        summary: '运行中 GPU 上下文被系统回收，3D 画面会突然变黑或冻结。',
        causes: [
            '显卡驱动重置或切换独显 / 核显',
            '显存不足，被其他程序挤占',
            '标签页长时间在后台被浏览器降级'
        ],
        checks: [
            '刷新页面看是否恢复',
            '关闭其他吃显存的程序或标签页',
            '减少同屏模型数量或降低贴图尺寸'
        ],
        aliases: ['context-lost', 'gpu-reset', '上下文丢失', '黑屏'],
        module: '3d',
        match: {head: [/context lost/i], action: [/上下文丢失/]},
        related: ['SKY-3D-0001', 'SKY-3D-0005']
    },
    {
        code: 'SKY-3D-0003',
        category: '3D 引擎',
        title: '3D 引擎尚未初始化',
        severity: '中',
        summary: '在引擎创建完成之前就调用了渲染或截取缩略图。',
        causes: [
            '舞台刚挂载、canvas 尺寸还是 0',
            '项目切换过程中旧引擎已销毁、新引擎还没建好',
            '调用了尚未 ready 的调试钩子'
        ],
        checks: [
            '确认 3D 舞台是否已经出现画面',
            '切换项目后稍等一秒再看',
            '查看日志里引擎创建的时间点与报错时间点'
        ],
        aliases: ['engine-not-ready', 'not-initialized', '引擎未初始化'],
        module: '3d',
        match: {head: [/engine.*not.*init/i], action: [/未初始化/]},
        related: ['SKY-3D-0001', 'SKY-3D-0030']
    },
    {
        code: 'SKY-3D-0004',
        category: '3D 引擎',
        title: '单个角色同步到 3D 场景失败',
        severity: '中',
        summary: '把某个角色的状态写进 3D 场景时出错，该角色这一帧没有更新，其余角色不受影响。',
        causes: [
            '角色状态字段类型不对（例如坐标是字符串或 NaN）',
            '角色已被删除但场景里还有它的节点',
            '模型尚未加载完，节点结构不完整'
        ],
        checks: [
            '看日志里是哪个角色、哪个字段出错',
            '检查该角色的 3D 属性面板数值是否正常',
            '删除并重新创建该角色，确认是否复现'
        ],
        aliases: ['sync', 'scene-sync', '场景同步'],
        module: '3d',
        match: {head: [/syncTargets/i], action: [/场景同步/]},
        related: ['SKY-3D-0040', 'SKY-3D-0005']
    },
    {
        code: 'SKY-3D-0005',
        category: '3D 引擎',
        title: '3D 渲染帧异常',
        severity: '中',
        summary: '3D 视图在渲染某一帧时抛错。画面可能卡住一帧，下一帧会继续尝试。',
        causes: [
            '场景里有非法数值（NaN 位置 / 0 缩放）',
            '后处理通道在尺寸切换时引用了旧缓冲',
            '模型几何体被释放后仍被绘制'
        ],
        checks: [
            '确认画面是偶发黑一帧还是持续不动',
            '查看日志里同一帧的连续报错次数',
            '关闭后处理或阴影，确认是否与某个渲染通道有关'
        ],
        aliases: ['frame', 'render-loop', '帧循环', '绘制失败'],
        module: '3d',
        match: {head: [/render.*3D/i], action: [/3D 视图绘制/, /帧/]},
        related: ['SKY-3D-0002', 'SKY-3D-0004']
    },
    {
        code: 'SKY-3D-0006',
        category: '3D 引擎',
        title: '2D 渲染器访问了没有绘制对象的角色',
        severity: '高',
        summary: '3D 角色不参与 2D 渲染，所以没有 drawable；但有代码仍拿它的 drawableID 去查渲染器，拿到 undefined 后继续读字段，直接抛错。',
        causes: [
            '某处 UI / 舞台代码默认“每个角色都有绘制对象”',
            '3D 角色刚被独立出去，旧的调用点没有一起改',
            '新建的 3D 角色在 2D 渲染器里还留着一条旧记录'
        ],
        checks: [
            '看日志“错误堆栈”里最内层的调用方（例如 TargetHighlight.render）',
            '确认出错角色是不是 3D 角色（角色列表里的类型标记）',
            '在该调用点加“没有绘制对象就跳过”的判断，而不是在渲染器里兜底'
        ],
        aliases: [
            'drawable', 'drawable-null', 'needsConvexHullPoints', '绘制对象',
            '3d-in-2d', '2d-renderer'
        ],
        module: '3d',
        match: {
            head: [/drawableID/i, /needsConvexHullPoints/i, /_visibleDrawList/i],
            stack: [/RenderWebGL\.getBounds/, /TargetHighlight/]
        },
        related: ['SKY-3D-0007', 'SKY-RENDER-0002', 'SKY-UI-0001']
    },
    {
        code: 'SKY-3D-0007',
        category: '3D 引擎',
        title: '3D 角色被 2D 渲染器绘制',
        severity: '中',
        summary: '3D 角色的造型被画到了 2D 舞台上，表现为“3D 角色身上冒出一个 2D 造型”。',
        causes: [
            '角色创建时没有按类型跳过 createDrawable',
            '读盘时先创建绘制对象、后读到类型标记，中间没有回头对账',
            '克隆体复制了类型但没有同步绘制对象'
        ],
        checks: [
            '确认该角色在角色列表里显示的类型',
            '打开项目立刻观察，还是运行一段时间后出现',
            '检查项目存档里该角色的类型字段是否存在'
        ],
        aliases: ['2d-costume-on-3d', 'ghost-costume', '2d造型', '幽灵造型'],
        module: '3d',
        match: {head: [/createDrawable/i], action: [/2D 造型/]},
        related: ['SKY-3D-0006', 'SKY-3D-0041']
    },

    // ── 3D 模型 ────────────────────────────────────────────────────
    {
        code: 'SKY-3D-0010',
        category: '3D 模型',
        title: 'GLB / glTF 模型解析失败',
        severity: '中',
        summary: '模型文件结构与 glTF 规范不符，或引用了包内不存在的贴图 / 缓冲。',
        causes: [
            '文件其实不是 glTF（扩展名被改过）',
            '使用了 draco / meshopt 压缩，但解码器没有加载',
            'glTF 的外部 .bin / 贴图没有一起导入'
        ],
        checks: [
            '用在线 glTF 校验工具检查该文件',
            '确认导出时是否勾选了压缩',
            '改用 .glb 单文件格式重新导出后导入'
        ],
        aliases: ['glb', 'gltf', '模型解析', '模型加载失败'],
        module: '3d',
        match: {head: [/\bGLTFLoader\b/, /\bglTF\b/, /\bGLTF\b/, /\.(?:gltf|glb)\b/i], action: [/模型/]},
        related: ['SKY-3D-0013', 'SKY-3D-0016']
    },
    {
        code: 'SKY-3D-0011',
        category: '3D 模型',
        title: 'OBJ 模型解析失败',
        severity: '中',
        summary: 'OBJ 文本解析失败，常见于超大文件或非标准面索引。',
        causes: [
            '文件里有 NaN 或超出范围的顶点索引',
            '文件是二进制或压缩过的，不是纯文本 OBJ',
            '面数过多，解析时内存不足'
        ],
        checks: [
            '用文本编辑器确认文件开头是 v / f 这类关键字',
            '换一个导出工具重新导出',
            '先简化模型再导入'
        ],
        aliases: ['obj', 'obj-load', 'OBJ 模型'],
        module: '3d',
        match: {
            head: [
                /\bOBJLoader\b/,
                /\.obj\b/i,
                /\bOBJ\b.*(?:模型|解析|加载|文件|parse|load)/,
                /(?:模型|解析|加载|文件|parse|load).*\bOBJ\b/
            ],
            action: [/模型/]
        },
        related: ['SKY-3D-0010', 'SKY-3D-0014']
    },
    {
        code: 'SKY-3D-0012',
        category: '3D 模型',
        title: 'STL 模型解析失败',
        severity: '中',
        summary: 'STL 文件头或三角形数据不合法，无法转成几何体。',
        causes: [
            '文件被截断',
            'ASCII / 二进制格式判断错误',
            '文件里没有三角形数据'
        ],
        checks: [
            '确认文件大小是否明显偏小',
            '用切片软件打开确认文件本身完好',
            '换 ASCII STL 重新导出'
        ],
        aliases: ['stl', 'stl-load', 'STL 模型'],
        module: '3d',
        match: {
            head: [
                /\bSTLLoader\b/,
                /\.stl\b/i,
                /\bSTL\b.*(?:模型|解析|加载|文件|parse|load)/,
                /(?:模型|解析|加载|文件|parse|load).*\bSTL\b/
            ],
            action: [/模型/]
        },
        related: ['SKY-3D-0010', 'SKY-3D-0013']
    },
    {
        code: 'SKY-3D-0013',
        category: '3D 模型',
        title: '模型不含可渲染内容',
        severity: '中',
        summary: '模型解析成功，但里面没有网格，只有空节点 / 相机 / 灯光，于是画面上什么都看不到。',
        causes: [
            '导出时只导出了空场景',
            '所有网格都被隐藏或缩放到 0',
            '模型只有骨骼 / 动画，没有绑定网格'
        ],
        checks: [
            '换一个模型确认 3D 舞台本身是否正常',
            '在原软件里确认该文件确实有可见网格',
            '重新导出并勾选“包含网格”'
        ],
        aliases: ['no-mesh', 'empty-model', '空模型', '无网格'],
        module: '3d',
        match: {
            head: [
                /\bno mesh\b/i,
                /\bempty\s+(?:mesh|geometry|model)\b/i,
                /\b(?:mesh|geometry|model)\s+is\s+empty\b/i,
                /(?:空模型|无网格|没有网格)/
            ],
            action: [/模型/]
        },
        related: ['SKY-3D-0010', 'SKY-3D-0032']
    },
    {
        code: 'SKY-3D-0014',
        category: '3D 模型',
        title: '模型体积超出限制',
        severity: '中',
        summary: '模型过大，导入时会长时间占用内存，甚至让标签页卡死。',
        causes: [
            '模型面数过高（百万级三角面）',
            '贴图分辨率过大',
            '一个角色里塞了多个大模型'
        ],
        checks: [
            '先在建模软件里减面 / 压贴图',
            '把大模型拆成多个角色',
            '观察导入后 JS 堆内存是否持续增长'
        ],
        aliases: ['too-large', 'memory', '模型过大', '内存不足'],
        module: '3d',
        match: {
            head: [
                /\bout of memory\b/i,
                /\b(?:model|mesh|geometry|file|asset)\b.*\btoo large\b/i,
                /\btoo large\b.*\b(?:model|mesh|geometry|file|asset)\b/i
            ],
            action: [/模型/]
        },
        related: ['SKY-3D-0013', 'SKY-STORAGE-0002']
    },
    {
        code: 'SKY-3D-0015',
        category: '3D 模型',
        title: '模型引用不存在',
        severity: '中',
        summary: '角色记录了“当前模型是哪一条”，但模型清单里找不到这个 id。',
        causes: [
            '模型被删除后，当前模型 id 没有一起更新',
            '从别的项目复制角色时模型清单没有跟过来',
            '手工改过 project.json'
        ],
        checks: [
            '打开 3D 画室的模型列表，确认条数与当前模型',
            '删除该角色里失效的模型条目',
            '重新指定一个现有模型'
        ],
        aliases: ['model-missing', 'modelid', '模型丢失', '模型引用'],
        module: '3d',
        match: {head: [/modelId/i], action: [/模型引用/]},
        related: ['SKY-3D-0016', 'SKY-3D-0041']
    },
    {
        code: 'SKY-3D-0016',
        category: '3D 模型',
        title: '模型数据为空',
        severity: '中',
        summary: '模型条目的数据字段是空的（没有 base64、没有资产引用），无法加载。',
        causes: [
            '导入过程中断，只写入了条目没写入数据',
            '旧格式迁移时没有搬到新字段',
            '资产写入失败又被静默跳过'
        ],
        checks: [
            '检查 project.json 里该模型条目的字段',
            '重新导入一次模型',
            '确认项目包里有对应的模型文件'
        ],
        aliases: ['model-empty', 'model-data', '模型数据为空'],
        module: '3d',
        match: {head: [/model.*data/i], action: [/模型/]},
        related: ['SKY-3D-0015', 'SKY-PROJ-0002']
    },

    // ── 3D 贴图 ────────────────────────────────────────────────────
    {
        code: 'SKY-3D-0020',
        category: '3D 贴图',
        title: '贴图资产缺失',
        severity: '中',
        summary: '角色引用了贴图，但项目资产库里取不到这张图，模型会显示为纯色。',
        causes: [
            '贴图条目被删除，但材质的 textureId 没有更新',
            '资产 md5 与包内文件不一致',
            '从背包 / 别的项目导入时只带了引用没带图'
        ],
        checks: [
            '检查 3D 画室的贴图清单',
            '确认项目包里存在该 md5 对应的文件',
            '重新导入贴图后，重新指定给模型'
        ],
        aliases: ['texture', 'texture-missing', '贴图', '贴图丢失'],
        module: '3d',
        match: {head: [/texture/i], action: [/贴图/]},
        related: ['SKY-3D-0021', 'SKY-PROJ-0002']
    },
    {
        code: 'SKY-3D-0021',
        category: '3D 贴图',
        title: '贴图解码失败',
        severity: '中',
        summary: '贴图文件存在但浏览器解不出图像，表现为材质变白或变黑。',
        causes: [
            '文件实际不是图片（扩展名被改过）',
            '使用了浏览器不支持的格式（如部分 DDS / TGA）',
            '图片尺寸超过显卡最大纹理尺寸'
        ],
        checks: [
            '用图片查看器打开确认文件本身可用',
            '转成 PNG / JPEG 后重新导入',
            '把超大贴图缩到 4096 以内'
        ],
        aliases: ['texture-decode', 'image', '贴图解码'],
        module: '3d',
        match: {head: [/decode/i, /image/i], action: [/贴图/], minScore: 5},
        related: ['SKY-3D-0020', 'SKY-PAINT-0002']
    },

    // ── 3D 缩略图 ──────────────────────────────────────────────────
    {
        code: 'SKY-3D-0030',
        category: '3D 缩略图',
        title: '缩略图生成失败：场景里没有该物体',
        severity: '低',
        summary: '要给角色拍缩略图时，3D 场景里还没有它的节点（刚创建或被隐藏）。',
        causes: [
            '角色刚创建，引擎还没同步到这一帧',
            '角色不在内容层，本来就不该有 3D 节点',
            '引擎已销毁但仍在排队拍照'
        ],
        checks: [
            '确认该角色的类型是否为 3D',
            '稍等一秒看卡片是否自己出现图',
            '如果一直为空，检查 3D 舞台是否在运行'
        ],
        aliases: ['thumb-missing', 'thumbnail', '缩略图缺失', '缩略图失败'],
        module: '3d',
        match: {head: [/thumbnail/i, /captureTarget/i], action: [/缩略图/]},
        related: ['SKY-3D-0031', 'SKY-3D-0032']
    },
    {
        code: 'SKY-3D-0031',
        category: '3D 缩略图',
        title: '缩略图生成失败：模型尚未就绪',
        severity: '低',
        summary: '拍图时模型还在异步解析，拿到的是空包围盒，于是这一轮没有产出图。',
        causes: [
            '模型较大，解析比拍图慢',
            '贴图还在从资产库解码',
            '连续切换模型，前一次加载被取消'
        ],
        checks: [
            '等模型加载完，卡片会自动补图',
            '确认模型是否真的解析成功（有没有报 SKY-3D-0010）',
            '减少模型体积'
        ],
        aliases: ['thumb-pending', 'thumb-not-ready', '缩略图未就绪'],
        module: '3d',
        match: {head: [/captureTarget/i], action: [/缩略图/]},
        related: ['SKY-3D-0030', 'SKY-3D-0010']
    },
    {
        code: 'SKY-3D-0032',
        category: '3D 缩略图',
        title: '缩略图内容为空',
        severity: '低',
        summary: '渲染完成了，但包围盒是空的或整张图透明，卡片上显示为空白。',
        causes: [
            '模型没有网格（见 SKY-3D-0013）',
            '所有材质完全透明',
            '物体缩放为 0'
        ],
        checks: [
            '在 3D 舞台里确认该角色肉眼可见',
            '检查模型是否只有空节点',
            '检查缩放与不透明度'
        ],
        aliases: ['thumb-blank', 'blank-thumbnail', '空白缩略图'],
        module: '3d',
        match: {head: [/empty box/i], action: [/缩略图/]},
        related: ['SKY-3D-0013', 'SKY-3D-0030']
    },
    {
        code: 'SKY-3D-0033',
        category: '3D 缩略图',
        title: '缩略图无法写入项目',
        severity: '低',
        summary: '缩略图生成了，但写进项目包 / 从包里读回时失败，重开项目又要重拍。',
        causes: [
            'PNG 编码失败或超出体积限制',
            '包内路径冲突',
            '读盘时图片数据损坏'
        ],
        checks: [
            '确认导出的包里是否存在缩略图文件',
            '重新导出一次项目',
            '查看读盘日志里是否有解码失败'
        ],
        aliases: ['thumb-persist', 'thumbnail-save', '缩略图写入'],
        module: '3d',
        match: {head: [/thumbnail.*save/i], action: [/缩略图/]},
        related: ['SKY-3D-0030', 'SKY-PROJ-0005']
    },
    {
        code: 'SKY-3D-0034',
        category: '3D 模型',
        title: '3D 模型导入按钮无法打开文件选择器',
        severity: '中',
        summary: '点击 3D 画室“+ 添加模型”时，handleImportClick 被 React 以未绑定的 this 调用，读取 this.fileInput 立即抛 TypeError，随后被崩溃页记为 SKY-UNKNOWN-0001。贴图上传按钮有同类风险。',
        causes: [
            'class 组件的 handleImportClick / handleTextureUploadClick 没有在构造函数里 bind(this)',
            'JSX 直接写 onClick={this.handleImportClick}，事件触发时 this 为 undefined',
            '方法内部依赖 this.fileInput / this.textureInput 实例字段',
            '生产构建启用严格模式，未绑定 this 不会自动指向组件实例'
        ],
        checks: [
            '日志中搜索 reading \'fileInput\' 和 handleImportClick',
            '在 3D 画室点击“+ 添加模型”复现',
            '检查这两个方法是否在 constructor 里 bind，或改用箭头函数',
            '修复后重新构建，确认点击能打开系统文件选择器'
        ],
        aliases: ['import-model', 'fileInput', '模型导入', '添加模型', '贴图上传', 'handleImportClick'],
        module: '3d',
        match: {
            head: [/reading 'fileInput'/i, /reading "fileInput"/i, /fileInput.*undefined/i],
            stack: [/handleImportClick/i],
            action: [/3D.*模型/, /模型导入/, /添加模型/, /导入模型/]
        },
        related: ['SKY-UNKNOWN-0001', 'SKY-3D-0006']
    },
    {
        code: 'SKY-3D-0035',
        category: '3D 角色',
        title: '场景面板切换角色时崩溃',
        severity: '中',
        summary: '在 3D 或混合项目的预览区打开「场景」面板，点击角色行切换模型/角色时，handleSelectTarget 没有绑定 this，读取 this.props.vm 立即抛 TypeError，随后被崩溃页记为 SKY-UNKNOWN-0001。',
        causes: [
            'Sky3dStage 的 handleSelectTarget 没有在构造函数里 bind(this)',
            'JSX 直接写 onClick={this.handleSelectTarget}，事件触发时 this 为 undefined',
            '方法内部依赖 this.props.vm.setEditingTarget',
            '场景树把混合项目的 2D 界面角色也列进来，点击 UI 行会走同一条崩溃路径'
        ],
        checks: [
            '日志中搜索 reading \'props\' 和 handleSelectTarget',
            '在纯 3D / 混合项目的预览区打开「场景」面板，点击角色行复现',
            '检查 constructor 是否 bind 了 handleSelectTarget',
            '混合项目确认场景面板只列 3D 角色，不把「界面」当成立方体'
        ],
        aliases: ['scene-panel', 'select-target', '场景切换', '切换模型', 'handleSelectTarget', 'reading props'],
        module: '3d',
        match: {
            head: [/reading 'props'/i, /reading "props"/i],
            stack: [/handleSelectTarget/i]
        },
        related: ['SKY-UNKNOWN-0001', 'SKY-3D-0006']
    },

    // ── 3D 坐标与运动 ──────────────────────────────────────────────
    {
        code: 'SKY-3D-0040',
        category: '3D 坐标',
        title: '3D 坐标写入失败',
        severity: '中',
        summary: '把 x / y / z 写进角色时发现数值不是有限数字，位置会被丢弃或变成 NaN。',
        causes: [
            '积木传入了空值或文字',
            '运算结果是 Infinity / NaN',
            '外部脚本直接改了角色字段'
        ],
        checks: [
            '检查最近一次坐标积木的参数',
            '在属性面板确认坐标是否显示为 NaN',
            '把该角色移回 0,0,0 再试'
        ],
        aliases: ['coordinate', 'xyz', 'nan', '坐标', '坐标写入'],
        module: '3d',
        match: {head: [/\bNaN\b/, /\bInfinity\b/], action: [/坐标/], minScore: 5},
        related: ['SKY-3D-0043', 'SKY-3D-0004']
    },
    {
        code: 'SKY-3D-0041',
        category: '3D 坐标',
        title: '3D 角色缺少类型标记',
        severity: '中',
        summary: '角色没有 2D / 3D 类型字段，系统只能按旧规则猜测，容易把 3D 角色当 2D 处理。',
        causes: [
            '项目来自改造前的版本',
            '角色由扩展或脚本手工构造',
            '导入流程没有写入类型字段'
        ],
        checks: [
            '确认项目是否是旧版本保存的',
            '让编辑器做一次自动迁移（会留 .bak）',
            '导出后检查 project.json 里该角色是否有类型字段'
        ],
        aliases: ['space', 'kind', 'no-type', '类型缺失', '空间标记'],
        module: '3d',
        match: {
            head: [
                /\b(?:space|kind)\b.*(?:invalid|missing|unknown|非法|未知|缺失|不合法)/i,
                /(?:invalid|missing|unknown|非法|未知|缺失|不合法).*\b(?:space|kind)\b/i,
                /(?:类型缺失|空间标记)/
            ],
            action: [/类型/],
            minScore: 5
        },
        related: ['SKY-3D-0007', 'SKY-VM-0005']
    },
    {
        code: 'SKY-3D-0042',
        category: '3D 坐标',
        title: '克隆体状态继承失败',
        severity: '中',
        summary: '克隆 3D 角色时，位置 / 模型 / 类型没能完整复制，克隆体落到原点或退回 2D。',
        causes: [
            '克隆流程复制了字段但顺序不对',
            '模型清单是引用类型，被克隆体共享后又被改',
            '克隆体创建后没有重新对账绘制对象'
        ],
        checks: [
            '确认克隆体在角色列表里的类型',
            '确认克隆体位置是否与本体一致',
            '查看日志里是否有 SKY-3D-0007 同时出现'
        ],
        aliases: ['clone-3d', '克隆继承', '克隆体'],
        module: '3d',
        match: {head: [/\bclone(?:d)?\b/i], action: [/克隆/], minScore: 5},
        related: ['SKY-VM-0003', 'SKY-3D-0041']
    },
    {
        code: 'SKY-3D-0043',
        category: '3D 坐标',
        title: '3D 运动积木参数非法',
        severity: '中',
        summary: '3D 运动积木收到的参数无法转换成有效坐标或角度。',
        causes: [
            '坐标积木的输入框留空',
            '变量里存的是文字',
            '角度单位混用（度 / 弧度）'
        ],
        checks: [
            '检查积木输入框是否为空',
            '在变量监视里确认数值',
            '确认角度按“度”填写'
        ],
        aliases: ['motion-3d', 'xyz-block', '运动积木', '3d 运动'],
        module: '3d',
        match: {head: [/sky3d_/i], action: [/3D 运动/]},
        related: ['SKY-3D-0040', 'SKY-BLOCKS-0002']
    },

    // ── 3D 项目格式与导出 ──────────────────────────────────────────
    {
        code: 'SKY-3D-0050',
        category: '3D 项目',
        title: '.skye3d 项目解析失败',
        severity: '高',
        summary: '3D 项目包里的 sky.json 缺失、损坏，或与实际内容不一致。',
        causes: [
            '文件被改过或不是本编辑器导出的',
            '模式标记（纯 3D / 混合）与实际角色不符',
            '包内 model / texture 目录缺失'
        ],
        checks: [
            '解压项目包，确认 sky.json 存在且能被解析',
            '确认 format 字段与扩展名一致',
            '用备份或重新导出替换'
        ],
        aliases: ['skye3d', 'sky-json', '3d-project', '3D 项目'],
        module: 'project',
        match: {head: [/sky\.json/i, /skye3d/i], action: [/3D 项目/]},
        related: ['SKY-VM-0002', 'SKY-PROJ-0001']
    },
    {
        code: 'SKY-3D-0051',
        category: '3D 导出',
        title: 'GLB 导出失败',
        severity: '中',
        summary: '把 3D 角色导出成 GLB 时失败，可能得到空文件或没有文件。',
        causes: [
            '模型里有无法序列化的自定义材质',
            '贴图过大导致编码内存不足',
            '角色在场景里刚被销毁'
        ],
        checks: [
            '换一个简单模型确认导出功能本身可用',
            '确认导出的是当前模型而不是空节点',
            '查看日志里的导出错误'
        ],
        aliases: ['export-glb', 'glb-export', 'GLB 导出'],
        module: '3d',
        match: {head: [/GLTFExporter/i], action: [/导出/]},
        related: ['SKY-3D-0054', 'SKY-3D-0052']
    },
    {
        code: 'SKY-3D-0052',
        category: '3D 导出',
        title: 'OBJ 导出失败',
        severity: '中',
        summary: '导出 OBJ 失败，或导出的文件缺少材质说明。',
        causes: [
            '模型使用了 OBJ 不支持的材质特性',
            '几何体索引异常',
            '导出过程中角色被删除'
        ],
        checks: [
            '确认导出后是否同时生成了 .mtl',
            '换 GLB 导出对比',
            '确认模型在场景里仍然可见'
        ],
        aliases: ['export-obj', 'obj-export', 'OBJ 导出'],
        module: '3d',
        match: {head: [/OBJExporter/i], action: [/导出/]},
        related: ['SKY-3D-0051', 'SKY-3D-0054']
    },
    {
        code: 'SKY-3D-0053',
        category: '3D 导出',
        title: 'STL 导出失败',
        severity: '中',
        summary: '导出 STL 失败。注意 STL 不含颜色和材质，导出结果一定比编辑器里“素”。',
        causes: [
            '模型含非三角面几何体',
            '几何体为空',
            '导出过程中对象被销毁'
        ],
        checks: [
            '确认模型确实有三角面',
            '改用 GLB 保留材质',
            '在外部软件里确认导出的 STL 是否有内容'
        ],
        aliases: ['export-stl', 'stl-export', 'STL 导出'],
        module: '3d',
        match: {head: [/STLExporter/i], action: [/导出/]},
        related: ['SKY-3D-0051', 'SKY-3D-0054']
    },
    {
        code: 'SKY-3D-0054',
        category: '3D 导出',
        title: '导出结果为空',
        severity: '中',
        summary: '导出流程没有报错，但结果是空的（0 字节或没有任何网格）。',
        causes: [
            '导出的对象是一个空组',
            '所有网格都被隐藏',
            '过滤器把内容全排除了'
        ],
        checks: [
            '确认导出的是当前选中角色的模型',
            '检查模型可见性',
            '换一个模型导出对比'
        ],
        aliases: ['export-empty', '导出为空'],
        module: '3d',
        match: {
            head: [
                /\b(?:3D|model|mesh|gltf|obj|stl|fbx|sky3d)\b.*\bexport\b/i,
                /\bexport\b.*\b(?:3D|model|mesh|gltf|obj|stl|fbx|sky3d)\b/i
            ],
            action: [/导出/],
            minScore: 5
        },
        related: ['SKY-3D-0013', 'SKY-3D-0051']
    },

    // ── 3D 角色类型与结构 ──────────────────────────────────────────
    {
        code: 'SKY-3D-0060',
        category: '3D 角色',
        title: '3D 角色缺少类型标记，被当成 2D 角色',
        severity: '高',
        summary: '角色结构里没有合法的类型字段（或值不在允许范围内），加载时按 2D 角色处理，于是 3D 角色出现在 2D 舞台上、缩略图回落成造型图。',
        causes: [
            '读盘时旧字段名（space）与新类型字段（kind）对不上',
            '角色是手工拼进 project.json 的，漏了类型字段',
            '第三方工具导出的角色没有这个字段'
        ],
        checks: [
            '查看该角色在存档里的类型字段原值',
            '确认加载时是否走到了“认不出来就当 2D”的兜底分支',
            '把角色类型写回存档后重新打开，观察是否恢复'
        ],
        aliases: ['kind-missing', '类型缺失', '3d-kind'],
        module: '3d',
        match: {head: [/unknown.*kind/i, /kind.*(missing|invalid|非法)/i], action: [/角色类型/]},
        related: ['SKY-3D-0007', 'SKY-3D-0041', 'SKY-3D-0061']
    },
    {
        code: 'SKY-3D-0061',
        category: '3D 角色',
        title: '3D 角色与 2D 造型混装',
        severity: '中',
        summary: '同一个角色同时带着 3D 模型和 2D 造型数据。2D 与 3D 是两种不可互相转换的独立类型，混装后无法判断该按哪套流程渲染与保存。',
        causes: [
            '旧项目里 3D 角色还留着占位造型，新代码把它当成造型数据读',
            '从 2D 角色复制后再塞模型，没有清掉造型',
            '导入时把造型页的“添加造型”用在了 3D 角色上'
        ],
        checks: [
            '检查该角色是否同时有 models 与 costumes 两套数据',
            '确认角色列表里显示的类型与数据是否一致',
            '删除多余的一侧后另存，再重新打开验证'
        ],
        aliases: ['mixed-role', '2d3d-mixed', '混装角色'],
        module: '3d',
        match: {head: [/mixed.*(sprite|role|target)/i], action: [/混装/]},
        related: ['SKY-3D-0060', 'SKY-3D-0041']
    },
    {
        code: 'SKY-3D-0062',
        category: '3D 资产',
        title: '3D 角色资产打包失败',
        severity: '高',
        summary: '保存时模型或贴图没有写进作品包，导致重新打开后模型缺失、缩略图空白。',
        causes: [
            'zip 写入过程中同名文件冲突',
            '模型数据过大，超过了打包上限',
            '浏览器内存不足，Blob 生成到一半被中断'
        ],
        checks: [
            '导出后解包，确认 assets/ 下是否有对应模型文件',
            '查看打包时是否有被跳过的文件清单',
            '换一个小模型重复保存，确认是否与体积有关'
        ],
        aliases: ['pack-assets', '资产打包', 'zip-assets'],
        module: '3d',
        match: {head: [/pack.*asset/i, /asset.*(zip|pack)/i], action: [/保存|导出/]},
        related: ['SKY-3D-0050', 'SKY-3D-0063', 'SKY-PROJ-0003']
    },
    {
        code: 'SKY-3D-0063',
        category: '3D 资产',
        title: '3D 资产路径非法',
        severity: '高',
        summary: '作品包里的模型或贴图路径包含绝对路径、盘符、.. 或非法字符，写到磁盘时会落到预期目录之外，读回来也找不到。',
        causes: [
            '导入的模型文件名带完整本地路径',
            '文件名里含中文标点或 Windows 保留名（con、nul 等）',
            '两个模型同名，只有扩展名不同'
        ],
        checks: [
            '打印出包内所有模型与贴图路径，逐条看是否有 .. 或盘符',
            '确认同名文件是否被重命名',
            '换一个干净文件名重新导入对比'
        ],
        aliases: ['asset-path', '路径非法', 'path-traversal'],
        module: '3d',
        match: {head: [/path.*(invalid|illegal|traversal)/i, /(非法|越界).*路径/], action: [/导入|导出/]},
        related: ['SKY-3D-0062', 'SKY-FS-0001']
    },
    {
        code: 'SKY-3D-0064',
        category: '3D 角色',
        title: '文件管理把 3D 角色映射成 2D 结构',
        severity: '中',
        summary: '文件结构树只认经典角色结构（造型 / 声音 / 积木），把 3D 角色的模型与贴图显示成造型，或干脆显示为空。',
        causes: [
            '文件树按固定字段生成节点，没有按角色类型分派',
            '新格式（.skye3d）没有被文件树识别',
            '路径前缀（assets/、models/）与文件树约定不一致'
        ],
        checks: [
            '打开文件树，确认 3D 角色节点下显示的是模型还是造型',
            '对照作品包实际目录结构，看是否一一对应',
            '确认角色类型字段在文件树读取时是否可用'
        ],
        aliases: ['fs-map', '文件映射', 'tree-map'],
        module: '3d',
        match: {head: [/file.*tree.*(3d|sprite)/i], action: [/文件管理|文件树/]},
        related: ['SKY-3D-0060', 'SKY-FS-0002']
    },
    {
        code: 'SKY-3D-0070',
        category: '3D 模型',
        title: '多模型切换失败',
        severity: '中',
        summary: '角色模型库里有多个模型，切换到另一个模型时没有替换场景里的实体，或切换后位置、材质被重置。',
        causes: [
            '切换时只改了索引，没有销毁旧实体',
            '新模型的包围盒尺寸与旧模型不同，缩放没有重算',
            '切换与缩略图重拍同时发生，互相覆盖'
        ],
        checks: [
            '确认切换后场景里的实体数量有没有变化',
            '对比切换前后位置与缩放',
            '先关闭缩略图重拍，单独验证切换'
        ],
        aliases: ['model-switch', '模型切换', 'multi-model'],
        module: '3d',
        match: {head: [/switch.*model/i, /model.*(switch|index)/i], action: [/模型/]},
        related: ['SKY-3D-0015', 'SKY-3D-0033']
    },
    {
        code: 'SKY-3D-0071',
        category: '3D 模型',
        title: 'FBX 模型解析失败',
        severity: '中',
        summary: 'FBX 文件没能被解析成可渲染的模型，舞台上会退回内置几何体，模型清单里的这一条仍然保留。',
        causes: [
            'FBX 版本过旧或使用了 FBXLoader 不支持的特性',
            '文件是 ASCII FBX，但内容被截断或编码异常',
            '模型依赖外部贴图 / 纹理目录，单文件导入时缺资源',
            '文件扩展名是 .fbx，实际内容不是 FBX'
        ],
        checks: [
            '用 Blender / Maya 重新导出为 FBX 7.4 或 2020 版本再试',
            '确认 FBX 在同目录能独立打开，必要时先嵌入贴图',
            '换 GLB 版本对比，判断是文件问题还是加载器问题',
            '查看终端里的 SKY-3D-0071 详情和原始异常'
        ],
        aliases: ['fbx', 'fbx-load', 'FBX 导入'],
        module: '3d',
        match: {head: [/FBXLoader/i, /\.fbx/i], action: [/模型|导入/]},
        related: ['SKY-3D-0010', 'SKY-3D-0013']
    },
    {
        code: 'SKY-3D-0080',
        category: '3D 性能',
        title: '3D 场景加载超时',
        severity: '中',
        summary: '模型或贴图数量过多、单个模型过大，加载阶段长时间没有响应，表现为打开作品后长时间卡住。',
        causes: [
            '一个角色挂了多个高面数模型',
            '贴图是未压缩的大图（4K 以上）',
            '加载在主线程串行执行，阻塞了界面'
        ],
        checks: [
            '统计作品里模型总数、面数与贴图总字节数',
            '记录从打开到首帧的真实耗时',
            '只保留一个模型打开，确认耗时是否线性下降'
        ],
        aliases: ['load-timeout', '加载超时', 'slow-load'],
        module: '3d',
        match: {
            head: [
                /\b(?:3D|model|mesh|scene|render|loader)\b.*\b(?:timeout|slow)\b/i,
                /\b(?:timeout|slow)\b.*\b(?:3D|model|mesh|scene|render|loader)\b/i,
                /(?:3D|模型|场景).*(?:超时|过慢)|(?:超时|过慢).*(?:3D|模型|场景)/
            ],
            action: [/加载|打开作品/],
            minScore: 5
        },
        related: ['SKY-3D-0014', 'SKY-3D-0081']
    },
    {
        code: 'SKY-3D-0081',
        category: '3D 性能',
        title: '3D 帧预算超出',
        severity: '信息',
        summary: '单帧耗时超过预算（例如 16ms），或绘制调用数量异常，表现为运行一段时间后明显掉帧。这条只做告警，不中断运行。',
        causes: [
            '场景里每帧都在重算包围盒或重建材质',
            '后处理（Bloom / ACES）在低端显卡上开销过高',
            '多个 3D 上下文同时存在，互相抢 GPU'
        ],
        checks: [
            '记录帧耗时与绘制调用数，确认是否持续超预算',
            '关掉后处理再测一遍',
            '确认页面里是否创建了不止一个 WebGL 上下文'
        ],
        aliases: ['frame-budget', '帧预算', 'fps'],
        module: '3d',
        match: {head: [/frame.*budget/i, /fps/i], action: [/渲染|性能/]},
        related: ['SKY-3D-0080', 'SKY-3D-0005']
    },

    // ── 2D 渲染器 ──────────────────────────────────────────────────
    {
        code: 'SKY-RENDER-0001',
        category: '2D 渲染器',
        title: '2D 渲染器不可用',
        severity: '高',
        summary: 'scratch-render 没有创建成功或被销毁，舞台无法绘制。',
        causes: [
            'WebGL 上下文创建失败',
            '画布尺寸为 0',
            '渲染器在切换项目时被提前 dispose'
        ],
        checks: [
            '确认舞台是否完全空白',
            '查看 chrome://gpu',
            '刷新页面后重试'
        ],
        aliases: ['renderer', 'scratch-render', '渲染器', '2d 渲染'],
        module: 'render',
        match: {head: [/RenderWebGL/i], action: [/渲染器/]},
        related: ['SKY-3D-0001', 'SKY-RENDER-0002']
    },
    {
        code: 'SKY-RENDER-0002',
        category: '2D 渲染器',
        title: '绘制对象不存在',
        severity: '高',
        summary: '拿一个不存在的 drawableID 去查渲染器，返回 undefined；继续读字段就会抛出“Cannot read properties of undefined”。',
        causes: [
            '角色没有创建绘制对象（3D 角色就是不创建）',
            '绘制对象已销毁但角色还留着旧 id',
            '两个角色共用了同一个 id'
        ],
        checks: [
            '确认调用方是否判断了“没有绘制对象”',
            '确认出错角色的类型',
            '在该调用点跳过，而不是在渲染器里做兜底'
        ],
        aliases: ['drawable-not-found', 'drawable', '绘制对象不存在'],
        module: 'render',
        match: {head: [/_visibleDrawList/i, /needsConvexHullPoints/i], stack: [/RenderWebGL\./]},
        related: ['SKY-3D-0006', 'SKY-3D-0007']
    },
    {
        code: 'SKY-RENDER-0003',
        category: '2D 渲染器',
        title: '舞台像素读取失败',
        severity: '低',
        summary: '从舞台画布读像素时失败，常见于截图、缩略图、取色功能。',
        causes: [
            '画布被跨域素材污染（tainted canvas）',
            '读取时画布尺寸为 0',
            'WebGL 缓冲已被清空'
        ],
        checks: [
            '确认是否有跨域图片素材',
            '确认读取发生在渲染之后',
            '换成本地素材再试'
        ],
        aliases: ['readpixels', 'screenshot', '像素读取', '截图'],
        module: 'render',
        match: {head: [/readPixels/i, /tainted/i], action: [/像素/, /截图/]},
        related: ['SKY-RENDER-0001', 'SKY-3D-0032']
    },

    // ── 文件管理 ───────────────────────────────────────────────────
    {
        code: 'SKY-FS-0001',
        category: '文件管理',
        title: '项目文件树构建失败',
        severity: '中',
        summary: '把项目映射成文件结构时失败，文件管理面板可能空白或只显示一部分。',
        causes: [
            '角色类型缺失，找不到对应的目录分支',
            '素材清单里有空条目',
            '文件树在项目还没加载完时就开始构建'
        ],
        checks: [
            '确认项目是否已经加载完成',
            '检查角色列表是否正常',
            '看日志里是哪个角色 / 哪个节点出错'
        ],
        aliases: ['file-tree', 'project-fs', '文件树', '文件管理'],
        module: 'fs',
        match: {head: [/project-fs/i, /fs-tree/i], action: [/文件/]},
        related: ['SKY-FS-0002', 'SKY-3D-0041']
    },
    {
        code: 'SKY-FS-0002',
        category: '文件管理',
        title: '文件下载或导出失败',
        severity: '中',
        summary: '从文件管理里下载单个文件（角色 / 造型 / 模型）时失败。',
        causes: [
            'Blob 生成失败或体积过大',
            '浏览器拦截了自动下载',
            '角色数据在打包时已不完整'
        ],
        checks: [
            '确认浏览器是否允许本站自动下载',
            '换一个小文件确认下载功能本身可用',
            '看日志里的文件类型和大小'
        ],
        aliases: ['download', 'file-download', '下载', '文件导出'],
        module: 'fs',
        match: {head: [/downloadBlob/i], action: [/下载/]},
        related: ['SKY-FS-0001', 'SKY-PROJ-0005']
    },
    {
        code: 'SKY-FS-0003',
        category: '文件管理',
        title: '文件预览图生成失败',
        severity: '低',
        summary: '文件管理里的缩略图预览没有生成，显示为默认图标。',
        causes: [
            '角色还没有任何造型 / 模型',
            '缩略图渲染尚未完成',
            '素材本身不可解码'
        ],
        checks: [
            '确认该角色是否有内容',
            '稍等缩略图生成完成',
            '看日志里是否同时有 SKY-3D-0030'
        ],
        aliases: ['preview', 'file-thumbnail', '预览图'],
        module: 'fs',
        match: {head: [/thumbnail/i], action: [/预览/]},
        related: ['SKY-3D-0030', 'SKY-FS-0001']
    },

    // ── 终端 ───────────────────────────────────────────────────────
    {
        code: 'SKY-TERM-0001',
        category: '终端与工作区',
        title: '终端命令或虚拟工作区异常',
        severity: '中',
        summary: '终端命令执行、/repo 虚拟文件系统或工作区同步失败。',
        causes: [
            '命令参数不合法或访问了不存在的工作区路径',
            '终端引擎、just-bash 或 Git 模块加载失败',
            '工作区同步回项目时项目结构不兼容'
        ],
        checks: [
            '先执行 pwd、ls 确认当前工作区状态',
            '查看日志中的终端命令和错误消息',
            '重新打开终端窗口后再执行一次',
            '如果是同步失败，先导出项目并保留 /repo 工作区文件'
        ],
        aliases: ['terminal', 'repo', 'repository', 'git', 'workspace', 'shell', '终端', '仓库', '工作区', '命令'],
        module: 'terminal',
        match: {head: [/just-bash/i, /\/repo/i], action: [/终端/, /工作区/]},
        related: ['SKY-TERM-0002', 'SKY-TERM-0003']
    },
    {
        code: 'SKY-TERM-0002',
        category: '终端与工作区',
        title: '终端引擎加载失败',
        severity: '中',
        summary: '终端依赖的 just-bash / xterm 没有初始化成功，窗口显示“不可用”。',
        causes: [
            '构建产物里缺少终端相关 chunk',
            '浏览器禁止了所需的 API',
            '上一次终端没有正确销毁'
        ],
        checks: [
            '看窗口顶部状态是“不可用”还是“加载中”',
            '重新打开终端窗口',
            '强制刷新并清缓存'
        ],
        aliases: ['term-init', 'xterm', 'terminal-engine', '终端引擎'],
        module: 'terminal',
        match: {head: [/xterm/i, /just-bash/i], action: [/终端/]},
        related: ['SKY-TERM-0001']
    },
    {
        code: 'SKY-TERM-0003',
        category: '终端与工作区',
        title: '命令执行抛出异常',
        severity: '中',
        summary: '某条终端命令在引擎内部抛错，命令没有完成，终端仍可继续使用。',
        causes: [
            '命令参数缺失或引用了不存在的路径',
            '工作区文件正在被其他操作占用',
            '命令语法超出内置 shell 的支持范围'
        ],
        checks: [
            '看日志里记录的那条命令原文',
            '先 ls 确认路径存在',
            '把命令拆短，逐步执行定位'
        ],
        aliases: ['command', 'exec-fail', '命令失败', '执行异常'],
        module: 'terminal',
        match: {head: [/command/i], action: [/命令/]},
        related: ['SKY-TERM-0001', 'SKY-TERM-0004']
    },
    {
        code: 'SKY-TERM-0004',
        category: '终端与工作区',
        title: '工作区同步回项目失败',
        severity: '中',
        summary: '终端改了 /repo 里的文件，但同步回当前作品时失败，项目可能仍是旧内容。',
        causes: [
            '改动后的文件结构不符合项目格式',
            '项目正在保存或正在被别的操作写入',
            '同步时角色 / 素材引用已失效'
        ],
        checks: [
            '确认改动是否真的写进了 /repo',
            '先导出项目做备份',
            '只改一个文件再试，缩小范围'
        ],
        aliases: ['workspace-sync', 'sync-repo', '工作区同步'],
        module: 'terminal',
        match: {head: [/\bsync\b/i], action: [/同步/], minScore: 5},
        related: ['SKY-TERM-0001', 'SKY-PROJ-0001']
    },
    {
        code: 'SKY-TERM-0005',
        category: '终端与工作区',
        title: 'Git 操作失败',
        severity: '中',
        summary: '终端里的 git 子命令失败，可能是仓库未初始化、冲突或凭据问题。',
        causes: [
            '当前目录不是仓库',
            '存在未解决的合并冲突',
            '远程仓库凭据缺失'
        ],
        checks: [
            '执行 git status 查看仓库状态',
            '确认当前路径在仓库内',
            '查看命令输出的具体错误行'
        ],
        aliases: ['git-fail', 'git-error', 'Git 失败'],
        module: 'terminal',
        match: {head: [/\bgit\b/i], action: [/Git/], minScore: 5},
        related: ['SKY-TERM-0001']
    },

    // ── 网络 / 存储 / 扩展 / 绘图 ──────────────────────────────────
    {
        code: 'SKY-NET-0001',
        category: '网络与资源',
        title: '网络请求或远程资源加载失败',
        severity: '中',
        summary: '编辑器请求远程资源时失败，可能是网络、跨域或服务端响应异常。',
        causes: [
            '离线、代理、VPN 或防火墙拦截了请求',
            '接口跨域配置错误或服务端暂时不可用',
            '远程素材地址失效或返回了非预期内容'
        ],
        checks: [
            '查看 Network 面板中失败请求的状态码和响应',
            '确认网络可访问 GitHub、素材源和登录服务',
            '关闭代理或切换网络后重试',
            '如果是素材地址失效，尝试重新上传本地素材'
        ],
        aliases: ['net', 'network', 'fetch', 'cors', '网络', '请求', '资源', '远程'],
        module: 'net',
        match: {head: [/fetch/i, /Failed to fetch/i, /CORS/i], action: [/网络/, /请求/]},
        related: ['SKY-NET-0002']
    },
    {
        code: 'SKY-NET-0002',
        category: '网络与资源',
        title: '云盘或协作请求失败',
        severity: '中',
        summary: '云盘上传 / 下载、协作同步或登录态校验失败。',
        causes: [
            '登录态过期',
            '文件超出云盘单文件限制',
            '服务端限流'
        ],
        checks: [
            '确认账号是否仍处于登录状态',
            '换一个小文件上传对比',
            '稍等片刻再重试'
        ],
        aliases: ['cloud', 'drive', 'sync-remote', '云盘', '协作'],
        module: 'net',
        match: {head: [/\bdrive\b/i, /cloud/i], action: [/云盘/, /协作/]},
        related: ['SKY-NET-0001', 'SKY-STORAGE-0002']
    },
    {
        code: 'SKY-STORAGE-0001',
        category: '浏览器存储',
        title: '浏览器存储读写失败',
        severity: '中',
        summary: 'IndexedDB、localStorage 或缓存写入失败，项目状态可能无法持久化。',
        causes: [
            '浏览器存储空间不足或站点配额被耗尽',
            '隐私模式、无痕模式或浏览器策略禁止持久化存储',
            '多个标签页同时写入同一份项目数据'
        ],
        checks: [
            '查看浏览器站点存储占用，清理不再需要的数据',
            '退出无痕模式，或允许站点保存数据',
            '关闭重复打开的编辑器标签页后重试',
            '先导出当前项目，避免继续写入造成数据丢失'
        ],
        aliases: ['storage', 'indexeddb', 'localstorage', 'cache', '存储', '缓存', '配额'],
        module: 'storage',
        match: {head: [/indexedDB/i, /localStorage/i], action: [/存储/]},
        related: ['SKY-STORAGE-0002']
    },
    {
        code: 'SKY-STORAGE-0002',
        category: '浏览器存储',
        title: '存储配额耗尽',
        severity: '高',
        summary: '写入被浏览器拒绝，原因是站点配额已满。此时继续保存只会不断失败。',
        causes: [
            '历史还原点 / 自动保存堆积过多',
            '单个项目体积过大（大模型、大贴图）',
            '多个项目共用同一配额'
        ],
        checks: [
            '立即导出当前项目到本地',
            '清理旧的自动保存与还原点',
            '减少 3D 项目里的模型和贴图体积'
        ],
        aliases: ['quota-exceeded', 'disk-full', '配额耗尽', '空间不足'],
        module: 'storage',
        match: {head: [/QuotaExceeded/i, /quota/i], action: [/配额/]},
        related: ['SKY-PROJ-0003', 'SKY-3D-0014']
    },
    {
        code: 'SKY-EXT-0001',
        category: '扩展与插件',
        title: '扩展或插件加载失败',
        severity: '中',
        summary: '扩展、Mods 或外部插件在注册、加载或执行时发生异常。',
        causes: [
            '扩展版本与当前编辑器 API 不匹配',
            '扩展依赖的资源或权限不可用',
            '多个扩展同时修改了同一个编辑器钩子'
        ],
        checks: [
            '禁用最近安装或更新的扩展后重试',
            '查看日志中的扩展名称和注册阶段',
            '在干净项目里逐个启用扩展，定位冲突来源'
        ],
        aliases: ['extension', 'addon', 'mods', 'plugin', '扩展', '插件', '模块'],
        module: 'extension',
        // 关键：这些正则只匹配脱敏后的文本。构建产物里的
        // vendors~addon-settings~....js 这类 chunk 名会被剔除，
        // 不会再让任何报错都掉进“扩展与插件”。
        match: {
            head: [/extension/i, /addon/i, /plugin/i],
            action: [/扩展/, /插件/],
            stack: [/addon-entry-/],
            minScore: 5
        },
        related: ['SKY-EXT-0002']
    },
    {
        code: 'SKY-EXT-0002',
        category: '扩展与插件',
        title: '扩展钩子冲突',
        severity: '中',
        summary: '两个扩展同时改写了同一个编辑器钩子，后加载的覆盖了前一个。',
        causes: [
            '扩展之间没有命名空间隔离',
            '同一功能被安装了两份',
            '钩子注册顺序不确定'
        ],
        checks: [
            '只保留一个同类扩展',
            '查看日志里注册顺序',
            '用干净配置逐个启用'
        ],
        aliases: ['hook', 'conflict', '钩子冲突', '扩展冲突'],
        module: 'extension',
        match: {
            head: [
                /(?:addon|extension|plugin|插件|扩展).*\bhook\b|\bhook\b.*(?:addon|extension|plugin|插件|扩展)/i,
                /\bhook\b.*\bconflict\b|\bconflict\b.*\bhook\b/i,
                /钩子.*冲突|冲突.*钩子/
            ],
            action: [/钩子/],
            minScore: 5
        },
        related: ['SKY-EXT-0001']
    },
    {
        code: 'SKY-EXT-0003',
        category: '扩展与插件',
        title: '文件夹插件无法识别角色卡',
        severity: '中',
        summary: 'folders 文件夹插件在给角色列表加文件夹功能时，拿到的角色卡结构或方法与当前 SKYEditor 版本不一致。旧实现会直接抛错，导致新建 3D 作品时未处理的 Promise 拒绝进入崩溃页。',
        causes: [
            '3D 角色卡没有 2D 造型，props.asset 为 null 或 undefined，旧校验把它当成非法角色卡',
            '角色卡方法名随 GUI 版本变化，例如 handleDelete 与旧版 handleDeleteButtonClick 不一致',
            '项目刚载入时角色卡 fiber 子树尚未挂完，拿到的是包装组件而不是真实 SpriteSelectorItem',
            'addons、scratch-gui/src/addons 与 src/bilup-ui 三份源码副本不一致，实际打包的不是修过的那份',
            '文件夹插件 Promise 链没有捕获校验异常，最终升级成 SKY-UNKNOWN-0001 崩溃页'
        ],
        checks: [
            '在日志里搜索 Can not comprehend SpriteSelectorItem 和 verifySpriteSelectorItem',
            '确认是否只在新建纯 3D 项目、角色卡第一次渲染时出现',
            '打开控制台看是否出现“folders: 角色卡结构不兼容”或“已跳过角色列表文件夹增强”',
            '确认 addons/addons/folders、scratch-gui/src/addons/addons/folders、scratch-gui/src/bilup-ui/addons/addons/folders 三份源码已同步',
            '重新构建 scratch-gui 后刷新页面；3D 缩略图尚未生成时不应再触发崩溃页'
        ],
        aliases: ['folders', 'sprite-selector', 'sprite-selector-item', '角色卡', '文件夹插件', '角色列表', 'SpriteSelectorItem'],
        module: 'extension',
        match: {
            head: [/Can not comprehend SpriteSelectorItem/i, /SpriteSelectorItem/i],
            stack: [/verifySpriteSelectorItem/i, /folders\/userscript/i],
            action: [/文件夹/, /角色列表/, /folders/i]
        },
        related: ['SKY-EXT-0001', 'SKY-3D-0031', 'SKY-UNKNOWN-0001']
    },
    {
        code: 'SKY-EXT-0004',
        category: '扩展与插件',
        title: '拖放导入目标缺失',
        severity: '中',
        summary: 'drag-drop 插件在文件拖放时找不到角色区文件输入框，仍执行 files 赋值，最终抛出 null.files 错误并升级成崩溃页。',
        causes: [
            'SKYEditor 角色区使用 seFileInput，而不是 TurboWarp 的 action-menu_file-input 类名',
            '拖放落点匹配到 sprite-selector，但该布局没有 action-menu 文件输入框',
            '文件输入框因条件渲染尚未挂载，或已被 HD 上传流程替换',
            'addons 与 bilup-ui 两份 drag-drop 源码不一致，实际打包的不是修过的版本',
            '旧插件没有空值保护，直接把 FileList 赋给 null'
        ],
        checks: [
            '在日志中搜索 Cannot set properties of null (setting files) 和 SKY-EXT-0004',
            '确认拖放目标是角色区、舞台还是背景板，并检查对应 input[type=file] 是否存在',
            '确认角色区文件框接受 .sprite3，且能为拖入的 .sprite3 触发 change',
            '重新构建 scratch-gui 后刷新页面，确认 addons 与 bilup-ui 两份源码均为带 fallback 的版本'
        ],
        aliases: ['drag-drop', '拖放', '文件拖放', '角色导入', 'sprite3', 'drop-input'],
        module: 'extension',
        match: {
            head: [/Cannot set properties of null/i, /setting ['"]files['"]/i],
            stack: [/drag-drop\/userscript/i, /handleDrop/i],
            action: [/拖放/, /导入/, /文件/]
        },
        related: ['SKY-EXT-0001', 'SKY-EXT-0003', 'SKY-UNKNOWN-0001']
    },
    {
        code: 'SKY-PAINT-0001',
        category: '绘图与画布',
        title: '绘图编辑器或画布异常',
        severity: '中',
        summary: '造型编辑器、画布或图片处理流程发生异常。',
        causes: [
            '图片格式、尺寸或透明通道不被当前浏览器支持',
            '画布内存不足，处理大尺寸素材时失败',
            '绘图工具在切换角色或造型时引用了已销毁的对象'
        ],
        checks: [
            '确认出错素材可以在其他工具中正常打开',
            '尝试缩小图片尺寸或转换格式后重新上传',
            '切换到其他角色再切回，确认是否为单个造型问题',
            '查看日志中的画布尺寸和错误堆栈'
        ],
        aliases: ['paint', 'canvas', 'draw', '绘图', '画布', '造型', '图片'],
        module: 'paint',
        match: {head: [/paint/i, /canvas/i], action: [/绘图/, /造型/]},
        related: ['SKY-PAINT-0002']
    },
    {
        code: 'SKY-PAINT-0002',
        category: '绘图与画布',
        title: '图片解码失败',
        severity: '中',
        summary: '浏览器拿到了图片数据但解不出来，画布上显示空白。',
        causes: [
            '文件实际不是图片',
            '格式不受支持（如 HEIC 在部分浏览器）',
            '文件被截断'
        ],
        checks: [
            '用图片查看器打开确认',
            '转成 PNG / JPEG 再导入',
            '确认文件大小是否异常'
        ],
        aliases: ['image-decode', 'decode', '图片解码'],
        module: 'paint',
        match: {head: [/decode/i, /Image/i], action: [/图片/], minScore: 5},
        related: ['SKY-PAINT-0001', 'SKY-3D-0021']
    },

    // ── 手动 / 未分类 ──────────────────────────────────────────────
    {
        code: 'SKY-MANUAL-0001',
        category: '手动终止',
        title: '终端手动触发蓝屏',
        severity: '信息',
        summary: '用户通过终端命令 execute/editor end- 主动终止编辑器，用于验证崩溃页和日志系统。',
        causes: [
            '在终端输入了 execute/editor end-',
            '需要检查蓝屏页面、错误代码和日志下载流程'
        ],
        checks: [
            '这是预期的测试行为，不是编辑器故障',
            '下载报错日志，确认日志中包含 SKY-MANUAL-0001',
            '点击“重启”返回编辑器，或直接刷新页面'
        ],
        aliases: ['manual', 'default', 'end', '手动', '默认', '测试'],
        module: 'manual',
        related: ['SKY-UNKNOWN-0001']
    },
    {
        code: 'SKY-UNKNOWN-0001',
        category: '未分类',
        title: '未分类的编辑器异常',
        severity: '未知',
        summary: '当前错误没有匹配到已知错误代码，需要结合完整堆栈继续定位。',
        causes: [
            '错误来自尚未覆盖的模块或第三方依赖',
            '错误消息过于笼统，无法仅凭文本判断来源'
        ],
        checks: [
            '下载完整日志并查看“错误堆栈”和“组件堆栈”',
            '记录崩溃前最后执行的操作',
            '在 GitHub 反馈中附上日志、终止代码和复现步骤',
            '如果是新模块的报错，在 error-codes.js 里补一条对应代码'
        ],
        aliases: ['unknown', 'other', '未分类', '未知', '其他'],
        module: '',
        related: []
    }
];

const ERROR_CATALOG = Object.create(null);
const ERROR_CODE_ORDER = [];

CODE_ENTRIES.forEach(entry => {
    if (ERROR_CATALOG[entry.code]) {
        throw new Error(`错误代码重复：${entry.code}`);
    }
    ERROR_CATALOG[entry.code] = Object.freeze({
        category: entry.category,
        title: entry.title,
        severity: entry.severity,
        summary: entry.summary,
        causes: Object.freeze(entry.causes.slice()),
        checks: Object.freeze(entry.checks.slice()),
        aliases: Object.freeze((entry.aliases || []).slice()),
        module: entry.module || '',
        match: entry.match || null,
        related: Object.freeze((entry.related || []).slice())
    });
    ERROR_CODE_ORDER.push(entry.code);
});

const GROUP_LABELS = Object.freeze({
    '界面渲染': '界面',
    '组件生命周期': '界面',
    '主题与窗口': '界面',
    '调试器与布局': '界面',
    '键盘与输入': '界面',
    '代码块引擎': '积木',
    '虚拟机运行时': '虚拟机',
    '项目读写': '项目管理',
    '项目格式': '项目管理',
    '3D 引擎': '3D',
    '3D 模型': '3D',
    '3D 贴图': '3D',
    '3D 缩略图': '3D',
    '3D 坐标': '3D',
    '3D 项目': '3D',
    '3D 导出': '3D',
    '3D 角色': '3D',
    '3D 资产': '3D',
    '3D 性能': '3D',
    '2D 渲染器': '渲染',
    '文件管理': '文件',
    '终端与工作区': '终端',
    '网络与资源': '网络',
    '浏览器存储': '存储',
    '扩展与插件': '扩展',
    '绘图与画布': '绘图',
    '手动终止': '其他',
    '未分类': '其他'
});

const groupOf = code => {
    const entry = ERROR_CATALOG[code];
    if (!entry) return '其他';
    return GROUP_LABELS[entry.category] || entry.category;
};

export {
    ERROR_CATALOG,
    ERROR_CODE_ORDER,
    GROUP_LABELS,
    groupOf
};
