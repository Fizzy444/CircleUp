'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ConnectError } from '@connectrpc/connect';
import type { ChatEntry } from '@circleup/generated/web/groups/v1/groups_pb';
import { groupsClient } from '../auth/grpc';
import chatStyles from '../groups/group-chat-panel.module.css';
import socialStyles from './social.module.css';

function getInitials(name: string): string {
  return (
    name
      .match(/[\p{L}\p{N}]+/gu)
      ?.slice(0, 2)
      .map(w => w[0])
      .join('')
      .toUpperCase() || 'C'
  );
}

export function DirectChatPanel({
  peerId,
  peerName,
  onMessageSent,
  onPressProfile,
}: {
  peerId: string;
  peerName: string;
  onMessageSent?: () => void;
  onPressProfile?: (target: { userId: string; displayName: string; isMe: boolean }) => void;
}) {
  const [messages, setMessages] = useState<ChatEntry[]>([]);
  const [more, setMore] = useState(false);
  const [pages, setPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const logRef = useRef<HTMLDivElement>(null);
  const retryRef = useRef<{ id: string; body: string } | undefined>(undefined);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        let before = '';
        let hasMore = false;
        let all: ChatEntry[] = [];
        for (let i = 0; i < pages; i += 1) {
          const res = await groupsClient.listDirectMessages({ peerId, before }, { signal });
          all = [...res.messages, ...all];
          hasMore = res.more;
          if (!hasMore || !res.messages[0]) break;
          before = res.messages[0].messageId;
        }
        if (signal?.aborted) return;
        setMessages(all);
        setMore(hasMore);
        setError('');
      } catch (reason) {
        if (!signal?.aborted) {
          setError(ConnectError.from(reason).rawMessage || 'Unable to load direct messages.');
        }
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [peerId, pages],
  );

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      await load(controller.signal);
      if (!controller.signal.aborted) {
        timer = setTimeout(() => void tick(), 3000);
      }
    };
    void tick();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [load]);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [messages.length]);

  async function send() {
    const body = draft.trim();
    if (!body || busy) return;
    setBusy(true);
    setError('');
    try {
      if (!retryRef.current || retryRef.current.body !== body) {
        retryRef.current = { id: crypto.randomUUID(), body };
      }
      await groupsClient.sendDirectMessage({
        peerId,
        messageId: retryRef.current.id,
        body,
      });
      retryRef.current = undefined;
      setDraft('');
      await load();
      onMessageSent?.();
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage || 'Unable to send message.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={chatStyles.chatPanel} aria-label={`Direct messages with ${peerName}`}>
      <div className={chatStyles.chatMessages} role="log" ref={logRef}>
        {more && (
          <button
            type="button"
            disabled={loading}
            onClick={() => {
              setLoading(true);
              setPages(n => n + 1);
            }}
          >
            {loading ? 'Loading earlier messages…' : 'Load earlier messages'}
          </button>
        )}
        {!messages.length && !loading && (
          <div className={chatStyles.emptyState}>
            <span className={chatStyles.emptyIcon}>{getInitials(peerName)}</span>
            <h2>{peerName}</h2>
            <p>This is the beginning of your direct message history with {peerName}.</p>
          </div>
        )}
        {messages.map((m, idx) => {
          const older = messages[idx - 1];
          const curDate = new Date(m.createdAt);
          const oldDate = older ? new Date(older.createdAt) : undefined;
          const showDay =
            !oldDate || Number.isNaN(oldDate.valueOf()) || curDate.toDateString() !== oldDate.toDateString();
          const burst =
            !showDay &&
            Boolean(older) &&
            older!.authorId === m.authorId &&
            curDate.getTime() - oldDate!.getTime() < 5 * 60_000;
          return (
            <div key={m.messageId}>
              {showDay && !Number.isNaN(curDate.valueOf()) && (
                <div className={socialStyles.dayDivider}>
                  {curDate.toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' })}
                </div>
              )}
              <div
                className={chatStyles.message}
                style={burst ? { paddingTop: 2, paddingBottom: 2 } : undefined}
              >
                {burst ? (
                  <div />
                ) : (
                  <button
                    type="button"
                    className={chatStyles.avatar}
                    style={{ border: 0, cursor: onPressProfile ? 'pointer' : 'default' }}
                    aria-label={onPressProfile ? `View ${m.author}'s profile` : undefined}
                    onClick={
                      onPressProfile
                        ? () => onPressProfile({ userId: m.authorId, displayName: m.author, isMe: m.mine })
                        : undefined
                    }
                  >
                    {getInitials(m.author)}
                  </button>
                )}
                <div>
                  {!burst && (
                    <>
                      <button
                        type="button"
                        style={{ padding: 0, color: 'var(--ink)', fontWeight: 700, fontSize: 15 }}
                        onClick={
                          onPressProfile
                            ? () => onPressProfile({ userId: m.authorId, displayName: m.author, isMe: m.mine })
                            : undefined
                        }
                      >
                        {m.author}
                      </button>
                      {m.mine && <span className={`${socialStyles.chip} ${socialStyles.chipAccent}`} style={{ marginLeft: 6 }}>You</span>}{' '}
                      <time dateTime={m.createdAt}>
                        {curDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                      </time>
                    </>
                  )}
                  <p>{m.body}</p>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className={chatStyles.composerWrap}>
        {error && <p role="alert" style={{ color: '#ffb4b6', fontSize: 13, marginBottom: 6 }}>{error}</p>}
        <form
          className={chatStyles.composer}
          onSubmit={e => {
            e.preventDefault();
            void send();
          }}
        >
          <textarea
            rows={1}
            maxLength={2000}
            aria-label={`Message ${peerName}`}
            placeholder={`Message @${peerName}`}
            readOnly={busy}
            value={draft}
            onChange={e => setDraft(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
          />
          <button type="submit" disabled={busy || !draft.trim()} className={chatStyles.sendBtn}>
            Send
          </button>
        </form>
      </div>
    </section>
  );
}
