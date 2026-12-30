// Run with: npx tsx scripts/test-chatbot.ts
import { getChatbotReply, getDatabaseIntent } from "../src/group-d/chatbot/chatbotEngine";
const cases: [string, string | null, string?][] = [
  ["what is loris", "about-loris"], ["whats loris?", "about-loris"], ["What does LORIS do", "about-loris"],
  ["hi", "smalltalk-greeting"], ["Hello there!", "smalltalk-greeting"], ["good morning", "smalltalk-greeting"],
  ["how are you", "smalltalk-howareyou"], ["thanks!", "smalltalk-thanks"], ["thank you so much", "smalltalk-thanks"],
  ["bye", "smalltalk-goodbye"], ["are you a robot?", "smalltalk-identity"], ["who are you", "smalltalk-identity"],
  ["what can you do", "help-capabilities"], ["help", "help-capabilities"],
  ["how do i save a book offline", "save-offline"], ["can i download a book to read without internet", "save-offline"],
  ["how do i downlaod a book", "save-offline"], ["where are my downloads", "offline-library"],
  ["my offline book expired", "offline-expiry"], ["why cant i open my offline book", "offline-expiry"],
  ["not enough storage space", "offline-storage"], ["my changes are not syncing", "sync"],
  ["how do i add a bokmark", "bookmark"], ["how to highlight text", "highlights"], ["how do i make a note", "notes"],
  ["how do i delete a note", "manage-annotations"], ["how do I remove my bookmark", "manage-annotations"],
  ["forgot my password", "password"], ["i cant log in", "signin-problem"], ["I can't sign in", "signin-problem"],
  ["how do I log out", "signout"], ["how do i sign up", "register"], ["i have an invitation code", "register"],
  ["how do I contact support", "support"], ["I want to speak to a real person", "support"],
  ["book wont open", "reader-problem"], ["i dont have access to this book", "access-denied"],
  ["can i install this as an app on my phone", "install-app"], ["who can use loris", "who-can-use"],
  ["is my data private", "privacy"], ["where do i change my profile", "account-settings"],
  ["how do i continue where i stopped reading", "reading-progress"], ["how do i find a book", "find-material"],
  ["how can i search the catalogue", "find-material"], ["add to favourites", "favourites"],
  ["what's the weather like", null], ["asdf qwer", null], ["tell me a joke", null],
];
let bad = 0;
for (const [q, want] of cases) {
  const r = getChatbotReply(q);
  const ok = r.matchedTopic === want;
  if (!ok) { bad++; console.log("FAIL", JSON.stringify(q), "→", r.matchedTopic, "(want", want + ")", r.suggestions ?? ""); }
}
console.log(`single-turn: ${cases.length - bad}/${cases.length} ok`);

// follow-ups
const fu: [string, string, string | null, RegExp][] = [
  ["how do i save a book offline", "how long does it last", "save-offline", /expiry/],
  ["how do i save a book offline", "tell me more", "save-offline", /kept on this device/],
  ["how do i reset my password", "i didnt get the email", "password", /spam/],
  ["how do i find a book", "i cannot find it", "find-material", /shorter/],
  ["what is loris", "explain more", "about-loris", /In short/],
];
for (const [first, second, topic, re] of fu) {
  const a = getChatbotReply(first);
  const b = getChatbotReply(second, { lastTopic: a.matchedTopic });
  const ok = b.matchedTopic === topic && re.test(b.text);
  if (!ok) { bad++; console.log("FAIL followup", first, "→", second, "→", b.matchedTopic, b.text.slice(0, 60)); }
}
console.log("tell me more, no context:", getChatbotReply("tell me more").text);
console.log("fallback:", getChatbotReply("bookmarks and cookies and zebras?").suggestions);
console.log("no:", getChatbotReply("no").matchedTopic);

const db: [string, string | null][] = [
  ["show my bookmarks", "bookmarks"], ["show my bokmarks", "bookmarks"], ["what notes do i have", "notes"],
  ["list my favourties", "favourites"], ["how many books are there in loris", "count_materials"],
  ["find books about networking", "search_materials"], ["what categories are available", "categories"],
  ["Have I written any notes recently?", "notes"], ["do i have any notes", "notes"], ["what are my notes", "notes"], ["show my latest notes", "notes"],
  ["how many caetegories are in the library", "categories"], ["how many categories are there", "categories"],
  ["Which passages have I highlighted?", "highlights"], ["what about my highlights", "highlights"], ["do i have any favourites", "favourites"],
  ["how do i delete a note", null], ["can i delete my notes", null], ["how do i add a note", null],
  ["how do i add a bookmark", null], ["what is loris", null], ["how do i find a book", null], ["show my highlights", "highlights"],
  ["what have i downloaded offline", "offline_downloads"], ["show my reading progress", "reading_progress"],
];
for (const [q, want] of db) {
  const got = getDatabaseIntent(q);
  const gt = got ? got.type : null;
  if (gt !== want) { bad++; console.log("FAIL db", q, "→", gt, "want", want, JSON.stringify(got)); }
}
console.log(bad ? `${bad} failures` : "ALL OK");
if (bad) process.exit(1);
