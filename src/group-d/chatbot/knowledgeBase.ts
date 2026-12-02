export interface ChatbotFollowUp {
  /** Phrases that trigger this follow-up when the previous answer was about the parent topic. */
  keywords: string[];
  answer: string;
}

export interface ChatbotKnowledgeItem {
  id: string;
  /** Phrases a user might say. All content words of a phrase must be present (any order). */
  keywords: string[];
  answer: string;
  /** A natural-language question shown as a clickable suggestion for this topic. */
  question?: string;
  /** Longer explanation used for "tell me more" / "I don't understand". */
  more?: string;
  /** Context-aware answers to short follow-ups such as "what if it expired?". */
  followUps?: ChatbotFollowUp[];
  /** Tie-breaker between topics with equal scores. */
  priority?: number;
  /** Small-talk topics never show the "Was this helpful?" prompt. */
  smalltalk?: boolean;
}

export const chatbotKnowledgeBase: ChatbotKnowledgeItem[] = [
  // ───────────────────────────── About LORIS ─────────────────────────────
  {
    id: "about-loris",
    keywords: [
      "what is loris", "about loris", "loris", "what is this", "what is this app", "what is this platform",
      "what does loris do", "what is it for", "tell me about this", "purpose of loris", "explain loris",
    ],
    question: "What is LORIS?",
    answer:
      "LORIS is your organisation's digital library. You can browse the Catalogue, read materials in the built-in reader, add bookmarks, notes and highlights, keep favourites, and save authorised materials to read offline.\nAsk me about any of these, or about your account and support.",
    more:
      "In short: find a material in the Catalogue, open it in the reader, and mark it up with bookmarks, notes and highlights. Saved materials can be downloaded for offline reading while your permission lasts, and anything you change offline is synchronised when you reconnect.",
    priority: 5,
  },
  {
    id: "help-capabilities",
    keywords: [
      "what can you do", "how can you help", "what can i ask", "what do you know", "your features",
      "help", "help me", "options", "menu", "topics", "capabilities", "how do you work",
    ],
    question: "What can you help me with?",
    answer:
      "I can answer questions about LORIS and look up your own library data. For example:\n• “How do I save a book for offline reading?”\n• “Show my bookmarks” or “Show my notes”\n• “Find books about networking”\n• “How many books are there?”\n• “What categories are available?”\nI can also point you to support if you need a person.",
    priority: 6,
    smalltalk: true,
  },
  {
    id: "who-can-use",
    keywords: [
      "who can use loris", "who is loris for", "user roles", "roles", "role", "administrator", "organisation account",
      "who can upload", "who manages", "platform manager", "member",
    ],
    question: "Who can use LORIS and what are the roles?",
    answer:
      "LORIS is used through your organisation. Readers browse and read materials, organisation administrators manage materials and members, and platform managers review organisation registration requests.\nIf you need a different level of access, ask your organisation administrator.",
    priority: 8,
  },
  {
    id: "privacy",
    keywords: [
      "privacy", "private", "who can see my notes", "who can see my data", "is my data safe", "is it secure",
      "secure", "safe", "my data", "personal data",
    ],
    question: "Is my data private?",
    answer:
      "Your bookmarks, notes, highlights and favourites belong to your account, and I can only look up your own records. For questions about how your organisation handles data, contact your organisation administrator.",
    priority: 8,
  },

  // ───────────────────────────── Finding & reading ─────────────────────────────
  {
    id: "find-material",
    keywords: [
      "find a book", "find book", "search book", "search for a book", "look for a book", "find material", "search catalogue",
      "catalogue", "browse catalogue", "how do i search", "filter", "filter by category", "category filter", "find by author",
    ],
    question: "How do I find a book?",
    answer:
      "Open the Catalogue and use the search bar to look for a title, author, subject, or keyword. You can narrow the results using the available category filters.\nTip: you can also ask me directly, for example “find books about networking”.",
    more:
      "In the Catalogue, type part of a title, an author's name or a subject into the search bar, then use the category filters to narrow the list. Select a material to see its details and open it in the reader.",
    followUps: [
      { keywords: ["cannot find", "no result", "nothing found", "not showing", "missing"],
        answer: "Try a shorter or different keyword, check the spelling, and clear any category filter. Materials only appear if they are published and available to your organisation — if you expect to see one, ask your organisation administrator." },
    ],
    priority: 10,
  },
  {
    id: "read-material",
    keywords: [
      "how do i read a book", "read a book", "open a book", "open book", "start reading", "use the reader", "reader", "how to read",
    ],
    question: "How do I read a book?",
    answer:
      "Find the material in the Catalogue, open its details page, and choose to read it. The reader lets you add bookmarks, notes and highlights as you go, and your progress is recorded so you can continue later.",
    priority: 10,
  },
  {
    id: "reading-progress",
    keywords: [
      "reading progress", "continue reading", "resume reading", "where did i stop", "where i stopped", "pick up where i left",
      "last read", "keep my place", "progress",
    ],
    question: "How do I continue where I stopped reading?",
    answer:
      "LORIS records your reading progress as you read, so you can pick up where you left off. You can also bookmark a page to mark a spot yourself.\nTry asking me “show my reading progress” to see your latest records.",
    priority: 10,
  },
  {
    id: "reader-problem",
    keywords: [
      "cannot open book", "book will not open", "book not loading", "not loading", "will not load", "reader not working",
      "blank page", "stuck loading", "book problem", "cannot read", "page not loading", "pdf problem", "material problem",
    ],
    question: "A book won't open — what should I do?",
    answer:
      "If a material won't open, check your internet connection, refresh the page, and try again. If it is an offline copy, check its expiry in Offline Library.\nIf it still fails, submit a support ticket with the title of the material and what you see, and the team will look into it.",
    priority: 14,
  },
  {
    id: "access-denied",
    keywords: [
      "access denied", "not authorised", "not authorized", "no access", "do not have access", "cannot access", "permission denied",
      "restricted", "forbidden", "not allowed", "locked", "need permission", "request access",
    ],
    question: "Why can't I access a material?",
    answer:
      "Access to materials depends on your organisation's permissions. If a material is restricted or you are told you aren't authorised, ask your organisation administrator to check your access, or submit a support ticket.",
    priority: 14,
  },

  // ───────────────────────────── Offline ─────────────────────────────
  {
    id: "save-offline",
    keywords: [
      "save offline", "download offline", "offline reading", "read offline", "save a book", "save book", "download book",
      "download", "offline", "available offline", "use without internet", "read without internet",
    ],
    question: "How do I save a book for offline reading?",
    answer:
      "Open an authorised material from the Catalogue and choose Save Offline. Once the download finishes, open Offline Library to find it. Offline access is available only until the permission expiry shown by LORIS.",
    more:
      "Offline copies are kept on this device, so you need to be online when you save them. Each copy has its own permission expiry. Anything you change while offline — bookmarks, notes, highlights — is queued and synchronised when you reconnect.",
    followUps: [
      { keywords: ["expiry", "expire", "how long", "last"],
        answer: "Each offline copy is available only until the permission expiry that LORIS shows for it. After that date you'll need to reconnect and renew access before you can open it offline." },
      { keywords: ["not available", "no save offline", "cannot save", "missing", "grey", "disabled"],
        answer: "Save Offline is only offered for materials your organisation has authorised for offline use, and you need to be online to download. If the option is missing for a material you should have, contact your organisation administrator." },
    ],
    priority: 20,
  },
  {
    id: "offline-library",
    keywords: [
      "offline library", "saved books", "saved materials", "where are my downloads", "my downloads", "downloaded books",
      "find downloads", "downloaded", "what have i downloaded",
    ],
    question: "Where are my offline downloads?",
    answer:
      "Open Offline Library from your account navigation. It lists materials saved on this device, their file sizes, and their offline-access status.\nYou can also ask me “show my offline downloads”.",
    priority: 16,
  },
  {
    id: "offline-expiry",
    keywords: [
      "offline expiry", "offline expire", "access expire", "offline access expire", "how long offline", "offline permission",
      "permission expired", "expired", "expiry", "offline not working", "cannot open offline", "offline book will not open",
    ],
    question: "Why did my offline book expire?",
    answer:
      "Offline copies are available only until the expiry shown for each material. Once it passes, the saved copy can't be opened until access is renewed. Reconnect to the internet, check the material in Offline Library, and ask your organisation administrator if renewal isn't offered.",
    priority: 18,
  },
  {
    id: "offline-storage",
    keywords: [
      "storage", "storage full", "not enough space", "out of space", "how much space", "free space", "device space",
      "file size", "how big", "memory full",
    ],
    question: "How much storage do offline books use?",
    answer:
      "Offline copies are stored on this device, so they use its storage. Offline Library shows the file size of each saved material, and the storage indicator below shows roughly how much space is left. If space is low, free some up on your device before saving more.",
    priority: 16,
  },
  {
    id: "sync",
    keywords: [
      "sync", "synchronise", "synchronize", "pending changes", "not syncing", "sync now", "sync status", "changes not saved",
      "lost my changes", "conflict", "offline changes", "queued",
    ],
    question: "My changes aren't syncing — what should I do?",
    answer:
      "LORIS queues supported offline changes on this device. When you reconnect, open the sync status in Offline Library and try Sync Now. Some changes may require conflict resolution or renewed permission.",
    more:
      "While offline, bookmarks, notes and highlights are stored locally and added to a queue. When your connection returns they're sent to your account. If something can't be applied automatically — for example because it was changed elsewhere, or your permission has expired — it needs your attention in Offline Library.",
    priority: 15,
  },
  {
    id: "install-app",
    keywords: [
      "install", "install app", "add to home screen", "mobile app", "app store", "download app", "pwa", "use on mobile",
      "use on my phone", "desktop app",
    ],
    question: "Can I install LORIS as an app?",
    answer:
      "Yes. LORIS works in your browser and can be installed like an app on supported devices. Look for Install or Add to Home Screen in your browser's menu. Installing makes it quicker to open and helps offline reading.",
    priority: 12,
  },

  // ───────────────────────────── Annotations ─────────────────────────────
  {
    id: "bookmark",
    keywords: ["bookmark", "add a bookmark", "save my place", "mark my page", "mark a page", "remember my page"],
    question: "How do I add a bookmark?",
    answer:
      "While reading a material, use the Bookmark action. Your bookmark is associated with your account and will be queued for synchronisation if you are offline.\nYou can review them any time on the Notes & Bookmarks page, or ask me “show my bookmarks”.",
    priority: 10,
  },
  {
    id: "notes",
    keywords: ["add note", "notes", "note", "make a note", "write a note", "take notes", "annotate"],
    question: "How do I add a note?",
    answer:
      "Open the reader and use the Notes feature to add a note. If you are offline, LORIS stores the change locally and attempts to synchronise it when you reconnect.\nYou can review your notes on the Notes & Bookmarks page, or ask me “show my notes”.",
    priority: 10,
  },
  {
    id: "highlights",
    keywords: ["highlight", "highlights", "highlight text", "highlight a passage", "colour highlight", "underline"],
    question: "How do I highlight text?",
    answer:
      "Select the text in the reader and use the Highlight action. Offline changes are queued for synchronisation when your connection returns.\nAsk me “show my highlights” to see your recent ones.",
    priority: 10,
  },
  {
    id: "manage-annotations",
    keywords: [
      "delete bookmark", "delete note", "delete highlight", "edit note", "edit bookmark", "edit highlight",
      "change my note", "remove my note", "remove my bookmark", "remove highlight", "review my notes", "notes and bookmarks page",
    ],
    question: "How do I edit or remove a note or bookmark?",
    answer:
      "Open Notes & Bookmarks from your account navigation to review your saved bookmarks, notes and highlights. If an option you need isn't available there, submit a support ticket and the team will help.",
    priority: 22,
  },
  {
    id: "favourites",
    keywords: ["favourite", "favourites", "add to favourites", "my library", "save to my library", "star a book"],
    question: "How do I access my favourites?",
    answer:
      "Use the Favourite action on a material card or its details page. You can find saved favourites in My Library.\nYou can also ask me “show my favourites”.",
    priority: 10,
  },

  // ───────────────────────────── Account ─────────────────────────────
  {
    id: "password",
    keywords: [
      "forgot password", "reset password", "change password", "password", "lost my password", "new password", "recover account",
      "forgot my details",
    ],
    question: "How do I reset my password?",
    answer:
      "On the sign-in page, select Forgot Password and follow the instructions sent to your registered email address. If you no longer have access to that email, contact your organisation administrator.",
    followUps: [
      { keywords: ["email", "not received", "no email", "did not get", "spam", "not arrive"],
        answer: "Check your spam or junk folder, make sure you entered the email address you registered with, and wait a few minutes before trying again. If no email arrives, contact your organisation administrator." },
    ],
    priority: 15,
  },
  {
    id: "signin-problem",
    keywords: [
      "cannot signin", "signin problem", "signin not working", "wrong password", "invalid credentials", "incorrect password",
      "account locked", "will not let me in", "unable to signin", "signin failed", "signin error", "signin",
    ],
    question: "I can't sign in — what should I do?",
    answer:
      "Check that your email and password are typed correctly (watch for Caps Lock). If you've forgotten your password, use Forgot Password on the sign-in page. If you've only just joined, make sure you finished registering with your organisation's invitation code.\nStill stuck? Contact your organisation administrator or submit a support ticket.",
    priority: 16,
  },
  {
    id: "signout",
    keywords: ["signout", "sign me out", "end session", "leave my account"],
    question: "How do I sign out?",
    answer: "Use the Sign out option in the account navigation. It's a good idea to sign out on shared devices.",
    priority: 14,
  },
  {
    id: "register",
    keywords: [
      "register", "join", "invitation code", "invite code", "get an account", "how do i join", "new member",
      "register my organisation", "organisation registration", "add my organisation",
    ],
    question: "How do I register?",
    answer:
      "To join, register with the invitation code your organisation gave you. If your organisation isn't on LORIS yet, it can submit an organisation registration request, which is reviewed before access is granted.",
    priority: 14,
  },
  {
    id: "account-settings",
    keywords: [
      "profile", "account", "settings", "my details", "change my name", "update my details", "preferences", "my account",
      "change email", "edit profile",
    ],
    question: "Where can I change my profile or settings?",
    answer:
      "Open Profile or Settings from your account navigation to review your details and preferences.",
    priority: 9,
  },

  {
    id: "delete-account",
    keywords: [
      "delete my account", "delete account", "close my account", "close account", "remove my account", "deactivate my account",
      "cancel my account", "leave loris", "erase my data",
    ],
    question: "Can I delete my account?",
    answer:
      "I can't close or delete accounts. Accounts are managed through your organisation, so please contact your organisation administrator, or submit a support ticket and explain what you need.",
    priority: 18,
  },
  {
    id: "cost",
    keywords: ["price", "how much does it cost", "subscription", "is it free", "is loris free", "does it cost", "pay for loris", "fees"],
    question: "Does LORIS cost anything?",
    answer:
      "Access to LORIS is provided through your organisation. For questions about fees or subscriptions, contact your organisation administrator.",
    priority: 12,
  },

  // ───────────────────────────── Support ─────────────────────────────
  {
    id: "support",
    keywords: [
      "support", "ticket", "report a problem", "contact support", "contact", "speak to someone", "talk to a person",
      "human", "real person", "agent", "complaint", "feedback", "report a bug", "problem", "need help from a person",
    ],
    question: "How do I submit a support ticket?",
    answer:
      "Open System Support from your account menu and submit a support ticket with a clear description of the issue. If the issue cannot be resolved by this assistant, contact your organisation administrator.",
    priority: 20,
  },

  // ───────────────────────────── Small talk ─────────────────────────────
  {
    id: "smalltalk-greeting",
    keywords: ["hello", "hello there", "greetings", "is anyone there", "anybody there", "are you there"],
    answer: "Hello! I'm the Library Assistant. Ask me how to find books, read offline, manage bookmarks and notes, or recover your account — or ask me to show your own bookmarks, notes and favourites.",
    priority: 1,
    smalltalk: true,
  },
  {
    id: "smalltalk-howareyou",
    keywords: ["how are you", "how are you doing", "how is it going", "how do you do"],
    answer: "I'm doing well, thank you for asking! How can I help with the library today?",
    priority: 2,
    smalltalk: true,
  },
  {
    id: "smalltalk-identity",
    keywords: [
      "who are you", "what are you", "are you a robot", "are you a bot", "are you human", "are you real", "are you ai",
      "your name", "who made you", "who built you", "are you a person",
    ],
    answer: "I'm the Library Assistant, an automated helper built into LORIS. I answer from LORIS help topics and can look up your own library records, but I'm not a person. If you need one, submit a support ticket and the team will help.",
    priority: 4,
    smalltalk: true,
  },
  {
    id: "smalltalk-thanks",
    keywords: ["thanks", "thanks a lot", "thanks so much", "much appreciated", "that helped", "that was helpful", "helpful"],
    answer: "You're welcome! Let me know if there's anything else I can help with.",
    priority: 2,
    smalltalk: true,
  },
  {
    id: "smalltalk-affirm",
    keywords: ["yes", "yeah", "yep", "ok", "okay", "sure", "great", "cool", "nice", "perfect", "awesome", "got it", "understood", "alright"],
    answer: "Glad to hear it! Ask me anything else about LORIS whenever you're ready.",
    priority: 1,
    smalltalk: true,
  },
  {
    id: "smalltalk-goodbye",
    keywords: ["goodbye", "see you later", "talk later", "that is all", "that is all for now", "nothing else", "i am done"],
    answer: "Goodbye! I'm here whenever you need help with the library.",
    priority: 2,
    smalltalk: true,
  },
];

export const fallbackAnswer =
  "I'm not sure I understood that. I can help with catalogue searches, offline reading, bookmarks, notes, highlights, favourites, password recovery, synchronisation, and support tickets. Try rephrasing, or open System Support for further assistance.";

/** Used when someone replies "no" / "not really" to an answer. */
export const notHelpfulAnswer =
  "Sorry that didn't help. Try rephrasing your question with a few key words — for example “offline expiry” or “reset password” — or submit a support ticket and the team will help.";

/** Used when someone asks for "more" without an earlier topic to expand on. */
export const noContextAnswer =
  "I'd be happy to explain — which topic would you like to know more about?";
