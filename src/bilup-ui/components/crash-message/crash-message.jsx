// SKYEditor 崩溃页已统一到主编辑器实现。
// 这里保留原路径，避免 Bilup 主题的 ErrorBoundary / lazy scratch-blocks
// 仍然命中旧版自带页面；两套主题共享同一份日志、项目导出与反馈 UI。
export {default} from '../../../components/crash-message/crash-message.jsx';
