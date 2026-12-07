import { ArrowLeft, PanelLeft, Settings2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { SyncStatusBadge } from "../../../../components/offline/OfflineSyncBridge";
import { supabase } from "../../../../services/supabase";
import { getOfflineMaterial } from "../../../../group-d/offline/offlineMaterials";

import { BookmarkButton } from "../../components/reader/BookmarkButton";
import { ReaderFavouriteButton } from "../../components/reader/ReaderFavouriteButton";
import { OfflineActionsProvider } from "../../components/user/OfflineActionsContext";
import { SaveOfflineToggle } from "../../components/user/SaveOfflineToggle";
import {
  listFavouriteIds,
  setFavourite,
} from "../../services/favourites.service";
import {
  HighlightTool,
  type TextSelectionInfo,
} from "../../components/reader/HighlightTool";
import { NoteEditorModal } from "../../components/reader/NoteEditorModal";
import { NotesPanel } from "../../components/reader/NotesPanel";
import { PageText } from "../../components/reader/PageText";
import { ReaderSettingsPanel } from "../../components/reader/ReaderSettingsPanel";
import {
  FONT_SCALES,
  ReaderControls,
} from "../../components/reader/ReaderControls";
import { ReadingProgress } from "../../components/reader/ReadingProgress";
import {
  Alert,
  Button,
  LoadingIndicator,
  OfflineIndicator,
  ToastNotification,
} from "../../components/user/sharedUi";

import { USER_ROUTES } from "../../config/userRoutes";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { useNetworkStatus } from "../../hooks/useNetworkStatus";
import { usePreferences } from "../../hooks/usePreferences";
import { useReader } from "../../hooks/useReader";
import { READER_THEMES } from "../../components/reader/readerTheme";

import type { ActionResult, Note } from "../../types/reader.types";
import type { HighlightColor } from "../../types/userLibrary.types";

import { API_BASE_URL, getAccessToken } from "../../services/userApi";

type Toast = {
  variant: "success" | "error";
  message: string;
};

interface EditorTarget {
  page: number;
  quote?: string;
  note?: Note;
}

type MediaKind = "audio" | "video" | "reader";

interface MaterialDetails {
  title: string;
  author: string;
  fileType: string;
  kind: MediaKind;
}

/**
 * Determines the material type before mounting the text reader.
 *
 * First attempts to load metadata from Supabase.
 * If Supabase is unavailable, retrieves metadata from
 * Group D's existing offline storage.
 *
 * This allows the Group C reader to open saved PDFs and EPUBs
 * without requiring an internet connection.
 */
function ReaderScreen() {
  const { id: materialId = "" } = useParams();

  const [material, setMaterial] = useState<MaterialDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;

    async function loadMaterial() {
      if (!materialId.trim()) {
        setError("A valid material ID is required.");
        setLoading(false);
        return;
      }

      setLoading(true);
      setError("");

      try {
        let details: {
          title: string;
          author: string;
          fileType: string;
        } | null = null;

        // First attempt to retrieve the material from Supabase.
        try {
          const { data, error: queryError } = await supabase
            .from("materials")
            .select("title, author, file_type")
            .eq("id", materialId)
            .maybeSingle();

          if (queryError) {
            throw queryError;
          }

          if (data) {
            details = {
              title: data.title ?? "Untitled material",
              author: data.author ?? "",
              fileType: String(data.file_type ?? "").toLowerCase(),
            };
          }
        } catch {
          // Supabase may be unavailable while offline.
          // Continue and attempt to retrieve the locally saved material.
        }

        // If online metadata is unavailable, retrieve the offline record.
        if (!details) {
          const offlineRecord = await getOfflineMaterial(materialId);

          if (!offlineRecord) {
            throw new Error(
              "This material could not be found online or in your offline library.",
            );
          }

          details = {
            title: offlineRecord.metadata.title || "Untitled material",
            author: offlineRecord.metadata.author ?? "",
            fileType: (
              offlineRecord.metadata.mimeType ||
              offlineRecord.metadata.fileName ||
              ""
            ).toLowerCase(),
          };
        }

        const fileType = details.fileType;

        // Identify the material type.
        const kind: MediaKind =
          fileType.includes("audio") ||
          /\.(mp3|wav|m4a|aac|ogg)$/i.test(fileType)
            ? "audio"
            : fileType.includes("video") ||
                /\.(mp4|webm|mov|m4v)$/i.test(fileType)
              ? "video"
              : "reader";

        if (!cancelled) {
          setMaterial({
            title: details.title,
            author: details.author,
            fileType,
            kind,
          });
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "Could not load this material.",
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadMaterial();

    return () => {
      cancelled = true;
    };
  }, [materialId]);

  if (loading) {
    return (
      <LoadingIndicator
        centered
        size="lg"
        label="Opening your material…"
        className="min-h-screen"
      />
    );
  }

  if (error || !material) {
    return (
      <div className="mx-auto max-w-[640px] px-4 py-16">
        <Alert severity="error" title="We couldn’t open this material">
          {error || "Material details are unavailable."}
        </Alert>

        <Button to={USER_ROUTES.favourites} variant="outline" className="mt-4">
          Back to library
        </Button>
      </div>
    );
  }

  if (material.kind === "audio" || material.kind === "video") {
    return (
      <MediaPlayerScreen
        materialId={materialId}
        title={material.title}
        author={material.author}
        kind={material.kind}
      />
    );
  }

  return <TextReaderScreen materialId={materialId} />;
}

/**
 * MP3 and MP4 player.
 * Uses the authenticated Group C file endpoint.
 * Does not modify or use Group D offline storage.
 */
function MediaPlayerScreen({
  materialId,
  title,
  author,
  kind,
}: {
  materialId: string;
  title: string;
  author: string;
  kind: "audio" | "video";
}) {
  const online = useNetworkStatus();

  const [mediaUrl, setMediaUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
<<<<<<< HEAD
=======
  const [playbackRate, setPlaybackRate] = useState(1);
>>>>>>> 0d9642b (k)

  const mediaRef = useRef<HTMLAudioElement | HTMLVideoElement>(null);

  useEffect(() => {
    let cancelled = false;
    let objectUrl = "";

    async function loadMedia() {
      setLoading(true);
      setError("");

      try {
        if (!online) {
          throw new Error(
            "This media file requires an internet connection. Please connect and try again.",
          );
        }

        const token = await getAccessToken();

        if (!token) {
          throw new Error("Please sign in to access this material.");
        }

        const response = await fetch(
          `${API_BASE_URL}/materials/${encodeURIComponent(materialId)}/file`,
          {
            method: "GET",
            headers: {
              Authorization: `Bearer ${token}`,
              Accept: kind === "audio" ? "audio/mpeg" : "video/mp4",
            },
          },
        );

        if (!response.ok) {
          let message = `Could not retrieve the media file (${response.status}).`;

          try {
            const body = await response.json();
            message = body.message || body.error || message;
          } catch {
            // Keep the default error message.
          }

          throw new Error(message);
        }

        const blob = await response.blob();

        if (!blob.size) {
          throw new Error("The media file is empty.");
        }

        objectUrl = URL.createObjectURL(blob);

        if (!cancelled) {
          setMediaUrl(objectUrl);
        } else {
          URL.revokeObjectURL(objectUrl);
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "Unable to load this media file.",
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadMedia();

    return () => {
      cancelled = true;

      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [materialId, kind, online]);

  useEffect(() => {
    const media = mediaRef.current;

    if (!media) return;

    media.volume = volume;
    media.muted = muted;
<<<<<<< HEAD
  }, [volume, muted]);
=======
    media.playbackRate = playbackRate;
  }, [volume, muted, playbackRate]);
>>>>>>> 0d9642b (k)

  const formatTime = (seconds: number) => {
    if (!Number.isFinite(seconds)) return "0:00";

    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = Math.floor(seconds % 60);

    return `${minutes}:${String(remainingSeconds).padStart(2, "0")}`;
  };

  const togglePlayback = async () => {
    const media = mediaRef.current;

    if (!media) return;

    if (media.paused) {
      try {
        await media.play();
      } catch {
        setError("Playback could not start. Please try again.");
      }
    } else {
      media.pause();
    }
  };

  const seek = (value: number) => {
    const media = mediaRef.current;

    if (!media || !Number.isFinite(media.duration)) return;

    media.currentTime = value;
    setCurrentTime(value);
  };

  const skip = (seconds: number) => {
    const media = mediaRef.current;

    if (!media) return;

    const next = Math.max(
      0,
      Math.min(media.duration || 0, media.currentTime + seconds),
    );

    media.currentTime = next;
    setCurrentTime(next);
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#EFFAF7]">
      <header className="flex items-center gap-3 bg-deep px-4 py-3 text-white">
        <Button
          to={USER_ROUTES.favourites}
          variant="text"
          tone="inverse"
          size="sm"
          leftIcon={<ArrowLeft size={16} />}
        >
          Library
        </Button>

        <div className="min-w-0 flex-1">
          <h1 className="m-0 truncate font-serif text-xl">{title}</h1>

          <p className="m-0 truncate text-sm text-white/65">
            {author || (kind === "audio" ? "Audio material" : "Video material")}
          </p>

          <SyncStatusBadge className="text-white/75" />
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col justify-center px-4 py-10">
        {loading && (
          <LoadingIndicator
            centered
            size="lg"
            label="Loading media…"
            className="min-h-[300px]"
          />
        )}

        {!loading && error && (
          <Alert severity="error" title="Media could not be opened">
            {error}

            <div className="mt-3">
              <Button
                size="sm"
                variant="outline"
                onClick={() => window.location.reload()}
              >
                Try again
              </Button>
            </div>
          </Alert>
        )}

        {!loading && !error && mediaUrl && (
          <>
            {kind === "video" ? (
              <div className="overflow-hidden rounded-xl bg-black shadow-lg">
                <video
                  ref={(element) => {
                    mediaRef.current = element;
                  }}
                  src={mediaUrl}
                  controls
                  playsInline
                  className="aspect-video w-full"
                  onPlay={() => setPlaying(true)}
                  onPause={() => setPlaying(false)}
                  onTimeUpdate={(event) =>
                    setCurrentTime(event.currentTarget.currentTime)
                  }
                  onLoadedMetadata={(event) =>
                    setDuration(event.currentTarget.duration)
                  }
                  onEnded={() => setPlaying(false)}
                >
                  Your browser does not support video playback.
                </video>
              </div>
            ) : (
              <div className="mx-auto w-full max-w-2xl rounded-2xl border border-[#DBE9E5] bg-white p-6 shadow-sm sm:p-10">
                <div className="mb-8 flex flex-col items-center text-center">
                  <div className="mb-5 flex h-28 w-28 items-center justify-center rounded-full bg-[#E3F3EF]">
                    <span className="text-5xl" aria-hidden="true">
                      ♫
                    </span>
                  </div>

                  <h2 className="text-2xl font-semibold text-[#092F2C]">
                    {title}
                  </h2>

                  <p className="mt-2 text-sm text-[#6A7F7B]">
                    {author || "Audio material"}
                  </p>
                </div>

                <audio
                  ref={(element) => {
                    mediaRef.current = element;
                  }}
                  src={mediaUrl}
                  preload="metadata"
                  onPlay={() => setPlaying(true)}
                  onPause={() => setPlaying(false)}
                  onTimeUpdate={(event) =>
                    setCurrentTime(event.currentTarget.currentTime)
                  }
                  onLoadedMetadata={(event) =>
                    setDuration(event.currentTarget.duration)
                  }
                  onEnded={() => setPlaying(false)}
                />

                <div className="mb-3 flex items-center gap-3 text-xs text-[#6A7F7B]">
                  <span>{formatTime(currentTime)}</span>

                  <input
                    aria-label="Seek audio"
                    type="range"
                    min={0}
                    max={duration || 0}
                    step={0.1}
                    value={Math.min(currentTime, duration || 0)}
                    onChange={(event) => seek(Number(event.target.value))}
                    className="min-w-0 flex-1 accent-[#0B7A63]"
                  />

                  <span>{formatTime(duration)}</span>
                </div>

                <div className="flex items-center justify-center gap-6">
                  <button
                    type="button"
<<<<<<< HEAD
                    onClick={() => skip(-15)}
                    className="rounded-full px-3 py-2 text-sm font-medium text-[#092F2C] hover:bg-[#E3F3EF]"
                    aria-label="Rewind 15 seconds"
=======
                    onClick={() => skip(-10)}
                    className="rounded-full px-3 py-2 text-sm font-medium text-[#092F2C] hover:bg-[#E3F3EF]"
                    aria-label="Rewind 10 seconds"
>>>>>>> 0d9642b (k)
                  >
                    -15s
                  </button>

                  <button
                    type="button"
                    onClick={() => void togglePlayback()}
                    className="flex h-14 w-14 items-center justify-center rounded-full bg-[#0B7A63] text-2xl text-white hover:bg-[#0F5A50]"
                    aria-label={playing ? "Pause audio" : "Play audio"}
                  >
                    {playing ? "Ⅱ" : "▶"}
                  </button>

                  <button
                    type="button"
<<<<<<< HEAD
                    onClick={() => skip(15)}
                    className="rounded-full px-3 py-2 text-sm font-medium text-[#092F2C] hover:bg-[#E3F3EF]"
                    aria-label="Forward 15 seconds"
=======
                    onClick={() => skip(10)}
                    className="rounded-full px-3 py-2 text-sm font-medium text-[#092F2C] hover:bg-[#E3F3EF]"
                    aria-label="Forward 10 seconds"
>>>>>>> 0d9642b (k)
                  >
                    +15s
                  </button>
                </div>

<<<<<<< HEAD
=======
                <div className="mt-5 flex items-center justify-center gap-3 text-sm text-[#092F2C]">
                  <label htmlFor="audio-playback-speed">Playback speed</label>
                  <select id="audio-playback-speed" value={playbackRate} onChange={(event) => setPlaybackRate(Number(event.target.value))} className="rounded-lg border border-[#DBE9E5] bg-white px-3 py-2">
                    {[0.5, 0.75, 1, 1.25, 1.5, 2].map((rate) => <option key={rate} value={rate}>{rate}x</option>)}
                  </select>
                </div>
>>>>>>> 0d9642b (k)
                <div className="mt-8 flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setMuted((value) => !value)}
                    className="text-sm text-[#092F2C]"
                  >
                    {muted ? "Unmute" : "Mute"}
                  </button>

                  <input
                    aria-label="Volume"
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={muted ? 0 : volume}
                    onChange={(event) => {
                      setVolume(Number(event.target.value));
                      setMuted(false);
                    }}
                    className="w-full accent-[#0B7A63]"
                  />
                </div>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}

/**
 * Existing PDF and EPUB reader.
 * Its existing Group C functionality remains unchanged.
 */
function TextReaderScreen({ materialId }: { materialId: string }) {
  const [params] = useSearchParams();
  const initialPage = Number(params.get("page")) || undefined;

  const reader = useReader(materialId, initialPage);
  const { doc, page, goTo } = reader;

  const online = useNetworkStatus();
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const { prefs, update } = usePreferences();

  const [panelOpen, setPanelOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [fontScale, setFontScale] = useState<number>(
    FONT_SCALES[prefs.reading.fontSizeIndex] ?? 1,
  );

  const [selection, setSelection] = useState<TextSelectionInfo | null>(null);
  const [editor, setEditor] = useState<EditorTarget | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [favourite, setFavouriteState] = useState(false);

  useEffect(() => {
    let cancelled = false;

    listFavouriteIds()
      .then((ids) => !cancelled && setFavouriteState(ids.includes(materialId)))
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [materialId]);

  const toggleFavourite = useCallback(async () => {
    const next = !favourite;
    setFavouriteState(next);

    try {
      await setFavourite(materialId, next);

      setToast({
        variant: "success",
        message: next
          ? "Added to your favourites."
          : "Removed from your favourites.",
      });
    } catch {
      setFavouriteState(!next);

      setToast({
        variant: "error",
        message: "We couldn’t update your favourites. Please try again.",
      });
    }
  }, [favourite, materialId]);

  const scroller = useRef<HTMLElement>(null);

  const closeToast = useCallback(() => setToast(null), []);

  const report = useCallback((result: ActionResult) => {
    setToast({
      variant: result.ok ? "success" : "error",
      message: result.message,
    });
  }, []);

  useEffect(() => {
    setFontScale(FONT_SCALES[prefs.reading.fontSizeIndex] ?? 1);
  }, [prefs.reading.fontSizeIndex]);

  const handleFontScale = (scale: number) => {
    setFontScale(scale);

    const index = FONT_SCALES.findIndex((value) => value === scale);

    if (index !== -1) {
      update((current) => ({
        ...current,
        reading: {
          ...current.reading,
          fontSizeIndex: index,
        },
      }));
    }
  };

  useEffect(() => {
    scroller.current?.scrollTo({
      top: 0,
      behavior: prefs.accessibility.reduceMotion ? "instant" : "smooth",
    });

    setSelection(null);
    window.getSelection()?.removeAllRanges();
  }, [page, prefs.accessibility.reduceMotion]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;

      if (editor || !target) return;

      if (
        target.isContentEditable ||
        /INPUT|TEXTAREA|SELECT/.test(target.tagName)
      ) {
        return;
      }

      if (event.key === "ArrowRight") {
        event.preventDefault();
        goTo(page + 1);
      }

      if (event.key === "ArrowLeft") {
        event.preventDefault();
        goTo(page - 1);
      }

      if (event.key === "Escape") {
        setPanelOpen(false);
        setSelection(null);
        window.getSelection()?.removeAllRanges();
      }
    };

    window.addEventListener("keydown", handleKeyDown);

    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [goTo, page, editor]);

  const applyHighlight = async (color: HighlightColor) => {
    if (!selection) return;

    const { x: _x, y: _y, ...highlight } = selection;
    const result = await reader.addHighlight(highlight, color);

    report(result);
    window.getSelection()?.removeAllRanges();
    setSelection(null);
  };

  if (reader.status === "loading") {
    return (
      <LoadingIndicator
        centered
        size="lg"
        label="Opening your material…"
        className="min-h-screen"
      />
    );
  }

  if (reader.status === "error" || !doc) {
    return (
      <div className="mx-auto max-w-[640px] px-4 py-16">
        <Alert
          severity="error"
          title="We couldn’t open this material"
          action={
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => void reader.reload()}
              >
                Try again
              </Button>

<<<<<<< HEAD
=======
              {/selectable text/i.test(reader.error) && (
                <Button
                  size="sm"
                  variant="outline"
                  to={
                    online
                      ? `/material/${encodeURIComponent(materialId)}`
                      : `/offline-viewer/${encodeURIComponent(materialId)}`
                  }
                >
                  View pages
                </Button>
              )}

>>>>>>> 0d9642b (k)
              <Button size="sm" variant="text" to={USER_ROUTES.favourites}>
                Back to library
              </Button>
            </div>
          }
        >
          {reader.error}
        </Alert>
      </div>
    );
  }

  if (!doc.pages.length) {
    return (
      <div className="mx-auto max-w-[640px] px-4 py-16">
        <Alert severity="error" title="No reading content available">
          This material does not currently contain any readable pages.
        </Alert>

        <Button to={USER_ROUTES.favourites} variant="outline" className="mt-4">
          Back to library
        </Button>
      </div>
    );
  }

  const current = doc.pages.find((item) => item.number === page);

  if (!current) {
    return (
      <div className="mx-auto max-w-[640px] px-4 py-16">
        <Alert severity="error" title="Page unavailable">
          The requested page could not be found.
        </Alert>

        <Button variant="outline" className="mt-4" onClick={() => goTo(1)}>
          Return to first page
        </Button>
      </div>
    );
  }

  const chapter = doc.chapters.find((item) => item.id === current.chapterId);

  const bookmarked = reader.bookmarks.some(
    (bookmark) => bookmark.page === page,
  );

  const goToFromPanel = (nextPage: number) => {
    goTo(nextPage);
    setPanelOpen(false);
  };

  const panel = (extra?: { onClose: () => void; className: string }) => (
    <NotesPanel
      doc={doc}
      page={page}
      bookmarks={reader.bookmarks}
      notes={reader.notes}
      highlights={reader.highlights}
      onGoTo={goToFromPanel}
      onAddNote={() => {
        setPanelOpen(false);
        setEditor({ page });
      }}
      onEditNote={(note) => {
        setPanelOpen(false);
        setEditor({
          page: note.page,
          quote: note.quote,
          note,
        });
      }}
      onDeleteNote={async (id) => report(await reader.removeNote(id))}
      onDeleteBookmark={async (id) => report(await reader.removeBookmark(id))}
      onDeleteHighlight={async (id) => report(await reader.removeHighlight(id))}
      className={extra?.className ?? "w-[300px] shrink-0"}
      onClose={extra?.onClose}
    />
  );

  return (
    <div
      className={`flex h-screen flex-col ${
        READER_THEMES[prefs.reading.theme].surface
      }`}
    >
      <OfflineIndicator
        isOnline={online}
        variant="banner"
        description="Your reading progress, notes and highlights will sync when you reconnect."
      />

      <header className="flex items-center gap-3 bg-deep px-4 py-2.5 text-white">
        <Button
          to={USER_ROUTES.favourites}
          variant="text"
          tone="inverse"
          size="sm"
          leftIcon={<ArrowLeft size={16} aria-hidden />}
        >
          Library
        </Button>

        <div className="min-w-0 flex-1">
          <h1 className="m-0 truncate font-serif text-[20px] font-medium leading-tight">
            {doc.title}
          </h1>

          <p className="m-0 truncate text-[13px] text-white/65">
            {doc.author} · {doc.format} ·{" "}
            {reader.source === "offline" ? "Saved on this device" : "Online"}
          </p>

          <SyncStatusBadge className="text-white/75" />
        </div>

        <ReadingProgress
          className="hidden w-56 sm:block"
          page={page}
          totalPages={doc.pages.length}
        />

        <ReaderFavouriteButton
          active={favourite}
          onToggle={() => void toggleFavourite()}
        />

        <SaveOfflineToggle
          placement="reader"
          material={{
            id: doc.id,
            title: doc.title,
            author: doc.author,
            category: "",
            format: doc.format,
            kind: "book",
            pageCount: doc.pages.length,
          }}
          onResult={report}
        />

        <BookmarkButton
          active={bookmarked}
          onToggle={async () => report(await reader.toggleBookmark())}
        />

        <Button
          variant="icon"
          tone="inverse"
          aria-label="Open reader settings"
          onClick={() => setSettingsOpen(true)}
        >
          <Settings2 size={18} aria-hidden />
        </Button>

        {!isDesktop && (
          <Button
            variant="icon"
            tone="inverse"
            aria-label="Open contents, bookmarks and notes"
            onClick={() => setPanelOpen(true)}
          >
            <PanelLeft size={18} aria-hidden />
          </Button>
        )}
      </header>

      <div className="flex min-h-0 flex-1">
        {isDesktop && panel()}

        <main
          ref={scroller}
          className="flex-1 overflow-y-auto px-3 pb-28 pt-8 sm:px-6"
        >
          <PageText
            page={current}
            chapterTitle={chapter?.title}
            highlights={reader.highlights.filter(
              (highlight) => highlight.page === page,
            )}
            fontScale={fontScale}
            prefs={prefs}
            onSelect={setSelection}
          />
        </main>
      </div>

      {settingsOpen && (
        <ReaderSettingsPanel
          prefs={prefs}
          onUpdate={update}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {!isDesktop && panelOpen && (
        <div
          className="fixed inset-0 z-40 bg-deep/50"
          role="presentation"
          onMouseDown={() => setPanelOpen(false)}
        >
          <div
            className="h-full w-[88%] max-w-[360px]"
            role="dialog"
            aria-modal="true"
            aria-label="Contents, bookmarks and notes"
            onMouseDown={(event) => event.stopPropagation()}
          >
            {panel({
              onClose: () => setPanelOpen(false),
              className: "w-full",
            })}
          </div>
        </div>
      )}

      <ReaderControls
        page={page}
        totalPages={doc.pages.length}
        onPrev={() => goTo(page - 1)}
        onNext={() => goTo(page + 1)}
        onJump={goTo}
        fontScale={fontScale}
        onFontScale={handleFontScale}
      />

      {selection && (
        <HighlightTool
          selection={selection}
          onHighlight={(color) => void applyHighlight(color)}
          onAddNote={() => {
            setEditor({
              page: selection.page,
              quote: selection.text,
            });

            setSelection(null);
            window.getSelection()?.removeAllRanges();
          }}
          onDismiss={() => {
            window.getSelection()?.removeAllRanges();
            setSelection(null);
          }}
        />
      )}

      <NoteEditorModal
        open={editor !== null}
        title={
          editor?.note ? "Edit note" : `Add note · page ${editor?.page ?? page}`
        }
        quote={editor?.quote}
        initialText={editor?.note?.text}
        onClose={() => setEditor(null)}
        onSave={async (text) => {
          if (!editor) return;

          const result = await reader.saveNote(text, {
            page: editor.page,
            quote: editor.quote,
            existing: editor.note,
          });

          report(result);

          if (result.ok) {
            setEditor(null);
          }
        }}
      />

      <ToastNotification
        open={toast !== null}
        variant={toast?.variant ?? "info"}
        message={toast?.message ?? ""}
        onClose={closeToast}
      />
    </div>
  );
}

/**
 * Keeps the existing Group D offline actions provider.
 */
export function Reader() {
  return (
    <OfflineActionsProvider>
      <ReaderScreen />
    </OfflineActionsProvider>
  );
}

export default Reader;
