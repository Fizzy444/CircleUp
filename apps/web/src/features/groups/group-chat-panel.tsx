'use client';

import { useEffect, useRef, useState } from 'react';
import { useChat } from '@circleup/circles';
import { transport } from '../auth/grpc';
import styles from './group-chat-panel.module.css';

export function GroupChatPanel({ groupId, groupName }: { groupId: string; groupName: string }) {
  if (!groupId) return <div className={styles.emptyState}>Choose a circle to open chat.</div>;
  return <Conversation key={groupId} groupId={groupId} groupName={groupName} />;
}

function Conversation({ groupId, groupName }: { groupId: string; groupName: string }) {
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
      <div className={styles.chatMessages} role="log" ref={log} onScroll={event => {
        const node = event.currentTarget;
        follow.current = node.scrollHeight - node.scrollTop - node.clientHeight < 72;
        if (follow.current) setUnseen(false);
      }}>
        {chat.more && <button disabled={chat.loading} onClick={() => {
          anchor.current = log.current?.querySelector('[data-message]') ?? null;
          chat.loadOlder();
        }}>Load earlier messages</button>}
        {!last && !chat.problem && <div className={styles.emptyState}>
          <span className={styles.emptyIcon}>#</span>
          <h2>{groupName}</h2>
          <p>{chat.loading ? 'Loading messages…' : 'Start the conversation.'}</p>
        </div>}
        {chat.messages.map(m => (
          <div key={m.messageId} data-message className={styles.message}>
            <div className={styles.avatar} aria-hidden>{m.author.slice(0, 1).toUpperCase()}</div>
            <div>
              <strong>{m.author}{m.mine && ' · You'}</strong>{' '}
              <time dateTime={m.createdAt}>{new Date(m.createdAt).toLocaleString()}</time>
              {m.edited && <small> · edited</small>}
              {m.replyTo && <blockquote>{m.quote || 'Message unavailable'}</blockquote>}
              <p>{m.body}</p>
              <div className={styles.actions}>
                <button disabled={chat.busy} onClick={() => chat.start('reply', m)}>Reply</button>
                {m.mine && <button disabled={chat.busy} onClick={() => chat.start('edit', m)}>Edit</button>}
                {m.canDelete && <button disabled={chat.busy} onClick={() => {
                  if (window.confirm('Delete this message for everyone?')) void chat.submit(m);
                }}>Delete</button>}
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className={styles.composerWrap}>
        {unseen && <button onClick={bottom}>New messages ↓</button>}
        {(chat.error || chat.problem) && <p role="alert">{chat.error || chat.problem}</p>}
        {chat.target && <div className={styles.context}>
          <span>{chat.target.kind === 'reply' ? 'Replying to ' + chat.target.message.author : 'Editing message'} · {chat.target.message.body}</span>
          <button disabled={chat.busy} onClick={chat.cancel}>Cancel</button>
        </div>}
        <form className={styles.composer} onSubmit={event => {
          event.preventDefault();
          if (!chat.target || chat.target.kind === 'reply') follow.current = true;
          void chat.submit();
        }}>
          <textarea ref={composer} rows={2} maxLength={2000} aria-label="Message" readOnly={chat.busy}
            placeholder={'Message #' + groupName} value={chat.draft}
            onChange={event => chat.setDraft(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
              if (event.key === 'Escape' && chat.target && !chat.busy) chat.cancel();
            }} />
          <button type="submit" disabled={chat.busy || !chat.draft.trim()} className={styles.sendBtn}>
            {chat.target?.kind === 'edit' ? 'Save' : 'Send'}
          </button>
        </form>
      </div>
    </section>
  );
}
