/**
 * Language helpers for the Library Assistant. Everything runs locally in the
 * browser: no network calls, no third-party model.
 */

/** Phrase-level rewrites applied before tokenising, so variants map to one concept. */
const PHRASE_REWRITES: [RegExp, string][] = [
  [/\bwhats\b/g, "what is"],
  [/\bwhos\b/g, "who is"],
  [/\bhows\b/g, "how is"],
  [/\bwheres\b/g, "where is"],
  [/\bcant\b/g, "cannot"],
  [/\bcan not\b/g, "cannot"],
  [/\bwont\b/g, "will not"],
  [/\bdont\b/g, "do not"],
  [/\bdoesnt\b/g, "does not"],
  [/\bisnt\b/g, "is not"],
  [/\barent\b/g, "are not"],
  [/\bwasnt\b/g, "was not"],
  [/\bwerent\b/g, "were not"],
  [/\bhavent\b/g, "have not"],
  [/\bhasnt\b/g, "has not"],
  [/\bdidnt\b/g, "did not"],
  [/\bcouldnt\b/g, "could not"],
  [/\bwouldnt\b/g, "would not"],
  [/\bshouldnt\b/g, "should not"],
  [/\bim\b/g, "i am"],
  [/\bive\b/g, "i have"],
  [/\bwanna\b/g, "want to"],
  [/\bgonna\b/g, "going to"],
  [/\b(?:log|sign) ?in\b/g, "signin"],
  [/\b(?:log|sign) ?out\b/g, "signout"],
  [/\blogin\b/g, "signin"],
  [/\blogout\b/g, "signout"],
  [/\b(?:sign ?up|create (?:an |my )?account|new account)\b/g, "register"],
  [/\b(?:e book|e-book)s?\b/g, "book"],
  [/\bpass ?(?:code|word)s?\b/g, "password"],
  [/\bpin\b/g, "password"],
  [/\bno (?:internet|wifi|network|connection)\b/g, "offline"],
  [/\bwithout (?:internet|wifi|network|data)\b/g, "offline"],
  [/\bhelp ?desk\b/g, "support"],
  [/\bcustomer service\b/g, "support"],
  [/\bget in touch\b/g, "contact"],
  [/\bthank you\b/g, "thanks"],
  [/\bthank u\b/g, "thanks"],
  [/\bthx\b/g, "thanks"],
  [/\bgood (?:morning|afternoon|evening|day)\b/g, "hello"],
  [/\bsee you\b/g, "goodbye"],
  [/\bbye\b/g, "goodbye"],
];

/** Single-word synonyms mapped to the canonical word used in the knowledge base. */
const SYNONYMS: Record<string, string> = {
  favorite: "favourite", favorites: "favourite", favourites: "favourite", fav: "favourite", favs: "favourite",
  like: "favourite", liked: "favourite", starred: "favourite", star: "favourite",
  catalog: "catalogue", catalogs: "catalogue", catalogues: "catalogue",
  material: "book", materials: "book", books: "book", resource: "book", resources: "book",
  title: "book", titles: "book", document: "book", documents: "book", pdf: "book", pdfs: "book", ebook: "book", ebooks: "book",
  organization: "organisation", organizations: "organisation", organisations: "organisation",
  institution: "organisation", university: "organisation", school: "organisation", college: "organisation",
  synchronize: "sync", synchronise: "sync", synchronization: "sync", synchronisation: "sync", synchronized: "sync", synchronised: "sync", syncing: "sync", synced: "sync",
  download: "download", downloads: "download", downloaded: "download", downloading: "download",
  store: "save", stored: "save", saved: "save", saving: "save", keep: "save", kept: "save",
  remove: "delete", erase: "delete", discard: "delete", trash: "delete", clear: "delete",
  modify: "edit", change: "edit", update: "edit", rename: "edit",
  hi: "hello", hey: "hello", hiya: "hello", howdy: "hello", greetings: "hello", yo: "hello",
  thanks: "thanks", cheers: "thanks", appreciated: "thanks",
  goodbye: "goodbye", cya: "goodbye",
  error: "problem", issue: "problem", bug: "problem", broken: "problem", fault: "problem", fails: "problem", failed: "problem", failing: "problem", glitch: "problem", crash: "problem", crashes: "problem",
  stuck: "problem", wrong: "problem",
  cannot: "not", unable: "not", never: "not", no: "not", without: "not",
  hours: "time", expire: "expiry", expires: "expiry", expired: "expiry", expiring: "expiry", expiration: "expiry",
  username: "email", mail: "email",
  admin: "administrator", admins: "administrator", librarian: "administrator", manager: "administrator",
  phone: "mobile", tablet: "mobile", android: "mobile", iphone: "mobile", ios: "mobile",
  cost: "price", pay: "price", payment: "price", free: "price", fee: "price", fees: "price",
  open: "read", view: "read", reading: "read", reader: "read", opens: "read",
  look: "search", lookup: "search", locate: "search", discover: "search", browse: "search", searching: "search",
  memo: "note", jot: "note", annotate: "note", annotation: "note", annotations: "note", comment: "note", comments: "note",
  mark: "bookmark", marker: "bookmark", marked: "bookmark",
  picture: "image", photo: "image", avatar: "image",
  account: "account", profile: "account",
};

export const STOP_WORDS = new Set([
  "a", "an", "the", "is", "are", "was", "were", "be", "been", "am", "do", "does", "did", "to", "of", "in", "on", "at",
  "for", "with", "and", "or", "but", "so", "it", "its", "this", "that", "these", "those", "my", "me", "i", "you", "your",
  "we", "our", "can", "could", "would", "should", "will", "please", "pls", "just", "some", "any", "there", "here", "as",
  "by", "from", "if", "about", "into", "up", "out", "have", "has", "had", "get", "got", "want", "need",
  "like", "tell", "know", "what", "how", "where", "when", "why", "which", "who", "go", "going", "way", "tried", "try",
]);

/** Question words matter for intent, so they are kept separately from content tokens. */
const QUESTION_WORDS = new Set(["what", "how", "where", "when", "why", "which", "who"]);

function basicNormalise(value: string): string {
  let text = value.toLowerCase().normalize("NFKC")
    .replace(/[’']/g, "")
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .replace(/-/g, " ")
    .replace(/\s+/g, " ").trim();
  for (const [pattern, replacement] of PHRASE_REWRITES) text = text.replace(pattern, replacement);
  return text.replace(/\s+/g, " ").trim();
}

/** Very small suffix stemmer: enough to match plurals and verb forms without a dictionary. */
export function stem(word: string): string {
  if (word.length <= 3) return word;
  let w = word;
  if (w.endsWith("ies") && w.length > 4) return `${w.slice(0, -3)}y`;
  if (w.endsWith("sses")) return w.slice(0, -2);
  if (w.endsWith("ing") && w.length > 5) {
    w = w.slice(0, -3);
    if (/(.)\1$/.test(w)) w = w.slice(0, -1);
    return w;
  }
  if (w.endsWith("ed") && w.length > 4) {
    w = w.slice(0, -2);
    if (/(.)\1$/.test(w)) w = w.slice(0, -1);
    return w;
  }
  if (w.endsWith("es") && w.length > 4 && /(ch|sh|x|z|ss)es$/.test(word)) return w.slice(0, -2);
  if (w.endsWith("s") && !w.endsWith("ss") && !w.endsWith("us") && !w.endsWith("is")) return w.slice(0, -1);
  return w;
}

function canonical(token: string): string {
  const mapped = SYNONYMS[token] ?? token;
  const stemmed = stem(mapped);
  // A stemmed form can itself be a synonym key (e.g. "favourites" -> "favourite").
  return SYNONYMS[stemmed] ?? stemmed;
}

/** Levenshtein distance with an early exit once the distance exceeds `max`. */
export function editDistance(a: string, b: string, max = 2): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    let best = row[0];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let value = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost);
      // Count an adjacent swap ("bokmark" style typos) as one edit.
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) value = Math.min(value, prev[j - 2] + 1);
      row.push(value);
      if (value < best) best = value;
    }
    if (best > max) return max + 1;
    prev = row;
  }
  return prev[b.length];
}

export interface ParsedQuery {
  /** Lower-cased text with contractions and phrases rewritten. */
  text: string;
  /** Canonical content tokens (stop words removed, typos corrected). */
  tokens: string[];
  /** Every canonical token including stop words, in order. */
  allTokens: string[];
  questionWords: string[];
}

/** Canonicalises one knowledge-base phrase into the same token space as user queries. */
export function phraseTokens(phrase: string): string[] {
  return basicNormalise(phrase).split(" ").filter(Boolean).map(canonical);
}

export function contentTokens(phrase: string): string[] {
  return basicNormalise(phrase).split(" ").filter((t) => t && !STOP_WORDS.has(t)).map(canonical);
}

/**
 * Parses free text into canonical tokens. Unknown words are corrected towards
 * `vocabulary` (the words the assistant actually knows) when they are within a
 * small edit distance, so "bokmark" and "downlaod" still work.
 */
export function parseQuery(message: string, vocabulary: ReadonlySet<string>): ParsedQuery {
  const text = basicNormalise(message);
  const raw = text.split(" ").filter(Boolean);
  const questionWords = raw.filter((t) => QUESTION_WORDS.has(t));
  const allTokens: string[] = [];
  const tokens: string[] = [];

  for (const word of raw) {
    let token = canonical(word);
    if (!vocabulary.has(token) && !STOP_WORDS.has(word) && token.length >= 5 && !/\d/.test(token)) {
      const max = token.length >= 8 ? 2 : 1;
      let best: string | null = null;
      let bestDistance = max + 1;
      for (const candidate of vocabulary) {
        if (Math.abs(candidate.length - token.length) > max) continue;
        const distance = editDistance(token, candidate, max);
        if (distance < bestDistance) { best = candidate; bestDistance = distance; }
      }
      if (best) token = best;
    }
    allTokens.push(token);
    if (!STOP_WORDS.has(word)) tokens.push(token);
  }
  return { text, tokens, allTokens, questionWords };
}
