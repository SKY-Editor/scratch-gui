/**
 * 角色空间（Space）：区分「3D 内容层」和「2D 界面层」。
 *
 * 背景：SKY 3D 作品里，3D 引擎负责内容、原版 Scratch 负责 UI，两类角色
 * 共用同一个角色列表与积木区，但资产体系（造型 / 模型）必须彻底分开。
 * 因此"这个角色属于哪一层"是全项目唯一的判定依据——所有 UI 分派、
 * 资产校验、拖拽闸门都必须走这里，禁止各处再写一遍三元表达式。
 *
 * 取值规则（按优先级）：
 *   1. 舞台永远是界面层（背景属于 2D，3D 用天空盒）
 *   2. 角色显式声明了 space，就用它
 *   3. 纯 3D 项目（有 sky3d 但 mode 不是 hybrid）：所有角色都是内容层
 *      —— 这一条保证存量 3D 项目行为不变
 *   4. 其余情况（纯 2D 项目、混合项目里没写 space 的角色）：界面层
 */

const SPACE_CONTENT = 'content';
const SPACE_UI = 'ui';
const KIND_3D = '3d';
const KIND_2D = '2d';

/**
 * @param {*} value 待检查的值
 * @returns {boolean} 是否为合法的空间取值
 */
const isValidSpace = value => value === SPACE_CONTENT || value === SPACE_UI;

/**
 * @param {object} runtime 运行时
 * @returns {boolean} 是否为 3D 项目（含混合）
 */
const is3dProject = runtime => Boolean(runtime && runtime.sky3d);

/**
 * @param {object} runtime 运行时
 * @returns {boolean} 是否为「3D 内容 + 2D UI」混合项目
 */
const isHybridProject = runtime => Boolean(
    runtime && runtime.sky3d && runtime.sky3d.mode === 'hybrid'
);

/**
 * 取角色所属空间。
 * @param {object} target 角色（RenderedTarget）；传舞台或空值时返回界面层
 * @param {object} runtime 运行时
 * @returns {'content'|'ui'} 空间
 */
const spaceOfTarget = (target, runtime) => {
    if (!target) return SPACE_UI;
    if (target.isStage) return SPACE_UI;
    // SKY: 类型优先于空间。3D 角色即使落在界面上也是 3D 资产体系，
    // 反之 2D 角色不会因为项目是 3D 就变成内容层。
    if (target.kind === KIND_3D) return SPACE_CONTENT;
    if (target.kind === KIND_2D) return SPACE_UI;
    if (isValidSpace(target.space)) return target.space;
    if (is3dProject(runtime) && !isHybridProject(runtime)) return SPACE_CONTENT;
    return SPACE_UI;
};

/**
 * 取角色类型（'3d' | '2d'）。3D / 2D 是不可互转的独立类型；
 * 老存档没有 kind 时按空间推断一次。
 * @param {object} target 角色（RenderedTarget）
 * @param {object} runtime 运行时
 * @returns {'3d'|'2d'} 类型
 */
const kindOfTarget = (target, runtime) => {
    if (!target || target.isStage) return KIND_2D;
    if (target.kind === KIND_3D || target.kind === KIND_2D) return target.kind;
    return spaceOfTarget(target, runtime) === SPACE_CONTENT ? KIND_3D : KIND_2D;
};

/**
 * 角色是否为 3D 类型。
 * @param {object} target 角色
 * @param {object} runtime 运行时
 * @returns {boolean} 是否 3D 角色
 */
const is3dKind = (target, runtime) => kindOfTarget(target, runtime) === KIND_3D;

/**
 * 角色是否为 3D 内容层角色。
 * @param {object} target 角色
 * @param {object} runtime 运行时
 * @returns {boolean} 是否 3D 角色
 */
const is3dTarget = (target, runtime) => spaceOfTarget(target, runtime) === SPACE_CONTENT;

export {
    SPACE_CONTENT,
    SPACE_UI,
    KIND_3D,
    KIND_2D,
    isValidSpace,
    is3dProject,
    isHybridProject,
    spaceOfTarget,
    kindOfTarget,
    is3dTarget,
    is3dKind
};
