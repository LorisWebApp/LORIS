import {
  chatbotKnowledgeBase,
  fallbackAnswer,
  noContextAnswer,
  notHelpfulAnswer,
  type ChatbotKnowledgeItem,
} from "./knowledgeBase";
import type { ChatbotDataIntent } from "./chatbotData";
import { STOP_WORDS, contentTokens, editDistance, parseQuery, phraseTokens, type ParsedQuery } from "./textUtils";

export interface ChatbotContext {
  /** Topic id of the assistant's previous answer, used to resolve follow-up questions. */
  lastTopic?: string | null;
}

export interface ChatbotReply {
  text: string;
  matchedTopic: string | null;
  automated: true;
  /** Clickable follow-up questions ("Did you mean…?" / related topics). */
  suggestions?: string[];
  /** True for greetings, thanks and similar replies that don't need a helpfulness prompt. */
  smalltalk?: boolean;
}

function normalise(value: string): string {
  return value.toLowerCase().normalize("NFKC")
    .replace(/[’']/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ").trim();
}

/** "How do I add / delete a note" are help questions, not requests to list records. */
const HOW_TO_OR_MANAGE = /\b(add|create|make|delete|remove|edit|change|rename|export|print|how do i|how can i)\b/;

function hasAny(query: string, patterns: RegExp[]): boolean {
  return patterns.some((pattern) => pattern.test(query));
}

/** Words the database-intent patterns look for; used to repair typos like "bokmarks" or "favourties". */
const DATABASE_WORDS = [
  "bookmarks", "bookmarked", "notes", "highlights", "highlighted", "passages", "favourites", "favorites", "favourite",
  "progress", "reading", "currently", "downloads", "downloaded", "offline", "categories", "category", "materials",
  "resources", "catalogue", "catalog", "retrieve", "browse", "available", "saved", "wrote",
];
const DATABASE_WORD_SET = new Set(DATABASE_WORDS);

/** Replaces near-miss spellings of database vocabulary so the regex intents still fire. */
function correctSurface(message: string): string {
  return message.split(/(\s+)/).map((part) => {
    const word = part.toLowerCase().replace(/[^\p{L}]/gu, "");
    if (word.length < 5 || DATABASE_WORD_SET.has(word) || STOP_WORDS.has(word)) return part;
    const max = word.length >= 8 ? 2 : 1;
    let best: string | null = null;
    let bestDistance = max + 1;
    for (const candidate of DATABASE_WORDS) {
      const distance = editDistance(word, candidate, max);
      if (distance < bestDistance) { best = candidate; bestDistance = distance; }
    }
    return best ?? part;
  }).join("");
}

/**
 * Maps common natural-language variations to the fixed, read-only operations
 * supported by chatbotData.ts. General "how do I..." help questions remain FAQs.
 */
export function getDatabaseIntent(message: string): ChatbotDataIntent | null {
  const query = normalise(correctSurface(message));
  if (!query) return null;

  // Bookmarks and saved-for-later items.
  if (hasAny(query, [
    /\b(bookmarks?|saved? (?:reading )?places?|pages? i saved|where i left off)\b/,
    /\b(what|which|show|list|retrieve|find).{0,45}\b(bookmarked|saved for later|saved)\b/,
    /\b(books|materials) i (?:saved|bookmarked)\b/,
    /\b(what|which|show|list|retrieve|find).{0,45}\bmy\b.{0,25}\b(books|materials|reading list)\b/,
  ]) && !HOW_TO_OR_MANAGE.test(query)) {
    return { type: "bookmarks" };
  }

  // Personal notes.
  if (hasAny(query, [
    /\b(my notes|notes i (?:made|wrote|saved)|saved notes)\b/,
    /\b(show|list|retrieve|find|where|what).{0,35}\bnotes?\b/,
    /\b(what|where).{0,35}\b(did i write|did i note)\b/,
    /\b(have i|did i|do i have|do i own)\b.{0,30}\b(notes?|written|wrote)\b/,
    /\b(recent|latest|last|newest|new) notes?\b/,
    /\bnotes? (?:i have|i made|i wrote|i took|i created|i saved|i added)\b/,
  ]) && !HOW_TO_OR_MANAGE.test(query)) {
    return { type: "notes" };
  }

  // Highlights.
  if (hasAny(query, [
    /\b(my highlights?|highlighted passages?|text i highlighted)\b/,
    /\b(show|list|retrieve|find|what|which).{0,40}\b(highlights?|highlighted text|passages?)\b/,
    /\b(what|which).{0,35}\b(did i highlight|have i highlighted)\b/,
    /\b(have i|did i|do i have)\b.{0,30}\b(highlights?|highlighted)\b/,
    /\b(recent|latest|last|newest) highlights?\b/,
  ]) && !HOW_TO_OR_MANAGE.test(query)) {
    return { type: "highlights" };
  }

  // Favourites.
  if (hasAny(query, [
    /\b(my favourites?|my favorites?|favourite books|favorite books)\b/,
    /\b(show|list|retrieve|find|what are).{0,35}\b(favourites?|favorites?)\b/,
    /\b(books|materials) i (?:like|love|marked)\b/,
    /\b(have i|do i have|did i)\b.{0,30}\b(favourites?|favorites?|favourited|favorited)\b/,
  ]) && !HOW_TO_OR_MANAGE.test(query)) {
    return { type: "favourites" };
  }

  // Reading activity.
  if (hasAny(query, [
    /\b(reading progress|currently reading|where did i stop|where i stopped|last read|reading activity)\b/,
    /\b(what|which|show|list|how).{0,35}\b(am i reading|have i read|my progress)\b/,
  ])) {
    return { type: "reading_progress" };
  }

  // Offline downloads.
  if (hasAny(query, [
    /\b(offline downloads?|downloaded (?:books|materials|resources)|saved offline|available offline)\b/,
    /\b(what|which|show|list|retrieve).{0,35}\b(downloaded|offline)\b/,
  ]) && !hasAny(query, [/\b(how do i|how can i|where do i)\b/])) {
    return { type: "offline_downloads" };
  }

  // Catalogue categories.
  if (/\b(categories|category|catalogue categories|subject areas)\b/.test(query) &&
      /\b(show|list|what|which|available|all|view|browse|how many|count|number of|total)\b/.test(query)) {
    return { type: "categories" };
  }

  const countRequest = hasAny(query, [
    /\bhow many\b/, /\b(count|number of|total number)\b/,
    /\b(how much|total).{0,20}\b(materials?|books?|resources?)\b/,
  ]);
  const searchRequest = hasAny(query, [
    /\b(find|search|look for|show me|list|browse|look up)\b/,
    /\b(materials?|books?|resources?).{0,20}\b(about|on|related to|covering)\b/,
  ]);
  const mentionsMaterials = /\b(materials?|books?|resources?|catalogue|catalog)\b/.test(query);

  if ((countRequest || searchRequest) && mentionsMaterials) {
    const stopWords = new Set([
      "find", "search", "look", "for", "show", "me", "list", "browse", "up",
      "how", "many", "much", "count", "number", "of", "total", "there", "are", "is",
      "the", "a", "an", "all", "available", "materials", "material", "books", "book",
      "resources", "resource", "catalogue", "catalog", "do", "we", "have", "in",
      "on", "about", "related", "to", "covering", "please", "can", "you", "could",
      "i", "want", "would", "like", "some", "any", "that", "which",
    ]);
    const term = query.split(" ").filter((word) => !stopWords.has(word)).join(" ").trim();

    if (countRequest) return { type: "count_materials", term };
    // "How do I find a book?" is an FAQ; "find books about networking" is a query.
    if (term || /\b(show|list|browse) (?:me )?(?:all )?(?:books|materials|resources)\b/.test(query)) {
      return { type: "search_materials", term };
    }
  }

  return null;
}

// ───────────────────────────── Knowledge-base matching ─────────────────────────────

interface KeywordEntry {
  /** Canonical content tokens that must all appear (any order). */
  content: string[];
  /** Full canonical phrase, used when contiguous matching is required. */
  full: string[];
  /** Short stop-word phrases ("how are you") must match as an exact run of words. */
  contiguous: boolean;
}

interface IndexedItem {
  item: ChatbotKnowledgeItem;
  entries: KeywordEntry[];
  followUps: { answer: string; entries: KeywordEntry[] }[];
  vocabulary: Set<string>;
}

function buildEntry(phrase: string): KeywordEntry | null {
  const full = phraseTokens(phrase);
  const content = contentTokens(phrase);
  if (!full.length) return null;
  const hasStopWord = full.length !== content.length;
  return { content, full, contiguous: content.length === 0 || (content.length === 1 && hasStopWord) };
}

const INDEX: IndexedItem[] = chatbotKnowledgeBase.map((item) => {
  const entries = item.keywords.map(buildEntry).filter((e): e is KeywordEntry => e !== null);
  const followUps = (item.followUps ?? []).map((f) => ({
    answer: f.answer,
    entries: f.keywords.map(buildEntry).filter((e): e is KeywordEntry => e !== null),
  }));
  const vocabulary = new Set<string>();
  for (const entry of entries) entry.content.forEach((t) => vocabulary.add(t));
  for (const followUp of followUps) for (const entry of followUp.entries) entry.content.forEach((t) => vocabulary.add(t));
  if (item.question) contentTokens(item.question).forEach((t) => vocabulary.add(t));
  return { item, entries, followUps, vocabulary };
});

const BY_ID = new Map(INDEX.map((entry) => [entry.item.id, entry]));

/** Every word the assistant knows; unknown user words are corrected towards these. */
const VOCABULARY: ReadonlySet<string> = new Set(INDEX.flatMap((entry) => [...entry.vocabulary]));

function containsRun(haystack: string[], needle: string[]): boolean {
  if (!needle.length || needle.length > haystack.length) return false;
  for (let i = 0; i <= haystack.length - needle.length; i += 1) {
    if (needle.every((token, j) => haystack[i + j] === token)) return true;
  }
  return false;
}

/** Returns a match weight (0 = no match) for one keyword entry against the parsed query. */
function matchEntry(entry: KeywordEntry, query: ParsedQuery): number {
  if (entry.contiguous) {
    // Only trust bare stop-word phrases in short messages ("how are you"), not inside long questions.
    if (query.allTokens.length > entry.full.length + 3) return 0;
    return containsRun(query.allTokens, entry.full) ? Math.max(1.5, entry.full.length * 0.7) : 0;
  }
  const present = new Set(query.tokens);
  if (!entry.content.every((token) => present.has(token))) return 0;
  const adjacent = entry.content.length > 1 && containsRun(query.tokens, entry.content);
  return entry.content.length + (adjacent ? 0.5 : 0);
}

interface ScoredItem { indexed: IndexedItem; score: number }

function scoreItems(query: ParsedQuery): ScoredItem[] {
  const scored: ScoredItem[] = [];
  for (const indexed of INDEX) {
    const weights = indexed.entries.map((entry) => matchEntry(entry, query)).filter((w) => w > 0);
    if (!weights.length) continue;
    const best = Math.max(...weights);
    // Extra corroborating phrases nudge the score, and priority only breaks ties.
    const score = best + 0.3 * (weights.length - 1) + (indexed.item.priority ?? 0) / 1000;
    scored.push({ indexed, score });
  }
  return scored.sort((a, b) => b.score - a.score);
}

const CONTINUATION = /\b(more|details?|elaborate|explain|clarify|expand|go on|dont understand|do not understand|confused|not clear|unclear|what do you mean|say that again|again)\b/;
const PRONOUNS = new Set(["it", "that", "this", "those", "them", "one", "also", "too", "then", "else", "instead"]);
const NEGATIVE = /^(no|nope|nah|not really|no thanks?|that did not help|did not help|not helpful|that was not helpful|wrong|that is wrong)$/;

function suggestionFor(id: string): string | null {
  return BY_ID.get(id)?.item.question ?? null;
}

const DEFAULT_SUGGESTION_IDS = ["find-material", "save-offline", "support"];

/** Partial-overlap guesses for messages with no confident match. */
function closestTopics(query: ParsedQuery, limit = 3): string[] {
  const words = new Set(query.tokens);
  if (!words.size) return [];
  return INDEX
    .filter(({ item }) => item.question && !item.smalltalk)
    .map((indexed) => {
      let overlap = 0;
      for (const word of words) if (indexed.vocabulary.has(word)) overlap += 1;
      return { id: indexed.item.id, overlap, priority: indexed.item.priority ?? 0 };
    })
    .filter((candidate) => candidate.overlap > 0)
    .sort((a, b) => b.overlap - a.overlap || b.priority - a.priority)
    .slice(0, limit)
    .map((candidate) => candidate.id);
}

function toSuggestions(ids: string[]): string[] {
  return ids.map(suggestionFor).filter((q): q is string => Boolean(q));
}

export function getChatbotReply(message: string, context: ChatbotContext = {}): ChatbotReply {
  const trimmed = message.trim();
  if (!trimmed) return { text: "Please type a question so I can try to help.", matchedTopic: null, automated: true };

  const query = parseQuery(trimmed, VOCABULARY);
  if (NEGATIVE.test(query.text)) {
    return { text: notHelpfulAnswer, matchedTopic: "smalltalk-negative", automated: true, smalltalk: true, suggestions: toSuggestions(DEFAULT_SUGGESTION_IDS) };
  }

  const matches = scoreItems(query);
  const top = matches[0];
  const confident = Boolean(top && top.score >= 1);
  const last = context.lastTopic ? BY_ID.get(context.lastTopic) : undefined;
  const lastIsSubstantive = Boolean(last && !last.item.smalltalk);

  if (lastIsSubstantive && last) {
    const wantsContinuation = CONTINUATION.test(query.text);
    const hasPronoun = query.allTokens.some((t) => PRONOUNS.has(t));
    const unrelated = confident && top.indexed.item.id !== last.item.id && top.score >= 2 && !hasPronoun;

    // Context-aware follow-ups such as "what if it expired?" after an offline answer.
    if (!unrelated) {
      for (const followUp of last.followUps) {
        if (followUp.entries.some((entry) => matchEntry(entry, query) > 0)) {
          return { text: followUp.answer, matchedTopic: last.item.id, automated: true };
        }
      }
    }
    // "tell me more", "I don't understand": expand on the previous answer.
    if (wantsContinuation && !unrelated) {
      const text = last.item.more ?? `Let me put that another way. ${last.item.answer}`;
      return { text, matchedTopic: last.item.id, automated: true };
    }
  } else if (CONTINUATION.test(query.text) && !(confident && top.score >= 2)) {
    return { text: noContextAnswer, matchedTopic: null, automated: true, suggestions: toSuggestions(DEFAULT_SUGGESTION_IDS) };
  }

  if (!confident) {
    const ids = closestTopics(query);
    if (ids.length) {
      return {
        text: "I'm not sure I understood that exactly. Did you mean one of these? If not, try rephrasing, or open System Support for further assistance.",
        matchedTopic: null,
        automated: true,
        suggestions: toSuggestions(ids),
      };
    }
    return { text: fallbackAnswer, matchedTopic: null, automated: true, suggestions: toSuggestions(DEFAULT_SUGGESTION_IDS) };
  }

  // Offer the runner-up when two topics are nearly tied, since the user may have meant either.
  const runnerUp = matches[1];
  const related = runnerUp && !runnerUp.indexed.item.smalltalk && !top.indexed.item.smalltalk && top.score - runnerUp.score < 0.75
    ? toSuggestions([runnerUp.indexed.item.id])
    : [];

  return {
    text: top.indexed.item.answer,
    matchedTopic: top.indexed.item.id,
    automated: true,
    smalltalk: top.indexed.item.smalltalk,
    suggestions: related.length ? related : undefined,
  };
}
