import { useEffect, useState } from "react";
<<<<<<< HEAD
import { ArrowLeft, BookOpen, Clock3 } from "lucide-react";
=======
import { ArrowLeft, BookOpen, Clock3, Trash2 } from "lucide-react";
>>>>>>> 0d9642b (k)
import { Link } from "react-router-dom";

import {
  readingProgressService,
  type ReadingHistoryItem,
} from "../../services/readingProgress.service";

import { USER_ROUTES } from "../../config/userRoutes";

import {
  Alert,
  Button,
  LoadingIndicator,
} from "../../components/user/sharedUi";

function formatDate(value: string): string {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Recently";
  }

  return date.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function ReadingHistory() {
  const [items, setItems] = useState<ReadingHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
<<<<<<< HEAD
=======
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);
>>>>>>> 0d9642b (k)

  const loadHistory = async () => {
    try {
      setLoading(true);
      setError("");

      const history = await readingProgressService.listHistory();

      setItems(history);
    } catch (err) {
      console.error("Could not load reading history:", err);

      setError(
        err instanceof Error
          ? err.message
          : "We couldn't load your reading history.",
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadHistory();
  }, []);

<<<<<<< HEAD
=======
  const removeEntry = async (materialId: string) => {
    try {
      setBusy(true); setActionError("");
      await readingProgressService.removeHistoryEntry(materialId);
      setItems((current) => current.filter((item) => item.materialId !== materialId));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not remove this history entry.");
    } finally { setBusy(false); }
  };

  const clearAll = async () => {
    if (!window.confirm("Clear your entire reading history? This will not delete any library materials.")) return;
    try {
      setBusy(true); setActionError("");
      await readingProgressService.clearHistory();
      setItems([]);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not clear your reading history.");
    } finally { setBusy(false); }
  };

>>>>>>> 0d9642b (k)
  return (
    <main className="mx-auto min-h-screen w-full max-w-[1100px] px-4 py-8 sm:px-6 lg:px-8">
      <Link
        to={USER_ROUTES.dashboard}
        className="mb-6 inline-flex items-center gap-2 text-sm font-medium text-brand-text hover:underline"
      >
        <ArrowLeft size={17} />
        Back to dashboard
      </Link>

      <div className="mb-8">
        <p className="text-sm font-semibold uppercase tracking-wider text-brand">
          Your activity
        </p>

        <h1 className="mt-2 font-serif text-3xl font-semibold text-deep">
          Reading History
        </h1>

        <p className="mt-2 text-sm text-muted">
          Pick up where you left off with your recently opened materials.
        </p>
<<<<<<< HEAD
=======
        {items.length > 0 && <Button variant="outline" size="sm" disabled={busy} onClick={() => void clearAll()} className="mt-4">Clear history</Button>}
        {actionError && <p role="alert" className="mt-3 text-sm text-red-600">{actionError}</p>}
>>>>>>> 0d9642b (k)
      </div>

      {loading && (
        <LoadingIndicator
          centered
          size="lg"
          label="Loading your reading history…"
          className="min-h-[250px]"
        />
      )}

      {!loading && error && (
        <Alert severity="error" title="Unable to load reading history">
          {error}

          <div className="mt-4">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadHistory()}
            >
              Try again
            </Button>
          </div>
        </Alert>
      )}

      {!loading && !error && items.length === 0 && (
        <div className="rounded-xl border border-line bg-white px-6 py-16 text-center">
          <BookOpen className="mx-auto text-muted" size={36} />

          <h2 className="mt-4 text-lg font-semibold text-deep">
            No reading history yet
          </h2>

          <p className="mx-auto mt-2 max-w-md text-sm text-muted">
            Materials you read will appear here so you can continue from where
            you stopped.
          </p>

          <Button to={USER_ROUTES.favourites} className="mt-6">
            Browse my library
          </Button>
        </div>
      )}

      {!loading && !error && items.length > 0 && (
        <div className="space-y-4">
          {items.map((item) => (
            <article
              key={item.materialId}
              className="flex flex-col gap-4 rounded-xl border border-line bg-white p-4 shadow-sm sm:flex-row sm:items-center"
            >
              <div className="h-32 w-full shrink-0 overflow-hidden rounded-lg bg-mint sm:w-24">
                {item.coverUrl ? (
                  <img
                    src={item.coverUrl}
                    alt={`${item.title} cover`}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center">
                    <BookOpen size={32} className="text-brand" />
                  </div>
                )}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-mint px-2.5 py-1 text-xs font-semibold text-brand-text">
                    {item.format}
                  </span>

                  {item.completed && (
                    <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                      Completed
                    </span>
                  )}
                </div>

                <h2 className="mt-2 truncate text-lg font-semibold text-deep">
                  {item.title}
                </h2>

                <p className="mt-1 text-sm text-muted">{item.author}</p>

                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted">
                  <span>
                    Page {item.page} of {item.totalPages}
                  </span>

                  <span className="inline-flex items-center gap-1">
                    <Clock3 size={13} />
                    {formatDate(item.updatedAt)}
                  </span>
                </div>

                <div className="mt-3">
                  <div className="mb-1 flex justify-between text-xs">
                    <span className="text-muted">Reading progress</span>

                    <span className="font-semibold text-brand-text">
                      {item.percent}%
                    </span>
                  </div>

                  <div
                    className="h-2 overflow-hidden rounded-full bg-mint"
                    role="progressbar"
                    aria-label={`${item.title} reading progress`}
                    aria-valuenow={item.percent}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <div
                      className="h-full rounded-full bg-brand transition-all"
                      style={{
                        width: `${Math.min(100, Math.max(0, item.percent))}%`,
                      }}
                    />
                  </div>
                </div>
              </div>

              <div className="shrink-0 sm:self-center">
                <Button
                  to={USER_ROUTES.reader(item.materialId, item.page)}
                  size="sm"
                >
                  {item.completed ? "Read again" : "Continue reading"}
                </Button>
<<<<<<< HEAD
=======
                <Button variant="outline" size="sm" disabled={busy} onClick={() => void removeEntry(item.materialId)} className="mt-2"><Trash2 size={14} /> Remove</Button>
>>>>>>> 0d9642b (k)
              </div>
            </article>
          ))}
        </div>
      )}
    </main>
  );
}

export default ReadingHistory;
