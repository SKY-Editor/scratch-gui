import React, {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {injectIntl} from 'react-intl';
import styles from './music-player.css';
import {mpMessage, displayArtist} from './i18n';
import {CloseIcon, TranslateIcon, LyricsIcon} from './icons.jsx';
import TrackCover from './cover.jsx';
import {alignTranslationLines} from './lyric-translation.js';

// LRC 解析：[mm:ss(.xx)]歌词
export const parseLRC = (lrc) => {
    if (!lrc) return [];
    const out = [];
    const re = /\[(\d{1,2}):(\d{1,2})(?:\.(\d{1,3}))?\]\s*(.*)/;
    for (const line of lrc.split('\n')) {
        const m = re.exec(line);
        if (!m) continue;
        const min = parseInt(m[1], 10);
        const sec = parseInt(m[2], 10);
        const frac = m[3] ? parseFloat(`0.${m[3]}`) : 0;
        out.push({time: min * 60 + sec + frac, text: m[4]});
    }
    return out.sort((a, b) => a.time - b.time);
};

const OPEN_MS = 520;
const CLOSE_MS = 300;
// 关闭时歌词文字与按钮比封面/背景更快淡出，避免背景淡掉后文字和按钮滞留在下层页面上
const CLOSE_TEXT_MS = 150;
const BG_OPEN_MS = 380;
const OPEN_EASE = 'cubic-bezier(0.33, 0.55, 0.22, 1)';
const CLOSE_EASE = 'cubic-bezier(0.35, 0.35, 0.2, 1)';
const FLIP_STEPS = 48;
const CLOSE_STEPS = 32;
const lerp = (a, b, p) => a + (b - a) * p;
const matrixOf = (s, tx, ty) => `matrix(${s}, 0, 0, ${s}, ${tx}, ${ty})`;

// 主线程用同一贝塞尔曲线采样 FLIP 关键帧，让封面位置/大小、圆角、图标视觉尺寸
// 同步沿同一条平滑曲线变化（直接线性插值圆角会被 transform 缩放放大成中段鼓包）。
const makeCubicBezier = (x1, y1, x2, y2) => {
    const cx = 3 * x1;
    const bx = 3 * (x2 - x1) - cx;
    const ax = 1 - cx - bx;
    const cy = 3 * y1;
    const by = 3 * (y2 - y1) - cy;
    const ay = 1 - cy - by;
    const sampleX = t => ((ax * t + bx) * t + cx) * t;
    const sampleY = t => ((ay * t + by) * t + cy) * t;
    return x => {
        if (x <= 0) return 0;
        if (x >= 1) return 1;
        let lo = 0;
        let hi = 1;
        let t = x;
        for (let i = 0; i < 24; i++) {
            const cur = sampleX(t);
            if (Math.abs(cur - x) < 1e-5) break;
            if (cur < x) lo = t;
            else hi = t;
            t = (lo + hi) / 2;
        }
        return sampleY(t);
    };
};
const OPEN_EASE_FN = makeCubicBezier(0.33, 0.55, 0.22, 1);
const CLOSE_EASE_FN = makeCubicBezier(0.35, 0.35, 0.2, 1);

const parseMatrix = transform => {
    if (!transform || transform === 'none') return {s: 1, tx: 0, ty: 0};
    try {
        const m = new DOMMatrixReadOnly(transform);
        const s = Math.hypot(m.a, m.b) || m.a || 1;
        return {s, tx: m.e, ty: m.f};
    } catch (e) {
        return {s: 1, tx: 0, ty: 0};
    }
};

const prefersReducedMotion = () => typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// 歌词页（曲谱）：覆盖在播放器内容区之上的全窗口层（参照网易云 PC 歌词页）。
// 打开动画：封面从播放栏左下角（coverInit，getBoundingClientRect 记录）FLIP 放大
// 平移到窗口左侧居中位置，背景从透明渐变为深黑；关闭时反向移回并淡出。
// 入场动画在 useLayoutEffect 中于首帧绘制前启动（不闪终态、不放空帧），
// 用 WAAPI 驱动 transform/opacity；圆角、图标视觉尺寸按同一曲线同步采样，避免跳变与鼓包。
const LyricPage = function ({
    intl,
    track,
    audioRef,
    coverInit,
    onClose,
    loading,
    error,
    translation,
    showTranslation,
    lyricTranslationAvailable,
    onToggleLyricTranslation,
    desktopLyrics,
    onToggleDesktopLyrics
}) {
    const t = (key, values) => mpMessage(intl, key, values);
    const lyrics = useMemo(() => parseLRC(track.lyrics), [track.lyrics]);
    const translationVisible = showTranslation !== false;
    const translationActive = translationVisible && !!lyricTranslationAvailable;
    const translationLines = useMemo(() => (
        translationVisible ? alignTranslationLines(track.lyrics, translation) : []
    ), [track.lyrics, translation, translationVisible]);
    const listRef = useRef(null);
    const coverRef = useRef(null);
    const bgRef = useRef(null);
    const closeButtonRef = useRef(null);
    const actionsRef = useRef(null);
    const sideRef = useRef(null);
    const initRef = useRef(coverInit || null);
    const animsRef = useRef([]);
    const closeTimerRef = useRef(0);
    const closingRef = useRef(false);
    const [activeIndex, setActiveIndex] = useState(-1);

    // 歌词高亮独立驱动：组件内部 rAF 逐帧读 audio.currentTime，
    // 仅在「当前播放句」变化时才 setState，避免父组件高频重渲染拖慢主线程。
    useEffect(() => {
        if (lyrics.length === 0) return;
        let raf = 0;
        let lastIdx = -1;
        const tick = () => {
            const audio = audioRef && audioRef.current;
            if (audio) {
                const now = audio.currentTime || 0;
                let idx = -1;
                for (let i = lyrics.length - 1; i >= 0; i--) {
                    if (now >= lyrics[i].time) { idx = i; break; }
                }
                if (idx !== lastIdx) {
                    lastIdx = idx;
                    setActiveIndex(idx);
                }
            }
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [audioRef, lyrics]);

    // 歌词区滚动到当前句并保持居中
    useEffect(() => {
        const container = listRef.current;
        if (!container) return;
        const active = container.children[activeIndex];
        if (!active) return;
        const targetTop = active.offsetTop - container.clientHeight / 2 + active.clientHeight / 2;
        if (prefersReducedMotion()) container.scrollTop = targetTop;
        else container.scrollTo({top: targetTop, behavior: 'smooth'});
    }, [activeIndex, translationLines]);

    // 进入动画：在首帧绘制前把封面与背景置于起点并立刻启动 WAAPI；
    // 不再等待双 rAF，也不会出现先显示终态再跳回的闪烁。
    useLayoutEffect(() => {
        const cover = coverRef.current;
        const bg = bgRef.current;
        const init = initRef.current;
        if (prefersReducedMotion()) return undefined;
        const anims = [];
        if (bg) {
            anims.push(bg.animate(
                [{opacity: 0}, {opacity: 1}],
                {duration: BG_OPEN_MS, easing: OPEN_EASE, fill: 'both'}
            ));
        }
        if (cover && init) {
            const finalRect = cover.getBoundingClientRect();
            const fw = finalRect.width || cover.offsetWidth || 300;
            const scale0 = fw > 0 ? init.width / fw : 1;
            const dx = init.left - finalRect.left;
            const dy = init.top - finalRect.top;
            const cs = getComputedStyle(cover);
            const finalRadius = parseFloat(cs.borderRadius) || 10;
            const finalBg = cs.backgroundColor;
            const startVisualRadius = init.radius || finalRadius * scale0;
            const svg = cover.querySelector('svg');
            const iconRect = svg ? svg.getBoundingClientRect() : null;
            const iconFinal = iconRect && iconRect.width > 0 ? iconRect.width : 0;
            const iconStart = svg ? (init.iconSize || iconFinal * scale0) : 0;
            const coverKf = [];
            const iconKf = [];
            for (let i = 0; i <= FLIP_STEPS; i++) {
                const p = i / FLIP_STEPS;
                const e = i === 0 ? 0 : i === FLIP_STEPS ? 1 : OPEN_EASE_FN(p);
                const s = lerp(scale0, 1, e);
                const visualRadius = lerp(startVisualRadius, finalRadius, e);
                coverKf.push({
                    offset: p,
                    transform: matrixOf(s, dx * (1 - e), dy * (1 - e)),
                    borderRadius: `${Math.max(0, visualRadius / s)}px`
                });
                if (svg) {
                    const visualIcon = lerp(iconStart, iconFinal, e);
                    const k = iconFinal > 0 ? visualIcon / (iconFinal * s) : 1;
                    iconKf.push({offset: p, transform: matrixOf(k, 0, 0)});
                }
            }
            anims.push(cover.animate(coverKf, {
                duration: OPEN_MS,
                easing: 'linear',
                fill: 'both'
            }));
            if (init.backgroundColor && init.backgroundColor !== finalBg) {
                anims.push(cover.animate(
                    [{backgroundColor: init.backgroundColor}, {backgroundColor: finalBg}],
                    {duration: OPEN_MS, easing: OPEN_EASE, fill: 'both'}
                ));
            }
            if (svg && Math.abs((iconStart / (iconFinal * scale0)) - 1) > 0.001) {
                anims.push(svg.animate(iconKf, {
                    duration: OPEN_MS,
                    easing: 'linear',
                    fill: 'both'
                }));
            }
        }
        animsRef.current = anims;
        return () => {
            anims.forEach(anim => {
                try { anim.cancel(); } catch (e) {}
            });
            if (animsRef.current === anims) animsRef.current = [];
        };
    }, []);

    useEffect(() => () => {
        if (closeTimerRef.current) {
            window.clearTimeout(closeTimerRef.current);
            closeTimerRef.current = 0;
        }
        animsRef.current.forEach(anim => {
            try { anim.cancel(); } catch (e) {}
        });
        animsRef.current = [];
    }, []);

    // 关闭：从当前画面（支持入场中途点击关闭）反向动画回播放栏位置 + 背景淡出，结束后卸载
    const handleClose = () => {
        if (closingRef.current) return;
        closingRef.current = true;
        const cover = coverRef.current;
        const bg = bgRef.current;
        const init = initRef.current;
        if (prefersReducedMotion()) {
            onClose();
            return;
        }
        const curCs = cover ? getComputedStyle(cover) : null;
        const curMatrix = parseMatrix(curCs && curCs.transform);
        const curScale = curMatrix.s || 1;
        const curTx = curMatrix.tx;
        const curTy = curMatrix.ty;
        const curRadiusLayout = curCs ? (parseFloat(curCs.borderRadius) || 0) : 0;
        const curOpacity = curCs ? (parseFloat(curCs.opacity) || 0) : 1;
        const curBg = curCs ? curCs.backgroundColor : '';
        const svg = cover ? cover.querySelector('svg') : null;
        const svgRect = svg ? svg.getBoundingClientRect() : null;
        const curVisualIcon = svgRect ? svgRect.width : 0;
        const curBgOpacity = bg ? getComputedStyle(bg).opacity : '1';
        animsRef.current.forEach(anim => {
            try { anim.cancel(); } catch (e) {}
        });
        const closeAnims = [];
        if (cover && init) {
            const wrap = cover.parentElement;
            const wr = wrap ? wrap.getBoundingClientRect() : cover.getBoundingClientRect();
            const fw = cover.offsetWidth || 300;
            const fh = cover.offsetHeight || 300;
            const fl = wr.left + (wr.width - fw) / 2;
            const ft = wr.top + (wr.height - fh) / 2;
            const targetScale = fw > 0 ? init.width / fw : 1;
            const dx = init.left - fl;
            const dy = init.top - ft;
            const baseCs = getComputedStyle(cover);
            const baseRadius = parseFloat(baseCs.borderRadius) || 10;
            const baseBg = baseCs.backgroundColor;
            const curVisualRadius = curRadiusLayout > 0 ? curRadiusLayout * curScale : baseRadius * curScale;
            const targetVisualRadius = init.radius || baseRadius * targetScale;
            const iconFinal = svg ? svg.getBoundingClientRect().width : 0;
            const targetVisualIcon = iconFinal > 0 ?
                (init.iconSize || iconFinal * targetScale) : 0;
            const coverKf = [];
            const iconKf = [];
            for (let i = 0; i <= CLOSE_STEPS; i++) {
                const p = i / CLOSE_STEPS;
                const e = i === 0 ? 0 : i === CLOSE_STEPS ? 1 : CLOSE_EASE_FN(p);
                const s = lerp(curScale, targetScale, e);
                const visualRadius = lerp(curVisualRadius, targetVisualRadius, e);
                // 末段淡出封面，露出下方真实播放栏封面完成交接（避免落位时 2px 左右跳变）
                const fade = p <= 0.62 ? 1 : Math.max(0, 1 - (p - 0.62) / 0.38);
                coverKf.push({
                    offset: p,
                    transform: matrixOf(s, lerp(curTx, dx, e), lerp(curTy, dy, e)),
                    borderRadius: `${Math.max(0, visualRadius / s)}px`,
                    opacity: curOpacity * fade
                });
                if (svg && iconFinal > 0) {
                    const visualIcon = lerp(curVisualIcon, targetVisualIcon, e);
                    const k = visualIcon / (iconFinal * s);
                    iconKf.push({offset: p, transform: matrixOf(k, 0, 0)});
                }
            }
            closeAnims.push(cover.animate(coverKf, {
                duration: CLOSE_MS,
                easing: 'linear',
                fill: 'both'
            }));
            if (init.backgroundColor && init.backgroundColor !== baseBg) {
                closeAnims.push(cover.animate(
                    [{backgroundColor: curBg}, {backgroundColor: init.backgroundColor}],
                    {duration: CLOSE_MS, easing: CLOSE_EASE, fill: 'both'}
                ));
            }
            if (svg && iconFinal > 0) {
                closeAnims.push(svg.animate(iconKf, {
                    duration: CLOSE_MS,
                    easing: 'linear',
                    fill: 'both'
                }));
            }
        }
        if (bg) {
            closeAnims.push(bg.animate([{opacity: curBgOpacity}, {opacity: 0}], {
                duration: CLOSE_MS,
                easing: CLOSE_EASE,
                fill: 'both'
            }));
        }
        // 歌词文字、歌名歌手、右上角关闭按钮与右下角操作按钮随背景一起快速淡出，不参与封面 FLIP
        [closeButtonRef.current, actionsRef.current, sideRef.current].forEach(el => {
            if (!el) return;
            const curOp = parseFloat(getComputedStyle(el).opacity);
            el.style.pointerEvents = 'none';
            closeAnims.push(el.animate(
                [{opacity: Number.isFinite(curOp) ? curOp : 1}, {opacity: 0}],
                {duration: CLOSE_TEXT_MS, easing: CLOSE_EASE, fill: 'both'}
            ));
        });
        animsRef.current = closeAnims;
        closeTimerRef.current = window.setTimeout(() => {
            closeTimerRef.current = 0;
            onClose();
        }, CLOSE_MS + 10);
    };

    return (
        <div
            className={styles.lyricOverlay}
            data-sky-scrollbar-ignore-subtree=""
            onClick={handleClose}
        >
            <div className={styles.lyricBg} ref={bgRef} />
            <div className={styles.lyricContent} onClick={e => e.stopPropagation()}>
                <button ref={closeButtonRef} className={styles.lyricClose} onClick={handleClose} title={t('closeLyrics')}>
                    <CloseIcon size={16} />
                </button>
                {/* 右下角快捷操作：歌词翻译开关（仅外语可用）+ 桌面歌词开关 */}
                <div ref={actionsRef} className={styles.lyricActions}>
                    <button
                        type="button"
                        className={translationActive
                            ? `${styles.lyricAction} ${styles.lyricActionActive}`
                            : styles.lyricAction}
                        data-lyric-action="translate"
                        disabled={!lyricTranslationAvailable}
                        aria-pressed={translationActive}
                        aria-label={t('lyricTranslation')}
                        title={!lyricTranslationAvailable
                            ? t('lyricTranslationUnavailable')
                            : (translationVisible ? t('lyricTranslationOff') : t('lyricTranslationOn'))}
                        onClick={() => {
                            if (lyricTranslationAvailable && onToggleLyricTranslation) onToggleLyricTranslation();
                        }}
                    >
                        <TranslateIcon size={16} />
                    </button>
                    <button
                        type="button"
                        className={desktopLyrics
                            ? `${styles.lyricAction} ${styles.lyricActionActive}`
                            : styles.lyricAction}
                        data-lyric-action="desktop-lyrics"
                        aria-pressed={!!desktopLyrics}
                        aria-label={desktopLyrics ? t('desktopLyricsOff') : t('desktopLyricsOn')}
                        title={desktopLyrics ? t('desktopLyricsOff') : t('desktopLyricsOn')}
                        onClick={() => {
                            if (onToggleDesktopLyrics) onToggleDesktopLyrics();
                        }}
                    >
                        <LyricsIcon size={16} />
                    </button>
                </div>
                <div className={styles.lyricCoverWrap}>
                    <TrackCover
                        track={track}
                        className={styles.lyricCover}
                        iconSize={42}
                        ref={coverRef}
                    />
                </div>
                <div className={styles.lyricSide} ref={sideRef}>
                    <div className={styles.lyricTitle}>{track.title}</div>
                    <div className={styles.lyricArtist}>{displayArtist(intl, track.artist)}</div>
                    <div className={styles.lyricList} data-sky-scrollbar="none" ref={listRef}>
                        {lyrics.length > 0 ? (
                            // LRC 时间轴歌词：跟随播放定位高亮；翻译紧贴原歌词下方并同步高亮/随行滚动
                            lyrics.map((l, i) => {
                                const active = i === activeIndex;
                                const trans = translationLines[i];
                                return (
                                    <div key={i} className={styles.lyricItem}>
                                        <div className={active ?
                                            `${styles.lyricLine} ${styles.lyricLineActive}` :
                                            styles.lyricLine}
                                        >
                                            {l.text}
                                        </div>
                                        {trans ? (
                                            <div className={active ?
                                                `${styles.lyricLineTranslation} ${styles.lyricLineActive}` :
                                                styles.lyricLineTranslation}
                                            >
                                                {trans}
                                            </div>
                                        ) : null}
                                    </div>
                                );
                            })
                        ) : track.lyrics ? (
                            // 纯文本歌词（无 [mm:ss] 时间戳）：静态展示，不做高亮跟随
                            track.lyrics.split('\n').map((line, i) => (
                                <div key={i} className={styles.lyricItem}>
                                    <div className={styles.lyricLine}>{line}</div>
                                    {translationLines[i] ? (
                                        <div className={styles.lyricLineTranslation}>{translationLines[i]}</div>
                                    ) : null}
                                </div>
                            ))
                        ) : loading ? (
                            <div className={`${styles.lyricLine} ${styles.lyricLineActive}`}>
                                {t('lyricsLoading')}
                            </div>
                        ) : error ? (
                            <div className={`${styles.lyricLine} ${styles.lyricLineActive}`}>
                                {t('lyricsLoadFailed')}
                            </div>
                        ) : (
                            <div className={`${styles.lyricLine} ${styles.lyricLineActive}`}>{t('instrumental')}</div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};

export default injectIntl(LyricPage);