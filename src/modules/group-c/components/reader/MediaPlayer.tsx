<<<<<<< HEAD
import {
  ArrowLeft,
  AlertCircle,
  LoaderCircle,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  getMediaFile,
  type MediaFormat,
} from "../../services/mediaContent.service";
import { Button } from "../user/sharedUi";

interface MediaPlayerProps {
  materialId: string;
  title: string;
  author: string;
  format: MediaFormat;
  onBack: () => void;
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";

  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainingSeconds = Math.floor(seconds % 60);

  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(
      remainingSeconds,
    ).padStart(2, "0")}`;
  }

  return `${minutes}:${String(remainingSeconds).padStart(2, "0")}`;
}

export function MediaPlayer({
  materialId,
  title,
  author,
  format,
  onBack,
}: MediaPlayerProps) {
  const mediaRef = useRef<HTMLAudioElement | HTMLVideoElement>(null);
  const objectUrlRef = useRef<string | null>(null);

  const [mediaUrl, setMediaUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);

  const isVideo = format === "MP4";

  /**
   * Retrieve the private media file.
   */
  useEffect(() => {
    let cancelled = false;
    let createdUrl: string | null = null;

    async function loadMedia() {
      setLoading(true);
      setError(null);
      setMediaUrl(null);
      setPlaying(false);
      setCurrentTime(0);
      setDuration(0);

      try {
        const file = await getMediaFile(materialId, format);

        if (cancelled) return;

        createdUrl = URL.createObjectURL(file);
        objectUrlRef.current = createdUrl;
        setMediaUrl(createdUrl);
      } catch (err) {
        if (cancelled) return;

        setError(
          err instanceof Error
            ? err.message
            : "We couldn't load this media file.",
        );
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadMedia();

    return () => {
      cancelled = true;

      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);

        if (objectUrlRef.current === createdUrl) {
          objectUrlRef.current = null;
        }
      }
    };
  }, [materialId, format]);

  /**
   * Release the object URL when the player unmounts.
   */
  useEffect(() => {
    return () => {
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
    };
  }, []);

  const handleTimeUpdate = useCallback(() => {
    const media = mediaRef.current;
    if (media) setCurrentTime(media.currentTime);
  }, []);

  const handleLoadedMetadata = useCallback(() => {
    const media = mediaRef.current;

    if (media) {
      setDuration(Number.isFinite(media.duration) ? media.duration : 0);
      setCurrentTime(media.currentTime);
    }
  }, []);
=======
import { useRef, useState } from "react";

type MediaPlayerProps = {
  src: string;
  kind: "audio" | "video";
  title: string;
  author?: string;
};

export default function MediaPlayer({
  src,
  kind,
  title,
  author,
}: MediaPlayerProps) {
  const mediaRef = useRef<HTMLAudioElement | HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  const formatTime = (seconds: number) => {
    if (!Number.isFinite(seconds)) return "0:00";
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = Math.floor(seconds % 60);
    return `${minutes}:${String(remainingSeconds).padStart(2, "0")}`;
  };
>>>>>>> 26780f9 (Loading)

  const togglePlayback = async () => {
    const media = mediaRef.current;
    if (!media) return;

    if (media.paused) {
      try {
        await media.play();
<<<<<<< HEAD
        setPlaying(true);
      } catch {
        setError("Playback could not start. Please try again.");
      }
    } else {
      media.pause();
      setPlaying(false);
    }
  };

  const seek = (value: number) => {
    const media = mediaRef.current;
    if (!media || !Number.isFinite(value)) return;

    media.currentTime = value;
    setCurrentTime(value);
  };

  const skip = (seconds: number) => {
    const media = mediaRef.current;
    if (!media) return;

    seek(Math.max(0, Math.min(media.currentTime + seconds, duration)));
  };

  const handleVolumeChange = (value: number) => {
    const media = mediaRef.current;
    if (!media) return;

    const nextVolume = Math.max(0, Math.min(1, value));

    media.volume = nextVolume;
    media.muted = nextVolume === 0;

    setVolume(nextVolume);
    setMuted(nextVolume === 0);
  };

  const toggleMute = () => {
    const media = mediaRef.current;
    if (!media) return;

    media.muted = !media.muted;
    setMuted(media.muted);
  };

  const handleEnded = () => {
    setPlaying(false);
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#EFFAF7]">
      {/* Header */}
      <header className="flex items-center gap-4 bg-[#05201E] px-4 py-4 text-white sm:px-8">
        <Button
          variant="text"
          tone="inverse"
          size="sm"
          leftIcon={<ArrowLeft size={17} />}
          onClick={onBack}
        >
          Library
        </Button>

        <div className="min-w-0 flex-1">
          <h1 className="truncate font-serif text-lg font-medium">{title}</h1>
          <p className="truncate text-sm text-white/65">
            {author} · {format}
          </p>
        </div>
      </header>

      {/* Player */}
      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col justify-center px-4 py-10 sm:px-8">
        <div className="overflow-hidden rounded-2xl border border-[#DBE9E5] bg-white shadow-sm">
          {loading ? (
            <div className="flex min-h-[340px] flex-col items-center justify-center gap-3">
              <LoaderCircle className="animate-spin text-[#0B7A63]" size={36} />
              <p className="text-sm text-[#6A7F7B]">
                Loading your {isVideo ? "video" : "audio"}…
              </p>
            </div>
          ) : error ? (
            <div className="flex min-h-[340px] flex-col items-center justify-center gap-4 px-6 text-center">
              <AlertCircle size={38} className="text-red-500" />
              <h2 className="font-serif text-xl font-semibold text-[#092F2C]">
                Unable to play this material
              </h2>
              <p className="max-w-md text-sm text-[#6A7F7B]">{error}</p>
              <Button
                variant="outline"
                onClick={() => window.location.reload()}
              >
                Try again
              </Button>
            </div>
          ) : (
            <>
              {isVideo ? (
                <video
                  ref={mediaRef as React.RefObject<HTMLVideoElement>}
                  src={mediaUrl ?? undefined}
                  className="aspect-video w-full bg-black"
                  controls
                  playsInline
                  preload="metadata"
                  onTimeUpdate={handleTimeUpdate}
                  onLoadedMetadata={handleLoadedMetadata}
                  onPlay={() => setPlaying(true)}
                  onPause={() => setPlaying(false)}
                  onEnded={handleEnded}
                  onError={() => setError("The video could not be played.")}
                />
              ) : (
                <div className="flex flex-col items-center px-6 py-12 sm:px-12">
                  <div className="mb-8 flex h-40 w-40 items-center justify-center rounded-2xl bg-[#E3F3EF] text-[#0B7A63]">
                    <Volume2 size={64} strokeWidth={1.3} />
                  </div>

                  <h2 className="max-w-full text-center font-serif text-2xl font-semibold text-[#092F2C]">
                    {title}
                  </h2>

                  <p className="mt-2 text-sm text-[#6A7F7B]">{author}</p>

                  <div className="mt-10 w-full max-w-xl">
                    {/* Progress */}
                    <input
                      type="range"
                      min={0}
                      max={duration || 0}
                      step={0.1}
                      value={Math.min(currentTime, duration || 0)}
                      onChange={(event) => seek(Number(event.target.value))}
                      aria-label="Audio playback position"
                      className="w-full cursor-pointer accent-[#0B7A63]"
                      disabled={!duration}
                    />

                    <div className="mt-1 flex justify-between text-xs tabular-nums text-[#6A7F7B]">
                      <span>{formatTime(currentTime)}</span>
                      <span>{formatTime(duration)}</span>
                    </div>

                    {/* Playback controls */}
                    <div className="mt-7 flex items-center justify-center gap-8">
                      <button
                        type="button"
                        onClick={() => skip(-15)}
                        aria-label="Go back 15 seconds"
                        className="text-[#092F2C] transition hover:text-[#0B7A63]"
                      >
                        <RotateCcw size={25} />
                        <span className="block text-center text-[10px]">
                          15
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void togglePlayback()}
                        aria-label={playing ? "Pause audio" : "Play audio"}
                        className="flex h-16 w-16 items-center justify-center rounded-full bg-[#0B7A63] text-white shadow-md transition hover:bg-[#092F2C]"
                      >
                        {playing ? (
                          <Pause size={28} fill="currentColor" />
                        ) : (
                          <Play size={28} fill="currentColor" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => skip(15)}
                        aria-label="Forward 15 seconds"
                        className="text-[#092F2C] transition hover:text-[#0B7A63]"
                      >
                        <RotateCw size={25} />
                        <span className="block text-center text-[10px]">
                          15
                        </span>
                      </button>
                    </div>

                    {/* Volume */}
                    <div className="mt-8 flex items-center justify-center gap-3">
                      <button
                        type="button"
                        onClick={toggleMute}
                        aria-label={muted ? "Unmute audio" : "Mute audio"}
                        className="text-[#6A7F7B]"
                      >
                        {muted || volume === 0 ? (
                          <VolumeX size={20} />
                        ) : (
                          <Volume2 size={20} />
                        )}
                      </button>

                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.01}
                        value={muted ? 0 : volume}
                        onChange={(event) =>
                          handleVolumeChange(Number(event.target.value))
                        }
                        aria-label="Audio volume"
                        className="w-32 cursor-pointer accent-[#0B7A63]"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Audio element */}
              {!isVideo && (
                <audio
                  ref={mediaRef as React.RefObject<HTMLAudioElement>}
                  src={mediaUrl ?? undefined}
                  preload="metadata"
                  onTimeUpdate={handleTimeUpdate}
                  onLoadedMetadata={handleLoadedMetadata}
                  onPlay={() => setPlaying(true)}
                  onPause={() => setPlaying(false)}
                  onEnded={handleEnded}
                  onError={() =>
                    setError("The audio file could not be played.")
                  }
                />
              )}
            </>
          )}
        </div>

        <p className="mt-5 text-center text-xs text-[#6A7F7B]">
          Your media file is retrieved securely from LORIS.
        </p>
      </main>
    </div>
  );
}

export default MediaPlayer;
=======
      } catch {
        // The browser may block playback until the user interacts again.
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

  const handleTimeUpdate = (event: React.SyntheticEvent<HTMLMediaElement>) => {
    setCurrentTime(event.currentTarget.currentTime);
  };

  const handleLoadedMetadata = (
    event: React.SyntheticEvent<HTMLMediaElement>,
  ) => {
    setDuration(event.currentTarget.duration);
  };

  const mediaEvents = {
    onPlay: () => setPlaying(true),
    onPause: () => setPlaying(false),
    onTimeUpdate: handleTimeUpdate,
    onLoadedMetadata: handleLoadedMetadata,
    onEnded: () => setPlaying(false),
  };

  return (
    <section className="mx-auto w-full max-w-4xl rounded-xl bg-[#092F2C] p-4 text-white shadow-lg sm:p-6">
      <div className="mb-4">
        <h2 className="m-0 truncate text-lg font-semibold">{title}</h2>
        {author && <p className="mt-1 text-sm text-white/70">{author}</p>}
      </div>

      {kind === "video" ? (
        <video
          ref={(element) => {
            mediaRef.current = element;
          }}
          src={src}
          playsInline
          preload="metadata"
          className="mb-5 aspect-video w-full rounded-lg bg-black"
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

      <div className="flex items-center gap-3 text-xs text-white/75">
        <span className="min-w-10">{formatTime(currentTime)}</span>
        <input
          aria-label="Seek media"
          type="range"
          min={0}
          max={duration || 0}
          step={0.1}
          value={Math.min(currentTime, duration || 0)}
          onChange={(event) => seek(Number(event.target.value))}
          className="min-w-0 flex-1 accent-[#72D6C0]"
        />
        <span className="min-w-10 text-right">{formatTime(duration)}</span>
      </div>

      <div className="mt-4 flex items-center justify-center gap-6">
        <button
          type="button"
          onClick={() => seek(currentTime - 15)}
          className="rounded-lg px-3 py-2 text-sm hover:bg-white/10"
          aria-label="Rewind 15 seconds"
        >
          −15s
        </button>

        <button
          type="button"
          onClick={() => void togglePlayback()}
          className="flex h-12 w-12 items-center justify-center rounded-full bg-[#0B7A63] text-xl hover:bg-[#0F5A50]"
          aria-label={playing ? "Pause media" : "Play media"}
        >
          {playing ? "Ⅱ" : "▶"}
        </button>

        <button
          type="button"
          onClick={() => seek(currentTime + 15)}
          className="rounded-lg px-3 py-2 text-sm hover:bg-white/10"
          aria-label="Forward 15 seconds"
        >
          +15s
        </button>
      </div>
    </section>
  );
}
>>>>>>> 26780f9 (Loading)
