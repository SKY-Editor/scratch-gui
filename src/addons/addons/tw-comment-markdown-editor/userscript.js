import React from "react";
import ReactDOM from "react-dom";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

export default async function ({ addon, console }) {
  // 等待 Blockly 就绪
  try {
    await addon.tab.traps.getBlockly();
  } catch (e) {
    console.warn("Markdown comment editor: Blockly not ready", e);
  }

  const COMMENT_SELECTOR = ".blocklyBubbleCanvas > g";
  const EDITOR_FOREIGN_SELECTOR = ".scratchCommentForeignObject";
  const TEXTAREA_SELECTOR = ".scratchCommentTextarea";
  const TOGGLE_FOREIGN_CLASS = "tw-md-toggle-foreign";
  const TOGGLE_CONTAINER_CLASS = "tw-md-toggle-container";
  const TOGGLE_BUTTON_CLASS = "tw-md-toggle-button";
  const PREVIEW_CLASS = "tw-md-preview-container";
  const ACTIVE_CLASS = "tw-md-preview-active";

  // 与 scratch-blocks 中 ScratchBubble 的常量保持一致
  const TOP_BAR_HEIGHT = 32;
  const BORDER_WIDTH = 1;
  const TOP_BAR_CENTER_Y = BORDER_WIDTH + (TOP_BAR_HEIGHT / 2);
  const TOP_BAR_ICON_SIZE = 32;
  const TOGGLE_FOREIGN_WIDTH = 56;
  const TOGGLE_FOREIGN_HEIGHT = 24;
  const TOGGLE_ICON_GAP = 4;

  const MODE_EDIT = "edit";
  const MODE_PREVIEW = "preview";
  const LABEL_EDIT = "编辑";
  const LABEL_PREVIEW = "预览";
  const TITLE_TO_PREVIEW = "切换到预览模式 (Ctrl+M)";
  const TITLE_TO_EDIT = "切换到编辑模式 (Ctrl+M)";

  const states = new Map();
  let lastActiveState = null;
  let bodyObserver = null;
  let sweepTimer = null;
  let started = false;

  // 兼容 Astra 的逐行换行：段落内的单个换行也渲染为 <br>
  const remarkLineBreaks = () => (tree) => {
    const transform = (node) => {
      if (!node || !Array.isArray(node.children)) return;
      const next = [];
      for (const child of node.children) {
        if (child && child.type === "text" && typeof child.value === "string" && child.value.includes("\n")) {
          const lines = child.value.split("\n");
          lines.forEach((line, index) => {
            if (index > 0) next.push({ type: "break" });
            if (line) next.push({ type: "text", value: line });
          });
        } else {
          transform(child);
          next.push(child);
        }
      }
      node.children = next;
    };
    transform(tree);
  };

  const SAFE_LINK_PROTOCOLS = ["http:", "https:", "mailto:", "tel:"];
  const sanitizeUri = (uri, allowDataImage) => {
    const url = String(uri || "").trim();
    if (!url) return "";
    // 相对地址与锚点直接放行；带协议的地址只允许白名单
    if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) {
      return url;
    }
    try {
      const parsed = new URL(url, window.location.href);
      if (SAFE_LINK_PROTOCOLS.includes(parsed.protocol)) {
        return url;
      }
      if (allowDataImage && parsed.protocol === "data:" && /^data:image\//i.test(url.replace(/\s+/g, ""))) {
        return url;
      }
    } catch (e) {
      return "";
    }
    return "";
  };

  const MARKDOWN_COMPONENTS = {
    a: ({ node, href, children, ...props }) => {
      if (!href) {
        return React.createElement("span", { className: "tw-md-link-disabled" }, children);
      }
      return React.createElement(
        "a",
        { ...props, href, target: "_blank", rel: "noopener noreferrer" },
        children
      );
    },
    img: ({ node, src, alt, ...props }) => {
      if (!src) {
        return React.createElement("span", { className: "tw-md-image-fallback" }, alt || "");
      }
      return React.createElement("img", { ...props, src, alt: alt || "" });
    }
  };

  const MARKDOWN_PLUGINS = [remarkGfm, remarkLineBreaks];

  const renderMarkdown = (container, text) => {
    ReactDOM.render(
      React.createElement(
        ReactMarkdown,
        {
          remarkPlugins: MARKDOWN_PLUGINS,
          skipHtml: true,
          transformLinkUri: (uri) => sanitizeUri(uri, false),
          transformImageUri: (uri) => sanitizeUri(uri, true),
          components: MARKDOWN_COMPONENTS
        },
        text
      ),
      container
    );
  };

  const isRtlComment = (commentEl) => Boolean(commentEl.closest && commentEl.closest(".blocklyRtl, [dir='rtl']"));

  const processCommentElement = (commentEl) => {
    if (addon.self.disabled) return;
    if (states.has(commentEl) || !commentEl.isConnected) return;

    const textarea = commentEl.querySelector(TEXTAREA_SELECTOR) || commentEl.querySelector("textarea");
    const editorFo = commentEl.querySelector(EDITOR_FOREIGN_SELECTOR);
    if (!textarea || !editorFo) return;

    const body = textarea.parentElement;
    if (!body) return;

    // 顶栏按钮：放在注释顶栏右侧删除图标的左边（RTL 时放到左侧删除图标右边）
    const toggleFo = document.createElementNS("http://www.w3.org/2000/svg", "foreignObject");
    toggleFo.setAttribute("class", TOGGLE_FOREIGN_CLASS);
    toggleFo.setAttribute("width", String(TOGGLE_FOREIGN_WIDTH));
    toggleFo.setAttribute("height", String(TOGGLE_FOREIGN_HEIGHT));

    const toggleContainer = document.createElement("div");
    toggleContainer.className = TOGGLE_CONTAINER_CLASS;

    const toggleButton = document.createElement("button");
    toggleButton.type = "button";
    toggleButton.className = TOGGLE_BUTTON_CLASS;
    toggleButton.dataset.mode = MODE_EDIT;
    toggleButton.textContent = LABEL_EDIT;
    toggleButton.title = TITLE_TO_PREVIEW;
    toggleButton.setAttribute("aria-label", "切换 Markdown 预览 (Ctrl+M)");

    toggleContainer.appendChild(toggleButton);
    toggleFo.appendChild(toggleContainer);
    commentEl.appendChild(toggleFo);

    // 预览容器放在注释内容区（与 textarea 同级）
    const previewContainer = document.createElement("div");
    previewContainer.className = PREVIEW_CLASS;
    previewContainer.style.display = "none";
    body.appendChild(previewContainer);

    const state = {
      el: commentEl,
      editorFo,
      textarea,
      body,
      toggleFo,
      toggleContainer,
      toggleButton,
      preview: previewContainer,
      mode: MODE_EDIT,
      hasRendered: false,
      syncObserver: null,
      textareaObserver: null,
      cleanup: null,
      toggle: null
    };

    const syncPosition = () => {
      const editorX = parseFloat(editorFo.getAttribute("x")) || BORDER_WIDTH;
      const editorWidth = parseFloat(editorFo.getAttribute("width")) || 0;
      let x;
      if (isRtlComment(commentEl)) {
        // RTL 下删除图标在左侧，按钮紧跟其后
        x = editorX + TOP_BAR_ICON_SIZE + TOGGLE_ICON_GAP;
      } else {
        // LTR 下删除图标在右侧，按钮贴在删除图标左侧
        x = editorX + editorWidth - TOP_BAR_ICON_SIZE - TOGGLE_ICON_GAP - TOGGLE_FOREIGN_WIDTH;
        const minX = editorX + TOP_BAR_ICON_SIZE + TOGGLE_ICON_GAP;
        if (x < minX) x = minX;
      }
      const y = TOP_BAR_CENTER_Y - (TOGGLE_FOREIGN_HEIGHT / 2);
      toggleFo.setAttribute("x", String(Math.round(x)));
      toggleFo.setAttribute("y", String(Math.round(y)));
    };

    const syncVisibility = () => {
      if (editorFo.getAttribute("display") === "none") {
        toggleFo.setAttribute("display", "none");
      } else {
        toggleFo.removeAttribute("display");
      }
    };

    const syncPreviewSize = () => {
      const width = parseFloat(textarea.style.width);
      const height = parseFloat(textarea.style.height);
      if (width > 0 && height > 0) {
        previewContainer.style.width = `${width}px`;
        previewContainer.style.height = `${height}px`;
        return;
      }
      const foWidth = parseFloat(editorFo.getAttribute("width")) || 0;
      const foHeight = parseFloat(editorFo.getAttribute("height")) || 0;
      if (foWidth > 0 && foHeight > 0) {
        previewContainer.style.width = `${Math.max(0, foWidth - 24)}px`;
        previewContainer.style.height = `${Math.max(0, foHeight - 24)}px`;
      }
    };

    const applyMode = (mode) => {
      const previewMode = mode === MODE_PREVIEW;
      state.mode = mode;
      toggleButton.dataset.mode = mode;
      toggleButton.textContent = previewMode ? LABEL_PREVIEW : LABEL_EDIT;
      toggleButton.title = previewMode ? TITLE_TO_EDIT : TITLE_TO_PREVIEW;
      commentEl.classList.toggle(ACTIVE_CLASS, previewMode);

      if (previewMode) {
        textarea.style.display = "none";
        previewContainer.style.display = "block";
        syncPreviewSize();
        renderMarkdown(previewContainer, textarea.value);
        state.hasRendered = true;
      } else {
        previewContainer.style.display = "none";
        textarea.style.display = "";
        syncPreviewSize();
      }
    };

    const toggleMode = () => {
      if (state.mode === MODE_EDIT) {
        // 进入预览前先把当前输入同步给 Blockly（其 change 监听只在值变化时生效）
        textarea.dispatchEvent(new Event("change"));
        applyMode(MODE_PREVIEW);
      } else {
        applyMode(MODE_EDIT);
        textarea.focus();
      }
      lastActiveState = state;
    };

    state.toggle = toggleMode;

    // 阻止按钮/预览区的指针事件冒泡到 Blockly（避免误触发拖动或缩放画布）
    const stopPropagation = (e) => e.stopPropagation();
    for (const type of ["mousedown", "pointerdown", "touchstart", "dblclick", "wheel"]) {
      toggleContainer.addEventListener(type, stopPropagation);
      previewContainer.addEventListener(type, stopPropagation);
    }

    toggleButton.addEventListener("click", (e) => {
      e.stopPropagation();
      e.preventDefault();
      lastActiveState = state;
      toggleMode();
    });

    toggleButton.addEventListener("focus", () => {
      lastActiveState = state;
    });

    textarea.addEventListener("focusin", () => {
      lastActiveState = state;
    });

    previewContainer.addEventListener("mousedown", () => {
      lastActiveState = state;
    });

    textarea.addEventListener("input", () => {
      if (state.mode === MODE_PREVIEW) {
        renderMarkdown(previewContainer, textarea.value);
        state.hasRendered = true;
      }
    });

    // 气泡尺寸变化或最小化时同步按钮位置/显示状态与预览尺寸
    state.syncObserver = new MutationObserver(() => {
      syncPosition();
      syncVisibility();
      syncPreviewSize();
    });
    state.syncObserver.observe(editorFo, {
      attributes: true,
      attributeFilter: ["width", "height", "x", "display"]
    });

    state.textareaObserver = new MutationObserver(() => {
      syncPreviewSize();
    });
    state.textareaObserver.observe(textarea, {
      attributes: true,
      attributeFilter: ["style"]
    });

    state.cleanup = () => {
      if (state.syncObserver) {
        state.syncObserver.disconnect();
        state.syncObserver = null;
      }
      if (state.textareaObserver) {
        state.textareaObserver.disconnect();
        state.textareaObserver = null;
      }
      if (state.hasRendered) {
        try {
          ReactDOM.unmountComponentAtNode(previewContainer);
        } catch (e) {
          // 忽略卸载异常
        }
        state.hasRendered = false;
      }
      previewContainer.remove();
      toggleFo.remove();
      textarea.style.display = "";
      commentEl.classList.remove(ACTIVE_CLASS);
      if (lastActiveState === state) {
        lastActiveState = null;
      }
    };

    syncPosition();
    syncVisibility();
    syncPreviewSize();

    states.set(commentEl, state);
  };

  const sweep = () => {
    if (addon.self.disabled) return;
    document.querySelectorAll(COMMENT_SELECTOR).forEach((commentEl) => {
      processCommentElement(commentEl);
    });
    for (const [commentEl, state] of Array.from(states.entries())) {
      if (!commentEl.isConnected) {
        states.delete(commentEl);
        state.cleanup();
      }
    }
  };

  const onKeyDown = (event) => {
    if (addon.self.disabled) return;
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
    if (typeof event.key !== "string" || event.key.toLowerCase() !== "m") return;

    let state = null;
    const active = document.activeElement;
    if (active && typeof active.closest === "function") {
      const host = active.closest(COMMENT_SELECTOR);
      if (host && states.has(host)) {
        state = states.get(host);
      }
    }
    if (
      !state &&
      lastActiveState &&
      lastActiveState.el.isConnected &&
      lastActiveState.mode === MODE_PREVIEW &&
      lastActiveState.editorFo.getAttribute("display") !== "none"
    ) {
      state = lastActiveState;
    }
    if (!state) return;

    event.preventDefault();
    event.stopPropagation();
    state.toggle();
  };

  const start = () => {
    if (started || addon.self.disabled) return;
    started = true;

    document.addEventListener("keydown", onKeyDown, true);

    bodyObserver = new MutationObserver((mutations) => {
      if (addon.self.disabled) return;
      let shouldProcess = false;
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (node.nodeType !== Node.ELEMENT_NODE) continue;
          if (node.matches && node.matches(COMMENT_SELECTOR)) {
            shouldProcess = true;
            break;
          }
          if (node.querySelector && node.querySelector(COMMENT_SELECTOR)) {
            shouldProcess = true;
            break;
          }
        }
        if (shouldProcess) break;
      }
      if (shouldProcess) {
        sweep();
      }
    });
    bodyObserver.observe(document.body, { childList: true, subtree: true });

    sweepTimer = setInterval(sweep, 1500);
    sweep();
    setTimeout(sweep, 600);
  };

  const stop = () => {
    if (!started) return;
    started = false;
    document.removeEventListener("keydown", onKeyDown, true);
    if (bodyObserver) {
      bodyObserver.disconnect();
      bodyObserver = null;
    }
    if (sweepTimer) {
      clearInterval(sweepTimer);
      sweepTimer = null;
    }
    for (const [, state] of Array.from(states.entries())) {
      state.cleanup();
    }
    states.clear();
    lastActiveState = null;
    // 兜底清理残留节点
    document.querySelectorAll(`.${TOGGLE_FOREIGN_CLASS}, .${PREVIEW_CLASS}`).forEach((node) => node.remove());
  };

  addon.self.addEventListener("disabled", stop);
  const handleEnable = () => {
    setTimeout(() => {
      if (!addon.self.disabled) start();
    }, 100);
  };
  addon.self.addEventListener("reenabled", handleEnable);
  addon.self.addEventListener("enabled", handleEnable);

  start();
}