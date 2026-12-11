import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, BookOpen, Clock3, Search, Trash2 } from "lucide-react";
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

type HistoryFilter = "all" | "in-progress" | "completed";

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Recently";
  return date.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function ReadingHistory() {
  const [items, setItems] = useState<ReadingHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<HistoryFilter>("all");

  const loadHistory = async () => {
    try {
      setLoading(true);
      setError("");
      setItems(await readingProgressService.listHistory());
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

  const filteredItems = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return items.filter((item) => {
      const matchesSearch =
        !query ||
        item.title.toLocaleLowerCase().includes(query) ||
        item.author.toLocaleLowerCase().includes(query) ||
        item.format.toLocaleLowerCase().includes(query);
      const matchesFilter =
        filter === "all" ||
        (filter === "completed" && item.completed) ||
        (filter === "in-progress" && !item.completed);
      return matchesSearch && matchesFilter;
    });
  }, [items, search, filter]);

  const removeEntry = async (materialId: string) => {
    try {
      setBusy(true);
      setActionError("");
      await readingProgressService.removeHistoryEntry(materialId);
      setItems((current) =>
        current.filter((item) => item.materialId !== materialId),
      );
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : "Could not remove this history entry.",
      );
    } finally {
      setBusy(false);
    }
  };

  const clearAll = async () => {
    if (
      !window.confirm(
        "Clear your entire reading history? This will not delete any library materials.",
      )
    )
      return;
    try {
      setBusy(true);
      setActionError("");
      await readingProgressService.clearHistory();
      setItems([]);
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : "Could not clear your reading history.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto min-h-screen w-full max-w-[1100px] px-4 py-8 sm:px-6 lg:px-8">
      <Link
        to={USER_ROUTES.dashboard}
        className="mb-6 inline-flex items-center gap-2 text-sm font-medium text-brand-text hover:underline"
      >
        <ArrowLeft size={17} /> Back to dashboard
      </Link>

      <div className="mb-8">
        <p className="text-sm font-semibold uppercase tracking-wider text-brand">
          Your activity
        </p>
        <h1 className="mt-2 font-serif text-3xl font-semibold text-deep">
          Reading History
        </h1>
        <p className="mt-2 text-sm text-muted">
          Find books you finished or paused, and continue where you left off.
        </p>
        {items.length > 0 && (
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => void clearAll()}
            className="mt-4"
          >
            Clear history
          </Button>
        )}
        {actionError && (
          <p role="alert" className="mt-3 text-sm text-red-600">
            {actionError}
          </p>
        )}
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
            Books you read will appear here so you can continue later or revisit
            completed books.
          </p>
          <Button to={USER_ROUTES.favourites} className="mt-6">
            Browse my library
          </Button>
        </div>
      )}

      {!loading && !error && items.length > 0 && (
        <>
          <section
            aria-label="Search and filter reading history"
            className="mb-5 grid gap-3 rounded-xl border border-line bg-white p-4 sm:grid-cols-[minmax(0,1fr)_220px]"
          >
            <label className="relative block">
              <Search
                size={18}
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
              />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search title, author, or format"
                aria-label="Search reading history"
                className="w-full rounded-lg border border-line bg-white py-2.5 pl-10 pr-3 text-sm text-deep outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
              />
            </label>
            <label className="sr-only" htmlFor="history-status-filter">
              Filter by reading status
            </label>
            <select
              id="history-status-filter"
              value={filter}
              onChange={(event) =>
                setFilter(event.target.value as HistoryFilter)
              }
              className="rounded-lg border border-line bg-white px-3 py-2.5 text-sm text-deep outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
            >
              <option value="all">All books</option>
              <option value="in-progress">Paused / in progress</option>
              <option value="completed">Completed</option>
            </select>
          </section>

          {filteredItems.length === 0 ? (
            <div className="rounded-xl border border-line bg-white px-6 py-12 text-center">
              <p className="font-medium text-deep">
                No books match your search or filter.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setFilter("all");
                }}
                className="mt-3 text-sm font-semibold text-brand-text hover:underline"
              >
                Clear search and filter
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredItems.map((item) => (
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
                      <span
                        className={`rounded-full px-2.5 py-1 text-xs font-semibold ${item.completed ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}
                      >
                        {item.completed ? "Completed" : "Paused / in progress"}
                      </span>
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
                  <div className="flex shrink-0 flex-col gap-2 sm:self-center">
                    <Button
                      to={USER_ROUTES.reader(item.materialId, item.page)}
                      size="sm"
                    >
                      {item.completed ? "Read again" : "Continue reading"}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => void removeEntry(item.materialId)}
                    >
                      <Trash2 size={14} /> Remove
                    </Button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      )}
    </main>
  );
}

export default ReadingHistory;
