import PropTypes from 'prop-types';
import React, {useCallback, useMemo, useState} from 'react';
import {createPortal} from 'react-dom';
import qrcode from 'qrcode-generator';

import downloadBlob from '../../lib/download-blob.js';
import {
    buildCrashReport,
    getCrashDiagnostic,
    getErrorCodeInfo
} from '../../lib/crash-diagnostics.js';
import styles from './crash-message.css';
import {t as skyT} from '../../Theme/sky-editor/lib/i18n.js';

const HELP_URL = 'https://github.com/sky-studio-io';
const QR_QUIET_ZONE = 4;

const getVm = () => {
    if (typeof window === 'undefined') return null;
    return window.vm;
};

const createQrPath = value => {
    const qr = qrcode(0, 'M');
    qr.addData(value);
    qr.make();
    const count = qr.getModuleCount();
    let path = '';
    for (let row = 0; row < count; row++) {
        for (let column = 0; column < count; column++) {
            if (qr.isDark(row, column)) {
                path += `M${column + QR_QUIET_ZONE} ${row + QR_QUIET_ZONE}h1v1h-1z`;
            }
        }
    }
    return {
        count: count + (QR_QUIET_ZONE * 2),
        path
    };
};

const getTimestampForFilename = () => {
    const timestamp = new Date().toISOString();
    return timestamp.replace(/[:.]/g, '-');
};

const CrashMessage = props => {
    const [status, setStatus] = useState('');
    const diagnostic = useMemo(() => (
        props.diagnostic || getCrashDiagnostic({
            code: props.code,
            error: props.error,
            action: props.action
        })
    ), [props.action, props.code, props.diagnostic, props.error]);
    const terminationCode = diagnostic.code;
    const qr = useMemo(() => createQrPath(HELP_URL), []);
    const errorDetail = useMemo(() => {
        let raw = '';
        if (props.error && typeof props.error === 'object') {
            raw = props.error.message ?
                `${props.error.name || 'Error'}: ${props.error.message}` :
                (props.errorMessage || String(props.error));
        } else {
            raw = typeof props.error === 'string' ? props.error : (props.errorMessage || '');
        }
        const text = String(raw || '').trim();
        return text.length > 360 ? `${text.slice(0, 360)}…` : text;
    }, [props.error, props.errorMessage]);
    const errorStack = props.error && typeof props.error === 'object' && props.error.stack ?
        String(props.error.stack) : '';

    const buildReport = useCallback(() => buildCrashReport({
        diagnostic,
        error: props.error,
        errorInfo: props.errorInfo,
        action: props.action,
        errorMessage: props.errorMessage
    }), [diagnostic, props.action, props.error, props.errorInfo, props.errorMessage]);

    const handleDownloadLog = useCallback(() => {
        try {
            const blob = new Blob([buildReport()], {type: 'text/plain;charset=utf-8'});
            const filename = `SKYEditor-crash-${terminationCode}-${getTimestampForFilename()}.log`;
            downloadBlob(filename, blob);
            setStatus(skyT("报错日志已下载：{p0}", {p0: filename}));
        } catch (error) {
            setStatus(skyT("下载失败：{p0}", {p0: error && error.message ? error.message : skyT("未知错误")}));
        }
    }, [buildReport, terminationCode]);

    const handleExportProject = useCallback(() => {
        const vm = getVm();
        const saveProject = props.onSaveProject ||
            (vm && typeof vm.saveProjectSb3 === 'function' ? () => vm.saveProjectSb3() : null);
        if (!saveProject) {
            setStatus(skyT("当前没有可导出的项目。"));
            return;
        }
        setStatus(skyT("正在导出未保存文件…"));
        Promise.resolve(saveProject()).then(blob => {
            if (blob) {
                downloadBlob(skyT("SKYEditor-未保存项目-{p0}.sb3", {p0: getTimestampForFilename()}), blob);
                setStatus(skyT("未保存文件已导出。"));
            } else {
                setStatus(skyT("项目导出已开始。"));
            }
        })
            .catch(error => {
                setStatus(skyT("导出失败：{p0}", {p0: error && error.message ? error.message : skyT("未知错误")}));
            });
    }, [props.onSaveProject]);

    const crashMessage = (
        <div className={styles.crashWrapper}>
            <main className={styles.content}>
                <h1 className={styles.title}>
                    {skyT("编辑器崩溃了")}
                </h1>
                <p className={styles.subtitle}>
                    {skyT("我们只收集错误日志，然后你可以尝试")}
                    <button
                        className={styles.inlineButton}
                        onClick={props.onReload}
                        type="button"
                    >
                        {skyT("重启")}
                    </button>
                </p>
                <div className={styles.errorMeta}>
                    <span className={styles.errorCode}>
                        {skyT("错误代码：{p0}", {p0: diagnostic.code})}
                    </span>
                    <span className={styles.errorCategory}>
                        {`${diagnostic.category} · ${diagnostic.title}`}
                    </span>
                </div>
                <p className={styles.errorReason}>{diagnostic.summary}</p>
                {errorDetail && (
                    <p className={styles.errorDetail}>
                        <span className={styles.errorDetailLabel}>{skyT("错误详情：")}</span>
                        {errorDetail}
                    </p>
                )}
                <div className={styles.statusRow}>
                    <span className={styles.progress}>
                        {'100%'}
                    </span>
                    <span className={styles.complete}>
                        {skyT("完成")}
                    </span>
                    <button
                        className={styles.linkButton}
                        onClick={handleDownloadLog}
                        type="button"
                    >
                        {skyT("点击此处下载报错日志")}
                    </button>
                    <button
                        className={styles.linkButton}
                        onClick={handleExportProject}
                        type="button"
                    >
                        {skyT("点击此处导出未保存文件")}
                    </button>
                </div>
                <div className={styles.helpRow}>
                    <a
                        aria-label={skyT("打开 SKY Studio 反馈页面")}
                        className={styles.qrLink}
                        href={HELP_URL}
                        rel="noopener noreferrer"
                        target="_blank"
                    >
                        <svg
                            aria-hidden="true"
                            className={styles.qrSvg}
                            shapeRendering="crispEdges"
                            viewBox={`0 0 ${qr.count} ${qr.count}`}
                        >
                            <rect
                                fill="#ffffff"
                                height={qr.count}
                                width={qr.count}
                                x={0}
                                y={0}
                            />
                            <path
                                d={qr.path}
                                fill="#111111"
                            />
                        </svg>
                    </a>
                    <div className={styles.helpText}>
                        <p>{skyT("如果需要反馈问题或需求帮助请访问")}</p>
                        <p>
                            <a
                                className={styles.helpLink}
                                href={HELP_URL}
                                rel="noopener noreferrer"
                                target="_blank"
                            >
                                {HELP_URL}
                            </a>
                        </p>
                        <p>{skyT("如果你希望寻求帮助，请提供日志和以下内容：")}</p>
                        <details className={styles.codeDetails}>
                            <summary>{skyT("终止代码：{p0}", {p0: terminationCode})}</summary>
                            <div className={styles.codeBody}>
                                <p className={styles.codeHeading}>
                                    {`${diagnostic.code} · ${diagnostic.title}`}
                                </p>
                                <p>{diagnostic.summary}</p>
                                <p className={styles.codeLabel}>{skyT("可能原因")}</p>
                                <ul>
                                    {diagnostic.causes.map(cause => (
                                        <li key={cause}>{cause}</li>
                                    ))}
                                </ul>
                                <p className={styles.codeLabel}>{skyT("建议检查")}</p>
                                <ul>
                                    {diagnostic.checks.map(check => (
                                        <li key={check}>{check}</li>
                                    ))}
                                </ul>
                                {(diagnostic.related || []).length > 0 && (
                                    <React.Fragment>
                                        <p className={styles.codeLabel}>{skyT("相关错误代码")}</p>
                                        <ul>
                                            {diagnostic.related.map(code => {
                                                const info = getErrorCodeInfo(code);
                                                return (
                                                    <li key={code}>
                                                        {info ? `${info.code} · ${info.title}` : code}
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                    </React.Fragment>
                                )}
                                <p className={styles.codeMeta}>
                                    {skyT("错误标识：{p0}", {p0: diagnostic.fingerprint})}
                                    {diagnostic.repeatCount > 1 ?
                                        skyT("；同类错误本次会话已出现 {p0} 次", {p0: diagnostic.repeatCount}) : ''}
                                </p>
                                {errorStack && (
                                    <React.Fragment>
                                        <p className={styles.codeLabel}>{skyT("错误堆栈")}</p>
                                        <pre className={styles.stackBody}>{errorStack}</pre>
                                    </React.Fragment>
                                )}
                            </div>
                        </details>
                    </div>
                </div>
                {status && (
                    <p
                        aria-live="polite"
                        className={styles.statusMessage}
                    >
                        {status}
                    </p>
                )}
            </main>
        </div>
    );

    // 崩溃页必须脱离当前组件树：加载中的 Loader / 转圈页、窗口的
    // overflow 和层叠上下文都可能把局部崩溃页盖住。portal 到 body
    // 后，无论错误发生在编辑器、积木加载还是项目加载阶段，看到的
    // 都是同一张项目级全屏蓝屏。
    if (typeof document === 'undefined' || !document.body) return crashMessage;
    return createPortal(crashMessage, document.body);
};

CrashMessage.propTypes = {
    action: PropTypes.string,
    code: PropTypes.string,
    diagnostic: PropTypes.shape({
        category: PropTypes.string,
        title: PropTypes.string,
        severity: PropTypes.string,
        summary: PropTypes.string,
        causes: PropTypes.arrayOf(PropTypes.string),
        checks: PropTypes.arrayOf(PropTypes.string),
        code: PropTypes.string,
        fingerprint: PropTypes.string
    }),
    error: PropTypes.object,
    errorInfo: PropTypes.object,
    errorMessage: PropTypes.string,
    onReload: PropTypes.func.isRequired,
    onSaveProject: PropTypes.func
};

export default CrashMessage;
