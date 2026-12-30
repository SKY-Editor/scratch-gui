import React from 'react';

// SVG 图标集，由原 addon userscript.js 的 SVG 常量迁移为 React 内联组件。
// 所有图标 fill="currentColor"，颜色跟随父元素 color。
//
// v9 视觉统一（对齐 TurboWarp 原生自绘图标规范）：
//   - 统一 24×24 网格，主体占 3~21、四周留白 3，视觉重心居中
//   - 统一描边 stroke-width 1.6、端点/转角 round，圆角件 rx 1.3~1.8
//   - 实心件（播放/暂停/心形/圆点）与描边件共用同一几何重心与圆角语言
//   - 一律 currentColor，不引入多色、渐变、投影

export const MusicIcon = function ({size = 16}) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9.4 17.4V6.3l8.4-1.8v10.9"/>
            <circle cx="6.8" cy="17.9" r="2.6"/>
            <circle cx="15.2" cy="15.4" r="2.6"/>
        </svg>
    );
};

export const NoteIcon = function ({size = 16}) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M11.7 17.6V5.6"/>
            <circle cx="9.2" cy="17.9" r="2.5"/>
            <path d="M11.7 5.6c0 3.1 2.3 5.5 5.5 5.8"/>
        </svg>
    );
};

// 图片图标（v17）：用于歌单头图 / 修改头图入口，沿用 24×24 描边语言
export const ImageIcon = function ({size = 16}) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3.6" y="5.4" width="16.8" height="13.2" rx="2.2"/>
            <circle cx="8.7" cy="10.1" r="1.5"/>
            <path d="M4.4 16.6 9.8 12l3.3 2.9 3.1-2.6 3.4 3.1"/>
        </svg>
    );
};

export const PlayIcon = function ({size = 20}) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M8.9 5.9 17.9 12 8.9 18.1Z" fill="currentColor" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/>
        </svg>
    );
};

export const PauseIcon = function ({size = 20}) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <rect x="7.2" y="5.6" width="3" height="12.8" rx="1.4" fill="currentColor" stroke="none"/>
            <rect x="13.8" y="5.6" width="3" height="12.8" rx="1.4" fill="currentColor" stroke="none"/>
        </svg>
    );
};

export const PrevIcon = function ({size = 18}) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <rect x="6" y="6" width="2.6" height="12" rx="1.3" fill="currentColor" stroke="none"/>
            <path d="M17.8 6.6 10.2 12l7.6 5.4Z" fill="currentColor" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/>
        </svg>
    );
};

export const NextIcon = function ({size = 18}) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6.2 6.6 13.8 12l-7.6 5.4Z" fill="currentColor" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/>
            <rect x="15.4" y="6" width="2.6" height="12" rx="1.3" fill="currentColor" stroke="none"/>
        </svg>
    );
};

export const VolumeIcon = function ({size = 18}) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4.2 9.4h3.4L12 5.6v12.8L7.6 14.6H4.2Z"/>
            <path d="M15.1 9.3a3.9 3.9 0 0 1 0 5.4"/>
            <path d="M17.8 6.8a7.6 7.6 0 0 1 0 10.4"/>
        </svg>
    );
};

export const VolumeMutedIcon = function ({size = 18}) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4.2 9.4h3.4L12 5.6v12.8L7.6 14.6H4.2Z"/>
            <path d="M15.6 9.6 19.8 14.4"/>
            <path d="M19.8 9.6 15.6 14.4"/>
        </svg>
    );
};

export const GearIcon = function ({size = 16}) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="6.2"/>
            <circle cx="12" cy="12" r="2.9"/>
            <path d="M12 5.8V2.6M12 18.2v3.2M5.8 12H2.6M18.2 12h3.2"/>
            <path d="M7.6 7.6 5.6 5.6M16.4 16.4 18.4 18.4M16.4 7.6 18.4 5.6M7.6 16.4 5.6 18.4"/>
        </svg>
    );
};

export const CloseIcon = function ({size = 14}) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6.6 6.6 17.4 17.4M17.4 6.6 6.6 17.4"/>
        </svg>
    );
};

export const SearchIcon = function ({size = 14}) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="10.4" cy="10.4" r="5.9"/>
            <path d="M14.7 14.7 19.2 19.2"/>
        </svg>
    );
};

export const ListIcon = function ({size = 16}) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="5.4" cy="7" r="1.15" fill="currentColor" stroke="none"/>
            <circle cx="5.4" cy="12" r="1.15" fill="currentColor" stroke="none"/>
            <circle cx="5.4" cy="17" r="1.15" fill="currentColor" stroke="none"/>
            <path d="M9.4 7h10.2M9.4 12h10.2M9.4 17h10.2"/>
        </svg>
    );
};

// 歌词图标：左侧音符 + 右侧歌词横线（桌面歌词/歌词显示开关）
export const LyricsIcon = function ({size = 16}) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="6.4" cy="17.6" r="2.2" fill="currentColor" stroke="none"/>
            <path d="M8.6 17.6V6.4l3.6.9"/>
            <path d="M14.4 9.2h5M14.4 13h5M14.4 16.8h3.2"/>
        </svg>
    );
};

// 翻译图标：左侧「文」字笔画 + 右下角字母 A（歌词翻译开关）
export const TranslateIcon = function ({size = 16}) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4.2 5.8h7.6M8 3.6v2.2"/>
            <path d="M5.4 5.8c.5 2.7 2.1 5 4.6 6.7M10.8 5.8c-.8 3-2.8 5.6-5.8 7.3"/>
            <path d="M13.6 20.4 17 11.6l3.4 8.8"/>
            <path d="M14.8 17.3h4.4"/>
        </svg>
    );
};

// 播放模式图标：顺序播放（manual，列表 + 播放三角）
export const OrderIcon = function ({size = 16}) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4.4 8.2h8.4M4.4 12h6.4M4.4 15.8h6.4"/>
            <path d="M15 12.6v6.2l4.6-3.1Z" fill="currentColor" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"/>
        </svg>
    );
};

// 播放模式图标：列表循环（auto，回形循环箭头）
export const ListLoopIcon = function ({size = 16}) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5.4 10.6V9.8a3.4 3.4 0 0 1 3.4-3.4h8.4"/>
            <path d="M14.9 3.9 17.6 6.4 14.9 8.9"/>
            <path d="M18.6 13.4v.8a3.4 3.4 0 0 1-3.4 3.4H6.8"/>
            <path d="M9.1 20.1 6.4 17.6 9.1 15.1"/>
        </svg>
    );
};

// 播放模式图标：单曲循环（loop，回形循环箭头 + 1）
export const RepeatOneIcon = function ({size = 16}) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5.4 10.6V9.8a3.4 3.4 0 0 1 3.4-3.4h8.4"/>
            <path d="M14.9 3.9 17.6 6.4 14.9 8.9"/>
            <path d="M18.6 13.4v.8a3.4 3.4 0 0 1-3.4 3.4H6.8"/>
            <path d="M9.1 20.1 6.4 17.6 9.1 15.1"/>
            <path d="M11.4 9.9 12.6 9.2v5.2"/>
        </svg>
    );
};

// 收藏图标：空心（未收藏）
export const HeartIcon = function ({size = 14}) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 19.8C6.9 16.4 4.4 13.4 4.4 10.4a3.9 3.9 0 0 1 7.6-1.1 3.9 3.9 0 0 1 7.6 1.1c0 3-2.5 6-7.6 9.4Z"/>
        </svg>
    );
};

// 收藏图标：实心（已收藏）
export const HeartFilledIcon = function ({size = 14}) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 19.8C6.9 16.4 4.4 13.4 4.4 10.4a3.9 3.9 0 0 1 7.6-1.1 3.9 3.9 0 0 1 7.6 1.1c0 3-2.5 6-7.6 9.4Z" fill="currentColor" stroke="currentColor" strokeWidth="1.2"/>
        </svg>
    );
};

// 新建歌单图标（加号）
export const PlusIcon = function ({size = 16}) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 5.4v13.2M5.4 12h13.2"/>
        </svg>
    );
};

// 编辑图标（铅笔）：音乐来源设置中编辑已添加歌曲
export const EditIcon = function ({size = 14}) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4.6 19.4l.8-3.8L15.7 5.3a1.9 1.9 0 0 1 2.7 0l.4.4a1.9 1.9 0 0 1 0 2.7L8.4 18.6Z"/>
            <path d="M14.4 6.6l3 3"/>
        </svg>
    );
};

export const InfoIcon = function ({size = 16}) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="8.2"/>
            <path d="M12 11.2v5.4"/>
            <circle cx="12" cy="7.8" r="1.05" fill="currentColor" stroke="none"/>
        </svg>
    );
};

export const TrashIcon = function ({size = 16}) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4.8 7.6h14.4"/>
            <path d="M9.8 7.6V5.9a1.3 1.3 0 0 1 1.3-1.3h1.8a1.3 1.3 0 0 1 1.3 1.3v1.7"/>
            <path d="M6.9 7.6l.8 10.7a1.7 1.7 0 0 0 1.7 1.5h5.2a1.7 1.7 0 0 0 1.7-1.5l.8-10.7"/>
            <path d="M10.5 11.2v5.4M13.5 11.2v5.4"/>
        </svg>
    );
};

export const DownloadIcon = function ({size = 16}) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 4.4v10.8"/>
            <path d="M8.2 11.4 12 15.2 15.8 11.4"/>
            <path d="M5.2 19h13.6"/>
        </svg>
    );
};

export const ChevronRightIcon = function ({size = 16}) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9.8 6.2 15.2 12 9.8 17.8"/>
        </svg>
    );
};

export const FolderIcon = function ({size = 16}) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3.8 8.4a1.8 1.8 0 0 1 1.8-1.8h3.1a1.4 1.4 0 0 1 1 .4l1.2 1.2h7.1a1.8 1.8 0 0 1 1.8 1.8v7.4a1.8 1.8 0 0 1-1.8 1.8H5.6a1.8 1.8 0 0 1-1.8-1.8Z"/>
        </svg>
    );
};

export const CheckIcon = function ({size = 16}) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5.2 12.6 9.8 17.2 18.8 7.4"/>
        </svg>
    );
};

export const SlidersIcon = function ({size = 16}) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4.4 8h4.8M12.2 8h7.4"/>
            <path d="M4.4 16h6.9M15.5 16h4.1"/>
            <circle cx="10.7" cy="8" r="2.1"/>
            <circle cx="13.4" cy="16" r="2.1"/>
        </svg>
    );
};

export const HomeIcon = function ({size = 16}) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4.6 10.9 12 4.6l7.4 6.3v7.7a1.7 1.7 0 0 1-1.7 1.7H6.3a1.7 1.7 0 0 1-1.7-1.7Z"/>
            <path d="M9.9 20.3v-6.6h4.2v6.6"/>
        </svg>
    );
};

// v20：侧栏右上角全局刷新入口
export const RefreshIcon = function ({size = 16}) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 11.2a8 8 0 0 0-14.5-4.5L4 8.2"/>
            <path d="M4 4.4v3.8h3.8"/>
            <path d="M4 12.8a8 8 0 0 0 14.5 4.5L20 15.8"/>
            <path d="M20 19.6v-3.8h-3.8"/>
        </svg>
    );
};

// v8：「我的」入口的人形图标（未登录时替代头像占位）
export const UserIcon = function ({size = 16}) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="8.6" r="3.7"/>
            <path d="M5.2 20a7 7 0 0 1 13.6 0"/>
        </svg>
    );
};
