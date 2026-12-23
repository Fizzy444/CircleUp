'use client';

import { useEffect } from 'react';
import { CallType } from '@circleup/generated/web/calls/v1/calls_pb';
import type { IncomingCallEvent } from './calls-panel';
import styles from '../features.module.css';

export function IncomingCallBanner({
  call,
  onAccept,
  onDecline,
}: {
  call: IncomingCallEvent;
  onAccept: (call: IncomingCallEvent) => void;
  onDecline: (call: IncomingCallEvent) => void;
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onDecline(call);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [call, onDecline]);

  const kind = call.type === CallType.VIDEO ? 'Video' : 'Audio';

  return (
    <aside
      className={styles.incomingBanner}
      role="alertdialog"
      aria-label={`Incoming ${kind.toLowerCase()} call`}
    >
      <div className={styles.rowBetween}>
        <div className={styles.row}>
          <span className={styles.pulseDot} aria-hidden="true" />
          <strong style={{ fontSize: 13 }}>Incoming {kind.toLowerCase()} call</strong>
        </div>
        <span className={styles.badge}>{call.groupName || 'Group'}</span>
      </div>
      <div className={styles.meta}>
        <strong>{call.callerLabel}</strong>
        <span>Press Esc to dismiss or accept to join the room.</span>
      </div>
      <div className={styles.row}>
        <button
          type="button"
          className={styles.greenBtn}
          style={{ flex: 1 }}
          onClick={() => onAccept(call)}
        >
          Accept
        </button>
        <button
          type="button"
          className={styles.dangerBtn}
          style={{ flex: 1 }}
          onClick={() => onDecline(call)}
        >
          Decline
        </button>
      </div>
    </aside>
  );
}
