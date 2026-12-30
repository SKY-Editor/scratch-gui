import React from 'react';
import PropTypes from 'prop-types';
import classNames from 'classnames';

// 云盘窗口自己的线性图标。保持 1.7px 描边、圆角端点，
// 不依赖第三方图标包，避免新增运行时依赖。
const PATHS = {
    cloud: [
        'M7 18a4 4 0 0 1-.6-7.96A5.5 5.5 0 0 1 17.3 9.5 3.5 3.5 0 0 1 17 18H7Z'
    ],
    upload: [
        'M12 16V5',
        'M7.5 9.5 12 5l4.5 4.5',
        'M5 19h14'
    ],
    plus: [
        'M12 5v14',
        'M5 12h14'
    ],
    search: [
        'M10.8 17.6a6.8 6.8 0 1 1 0-13.6 6.8 6.8 0 0 1 0 13.6Z',
        'm16 16 4 4'
    ],
    refresh: [
        'M20 12a8 8 0 1 1-2.34-5.66',
        'M20 4v5h-5'
    ],
    grid: [
        'M4 4h6v6H4z',
        'M14 4h6v6h-6z',
        'M4 14h6v6H4z',
        'M14 14h6v6h-6z'
    ],
    list: [
        'M8 6h12',
        'M8 12h12',
        'M8 18h12',
        'M4 6h.01',
        'M4 12h.01',
        'M4 18h.01'
    ],
    more: [
        'M5 12h.01',
        'M12 12h.01',
        'M19 12h.01'
    ],
    copy: [
        'M9 9h10v10H9z',
        'M5 15V5h10'
    ],
    external: [
        'M14 4h6v6',
        'M20 4l-9 9',
        'M18 14v6H4V6h6'
    ],
    arrowUpRight: [
        'M7 17 17 7',
        'M9 7h8v8'
    ],
    download: [
        'M12 4v11',
        'M8 11l4 4 4-4',
        'M5 20h14'
    ],
    trash: [
        'M4 7h16',
        'M9 7V4h6v3',
        'M7 7l1 13h8l1-13',
        'M10 11v5',
        'M14 11v5'
    ],
    edit: [
        'M4 20h4L19 9l-4-4L4 16v4Z',
        'M14 6l4 4'
    ],
    replace: [
        'M4 8h10',
        'M10 4l4 4-4 4',
        'M20 16H10',
        'M14 12l-4 4 4 4'
    ],
    link: [
        'M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1',
        'M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1'
    ],
    lock: [
        'M7 11V8a5 5 0 0 1 10 0v3',
        'M5 11h14v10H5z'
    ],
    globe: [
        'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z',
        'M3 12h18',
        'M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9s1-6.5 3.5-9Z'
    ],
    close: [
        'M6 6l12 12',
        'M18 6 6 18'
    ],
    chevronDown: [
        'M6 9l6 6 6-6'
    ],
    check: [
        'M5 13l4 4L19 7'
    ],
    warning: [
        'M12 8v5',
        'M12 16h.01',
        'M10.3 4.3 2.8 18a2 2 0 0 0 1.7 3h15a2 2 0 0 0 1.7-3L13.7 4.3a2 2 0 0 0-3.4 0Z'
    ],
    user: [
        'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z',
        'M4 21a8 8 0 0 1 16 0'
    ],
    logout: [
        'M10 4H5v16h5',
        'M14 8l4 4-4 4',
        'M8 12h10'
    ],
    project: [
        'M7 18a4 4 0 0 1-.6-7.96A5.5 5.5 0 0 1 17.3 9.5 3.5 3.5 0 0 1 17 18H7Z',
        'm9.5 12.5-1.5 1.5 1.5 1.5',
        'm14.5 12.5 1.5 1.5-1.5 1.5'
    ],
    image: [
        'M4 5h16v14H4z',
        'M8.5 11a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z',
        'M4 16l5-5 4 4 3-3 4 4'
    ],
    audio: [
        'M9 18V6l10-2v12',
        'M9 18a3 3 0 1 1-3-3 3 3 0 0 1 3 3Z',
        'M19 16a3 3 0 1 1-3-3 3 3 0 0 1 3 3Z'
    ],
    video: [
        'M4 6h12v12H4z',
        'M16 10l4-2v8l-4-2'
    ],
    file: [
        'M6 3h8l4 4v14H6z',
        'M14 3v4h4'
    ],
    cube: [
        'M12 3 21 7.5v9L12 21 3 16.5v-9L12 3Z',
        'M3 7.5 12 12l9-4.5',
        'M12 12v9'
    ],
    eye: [
        'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z',
        'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z'
    ]
};

const Icon = ({name, size = 16, className, strokeWidth = 1.7}) => (
    <svg
        aria-hidden="true"
        className={classNames(className)}
        fill="none"
        focusable="false"
        height={size}
        viewBox="0 0 24 24"
        width={size}
    >
        {(PATHS[name] || PATHS.file).map((d, index) => (
            <path
                d={d}
                key={`${name}-${index}`}
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={strokeWidth}
            />
        ))}
    </svg>
);

Icon.propTypes = {
    className: PropTypes.string,
    name: PropTypes.string,
    size: PropTypes.number,
    strokeWidth: PropTypes.number
};

export default Icon;
