/**
 * Copyright (C) 2021 Thomas Weber
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3 as
 * published by the Free Software Foundation.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

import IntlMessageFormat from 'intl-messageformat';
import SettingsStore from './settings-store-singleton';
import dataURLToBlob from '../lib/data-uri-to-blob';
import EventTargetShim from './event-target';
import AddonHooks from './hooks';
import addons from './generated/addon-manifests';
import addonMessages from './addons-l10n/en.json';
import l10nEntries from './generated/l10n-entries';
import addonEntries from './generated/addon-entries';
import {addContextMenu} from './contextmenu';
import * as modal from './modal';
import * as textColorHelpers from './libraries/common/cs/text-color.esm.js';
import * as conditionalStyles from './conditional-style';
import getPrecedence from './addon-precedence';
import reduxInstance from './redux';
import {installBlockSelection} from './block-selection';
import {installCodeFrames} from './code-frames';
import {saveBlocksToBackpack} from '../lib/backpack/save-blocks-to-backpack';

/* eslint-disable no-console */

const escapeHTML = str => str.replace(/([<>'"&])/g, (_, l) => `&#${l.charCodeAt(0)};`);
const kebabCaseToCamelCase = str => str.replace(/-([a-z])/g, g => g[1].toUpperCase());

let _scratchClassNames = null;
const getScratchClassNames = () => {
    if (_scratchClassNames) {
        return _scratchClassNames;
    }
    const cssRules = Array.from(document.styleSheets)
        // Ignore some scratch-paint stylesheets
        .filter(styleSheet => (
            !(
                styleSheet.ownerNode.textContent.startsWith(
                    '/* DO NOT EDIT\n@todo This file is copied from GUI and should be pulled out into a shared library.'
                ) &&
                (
                    styleSheet.ownerNode.textContent.includes('input_input-form') ||
                    styleSheet.ownerNode.textContent.includes('label_input-group_')
                )
            )
        ))
        .map(e => {
            try {
                return [...e.cssRules];
            } catch (_e) {
                return [];
            }
        })
        .flat();
    const classes = cssRules
        .map(e => e.selectorText)
        .filter(e => e)
        .map(e => e.match(/(([\w-]+?)_([\w-]+)_([\w\d-]+))/g))
        .filter(e => e)
        .flat();
    _scratchClassNames = [...new Set(classes)];
    const observer = new MutationObserver(mutationList => {
        for (const mutation of mutationList) {
            for (const node of mutation.addedNodes) {
                if (node.tagName === 'STYLE') {
                    _scratchClassNames = null;
                    observer.disconnect();
                    return;
                }
            }
        }
    });
    observer.observe(document.head, {
        childList: true
    });
    return _scratchClassNames;
};

let _mutationObserver;
let _mutationObserverCallbacks = [];
const addMutationObserverCallback = newCallback => {
    if (!_mutationObserver) {
        _mutationObserver = new MutationObserver(() => {
            for (const cb of _mutationObserverCallbacks) {
                cb();
            }
        });
        _mutationObserver.observe(document.documentElement, {
            attributes: false,
            childList: true,
            subtree: true
        });
    }
    _mutationObserverCallbacks.push(newCallback);
};
const removeMutationObserverCallback = callback => {
    _mutationObserverCallbacks = _mutationObserverCallbacks.filter(i => i !== callback);
};

const getEditorMode = () => {
    // eslint-disable-next-line no-use-before-define
    const mode = reduxInstance.state.scratchGui.mode;
    if (mode.isEmbedded) return 'embed';
    if (mode.isFullScreen) return 'fullscreen';
    if (mode.isPlayerOnly) return 'projectpage';
    return 'editor';
};

/**
 * @returns {string} Locale code
 */
const getLocale = () => {
    const locale = reduxInstance.state.locales.locale;
    if (Object.prototype.hasOwnProperty.call(l10nEntries, locale)) {
        return locale;
    }
    return locale.split('-')[0];
};
const language = getLocale();

const getTranslations = async () => {
    if (Object.prototype.hasOwnProperty.call(l10nEntries, language)) {
        const localeMessages = await l10nEntries[language]();
        Object.assign(addonMessages, localeMessages);
    }
};
const addonMessagesPromise = getTranslations();

const untilInEditor = () => {
    if (
        !reduxInstance.state.scratchGui.mode.isPlayerOnly ||
        reduxInstance.state.scratchGui.mode.isEmbedded
    ) {
        return;
    }
    return new Promise(resolve => {
        const handler = () => {
            if (!reduxInstance.state.scratchGui.mode.isPlayerOnly) {
                resolve();
                reduxInstance.removeEventListener('statechanged', handler);
            }
        };
        reduxInstance.initialize();
        reduxInstance.addEventListener('statechanged', handler);
    });
};

const getDisplayNoneWhileDisabledClass = id => `addons-display-none-${id}`;

const parseArguments = code => code
    .split(/(?=[^\\]%[nbs])/g)
    .map(i => i.trim())
    .filter(i => i.charAt(0) === '%')
    .map(i => i.substring(0, 2));
const fixDisplayName = displayName => displayName.replace(/([^\s])(%[nbs])/g, (_, before, arg) => `${before} ${arg}`);
const compareArrays = (a, b) => JSON.stringify(a) === JSON.stringify(b);

let _firstAddBlockRan = false;

const contextMenuCallbacks = [];
const CONTEXT_MENU_ORDER = ['editor-devtools', 'block-switching', 'blocks2image', 'swap-local-global'];
let createdAnyBlockContextMenus = false;

const updateClasses = () => {
    const state = reduxInstance.state;
    const isSmallStage = state.scratchGui.stageSize.stageSize === 'small';
    const isFullScreen = state.scratchGui.mode.isFullScreen;
    const isPlayerOnly = state.scratchGui.mode.isPlayerOnly;
    document.body.classList.toggle('sa-small-stage', isSmallStage && !isFullScreen && !isPlayerOnly);
    document.body.classList.toggle('sa-body-editor', !isPlayerOnly || isFullScreen);
};
reduxInstance.addEventListener('statechanged', e => {
    if (
        e.detail.action.type === 'scratch-gui/StageSize/SET_STAGE_SIZE' ||
        e.detail.action.type === 'scratch-gui/mode/SET_FULL_SCREEN' ||
        e.detail.action.type === 'scratch-gui/mode/SET_PLAYER'
    ) {
        updateClasses();
    }
});
updateClasses();

const getInternalKey = element => Object.keys(element).find(key => key.startsWith('__reactInternalInstance$'));

class Tab extends EventTargetShim {
    constructor (id) {
        super();
        this._id = id;
        this._seenElements = new WeakSet();
        // traps is public API
        this.traps = {
            get vm () {
                return reduxInstance.state.scratchGui.vm;
            },
            getBlockly: () => {
                if (AddonHooks.blockly) {
                    return Promise.resolve(AddonHooks.blockly);
                }
                return new Promise(resolve => {
                    AddonHooks.blocklyCallbacks.push(() => resolve(AddonHooks.blockly));
                });
            },
            getWorkspace: () => AddonHooks.blocklyWorkspace,
            getPaper: async () => {
                const modeSelector = await this.waitForElement("[class*='paint-editor_mode-selector']", {
                    reduxCondition: state => (
                        state.scratchGui.editorTab.activeTabIndex === 1 && !state.scratchGui.mode.isPlayerOnly
                    )
                });
                const reactInternalKey = Object.keys(modeSelector)
                    .find(key => key.startsWith('__reactInternalInstance$'));
                const internalState = modeSelector[reactInternalKey].child;
                // .tool or .blob.tool only exists on the selected tool
                let toolState = internalState;
                let tool;
                while (toolState) {
                    const toolInstance = toolState.child.stateNode;
                    if (toolInstance.tool) {
                        tool = toolInstance.tool;
                        break;
                    }
                    if (toolInstance.blob && toolInstance.blob.tool) {
                        tool = toolInstance.blob.tool;
                        break;
                    }
                    toolState = toolState.sibling;
                }
                if (tool) {
                    const paperScope = tool._scope;
                    return paperScope;
                }
                throw new Error('cannot find paper :(');
            },
            getInternalKey
        };
    }

    get redux () {
        return reduxInstance;
    }

    waitForElement (selector, {markAsSeen = false, condition, reduxCondition, reduxEvents} = {}) {
        let externalEventSatisfied = true;
        const evaluateCondition = () => {
            if (!externalEventSatisfied) return false;
            if (condition && !condition()) return false;
            if (reduxCondition && !reduxCondition(reduxInstance.state)) return false;
            return true;
        };

        if (evaluateCondition()) {
            const firstQuery = document.querySelectorAll(selector);
            for (const element of firstQuery) {
                if (this._seenElements.has(element)) continue;
                if (markAsSeen) this._seenElements.add(element);
                return Promise.resolve(element);
            }
        }

        let reduxListener;
        if (reduxEvents) {
            externalEventSatisfied = false;
            reduxListener = ({detail}) => {
                const type = detail.action.type;
                // As addons can't run before DOM exists here, ignore fontsLoaded/SET_FONTS_LOADED
                // Otherwise, as our font loading is very async, we could activate more often than required.
                if (reduxEvents.includes(type) && type !== 'fontsLoaded/SET_FONTS_LOADED') {
                    externalEventSatisfied = true;
                }
            };
            this.redux.initialize();
            this.redux.addEventListener('statechanged', reduxListener);
        }

        return new Promise(resolve => {
            const callback = () => {
                if (!evaluateCondition()) {
                    return;
                }
                const elements = document.querySelectorAll(selector);
                for (const element of elements) {
                    if (this._seenElements.has(element)) continue;
                    resolve(element);
                    removeMutationObserverCallback(callback);
                    if (markAsSeen) this._seenElements.add(element);
                    if (reduxListener) {
                        this.redux.removeEventListener('statechanged', reduxListener);
                    }
                    break;
                }
            };
            addMutationObserverCallback(callback);
        });
    }

    appendToSharedSpace ({space, element, order, scope}) {
        const q = document.querySelector.bind(document);
        const SHARED_SPACES = {
            stageHeader: {
                // Non-fullscreen stage header only
                element: () => q("[class^='stage-header_stage-size-row']"),
                from: () => [],
                until: () => [
                    // Small/big stage buttons (for editor mode)
                    q("[class^='stage-header_stage-size-toggle-group']"),
                    // Full screen icon (for player mode)
                    q("[class^='stage-header_stage-size-row']").lastChild
                ]
            },
            fullscreenStageHeader: {
                // Upstream uses sa-spacer for this one, but we don't need to
                // Fullscreen stage header only
                element: () => q("[class^='stage-header_fullscreen-buttons-row_']"),
                from: () => [],
                until: () => [q("[class^='stage-header_fullscreen-buttons-row_']").lastChild]
            },
            afterGreenFlag: {
                element: () => q("[class^='controls_controls-container']"),
                from: () => [],
                until: () => [q("[class^='stop-all_stop-all']")]
            },
            afterStopButton: {
                element: () => q("[class^='controls_controls-container']"),
                from: () => [q("[class^='stop-all_stop-all']")],
                until: () => []
            },
            afterSoundTab: {
                element: () => q("[class^='react-tabs_react-tabs__tab-list']"),
                from: () => [q("[class^='react-tabs_react-tabs__tab-list']").children[2]],
                // Element used in find-bar addon
                until: () => [q('.sa-find-bar')]
            },
            assetContextMenuAfterExport: {
                element: () => scope,
                from: () => Array.prototype.filter.call(
                    scope.children,
                    c => c.textContent === this.scratchMessage('gui.spriteSelectorItem.contextMenuExport')
                ),
                until: () => Array.prototype.filter.call(
                    scope.children,
                    c => c.textContent === this.scratchMessage('gui.spriteSelectorItem.contextMenuDelete')
                )
            },
            assetContextMenuAfterDelete: {
                element: () => scope,
                from: () => Array.prototype.filter.call(
                    scope.children,
                    c => c.textContent === this.scratchMessage('gui.spriteSelectorItem.contextMenuDelete')
                ),
                until: () => []
            },
            monitor: {
                element: () => scope,
                from: () => {
                    const endOfVanilla = [
                        this.scratchMessage('gui.monitor.contextMenu.large'),
                        this.scratchMessage('gui.monitor.contextMenu.slider'),
                        this.scratchMessage('gui.monitor.contextMenu.sliderRange'),
                        this.scratchMessage('gui.monitor.contextMenu.export')
                    ];
                    const potential = Array.prototype.filter.call(
                        scope.children,
                        c => endOfVanilla.includes(c.textContent)
                    );
                    return [potential[potential.length - 1]];
                },
                until: () => []
            },
            paintEditorZoomControls: {
                element: () => (
                    q('.sa-paintEditorZoomControls-wrapper') ||
                      (() => {
                          const wrapper = Object.assign(document.createElement('div'), {
                              className: 'sa-paintEditorZoomControls-wrapper'
                          });
          
                          wrapper.style.display = 'flex';
                          wrapper.style.flexDirection = 'row-reverse';
                          wrapper.style.height = 'calc(1.95rem + 2px)';
          
                          const zoomControls = q("[class^='paint-editor_zoom-controls']");
          
                          zoomControls.replaceWith(wrapper);
                          wrapper.appendChild(zoomControls);
          
                          return wrapper;
                      })()
                ),
                from: () => [],
                until: () => []
            }
        };

        const spaceInfo = SHARED_SPACES[space];
        const spaceElement = spaceInfo.element();
        if (!spaceElement) return false;
        const from = spaceInfo.from();
        const until = spaceInfo.until();

        element.dataset.saSharedSpaceOrder = order;

        let foundFrom = false;
        if (from.length === 0) foundFrom = true;

        // insertAfter = element whose nextSibling will be the new element
        // -1 means append at beginning of space (prepend)
        // This will stay null if we need to append at the end of space
        let insertAfter = null;

        const children = Array.from(spaceElement.children);
        for (const indexString of children.keys()) {
            const child = children[indexString];
            const i = Number(indexString);

            // Find either element from "from" before doing anything
            if (!foundFrom) {
                if (from.includes(child)) {
                    foundFrom = true;
                    // If this is the last child, insertAfter will stay null
                    // and the element will be appended at the end of space
                }
                continue;
            }

            if (until.includes(child)) {
                // This is the first SA element appended to this space
                // If from = [] then prepend, otherwise append after
                // previous child (likely a "from" element)
                if (i === 0) insertAfter = -1;
                else insertAfter = children[i - 1];
                break;
            }

            if (child.dataset.saSharedSpaceOrder) {
                if (Number(child.dataset.saSharedSpaceOrder) > order) {
                    // We found another SA element with higher order number
                    // If from = [] and this is the first child, prepend.
                    // Otherwise, append before this child.
                    if (i === 0) insertAfter = -1;
                    else insertAfter = children[i - 1];
                    break;
                }
            }
        }

        if (!foundFrom) return false;
        // It doesn't matter if we didn't find an "until"

        if (insertAfter === null) {
            // This might happen with until = []
            spaceElement.appendChild(element);
        } else if (insertAfter === -1) {
            // This might happen with from = []
            spaceElement.prepend(element);
        } else {
            // Works like insertAfter but using insertBefore API.
            // nextSibling cannot be null because insertAfter
            // is always set to children[i-1], so it must exist
            spaceElement.insertBefore(element, insertAfter.nextSibling);
        }
        return true;
    }

    addBlock (procedureCode, {args, displayName, callback, argumentDefaults}) {
        const procCodeArguments = parseArguments(procedureCode);
        if (args.length !== procCodeArguments.length) {
            throw new Error('Procedure code and argument list do not match');
        }

        if (displayName) {
            displayName = fixDisplayName(displayName);
            const displayNameArguments = parseArguments(displayName);
            if (!compareArrays(procCodeArguments, displayNameArguments)) {
                console.warn(`displayName ${displayName} for ${procedureCode} has invalid arguments, ignoring it.`);
                displayName = procedureCode;
            }
        } else {
            displayName = procedureCode;
        }

        const wrappedCallback = (a, util) => callback(a, util.thread);

        const vm = this.traps.vm;
        vm.addAddonBlock({
            procedureCode,
            arguments: args,
            argumentDefaults,
            callback: wrappedCallback,
            // Ignored by VM but used by scratch-blocks traps
            displayName
        });

        if (!_firstAddBlockRan) {
            _firstAddBlockRan = true;

            this.traps.getBlockly().then(ScratchBlocks => {
                const BlockSvg = ScratchBlocks.BlockSvg;
                const oldUpdateColour = BlockSvg.prototype.updateColour;
                BlockSvg.prototype.updateColour = function (...args2) {
                    // procedures_prototype also has a procedure code but we do not want to color them.
                    if (!this.isInsertionMarker() && this.type === 'procedures_call') {
                        const block = this.procCode_ && vm.runtime.getAddonBlock(this.procCode_);
                        if (block) {
                            const theme = reduxInstance.state.scratchGui.theme.theme;
                            const colors = theme.getBlockColors().addons;
                            this.colour_ = colors.primary;
                            this.colourSecondary_ = colors.secondary;
                            this.colourTertiary_ = colors.tertiary;
                            this.colourQuaternary_ = colors.quaternary;

                            // do not show edit button
                            this.customContextMenu = null;
                        }
                    }
                    return oldUpdateColour.call(this, ...args2);
                };
                const originalCreateAllInputs = ScratchBlocks.Blocks.procedures_call.createAllInputs_;
                ScratchBlocks.Blocks.procedures_call.createAllInputs_ = function (...args2) {
                    const block = this.procCode_ && vm.runtime.getAddonBlock(this.procCode_);
                    if (block && block.displayName) {
                        const originalProcCode = this.procCode_;
                        this.procCode_ = block.displayName;
                        const ret = originalCreateAllInputs.call(this, ...args2);
                        this.procCode_ = originalProcCode;
                        return ret;
                    }
                    return originalCreateAllInputs.call(this, ...args2);
                };
                if (vm.editingTarget) {
                    vm.emitWorkspaceUpdate();
                }
            });
        }
    }

    getCustomBlock (procedureCode) {
        const vm = this.traps.vm;
        return vm.getAddonBlock(procedureCode);
    }

    createBlockContextMenu (callback, {workspace = false, blocks = false, flyout = false, comments = false} = {}) {
        contextMenuCallbacks.push({addonId: this._id, callback, workspace, blocks, flyout, comments});
        contextMenuCallbacks.sort((b, a) => (
            CONTEXT_MENU_ORDER.indexOf(b.addonId) - CONTEXT_MENU_ORDER.indexOf(a.addonId)
        ));

        if (createdAnyBlockContextMenus) return;
        createdAnyBlockContextMenus = true;

        this.traps.getBlockly().then(ScratchBlocks => {
            const blockSelection = installBlockSelection(ScratchBlocks);
            installCodeFrames(ScratchBlocks);
            const addonVm = this.traps.vm;
            const oldShow = ScratchBlocks.ContextMenu.show;

            let activeWorkspaceSource = null;
            let activeBlockSource = null;

            // 记录当前触发右键菜单的 Blockly 工作区/积木，避免多积木区场景下
            // 依赖 mainWorkspace.currentGesture_ 误判或丢失上下文。
            const workspaceProto = ScratchBlocks.WorkspaceSvg && ScratchBlocks.WorkspaceSvg.prototype;
            if (workspaceProto && typeof workspaceProto.showContextMenu_ === 'function' &&
                !workspaceProto.showContextMenu_.__skyMenuPatched) {
                const oldWorkspaceShowContextMenu = workspaceProto.showContextMenu_;
                const wrappedWorkspaceShowContextMenu = function (...args) {
                    const previous = activeWorkspaceSource;
                    activeWorkspaceSource = this;
                    try {
                        return oldWorkspaceShowContextMenu.apply(this, args);
                    } finally {
                        activeWorkspaceSource = previous;
                    }
                };
                wrappedWorkspaceShowContextMenu.__skyMenuPatched = true;
                workspaceProto.showContextMenu_ = wrappedWorkspaceShowContextMenu;
            }
            const blockProto = ScratchBlocks.BlockSvg && ScratchBlocks.BlockSvg.prototype;
            if (blockProto && typeof blockProto.showContextMenu_ === 'function' &&
                !blockProto.showContextMenu_.__skyMenuPatched) {
                const oldBlockShowContextMenu = blockProto.showContextMenu_;
                const wrappedBlockShowContextMenu = function (...args) {
                    const previous = activeBlockSource;
                    activeBlockSource = this;
                    try {
                        return oldBlockShowContextMenu.apply(this, args);
                    } finally {
                        activeBlockSource = previous;
                    }
                };
                wrappedBlockShowContextMenu.__skyMenuPatched = true;
                blockProto.showContextMenu_ = wrappedBlockShowContextMenu;
            }

            let activeBlocklySubmenu = null;
            const closeActiveBlocklySubmenu = () => {
                if (!activeBlocklySubmenu) return;
                const {parent, el} = activeBlocklySubmenu;
                activeBlocklySubmenu = null;
                if (parent && parent.classList) parent.classList.remove('sky-blockly-submenu-open');
                if (el && el.parentNode) el.parentNode.removeChild(el);
            };

            const openBlocklySubmenu = (parentNode, submenuItems) => {
                closeActiveBlocklySubmenu();
                const submenu = document.createElement('div');
                submenu.className = 'blocklyContextMenu sky-blockly-context-submenu';
                submenu.setAttribute('role', 'menu');
                for (const sub of submenuItems) {
                    if (!sub) continue;
                    if (sub.separator) {
                        const sep = document.createElement('div');
                        sep.className = 'sa-blockly-menu-separator';
                        submenu.appendChild(sep);
                        continue;
                    }
                    const disabled = sub.enabled === false;
                    const itemEl = document.createElement('div');
                    itemEl.className = `goog-menuitem${disabled ? ' goog-menuitem-disabled' : ''}`;
                    itemEl.setAttribute('role', 'menuitem');
                    if (disabled) itemEl.setAttribute('aria-disabled', 'true');
                    const contentEl = document.createElement('div');
                    contentEl.className = 'goog-menuitem-content';
                    contentEl.textContent = sub.text || '';
                    itemEl.appendChild(contentEl);
                    if (!disabled && typeof sub.callback === 'function') {
                        itemEl.addEventListener('mousedown', evt => {
                            evt.preventDefault();
                            evt.stopPropagation();
                            closeActiveBlocklySubmenu();
                            try {
                                sub.callback();
                            } catch (err) {
                                console.error('Blockly submenu action error: ', err);
                            }
                            try {
                                if (typeof ScratchBlocks.ContextMenu.hide === 'function') {
                                    ScratchBlocks.ContextMenu.hide();
                                }
                            } catch (err) {
                                // ignore
                            }
                            try {
                                if (typeof ScratchBlocks.hideChaff === 'function') {
                                    ScratchBlocks.hideChaff();
                                }
                            } catch (err) {
                                // ignore
                            }
                        });
                        itemEl.addEventListener('click', evt => {
                            evt.preventDefault();
                            evt.stopPropagation();
                        });
                    }
                    submenu.appendChild(itemEl);
                }
                document.body.appendChild(submenu);

                const parentRect = parentNode.getBoundingClientRect();
                const anchorMenu = parentNode.closest('.blocklyContextMenu') || parentNode;
                const menuRect = anchorMenu.getBoundingClientRect();
                const submenuRect = submenu.getBoundingClientRect();
                const gap = 4;
                const margin = 8;
                const isRtl = window.getComputedStyle(anchorMenu).direction === 'rtl';
                const preferredLeft = isRtl ?
                    menuRect.left - gap - submenuRect.width :
                    menuRect.right + gap;
                const alternateLeft = isRtl ?
                    menuRect.right + gap :
                    menuRect.left - gap - submenuRect.width;
                let left = preferredLeft;
                const preferredFits = (
                    left >= margin &&
                    left + submenuRect.width <= window.innerWidth - margin
                );
                const alternateFits = (
                    alternateLeft >= margin &&
                    alternateLeft + submenuRect.width <= window.innerWidth - margin
                );
                if (!preferredFits && alternateFits) left = alternateLeft;
                if (left < margin) left = margin;
                if (left + submenuRect.width > window.innerWidth - margin) {
                    left = Math.max(margin, window.innerWidth - margin - submenuRect.width);
                }
                // 上沿对齐所属菜单项按钮，空间不足时再向视口内收
                let top = parentRect.top;
                if (top + submenuRect.height > window.innerHeight - margin) {
                    top = window.innerHeight - margin - submenuRect.height;
                }
                if (top < margin) top = margin;
                submenu.style.left = `${Math.round(left)}px`;
                submenu.style.top = `${Math.round(top)}px`;
                activeBlocklySubmenu = {parent: parentNode, el: submenu};
                parentNode.classList.add('sky-blockly-submenu-open');
            };

            if (ScratchBlocks.WidgetDiv && typeof ScratchBlocks.WidgetDiv.hide === 'function' &&
                !ScratchBlocks.WidgetDiv.hide.__skySubmenuPatched) {
                const oldWidgetHide = ScratchBlocks.WidgetDiv.hide;
                const wrappedWidgetHide = function (...args) {
                    closeActiveBlocklySubmenu();
                    return oldWidgetHide.apply(this, args);
                };
                wrappedWidgetHide.__skySubmenuPatched = true;
                ScratchBlocks.WidgetDiv.hide = wrappedWidgetHide;
            }

            if (!openBlocklySubmenu.__skyGlobalListenersInstalled) {
                openBlocklySubmenu.__skyGlobalListenersInstalled = true;
                document.addEventListener('mousedown', event => {
                    if (!activeBlocklySubmenu || !activeBlocklySubmenu.el) return;
                    const target = event.target;
                    if (activeBlocklySubmenu.el.contains(target)) return;
                    if (activeBlocklySubmenu.parent && activeBlocklySubmenu.parent.contains(target)) return;
                    closeActiveBlocklySubmenu();
                }, true);
                document.addEventListener('keydown', event => {
                    if (event.key === 'Escape') closeActiveBlocklySubmenu();
                }, true);
                window.addEventListener('resize', closeActiveBlocklySubmenu);
                window.addEventListener('blur', closeActiveBlocklySubmenu);
            }

            const getBlockDeleteCount = block => {
                try {
                    let count = block.getDescendants(false, true).length;
                    const next = block.getNextBlock && block.getNextBlock();
                    if (next) count -= next.getDescendants(false, true).length;
                    return Math.max(0, count);
                } catch (err) {
                    return null;
                }
            };

            const getWorkspaceBlockCount = workspace => {
                if (!workspace) return null;
                try {
                    const topBlocks = workspace.getTopBlocks(true);
                    if (ScratchBlocks.WorkspaceSvg &&
                        typeof ScratchBlocks.WorkspaceSvg.buildDeleteList_ === 'function') {
                        const deleteList = ScratchBlocks.WorkspaceSvg.buildDeleteList_(topBlocks);
                        let count = 0;
                        for (const block of deleteList) {
                            if (block && !block.isShadow()) count++;
                        }
                        return count;
                    }
                    let count = 0;
                    for (const top of topBlocks) {
                        for (const block of top.getDescendants(false, true)) {
                            if (block && !block.isShadow()) count++;
                        }
                    }
                    return count;
                } catch (err) {
                    return null;
                }
            };

            const findNativeBlockMenuParts = (originalItems, block) => {
                const Msg = ScratchBlocks.Msg || {};
                const deleteCount = getBlockDeleteCount(block);
                const expectedDeleteText = deleteCount === null ? null : (
                    deleteCount === 1 ? Msg.DELETE_BLOCK :
                        (typeof Msg.DELETE_X_BLOCKS === 'string' ?
                            Msg.DELETE_X_BLOCKS.replace('%1', String(deleteCount)) : null)
                );
                const deletePrefix = typeof Msg.DELETE_X_BLOCKS === 'string' ?
                    Msg.DELETE_X_BLOCKS.split('%1')[0] : null;
                let duplicate = null;
                let comment = null;
                let deleteItem = null;
                const extras = [];
                for (const item of originalItems) {
                    if (!item) continue;
                    const text = item.text;
                    if (!duplicate && Msg.DUPLICATE && text === Msg.DUPLICATE) {
                        duplicate = item;
                        continue;
                    }
                    if (!comment && (text === Msg.ADD_COMMENT || text === Msg.REMOVE_COMMENT)) {
                        comment = item;
                        continue;
                    }
                    if (!deleteItem && (
                        text === Msg.DELETE_BLOCK ||
                        (expectedDeleteText && text === expectedDeleteText) ||
                        (deletePrefix && typeof text === 'string' &&
                            text.startsWith(deletePrefix) && /\d/.test(text))
                    )) {
                        deleteItem = item;
                        continue;
                    }
                    extras.push(item);
                }
                if (!deleteItem) return null;
                return {duplicate, comment, deleteItem, extras};
            };

            const findNativeWorkspaceMenuParts = originalItems => {
                const Msg = ScratchBlocks.Msg || {};
                if (!originalItems || originalItems.length < 2) return null;
                const undo = originalItems[0];
                const redo = originalItems[1];
                if (!undo || !redo || undo.text !== Msg.UNDO || redo.text !== Msg.REDO) return null;
                const deleteAll = originalItems[originalItems.length - 1];
                if (!deleteAll) return null;
                let comment = null;
                const remaining = [];
                for (let i = 2; i < originalItems.length - 1; i++) {
                    const item = originalItems[i];
                    if (!comment && item && item.text === Msg.ADD_COMMENT) {
                        comment = item;
                        continue;
                    }
                    if (item) remaining.push(item);
                }
                const cleanup = remaining.find(item => item && typeof item.text === 'string' && (
                    item.text === Msg.CLEAN_UP ||
                    item.text === '整理积木+' ||
                    item.text === '整理积木'
                )) || remaining[0] || null;
                const extras = remaining.filter(item => item !== cleanup);
                return {undo, redo, cleanup, comment, deleteAll, extras};
            };

            const COMMENT_EXTENSION_ID = 'lmscomments';
            const COMMENT_BLOCK_LABELS = {
                commentHat: '帽子注释积木',
                commentCommand: '普通注释积木',
                commentC: 'C 型注释积木',
                commentReporter: '报告注释积木',
                commentBoolean: '布尔注释积木'
            };

            const getCommentBlockDefinitions = () => {
                const runtime = addonVm && addonVm.runtime;
                if (!runtime || !Array.isArray(runtime._blockInfo)) return [];
                const categoryInfo = runtime._blockInfo.find(info => info && info.id === COMMENT_EXTENSION_ID);
                if (!categoryInfo || !Array.isArray(categoryInfo.blocks)) return [];
                const definitions = [];
                for (const block of categoryInfo.blocks) {
                    const blockInfo = block && block.info;
                    const opcode = blockInfo && blockInfo.opcode;
                    if (!opcode || typeof block.xml !== 'string') continue;
                    definitions.push({
                        opcode,
                        xml: block.xml,
                        text: COMMENT_BLOCK_LABELS[opcode] || opcode
                    });
                }
                return definitions;
            };

            const menuClientToWorkspace = (workspace, menuEvent) => {
                if (!workspace || !menuEvent ||
                    typeof menuEvent.clientX !== 'number' || typeof menuEvent.clientY !== 'number') {
                    return null;
                }
                const canvas = typeof workspace.getCanvas === 'function' ? workspace.getCanvas() : null;
                const svg = typeof workspace.getParentSvg === 'function' ?
                    workspace.getParentSvg() : (canvas && canvas.ownerSVGElement);
                if (canvas && svg && typeof canvas.getScreenCTM === 'function' &&
                    typeof svg.createSVGPoint === 'function') {
                    try {
                        const ctm = canvas.getScreenCTM();
                        if (ctm && typeof ctm.inverse === 'function') {
                            const point = svg.createSVGPoint();
                            point.x = menuEvent.clientX;
                            point.y = menuEvent.clientY;
                            const transformed = point.matrixTransform(ctm.inverse());
                            if (Number.isFinite(transformed.x) && Number.isFinite(transformed.y)) {
                                return {x: transformed.x, y: transformed.y};
                            }
                        }
                    } catch (err) {
                        // fall through to rect-based conversion
                    }
                }
                if (!svg || typeof svg.getBoundingClientRect !== 'function') return null;
                const rect = svg.getBoundingClientRect();
                const scale = workspace.scale || 1;
                return {
                    x: ((menuEvent.clientX - rect.left) / scale) + (workspace.scrollX || 0),
                    y: ((menuEvent.clientY - rect.top) / scale) + (workspace.scrollY || 0)
                };
            };

            const insertCommentBlock = (opcode, anchorBlock, workspace, menuEvent) => {
                if (!workspace || workspace.isDisposed) return;
                const definition = getCommentBlockDefinitions().find(item => item.opcode === opcode);
                if (!definition) return;
                const xml = ScratchBlocks.Xml.textToDom(definition.xml);
                const createdBlock = ScratchBlocks.Xml.domToBlock(xml, workspace);
                if (!createdBlock) return;
                const current = createdBlock.getRelativeToSurfaceXY();
                const anchor = anchorBlock && anchorBlock.workspace === workspace && !anchorBlock.isInFlyout ?
                    anchorBlock : null;
                let targetX = current.x;
                let targetY = current.y;
                if (anchor) {
                    const anchorXY = anchor.getRelativeToSurfaceXY();
                    const anchorSize = typeof anchor.getHeightWidth === 'function' ?
                        anchor.getHeightWidth() : {width: anchor.width || 100, height: anchor.height || 40};
                    const ownSize = typeof createdBlock.getHeightWidth === 'function' ?
                        createdBlock.getHeightWidth() : {width: createdBlock.width || 100};
                    const gap = 20;
                    targetX = workspace.RTL ?
                        anchorXY.x - ownSize.width - gap :
                        anchorXY.x + anchorSize.width + gap;
                    targetY = anchorXY.y;
                } else {
                    const point = menuClientToWorkspace(workspace, menuEvent);
                    if (point) {
                        targetX = point.x;
                        targetY = point.y;
                    }
                }
                const dx = targetX - current.x;
                const dy = targetY - current.y;
                if (dx || dy) createdBlock.moveBy(dx, dy);
                try {
                    workspace.resizeContents();
                } catch (err) {
                    // ignore
                }
            };

            const createInsertCommentItem = (block, workspace, menuEvent) => {
                const definitions = getCommentBlockDefinitions();
                const targetWorkspace = workspace || (block && block.workspace) || null;
                const submenu = definitions.length ?
                    definitions.map(definition => ({
                        text: definition.text,
                        enabled: true,
                        separator: false,
                        callback: () => insertCommentBlock(
                            definition.opcode,
                            block || null,
                            targetWorkspace,
                            menuEvent
                        )
                    })) :
                    [{text: '注释积木扩展未加载', enabled: false, separator: false}];
                return {
                    text: '插入注释块',
                    enabled: false,
                    separator: false,
                    _skySubmenu: submenu
                };
            };

            const createUnifiedExportSubmenu = (exportSvg, exportPng, copySvg, copyPng) => {
                const entries = [
                    exportSvg ? {...exportSvg, text: '导出为 SVG', separator: false} : null,
                    exportPng ? {...exportPng, text: '导出为 PNG', separator: false} : null,
                    copySvg ? {...copySvg, text: '复制为 SVG', separator: false} : null,
                    copyPng ? {...copyPng, text: '复制为 PNG', separator: false} : null
                ].filter(Boolean);
                if (!entries.length) return null;
                return {
                    text: '导出',
                    enabled: false,
                    separator: false,
                    _skySubmenu: entries
                };
            };

            const createBlockCopyAsItems = block => [
                {
                    text: '复制为 SVG',
                    enabled: true,
                    separator: false,
                    _skyMenuId: 'copy-block-svg',
                    callback: () => {
                        Promise.resolve(blockSelection.copyBlockAs(block, false)).catch(error => {
                            console.error('Failed to copy block as SVG:', error);
                        });
                    }
                },
                {
                    text: '复制为 PNG',
                    enabled: true,
                    separator: false,
                    _skyMenuId: 'copy-block-png',
                    callback: () => {
                        Promise.resolve(blockSelection.copyBlockAs(block, true)).catch(error => {
                            console.error('Failed to copy block as PNG:', error);
                        });
                    }
                }
            ];

            const createWorkspaceCopyAsItems = workspace => {
                let hasBlocks = false;
                try {
                    hasBlocks = Boolean(workspace && typeof workspace.getTopBlocks === 'function' &&
                        (workspace.getTopBlocks(false) || []).length);
                } catch (err) {
                    hasBlocks = false;
                }
                return [
                    {
                        text: '复制为 SVG',
                        enabled: hasBlocks,
                        separator: false,
                        _skyMenuId: 'copy-all-svg',
                        callback: () => {
                            Promise.resolve(blockSelection.copyWorkspaceAs(workspace, false)).catch(error => {
                                console.error('Failed to copy workspace as SVG:', error);
                            });
                        }
                    },
                    {
                        text: '复制为 PNG',
                        enabled: hasBlocks,
                        separator: false,
                        _skyMenuId: 'copy-all-png',
                        callback: () => {
                            Promise.resolve(blockSelection.copyWorkspaceAs(workspace, true)).catch(error => {
                                console.error('Failed to copy workspace as PNG:', error);
                            });
                        }
                    }
                ];
            };

            const appendMenuSection = (target, section) => {
                const filtered = section
                    .filter(Boolean)
                    .map(item => ({...item, separator: false}));
                if (!filtered.length) return;
                if (target.length) filtered[0].separator = true;
                target.push(...filtered);
            };

            const createSaveToBackpackItem = block => ({
                text: '存入背包',
                enabled: true,
                separator: false,
                _skyMenuId: 'save-to-backpack',
                callback: () => {
                    Promise.resolve(saveBlocksToBackpack({
                        ScratchBlocks,
                        vm: addonVm,
                        block,
                        selection: blockSelection
                    })).then(items => {
                        if (!items || !items.length) return;
                        if (blockSelection && typeof blockSelection.showToast === 'function') {
                            blockSelection.showToast(
                                items.length > 1 ? `已将 ${items.length} 个内容存入背包` : '已存入背包'
                            );
                        }
                    }).catch(error => {
                        console.error('Failed to save blocks to backpack:', error);
                        if (blockSelection && typeof blockSelection.showToast === 'function') {
                            blockSelection.showToast('存入背包失败');
                        }
                    });
                }
            });

            const normalizeBlockContextMenu = (items, block, originalItems, menuEvent) => {
                const roles = findNativeBlockMenuParts(originalItems, block);
                if (!roles) return null;
                const selectionActive = blockSelection.isActiveOnWorkspace(block.workspace);

                const byId = Object.create(null);
                const convertItems = [];
                const extraItems = [];
                for (const item of items) {
                    if (!item) continue;
                    const menuId = item._skyMenuId;
                    if (menuId) {
                        if (menuId === 'convert-block') {
                            convertItems.push(item);
                        } else {
                            byId[menuId] = item;
                        }
                    } else if (roles.extras.includes(item) || !originalItems.includes(item)) {
                        extraItems.push(item);
                    }
                }

                const blockCopyItems = createBlockCopyAsItems(block);
                const Msg = ScratchBlocks.Msg || {};
                const nativeCommentItem = roles.comment && !(
                    selectionActive && roles.comment.text !== Msg.REMOVE_COMMENT
                ) ? {...roles.comment, _skyMenuId: 'native-comment'} : null;
                const normalized = [];
                // R141：积木菜单按「编辑」「注释与选择」「导出」三组排列。
                appendMenuSection(normalized, [
                    roles.duplicate ? {...roles.duplicate, text: '复制并粘贴', _skyMenuId: 'native-duplicate'} : null,
                    byId['copy-block'],
                    byId['copy-stack'],
                    byId['cut-block'],
                    roles.deleteItem ? {...roles.deleteItem, _skyMenuId: 'native-delete'} : null
                ]);
                appendMenuSection(normalized, [
                    nativeCommentItem,
                    selectionActive ? null : createInsertCommentItem(block, block.workspace, menuEvent),
                    createSaveToBackpackItem(block),
                    byId['make-space'],
                    blockSelection.createSelectItem(block),
                    blockSelection.createFrameFromSelectionItem(block)
                ]);
                appendMenuSection(normalized, [...convertItems, ...extraItems]);
                appendMenuSection(normalized, [
                    byId['swap-variable'],
                    byId['convert-variable-scope']
                ]);
                // R58：所有导出与复制为合并进唯一「导出」二级菜单，并固定在右键菜单最后。
                appendMenuSection(normalized, [
                    createUnifiedExportSubmenu(
                        byId['export-block-svg'],
                        byId['export-block-png'],
                        blockCopyItems[0],
                        blockCopyItems[1]
                    )
                ]);
                blockSelection.decorateBlockMenu(normalized, block);
                return normalized;
            };

            const normalizeWorkspaceContextMenu = (items, workspace, originalItems, menuEvent) => {
                const roles = findNativeWorkspaceMenuParts(originalItems);
                if (!roles) return null;

                const byId = Object.create(null);
                const workspaceExtras = [];
                for (const item of items) {
                    if (!item) continue;
                    if (item._skyMenuId) {
                        byId[item._skyMenuId] = item;
                    } else if (roles.extras.includes(item) || !originalItems.includes(item)) {
                        workspaceExtras.push(item);
                    }
                }

                let deleteCount = getWorkspaceBlockCount(workspace);
                if (deleteCount === null) {
                    const match = String(roles.deleteAll.text || '').match(/\d+/);
                    if (match) deleteCount = Number(match[0]);
                    else deleteCount = roles.deleteAll.enabled ? 1 : 0;
                }
                const deleteAllItem = {
                    ...roles.deleteAll,
                    text: `删除全部 ${deleteCount} 个积木`,
                    separator: false
                };
                const nativeCleanup = roles.cleanup;
                const cleanupItem = nativeCleanup ? {
                    ...nativeCleanup,
                    text: '整理积木',
                    separator: false,
                    callback: () => {
                        const codeFrames = ScratchBlocks.__skyCodeFrames;
                        if (codeFrames && typeof codeFrames.cleanUpWorkspace === 'function') {
                            codeFrames.cleanUpWorkspace(workspace);
                            return;
                        }
                        if (typeof nativeCleanup.callback === 'function') {
                            nativeCleanup.callback.call(nativeCleanup.scope, nativeCleanup.callbackArg);
                        } else if (workspace && typeof workspace.cleanUp === 'function') {
                            workspace.cleanUp(true);
                        }
                    }
                } : null;
                const commentItem = roles.comment ? {...roles.comment, separator: false} : null;

                const createCodeFrameItem = {
                    text: '创建代码框',
                    enabled: true,
                    separator: false,
                    callback: () => {
                        const manager = ScratchBlocks.__skyCodeFrames;
                        if (manager && typeof manager.createFromMenu === 'function') {
                            manager.createFromMenu(workspace);
                        }
                    }
                };

                const workspaceCopyItems = createWorkspaceCopyAsItems(workspace);
                const normalized = [];
                appendMenuSection(normalized, [
                    roles.undo,
                    roles.redo,
                    byId['paste']
                ]);
                appendMenuSection(normalized, [
                    cleanupItem,
                    createCodeFrameItem,
                    commentItem,
                    createInsertCommentItem(null, workspace, menuEvent),
                    deleteAllItem,
                    ...workspaceExtras
                ]);
                // R58：所有导出与复制为合并进唯一「导出」二级菜单，并固定在右键菜单最后。
                appendMenuSection(normalized, [
                    createUnifiedExportSubmenu(
                        byId['export-all-svg'],
                        byId['export-all-png'],
                        workspaceCopyItems[0],
                        workspaceCopyItems[1]
                    )
                ]);
                return normalized;
            };

            ScratchBlocks.ContextMenu.show = function (event, items, rtl, options) {
                const skipInjections = Boolean(options && options.skipInjections);
                const sourceBlock = activeBlockSource;
                const sourceWorkspace = activeWorkspaceSource;
                const initialGesture = (
                    (sourceBlock && sourceBlock.workspace && sourceBlock.workspace.currentGesture_) ||
                    (sourceWorkspace && sourceWorkspace.currentGesture_) ||
                    (ScratchBlocks.mainWorkspace && ScratchBlocks.mainWorkspace.currentGesture_) ||
                    null
                );
                const callbackBlock = sourceBlock || (
                    sourceWorkspace ? null : ((initialGesture && initialGesture.targetBlock_) || null)
                );
                const isFlyout = Boolean(
                    (initialGesture && initialGesture.flyout_) ||
                    (callbackBlock && callbackBlock.isInFlyout)
                );
                const isBubble = Boolean(initialGesture && initialGesture.startBubble_);
                const originalItems = items.slice();

                // eslint-disable-next-line no-shadow
                if (!skipInjections) for (const {callback, workspace, blocks, flyout, comments} of contextMenuCallbacks) {
                    const injectMenu =
                        // Workspace
                        (workspace && !callbackBlock && !isFlyout && !isBubble) ||
                        // Block in workspace
                        (blocks && callbackBlock && !isFlyout) ||
                        // Block in flyout
                        (flyout && isFlyout) ||
                        // Comments
                        (comments && isBubble);
                    if (injectMenu) {
                        try {
                            items = callback(items, callbackBlock);
                        } catch (e) {
                            console.error('Error while calling context menu callback: ', e);
                        }
                    }
                }

                let normalizedItems = null;
                if (!skipInjections) {
                    if (callbackBlock && !isFlyout && !isBubble && !callbackBlock.isInFlyout) {
                        normalizedItems = normalizeBlockContextMenu(items, callbackBlock, originalItems, event);
                    } else if (!callbackBlock && sourceWorkspace && !isFlyout && !isBubble) {
                        normalizedItems = normalizeWorkspaceContextMenu(items, sourceWorkspace, originalItems, event);
                    }
                    if (normalizedItems) items = normalizedItems;
                }

                closeActiveBlocklySubmenu();
                oldShow.call(this, event, items, rtl);

                const widgetDiv = ScratchBlocks.WidgetDiv.DIV;
                const blocklyContextMenu =
                    widgetDiv.querySelector('.goog-menu') || widgetDiv.firstChild;
                if (!blocklyContextMenu) return;

                // 分割线是独立、可选的视觉分隔元素：单独插入 1px 分隔节点，
                // 菜单项本身保持原样显示（separator: true 只是「在这一项上方画线」的标记），
                // 不再把边框挂到菜单项上，分割线也不随菜单项悬停一起高亮。
                // 先清掉可能残留的分隔节点，避免重复渲染时叠加。
                blocklyContextMenu
                    .querySelectorAll(':scope > .sa-blockly-menu-separator')
                    .forEach(node => node.remove());

                // 只取真正的菜单项节点（忽略装饰/容器节点），保证与 items 一一对应
                const menuChildren = Array.from(blocklyContextMenu.children).filter(node => (
                    node.classList.contains('goog-menuitem') ||
                    node.classList.contains('goog-menuseparator') ||
                    node.getAttribute('role') === 'menuitem'
                ));
                if (menuChildren.length !== items.length) return;
                const itemNodes = menuChildren.slice();

                // 倒序遍历：插入新节点不会影响尚未处理的索引。
                for (let i = items.length - 1; i > 0; i--) {
                    if (!items[i] || !items[i].separator) continue;
                    const itemElt = itemNodes[i];
                    if (!itemElt || !itemElt.parentNode) continue;
                    // 真命令项保持可见；只有无文案的纯占位项才移出可视流
                    const hasText = typeof items[i].text === 'string' && items[i].text.trim() !== '';
                    itemElt.classList.remove('sa-blockly-menu-item-border');
                    itemElt.style.borderTop = '0';
                    itemElt.style.boxShadow = 'none';
                    if (!hasText) itemElt.style.display = 'none';

                    const dividerElt = document.createElement('div');
                    dividerElt.className = 'sa-blockly-menu-separator';
                    dividerElt.setAttribute('role', 'separator');
                    // 上下留白与左右内缩统一取自 sky-ctx-menu-unified.css 的令牌
                    dividerElt.style.cssText = [
                        'display:block',
                        'flex:0 0 auto',
                        'width:auto',
                        'height:1px',
                        'min-height:1px',
                        'max-height:1px',
                        'margin:var(--sky-ctx2-divgap, 5px) 0',
                        'padding:0 var(--sky-ctx2-inset, 8px)',
                        'box-sizing:border-box',
                        'border:0',
                        'border-radius:0',
                        'background-color:var(--sky-ctx2-line, var(--ui-black-transparent, rgba(0, 0, 0, 0.15)))',
                        'background-image:none',
                        'background-clip:content-box',
                        'box-shadow:none',
                        'outline:0',
                        'font-size:0',
                        'line-height:0',
                        'pointer-events:none'
                    ].join(';');
                    itemElt.parentNode.insertBefore(dividerElt, itemElt);
                }

                // 为带二级菜单的顶层菜单项恢复可交互样式并绑定悬停/点击打开子菜单
                for (let i = 0; i < items.length; i++) {
                    const item = items[i];
                    const itemElt = itemNodes[i];
                    if (!item || !itemElt || !item._skySubmenu || !item._skySubmenu.length) continue;
                    itemElt.classList.remove('goog-menuitem-disabled');
                    itemElt.classList.add('sky-blockly-submenu-parent');
                    itemElt.removeAttribute('aria-disabled');
                    itemElt.setAttribute('aria-haspopup', 'true');
                    const submenuItems = item._skySubmenu;
                    let hoverTimer = null;
                    const openSubmenu = () => {
                        if (hoverTimer) {
                            clearTimeout(hoverTimer);
                            hoverTimer = null;
                        }
                        openBlocklySubmenu(itemElt, submenuItems);
                    };
                    itemElt.addEventListener('mouseenter', () => {
                        if (hoverTimer) clearTimeout(hoverTimer);
                        hoverTimer = setTimeout(openSubmenu, 50);
                    });
                    itemElt.addEventListener('mouseleave', () => {
                        if (hoverTimer) {
                            clearTimeout(hoverTimer);
                            hoverTimer = null;
                        }
                    });
                    itemElt.addEventListener('click', evt => {
                        evt.preventDefault();
                        evt.stopPropagation();
                        openSubmenu();
                    });
                }

                for (let i = 0; i < items.length; i++) {
                    const item = items[i];
                    const itemElt = itemNodes[i];
                    if (!item || !itemElt) continue;
                    if (item._skyDanger) {
                        itemElt.classList.add('sky-blockly-menu-danger');
                    }
                    if (typeof item._skyCustomRender === 'function') {
                        try {
                            item._skyCustomRender(itemElt, item);
                        } catch (err) {
                            console.error('Blockly custom menu item render error: ', err);
                        }
                    }
                }

                blocklyContextMenu.addEventListener('mouseover', evt => {
                    if (!activeBlocklySubmenu) return;
                    const itemElt = evt.target && evt.target.closest ?
                        evt.target.closest('.goog-menuitem') : null;
                    if (!itemElt) return;
                    if (itemElt === activeBlocklySubmenu.parent ||
                        itemElt.classList.contains('sky-blockly-submenu-parent')) return;
                    closeActiveBlocklySubmenu();
                });

                // 后处理会插入分割线、色块等改变菜单实际高度；旧 show 已按修改前尺寸
                // 给 WidgetDiv 写死 height，这里按真实内容高度重新同步并避让视口边缘。
                try {
                    const widgetDiv = ScratchBlocks.WidgetDiv && ScratchBlocks.WidgetDiv.DIV;
                    if (widgetDiv && widgetDiv.style.display !== 'none') {
                        widgetDiv.style.height = 'auto';
                        const naturalRect = blocklyContextMenu.getBoundingClientRect();
                        const menuWidth = Math.ceil(blocklyContextMenu.scrollWidth || naturalRect.width || 0);
                        const menuHeight = Math.ceil(blocklyContextMenu.scrollHeight || naturalRect.height || 0);
                        if (menuWidth > 0 && menuHeight > 0) {
                            const viewportW = window.innerWidth || document.documentElement.clientWidth || 0;
                            const viewportH = window.innerHeight || document.documentElement.clientHeight || 0;
                            const margin = 8;
                            const eventX = (event && typeof event.clientX === 'number') ?
                                event.clientX : naturalRect.left;
                            const eventY = (event && typeof event.clientY === 'number') ?
                                event.clientY : naturalRect.top;
                            let left = rtl ? eventX - menuWidth : eventX;
                            if (left + menuWidth > viewportW - margin) left = viewportW - margin - menuWidth;
                            if (left < margin) left = margin;
                            let top = eventY;
                            if (top + menuHeight > viewportH - margin) top = eventY - menuHeight;
                            if (top + menuHeight > viewportH - margin) {
                                top = viewportH - margin - menuHeight;
                            }
                            if (top < margin) top = margin;
                            widgetDiv.style.left = `${Math.round(left)}px`;
                            widgetDiv.style.top = `${Math.round(top)}px`;
                            widgetDiv.style.height = `${menuHeight}px`;
                        }
                    }
                } catch (err) {
                    // ignore layout sync failure; native menu remains usable
                }
            };
        });
    }

    createEditorContextMenu (callback, options) {
        addContextMenu(this, callback, options);
    }

    copyImage (dataURL) {
        if (!navigator.clipboard.write) {
            return Promise.reject(new Error('Clipboard API not supported'));
        }
        const items = [
            // eslint-disable-next-line no-undef
            new ClipboardItem({
                'image/png': dataURLToBlob(dataURL)
            })
        ];
        return navigator.clipboard.write(items);
    }

    scratchMessage (id) {
        return reduxInstance.state.locales.messages[id];
    }

    scratchClassReady () {
        // they are always ready
        return Promise.resolve();
    }

    scratchClass (...args) {
        const scratchClasses = getScratchClassNames();
        const classes = [];
        for (const arg of args) {
            if (typeof arg === 'string') {
                for (const scratchClass of scratchClasses) {
                    if (scratchClass.startsWith(`${arg}_`) && scratchClass.length === arg.length + 6) {
                        classes.push(scratchClass);
                        break;
                    }
                }
            }
        }
        const options = args[args.length - 1];
        if (typeof options === 'object') {
            const others = Array.isArray(options.others) ? options.others : [options.others];
            for (const className of others) {
                classes.push(className);
            }
        }
        return classes.join(' ');
    }

    get editorMode () {
        return getEditorMode();
    }

    displayNoneWhileDisabled (el, options) {
        el.classList.add(getDisplayNoneWhileDisabledClass(this._id));

        if (options && options.display) {
            el.style.display = options.display;
        }
    }

    get direction () {
        return this.redux.state.locales.isRtl ? 'rtl' : 'ltr';
    }

    createModal (title, {isOpen = false} = {}) {
        return modal.createEditorModal(this, title, {isOpen});
    }

    confirm (...args) {
        const options = args[2] || {};
        // 仅文件夹插件显式请求时接管：文件夹弹窗必须使用编辑器统一窗口体系
        // （ThemedWindow），而不是 addons/modal.js 的 Scratch/TurboWarp DOM。
        if (options.skyDialog && typeof window !== 'undefined' && window.__skyFolderDialog) {
            return window.__skyFolderDialog.confirm({
                title: args[0],
                message: args[1],
                confirmText: options.confirmText,
                cancelText: options.cancelText
            });
        }
        return modal.confirm(this, ...args);
    }

    prompt (...args) {
        const options = args[3] || {};
        if (options.skyDialog && typeof window !== 'undefined' && window.__skyFolderDialog) {
            return window.__skyFolderDialog.prompt({
                title: args[0],
                message: args[1],
                defaultValue: args[2],
                confirmText: options.confirmText,
                cancelText: options.cancelText
            });
        }
        return modal.prompt(this, ...args);
    }

    recolorable () {
        // this is some pretty awful code that makes a *lot* of assumptions about how addons work

        const image = document.createElement('img');

        let svg = '';
        const updateRealSrc = () => {
            const newSrc = svg.replace(/#855cd6/gi, window.Recolor.primary);
            const nativeSrcSetter = Object.getOwnPropertyDescriptor(window.HTMLImageElement.prototype, 'src').set;
            nativeSrcSetter.call(image, `data:image/svg+xml;,${encodeURIComponent(newSrc)}`);
        };

        Object.defineProperty(image, 'src', {
            get: () => {
                // return the 'original' source, roughly
                if (!svg) return '';
                return `data:image/svg+xml;,${encodeURIComponent(svg)}`;
            },
            set: newSrc => {
                // we assume it is a base64-encoded data: URI that is supported by atob()
                const base64 = newSrc.split(';base64,')[1];
                svg = atob(base64);
                updateRealSrc();
            }
        });

        // this leaks memory if an addon creates these disposably
        AddonHooks.recolorCallbacks.push(updateRealSrc);

        return image;
    }
}

class Settings extends EventTargetShim {
    constructor (addonId, manifest) {
        super();
        this._addonId = addonId;
        this._manifest = manifest;
    }

    get (id) {
        return SettingsStore.getAddonSetting(this._addonId, id);
    }
}

class Self extends EventTargetShim {
    constructor (id, getResource) {
        super();
        this.id = id;
        this.disabled = false;
        this.getResource = getResource;
    }
}

class AddonRunner {
    constructor (id) {
        AddonRunner.instances.push(this);
        const manifest = addons[id];

        this.id = id;
        this.manifest = manifest;
        this.messageCache = {};
        this.loading = true;

        /**
         * @type {Record<string, unknown>}
         */
        this.resources = null;

        this.publicAPI = {
            global,
            console,
            addon: {
                tab: new Tab(id),
                settings: new Settings(id, manifest),
                self: new Self(id, this.getResource.bind(this))
            },
            msg: this.msg.bind(this),
            safeMsg: this.safeMsg.bind(this)
        };
    }

    _msg (key, vars, handler) {
        const namespacedKey = key.startsWith('/') ? key.substring(1) : `${this.id}/${key}`;
        if (this.messageCache[namespacedKey]) {
            return this.messageCache[namespacedKey].format(vars);
        }
        let translation = addonMessages[namespacedKey];
        if (!translation) {
            return namespacedKey;
        }
        if (handler) {
            translation = handler(translation);
        }
        const messageFormat = new IntlMessageFormat(translation, language);
        this.messageCache[namespacedKey] = messageFormat;
        return messageFormat.format(vars);
    }

    msg (key, vars) {
        return this._msg(key, vars, null);
    }

    safeMsg (key, vars) {
        return this._msg(key, vars, escapeHTML);
    }

    getResource (path) {
        const withoutSlash = path.substring(1);
        const url = this.resources[withoutSlash];
        if (typeof url !== 'string') {
            throw new Error(`Unknown asset: ${path}`);
        }
        return url;
    }

    updateAllStyles () {
        conditionalStyles.updateAll();
        this.updateCssVariables();
    }

    updateCssVariables () {
        const addonId = kebabCaseToCamelCase(this.id);

        if (this.manifest.settings) {
            for (const setting of this.manifest.settings) {
                const settingId = setting.id;
                const cssProperty = `--${addonId}-${kebabCaseToCamelCase(settingId)}`;
                const value = this.publicAPI.addon.settings.get(settingId);
                document.documentElement.style.setProperty(cssProperty, value);
            }
        }

        if (this.manifest.customCssVariables) {
            for (const variable of this.manifest.customCssVariables) {
                const name = variable.name;
                const cssProperty = `--${addonId}-${name}`;
                const value = variable.value;
                const evaluated = this.evaluateCustomCssVariable(value);
                document.documentElement.style.setProperty(cssProperty, evaluated);
            }
        }
    }

    evaluateCustomCssVariable (variable) {
        if (typeof variable !== 'object' || variable === null) {
            return variable;
        }
        switch (variable.type) {
        case 'alphaBlend': {
            const opaqueSource = this.evaluateCustomCssVariable(variable.opaqueSource);
            const transparentSource = this.evaluateCustomCssVariable(variable.transparentSource);
            return textColorHelpers.alphaBlend(opaqueSource, transparentSource);
        }
        case 'alphaThreshold': {
            const source = this.evaluateCustomCssVariable(variable.source);
            const alpha = textColorHelpers.parseHex(source).a;
            const threshold = this.evaluateCustomCssVariable(variable.threshold) || 0.5;
            if (alpha >= threshold) {
                return this.evaluateCustomCssVariable(variable.opaque);
            }
            return this.evaluateCustomCssVariable(variable.transparent);
        }
        case 'brighten': {
            const source = this.evaluateCustomCssVariable(variable.source);
            return textColorHelpers.brighten(source, variable);
        }
        case 'makeHsv': {
            const h = this.evaluateCustomCssVariable(variable.h);
            const s = this.evaluateCustomCssVariable(variable.s);
            const v = this.evaluateCustomCssVariable(variable.v);
            return textColorHelpers.makeHsv(h, s, v);
        }
        case 'map': {
            return variable.options[this.evaluateCustomCssVariable(variable.source)];
        }
        case 'multiply': {
            const hex = this.evaluateCustomCssVariable(variable.source);
            return textColorHelpers.multiply(hex, variable);
        }
        case 'recolorFilter': {
            const source = this.evaluateCustomCssVariable(variable.source);
            return textColorHelpers.recolorFilter(source);
        }
        case 'settingValue': {
            return this.publicAPI.addon.settings.get(variable.settingId);
        }
        case 'ternary': {
            const condition = this.evaluateCustomCssVariable(variable.source);
            return this.evaluateCustomCssVariable(condition ? variable.true : variable.false);
        }
        case 'textColor': {
            const hex = this.evaluateCustomCssVariable(variable.source);
            const black = this.evaluateCustomCssVariable(variable.black);
            const white = this.evaluateCustomCssVariable(variable.white);
            const threshold = this.evaluateCustomCssVariable(variable.threshold);
            return textColorHelpers.textColor(hex, black, white, threshold);
        }
        }
        console.warn(`Unknown customCssVariable`, variable);
        return '#000000';
    }

    settingsChanged () {
        this.updateAllStyles();
        this.publicAPI.addon.settings.dispatchEvent(new CustomEvent('change'));
    }

    dynamicEnable () {
        if (this.loading) {
            return;
        }

        // This order is important. We need to update styles before calling the addon's dynamic
        // toggle event. We also need to update `disabled` before we can update styles because
        // the ConditionalStyle callbacks are implemented using the API.
        this.publicAPI.addon.self.disabled = false;
        this.updateAllStyles();
        this.publicAPI.addon.self.dispatchEvent(new CustomEvent('reenabled'));
    }

    dynamicDisable () {
        if (this.loading) {
            return;
        }

        // See comment in dynamicEnable().
        this.publicAPI.addon.self.disabled = true;
        this.updateAllStyles();
        this.publicAPI.addon.self.dispatchEvent(new CustomEvent('disabled'));
    }

    async run () {
        if (this.manifest.editorOnly) {
            await untilInEditor();
        }

        const mod = await addonEntries[this.id]();
        this.resources = mod.resources;

        if (!this.manifest.noTranslations) {
            await addonMessagesPromise;
        }

        // Multiply by big number because the first userstyle is + 0, second is + 1, third is + 2, etc.
        // This number just has to be larger than the maximum number of userstyles in a single addon.
        const baseStylePrecedence = getPrecedence(this.id) * 100;

        if (this.manifest.userstyles) {
            for (let i = 0; i < this.manifest.userstyles.length; i++) {
                const userstyle = this.manifest.userstyles[i];
                const userstylePrecedence = baseStylePrecedence + i;
                const userstyleCondition = () => (
                    !this.publicAPI.addon.self.disabled &&
                    SettingsStore.evaluateCondition(this.id, userstyle.if)
                );

                for (const [moduleId, cssText] of this.resources[userstyle.url]) {
                    const sheet = conditionalStyles.create(moduleId, cssText);
                    sheet.addDependent(this.id, userstylePrecedence, userstyleCondition);
                }
            }

        }

        const disabledCSS = `.${getDisplayNoneWhileDisabledClass(this.id)}{display:none !important;}`;
        const disabledStylesheet = conditionalStyles.create(`_disabled/${this.id}`, disabledCSS);
        disabledStylesheet.addDependent(this.id, baseStylePrecedence, () => this.publicAPI.addon.self.disabled);

        this.updateCssVariables();

        if (this.manifest.userscripts) {
            for (const userscript of this.manifest.userscripts) {
                if (!SettingsStore.evaluateCondition(userscript.if)) {
                    continue;
                }
                const fn = this.resources[userscript.url];
                fn(this.publicAPI);
            }
        }

        this.loading = false;
    }
}
AddonRunner.instances = [];

const reportAddonLoadFailure = (addonId, error) => {
    const manifest = addons[addonId];
    const addonName = (manifest && manifest.name) || addonId;
    // 扩展是可选能力：加载失败不能让整个编辑器进入崩溃页。
    // 保留错误日志，便于在控制台和崩溃日志里定位，但吞掉 Promise 拒绝。
    // eslint-disable-next-line no-console
    console.error(`[SKYEditor] 扩展「${addonName}」加载失败，已跳过：`, error);
};

const runAddon = addonId => {
    const runner = new AddonRunner(addonId);
    runner.run().catch(error => {
        runner.loading = false;
        const index = AddonRunner.instances.indexOf(runner);
        if (index !== -1) {
            AddonRunner.instances.splice(index, 1);
        }
        reportAddonLoadFailure(addonId, error);
    });
};

SettingsStore.addEventListener('addon-changed', e => {
    const addonId = e.detail.addonId;
    const runner = AddonRunner.instances.find(i => i.id === addonId);
    if (runner) {
        runner.settingsChanged();
    }
    if (e.detail.dynamicEnable) {
        if (runner) {
            runner.dynamicEnable();
        } else {
            runAddon(addonId);
        }
    } else if (e.detail.dynamicDisable) {
        if (runner) {
            runner.dynamicDisable();
        }
    }
});

SettingsStore.addEventListener('setting-changed', e => {
    const addonId = e.detail.addonId;
    const runner = AddonRunner.instances.find(i => i.id === addonId);
    if (runner) {
        runner.settingsChanged();
    }
    if (e.detail.settingId === 'enabled') {
        if (e.detail.value) {
            if (runner) {
                runner.dynamicEnable();
            } else {
                runAddon(addonId);
            }
        } else if (!e.detail.reloadRequired) {
            if (runner) {
                runner.dynamicDisable();
            }
        }
    }
});

for (const id of Object.keys(addons)) {
    if (!SettingsStore.getAddonEnabled(id)) {
        continue;
    }
    runAddon(id);
}
