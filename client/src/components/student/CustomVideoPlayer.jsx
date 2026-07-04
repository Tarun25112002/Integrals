import {
  useState,
  useRef,
  useEffect,
  useCallback,
} from "react";
import YouTube from "react-youtube";

// Brand mark reused in the player chrome
const BrandMark = ({ className = "w-4 h-4" }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none">
    <path
      d="M7 4h10M7 20h10M15 4c-3 5.5-3 10.5 0 16M9 4c3 5.5 3 10.5 0 16"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
  </svg>
);

const fmt = (s) => {
  if (!Number.isFinite(s) || s < 0) s = 0;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  const mm = h > 0 ? String(m).padStart(2, "0") : String(m);
  return `${h > 0 ? h + ":" : ""}${mm}:${String(sec).padStart(2, "0")}`;
};

const RATES = [0.5, 1, 1.25, 1.5, 2];

/**
 * A fully custom video player that hides all native YouTube chrome
 * (controls, "More videos", Share, YouTube logo, title) by running the
 * IFrame API with controls:0 and rendering our own branded controls.
 *
 * Works for both YouTube embeds and direct mp4 sources.
 *
 * Props:
 *  - playerData: { playerType:'youtube', videoId } | { playerType:'video', src } | null
 *  - title: string shown in the branded top bar
 *  - startTime: seconds to resume from on load
 *  - playbackRate + onPlaybackRateChange
 *  - onReady(api) — api = { getCurrentTime, getDuration, seekTo }
 *  - onEnded()
 */
const CustomVideoPlayer = ({
  playerData,
  title,
  startTime = 0,
  playbackRate = 1,
  onPlaybackRateChange,
  onReady,
  onEnded,
}) => {
  const type = playerData?.playerType;

  const containerRef = useRef(null);
  const ytRef = useRef(null);
  const videoRef = useRef(null);
  const pollRef = useRef(null);
  const hideTimerRef = useRef(null);
  const startedRef = useRef(false);

  const [isReady, setIsReady] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isEnded, setIsEnded] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [showControls, setShowControls] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showRates, setShowRates] = useState(false);

  // --- Low-level accessors that branch on the active player type ---
  const getCT = useCallback(() => {
    if (type === "youtube") {
      try {
        return ytRef.current?.getCurrentTime?.() ?? 0;
      } catch {
        return 0;
      }
    }
    return videoRef.current?.currentTime ?? 0;
  }, [type]);

  const getDur = useCallback(() => {
    if (type === "youtube") {
      try {
        return ytRef.current?.getDuration?.() ?? 0;
      } catch {
        return 0;
      }
    }
    return videoRef.current?.duration ?? 0;
  }, [type]);

  const seek = useCallback(
    (t) => {
      const clamped = Math.max(0, t);
      if (type === "youtube") {
        try {
          ytRef.current?.seekTo?.(clamped, true);
        } catch {
          /* ignore */
        }
      } else if (videoRef.current) {
        videoRef.current.currentTime = clamped;
      }
      setCurrent(clamped);
      if (clamped < (getDur() || Infinity)) setIsEnded(false);
    },
    [type, getDur]
  );

  const play = useCallback(() => {
    if (type === "youtube") ytRef.current?.playVideo?.();
    else videoRef.current?.play?.();
  }, [type]);

  const pause = useCallback(() => {
    if (type === "youtube") ytRef.current?.pauseVideo?.();
    else videoRef.current?.pause?.();
  }, [type]);

  const togglePlay = useCallback(() => {
    if (isEnded) {
      seek(0);
      play();
      return;
    }
    if (isPlaying) pause();
    else play();
  }, [isEnded, isPlaying, seek, play, pause]);

  const applyRate = useCallback(
    (r) => {
      if (type === "youtube") {
        try {
          ytRef.current?.setPlaybackRate?.(r);
        } catch {
          /* ignore */
        }
      } else if (videoRef.current) {
        videoRef.current.playbackRate = r;
      }
    },
    [type]
  );

  const applyVolume = useCallback(
    (v, m) => {
      if (type === "youtube") {
        try {
          if (m || v === 0) ytRef.current?.mute?.();
          else ytRef.current?.unMute?.();
          ytRef.current?.setVolume?.(Math.round(v * 100));
        } catch {
          /* ignore */
        }
      } else if (videoRef.current) {
        videoRef.current.muted = m || v === 0;
        videoRef.current.volume = v;
      }
    },
    [type]
  );

  // Keep playback rate in sync with the prop
  useEffect(() => {
    if (isReady) applyRate(playbackRate);
  }, [playbackRate, isReady, applyRate]);

  // Poll position while ready (drives the scrubber for both player types)
  useEffect(() => {
    if (!isReady) return;
    pollRef.current = setInterval(() => {
      setCurrent(getCT());
      const d = getDur();
      if (d && Number.isFinite(d)) setDuration(d);
    }, 250);
    return () => clearInterval(pollRef.current);
  }, [isReady, getCT, getDur]);

  // Auto-hide the control bar during playback
  const nudgeControls = useCallback(() => {
    setShowControls(true);
    clearTimeout(hideTimerRef.current);
    hideTimerRef.current = setTimeout(() => {
      // Only hide while actively playing
      setShowControls((prev) => (isPlaying && !isEnded ? false : prev));
    }, 2600);
  }, [isPlaying, isEnded]);

  useEffect(() => {
    if (!isPlaying || isEnded) {
      clearTimeout(hideTimerRef.current);
      setShowControls(true);
    }
  }, [isPlaying, isEnded]);

  // Track fullscreen state changes (Esc, etc.)
  useEffect(() => {
    const onFsChange = () =>
      setIsFullscreen(document.fullscreenElement === containerRef.current);
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const toggleFullscreen = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen?.();
    } else {
      el.requestFullscreen?.();
    }
  }, []);

  const toggleMute = useCallback(() => {
    const next = !muted;
    setMuted(next);
    applyVolume(volume, next);
  }, [muted, volume, applyVolume]);

  const changeVolume = useCallback(
    (v) => {
      setVolume(v);
      const m = v === 0;
      setMuted(m);
      applyVolume(v, m);
    },
    [applyVolume]
  );

  const changeRate = useCallback(
    (r) => {
      applyRate(r);
      onPlaybackRateChange?.(r);
      setShowRates(false);
    },
    [applyRate, onPlaybackRateChange]
  );

  // --- YouTube wiring ---
  const handleYtReady = useCallback(
    (e) => {
      ytRef.current = e.target;
      setIsReady(true);
      setDuration(e.target.getDuration?.() || 0);
      try {
        e.target.setPlaybackRate(playbackRate);
      } catch {
        /* ignore */
      }
      if (startTime > 1) {
        try {
          e.target.seekTo(startTime, true);
        } catch {
          /* ignore */
        }
      }
      onReady?.({
        getCurrentTime: getCT,
        getDuration: getDur,
        seekTo: seek,
      });
    },
    [playbackRate, startTime, onReady, getCT, getDur, seek]
  );

  const handleYtState = useCallback(
    (e) => {
      const s = e.data; // -1 unstarted, 0 ended, 1 playing, 2 paused, 3 buffering, 5 cued
      if (s === 1) {
        startedRef.current = true;
        setIsPlaying(true);
        setIsEnded(false);
        setIsBuffering(false);
        nudgeControls();
      } else if (s === 2) {
        setIsPlaying(false);
        setIsBuffering(false);
      } else if (s === 3) {
        setIsBuffering(true);
      } else if (s === 0) {
        setIsPlaying(false);
        setIsEnded(true);
        setIsBuffering(false);
        onEnded?.();
      }
    },
    [nudgeControls, onEnded]
  );

  // --- mp4 wiring ---
  const handleVideoLoaded = useCallback(
    (e) => {
      const el = e.target;
      el.playbackRate = playbackRate;
      setIsReady(true);
      setDuration(el.duration || 0);
      if (startTime > 1 && (!el.duration || startTime < el.duration - 1)) {
        el.currentTime = startTime;
      }
      onReady?.({
        getCurrentTime: getCT,
        getDuration: getDur,
        seekTo: seek,
      });
    },
    [playbackRate, startTime, onReady, getCT, getDur, seek]
  );

  const pct = duration > 0 ? Math.min(100, (current / duration) * 100) : 0;

  // Placeholder when no lecture is selected
  if (!playerData) {
    return (
      <div className="relative aspect-video bg-slate-900 flex items-center justify-center">
        <div className="text-center">
          <svg
            className="w-16 h-16 mx-auto mb-4 text-slate-600"
            fill="currentColor"
            viewBox="0 0 24 24"
          >
            <path d="M8 5v14l11-7z" />
          </svg>
          <p className="text-slate-400">Select a lecture to start</p>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      onMouseMove={nudgeControls}
      onMouseLeave={() => isPlaying && !isEnded && setShowControls(false)}
      className={`relative bg-black overflow-hidden select-none ${
        isFullscreen ? "w-screen h-screen" : "aspect-video"
      }`}
    >
      {/* --- The video surface --- */}
      {type === "youtube" ? (
        <YouTube
          videoId={playerData.videoId}
          className="absolute inset-0 w-full h-full"
          iframeClassName="w-full h-full pointer-events-none"
          opts={{
            height: "100%",
            width: "100%",
            playerVars: {
              autoplay: 0,
              controls: 0,
              modestbranding: 1,
              rel: 0,
              iv_load_policy: 3,
              showinfo: 0,
              disablekb: 1,
              fs: 0,
              playsinline: 1,
              color: "white",
              origin:
                typeof window !== "undefined"
                  ? window.location.origin
                  : undefined,
            },
          }}
          onReady={handleYtReady}
          onStateChange={handleYtState}
        />
      ) : (
        <video
          ref={videoRef}
          src={playerData.src}
          playsInline
          className="absolute inset-0 w-full h-full"
          onLoadedMetadata={handleVideoLoaded}
          onPlay={() => {
            setIsPlaying(true);
            setIsEnded(false);
            nudgeControls();
          }}
          onPause={() => setIsPlaying(false)}
          onWaiting={() => setIsBuffering(true)}
          onPlaying={() => setIsBuffering(false)}
          onEnded={() => {
            setIsPlaying(false);
            setIsEnded(true);
            onEnded?.();
          }}
        />
      )}

      {/* --- Click layer: toggle play/pause anywhere on the video --- */}
      <button
        type="button"
        onClick={togglePlay}
        onDoubleClick={toggleFullscreen}
        aria-label={isPlaying ? "Pause" : "Play"}
        className="absolute inset-0 z-10 w-full h-full cursor-pointer"
      />

      {/* --- Opaque branded poster: shown whenever the video is not actively
              playing. This fully hides YouTube's paused overlays (title,
              Share, "More videos" grid, channel avatar, YouTube logo). --- */}
      {!isPlaying && !isBuffering && (
        <button
          type="button"
          onClick={togglePlay}
          aria-label={isEnded ? "Replay" : "Play"}
          className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 bg-slate-900 text-white group/poster"
        >
          <span className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(79,70,229,0.18),transparent_60%)]" />
          <span className="relative flex items-center gap-1.5 text-sm font-semibold text-white/70">
            <BrandMark className="w-4 h-4 text-indigo-400" />
            Integrals
          </span>
          <span className="relative w-16 h-16 rounded-full bg-indigo-600 flex items-center justify-center shadow-lg shadow-indigo-900/40 group-hover/poster:bg-indigo-500 group-hover/poster:scale-105 transition-all">
            {isEnded ? (
              <svg className="w-8 h-8 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                />
              </svg>
            ) : (
              <svg className="w-8 h-8 text-white ml-1" fill="currentColor" viewBox="0 0 24 24">
                <path d="M8 5v14l11-7z" />
              </svg>
            )}
          </span>
          {title && (
            <span className="relative text-sm text-white/85 font-medium max-w-md text-center px-6 truncate">
              {title}
            </span>
          )}
          <span className="relative text-xs text-white/40">
            {isEnded ? "Click to replay" : "Click to play"}
          </span>
        </button>
      )}

      {/* --- Branded top chrome (opaque: masks the native title/share overlay
              that YouTube shows on hover during playback) --- */}
      {isPlaying && (
        <>
          <div
            className={`absolute top-0 inset-x-0 z-30 h-12 px-4 flex items-center gap-2 bg-slate-900 pointer-events-none transition-opacity duration-300 ${
              showControls ? "opacity-100" : "opacity-0"
            }`}
          >
            <span className="flex items-center gap-1.5 text-white font-semibold text-sm flex-shrink-0">
              <BrandMark className="w-4 h-4 text-indigo-400" />
              Integrals
            </span>
            {title && (
              <>
                <span className="text-white/30">|</span>
                <span className="text-white/80 text-xs truncate">{title}</span>
              </>
            )}
          </div>
          <div
            className={`absolute top-12 inset-x-0 z-30 h-5 bg-gradient-to-b from-slate-900 to-transparent pointer-events-none transition-opacity duration-300 ${
              showControls ? "opacity-100" : "opacity-0"
            }`}
          />
        </>
      )}

      {/* --- Buffering spinner --- */}
      {isBuffering && !isEnded && (
        <div className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none bg-slate-900/60">
          <div className="w-12 h-12 border-[3px] border-white/25 border-t-white rounded-full animate-spin" />
        </div>
      )}

      {/* --- Bottom control bar --- */}
      <div
        className={`absolute bottom-0 inset-x-0 z-40 px-3 pb-2 pt-8 bg-gradient-to-t from-black/90 via-black/45 to-transparent transition-opacity duration-300 ${
          showControls || !isPlaying ? "opacity-100" : "opacity-0 pointer-events-none"
        }`}
      >
        {/* Scrubber */}
        <div className="relative h-4 flex items-center group/scrub mb-1">
          <div className="absolute inset-x-0 h-1.5 rounded-full bg-white/25" />
          <div
            className="absolute left-0 h-1.5 rounded-full bg-indigo-500"
            style={{ width: `${pct}%` }}
          />
          <div
            className="absolute w-3 h-3 rounded-full bg-white shadow -translate-x-1/2 opacity-0 group-hover/scrub:opacity-100 transition-opacity"
            style={{ left: `${pct}%` }}
          />
          <input
            type="range"
            min={0}
            max={duration || 0}
            step="0.1"
            value={Math.min(current, duration || 0)}
            onChange={(e) => seek(Number(e.target.value))}
            aria-label="Seek"
            className="absolute inset-0 w-full h-4 opacity-0 cursor-pointer"
          />
        </div>

        {/* Buttons row */}
        <div className="flex items-center gap-2 text-white">
          <button
            type="button"
            onClick={togglePlay}
            aria-label={isPlaying ? "Pause" : "Play"}
            className="p-1 hover:text-indigo-300 transition-colors"
          >
            {isPlaying ? (
              <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                <path d="M6 4h4v16H6zM14 4h4v16h-4z" />
              </svg>
            ) : (
              <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                <path d="M8 5v14l11-7z" />
              </svg>
            )}
          </button>

          {/* Volume */}
          <div className="flex items-center gap-1.5 group/vol">
            <button
              type="button"
              onClick={toggleMute}
              aria-label={muted ? "Unmute" : "Mute"}
              className="p-1 hover:text-indigo-300 transition-colors"
            >
              {muted || volume === 0 ? (
                <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M16.5 12A4.5 4.5 0 0014.9 8.6l1.4-1.4A6.5 6.5 0 0118.5 12a6.5 6.5 0 01-2.2 4.8l-1.4-1.4A4.5 4.5 0 0016.5 12zM3 9v6h4l5 5V4L7 9H3z" opacity="0.9" />
                  <path d="M19 5L5 19" stroke="currentColor" strokeWidth="1.6" />
                </svg>
              ) : volume < 0.5 ? (
                <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M3 9v6h4l5 5V4L7 9H3zm11.5 3A4.5 4.5 0 0013 8.6v6.8A4.5 4.5 0 0014.5 12z" />
                </svg>
              ) : (
                <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0015 8.6v6.8A4.5 4.5 0 0016.5 12zM14 3.2v2.1a6.5 6.5 0 010 13.4v2.1a8.5 8.5 0 000-17.6z" />
                </svg>
              )}
            </button>
            <div className="w-0 group-hover/vol:w-16 overflow-hidden transition-all duration-200">
              <input
                type="range"
                min={0}
                max={1}
                step="0.05"
                value={muted ? 0 : volume}
                onChange={(e) => changeVolume(Number(e.target.value))}
                aria-label="Volume"
                className="w-16 h-1 accent-indigo-500 cursor-pointer"
              />
            </div>
          </div>

          {/* Time */}
          <span className="text-xs tabular-nums text-white/90 ml-0.5">
            {fmt(current)} <span className="text-white/50">/ {fmt(duration)}</span>
          </span>

          <div className="flex-1" />

          {/* Playback speed */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowRates((v) => !v)}
              className="px-2 py-0.5 text-xs font-semibold rounded hover:bg-white/15 transition-colors"
            >
              {playbackRate}x
            </button>
            {showRates && (
              <div className="absolute bottom-9 right-0 bg-slate-900/95 backdrop-blur rounded-lg py-1 ring-1 ring-white/10 shadow-xl">
                {RATES.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => changeRate(r)}
                    className={`block w-full text-left px-4 py-1 text-xs whitespace-nowrap transition-colors ${
                      playbackRate === r
                        ? "text-indigo-400 font-semibold"
                        : "text-white/80 hover:bg-white/10"
                    }`}
                  >
                    {r}x {r === 1 ? "(Normal)" : ""}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Fullscreen */}
          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label="Fullscreen"
            className="p-1 hover:text-indigo-300 transition-colors"
          >
            {isFullscreen ? (
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M9 9L4 4m0 0v4m0-4h4m7 5l5-5m0 0v4m0-4h-4M9 15l-5 5m0 0v-4m0 4h4m7-5l5 5m0 0v-4m0 4h-4"
                />
              </svg>
            ) : (
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M4 8V4m0 0h4M4 4l5 5m11-5v4m0-4h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5l-5-5m5 5v-4m0 4h-4"
                />
              </svg>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};

export default CustomVideoPlayer;
