import { Bot } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { UserAvatar } from '../shared';
import { formatClock } from '../../lib/format';
import type { ChatMessage } from '../../types/chat';
import { HandoffExtras, HandoffTitle, OfflineExtras, SupportExtras, metaLabel } from './BotExtras';

interface Props {
  messages: ChatMessage[];
  mobile: boolean;
  initials: string;
  onFeedback: (id: string, v: 'yes' | 'no') => void;
  onBackToFaq: () => void;
  /** Sends a clickable suggestion as the user's next question. */
  onSuggest?: (question: string) => void;
  className?: string;
}

function BotAvatar() {
  return <span className="grid size-7 shrink-0 place-items-center rounded-full bg-ink text-white"><Bot size={13} /></span>;
}

function Text({ text }: { text: string }) {
  return <>{text.split('\n').map((line, i) => <p key={i} className={i ? 'mt-2' : ''}>{line}</p>)}</>;
}

const OFFLINE_TOPICS = new Set(['save-offline', 'offline-library', 'offline-storage', 'offline-expiry']);
const SUPPORT_TOPICS = new Set(['support', 'reader-problem', 'access-denied', 'signin-problem', 'delete-account']);

export function MessageList({ messages, mobile, initials, onFeedback, onBackToFaq, onSuggest, className = '' }: Props) {
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [messages.length]);

  return (
    <div className={`${className}`} role="log" aria-live="polite" aria-label="Conversation">
      {!mobile && <p className="mx-auto mb-5 w-fit rounded-full bg-white/70 px-3 py-1 text-[12px] font-bold uppercase tracking-widest text-muted">Today</p>}
      <div className={mobile ? 'space-y-5' : 'space-y-6'}>
        {messages.map((m) => {
          const time = formatClock(new Date(m.at));
          if (m.role === 'user') {
            return (
              <div key={m.id} className="flex flex-col items-end">
                <div className="flex items-end gap-2">
                  <p className={`max-w-[560px] rounded-2xl rounded-br-md bg-ink px-4 py-3 text-[16px] text-white`}>{m.text}</p>
                  {!mobile && <UserAvatar initials={initials} size="xs" className="size-7" />}
                </div>
                <p className={`mt-1.5 text-[13px] text-muted ${mobile ? '' : 'mr-9'}`}>{time}{mobile ? '' : ` • ${metaLabel(m)}`}</p>
              </div>
            );
          }
          const handoff = m.botKind === 'handoff';
          return (
            <div key={m.id} className="flex items-start gap-2.5">
              <BotAvatar />
              <div className="min-w-0 max-w-[640px] flex-1">
                <div className={`rounded-2xl rounded-tl-md px-4 py-3.5 text-[16px] leading-6 text-deep ${mobile ? 'bg-white shadow-[0_1px_6px_rgba(9,47,44,0.06)]' : 'bg-mint'} ${handoff && !mobile ? 'w-full' : 'w-fit'}`}>
                  {handoff && !mobile && <HandoffTitle />}
                  <Text text={m.text} />
                  {m.topic && OFFLINE_TOPICS.has(m.topic) && <OfflineExtras mobile={mobile} />}
                  {m.topic && SUPPORT_TOPICS.has(m.topic) && <SupportExtras mobile={mobile} />}
                  {handoff && <HandoffExtras mobile={mobile} onBackToFaq={onBackToFaq} />}
                  {m.suggestions?.length && onSuggest ? (
                    <div className="mt-3 flex flex-wrap gap-2" aria-label="Suggested questions">
                      {m.suggestions.map((q) => (
                        <button key={q} type="button" onClick={() => onSuggest(q)} className="rounded-full border border-line bg-white px-3 py-1.5 text-left text-[14px] font-semibold text-ink hover:border-brand hover:text-brand">{q}</button>
                      ))}
                    </div>
                  ) : null}
                  {m.botKind === 'matched' && !m.smalltalk && (
                    <p className="mt-3 flex items-center justify-end gap-2 text-[13px] text-muted">
                      Was this helpful?
                      {(['yes', 'no'] as const).map((v) => (
                        <button key={v} aria-pressed={m.feedback === v} onClick={() => onFeedback(m.id, v)} className={`font-semibold ${m.feedback === v ? 'text-brand' : 'text-ink/70 hover:text-ink'}`}>{v === 'yes' ? 'Yes' : 'No'}</button>
                      ))}
                    </p>
                  )}
                </div>
                <p className="mt-1.5 text-[13px] text-muted">{time}{mobile ? '' : ` • ${metaLabel(m)}`}</p>
              </div>
            </div>
          );
        })}
      </div>
      <div ref={endRef} />
    </div>
  );
}
