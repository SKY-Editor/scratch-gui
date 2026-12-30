import React from 'react';
import PropTypes from 'prop-types';
import CrashMessageComponent from '../components/crash-message/crash-message.jsx';
import log from '../lib/log.js';
import {
    getCrashDiagnostic,
    installCrashDiagnostics,
    recordCrashBreadcrumb,
    registerCrashHandler
} from '../lib/crash-diagnostics.js';

class ErrorBoundary extends React.Component {
    constructor (props) {
        super(props);
        this.state = {
            error: null,
            errorInfo: null,
            diagnostic: null
        };
        this.handleReload = this.handleReload.bind(this);
        this.handleExternalCrash = this.handleExternalCrash.bind(this);
    }

    componentDidMount () {
        installCrashDiagnostics();
        this.unregisterCrashHandler = registerCrashHandler(this.handleExternalCrash);
    }

    /**
     * Handle an error caught by this ErrorBoundary component.
     * @param {Error} error - the error that was caught.
     * @param {React.ErrorInfo} errorInfo - the React error info associated with the error.
     */
    componentDidCatch (error, errorInfo) {
        // Error object may be undefined (IE?)
        error = error || {
            stack: 'Unknown stack',
            message: 'Unknown error'
        };
        errorInfo = errorInfo || {
            componentStack: 'Unknown component stack'
        };

        // only remember the first error: later errors might just be side effects of that first one
        if (!this.state.error) {
            const diagnostic = getCrashDiagnostic({
                error,
                action: this.props.action,
                source: 'react',
                details: {
                    componentStack: errorInfo.componentStack
                }
            });
            // store error & errorInfo for debugging
            this.setState({
                error,
                errorInfo,
                diagnostic
            });
            recordCrashBreadcrumb('crash', `${diagnostic.code} ${error.message}`);
        }

        // report every error in the console
        log.error([
            `Unhandled Error with action='${this.props.action}': ${error.stack}`,
            `Component stack: ${errorInfo.componentStack}`
        ].join('\n'));
    }

    componentWillUnmount () {
        if (this.unregisterCrashHandler) {
            this.unregisterCrashHandler();
            this.unregisterCrashHandler = null;
        }
    }

    handleExternalCrash (detail) {
        if (this.state.error) return;

        const message = (detail && detail.message) || '编辑器被手动终止';
        const error = new Error(message);
        error.name = (detail && detail.name) || 'SKYEditorManualTermination';
        if (detail && detail.stack) {
            error.stack = detail.stack;
        }

        const diagnostic = getCrashDiagnostic({
            code: (detail && detail.code) || 'SKY-MANUAL-0001',
            error,
            action: (detail && detail.action) || this.props.action,
            source: (detail && detail.source) || 'manual',
            details: detail
        });
        const errorInfo = {
            componentStack: (detail && detail.componentStack) ||
                `由 ${(detail && detail.source) || '终端'} 主动触发崩溃页`
        };

        this.setState({
            error,
            errorInfo,
            diagnostic
        });
        recordCrashBreadcrumb('crash', `${diagnostic.code} ${message}`);
        log.error([
            `Crash triggered externally with code='${diagnostic.code}': ${message}`,
            `Source: ${(detail && detail.source) || 'manual'}`
        ].join('\n'));
    }

    handleBack () {
        window.history.back();
    }

    handleReload () {
        window.location.replace(window.location.origin + window.location.pathname);
    }

    formatErrorMessage () {
        let message = '';

        if (this.state.error) {
            message += `${this.state.error}`;
        } else {
            message += 'Unknown error';
        }

        if (this.state.errorInfo) {
            const firstCoupleLines = this.state
                .errorInfo
                .componentStack
                .trim()
                .split('\n')
                .slice(0, 2)
                .map(i => i.trim());
            message += `\nComponent stack: ${firstCoupleLines.join(' ')} ...`;
        }

        return message;
    }

    render () {
        if (this.state.error) {
            return (
                <CrashMessageComponent
                    action={this.props.action}
                    diagnostic={this.state.diagnostic}
                    error={this.state.error}
                    errorInfo={this.state.errorInfo}
                    errorMessage={this.formatErrorMessage()}
                    onReload={this.handleReload}
                />
            );
        }
        return this.props.children;
    }
}

ErrorBoundary.propTypes = {
    action: PropTypes.string.isRequired, // Used for defining tracking action
    children: PropTypes.node
};

export default ErrorBoundary;
