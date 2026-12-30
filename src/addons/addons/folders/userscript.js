import {
  SKY_FOLDER_MODE_EVENT,
  SKY_FOLDER_MODE_NATIVE,
  detectSkyFolderMode,
  persistSkyFolderMode
} from "../../../lib/sky-folder-mode.js";

const DIVIDER = "//";

/**
 * getFolderFromName("B") === null
 * getFolderFromName("A//b") === "A"
 */
const getFolderFromName = (name) => {
  const idx = name.indexOf(DIVIDER);
  if (idx === -1 || idx === 0) {
    return null;
  }
  return name.substr(0, idx);
};

/**
 * getNameWithoutFolder("B") === "B"
 * getNameWithoutFolder("A//b") === "b"
 */
const getNameWithoutFolder = (name) => {
  const idx = name.indexOf(DIVIDER);
  if (idx === -1 || idx === 0) {
    return name;
  }
  return name.substr(idx + DIVIDER.length);
};

/**
 * setFolderOfName("B", "y") === "y//B"
 * setFolderOfName("c//B", "y") === "y//B"
 * setFolderOfName("B", null) === "B"
 * setFolderOfName("c//B", null) === "B"
 */
const setFolderOfName = (name, folder) => {
  const basename = getNameWithoutFolder(name);
  if (folder) {
    return `${folder}${DIVIDER}${basename}`;
  }
  return basename;
};

// SKYEditor 临时设置：关闭时沿用 TurboWarp 的「文件夹名//资源名」；
// 开启后资源名保持原样，归属写入 target.skyFolder / costume.skyFolder / sound.skyFolder。
let folderStorageMode = detectSkyFolderMode();
const isNativeFolderMode = () => folderStorageMode === SKY_FOLDER_MODE_NATIVE;
const setFolderStorageMode = (mode) => {
  folderStorageMode = mode === SKY_FOLDER_MODE_NATIVE ? SKY_FOLDER_MODE_NATIVE : "name";
};
// 设置页可能在没有打开项目的首页被切换，此时角色区插件还没初始化。
// 先把模式同步到内存态，等插件初始化/项目加载时就会按新设置迁移。
if (typeof window !== "undefined") {
  window.addEventListener(SKY_FOLDER_MODE_EVENT, (event) => {
    const nextMode = event && event.detail && event.detail.mode;
    if (nextMode) setFolderStorageMode(nextMode);
  });
}
const getFolderOfTarget = (target) => {
  if (!target) return null;
  if (isNativeFolderMode() && typeof target.skyFolder === "string" && target.skyFolder) {
    return target.skyFolder;
  }
  const name = typeof target.getName === "function" ? target.getName() :
    (target.sprite && target.sprite.name);
  return getFolderFromName(name || "");
};
const getFolderOfAsset = (asset) => {
  if (!asset) return null;
  if (isNativeFolderMode() && typeof asset.skyFolder === "string" && asset.skyFolder) {
    return asset.skyFolder;
  }
  return getFolderFromName(asset.name || "");
};
const getFolderOfVMItem = (item) => {
  if (!item) return null;
  if (isNativeFolderMode() && typeof item.skyFolder === "string" && item.skyFolder) {
    return item.skyFolder;
  }
  const name = typeof item.getName === "function" ? item.getName() : item.name;
  return getFolderFromName(name || "");
};

const isValidFolderName = (name) => {
  return !name.includes(DIVIDER) && !name.endsWith("/");
};

const RESERVED_NAMES = ["_mouse_", "_stage_", "_edge_", "_myself_", "_random_"];
const ensureNotReserved = (name) => {
  if (name === "") return "2";
  if (RESERVED_NAMES.includes(name)) return `${name}2`;
  return name;
};

// 文件夹插件直接改的是 React 内部组件；SKYEditor 的角色卡会随版本变化。
// 结构对不上时只跳过增强并记一条可回查的错误，绝不能再把 Promise 打成未处理拒绝。
const reportFoldersIssue = (action, error, code = "SKY-EXT-0003") => {
  const issue = error instanceof Error ? error : new Error(String(error || action));
  try {
    if (
      typeof window !== "undefined" &&
      window.SKYEditorDiagnostics &&
      typeof window.SKYEditorDiagnostics.reportCode === "function"
    ) {
      window.SKYEditorDiagnostics.reportCode({
        code,
        error: issue,
        action: `folders: ${action}`,
        source: "addon",
        module: "extension",
        dedupeKey: `folders:${code}:${action}`,
        once: true,
        silent: true,
      });
    }
  } catch (reportError) {
    // 诊断系统自身不可用时退回控制台，不能影响插件主流程。
  }
  try {
    if (typeof console !== "undefined") {
      console.warn(`[folders] ${action}，已跳过文件夹增强`, issue);
    }
  } catch (logError) {
    // ignore
  }
};

let currentSpriteFolder = null;
let currentAssetFolder = null;

/**
 * Used for compatibility with other addons that trap the add costume or add sound functions.
 * By default new assets are added to the folder that the user currently has open. This gets
 * encoded in the name of the asset, but that information may not be added until late in the
 * process. If you want to guarantee that your addon is aware of the asset name after
 * accounting for folders, then pass it into this function. The asset will be modified in-place.
 * It is safe to call this multiple times with the same asset.
 * @param {{name: string}} asset a sound or costume asset
 */
export const addDefaultAssetFolderIfMissing = (asset) => {
  if (!asset || currentAssetFolder === null) return;
  if (typeof getFolderOfAsset(asset) === "string") return;
  if (isNativeFolderMode()) {
    asset.skyFolder = currentAssetFolder;
  } else {
    asset.name = setFolderOfName(asset.name, currentAssetFolder);
  }
};

export default async function ({ addon, console, msg }) {
  try {
  // The basic premise of how this addon works is relative simple.
  // scratch-gui renders the sprite selectors and asset selectors in a hierarchy like this:
  // <SelectorHOC>
  //   <SpriteSelectorItem />
  //   <SpriteSelectorItem />
  //   <SpriteSelectorItem />
  //   <SpriteSelectorItem />
  //   ...
  // </SelectorHOC>
  // It's obviously more complicated than that, but there are two important parts:
  // SelectorHOC - We override this to change which items are displayed
  // SpriteSelectorItem - We override this to change how items are displayed.
  //    Folders are just items rendered differently
  // These two components communicate through the `name` property of the items.
  // We touch some things on the VM to make dragging items work properly.

  const REACT_INTERNAL_PREFIX = "__reactInternalInstance$";

  const TYPE_SPRITES = 1;
  const TYPE_ASSETS = 2;

  // We run too early, will be set later
  let vm;

  let reactInternalKey;

  let currentSpriteItems;
  let currentAssetItems;

  // SKYEditor 的 SE 角色区/造型区会直接通过 window.SKYEditorFolders 调用这些能力。
  // 保存最近一次渲染的 SortableHOC 实例，用于在文件夹创建/重命名后同步展开状态。
  let spriteSortableHOCInstance = null;
  let assetSortableHOCInstance = null;

  const getSortableHOCFromElement = (el) => {
    const nearestSpriteSelector = el.closest("[class*='sprite-selector_sprite-selector']");
    if (nearestSpriteSelector && nearestSpriteSelector[reactInternalKey]) {
      return nearestSpriteSelector[reactInternalKey].child.sibling.child.stateNode;
    }
    const nearestAssetPanelWrapper = el.closest('[class*="asset-panel_wrapper"]');
    if (nearestAssetPanelWrapper && nearestAssetPanelWrapper[reactInternalKey]) {
      return nearestAssetPanelWrapper[reactInternalKey].child.child.stateNode;
    }
    return null;
  };

  // 不再依赖 child.child.child 这种固定层级：3D 角色卡内部结构比 2D 多，
  // 而且项目刚载入时子节点可能还没挂完。直接在角色卡的 fiber 子树里找实例。
  const getSpriteSelectorItemFromElement = (el) => {
    const key = Object.keys(el).find((i) =>
      i.startsWith(REACT_INTERNAL_PREFIX) || i.startsWith("__reactFiber$")
    );
    if (!key) return null;
    const visited = new Set();
    const stack = [el[key]];
    while (stack.length) {
      const fiber = stack.pop();
      if (!fiber || visited.has(fiber)) continue;
      visited.add(fiber);
      const instance = fiber.stateNode;
      if (instance && typeof instance === "object") {
        const proto = instance.constructor && instance.constructor.prototype;
        if (
          instance.props &&
          (typeof instance.props.asset === "object" ||
            instance.props.asset === null ||
            typeof instance.props.asset === "undefined") &&
          typeof instance.props.dragType === "string" &&
          proto &&
          typeof proto.handleClick === "function" &&
          typeof proto.handleExport === "function"
        ) {
          return instance;
        }
      }
      if (fiber.child) stack.push(fiber.child);
      if (fiber.sibling) stack.push(fiber.sibling);
    }
    return null;
  };

  const getBackpackFromElement = (el) => {
    const gui = el.closest('[class*="gui_editor-wrapper"]');
    if (!gui) throw new Error("cannot find Backpack");
    return gui[reactInternalKey].child.sibling.child.child.stateNode;
  };

  const clamp = (n, min, max) => {
    return Math.min(Math.max(n, min), max);
  };

  /**
   * @typedef {Object} ItemData
   * @property {string} realName
   * @property {number} realIndex
   * @property {string} inFolder
   * @property {string} folder
   * @property {boolean} folderOpen
   */

  /**
   * @returns {ItemData|null}
   */
  const getItemData = (item) => {
    if (item && item.name && typeof item.name === "object") {
      return item.name;
    }
    return null;
  };

  const openFolderAsset = {
    assetId: "&__sa_folders_folder",
    encodeDataURI() {
      // Doesn't actually need to be a data: URI
      return addon.self.getResource("/folder.svg") /* rewritten by pull.js */;
    },
  };

  // https://github.com/scratchfoundation/scratch-gui/blob/develop/src/components/asset-panel/icon--sound.svg
  const imageIconSource = `<?xml version="1.0" encoding="UTF-8"?>
<svg width="100px" height="100px" viewBox="0 0 20 20" version="1.1" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
    <g id="Sound" stroke="none" stroke-width="1" fill="none" fill-rule="evenodd">
        <path d="M12.4785058,12.6666667 C12.3144947,12.6666667 12.1458852,12.6272044 11.9926038,12.5440517 C11.537358,12.2960031 11.3856094,11.7562156 11.6553847,11.3376335 C12.1688774,10.5371131 12.1688774,9.54491867 11.6553847,8.74580756 C11.3856094,8.32581618 11.537358,7.78602861 11.9926038,7.53798001 C12.452448,7.29275014 13.0379829,7.43086811 13.3046926,7.84804076 C14.1737981,9.20103311 14.1737981,10.8809986 13.3046926,12.233991 C13.1268862,12.5130457 12.806528,12.6666667 12.4785058,12.6666667 Z M15.3806784,13.8333333 C15.2408902,13.8333333 15.0958763,13.796281 14.9665396,13.7182064 C14.5785295,13.485306 14.4491928,12.9784829 14.6791247,12.5854634 C15.5949331,11.0160321 15.5949331,9.065491 14.6791247,7.49738299 C14.4491928,7.10436352 14.5785295,6.59621712 14.9665396,6.36331669 C15.3558562,6.13438616 15.8549129,6.26274605 16.0848448,6.65444223 C17.3050517,8.74260632 17.3050517,11.3389168 16.0848448,13.4270809 C15.9319924,13.6890939 15.6602547,13.8333333 15.3806784,13.8333333 Z M10.3043478,5.62501557 L10.3043478,13.873675 C10.3043478,14.850934 9.10969849,15.3625101 8.36478311,14.7038052 L6.7566013,13.2797607 C6.18712394,12.7762834 5.44499329,12.4968737 4.67362297,12.4968737 L4.3923652,12.4968737 C3.62377961,12.4968737 3,11.8935108 3,11.1470686 L3,8.36646989 C3,7.62137743 3.62377961,7.01666471 4.3923652,7.01666471 L4.65830695,7.01666471 C5.42967727,7.01666471 6.17180792,6.73725504 6.74128529,6.23377771 L8.36478311,4.79623519 C9.10969849,4.13753026 10.3043478,4.64910643 10.3043478,5.62501557 Z" id="Combined-Shape" fill="#575E75"></path>
    </g>
</svg>`;
  const soundIconHref = `data:image/svg+xml;base64,${btoa(imageIconSource)}`;

  let folderColorStylesheet = null;
  const folderColors = Object.create(null);
  const getFolderColorClass = (folderName) => {
    const mulberry32 = (a) => {
      // https://stackoverflow.com/a/47593316
      return function () {
        var t = (a += 0x6d2b79f5);
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    };

    const hashCode = (str) => {
      // Based on Java's String.hashCode
      // https://hg.openjdk.java.net/jdk8/jdk8/jdk/file/687fd7c7986d/src/share/classes/java/lang/String.java#l1452
      let hash = 0;
      for (let i = 0; i < str.length; i++) {
        hash = 31 * hash + str.charCodeAt(i);
        hash = hash | 0;
      }
      return hash;
    };

    const random = (str) => {
      const seed = hashCode(str);
      const rng = mulberry32(seed);
      // Run RNG a few times to get more random numbers, otherwise similar seeds tend to give somewhat similar results
      rng();
      rng();
      rng();
      rng();
      return rng();
    };

    if (!folderColors[folderName]) {
      if (!folderColorStylesheet) {
        folderColorStylesheet = document.createElement("style");
        document.head.appendChild(folderColorStylesheet);
      }
      const hue = random(folderName) * 360;
      const color = `hsla(${hue}deg, 100%, 85%, 0.5)`;
      const id = Object.keys(folderColors).length;
      const className = `sa-folders-color-${id}`;
      folderColors[folderName] = className;
      folderColorStylesheet.textContent += `.${className}{background-color:${color} !important;}`;
      folderColorStylesheet.textContent += `.${className}[class*="sprite-selector_raised"]:not([class*="sa-folders-folder"]){background-color:hsla(${hue}deg, 100%, 77%, 1) !important;}`;
    }
    return folderColors[folderName];
  };

  const fixOrderOfItemsInFolders = (items) => {
    const folders = Object.create(null);
    const result = [];
    for (const item of items) {
      const folder = getFolderOfVMItem(item);
      if (typeof folder === "string") {
        if (!folders[folder]) {
          folders[folder] = [];
          result.push(folders[folder]);
        }
        folders[folder].push(item);
      } else {
        result.push(item);
      }
    }
    const flatResult = result.flat();
    for (let i = 0; i < items.length; i++) {
      if (result[i] !== items[i]) {
        return { items: flatResult, changed: true };
      }
    }
    return { items: flatResult, changed: false };
  };

  const fixTargetOrder = () => {
    const { items, changed } = fixOrderOfItemsInFolders(vm.runtime.targets);
    if (changed) {
      vm.runtime.targets = items;
      vm.emitTargetsUpdate();
    }
  };

  const fixCostumeOrder = (target = vm.editingTarget) => {
    const { items, changed } = fixOrderOfItemsInFolders(target.sprite.costumes);
    if (changed) {
      target.sprite.costumes = items;
      vm.emitTargetsUpdate();
    }
  };

  const fixSoundOrder = (target = vm.editingTarget) => {
    const { items, changed } = fixOrderOfItemsInFolders(target.sprite.sounds);
    if (changed) {
      target.sprite.sounds = items;
      vm.emitTargetsUpdate();
    }
  };

  const verifySortableHOC = (sortableHOCInstance) => {
    if (!sortableHOCInstance) {
      reportFoldersIssue("未找到角色/素材排序容器", new Error("Can not comprehend SortableHOC"));
      return false;
    }
    const SortableHOC = sortableHOCInstance.constructor;
    if (
      Array.isArray(sortableHOCInstance.props.items) &&
      (typeof sortableHOCInstance.props.selectedId === "string" ||
        typeof sortableHOCInstance.props.selectedItemIndex === "number") &&
      typeof sortableHOCInstance.containerBox !== "undefined" &&
      typeof SortableHOC.prototype.componentDidMount === "undefined" &&
      typeof SortableHOC.prototype.componentDidUpdate === "undefined" &&
      typeof SortableHOC.prototype.handleAddSortable === "function" &&
      typeof SortableHOC.prototype.handleRemoveSortable === "function" &&
      typeof SortableHOC.prototype.setRef === "function"
    )
      return true;
    reportFoldersIssue("角色/素材排序容器结构不兼容", new Error("Can not comprehend SortableHOC"));
    return false;
  };

  const verifySpriteSelectorItem = (spriteSelectorItemInstance) => {
    const reasons = [];
    if (!spriteSelectorItemInstance || !spriteSelectorItemInstance.props) {
      reasons.push("没有角色卡实例或 props");
    } else {
      const props = spriteSelectorItemInstance.props;
      if (
        typeof props.asset !== "object" &&
        props.asset !== null &&
        typeof props.asset !== "undefined"
      ) {
        reasons.push("asset 类型异常");
      }
      if (typeof props.dragType !== "string") {
        reasons.push("dragType 不是字符串");
      }
    }
    const SpriteSelectorItem = spriteSelectorItemInstance && spriteSelectorItemInstance.constructor;
    const proto = SpriteSelectorItem && SpriteSelectorItem.prototype;
    if (!proto) {
      reasons.push("没有组件原型");
    } else {
      ["handleClick", "setRef", "handleDrag", "handleDragEnd", "handleDuplicate", "handleExport"]
        .forEach((method) => {
          if (typeof proto[method] !== "function") reasons.push(`缺少 ${method}`);
        });
      if (
        typeof proto.handleDelete !== "function" &&
        typeof proto.handleDeleteButtonClick !== "function"
      ) {
        reasons.push("缺少删除处理方法");
      }
    }
    if (reasons.length === 0) return true;
    reportFoldersIssue(
      `角色卡结构不兼容：${reasons.join("、")}`,
      new Error("Can not comprehend SpriteSelectorItem")
    );
    return false;
  };

  const verifyVM = (vmInstance) => {
    const target = vmInstance && vmInstance.runtime && vmInstance.runtime.targets[0];
    if (
      vmInstance &&
      target &&
      typeof vmInstance.installTargets === "function" &&
      typeof vmInstance.reorderTarget === "function" &&
      typeof target.reorderCostume === "function" &&
      typeof target.reorderSound === "function" &&
      typeof target.addCostume === "function" &&
      typeof target.addSound === "function"
    )
      return true;
    reportFoldersIssue("虚拟机接口结构不兼容", new Error("Can not comprehend VM"));
    return false;
  };

  const verifyBackpack = (backpackInstance) => {
    const Backpack = backpackInstance.constructor;
    if (
      typeof Backpack.prototype.handleDrop === "function" &&
      typeof Backpack.prototype.componentDidUpdate === "undefined"
    ) {
      return;
    }
    throw new Error("Can not comprehend Backpack");
  };

  class Cache {
    constructor() {
      this.cache = new Map();
      this.usedThisTick = new Set();
    }

    has(id) {
      return this.cache.has(id);
    }

    get(id) {
      this.usedThisTick.add(id);
      return this.cache.get(id);
    }

    set(id, value) {
      this.usedThisTick.add(id);
      this.cache.set(id, value);
    }

    startTick() {
      this.usedThisTick.clear();
    }

    endTick() {
      for (const id of Array.from(this.cache.keys())) {
        if (!this.usedThisTick.has(id)) {
          this.cache.delete(id);
        }
      }
    }

    clear() {
      this.usedThisTick.clear();
      this.cache.clear();
    }
  }

  // 文件列表传给 SortableHOC 的条目不是 VM 对象本身：
  // 角色条目用 id 指回 target，造型/声音条目用 dragPayload 指回资源。
  const getGuiItemFolder = (item, itemType) => {
    if (!item) return null;
    const rawName = typeof item.getName === "function" ? item.getName() : item.name;
    if (!isNativeFolderMode()) {
      return getFolderFromName(typeof rawName === "string" ? rawName : "");
    }
    if (itemType === TYPE_SPRITES) {
      const targetId = item.id;
      if (targetId !== null && targetId !== undefined &&
          (typeof targetId === "number" || typeof targetId === "string")) {
        const target = vm && vm.runtime && vm.runtime.getTargetById(targetId);
        if (target) {
          if (typeof target.skyFolder === "string" && target.skyFolder) {
            return target.skyFolder;
          }
          const name = typeof target.getName === "function" ? target.getName() :
            (target.sprite && target.sprite.name);
          return getFolderFromName(name || "");
        }
      }
      return null;
    }
    const asset = item.dragPayload || item;
    if (asset && typeof asset.skyFolder === "string" && asset.skyFolder) {
      return asset.skyFolder;
    }
    const name = asset && typeof asset.name === "string" ? asset.name :
      (typeof rawName === "string" ? rawName : "");
    return getFolderFromName(name);
  };

  const patchSortableHOC = (SortableHOC, type) => {
    // SortableHOC should be: https://github.com/scratchfoundation/scratch-gui/blob/29d9851778febe4e69fa5111bf7559160611e366/src/lib/sortable-hoc.jsx#L8

    const itemCache = new Cache();
    const folderItemCache = new Cache();
    const folderAssetCache = new Cache();

    const PREVIEW_SIZE = 80;
    const PREVIEW_POSITIONS = [
      // x, y
      [0, 0],
      [PREVIEW_SIZE / 2, 0],
      [0, PREVIEW_SIZE / 2],
      [PREVIEW_SIZE / 2, PREVIEW_SIZE / 2],
    ];

    const createFolderPreview = (items) => {
      // Directly generate a string instead of using DOM API for performance as we deal with very large inlined images
      // Because the result is only used as an img src, XSS shouldn't be a concern
      let result = `data:image/svg+xml;,<svg xmlns="http://www.w3.org/2000/svg" width="${PREVIEW_SIZE}" height="${PREVIEW_SIZE}">`;
      for (let i = 0; i < Math.min(PREVIEW_POSITIONS.length, items.length); i++) {
        const item = items[i];
        const width = PREVIEW_SIZE / 2;
        const height = PREVIEW_SIZE / 2;
        const [x, y] = PREVIEW_POSITIONS[i];
        let src;
        if (item.asset) {
          // TW: We can be 100% certain that escaping here is unnecessary
          src = item.asset.encodeDataURI();
        } else if (item.costume && item.costume.asset) {
          src = item.costume.asset.encodeDataURI();
        } else if (item.url) {
          src = soundIconHref;
        }
        if (src) {
          result += `<image width="${width}" height="${height}" x="${x}" y="${y}" href="${src}"/>`;
        }
      }
      result += "</svg>";
      return result;
    };

    const getUniqueIdOfFolderItems = (items) => {
      let id = "sa_folder&&";
      for (let i = 0; i < Math.min(PREVIEW_POSITIONS.length, items.length); i++) {
        const item = items[i];
        if (item.asset) {
          id += item.asset.assetId;
        } else if (item.costume && item.costume.asset) {
          id += item.costume.asset.assetId;
        } else if (item.url) {
          id += item.url;
        }
        id += "&&";
      }
      return id;
    };

    // 空文件夹没有真实子项，单独造一个和普通文件夹同构的条目。
    // 这样 Scratch 卡片和 SE 文件管理器行都能用同一套渲染逻辑。
    const createEmptyFolderItem = (folderName, isOpen) => {
      const reactKey = `&__empty_${folderName}`;
      const itemUniqueId = `empty&${isOpen}&${folderName}`;
      let folderItem;
      let folderData;
      if (folderItemCache.has(itemUniqueId)) {
        folderItem = folderItemCache.get(itemUniqueId);
        folderData = folderItem.name;
      } else {
        folderItem = {
          id: {
            toString() {
              return reactKey;
            },
          },
        };
        folderData = {
          toString() {
            return reactKey;
          },
        };
        folderItemCache.set(itemUniqueId, folderItem);
      }

      folderData.folder = folderName;
      folderData.folderOpen = isOpen;
      folderItem.items = [];
      folderItem.name = folderData;

      if (type === TYPE_SPRITES) {
        if (!folderItem.costume) folderItem.costume = {};
        // Scratch 风格会拿这个 asset 当卡片预览；SE 风格会忽略 asset。
        folderItem.costume.asset = openFolderAsset;
        if (!folderItem.id) folderItem.id = {};
        folderItem.id.sa_folder_items = [];
        folderItem.id.toString = () => reactKey;
      } else {
        folderItem.asset = openFolderAsset;
        if (!folderItem.dragPayload) folderItem.dragPayload = {};
        folderItem.dragPayload.sa_folder_items = [];
      }

      return folderItem;
    };

    const processItems = (openFolders, props) => {
      const processItem = (item) => {
        const itemId = item.name;

        let newItem;
        let itemData;
        if (itemCache.has(itemId)) {
          newItem = itemCache.get(itemId);
          itemData = newItem.name;
        } else {
          itemData = {
            toString() {
              return `_${item.name}`;
            },
          };
          newItem = {};
          itemCache.set(itemId, newItem);
        }

        const itemFolderName = getGuiItemFolder(item, type);

        Object.assign(newItem, item);
        itemData.realName = item.name;
        itemData.realIndex = i;
        itemData.inFolder = itemFolderName;
        newItem.name = itemData;

        return {
          newItem,
          itemData,
        };
      };

      itemCache.startTick();
      folderItemCache.startTick();
      folderAssetCache.startTick();

      const folderOccurrences = new Map();
      const items = [];
      const result = {
        items,
      };

      let i = 0;
      while (i < props.items.length) {
        const item = props.items[i];
        const folderName = getGuiItemFolder(item, type);

        if (folderName === null) {
          items.push(processItem(item).newItem);
          if (type === TYPE_ASSETS) {
            const isSelected = props.selectedItemIndex === i;
            if (isSelected) {
              result.selectedItemIndex = items.length - 1;
            }
          }
        } else {
          const isOpen = openFolders.indexOf(folderName) !== -1;
          const folderItems = [];
          while (i < props.items.length) {
            const childItem = props.items[i];
            const processedItem = processItem(childItem);
            if (getGuiItemFolder(childItem, type) !== folderName) {
              break;
            }
            folderItems.push(processedItem.newItem);
            if (type === TYPE_ASSETS) {
              const isSelected = props.selectedItemIndex === i;
              if (isSelected) {
                if (isOpen) {
                  result.selectedItemIndex = items.length + folderItems.length;
                } else {
                  result.selectedItemIndex = -1;
                }
              }
            }
            i++;
          }
          i--;

          const occurrence = folderOccurrences.get(folderName) || 0;
          folderOccurrences.set(folderName, occurrence + 1);
          const baseUniqueId = getUniqueIdOfFolderItems(folderItems);
          const itemUniqueId = `${isOpen}&${occurrence}&${folderName}&${baseUniqueId}&`;
          const reactKey = `&__${occurrence}_${folderName}`;
          const assetUniqueId = baseUniqueId;

          let folderItem;
          let folderData;
          if (folderItemCache.has(itemUniqueId)) {
            folderItem = folderItemCache.get(itemUniqueId);
            folderData = folderItem.name;
          } else {
            folderItem = {
              // Can be used as a react key
              id: {
                toString() {
                  return reactKey;
                },
              },
            };
            folderData = {
              // Can be used as a react key
              toString() {
                return reactKey;
              },
            };
            folderItemCache.set(itemUniqueId, folderItem);
          }

          folderData.folder = folderName;
          folderData.folderOpen = isOpen;
          folderItem.items = folderItems;
          folderItem.name = folderData;

          let folderAsset;
          if (isOpen) {
            folderAsset = openFolderAsset;
          } else {
            if (folderAssetCache.has(assetUniqueId)) {
              folderAsset = folderAssetCache.get(assetUniqueId);
            } else {
              folderAsset = {
                assetId: assetUniqueId,
                encodeDataURI() {
                  return createFolderPreview(folderItems);
                },
              };
              folderAssetCache.set(assetUniqueId, folderAsset);
            }
          }

          if (type === TYPE_SPRITES) {
            if (!folderItem.costume) folderItem.costume = {};
            folderItem.costume.asset = folderAsset;
            // For sprite items, `id` is used as the drag payload and toString is used as a React key
            if (!folderItem.id) folderItem.id = {};
            folderItem.id.sa_folder_items = folderItems;
            folderItem.id.toString = () => reactKey;
          } else {
            folderItem.asset = folderAsset;
            if (!folderItem.dragPayload) folderItem.dragPayload = {};
            folderItem.dragPayload.sa_folder_items = folderItems;
          }

          items.push(folderItem);
          if (isOpen) {
            for (const item of folderItems) {
              items.push(item);
            }
          }
        }

        i++;
      }

      // 文件夹清单里的空文件夹没有真实子项，补在列表末尾。
      // 非空文件夹仍由真实资源生成，避免重复。
      const registryScope = type === TYPE_SPRITES ? "SPRITE" : props.dragType;
      if (registryScope) {
        syncFolderRegistryFromItems(registryScope, props.items);
        const seenFolders = new Set(folderOccurrences.keys());
        for (const folderName of readFolderRegistry(registryScope)) {
          if (seenFolders.has(folderName)) continue;
          const isOpen = openFolders.indexOf(folderName) !== -1;
          items.push(createEmptyFolderItem(folderName, isOpen));
        }
      }

      itemCache.endTick();
      folderItemCache.endTick();
      folderAssetCache.endTick();

      return result;
    };

    const getSelectedItem = (sortable) => {
      if (type === TYPE_SPRITES) {
        const selectedItem = sortable.props.items.find((i) => i.id === sortable.props.selectedId);
        return selectedItem;
      } else if (type === TYPE_ASSETS) {
        const selectedItem = sortable.props.items[sortable.props.selectedItemIndex];
        return selectedItem;
      }
      return null;
    };

    SortableHOC.prototype.saInitialSetup = function () {
      itemCache.clear();
      folderItemCache.clear();
      folderAssetCache.clear();
      const folders = [];
      const selectedItem = getSelectedItem(this);
      if (selectedItem && !selectedItem.isStage) {
        const folder = getGuiItemFolder(selectedItem, type);
        folders.push(folder);
        if (type === TYPE_SPRITES) {
          currentSpriteFolder = folder;
        } else if (type === TYPE_ASSETS) {
          currentAssetFolder = folder;
        }
      }
      this.setState({
        folders,
      });
    };

    SortableHOC.prototype.componentDidMount = function () {
      // Do part of componentDidUpdate on mount as well
      const selectedItem = getSelectedItem(this);
      if (selectedItem) {
        const folder = getGuiItemFolder(selectedItem, type);
        if (type === TYPE_SPRITES) {
          currentSpriteFolder = folder;
        } else if (type === TYPE_ASSETS) {
          currentAssetFolder = folder;
        }
      }
      this.saInitialSetup();
    };

    SortableHOC.prototype.componentDidUpdate = function (prevProps, prevState) {
      const selectedItem = getSelectedItem(this);
      if (selectedItem) {
        const folder = getGuiItemFolder(selectedItem, type);
        const currentFolder = this.state.folders.includes(folder) ? folder : null;
        if (type === TYPE_SPRITES) {
          currentSpriteFolder = currentFolder;
        } else if (type === TYPE_ASSETS) {
          currentAssetFolder = currentFolder;
        }
        let selectedItemChanged;
        if (this.props.selectedId) {
          selectedItemChanged = this.props.selectedId !== prevProps.selectedId;
        } else {
          selectedItemChanged =
            this.props.items[this.props.selectedItemIndex] &&
            prevProps.items[prevProps.selectedItemIndex] &&
            this.props.items[this.props.selectedItemIndex].name !== prevProps.items[prevProps.selectedItemIndex].name;
        }
        if (selectedItemChanged) {
          if (!selectedItem.isStage) {
            if (typeof folder === "string" && !this.state.folders.includes(folder)) {
              this.setState((prevState) => ({
                folders: [...prevState.folders, folder],
              }));
            }
          }
        }
      }
    };

    const originalSortableHOCRender = SortableHOC.prototype.render;
    SortableHOC.prototype.render = function () {
      const originalProps = this.props;
      this.props = {
        ...this.props,
        ...processItems((this.state && this.state.folders) || [], this.props),
      };

      if (type === TYPE_SPRITES) {
        currentSpriteItems = this.props.items;
        spriteSortableHOCInstance = this;
      } else if (type === TYPE_ASSETS) {
        currentAssetItems = this.props.items;
        assetSortableHOCInstance = this;
      }
      const result = originalSortableHOCRender.call(this);
      this.props = originalProps;
      return result;
    };
  };

  const getAllFolders = (component) => {
    const scope = component.props.dragType;
    const result = new Set(readFolderRegistry(scope));
    let items;
    if (scope === "SPRITE") {
      items = currentSpriteItems;
    } else {
      items = currentAssetItems;
    }
    if (Array.isArray(items)) {
      for (const item of items) {
        const data = getItemData(item);
        if (data && typeof data.folder === "string") {
          result.add(data.folder);
        }
      }
    }
    return Array.from(result);
  };

  // 新建文件夹的默认名不跟随当前角色；已有同名时按“新建文件夹 2/3...”避让。
  const getNewFolderDefaultName = (component) => {
    const existing = new Set(getAllFolders(component));
    const base = "新建文件夹";
    if (!existing.has(base)) return base;
    let index = 2;
    while (existing.has(`${base} ${index}`)) index++;
    return `${base} ${index}`;
  };

  const isFolderOpen = (component, folder) => {
    const sortableHOCInstance = getSortableHOCFromElement(component.ref);
    const folders = (sortableHOCInstance.state && sortableHOCInstance.state.folders) || [];
    return folders.includes(folder);
  };

  const setFolderOpen = (component, folder, open) => {
    const sortableHOCInstance = getSortableHOCFromElement(component.ref);
    sortableHOCInstance.setState((prevState) => {
      let folders = (prevState && prevState.folders) || [];
      folders = folders.filter((i) => i !== folder);
      if (open) {
        return {
          folders: [...folders, folder],
        };
      }
      return {
        folders,
      };
    });
  };

  const isSeVariant = (component) => (
    component &&
    (component.props.variant === "se" || component.props.variant === "se-costume")
  );

  const showFolderAlert = (message, title) => {
    addon.tab.confirm(
      title || msg("name-prompt-title"),
      message,
      { useEditorClasses: true, skyDialog: true }
    );
  };

  const getSortableHOCForScope = (scope) => (
    String(scope).toUpperCase() === "SPRITE" ? spriteSortableHOCInstance : assetSortableHOCInstance
  );

  // SKYEditor: 文件夹清单（含没有任何资源的空文件夹）。
  // folders 插件原生只把文件夹编码在资源名里，空文件夹没有资源可挂靠，
  // 所以把清单额外存到 target.skyFolders，随 sb3 一起保存。
  const FOLDER_REGISTRY_KEYS = {
    SPRITE: "sprites",
    COSTUME: "costumes",
    SOUND: "sounds"
  };

  const normalizeFolderNames = (names) => {
    if (!Array.isArray(names)) return [];
    const result = [];
    const seen = new Set();
    for (const name of names) {
      if (typeof name !== "string") continue;
      const trimmed = name.trim();
      if (!trimmed || !isValidFolderName(trimmed) || seen.has(trimmed)) continue;
      seen.add(trimmed);
      result.push(trimmed);
    }
    return result;
  };

  const getFolderRegistryOwner = (scope) => {
    const normalized = String(scope || "").toUpperCase();
    if (normalized === "SPRITE") {
      return vm && vm.runtime ? vm.runtime.getTargetForStage() : null;
    }
    return vm ? vm.editingTarget : null;
  };

  const readFolderRegistry = (scope, owner) => {
    const key = FOLDER_REGISTRY_KEYS[String(scope || "").toUpperCase()];
    const resolvedOwner = owner || getFolderRegistryOwner(scope);
    if (!key || !resolvedOwner || !resolvedOwner.skyFolders ||
        !Array.isArray(resolvedOwner.skyFolders[key])) {
      return [];
    }
    return normalizeFolderNames(resolvedOwner.skyFolders[key]);
  };

  const writeFolderRegistry = (scope, names, owner) => {
    const key = FOLDER_REGISTRY_KEYS[String(scope || "").toUpperCase()];
    const resolvedOwner = owner || getFolderRegistryOwner(scope);
    if (!key || !resolvedOwner) return false;
    const normalized = normalizeFolderNames(names);
    if (!resolvedOwner.skyFolders || typeof resolvedOwner.skyFolders !== "object" ||
        Array.isArray(resolvedOwner.skyFolders)) {
      resolvedOwner.skyFolders = {};
    }
    if (normalized.length) {
      resolvedOwner.skyFolders[key] = normalized;
    } else {
      delete resolvedOwner.skyFolders[key];
    }
    if (!Object.keys(resolvedOwner.skyFolders).length) {
      delete resolvedOwner.skyFolders;
    }
    return true;
  };

  const addFolderToRegistry = (scope, folder, owner) => {
    if (typeof folder !== "string" || !folder) return false;
    const current = readFolderRegistry(scope, owner);
    if (current.includes(folder)) return false;
    return writeFolderRegistry(scope, [...current, folder], owner);
  };

  const removeFolderFromRegistry = (scope, folder, owner) => {
    if (typeof folder !== "string" || !folder) return false;
    const current = readFolderRegistry(scope, owner);
    if (!current.includes(folder)) return false;
    return writeFolderRegistry(scope, current.filter(name => name !== folder), owner);
  };

  const renameFolderInRegistry = (scope, oldName, newName, owner) => {
    const current = readFolderRegistry(scope, owner);
    const next = current.filter(name => name !== oldName);
    if (newName && !next.includes(newName)) next.push(newName);
    return writeFolderRegistry(scope, next, owner);
  };

  // 从真实资源名里补齐文件夹清单。这样老项目/插件直接改名产生的文件夹
  // 也会被登记，之后即使最后一个子资源被删除，文件夹也能保留。
  const syncFolderRegistryFromItems = (scope, items, owner) => {
    const key = FOLDER_REGISTRY_KEYS[String(scope || "").toUpperCase()];
    if (!key || !Array.isArray(items)) return readFolderRegistry(scope, owner);
    const current = readFolderRegistry(scope, owner);
    const known = new Set(current);
    let changed = false;
    for (const item of items) {
      if (!item) continue;
      const rawName = typeof item.getName === "function" ? item.getName() : item.name;
      // props.items 里的条目可能已经被插件包装成 name 对象（folder / realName），
      // 也可能仍是 VM 的字符串名称；两种都要能补登记，老项目才不会丢文件夹。
      let folder = null;
      if (isNativeFolderMode()) {
        folder = getGuiItemFolder(
          item,
          String(scope).toUpperCase() === "SPRITE" ? TYPE_SPRITES : TYPE_ASSETS
        );
      } else if (typeof rawName === "string") {
        folder = getFolderFromName(rawName);
      } else if (rawName && typeof rawName === "object") {
        if (typeof rawName.folder === "string") {
          folder = rawName.folder;
        } else if (typeof rawName.realName === "string") {
          folder = getFolderFromName(rawName.realName);
        }
      }
      if (folder && isValidFolderName(folder) && !known.has(folder)) {
        known.add(folder);
        changed = true;
      }
    }
    if (changed) writeFolderRegistry(scope, Array.from(known), owner);
    return Array.from(known);
  };

  const refreshFolderPane = (scope) => {
    const instance = getSortableHOCForScope(scope);
    if (instance) instance.forceUpdate();
    if (vm) vm.emitTargetsUpdate();
  };

  const setFolderOpenOnInstance = (instance, folder, open) => {
    if (!instance) return;
    instance.setState((prevState) => {
      let folders = (prevState && prevState.folders) || [];
      folders = folders.filter((i) => i !== folder);
      if (open) folders = [...folders, folder];
      return { folders };
    });
  };

  const isFolderOpenOnInstance = (instance, folder) => {
    const folders = (instance && instance.state && instance.state.folders) || [];
    return folders.includes(folder);
  };

  const renameItemsInFolder = (dragType, oldName, newName) => {
    if (dragType === "SPRITE") {
      for (const target of vm.runtime.targets) {
        if (target.isOriginal && getFolderOfTarget(target) === oldName) {
          if (isNativeFolderMode()) {
            if (newName) {
              target.skyFolder = newName;
            } else {
              delete target.skyFolder;
            }
          } else {
            vm.renameSprite(target.id, ensureNotReserved(setFolderOfName(target.getName(), newName)));
          }
        }
      }
      if (isNativeFolderMode()) {
        fixTargetOrder();
        vm.emitTargetsUpdate();
      } else {
        vm.emitWorkspaceUpdate();
        fixTargetOrder();
      }
    } else if (dragType === "COSTUME" && vm.editingTarget) {
      const costumes = vm.editingTarget.sprite.costumes;
      for (let i = 0; i < costumes.length; i++) {
        const costume = costumes[i];
        if (getFolderOfAsset(costume) === oldName) {
          if (isNativeFolderMode()) {
            if (newName) {
              costume.skyFolder = newName;
            } else {
              delete costume.skyFolder;
            }
          } else {
            vm.renameCostume(i, setFolderOfName(costume.name, newName));
          }
        }
      }
      if (isNativeFolderMode()) vm.emitTargetsUpdate();
      fixCostumeOrder();
    } else if (dragType === "SOUND" && vm.editingTarget) {
      const sounds = vm.editingTarget.sprite.sounds;
      for (let i = 0; i < sounds.length; i++) {
        const sound = sounds[i];
        if (getFolderOfAsset(sound) === oldName) {
          if (isNativeFolderMode()) {
            if (newName) {
              sound.skyFolder = newName;
            } else {
              delete sound.skyFolder;
            }
          } else {
            vm.renameSound(i, setFolderOfName(sound.name, newName));
          }
        }
      }
      if (isNativeFolderMode()) vm.emitTargetsUpdate();
      fixSoundOrder();
    }
  };

  const renameFolderInScope = (scope, oldName, newName) => {
    if (typeof oldName !== "string" || !oldName) return false;
    if (newName !== null &&
        (typeof newName !== "string" || !newName || !isValidFolderName(newName))) {
      return false;
    }
    const normalizedScope = String(scope).toUpperCase();
    const instance = getSortableHOCForScope(normalizedScope);
    const wasOpen = isFolderOpenOnInstance(instance, oldName);
    setFolderOpenOnInstance(instance, oldName, false);
    renameItemsInFolder(normalizedScope, oldName, newName);
    // 空文件夹没有子项，renameItemsInFolder 不会碰它，需要单独更新清单。
    renameFolderInRegistry(normalizedScope, oldName, newName);
    if (wasOpen && newName) setFolderOpenOnInstance(instance, newName, true);
    refreshFolderPane(normalizedScope);
    return true;
  };

  const removeFolderInScope = (scope, folder) => {
    if (typeof folder !== "string" || !folder) return false;
    const normalizedScope = String(scope).toUpperCase();
    const instance = getSortableHOCForScope(normalizedScope);
    setFolderOpenOnInstance(instance, folder, false);
    renameItemsInFolder(normalizedScope, folder, null);
    removeFolderFromRegistry(normalizedScope, folder);
    refreshFolderPane(normalizedScope);
    return true;
  };

  const createFolderInScope = ({ scope, targetId, targetIndex, name }) => {
    const normalizedScope = String(scope || "").toUpperCase();
    const folderName = String(name || "").trim();
    if (!folderName || !isValidFolderName(folderName)) return false;
    const instance = getSortableHOCForScope(normalizedScope);

    if (normalizedScope === "SPRITE") {
      // targetId 为空代表建立一个空文件夹（不移动任何角色）。
      if (targetId) {
        const target = vm.runtime.getTargetById(targetId);
        if (!target) return false;
        if (!target.isStage) {
          if (isNativeFolderMode()) {
            target.skyFolder = folderName;
            fixTargetOrder();
            vm.emitWorkspaceUpdate();
          } else {
            vm.renameSprite(target.id, ensureNotReserved(setFolderOfName(target.getName(), folderName)));
            fixTargetOrder();
            vm.emitWorkspaceUpdate();
          }
        }
      }
      addFolderToRegistry(normalizedScope, folderName);
      setFolderOpenOnInstance(instance, folderName, true);
      refreshFolderPane(normalizedScope);
      return true;
    }

    if (!vm.editingTarget) return false;
    if (normalizedScope === "COSTUME") {
      // 只有明确传入了目标资源索引才移动资源；否则就是新建空文件夹。
      if (Number.isInteger(targetIndex)) {
        const costumes = vm.editingTarget.sprite.costumes;
        const costume = costumes[targetIndex];
        if (!costume) return false;
        if (isNativeFolderMode()) {
          costume.skyFolder = folderName;
        } else {
          vm.renameCostume(targetIndex, setFolderOfName(costume.name, folderName));
        }
        fixCostumeOrder();
      }
      addFolderToRegistry(normalizedScope, folderName);
      setFolderOpenOnInstance(instance, folderName, true);
      refreshFolderPane(normalizedScope);
      return true;
    }
    if (normalizedScope === "SOUND") {
      if (Number.isInteger(targetIndex)) {
        const sounds = vm.editingTarget.sprite.sounds;
        const sound = sounds[targetIndex];
        if (!sound) return false;
        if (isNativeFolderMode()) {
          sound.skyFolder = folderName;
        } else {
          vm.renameSound(targetIndex, setFolderOfName(sound.name, folderName));
        }
        fixSoundOrder();
      }
      addFolderToRegistry(normalizedScope, folderName);
      setFolderOpenOnInstance(instance, folderName, true);
      refreshFolderPane(normalizedScope);
      return true;
    }
    return false;
  };

  // 把指定角色/造型/声音移入文件夹或移出文件夹（folder 为空则移出）。
  // 供 SE 角色区 React 右键菜单和传统菜单共用，和 createFolderInScope 保持一致的数据流。
  const setItemFolderInScope = ({ scope, targetId, targetIndex, folder }) => {
    const normalizedScope = String(scope || "").toUpperCase();
    const normalizedFolder = folder === null || folder === undefined ? "" : String(folder).trim();
    if (normalizedFolder && !isValidFolderName(normalizedFolder)) return false;

    if (normalizedScope === "SPRITE") {
      if (!targetId) return false;
      const target = vm.runtime.getTargetById(targetId);
      if (!target || target.isStage) return false;
      if (normalizedFolder) addFolderToRegistry(normalizedScope, normalizedFolder);
      if (isNativeFolderMode()) {
        if (normalizedFolder) {
          target.skyFolder = normalizedFolder;
        } else {
          delete target.skyFolder;
        }
      } else {
        vm.renameSprite(target.id, ensureNotReserved(setFolderOfName(target.getName(), normalizedFolder || null)));
      }
      fixTargetOrder();
      vm.emitWorkspaceUpdate();
      refreshFolderPane(normalizedScope);
      return true;
    }

    if (!vm.editingTarget) return false;
    if (normalizedScope === "COSTUME") {
      if (!Number.isInteger(targetIndex)) return false;
      const costumes = vm.editingTarget.sprite.costumes;
      const costume = costumes[targetIndex];
      if (!costume) return false;
      if (normalizedFolder) addFolderToRegistry(normalizedScope, normalizedFolder);
      if (isNativeFolderMode()) {
        if (normalizedFolder) {
          costume.skyFolder = normalizedFolder;
        } else {
          delete costume.skyFolder;
        }
      } else {
        vm.renameCostume(targetIndex, setFolderOfName(costume.name, normalizedFolder || null));
      }
      fixCostumeOrder();
      refreshFolderPane(normalizedScope);
      return true;
    }
    if (normalizedScope === "SOUND") {
      if (!Number.isInteger(targetIndex)) return false;
      const sounds = vm.editingTarget.sprite.sounds;
      const sound = sounds[targetIndex];
      if (!sound) return false;
      if (normalizedFolder) addFolderToRegistry(normalizedScope, normalizedFolder);
      if (isNativeFolderMode()) {
        if (normalizedFolder) {
          sound.skyFolder = normalizedFolder;
        } else {
          delete sound.skyFolder;
        }
      } else {
        vm.renameSound(targetIndex, setFolderOfName(sound.name, normalizedFolder || null));
      }
      fixSoundOrder();
      refreshFolderPane(normalizedScope);
      return true;
    }
    return false;
  };

  window.SKYEditorFolders = {
    createFolder: (options) => {
      try {
        return createFolderInScope(options || {});
      } catch (error) {
        console.warn("SKYEditor folders: createFolder failed", error);
        return false;
      }
    },
    setItemFolder: (options) => {
      try {
        return setItemFolderInScope(options || {});
      } catch (error) {
        console.warn("SKYEditor folders: setItemFolder failed", error);
        return false;
      }
    },
    renameFolder: ({ scope, oldName, newName } = {}) => {
      try {
        return renameFolderInScope(scope, oldName, newName);
      } catch (error) {
        console.warn("SKYEditor folders: renameFolder failed", error);
        return false;
      }
    },
    removeFolder: ({ scope, folder } = {}) => {
      try {
        return removeFolderInScope(scope, folder);
      } catch (error) {
        console.warn("SKYEditor folders: removeFolder failed", error);
        return false;
      }
    },
    setFolderOpen: ({ scope, folder, open } = {}) => {
      setFolderOpenOnInstance(getSortableHOCForScope(scope), folder, !!open);
      return true;
    },
    getFolders: (options = {}) => {
      const scope = typeof options === "string" ? options : options.scope;
      try {
        return readFolderRegistry(scope);
      } catch (error) {
        console.warn("SKYEditor folders: getFolders failed", error);
        return [];
      }
    },
    getStorageMode: () => folderStorageMode,
    setStorageMode: (mode) => {
      setFolderStorageMode(mode);
      persistSkyFolderMode(folderStorageMode);
      normalizeFolderStorage("bridge");
      return folderStorageMode;
    }
  };
  window.dispatchEvent(new CustomEvent("sky-folder-bridge-ready"));

  await addon.tab.scratchClassReady();
  addon.tab.createEditorContextMenu((ctxType, ctx) => {
    if (ctxType !== "sprite" && ctxType !== "costume" && ctxType !== "sound") return;
    const component = ctx.target[addon.tab.traps.getInternalKey(ctx.target)].return.return.return.stateNode;
    const data = getItemData(component.props);
    if (!data) return;
    const seVariant = isSeVariant(component);
    ctx.target.removeAttribute("sa-folders-se");
    if (seVariant && component.props.dragType === "SPRITE") {
      // SE 角色区角色/文件夹行的右键菜单已由 React 端统一接管，
      // 不允许 folders 插件再往 React 菜单 DOM 尾部注入重复项。
      ctx.target.setAttribute("sa-folders-se", "true");
      ctx.target.setAttribute(
        "sa-folders-context-type",
        typeof data.folder === "string" ? "folder" : "asset"
      );
      return [];
    }
    if (typeof data.folder === "string") {
      ctx.target.setAttribute("sa-folders-context-type", "folder");
      if (seVariant) {
        // SE 角色区/造型区由 React 行内菜单接管重命名和删除，
        // 不让插件继续注入“重命名文件夹/移除文件夹”菜单。
        ctx.target.setAttribute("sa-folders-se", "true");
        return [];
      }

      const renameItems = (newName) => {
        renameFolderInScope(component.props.dragType, data.folder, newName);
      };
      const renameFolder = async () => {
        let newName = await addon.tab.prompt(
          msg("rename-folder-prompt-title"),
          msg("rename-folder-prompt"),
          data.folder,
          { useEditorClasses: true, skyDialog: true }
        );
        // Prompt cancelled, do not rename
        if (newName === null) {
          return;
        }
        // Empty name removes the folder, matching the upstream addon.
        if (!newName) {
          renameItems(null);
          return;
        }
        if (!isValidFolderName(newName)) {
          showFolderAlert(msg("name-not-allowed"), msg("rename-folder-prompt-title"));
          return;
        }
        renameItems(newName);
      };

      const removeFolder = () => {
        removeFolderInScope(component.props.dragType, data.folder);
      };
      return [
        {
          className: "sa-folders-rename-folder",
          label: msg("rename-folder"),
          callback: renameFolder,
          position: "assetContextMenuAfterDelete",
          order: 10,
        },
        {
          className: "sa-folders-remove-folder",
          label: msg("remove-folder"),
          callback: removeFolder,
          position: "assetContextMenuAfterDelete",
          order: 11,
        },
      ];
    } else {
      ctx.target.setAttribute("sa-folders-context-type", "asset");
      const setFolder = (folder) => {
        if (component.props.dragType === "SPRITE") {
          setItemFolderInScope({
            scope: "SPRITE",
            targetId: component.props.id,
            folder
          });
        } else if (component.props.dragType === "COSTUME") {
          const data = getItemData(component.props);
          setItemFolderInScope({
            scope: "COSTUME",
            targetIndex: data.realIndex,
            folder
          });
        } else if (component.props.dragType === "SOUND") {
          const data = getItemData(component.props);
          setItemFolderInScope({
            scope: "SOUND",
            targetIndex: data.realIndex,
            folder
          });
        }
      };

      const createFolder = async () => {
        if (seVariant) {
          window.dispatchEvent(new CustomEvent("sky-folder-create-request", {
            detail: {
              scope: component.props.dragType,
              targetId: component.props.id,
              targetIndex: data.realIndex
            }
          }));
          return;
        }
        const name = await addon.tab.prompt(
          msg("name-prompt-title"),
          msg("name-prompt"),
          getNewFolderDefaultName(component),
          { useEditorClasses: true, skyDialog: true }
        );
        if (name === null) {
          return;
        }
        const trimmedName = String(name || "").trim();
        if (!trimmedName || !isValidFolderName(trimmedName)) {
          showFolderAlert(msg("name-not-allowed"));
          return;
        }
        // 从角色右键菜单创建文件夹时自动把该角色移入新文件夹；
        // 造型/声音等其它 scope 仍创建空文件夹，由桥接内部登记并展开文件夹。
        const folderBridge = window.SKYEditorFolders;
        if (folderBridge && typeof folderBridge.createFolder === "function") {
          const created = folderBridge.createFolder({
            scope: component.props.dragType,
            targetId: component.props.dragType === "SPRITE" ? component.props.id : undefined,
            name: trimmedName
          });
          if (!created) {
            showFolderAlert(msg("name-not-allowed"));
          }
          return;
        }
        setFolder(trimmedName);
      };
      const base = [
        {
          border: true,
          className: "sa-folders-create-folder",
          label: msg("create-folder"),
          callback: createFolder,
          position: "assetContextMenuAfterDelete",
          order: 13,
        },
      ];
      const currentFolder = data.inFolder;
      if (typeof currentFolder === "string") {
        base.push({
          className: "sa-folders-remove-from-folder",
          label: msg("remove-from-folder"),
          callback: () => setFolder(null),
          position: "assetContextMenuAfterDelete",
          order: 14,
        });
      }
      return base.concat(
        getAllFolders(component)
          .filter((folder) => folder !== currentFolder)
          .map((folder, i) => {
            return {
              className: "sa-folders-add-to-folder",
              label: msg("add-to-folder", {
                folder,
              }),
              callback: () => setFolder(folder),
              position: "assetContextMenuAfterDelete",
              order: 20 + i,
            };
          })
      );
    }
  });

  const patchSpriteSelectorItem = (SpriteSelectorItem) => {
    for (const method of ["handleDelete", "handleDuplicate", "handleExport"]) {
      const original = SpriteSelectorItem.prototype[method];
      SpriteSelectorItem.prototype[method] = function (...args) {
        if (typeof this.props.id === "number") {
          const itemData = getItemData(this.props);
          if (itemData) {
            const originalProps = this.props;
            this.props = {
              ...originalProps,
              id: itemData.realIndex,
            };
            const ret = original.call(this, ...args);
            this.props = originalProps;
            return ret;
          }
        }
        return original.call(this, ...args);
      };
    }

    const originalHandleDragEnd = SpriteSelectorItem.prototype.handleDragEnd;
    SpriteSelectorItem.prototype.handleDragEnd = function (...args) {
      const itemData = getItemData(this.props);
      if (itemData) {
        if (typeof itemData.realIndex === "number" && this.props.dragging) {
          // If the item is being dragged onto another group (eg. costume list -> sprite list)
          // then we fake a drag event to make the `index` be the real index
          const originalIndex = this.props.index;
          const realIndex = itemData.realIndex;
          if (originalIndex !== realIndex) {
            const currentOffset = addon.tab.redux.state.scratchGui.assetDrag.currentOffset;
            const sortableHOCInstance = getSortableHOCFromElement(this.ref);
            if (currentOffset && sortableHOCInstance && sortableHOCInstance.getMouseOverIndex() === null) {
              this.props.index = realIndex;
              this.handleDrag(currentOffset);
              this.props.index = originalIndex;
            }
          }
        }
      }
      return originalHandleDragEnd.call(this, ...args);
    };

    const originalHandleClick = SpriteSelectorItem.prototype.handleClick;
    SpriteSelectorItem.prototype.handleClick = function (...args) {
      const e = args[0];
      if (e && !this.noClick) {
        const itemData = getItemData(this.props);
        if (itemData) {
          if (typeof itemData.folder === "string") {
            e.preventDefault();
            setFolderOpen(this, itemData.folder, !isFolderOpen(this, itemData.folder));
            return;
          }
          if (typeof this.props.number === "number" && typeof itemData.realIndex === "number") {
            e.preventDefault();
            if (this.props.onClick) {
              this.props.onClick(itemData.realIndex);
            }
            return;
          }
        }
      }
      return originalHandleClick.call(this, ...args);
    };

    const originalRender = SpriteSelectorItem.prototype.render;
    SpriteSelectorItem.prototype.render = function () {
      const itemData = getItemData(this.props);
      if (itemData) {
        const originalProps = this.props;
        this.props = {
          ...this.props,
        };

        if (typeof itemData.realName === "string") {
          this.props.name = getNameWithoutFolder(itemData.realName);
        }
        if (typeof this.props.number === "number" && typeof itemData.realIndex === "number") {
          // Convert 0-indexed to 1-indexed
          this.props.number = itemData.realIndex + 1;
        }
        if (typeof itemData.folder === "string") {
          this.props.name = itemData.folder;
          if (this.props.variant === "se" || this.props.variant === "se-costume") {
            // SE 文件夹行由 React 侧提供图标、缩进、计数和行内重命名，
            // 这里只保留文件夹语义，不再套随机 pastel 背景。
            this.props.details = null;
            this.props.selected = false;
            this.props.number = null;
            this.props.className = `${this.props.className || ""} sa-folders-folder sa-folders-se`;
          } else {
            if (itemData.folderOpen) {
              this.props.details = msg("open-folder");
            } else {
              this.props.details = msg("closed-folder");
            }
            this.props.selected = false;
            this.props.number = null;
            this.props.className = `${this.props.className || ""} ${getFolderColorClass(itemData.folder)} sa-folders-folder`;
          }
        }
        if (typeof itemData.inFolder === "string") {
          if (this.props.variant === "se" || this.props.variant === "se-costume") {
            this.props.className = `${this.props.className || ""} sa-folders-child`;
          } else {
            this.props.className = `${this.props.className || ""} ${getFolderColorClass(itemData.inFolder)}`;
          }
        }

        const result = originalRender.call(this);

        this.props = originalProps;
        return result;
      }
      return originalRender.call(this);
    };
  };

  let normalizingFolderStorage = false;
  // 统一的保存方式迁移：旧项目 → 原生元数据，或原生项目 → 重命名形式。
  // 只在项目载入、切换标签页、用户切换设置时执行；避免每次列表刷新都改名。
  const normalizeFolderStorage = (reason = "manual") => {
    if (!vm || !vm.runtime || normalizingFolderStorage) return;
    normalizingFolderStorage = true;
    try {
      const native = isNativeFolderMode();
      const spriteFolders = new Set(readFolderRegistry("SPRITE"));
      const originals = vm.runtime.targets.filter(target => target && target.isOriginal);
      for (const target of originals) {
        if (!target.isStage) {
          const oldName = target.getName();
          const folder = (typeof target.skyFolder === "string" && target.skyFolder) ||
            getFolderFromName(oldName);
          const base = getNameWithoutFolder(oldName);
          if (native) {
            if (folder) {
              target.skyFolder = folder;
              spriteFolders.add(folder);
            } else {
              delete target.skyFolder;
            }
            if (base && base !== oldName) {
              vm.renameSprite(target.id, ensureNotReserved(base));
            }
          } else {
            const desired = folder ? setFolderOfName(base, folder) : base;
            if (desired && desired !== oldName) {
              vm.renameSprite(target.id, ensureNotReserved(desired));
            }
            delete target.skyFolder;
            if (folder) spriteFolders.add(folder);
          }
        }

        for (const scope of ["COSTUME", "SOUND"]) {
          const key = scope === "COSTUME" ? "costumes" : "sounds";
          const assets = target.sprite && target.sprite[key];
          if (!Array.isArray(assets)) continue;
          const assetFolders = new Set(readFolderRegistry(scope, target));
          const renameAsset = (index, name) => {
            if (scope === "COSTUME") {
              target.renameCostume(index, name);
            } else {
              target.renameSound(index, name);
            }
          };
          for (let i = 0; i < assets.length; i++) {
            const asset = assets[i];
            if (!asset) continue;
            const folder = (typeof asset.skyFolder === "string" && asset.skyFolder) ||
              getFolderFromName(asset.name);
            const base = getNameWithoutFolder(asset.name);
            if (native) {
              if (folder) {
                asset.skyFolder = folder;
                assetFolders.add(folder);
              } else {
                delete asset.skyFolder;
              }
              if (base && base !== asset.name) {
                renameAsset(i, base);
              }
            } else {
              const desired = folder ? setFolderOfName(base, folder) : base;
              if (desired && desired !== asset.name) {
                renameAsset(i, desired);
              }
              delete asset.skyFolder;
              if (folder) assetFolders.add(folder);
            }
          }
          writeFolderRegistry(scope, Array.from(assetFolders), target);
        }
        // 每个角色自己的造型/声音顺序都要整理；只处理 editingTarget 会让
        // 没在编辑中的角色在下次选中时文件夹分组错位。
        fixCostumeOrder(target);
        fixSoundOrder(target);
      }
      writeFolderRegistry("SPRITE", Array.from(spriteFolders));
      fixTargetOrder();
      if (vm.editingTarget) {
        fixCostumeOrder();
        fixSoundOrder();
      }
      vm.emitTargetsUpdate();
      vm.emitWorkspaceUpdate();
      refreshFolderPane("SPRITE");
      refreshFolderPane("COSTUME");
      refreshFolderPane("SOUND");
    } catch (error) {
      reportFoldersIssue(`文件夹保存方式迁移失败（${reason}）`, error, "SKY-EXT-0002");
    } finally {
      normalizingFolderStorage = false;
    }
  };

  const patchVM = () => {
    const RenderedTarget = vm.runtime.targets[0].constructor;

    const originalInstallTargets = vm.installTargets;
    vm.installTargets = function (...args) {
      if (currentSpriteFolder !== null) {
        const targets = args[0];
        const wholeProject = args[2];
        if (Array.isArray(targets) && !wholeProject) {
          for (const target of targets) {
            if (target.sprite) {
              if (isNativeFolderMode()) {
                target.skyFolder = currentSpriteFolder;
              } else {
                target.sprite.name = setFolderOfName(target.sprite.name, currentSpriteFolder);
              }
            }
          }
        }
      }
      return originalInstallTargets.call(this, ...args).then((r) => {
        fixTargetOrder();
        return r;
      });
    };

    const originalDuplicateSprite = vm.duplicateSprite;
    vm.duplicateSprite = function (...args) {
      return originalDuplicateSprite.call(this, ...args).then((r) => {
        fixTargetOrder();
        return r;
      });
    };

    const originalAddCostume = RenderedTarget.prototype.addCostume;
    RenderedTarget.prototype.addCostume = function (...args) {
      addDefaultAssetFolderIfMissing(args[0]);
      const r = originalAddCostume.call(this, ...args);
      fixCostumeOrder(this);
      return r;
    };

    const originalAddSound = RenderedTarget.prototype.addSound;
    RenderedTarget.prototype.addSound = function (...args) {
      addDefaultAssetFolderIfMissing(args[0]);
      const r = originalAddSound.call(this, ...args);
      fixSoundOrder(this);
      return r;
    };

    const abstractReorder = (
      { guiItems, getAll, set, rename, setFolder, getVMItemFromGUIItem, zeroIndexed, onFolderChanged },
      itemIndex,
      newIndex
    ) => {
      // First index depends on zeroIndexed
      itemIndex = clamp(itemIndex, zeroIndexed ? 0 : 1, zeroIndexed ? guiItems.length - 1 : guiItems.length);
      newIndex = clamp(newIndex, zeroIndexed ? 0 : 1, zeroIndexed ? guiItems.length - 1 : guiItems.length);
      if (itemIndex === newIndex) {
        return false;
      }

      let assets = getAll();

      const targetItem = guiItems[itemIndex - (zeroIndexed ? 0 : 1)];
      const itemAtNewIndex = guiItems[newIndex - (zeroIndexed ? 0 : 1)];
      const targetItemData = getItemData(targetItem);
      const itemAtNewIndexData = getItemData(itemAtNewIndex);

      if (!targetItemData || !itemAtNewIndexData) {
        console.warn("should never happen");
        return false;
      }

      const reorderingItems = typeof targetItemData.folder === "string" ? targetItem.items : [targetItem];
      const reorderingAssets = reorderingItems.map((i) => getVMItemFromGUIItem(i, assets)).filter((i) => i);
      if (typeof itemAtNewIndexData.realIndex === "number") {
        const newTarget = getVMItemFromGUIItem(itemAtNewIndex, assets);
        if (!newTarget || reorderingAssets.includes(newTarget)) {
          // Dragging folder into itself or target doesn't exist. Ignore.
          return false;
        }
      }

      let newFolder = null;

      assets = assets.filter((i) => !reorderingAssets.includes(i));

      let realNewIndex;
      if (typeof itemAtNewIndexData.folder === "string") {
        if (typeof targetItemData.folder === "string" ||
            (targetItemData.inFolder === itemAtNewIndexData.folder && newIndex >= itemIndex)) {
          // 文件夹不能拖进文件夹；已在目标文件夹内时，只有向上拖到标题才视为移出。
          return false;
        }
        const folderItems = Array.isArray(itemAtNewIndex.items) ? itemAtNewIndex.items : [];
        if (newIndex < itemIndex) {
          // 从文件夹下方往上拖到文件夹标题：放到文件夹前面（相当于移出文件夹）。
          let firstAsset = null;
          for (const folderItem of folderItems) {
            firstAsset = getVMItemFromGUIItem(folderItem, assets);
            if (firstAsset) break;
          }
          realNewIndex = firstAsset ? assets.indexOf(firstAsset) : assets.length;
        } else {
          // 从上方拖进文件夹：放到文件夹内最后一个真实资源后面。
          // 空文件夹没有子项时直接放到列表末尾，让拖入操作仍然有效。
          newFolder = itemAtNewIndexData.folder;
          let lastIndex = -1;
          for (let i = folderItems.length - 1; i >= 0; i--) {
            const folderAsset = getVMItemFromGUIItem(folderItems[i], assets);
            if (folderAsset) {
              lastIndex = assets.indexOf(folderAsset);
              break;
            }
          }
          realNewIndex = lastIndex === -1 ? assets.length : lastIndex + 1;
        }
      } else if (newIndex === (zeroIndexed ? 0 : 1)) {
        realNewIndex = zeroIndexed ? 0 : 1;
      } else if (newIndex === guiItems.length - (zeroIndexed ? 1 : 0)) {
        realNewIndex = assets.length;
      } else if (typeof itemAtNewIndexData.realIndex === "number") {
        newFolder = typeof itemAtNewIndexData.inFolder === "string" ? itemAtNewIndexData.inFolder : null;
        let newAsset = getVMItemFromGUIItem(itemAtNewIndex, assets);
        if (!newAsset) {
          console.warn("should never happen");
          return false;
        }
        realNewIndex = assets.indexOf(newAsset);
        if (newIndex > itemIndex) {
          realNewIndex++;
        }
      } else {
        console.warn("should never happen");
        return false;
      }

      if (typeof targetItemData.folder === "string" && newFolder !== null) {
        // Cannot drag a folder into another folder
        return;
      }

      if (realNewIndex < (zeroIndexed ? 0 : 1) || realNewIndex > assets.length) {
        console.warn("should never happen");
        return false;
      }

      assets.splice(realNewIndex, 0, ...reorderingAssets);
      set(assets);

      // If the folder has changed, update item names to match.
      if (typeof targetItemData.folder !== "string" && targetItemData.inFolder !== newFolder) {
        for (const asset of reorderingAssets) {
          if (typeof setFolder === "function") {
            setFolder(asset, newFolder);
          } else {
            const name = asset.getName ? asset.getName() : asset.name;
            rename(asset, setFolderOfName(name, newFolder));
          }
        }
        if (onFolderChanged) {
          onFolderChanged();
        }
      }

      return true;
    };

    vm.constructor.prototype.reorderTarget = function (targetIndex, newIndex) {
      return abstractReorder(
        {
          getAll: () => {
            return this.runtime.targets;
          },
          set: (targets) => {
            this.runtime.targets = targets;
            this.emitTargetsUpdate();
          },
          rename: (item, name) => {
            this.renameSprite(item.id, ensureNotReserved(name));
          },
          setFolder: isNativeFolderMode() ? (item, folder) => {
            if (folder) {
              item.skyFolder = folder;
            } else {
              delete item.skyFolder;
            }
          } : undefined,
          getVMItemFromGUIItem: (item, targets) => {
            return targets.find((i) => i.id === item.id);
          },
          onFolderChanged: () => {
            this.emitWorkspaceUpdate();
          },
          guiItems: currentSpriteItems,
          zeroIndexed: false,
        },
        targetIndex,
        newIndex
      );
    };

    RenderedTarget.prototype.reorderCostume = function (costumeIndex, newIndex) {
      return abstractReorder(
        {
          getAll: () => {
            return this.sprite.costumes;
          },
          set: (assets) => {
            this.sprite.costumes = assets;
          },
          rename: (item, name) => {
            this.renameCostume(this.sprite.costumes.indexOf(item), name);
          },
          setFolder: isNativeFolderMode() ? (item, folder) => {
            if (folder) {
              item.skyFolder = folder;
            } else {
              delete item.skyFolder;
            }
          } : undefined,
          getVMItemFromGUIItem: (item, costumes) => {
            const itemData = getItemData(item);
            return costumes.find((c) => c.name === itemData.realName);
          },
          onFolderChanged: () => {
            refreshFolderPane("COSTUME");
          },
          guiItems: currentAssetItems,
          zeroIndexed: true,
        },
        costumeIndex,
        newIndex
      );
    };

    RenderedTarget.prototype.reorderSound = function (soundIndex, newIndex) {
      return abstractReorder(
        {
          getAll: () => {
            return this.sprite.sounds;
          },
          set: (assets) => {
            this.sprite.sounds = assets;
          },
          rename: (item, name) => {
            this.renameSound(this.sprite.sounds.indexOf(item), name);
          },
          setFolder: isNativeFolderMode() ? (item, folder) => {
            if (folder) {
              item.skyFolder = folder;
            } else {
              delete item.skyFolder;
            }
          } : undefined,
          getVMItemFromGUIItem: (item, sounds) => {
            const itemData = getItemData(item);
            return sounds.find((c) => c.name === itemData.realName);
          },
          onFolderChanged: () => {
            refreshFolderPane("SOUND");
          },
          guiItems: currentAssetItems,
          zeroIndexed: true,
        },
        soundIndex,
        newIndex
      );
    };

    // Temporal bug fix for #5762
    const originalShareSoundToTarget = vm.shareSoundToTarget;
    vm.shareSoundToTarget = function (...args) {
      const target = this.runtime.getTargetById(args[1]);
      if (!target) {
        // Avoid reading property from null
        return Promise.reject(new Error("Dropping sound into folder is not supported"));
        // This would also work no matter what we returned, probably
        // Original method returns a promise, so here too
      }
      return originalShareSoundToTarget.call(this, ...args);
    };
  };

  const patchBackpack = (backpackInstance) => {
    const Backpack = backpackInstance.constructor;
    Backpack.prototype.sa_loadNextItem = function () {
      if (!this.sa_queuedItems) return;
      const item = this.sa_queuedItems.pop();
      if (item) {
        let payload;
        let type;
        if (item.dragPayload) {
          if (item.url) {
            type = "SOUND";
          } else {
            type = "COSTUME";
          }
          payload = item.dragPayload;
        } else if (item.id) {
          type = "SPRITE";
          payload = item.id;
        }
        if (type && payload) {
          originalHandleDrop.call(this, {
            dragType: type,
            payload: payload,
          });
        }
      }
    };

    Backpack.prototype.componentDidUpdate = function (prevProps, prevState) {
      if (!this.state.loading && prevState.loading && !this.state.error) {
        this.sa_loadNextItem();
      }
    };

    const originalHandleDrop = Backpack.prototype.handleDrop;
    Backpack.prototype.handleDrop = function (...args) {
      // When a folder is dropped into the backpack, upload all the items in the folder.
      const dragInfo = args[0];
      const folderItems = dragInfo && dragInfo.payload && dragInfo.payload.sa_folder_items;
      if (Array.isArray(folderItems)) {
        addon.tab.confirm("", msg("confirm-backpack-folder"), { useEditorClasses: true, skyDialog: true }).then((result) => {
          if (!result) return;
          this.sa_queuedItems = folderItems;
          this.sa_loadNextItem();
        });
        return;
      }
      return originalHandleDrop.call(this, ...args);
    };
    backpackInstance.handleDrop = Backpack.prototype.handleDrop.bind(backpackInstance);
  };

  // Backpack
  {
    const clickListener = (e) => {
      if (!e.target.closest('[class*="backpack_backpack-header_"]')) {
        return;
      }
      setTimeout(() => {
        try {
          const backpackContainer = document.querySelector("[class^='backpack_backpack-list_']");
          if (!backpackContainer) {
            return;
          }
          document.removeEventListener("click", clickListener);
          const backpackInstance = getBackpackFromElement(backpackContainer);
          verifyBackpack(backpackInstance);
          patchBackpack(backpackInstance);
        } catch (error) {
          // 背包初始化失败同样只跳过增强，不能让 setTimeout 里的异常变成未处理错误。
          reportFoldersIssue("背包插件初始化失败", error);
        }
      });
    };
    document.addEventListener("click", clickListener, true);
  }

  // Sprite list
  {
    // 3D 项目会先挂出角色卡外壳、再挂内部条目；实例改用 fiber 子树查找并重试，
    // 避免结构没挂完时被校验判成“看不懂”并让编辑器报错。
    await new Promise(resolve => setTimeout(resolve, 300));
    const spriteSelectorItemElement = await addon.tab.waitForElement("[class^='sprite-selector_sprite-wrapper']", {
      reduxCondition: (state) => !state.scratchGui.mode.isPlayerOnly,
    });
    vm = addon.tab.traps.vm;
    reactInternalKey = Object.keys(spriteSelectorItemElement).find((i) => i.startsWith(REACT_INTERNAL_PREFIX));
    const sortableHOCInstance = getSortableHOCFromElement(spriteSelectorItemElement);
    let spriteSelectorItemInstance = getSpriteSelectorItemFromElement(spriteSelectorItemElement);
    for (let i = 0; i < 20 && !spriteSelectorItemInstance; i++) {
      await new Promise(resolve => setTimeout(resolve, 250));
      spriteSelectorItemInstance = getSpriteSelectorItemFromElement(spriteSelectorItemElement);
    }
    if (!spriteSelectorItemInstance) {
      // 找不到角色卡实例时宁可不启用文件夹增强，也不能把整个编辑器打成崩溃页。
      console.warn("folders: 未找到角色卡实例，已跳过角色列表文件夹增强");
      return;
    }
    if (!verifySortableHOC(sortableHOCInstance)) return;
    if (!verifySpriteSelectorItem(spriteSelectorItemInstance)) return;
    if (!verifyVM(vm)) return;
    patchSortableHOC(sortableHOCInstance.constructor, TYPE_SPRITES);
    patchSpriteSelectorItem(spriteSelectorItemInstance.constructor);
    sortableHOCInstance.saInitialSetup();
    patchVM();

    // 设置页切换保存方式时，当前已打开的项目立即迁移；标签页切换后由 PROJECT_LOADED 再迁移。
    if (!window.__skyFolderStorageModeListener) {
      window.__skyFolderStorageModeListener = (event) => {
        const nextMode = event && event.detail && event.detail.mode;
        if (!nextMode) return;
        setFolderStorageMode(nextMode);
        normalizeFolderStorage("setting");
      };
      window.addEventListener(SKY_FOLDER_MODE_EVENT, window.__skyFolderStorageModeListener);
    }
    if (vm.runtime && typeof vm.runtime.on === "function") {
      vm.runtime.on("PROJECT_LOADED", () => {
        // 等 targets 与 editingTarget 完成装载后再迁移，避免在加载中改名。
        setTimeout(() => normalizeFolderStorage("project-load"), 0);
      });
    }
    normalizeFolderStorage("startup");
  }

  // Costume and sound list
  {
    const selectorListItem = await addon.tab.waitForElement("[class*='selector_list-item']", {
      reduxCondition: (state) => state.scratchGui.editorTab.activeTabIndex !== 0 && !state.scratchGui.mode.isPlayerOnly,
    });
    const sortableHOCInstance = getSortableHOCFromElement(selectorListItem);
    if (!verifySortableHOC(sortableHOCInstance)) return;
    patchSortableHOC(sortableHOCInstance.constructor, TYPE_ASSETS);
    sortableHOCInstance.saInitialSetup();
  }
  } catch (error) {
    // 任何未预料的插件异常都在这里截停：记录 SKY-EXT-0001，不再冒泡成 SKY-UNKNOWN-0001。
    reportFoldersIssue("插件初始化失败", error, "SKY-EXT-0001");
  }
}
