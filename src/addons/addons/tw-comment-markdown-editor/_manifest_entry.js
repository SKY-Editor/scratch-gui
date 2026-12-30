/**
 * @license
 * Comment Markdown Editor addon
 * Compatible with AstraEditor's tw-comment-markdown-editor addon.
 */

const manifest = {
  "editorOnly": true,
  "noTranslations": true,
  "name": "注释 Markdown 编辑器",
  "description": "为 Scratch 注释（积木注释与画布注释）添加 Markdown 编辑与预览功能，支持标题、粗体、斜体、删除线、引用、代码块、行内代码、链接、图片、列表等语法。点击注释右上角按钮或按 Ctrl+M 可在编辑与预览模式间切换，兼容 AstraEditor 的 Markdown 注释写法。",
  "tags": [],
  "credits": [
    {
      "name": "NeuronPulse",
      "link": "https://github.com/NeuronPulse/tw-comment-markdown-editor/"
    },
    {
      "name": "AstraEditor",
      "link": "https://github.com/AstraEditor/AstraEditor"
    },
    {
      "name": "SKYEditor"
    }
  ],
  "userstyles": [
    {
      "url": "userstyle.css"
    }
  ],
  "userscripts": [
    {
      "url": "userscript.js"
    }
  ],
  "dynamicDisable": true,
  "enabledByDefault": false
};

export default manifest;