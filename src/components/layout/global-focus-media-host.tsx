"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Play,
  Pause,
  X,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  ExternalLink,
  SkipBack,
  SkipForward,
  Music,
  Cloud,
  HardDrive,
  AlertTriangle,
} from "lucide-react";
import { useFocusMediaStore } from "@/features/pomodoro/store/use-focus-media-store";
import { usePomodoroStore } from "@/features/pomodoro/store/use-pomodoro-store";
import { useAmbientAudioStore } from "@/features/pomodoro/store/use-ambient-audio-store";
import {
  formatAudioDuration,
  getUploadedAudioBlob,
} from "@/features/pomodoro/lib/local-audio-library";
import { cn } from "@/lib/utils";

function mapYouTubeErrorCode(code: unknown): string | null {
  const num = typeof code === "number" ? code : Number(code);
  if (!Number.isFinite(num)) return null;
  if (num === 101 || num === 150) {
    return "Chủ video không cho phép phát nhúng ngoài YouTube (Mã 101/150). Hãy thử kênh khác hoặc mở trực tiếp trên YouTube.";
  }
  if (num === 100) {
    return "Video không tồn tại, đã bị xóa hoặc đang ở chế độ Riêng tư (Mã 100).";
  }
  if (num === 153) {
    return "Cấu hình trình phát nhúng bị từ chối (Mã 153). Vui lòng mở trực tiếp trên YouTube.";
  }
  if (num === 2 || num === 5) {
    return `Trình phát YouTube gặp lỗi tải video (Mã ${num}).`;
  }
  return `Không thể phát video YouTube này (Mã lỗi ${num}).`;
}

/**
 * Persistent media host mounted once inside `WorkspaceLayout`.
 * Keeps YouTube iframe, SoundCloud widget iframe, and local IndexedDB `<audio>`
 * alive continuously across route transitions without reloading or interrupting audio.
 */
export function GlobalFocusMediaHost() {
  const pathname = usePathname();
  const activeTrack = useFocusMediaStore((s) => s.activeTrack);
  const isPaused = useFocusMediaStore((s) => s.isPaused);
  const volume = useFocusMediaStore((s) => s.volume);
  const isMuted = useFocusMediaStore((s) => s.isMuted);
  const isExpanded = useFocusMediaStore((s) => s.isExpanded);
  const currentTimeSec = useFocusMediaStore((s) => s.currentTimeSec);
  const durationSec = useFocusMediaStore((s) => s.durationSec);
  const errorMessage = useFocusMediaStore((s) => s.errorMessage);
  const commandSeq = useFocusMediaStore((s) => s.commandSeq);
  const lastCommand = useFocusMediaStore((s) => s.lastCommand);

  const youtubePresetsCount = useFocusMediaStore((s) => s.youtubePresets.length);
  const soundcloudPresetsCount = useFocusMediaStore((s) => s.soundcloudPresets.length);
  const uploadedTracksCount = useFocusMediaStore((s) => s.uploadedTracks.length);
  const hydratePrefs = useFocusMediaStore((s) => s.hydratePrefs);
  const hydratePresets = useFocusMediaStore((s) => s.hydratePresets);
  const hydrateUploads = useFocusMediaStore((s) => s.hydrateUploads);
  const togglePlayPause = useFocusMediaStore((s) => s.togglePlayPause);
  const pauseTrack = useFocusMediaStore((s) => s.pauseTrack);
  const resumeTrack = useFocusMediaStore((s) => s.resumeTrack);
  const setVolume = useFocusMediaStore((s) => s.setVolume);
  const toggleMute = useFocusMediaStore((s) => s.toggleMute);
  const setIsExpanded = useFocusMediaStore((s) => s.setIsExpanded);
  const stopTrack = useFocusMediaStore((s) => s.stopTrack);
  const playNextTrack = useFocusMediaStore((s) => s.playNextTrack);
  const playPrevTrack = useFocusMediaStore((s) => s.playPrevTrack);
  const handleTrackEnded = useFocusMediaStore((s) => s.handleTrackEnded);
  const setPlaybackState = useFocusMediaStore((s) => s.setPlaybackState);
  const setProgress = useFocusMediaStore((s) => s.setProgress);
  const setErrorMessage = useFocusMediaStore((s) => s.setErrorMessage);

  const timerMode = usePomodoroStore((s) => s.mode);
  const timerStatus = usePomodoroStore((s) => s.status);
  const autoPauseOnBreak = usePomodoroStore((s) => s.studioPrefs.autoPauseAmbientOnBreak);
  const ambientPlaying = useAmbientAudioStore((s) => s.isPlaying);

  const iframeRef = React.useRef<HTMLIFrameElement | null>(null);
  const audioRef = React.useRef<HTMLAudioElement | null>(null);
  const objectUrlRef = React.useRef<string | null>(null);
  const volumeRef = React.useRef(volume);
  const mutedRef = React.useRef(isMuted);
  volumeRef.current = volume;
  mutedRef.current = isMuted;

  const autoPausedForBreakRef = React.useRef(false);
  const prevTimerModeRef = React.useRef(timerMode);
  const lastHandledCommandSeqRef = React.useRef(0);
  const lastEndedTrackIdRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    lastEndedTrackIdRef.current = null;
  }, [activeTrack?.id]);

  React.useEffect(() => {
    hydratePrefs();
    hydratePresets();
    void hydrateUploads();
  }, [hydratePrefs, hydratePresets, hydrateUploads]);

  const sendYouTubeCommand = React.useCallback((func: string, args: unknown[] = []) => {
    iframeRef.current?.contentWindow?.postMessage(
      JSON.stringify({ event: "command", func, args }),
      "https://www.youtube.com"
    );
  }, []);

  const sendSoundCloudCommand = React.useCallback((method: string, value?: unknown) => {
    const payload = value === undefined ? { method } : { method, value };
    iframeRef.current?.contentWindow?.postMessage(
      JSON.stringify(payload),
      "https://w.soundcloud.com"
    );
  }, []);

  // Load IndexedDB blob into <audio> when an uploaded track is selected
  React.useEffect(() => {
    const audioEl = audioRef.current;
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }

    if (!activeTrack || activeTrack.source !== "upload" || !activeTrack.uploadId) {
      if (audioEl) {
        audioEl.pause();
        audioEl.removeAttribute("src");
        audioEl.load();
      }
      return;
    }

    let cancelled = false;
    const uploadId = activeTrack.uploadId;

    void (async () => {
      const blob = await getUploadedAudioBlob(uploadId);
      if (cancelled || !audioRef.current) return;
      if (!blob) {
        setErrorMessage("Không tìm thấy tệp nhạc trong bộ nhớ trình duyệt.");
        setPlaybackState(true);
        return;
      }

      const url = URL.createObjectURL(blob);
      objectUrlRef.current = url;
      const el = audioRef.current;
      el.src = url;
      el.volume = (mutedRef.current ? 0 : volumeRef.current) / 100;
      el.muted = mutedRef.current;
      setErrorMessage(null);
      try {
        await el.play();
        if (!cancelled) setPlaybackState(false);
      } catch {
        if (!cancelled) setPlaybackState(true);
      }
    })();

    return () => {
      cancelled = true;
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
    };
  }, [activeTrack, setErrorMessage, setPlaybackState]);

  // Execute store commands on the active player instance
  React.useEffect(() => {
    if (!activeTrack || !lastCommand || commandSeq === lastHandledCommandSeqRef.current) {
      return;
    }
    lastHandledCommandSeqRef.current = commandSeq;
    const effectiveVol = isMuted ? 0 : volume;

    if (activeTrack.source === "youtube") {
      if (lastCommand.type === "play") sendYouTubeCommand("playVideo");
      if (lastCommand.type === "pause") sendYouTubeCommand("pauseVideo");
      if (lastCommand.type === "restart") {
        lastEndedTrackIdRef.current = null;
        sendYouTubeCommand("seekTo", [0, true]);
        sendYouTubeCommand("playVideo");
      }
      if (lastCommand.type === "volume") {
        sendYouTubeCommand("setVolume", [effectiveVol]);
        sendYouTubeCommand(effectiveVol > 0 ? "unMute" : "mute");
      }
    } else if (activeTrack.source === "soundcloud") {
      if (lastCommand.type === "play") sendSoundCloudCommand("play");
      if (lastCommand.type === "pause") sendSoundCloudCommand("pause");
      if (lastCommand.type === "restart") {
        lastEndedTrackIdRef.current = null;
        sendSoundCloudCommand("seekTo", 0);
        sendSoundCloudCommand("play");
      }
      if (lastCommand.type === "volume") {
        sendSoundCloudCommand("setVolume", effectiveVol);
      }
    } else if (activeTrack.source === "upload" && audioRef.current) {
      const el = audioRef.current;
      if (lastCommand.type === "play") {
        el.play().catch(() => setPlaybackState(true));
      } else if (lastCommand.type === "pause") {
        el.pause();
      } else if (lastCommand.type === "restart") {
        lastEndedTrackIdRef.current = null;
        el.currentTime = 0;
        el.play().catch(() => setPlaybackState(true));
      } else if (lastCommand.type === "volume") {
        el.volume = effectiveVol / 100;
        el.muted = isMuted;
      } else if (lastCommand.type === "seek" && typeof lastCommand.value === "number") {
        el.currentTime = Math.max(0, lastCommand.value);
      }
    }
  }, [
    activeTrack,
    commandSeq,
    lastCommand,
    isMuted,
    volume,
    sendYouTubeCommand,
    sendSoundCloudCommand,
    setPlaybackState,
  ]);

  // Keep <audio> mute/volume synced on prefs hydration
  React.useEffect(() => {
    if (!audioRef.current) return;
    audioRef.current.volume = (isMuted ? 0 : volume) / 100;
    audioRef.current.muted = isMuted;
  }, [volume, isMuted]);

  // Listen to YouTube & SoundCloud postMessage events
  React.useEffect(() => {
    if (!activeTrack || activeTrack.source === "upload") return;

    const handleMessage = (event: MessageEvent) => {
      if (
        activeTrack.source === "youtube" &&
        (event.origin === "https://www.youtube.com" ||
          event.origin === "https://www.youtube-nocookie.com")
      ) {
        try {
          const data = typeof event.data === "string" ? JSON.parse(event.data) : event.data;
          if (data?.event === "onReady" || data?.event === "initialDelivery") {
            setErrorMessage(null);
            sendYouTubeCommand("setVolume", [mutedRef.current ? 0 : volumeRef.current]);
          }
          if (data?.event === "infoDelivery" && data?.info) {
            if (typeof data.info.playerState === "number") {
              if (data.info.playerState === 1) {
                lastEndedTrackIdRef.current = null;
                setPlaybackState(false);
                setErrorMessage(null);
              } else if (data.info.playerState === 2) {
                setPlaybackState(true);
              } else if (
                data.info.playerState === 0 &&
                lastEndedTrackIdRef.current !== activeTrack.id
              ) {
                lastEndedTrackIdRef.current = activeTrack.id;
                handleTrackEnded();
              }
            }
            if (data.info.error !== undefined) {
              const msg = mapYouTubeErrorCode(data.info.error);
              if (msg) setErrorMessage(msg);
            }
          } else if (data?.event === "onStateChange" && typeof data?.info === "number") {
            if (data.info === 1) {
              lastEndedTrackIdRef.current = null;
              setPlaybackState(false);
              setErrorMessage(null);
            } else if (data.info === 2) {
              setPlaybackState(true);
            } else if (data.info === 0 && lastEndedTrackIdRef.current !== activeTrack.id) {
              lastEndedTrackIdRef.current = activeTrack.id;
              handleTrackEnded();
            }
          } else if (data?.event === "onError") {
            const msg = mapYouTubeErrorCode(data?.info);
            if (msg) setErrorMessage(msg);
          }
        } catch {
          // ignore non-JSON messages
        }
      } else if (
        activeTrack.source === "soundcloud" &&
        event.origin === "https://w.soundcloud.com"
      ) {
        try {
          const data = typeof event.data === "string" ? JSON.parse(event.data) : event.data;
          if (data?.method === "ready") {
            setErrorMessage(null);
            sendSoundCloudCommand("setVolume", mutedRef.current ? 0 : volumeRef.current);
          } else if (data?.method === "play") {
            lastEndedTrackIdRef.current = null;
            setPlaybackState(false);
            setErrorMessage(null);
          } else if (data?.method === "pause") {
            setPlaybackState(true);
          } else if (
            data?.method === "finish" &&
            lastEndedTrackIdRef.current !== activeTrack.id
          ) {
            lastEndedTrackIdRef.current = activeTrack.id;
            handleTrackEnded();
          } else if (data?.method === "error") {
            setErrorMessage(
              "Không thể phát liên kết SoundCloud này. Hãy kiểm tra track có cho phép nhúng hoặc mở trực tiếp."
            );
          }
        } catch {
          // ignore non-JSON messages
        }
      }
    };

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [
    activeTrack,
    sendYouTubeCommand,
    sendSoundCloudCommand,
    handleTrackEnded,
    setErrorMessage,
    setPlaybackState,
  ]);

  // Auto-pause active media when Pomodoro enters break, auto-resume when work restarts
  React.useEffect(() => {
    const prevMode = prevTimerModeRef.current;
    prevTimerModeRef.current = timerMode;

    if (!activeTrack || !autoPauseOnBreak) {
      if (!autoPauseOnBreak) autoPausedForBreakRef.current = false;
      return;
    }

    const isBreak = timerMode === "short_break" || timerMode === "long_break";
    const wasBreak = prevMode === "short_break" || prevMode === "long_break";

    if (isBreak && !isPaused) {
      pauseTrack();
      autoPausedForBreakRef.current = true;
    } else if (
      !isBreak &&
      wasBreak &&
      timerStatus === "running" &&
      autoPausedForBreakRef.current
    ) {
      resumeTrack();
      autoPausedForBreakRef.current = false;
    }
  }, [timerMode, timerStatus, autoPauseOnBreak, activeTrack, isPaused, pauseTrack, resumeTrack]);

  if (!activeTrack) {
    return null;
  }

  const isOnPomodoro = pathname.startsWith("/pomodoro");
  const hideDockChrome = isOnPomodoro && !isExpanded;
  const isMobilePillPresent = !isOnPomodoro && (timerStatus !== "idle" || ambientPlaying);
  const isEmbedSource =
    activeTrack.source === "youtube" || activeTrack.source === "soundcloud";
  const activeListCount =
    activeTrack.source === "youtube"
      ? youtubePresetsCount
      : activeTrack.source === "soundcloud"
        ? soundcloudPresetsCount
        : uploadedTracksCount;
  const canSkipTracks = activeListCount >= 2;

  const accentBadge =
    activeTrack.source === "youtube"
      ? "bg-rose-600 hover:bg-rose-700"
      : activeTrack.source === "soundcloud"
        ? "bg-orange-500 hover:bg-orange-600"
        : "bg-indigo-600 hover:bg-indigo-700";

  const SourceIcon =
    activeTrack.source === "youtube"
      ? Music
      : activeTrack.source === "soundcloud"
        ? Cloud
        : HardDrive;

  const sourceTextColor =
    activeTrack.source === "youtube"
      ? "text-rose-500"
      : activeTrack.source === "soundcloud"
        ? "text-orange-500"
        : "text-indigo-500";

  const externalLabel =
    activeTrack.source === "youtube" ? "Mở trên YouTube" : "Mở trên SoundCloud";

  return (
    <div
      role="region"
      aria-label="Trình phát nhạc tập trung xuyên trang"
      className={cn(
        hideDockChrome
          ? "fixed bottom-0 left-0 w-0 h-0 overflow-hidden opacity-0 pointer-events-none"
          : cn(
              "fixed left-3 right-[4.5rem] md:absolute md:left-6 md:right-auto md:bottom-6 md:w-[340px] z-40 rounded-xl border border-border/80 bg-card/95 backdrop-blur-xl shadow-2xl overflow-hidden transition-all",
              isMobilePillPresent
                ? "bottom-[calc(8.6rem+env(safe-area-inset-bottom))]"
                : "bottom-[calc(4.75rem+env(safe-area-inset-bottom))]"
            )
      )}
    >
      {/* Hidden native HTML5 audio element for offline uploaded tracks */}
      <audio
        ref={audioRef}
        className="hidden"
        preload="auto"
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          setProgress(el.currentTime, el.duration);
        }}
        onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          setProgress(el.currentTime, el.duration);
        }}
        onEnded={() => {
          handleTrackEnded();
        }}
        onError={() => {
          setErrorMessage("Không thể giải mã hoặc phát tệp nhạc này.");
          setPlaybackState(true);
        }}
      />

      {/* Compact Control Header */}
      {!hideDockChrome && (
        <div className="flex items-center justify-between gap-2 px-3 py-2 bg-card/95 text-xs">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            {canSkipTracks && (
              <button
                type="button"
                onClick={playPrevTrack}
                className="p-1 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted transition-colors shrink-0"
                title="Bài trước"
                aria-label="Bài trước"
              >
                <SkipBack className="h-3.5 w-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={togglePlayPause}
              className={cn(
                "h-7 w-7 rounded-full text-white flex items-center justify-center shrink-0 transition-colors shadow-xs",
                accentBadge
              )}
              title={isPaused ? "Tiếp tục phát" : "Tạm dừng"}
              aria-label={isPaused ? "Tiếp tục phát nhạc" : "Tạm dừng nhạc"}
            >
              {isPaused ? (
                <Play className="h-3.5 w-3.5 fill-white ml-0.5" />
              ) : (
                <Pause className="h-3.5 w-3.5 fill-white" />
              )}
            </button>

            {canSkipTracks && (
              <button
                type="button"
                onClick={playNextTrack}
                className="p-1 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted transition-colors shrink-0"
                title="Bài tiếp theo"
                aria-label="Bài tiếp theo"
              >
                <SkipForward className="h-3.5 w-3.5" />
              </button>
            )}

            <div className="min-w-0 flex-1">
              <Link
                href="/pomodoro"
                className="flex items-center gap-1.5 hover:opacity-80 transition-opacity min-w-0"
                title="Mở Focus Studio"
              >
                <SourceIcon
                  className={cn("h-3 w-3 shrink-0", sourceTextColor, !isPaused && "animate-pulse")}
                />
                <span className="font-semibold text-[11px] text-foreground truncate">
                  {activeTrack.label}
                </span>
              </Link>

              <div className="flex items-center gap-1.5 mt-0.5">
                {activeTrack.source === "upload" ? (
                  <span className="text-[10px] font-mono text-muted-foreground tabular-nums">
                    {formatAudioDuration(currentTimeSec)} / {formatAudioDuration(durationSec)}
                  </span>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={toggleMute}
                      className="text-muted-foreground hover:text-foreground shrink-0"
                      aria-label={isMuted ? "Bật tiếng" : "Tắt tiếng"}
                    >
                      {isMuted || volume === 0 ? (
                        <VolumeX className="h-3 w-3 text-destructive" />
                      ) : (
                        <Volume2 className="h-3 w-3" />
                      )}
                    </button>
                    <input
                      type="range"
                      min="0"
                      max="100"
                      step="5"
                      value={isMuted ? 0 : volume}
                      aria-label="Âm lượng nhạc tập trung"
                      onChange={(e) => setVolume(Number(e.target.value))}
                      className="w-16 sm:w-20 h-1 bg-secondary rounded-lg appearance-none cursor-pointer accent-primary"
                    />
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            {activeTrack.url && (
              <a
                href={activeTrack.url}
                target="_blank"
                rel="noopener noreferrer"
                className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                title={externalLabel}
                aria-label={externalLabel}
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
            {isEmbedSource && (
              <button
                type="button"
                onClick={() => setIsExpanded(!isExpanded)}
                className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                title={isExpanded ? "Thu nhỏ (chỉ nghe nhạc)" : "Mở khung phát"}
                aria-label={isExpanded ? "Thu nhỏ trình phát" : "Mở rộng trình phát"}
              >
                {isExpanded ? (
                  <Minimize2 className="h-3.5 w-3.5" />
                ) : (
                  <Maximize2 className="h-3.5 w-3.5" />
                )}
              </button>
            )}
            <button
              type="button"
              onClick={stopTrack}
              className="p-1 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
              title="Dừng hẳn và đóng trình phát"
              aria-label="Dừng nhạc tập trung"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {!hideDockChrome && errorMessage && (
        <div
          role="alert"
          className="flex flex-col gap-1 px-3 py-2 bg-destructive/10 border-t border-destructive/20 text-[11px] text-destructive"
        >
          <div className="flex items-start gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
            <span className="leading-snug">{errorMessage}</span>
          </div>
          {activeTrack.url && (
            <a
              href={activeTrack.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold underline w-fit hover:opacity-80"
            >
              <span>{externalLabel}</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      )}

      {/* Always-mounted YouTube / SoundCloud iframe (never unmounts when switching tabs) */}
      {isEmbedSource && activeTrack.embedUrl && (
        <div
          className={cn(
            "bg-black transition-all duration-200 overflow-hidden",
            isExpanded && !hideDockChrome
              ? activeTrack.source === "youtube"
                ? "w-full aspect-video border-t"
                : "w-full h-[166px] border-t bg-card"
              : "h-0 opacity-0 pointer-events-none"
          )}
        >
          <iframe
            key={activeTrack.embedUrl}
            ref={iframeRef}
            src={activeTrack.embedUrl}
            title={activeTrack.label}
            referrerPolicy="strict-origin-when-cross-origin"
            className={cn(
              "border-0",
              isExpanded && !hideDockChrome
                ? "w-full h-full"
                : activeTrack.source === "youtube"
                  ? "w-[320px] h-[180px]"
                  : "w-[320px] h-[166px]"
            )}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
            onLoad={() => {
              const cw = iframeRef.current?.contentWindow;
              if (!cw) return;
              try {
                if (activeTrack.source === "youtube") {
                  cw.postMessage(
                    JSON.stringify({ event: "listening", id: 1, channel: "widget" }),
                    "https://www.youtube.com"
                  );
                  ["onReady", "onStateChange", "onError"].forEach((evt) => {
                    cw.postMessage(
                      JSON.stringify({
                        event: "command",
                        func: "addEventListener",
                        args: [evt],
                        id: 1,
                        channel: "widget",
                      }),
                      "https://www.youtube.com"
                    );
                  });
                } else if (activeTrack.source === "soundcloud") {
                  ["ready", "play", "pause", "finish", "error"].forEach((evt) => {
                    cw.postMessage(
                      JSON.stringify({ method: "addEventListener", value: evt }),
                      "https://w.soundcloud.com"
                    );
                  });
                }
              } catch {
                // ignore cross-origin postMessage errors
              }
            }}
          />
        </div>
      )}
    </div>
  );
}
