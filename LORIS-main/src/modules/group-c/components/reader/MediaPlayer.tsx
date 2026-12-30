import { useEffect, useRef, useState, type SyntheticEvent } from "react";
import { Maximize, Minimize } from "lucide-react";

type MediaPlayerProps = {
  src: string;
  kind: "audio" | "video";
  title: string;
  author?: string;
};

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";

  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = Math.floor(seconds % 60);

  return `${minutes}:${String(remainingSeconds).padStart(2, "0")}`;
}

export default function MediaPlayer({
  src,
  kind,
  title,
  author,
}: MediaPlayerProps) {
  const mediaRef = useRef<HTMLAudioElement | HTMLVideoElement>(null);
  const playerRef = useRef<HTMLElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackError, setPlaybackError] = useState("");
  const [playbackRate, setPlaybackRate] = useState(1);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    const syncFullscreen = () => {
      // The player section itself is the fullscreen element. This gives the
      // video and every LORIS control the full viewport, not just the video.
      setFullscreen(document.fullscreenElement === playerRef.current);
    };
    document.addEventListener("fullscreenchange", syncFullscreen);
    return () => document.removeEventListener("fullscreenchange", syncFullscreen);
  }, []);

  const toggleFullscreen = async () => {
    const player = playerRef.current;
    if (!player) return;

    try {
      if (document.fullscreenElement === player) {
        await document.exitFullscreen();
        return;
      }

      // Request fullscreen on the complete player, not the <video> element.
      // Keep the custom LORIS controls rendered in fullscreen; switching the
      // native controls attribute during the transition can interrupt playback.
      if (player.requestFullscreen) {
        await player.requestFullscreen();
      } else {
        throw new Error("Fullscreen API is not supported");
      }
    } catch {
      setPlaybackError("Fullscreen is unavailable in this browser or requires a secure (HTTPS) page.");
    }
  };

  useEffect(() => {
    const media = mediaRef.current;
    if (media) media.pause();
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setPlaybackError("");
  }, [src]);

  const togglePlayback = async () => {
    const media = mediaRef.current;
    if (!media) return;

    setPlaybackError("");

    if (media.paused) {
      try {
        await media.play();
      } catch {
        setPlaybackError("Playback could not start. Please try again.");
      }
    } else {
      media.pause();
    }
  };

  const seek = (time: number) => {
    const media = mediaRef.current;
    if (!media || !Number.isFinite(media.duration)) return;

    const nextTime = Math.max(0, Math.min(media.duration, time));
    media.currentTime = nextTime;
    setCurrentTime(nextTime);
  };

  const changePlaybackRate = (rate: number) => {
    const media = mediaRef.current;
    if (media) media.playbackRate = rate;
    setPlaybackRate(rate);
  };

  const changeVolume = (nextVolume: number) => {
    const media = mediaRef.current;
    if (media) {
      media.volume = nextVolume;
      if (nextVolume > 0) media.muted = false;
    }
    setVolume(nextVolume);
    if (nextVolume > 0) setMuted(false);
  };

  const toggleMute = () => {
    const media = mediaRef.current;
    if (media) media.muted = !muted;
    setMuted((current) => !current);
  };

  const mediaEvents = {
    onPlay: () => setPlaying(true),
    onPause: () => setPlaying(false),
    onTimeUpdate: (event: SyntheticEvent<HTMLMediaElement>) =>
      setCurrentTime(event.currentTarget.currentTime),
    onLoadedMetadata: (event: SyntheticEvent<HTMLMediaElement>) => {
      event.currentTarget.playbackRate = playbackRate;
      event.currentTarget.volume = volume;
      event.currentTarget.muted = muted;
      setDuration(
        Number.isFinite(event.currentTarget.duration)
          ? event.currentTarget.duration
          : 0,
      );
    },
    onEnded: () => setPlaying(false),
    onError: () => {
      setPlaying(false);
      setPlaybackError("This media file could not be played. Please try again.");
    },
  };

  return (
    <section
      ref={playerRef}
      className={`mx-auto w-full max-w-4xl rounded-xl bg-[#092F2C] p-4 text-white shadow-lg sm:p-6 ${fullscreen ? "!m-0 !flex !h-[100dvh] !w-screen !max-w-none !flex-col !overflow-hidden !rounded-none !p-3 sm:!p-5" : ""}`}
      style={fullscreen ? { height: "100dvh", width: "100vw", maxWidth: "none" } : undefined}
    >
      <div className={`mb-4 flex shrink-0 items-start justify-between gap-3 ${fullscreen ? "max-h-16" : ""}`}>
        <div className="min-w-0"><h2 className="m-0 truncate text-lg font-semibold">{title}</h2>
        {author && <p className="mt-1 text-sm text-white/70">{author}</p>}</div>
        {kind === "video" && <button type="button" onClick={() => void toggleFullscreen()} className="shrink-0 rounded-md p-2 hover:bg-white/10" aria-label={fullscreen ? "Exit fullscreen" : "Enter fullscreen"} title={fullscreen ? "Exit fullscreen" : "Fullscreen"}>{fullscreen ? <Minimize size={20}/> : <Maximize size={20}/>}</button>}
      </div>

      {kind === "video" ? (
        <video
          ref={(element) => {
            mediaRef.current = element;
          }}
          src={src}
          playsInline
          // Keep native controls disabled so they do not replace or disrupt the
          // LORIS transport, seek, volume and speed controls in fullscreen.
          controls={false}
          preload="metadata"
          className={`w-full rounded-lg bg-black ${fullscreen ? "mb-3 min-h-0 min-w-0 flex-1 aspect-auto object-contain" : "mb-5 aspect-video"}`}
          style={fullscreen ? { minHeight: 0, maxHeight: "none", flexBasis: 0, objectFit: "contain" } : undefined}
          {...mediaEvents}
        >
          Your browser does not support video playback.
        </video>
      ) : (
        <audio
          ref={(element) => {
            mediaRef.current = element;
          }}
          src={src}
          preload="metadata"
          {...mediaEvents}
        />
      )}

      {playbackError && (
        <p role="alert" className="mb-3 text-center text-sm text-red-200">
          {playbackError}
        </p>
      )}

      <div className="flex shrink-0 items-center gap-3 text-xs text-white/75">
        <span className="min-w-10">{formatTime(currentTime)}</span>
        <input
          type="range"
          min={0}
          max={duration || 0}
          step={0.1}
          value={Math.min(currentTime, duration || 0)}
          onChange={(event) => seek(Number(event.target.value))}
          aria-label="Seek media"
          className="min-w-0 flex-1 accent-[#72D6C0]"
          disabled={!duration}
        />
        <span className="min-w-10 text-right">{formatTime(duration)}</span>
      </div>

      <div className="mt-4 flex shrink-0 flex-wrap items-center justify-between gap-4 text-sm text-white/80">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleMute}
            className="rounded-md px-2 py-2 hover:bg-white/10"
            aria-label={muted ? "Unmute media" : "Mute media"}
          >
            {muted ? "Unmute" : "Mute"}
          </button>
          <label htmlFor="media-volume">Volume</label>
          <input
            id="media-volume"
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={muted ? 0 : volume}
            onChange={(event) => changeVolume(Number(event.target.value))}
            aria-label="Media volume"
            className="w-24 accent-[#72D6C0]"
          />
        </div>
        <div className="flex items-center gap-2">
        <label htmlFor="media-playback-speed">Speed</label>
        <select
          id="media-playback-speed"
          value={playbackRate}
          onChange={(event) => changePlaybackRate(Number(event.target.value))}
          className="rounded-md border border-white/20 bg-[#123F3B] px-3 py-2 text-white outline-none focus:ring-2 focus:ring-[#72D6C0]"
        >
          <option value={0.5}>0.5×</option>
          <option value={0.75}>0.75×</option>
          <option value={1}>1×</option>
          <option value={1.25}>1.25×</option>
          <option value={1.5}>1.5×</option>
          <option value={1.75}>1.75×</option>
          <option value={2}>2×</option>
        </select>
        </div>
      </div>

      <div className="mt-4 flex shrink-0 items-center justify-center gap-5 sm:gap-8">
        <button
          type="button"
          onClick={() => seek(currentTime - 10)}
          className="min-h-12 min-w-14 rounded-lg px-3 text-sm hover:bg-white/10"
          aria-label="Rewind 10 seconds"
        >
          −10s
        </button>

        <button
          type="button"
          onClick={() => void togglePlayback()}
          className="flex h-14 w-14 items-center justify-center rounded-full bg-[#0B7A63] text-xl hover:bg-[#0F5A50]"
          aria-label={playing ? "Pause media" : "Play media"}
        >
          {playing ? "Ⅱ" : "▶"}
        </button>

        <button
          type="button"
          onClick={() => seek(currentTime + 10)}
          className="min-h-12 min-w-14 rounded-lg px-3 text-sm hover:bg-white/10"
          aria-label="Forward 10 seconds"
        >
          +10s
        </button>
      </div>
    </section>
  );
}
