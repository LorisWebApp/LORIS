/**
 * Transport and dispatch layer for the floating Library Assistant.
 *
 * Database questions are mapped to the existing allowlisted read-only data
 * operations. Other questions continue through the local library knowledge
 * base. No user-supplied SQL is generated or executed.
 */
import { executeChatbotDataQuery } from '../../group-d/chatbot/chatbotData';
import { getChatbotReply, getDatabaseIntent } from '../../group-d/chatbot/chatbotEngine';
import type { BotKind } from '../../types/chat';

export type AssistantOperation = 'faq_lookup' | 'suggested_topic';

export interface AssistantRequest {
  operation: AssistantOperation;
  query: string;
  sessionId: string;
  /** Topic id of the assistant's previous answer, so follow-ups like "tell me more" have context. */
  lastTopic?: string | null;
}

export interface AssistantResponse {
  text: string;
  matchedTopic: string | null;
  botKind: Exclude<BotKind, 'welcome'>;
  suggestions?: string[];
  smalltalk?: boolean;
}

const MOCK_LATENCY_MS = 250;

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const id = setTimeout(resolve, ms);
    if (signal?.aborted) {
      clearTimeout(id);
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    signal?.addEventListener('abort', () => {
      clearTimeout(id);
      reject(new DOMException('Aborted', 'AbortError'));
    }, { once: true });
  });

function response(text: string, matchedTopic: string | null, extra: Pick<AssistantResponse, 'suggestions' | 'smalltalk'> = {}): AssistantResponse {
  return { text, matchedTopic, botKind: matchedTopic ? 'matched' : 'handoff', ...extra };
}

/**
 * Local assistant path: route recognised database intents to the real Supabase
 * read-only query service; route help questions to the existing knowledge base.
 */
async function localAssistant(req: AssistantRequest, signal?: AbortSignal): Promise<AssistantResponse> {
  await sleep(MOCK_LATENCY_MS, signal);

  const intent = getDatabaseIntent(req.query);
  if (intent) {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return response(
        'That question needs live LORIS data. Please reconnect to the internet and try again. I can still answer general help questions while offline.',
        'database-offline',
      );
    }

    const text = await executeChatbotDataQuery(intent);
    return response(text, `database-${intent.type}`);
  }

  const reply = getChatbotReply(req.query, { lastTopic: req.lastTopic });
  return response(reply.text, reply.matchedTopic, { suggestions: reply.suggestions, smalltalk: reply.smalltalk });
}

export function askAssistant(req: AssistantRequest, signal?: AbortSignal): Promise<AssistantResponse> {
  return localAssistant(req, signal);
}
