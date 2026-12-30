import ReactDOM from 'react-dom';
import {setAppElement} from 'react-modal';
import {installCrashDiagnostics} from '../lib/crash-diagnostics.js';

// 在 React 挂载前就开始监听全局错误。这样首屏卸载、异步任务、
// 事件回调和 Promise 拒绝都能进入统一崩溃页，而不是只写 console。
installCrashDiagnostics();

const appTarget = document.getElementById('app');

// Remove everything from the target to fix macOS Safari "Save Page As",
while (appTarget.firstChild) {
    appTarget.removeChild(appTarget.firstChild);
}

setAppElement(appTarget);

const render = children => {
    try {
        ReactDOM.render(children, appTarget);
    } finally {
        // 即使首屏渲染抛错，也必须结束启动屏；否则 99999 层的 splash
        // 会一直盖住 ErrorBoundary 已经渲染出的崩溃页，看起来像卡在转圈。
        if (window.SplashEnd) {
            window.SplashEnd();
        }
    }
};

export default render;
