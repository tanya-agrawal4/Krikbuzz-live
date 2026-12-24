import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { MatchSocketStatus } from '../hooks/useMatchSocket';
import { ApiError, sendChatMessage } from '../lib/api';
import { formatBallTime } from '../lib/format';
import type { ChatMessageItem, MatchSummary, PublicUser } from '../types/cricket';
import { ConnectionIndicator } from './ConnectionIndicator';

const MAX_MESSAGE_LENGTH = 500;

interface ChatPanelProps {
  match: MatchSummary;
  user: PublicUser | null;
  token: string | null;
  socketStatus: MatchSocketStatus;
  messages: ChatMessageItem[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onMessageSent: (message: ChatMessageItem) => void;
  onAuthExpired: (message: string) => void;
  onNavigateSignIn: () => void;
}

export function ChatPanel({
  match,
  user,
  token,
  socketStatus,
  messages,
  loading,
  error,
  onRetry,
  onMessageSent,
  onAuthExpired,
  onNavigateSignIn,
}: ChatPanelProps) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<{
    kind: 'rate' | 'moderation' | 'error';
    text: string;
  } | null>(null);
  const listEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    listEndRef.current?.scrollIntoView?.({ behavior: 'auto' });
  }, [messages.length]);

  const trimmedLength = text.trim().length;
  const canSend = Boolean(
    user && token && trimmedLength > 0 && trimmedLength <= MAX_MESSAGE_LENGTH && !sending,
  );

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || !token || !canSend) {
      return;
    }

    setSending(true);
    setSendError(null);

    try {
      const response = await sendChatMessage(match.id, token, text);
      onMessageSent(response.message);
      setText('');
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 401) {
          onAuthExpired('Your session expired. Please sign in to chat.');
          return;
        }
        if (err.status === 429) {
          setSendError({ kind: 'rate', text: err.message });
          return;
        }
        if (err.status === 422) {
          setSendError({ kind: 'moderation', text: err.message });
          return;
        }
        setSendError({ kind: 'error', text: err.message });
        return;
      }
      setSendError({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to send message.',
      });
    } finally {
      setSending(false);
    }
  }

  return (
    <section
      aria-label="Live match chat"
      className="flex flex-col overflow-hidden rounded-lg border border-[#24324d] bg-[#111b2e]"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#24324d] px-4 py-3 sm:px-5">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">Match Chat</h2>
          <p className="mt-0.5 text-[11px] text-slate-400">
            Room: <span className="font-mono text-slate-300">{match.id}</span> · AI-moderated · Max
            5 msgs / 10s
          </p>
        </div>
        <ConnectionIndicator status={socketStatus} />
      </div>

      <div className="max-h-[420px] min-h-[260px] flex-1 overflow-y-auto px-4 py-4 sm:px-5">
        {loading && messages.length === 0 ? (
          <p className="py-16 text-center text-sm text-slate-400">Loading recent messages…</p>
        ) : error && messages.length === 0 ? (
          <div className="py-14 text-center">
            <p className="text-sm text-red-300">Unable to load chat history: {error}</p>
            <button
              type="button"
              onClick={onRetry}
              className="mt-3 min-h-[36px] rounded-md border border-[#2f4060] bg-[#162238] px-3 text-xs font-medium text-slate-100 hover:border-[#3d537c]"
            >
              Retry
            </button>
          </div>
        ) : messages.length === 0 ? (
          <div className="py-16 text-center">
            <p className="text-sm text-slate-300">No messages yet.</p>
            <p className="mt-1 text-xs text-slate-400">
              Start the discussion — messages are screened by AI moderation before posting.
            </p>
          </div>
        ) : (
          <ul className="space-y-3" aria-live="polite">
            {messages.map((msg) => {
              const isSelf = user?.id === msg.userId;
              return (
                <li
                  key={msg.id}
                  className={`rounded-md border px-3.5 py-2.5 ${
                    isSelf
                      ? 'border-emerald-500/35 bg-emerald-500/10'
                      : 'border-[#24324d] bg-[#0b1220]'
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span
                      className={`text-xs font-semibold ${isSelf ? 'text-emerald-300' : 'text-slate-200'}`}
                    >
                      {msg.userName}
                      {isSelf && <span className="ml-1.5 font-normal text-emerald-400">(You)</span>}
                    </span>
                    <time
                      dateTime={msg.createdAt}
                      className="shrink-0 tabular-nums text-[11px] text-slate-500"
                    >
                      {formatBallTime(msg.createdAt)}
                    </time>
                  </div>
                  {/* Rendered strictly as a plain React text node to prevent XSS. */}
                  <p className="mt-1 break-words text-sm leading-snug text-slate-100">{msg.text}</p>
                </li>
              );
            })}
          </ul>
        )}
        <div ref={listEndRef} />
      </div>

      <div className="border-t border-[#24324d] bg-[#0d1626] px-4 py-3.5 sm:px-5">
        {!user || !token ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-300">
              Sign in to join the live match chat. Messages are moderated before posting.
            </p>
            <button
              type="button"
              onClick={onNavigateSignIn}
              className="min-h-[38px] rounded-md bg-emerald-500 px-4 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
            >
              Sign in to chat
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-2.5">
            {sendError && (
              <div
                role="alert"
                className={`rounded-md border px-3 py-2 text-xs ${
                  sendError.kind === 'rate'
                    ? 'border-amber-500/40 bg-amber-500/12 text-amber-200'
                    : 'border-red-500/40 bg-red-500/12 text-red-200'
                }`}
              >
                {sendError.text}
              </div>
            )}

            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <div className="min-w-0 flex-1">
                <label htmlFor="chat-message-input" className="sr-only">
                  Chat message
                </label>
                <input
                  id="chat-message-input"
                  name="message"
                  type="text"
                  maxLength={MAX_MESSAGE_LENGTH}
                  value={text}
                  onChange={(event) => {
                    setText(event.target.value);
                    if (sendError) setSendError(null);
                  }}
                  placeholder="Share your take on the match…"
                  disabled={sending}
                  className="min-h-[42px] w-full rounded-md border border-[#2f4060] bg-[#0b1220] px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none disabled:opacity-60"
                />
              </div>
              <button
                type="submit"
                disabled={!canSend}
                className="min-h-[42px] shrink-0 rounded-md bg-emerald-500 px-5 text-sm font-semibold text-slate-950 transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {sending ? 'Sending…' : 'Send'}
              </button>
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>All messages pass AI moderation before reaching the room.</span>
              <span className="tabular-nums">
                {text.length}/{MAX_MESSAGE_LENGTH}
              </span>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
