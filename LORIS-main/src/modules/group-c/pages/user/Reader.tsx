import { ArrowLeft, PanelLeft, Settings2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { SyncStatusBadge } from "../../../../components/offline/OfflineSyncBridge";
import { supabase } from "../../../../services/supabase";
import { getOfflineMaterial } from "../../../../group-d/offline/offlineMaterials";

import { BookmarkButton } from "../../components/reader/BookmarkButton";
import MediaPlayer from "../../components/reader/MediaPlayer";
import OfficeDocumentViewer from "../../components/reader/OfficeDocumentViewer";
import { parseOfficeDocument, type OfficeDocument } from "../../services/officeContent.service";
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

import {
  API_BASE_URL,
  getAccessToken,
  getMaterialOrganisationHeaders,
} from "../../services/userApi";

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
  organisationId: string | null;
  kind: MediaKind | "docx" | "pptx";
}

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
          organisationId: string | null;
        } | null = null;

        try {
          const { data, error: queryError } = await supabase
            .from("materials")
            .select("title, author, file_type, organisation_id")
            .eq("id", materialId)
            .maybeSingle();

          if (queryError) throw queryError;

          if (data) {
            details = {
              title: data.title ?? "Untitled material",
              author: data.author ?? "",
              fileType: String(data.file_type ?? "").toLowerCase(),
              organisationId:
                data.organisation_id == null
                  ? null
                  : String(data.organisation_id),
            };
          }
        } catch {
          // Supabase may be unavailable while offline.
        }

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
            organisationId: offlineRecord.metadata.organisationId ?? null,
          };
        }

        const fileType = details.fileType;
        const kind: MediaKind | "docx" | "pptx" =
          /wordprocessingml|msword|\.docx$/.test(fileType)
            ? "docx"
            : /presentationml|powerpoint|\.pptx$/.test(fileType)
              ? "pptx"
              :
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
            organisationId: details.organisationId,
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
        if (!cancelled) setLoading(false);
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

  if (material.kind === "docx" || material.kind === "pptx") {
    return <OfficeReaderScreen materialId={materialId} kind={material.kind} title={material.title} />;
  }

  if (material.kind === "audio" || material.kind === "video") {
    return (
      <MediaPlayerScreen
        materialId={materialId}
        title={material.title}
        author={material.author}
        kind={material.kind}
        organisationId={material.organisationId}
      />
    );
  }

  return <TextReaderScreen materialId={materialId} />;
}

function MediaPlayerScreen({
  materialId,
  title,
  author,
  kind,
  organisationId,
}: {
  materialId: string;
  title: string;
  author: string;
  kind: "audio" | "video";
  organisationId: string | null;
}) {
  const online = useNetworkStatus();

  const [mediaUrl, setMediaUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;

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
          `${API_BASE_URL}/materials/${encodeURIComponent(materialId)}/playback-url`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${token}`,
              Accept: "application/json",
              ...(organisationId
                ? { "X-Organisation-Id": organisationId }
                : {}),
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

        const body = (await response.json()) as { url?: string };

        if (!body.url) {
          throw new Error("The server did not return a playback URL.");
        }

        if (!cancelled) setMediaUrl(body.url);
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "Unable to load this media file.",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadMedia();

    return () => {
      cancelled = true;
    };
  }, [materialId, kind, online]);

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
          <MediaPlayer
            src={mediaUrl}
            kind={kind}
            title={title}
            author={author}
          />
        )}
      </main>
    </div>
  );
}

function OfficeReaderScreen({ materialId, kind, title }: { materialId: string; kind: "docx" | "pptx"; title: string }) {
  const [officeDocument, setOfficeDocument] = useState<OfficeDocument | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    async function loadOfficeDocument() {
      setLoading(true);
      setError("");
      try {
        let blob: Blob | undefined;
        const offline = await getOfflineMaterial(materialId).catch(() => undefined);
        if (offline) blob = offline.fileBlob;
        if (!blob) {
          const token = await getAccessToken();
          if (!token) throw new Error("Please sign in to read this document.");
          const response = await fetch(`${API_BASE_URL}/materials/${encodeURIComponent(materialId)}/file`, {
            headers: {
              Authorization: `Bearer ${token}`,
              Accept: "application/octet-stream",
              ...(await getMaterialOrganisationHeaders(materialId)),
            },
          });
          if (!response.ok) {
            let message = `The document could not be loaded (${response.status}).`;
            try {
              const body = await response.json() as { error?: string; message?: string };
              message = body.error || body.message || message;
            } catch {
              if (response.status === 403) message = "You do not have permission to read this document.";
            }
            throw new Error(message);
          }
          blob = await response.blob();
        }
        const parsed = await parseOfficeDocument(blob, kind);
        if (!cancelled) setOfficeDocument({ ...parsed, title });
      } catch (loadError) {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : "The document could not be opened.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void loadOfficeDocument();
    return () => { cancelled = true; };
  }, [materialId, kind, title]);

  if (loading) return <LoadingIndicator centered size="lg" label={`Opening ${kind.toUpperCase()}…`} className="min-h-screen" />;
  if (error || !officeDocument) return <div className="mx-auto max-w-xl px-4 py-16"><Alert severity="error" title="Document could not be opened">{error || "No readable content was found."}</Alert><Button to={USER_ROUTES.favourites} variant="outline" className="mt-4">Back to library</Button></div>;
  return <OfficeDocumentViewer officeDocument={officeDocument} materialId={materialId} />;
}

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
        reading: { ...current.reading, fontSizeIndex: index },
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
        setEditor({ page: note.page, quote: note.quote, note });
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
            setEditor({ page: selection.page, quote: selection.text });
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
          if (result.ok) setEditor(null);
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

export function Reader() {
  return (
    <OfflineActionsProvider>
      <ReaderScreen />
    </OfflineActionsProvider>
  );
}

export default Reader;
