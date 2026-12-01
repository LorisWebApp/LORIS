import { chatbotKnowledgeBase, fallbackAnswer } from "./knowledgeBase";
import type { ChatbotDataIntent } from "./chatbotData";

export interface ChatbotReply {
  text: string;
  matchedTopic: string | null;
  automated: true;
}

function normalise(value: string): string {
  return value.toLowerCase().normalize("NFKC")
    .replace(/[’']/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ").trim();
}

function hasAny(query: string, patterns: RegExp[]): boolean {
  return patterns.some((pattern) => pattern.test(query));
}

/**
 * Maps common natural-language variations to the fixed, read-only operations
 * supported by chatbotData.ts. General "how do I..." help questions remain FAQs.
 */
export function getDatabaseIntent(message: string): ChatbotDataIntent | null {
  const query = normalise(message);
  if (!query) return null;

  // Bookmarks and saved-for-later items.
  if (hasAny(query, [
    /\b(bookmarks?|saved? (?:reading )?places?|pages? i saved|where i left off)\b/,
    /\b(what|which|show|list|retrieve|find).{0,45}\b(bookmarked|saved for later|saved)\b/,
    /\b(books|materials) i (?:saved|bookmarked)\b/,
    /\b(what|which|show|list|retrieve|find).{0,45}\bmy\b.{0,25}\b(books|materials|reading list)\b/,
  ]) && !hasAny(query, [/\b(add|create|make|how do i|how can i)\b/])) {
    return { type: "bookmarks" };
  }

  // Personal notes.
  if (hasAny(query, [
    /\b(my notes|notes i (?:made|wrote|saved)|saved notes)\b/,
    /\b(show|list|retrieve|find|where|what).{0,35}\bnotes?\b/,
    /\b(what|where).{0,35}\b(did i write|did i note)\b/,
  ]) && !hasAny(query, [/\b(add|create|make|how do i|how can i)\b/])) {
    return { type: "notes" };
  }

  // Highlights.
  if (hasAny(query, [
    /\b(my highlights?|highlighted passages?|text i highlighted)\b/,
    /\b(show|list|retrieve|find|what|which).{0,40}\b(highlights?|highlighted text|passages?)\b/,
    /\b(what|which).{0,35}\b(did i highlight|have i highlighted)\b/,
  ]) && !hasAny(query, [/\b(add|create|make|how do i|how can i)\b/])) {
    return { type: "highlights" };
  }

  // Favourites.
  if (hasAny(query, [
    /\b(my favourites?|my favorites?|favourite books|favorite books)\b/,
    /\b(show|list|retrieve|find|what are).{0,35}\b(favourites?|favorites?)\b/,
    /\b(books|materials) i (?:like|love|marked)\b/,
  ]) && !hasAny(query, [/\b(add|make|how do i|how can i)\b/])) {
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
      /\b(show|list|what|which|available|all|view|browse)\b/.test(query)) {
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

export function getChatbotReply(message: string): ChatbotReply {
  const query = normalise(message);
  if (!query) return { text: "Please type a question so I can try to help.", matchedTopic: null, automated: true };

  const matches = chatbotKnowledgeBase
    .map((item) => {
      const score = item.keywords.reduce((total, keyword) => {
        const normalisedKeyword = normalise(keyword);
        return total + (query.includes(normalisedKeyword) ? normalisedKeyword.split(" ").length : 0);
      }, 0);
      return { item, score };
    })
    .filter((match) => match.score > 0)
    .sort((a, b) => b.score - a.score || (b.item.priority ?? 0) - (a.item.priority ?? 0));

  if (!matches.length) return { text: fallbackAnswer, matchedTopic: null, automated: true };
  return { text: matches[0].item.answer, matchedTopic: matches[0].item.id, automated: true };
}
