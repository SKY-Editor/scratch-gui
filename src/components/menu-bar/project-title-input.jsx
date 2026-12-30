import classNames from 'classnames';
import {connect} from 'react-redux';
import PropTypes from 'prop-types';
import React from 'react';
import {defineMessages, intlShape, injectIntl} from 'react-intl';
import {setProjectTitle} from '../../reducers/project-title';
import {PROJECT_PAGE_HOME} from '../../reducers/project-page';

import BufferedInputHOC from '../forms/buffered-input-hoc.jsx';
import Input from '../forms/input.jsx';
const BufferedInput = BufferedInputHOC(Input);

import styles from './project-title-input.css';

const messages = defineMessages({
    projectTitlePlaceholder: {
        id: 'gui.gui.projectTitlePlaceholder',
        description: 'Placeholder for project title when blank',
        defaultMessage: 'Project title here'
    }
});

const ProjectTitleInput = ({
    className,
    intl,
    isHome,
    onSubmit,
    projectTitle
}) => {
    const handleSubmit = value => {
        if (!isHome) onSubmit(value);
    };
    return (
        <BufferedInput
            className={classNames(styles.titleField, className)}
            maxLength="100"
            placeholder={intl.formatMessage(messages.projectTitlePlaceholder)}
            readOnly={isHome}
            tabIndex={isHome ? '-1' : '0'}
            type="text"
            value={projectTitle}
            onSubmit={handleSubmit}
        />
    );
};

ProjectTitleInput.propTypes = {
    className: PropTypes.string,
    intl: intlShape.isRequired,
    isHome: PropTypes.bool,
    onSubmit: PropTypes.func,
    projectTitle: PropTypes.string
};

const mapStateToProps = state => ({
    isHome: state.scratchGui.projectPage.activePage === PROJECT_PAGE_HOME,
    projectTitle: state.scratchGui.projectTitle
});

const mapDispatchToProps = dispatch => ({
    onSubmit: title => dispatch(setProjectTitle(title))
});

export default injectIntl(connect(
    mapStateToProps,
    mapDispatchToProps
)(ProjectTitleInput));
