'use client';

import { useEffect, useRef, useState } from 'react';
import { useChat } from '@circleup/circles';
import { transport } from '../auth/grpc';
import styles from './group-chat-panel.module.css';
import socialStyles from '../social/social.module.css';

export function GroupChatPanel({
  groupId,
  groupName,
  onPressProfile,
}: {
  groupId: string;
  groupName: string;
  onPressProfile?: (target: { userId: string; displayName: string; isMe: boolean }) => void;
}) {
  if (!groupId) return <div className={styles.emptyState}>Choose a circle to open chat.</div>;
  return (
    <Conversation
      key={groupId}
      groupId={groupId}
      groupName={groupName}
      onPressProfile={onPressProfile}
    />
  );
}

function Conversation({
  groupId,
  groupName,
  onPressProfile,
}: {
  groupId: string;
  groupName: string;
  onPressProfile?: (target: { userId: string; displayName: string; isMe: boolean }) => void;
}) {
  const chat = useChat(transport, groupId, () => crypto.randomUUID());
  const log = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const follow = useRef(true);
  const anchor = useRef<HTMLDivElement | null>(null);
  const [unseen, setUnseen] = useState(false);
  const last = chat.messages.at(-1)?.messageId;
  const first = chat.messages[0]?.messageId;

  function bottom() {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
    follow.current = true;
    setUnseen(false);
  }
  useEffect(() => {
    if (last && follow.current) bottom();
    else if (last) setUnseen(true);
  }, [last]);
  useEffect(() => {
    if (anchor.current) anchor.current.scrollIntoView({ block: 'start' });
    anchor.current = null;
  }, [first]);
  useEffect(() => {
    if (chat.target) composer.current?.focus();
  }, [chat.target]);

  return (
    <section className={styles.chatPanel} aria-label="Circle chat">
      <div
        className={styles.chatMessages}
        role="log"
        ref={log}
        onScroll={event => {
          const node = event.currentTarget;
          follow.current = node.scrollHeight - node.scrollTop - node.clientHeight < 72;
          if (follow.current) setUnseen(false);
        }}
      >
        {chat.more && (
          <button
            type="button"
            disabled={chat.loading}
            onClick={() => {
              anchor.current = log.current?.querySelector('[data-message]') ?? null;
              chat.loadOlder();
            }}
          >
            Load earlier messages
          </button>
        )}
        {!last && !chat.problem && (
          <div className={styles.emptyState}>
            <span className={styles.emptyIcon}>#</span>
            <h2>Welcome to #{groupName}</h2>
            <p>{chat.loading ? 'Loading messages…' : 'This is the start of your circle conversation. Say hello!'}</p>
          </div>
        )}
        {chat.messages.map((m, idx) => {
          const older = chat.messages[idx - 1];
          const curDate = new Date(m.createdAt);
          const oldDate = older ? new Date(older.createdAt) : undefined;
          const showDay =
            !oldDate ||
            Number.isNaN(oldDate.valueOf()) ||
            curDate.toDateString() !== oldDate.toDateString();
          const burst =
            !showDay &&
            !m.replyTo &&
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
                data-message
                className={styles.message}
                style={burst ? { paddingTop: 2, paddingBottom: 2 } : undefined}
              >
                {burst ? (
                  <div />
                ) : (
                  <button
                    type="button"
                    className={styles.avatar}
                    style={{ border: 0, cursor: onPressProfile ? 'pointer' : 'default' }}
                    aria-label={onPressProfile ? `View ${m.author}'s profile` : undefined}
                    onClick={
                      onPressProfile
                        ? () => onPressProfile({ userId: m.authorId, displayName: m.author, isMe: m.mine })
                        : undefined
                    }
                  >
                    {m.author.slice(0, 1).toUpperCase()}
                  </button>
                )}
                <div>
                  {m.replyTo && <blockquote>{m.quote || 'Message unavailable'}</blockquote>}
                  {!burst && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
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
                      {m.mine && (
                        <span className={`${socialStyles.chip} ${socialStyles.chipAccent}`}>You</span>
                      )}
                      <time dateTime={m.createdAt}>
                        {curDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                      </time>
                    </div>
                  )}
                  <p>
                    {m.body}
                    {m.edited && <small> (edited)</small>}
                  </p>
                  <div className={styles.actions}>
                    <button type="button" disabled={chat.busy} onClick={() => chat.start('reply', m)}>
                      Reply
                    </button>
                    {m.mine && (
                      <button type="button" disabled={chat.busy} onClick={() => chat.start('edit', m)}>
                        Edit
                      </button>
                    )}
                    {m.canDelete && (
                      <button
                        type="button"
                        disabled={chat.busy}
                        onClick={() => {
                          if (window.confirm('Delete this message for everyone?')) void chat.submit(m);
                        }}
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <div className={styles.composerWrap}>
        {unseen && <button type="button" onClick={bottom}>New messages ↓</button>}
        {(chat.error || chat.problem) && <p role="alert">{chat.error || chat.problem}</p>}
        {chat.target && (
          <div className={styles.context}>
            <span>
              {chat.target.kind === 'reply'
                ? 'Replying to ' + chat.target.message.author
                : 'Editing message'}{' '}
              · {chat.target.message.body}
            </span>
            <button type="button" disabled={chat.busy} onClick={chat.cancel}>
              Cancel
            </button>
          </div>
        )}
        <form
          className={styles.composer}
          onSubmit={event => {
            event.preventDefault();
            if (!chat.target || chat.target.kind === 'reply') follow.current = true;
            void chat.submit();
          }}
        >
          <textarea
            ref={composer}
            rows={1}
            maxLength={2000}
            aria-label="Message"
            readOnly={chat.busy}
            placeholder={'Message #' + groupName}
            value={chat.draft}
            onChange={event => chat.setDraft(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
              if (event.key === 'Escape' && chat.target && !chat.busy) chat.cancel();
            }}
          />
          <button type="submit" disabled={chat.busy || !chat.draft.trim()} className={styles.sendBtn}>
            {chat.target?.kind === 'edit' ? 'Save' : 'Send'}
          </button>
        </form>
      </div>
    </section>
  );
}
