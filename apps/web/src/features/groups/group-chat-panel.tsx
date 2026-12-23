'use client';

import styles from './group-chat-panel.module.css';

export function GroupChatPanel({ groupName }: { groupName: string }) {
  return (
    <section className={styles.chatPanel} aria-label="Group chat">
      <div className={styles.chatMessages} role="log" aria-label="Messages">
        <div className={styles.emptyState}>
          <span className={styles.emptyIcon} aria-hidden="true">
            <svg
              width={28}
              height={28}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.65"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l1.8-3.6A8.5 8.5 0 1 1 21 11.5Z" />
            </svg>
          </span>
          <h2>{groupName ? `# chat · ${groupName}` : 'No messages yet'}</h2>
          <p role="status">
            Group chat messaging is not yet connected on this backend branch. Use Events, Album, Expenses, Map, Polls, or Group Call in the meantime.
          </p>
        </div>
      </div>

      <div className={styles.composerWrap}>
        <form
          className={styles.composer}
          onSubmit={event => {
            event.preventDefault();
          }}
        >
          <button
            type="button"
            className={styles.attachBtn}
            aria-label="Attach album photos (unavailable)"
            title="Chat backend not connected yet"
            disabled
          >
            <svg
              aria-hidden="true"
              width={19}
              height={19}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.65"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
          </button>
          <input
            aria-label="Message"
            placeholder={groupName ? `Message #${groupName} (coming soon)` : 'Write a message (coming soon)'}
            disabled
          />
          <button
            type="submit"
            className={styles.sendBtn}
            aria-label="Send message (unavailable)"
            title="Chat backend not connected yet"
            disabled
          >
            <svg
              aria-hidden="true"
              width={19}
              height={19}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.65"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m4 4 16 8-16 8 3-8-3-8Zm3 8h13" />
            </svg>
          </button>
        </form>
      </div>
    </section>
  );
}
