import React, {useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react';
import {injectIntl} from 'react-intl';
import styles from './music-player.css';
import {mpMessage, displayArtist} from './i18n';
import {fmtTime} from './utils';
import TrackCover from './cover.jsx';
import {
    HeartFilledIcon,
    HeartIcon,
    ListLoopIcon,
    LyricsIcon,
    OrderIcon,
    PauseIcon,
    PlayIcon,
    PrevIcon,
    NextIcon,
    RepeatOneIcon,
    TranslateIcon,
    VolumeIcon,
    VolumeMutedIcon
} from './icons.jsx';

// 播放模式循环：manual(顺序播放) -> auto(列表循环) -> loop(单曲循环) -> manual
const MODE_ORDER = ['manual', 'auto', 'loop'];
const MODE_ICONS = {
    manual: OrderIcon,
    auto: ListLoopIcon,
    loop: RepeatOneIcon
};

// 底栏当前曲信息单行文本：完整显示时不处理；超出容器宽度时自动横向往返滚动（跑马灯），
// 滚动距离按实际溢出像素计算，保证末尾文字也能完整看到；字号、颜色与布局均沿用原样式。
const MarqueeText = function ({className, measureKey, children}) {
    const outerRef = useRef(null);
    const innerRef = useRef(null);
    const [metrics, setMetrics] = useState({overflow: false, distance: 0, duration: 8});

    useLayoutEffect(() => {
        const outer = outerRef.current;
        const inner = innerRef.current;
        if (!outer || !inner) return undefined;
        let cancelled = false;
        const measure = () => {
            if (cancelled) return;
            const fullWidth = Math.max(inner.scrollWidth, Math.ceil(inner.getBoundingClientRect().width));
            const available = outer.clientWidth;
            const distance = Math.max(0, Math.ceil(fullWidth - available));
            const overflow = distance > 1;
            const duration = overflow ? Math.max(6, Math.min(24, 3 + (distance / 14))) : 8;
            setMetrics(prev => {
                if (prev.overflow === overflow && prev.distance === distance && prev.duration === duration) {
                    return prev;
                }
                return {overflow, distance, duration};
            });
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(outer);
        observer.observe(inner);
        if (document.fonts && document.fonts.ready) {
            document.fonts.ready.then(measure).catch(() => {});
        }
        return () => {
            cancelled = true;
            observer.disconnect();
        };
    }, [measureKey]);

    const innerStyle = metrics.overflow ? {
        '--mp-marquee-distance': `${metrics.distance}px`,
        '--mp-marquee-duration': `${metrics.duration}s`
    } : undefined;
    return (
        <div
            ref={outerRef}
            className={className}
            data-marquee-overflow={metrics.overflow ? 'true' : 'false'}
        >
            <span
                ref={innerRef}
                className={metrics.overflow
                    ? `${styles.nowMarqueeInner} ${styles.nowMarqueeRunning}`
                    : styles.nowMarqueeInner}
                style={innerStyle}
            >
                {children}
            </span>
        </div>
    );
};

// 播放栏（76px 三段式）：
// 左区 = 48px 封面（点击进歌词页）+ 歌名 / 歌手 + 当前曲收藏心形；
// 中区 = 上排控制组（播放模式 / 上一首 / 主播放键 / 下一首 / 桌面歌词开关）+ 下排时间与进度条（上下两排居中叠放，总宽上限 480px）；
// 右区 = 音量图标 + 滑块。
// 进度条已播段用 transform: scaleX 渲染（不做 width 过渡，避免重排），
// 原生的 input[type=range] 只保留交互层（轨道透明），保证拖动与键盘可达性不变。
const PlaybackBar = function ({
    intl,
    currentTrack,
    isPlaying,
    currentTime,
    duration,
    buffering,
    volume,
    muted,
    playMode,
    onSetPlayMode,
    onToggle,
    onPrev,
    onNext,
    onSeek,
    onVolumeChange,
    onToggleMute,
    onOpenLyrics,
    nowCoverRef,
    sourceId,
    isCurrentFavorite,
    onToggleCurrentFavorite,
    desktopLyrics,
    onToggleDesktopLyrics,
    lyricTranslation,
    lyricTranslationAvailable,
    onToggleLyricTranslation
}) {
    const t = (key, values) => mpMessage(intl, key, values);
    // 进度百分比：元数据未就绪时 duration 为 0，进度按 0 处理
    const seekPct = duration > 0 ? (currentTime / duration) * 100 : 0;
    // 拖动进度条：只更新本地预览（滑块/已播段/时间），松手后才真正跳转音频，
    // 避免拖动经过末尾时 currentTime 落到结尾直接触发 ended 切歌。
    const [dragPct, setDragPct] = useState(null);
    const draggingRef = useRef(false);
    const dragChangedRef = useRef(false);
    const dragPctRef = useRef(null);
    const dragCleanupRef = useRef(null);
    // 松手提交后短时间内忽略浏览器原生 range 收尾触发的 change 事件，
    // 防止它在受控 value 回写后再次把进度条推到结尾附近。
    const suppressChangeUntilRef = useRef(0);

    const cleanupDragListeners = useCallback(() => {
        if (dragCleanupRef.current) {
            dragCleanupRef.current();
            dragCleanupRef.current = null;
        }
    }, []);

    const finishDrag = useCallback((commit) => {
        cleanupDragListeners();
        if (!draggingRef.current) return;
        draggingRef.current = false;
        const pct = dragPctRef.current;
        const changed = dragChangedRef.current;
        dragPctRef.current = null;
        dragChangedRef.current = false;
        setDragPct(null);
        if (commit && changed && pct !== null && onSeek) {
            suppressChangeUntilRef.current = Date.now() + 120;
            onSeek(pct);
        }
    }, [cleanupDragListeners, onSeek]);

    // 松手可能在进度条外：挂 document 级 pointerup / pointercancel 与窗口失焦兜底；
    // 卸载或切歌时放弃未提交的拖动并清理监听。
    useEffect(() => () => finishDrag(false), [finishDrag]);
    useEffect(() => {
        finishDrag(false);
    }, [currentTrack.file, finishDrag]);

    const handleSeekPointerDown = useCallback(event => {
        if (event.button !== undefined && event.button !== 0) return;
        cleanupDragListeners();
        suppressChangeUntilRef.current = 0;
        draggingRef.current = true;
        dragChangedRef.current = false;
        dragPctRef.current = seekPct;
        setDragPct(seekPct);
        const onUp = () => finishDrag(true);
        const onCancel = () => finishDrag(false);
        const onBlur = () => finishDrag(true);
        document.addEventListener('pointerup', onUp, true);
        document.addEventListener('pointercancel', onCancel, true);
        window.addEventListener('blur', onBlur);
        dragCleanupRef.current = () => {
            document.removeEventListener('pointerup', onUp, true);
            document.removeEventListener('pointercancel', onCancel, true);
            window.removeEventListener('blur', onBlur);
        };
    }, [cleanupDragListeners, finishDrag, seekPct]);

    const handleSeekChange = useCallback(event => {
        const value = Number(event.target.value);
        if (draggingRef.current) {
            dragChangedRef.current = true;
            dragPctRef.current = value;
            setDragPct(value);
            return;
        }
        // 忽略拖动松手后浏览器补发的收尾 change，避免二次 seek 覆盖回退结果
        if (Date.now() < suppressChangeUntilRef.current) return;
        // 键盘方向键等非拖动场景：直接提交
        if (onSeek) onSeek(value);
    }, [onSeek]);

    const shownPct = dragPct !== null ? dragPct : seekPct;
    const seekScale = Math.max(0, Math.min(1, shownPct / 100));
    const shownTime = dragPct !== null && duration > 0
        ? Math.max(0, Math.min(duration, (dragPct / 100) * duration))
        : currentTime;
    const handleToggleMode = () => {
        if (!onSetPlayMode) return;
        const idx = MODE_ORDER.indexOf(playMode);
        onSetPlayMode(MODE_ORDER[(idx + 1) % MODE_ORDER.length]);
    };
    const handleToggleFavorite = () => {
        if (onToggleCurrentFavorite) onToggleCurrentFavorite(currentTrack, sourceId);
    };
    const ModeIcon = MODE_ICONS[playMode] || OrderIcon;
    return (
        <div className={styles.bottom}>
            <div className={styles.now}>
                <TrackCover
                    key={currentTrack.file || currentTrack.title}
                    track={currentTrack}
                    className={styles.nowCover}
                    iconSize={20}
                    ref={nowCoverRef}
                    onClick={onOpenLyrics}
                    title={t('viewLyrics')}
                />
                <div
                    key={`meta-${currentTrack.file || currentTrack.title}`}
                    className={styles.nowInfo}
                >
                    <MarqueeText
                        className={styles.nowName}
                        measureKey={`name|${currentTrack.file || ''}|${currentTrack.title || ''}|${currentTrack.preview ? '1' : '0'}`}
                    >
                        <span>{currentTrack.title}</span>
                        {currentTrack.preview && <span className={styles.previewBadge} title={t('previewBadgeTip')}>{t('previewBadge')}</span>}
                    </MarqueeText>
                    <MarqueeText
                        className={styles.nowArtist}
                        measureKey={`artist|${currentTrack.file || ''}|${displayArtist(intl, currentTrack.artist)}`}
                    >
                        <span>{displayArtist(intl, currentTrack.artist)}</span>
                    </MarqueeText>
                </div>
                {/* 歌词翻译开关：仅当前歌词为外语时可用，中文/纯音乐禁用 */}
                <button
                    type="button"
                    className={lyricTranslation && lyricTranslationAvailable
                        ? `${styles.nowTranslate} ${styles.nowTranslateActive}`
                        : styles.nowTranslate}
                    onClick={lyricTranslationAvailable ? onToggleLyricTranslation : undefined}
                    disabled={!lyricTranslationAvailable}
                    title={!lyricTranslationAvailable
                        ? t('lyricTranslationUnavailable')
                        : (lyricTranslation ? t('lyricTranslationOff') : t('lyricTranslationOn'))}
                    aria-label={t('lyricTranslation')}
                    aria-pressed={!!(lyricTranslation && lyricTranslationAvailable)}
                >
                    <TranslateIcon size={16} />
                </button>
                {/* 当前曲收藏：仅当存在可收藏曲目时显示 */}
                {currentTrack && currentTrack.file && (
                    <button
                        className={isCurrentFavorite
                            ? `${styles.nowFav} ${styles.nowFavActive}`
                            : styles.nowFav}
                        onClick={handleToggleFavorite}
                        title={isCurrentFavorite ? t('unfavorite') : t('favorite')}
                    >
                        {isCurrentFavorite ? <HeartFilledIcon size={17} /> : <HeartIcon size={17} />}
                    </button>
                )}
            </div>
            <div className={styles.center}>
                <div className={styles.controls}>
                    {/* 播放模式：控制组最左端 */}
                    <button
                        className={styles.modeBtn}
                        onClick={handleToggleMode}
                        title={playMode === 'loop' ? t('modeLoop') : (playMode === 'auto' ? t('modeAuto') : t('modeManual'))}
                    >
                        <span key={playMode} className={styles.modeIcon}>
                            <ModeIcon size={17} />
                        </span>
                    </button>
                    <button className={styles.ctrl} onClick={onPrev} title={t('prev')}>
                        <PrevIcon size={16} />
                    </button>
                    <button
                        className={`${styles.ctrl} ${styles.playBtn}`}
                        onClick={onToggle}
                        title={isPlaying ? t('pause') : t('play')}
                    >
                        {/* 播放 / 暂停两层图标叠放，切换时 opacity + scale 交叉淡入 140ms */}
                        <span className={isPlaying
                            ? `${styles.playIcon} ${styles.playIconHidden}`
                            : styles.playIcon}
                        >
                            <PlayIcon size={15} />
                        </span>
                        <span className={isPlaying
                            ? styles.playIcon
                            : `${styles.playIcon} ${styles.playIconHidden}`}
                        >
                            <PauseIcon size={15} />
                        </span>
                    </button>
                    <button className={styles.ctrl} onClick={onNext} title={t('next')}>
                        <NextIcon size={16} />
                    </button>
                    {/* 桌面歌词开关：控制组最右侧，位于下一首按钮右边 */}
                    <button
                        className={desktopLyrics
                            ? `${styles.lyricsToggle} ${styles.lyricsToggleActive}`
                            : styles.lyricsToggle}
                        onClick={onToggleDesktopLyrics}
                        title={desktopLyrics ? t('desktopLyricsOff') : t('desktopLyricsOn')}
                        aria-pressed={!!desktopLyrics}
                    >
                        <LyricsIcon size={16} />
                    </button>
                </div>
                <div className={styles.progress}>
                    <span className={styles.time}>{fmtTime(shownTime)}</span>
                    <div className={styles.seekWrap}>
                        <span className={styles.seekTrack} />
                        {/* 已播段：仅用 transform 缩放，不参与布局 */}
                        <span
                            className={styles.seekFill}
                            style={{transform: `scaleX(${seekScale})`}}
                        />
                        <input
                            className={styles.seek}
                            type="range"
                            min="0"
                            max="100"
                            step="0.1"
                            value={shownPct}
                            onPointerDown={handleSeekPointerDown}
                            onChange={handleSeekChange}
                            title={t('play')}
                        />
                    </div>
                    {buffering
                        ? <span className={styles.buffering}>{t('buffering')}</span>
                        : <span className={styles.time}>{fmtTime(currentTrack.seconds)}</span>}
                </div>
            </div>
            <div className={styles.volume}>
                <button
                    className={muted ? `${styles.volumeBtn} ${styles.volumeBtnActive}` : styles.volumeBtn}
                    onClick={onToggleMute}
                    title={t('mute')}
                >
                    {muted ? <VolumeMutedIcon size={17} /> : <VolumeIcon size={17} />}
                </button>
                <input
                    className={styles.volumeSlider}
                    type="range"
                    min="0"
                    max="100"
                    value={volume}
                    onChange={e => onVolumeChange(Number(e.target.value))}
                    style={{'--mp-fill': `${volume}%`}}
                    title={t('mute')}
                />
            </div>
        </div>
    );
};

export default injectIntl(PlaybackBar);
