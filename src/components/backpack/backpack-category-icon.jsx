import React from 'react';
import {Blocks, LayoutGrid, Palette, Users, Volume2} from 'lucide-react';
import PropTypes from 'prop-types';

const CATEGORY_ICONS = {
    all: LayoutGrid,
    script: Blocks,
    costume: Palette,
    sound: Volume2,
    sprite: Users
};

const BackpackCategoryIcon = ({category, size, strokeWidth}) => {
    const Icon = CATEGORY_ICONS[category] || LayoutGrid;
    return (
        <Icon
            aria-hidden="true"
            focusable="false"
            size={size}
            strokeWidth={strokeWidth}
        />
    );
};

BackpackCategoryIcon.propTypes = {
    category: PropTypes.string,
    size: PropTypes.number,
    strokeWidth: PropTypes.number
};

BackpackCategoryIcon.defaultProps = {
    category: 'all',
    size: 14,
    strokeWidth: 1.8
};

export default BackpackCategoryIcon;