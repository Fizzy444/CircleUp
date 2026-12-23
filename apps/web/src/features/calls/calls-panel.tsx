'use client';

import { useCallback, useEffect, useState } from 'react';
import { ConnectError } from '@connectrpc/connect';
import {
  CallStatus,
  CallType,
  type CallSummary,
  type LiveKitConnection,
} from '@circleup/generated/web/calls/v1/calls_pb';
import { callsClient } from '../auth/grpc';
import styles from '../features.module.css';

function statusLabel(status: CallStatus): string {
  switch (status) {
    case CallStatus.PENDING:
      return 'Ringing';
    case CallStatus.ACTIVE:
      return 'Active';
    case CallStatus.ENDED:
      return 'Ended';
    case CallStatus.CANCELLED:
      return 'Cancelled';
    default:
      return 'Unknown';
  }
}

function typeLabel(type: CallType): string {
  return type === CallType.VIDEO ? 'Video' : 'Audio';
}

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    return `${hrs}h ${mins % 60}m`;
  }
  return `${mins}m`;
}

export interface IncomingCallEvent {
  callId: string;
  groupId: string;
  groupName?: string;
  callerLabel: string;
  type: CallType;
}

export function CallsPanel({
  groupId,
  groupName,
  featureEnabled = true,
  maxParticipantsLimit = 8,
  maxDurationSecondsLimit = 3600,
  onIncomingCall,
  autoJoinCallId,
  onAutoJoinConsumed,
}: {
  groupId: string;
  groupName: string;
  featureEnabled?: boolean;
  maxParticipantsLimit?: number;
  maxDurationSecondsLimit?: number;
  onIncomingCall?: (event: IncomingCallEvent | undefined) => void;
  autoJoinCallId?: string;
  onAutoJoinConsumed?: () => void;
}) {
  const [calls, setCalls] = useState<CallSummary[]>([]);
  const [activeCall, setActiveCall] = useState<CallSummary>();
  const [livekit, setLivekit] = useState<LiveKitConnection>();
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [pending, setPending] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadCalls = useCallback(async () => {
    if (!groupId) {
      setCalls([]);
      return;
    }
    setLoading(true);
    try {
      const res = await callsClient.listCalls({ groupId, page: { limit: 25 } });
      setCalls(res.calls);
      setError('');

      const ringing = res.calls.find(
        c => c.status === CallStatus.PENDING || c.status === CallStatus.ACTIVE,
      );
      if (ringing && ringing.callId !== activeCall?.callId && onIncomingCall) {
        onIncomingCall({
          callId: ringing.callId,
          groupId: ringing.groupId,
          groupName,
          callerLabel: ringing.createdById.slice(0, 8),
          type: ringing.type,
        });
      } else if (!ringing && onIncomingCall) {
        onIncomingCall(undefined);
      }

      if (activeCall) {
        const refreshed = res.calls.find(c => c.callId === activeCall.callId);
        if (refreshed) {
          if (refreshed.status === CallStatus.ENDED || refreshed.status === CallStatus.CANCELLED) {
            setActiveCall(undefined);
            setLivekit(undefined);
            setNotice('Call ended.');
          } else {
            setActiveCall(refreshed);
          }
        }
      }
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setLoading(false);
    }
  }, [activeCall, groupId, groupName, onIncomingCall]);

  useEffect(() => {
    void loadCalls();
    const timer = setInterval(() => void loadCalls(), 15_000);
    return () => clearInterval(timer);
  }, [loadCalls]);

  const joinCallById = useCallback(
    async (callId: string) => {
      if (!callId || pending) return;
      setPending(true);
      setError('');
      setNotice('');
      try {
        const joined = await callsClient.joinCall({ callId });
        const detail = await callsClient.getCall({ callId });
        setActiveCall(detail.call);
        setLivekit(joined.livekit);
        setCameraOff(detail.call?.type !== CallType.VIDEO);
        setMuted(false);
        onIncomingCall?.(undefined);
        setNotice(
          joined.livekit?.serverUrl
            ? `Connected to room ${joined.livekit.roomName}.`
            : 'Joined call session.',
        );
        await loadCalls();
      } catch (reason) {
        setError(ConnectError.from(reason).rawMessage);
      } finally {
        setPending(false);
      }
    },
    [loadCalls, onIncomingCall, pending],
  );

  useEffect(() => {
    if (autoJoinCallId) {
      void joinCallById(autoJoinCallId);
      onAutoJoinConsumed?.();
    }
  }, [autoJoinCallId, joinCallById, onAutoJoinConsumed]);

  async function handleStartCall(type: CallType) {
    if (!groupId || pending || !featureEnabled) return;
    setPending(true);
    setError('');
    setNotice('');
    try {
      const started = await callsClient.startCall({ groupId, type });
      const joined = await callsClient.joinCall({ callId: started.callId });
      const detail = await callsClient.getCall({ callId: started.callId });
      setActiveCall(detail.call);
      setLivekit(joined.livekit);
      setMuted(false);
      setCameraOff(type !== CallType.VIDEO);
      setNotice(`${typeLabel(type)} call started.`);
      await loadCalls();
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setPending(false);
    }
  }

  async function handleLeaveCall() {
    if (!activeCall || pending) return;
    setPending(true);
    setError('');
    try {
      await callsClient.leaveCall({ callId: activeCall.callId });
      setActiveCall(undefined);
      setLivekit(undefined);
      setNotice('Left the call.');
      await loadCalls();
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setPending(false);
    }
  }

  async function handleEndCall(callId: string) {
    if (!callId || pending || !window.confirm('End this call for everyone?')) return;
    setPending(true);
    setError('');
    try {
      await callsClient.endCall({ callId });
      if (activeCall?.callId === callId) {
        setActiveCall(undefined);
        setLivekit(undefined);
      }
      setNotice('Call ended for all participants.');
      await loadCalls();
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setPending(false);
    }
  }

  const liveCalls = calls.filter(
    c => c.status === CallStatus.ACTIVE || c.status === CallStatus.PENDING,
  );
  const pastCalls = calls.filter(
    c => c.status === CallStatus.ENDED || c.status === CallStatus.CANCELLED,
  );

  return (
    <div className={styles.wrap}>
      <div className={styles.container}>
        <div className={styles.headerRow}>
          <div>
            <h1 className={styles.title}>Calls — {groupName || 'Select a group'}</h1>
            <p className={styles.subtitle}>
              Group audio and video rooms. Limit: {maxParticipantsLimit} participants,{' '}
              {formatDuration(maxDurationSecondsLimit)} max.
            </p>
          </div>
          <button
            type="button"
            className={styles.secondaryBtn}
            onClick={() => void loadCalls()}
            disabled={!groupId || loading}
          >
            Refresh
          </button>
        </div>

        {!featureEnabled && (
          <p className={styles.policyBanner} role="status">
            Calling is currently disabled by administrator policy.
          </p>
        )}
        {!groupId && (
          <p className={styles.policyBanner}>Select or create a group first in the Groups tab.</p>
        )}
        {error && <p className={styles.error} role="alert">{error}</p>}
        {notice && <p className={styles.notice} role="status">{notice}</p>}

        {activeCall ? (
          <section className={styles.card} aria-label="Active call room">
            <div className={styles.rowBetween}>
              <div className={styles.row}>
                <span className={styles.pulseDot} aria-hidden="true" />
                <h2 className={styles.cardTitle}>
                  {typeLabel(activeCall.type)} call — {statusLabel(activeCall.status)}
                </h2>
              </div>
              <span className={styles.badge}>
                {activeCall.participants.filter(p => !p.leftAt).length} / {activeCall.maxParticipants}
              </span>
            </div>

            {livekit && (
              <div className={styles.tokenBox}>
                Room: {livekit.roomName} · Endpoint: {livekit.serverUrl}
              </div>
            )}

            <div className={styles.callGrid}>
              {activeCall.participants.filter(p => !p.leftAt).length === 0 ? (
                <div className={styles.callTile}>
                  <div className={styles.callAvatar}>You</div>
                  <strong>Connected</strong>
                  <span className={styles.subtitle}>{muted ? 'Muted' : 'Mic on'}</span>
                </div>
              ) : (
                activeCall.participants
                  .filter(p => !p.leftAt)
                  .map(participant => (
                    <div key={participant.participantId} className={styles.callTile}>
                      <div className={styles.callAvatar}>
                        {participant.userId.slice(0, 2).toUpperCase()}
                      </div>
                      <strong>{participant.userId.slice(0, 8)}</strong>
                      <span className={styles.subtitle}>In room</span>
                    </div>
                  ))
              )}
            </div>

            <div className={styles.row}>
              <button
                type="button"
                className={muted ? styles.dangerBtn : styles.secondaryBtn}
                onClick={() => setMuted(v => !v)}
                aria-pressed={muted}
              >
                {muted ? 'Unmute mic' : 'Mute mic'}
              </button>
              {activeCall.type === CallType.VIDEO && (
                <button
                  type="button"
                  className={cameraOff ? styles.dangerBtn : styles.secondaryBtn}
                  onClick={() => setCameraOff(v => !v)}
                  aria-pressed={cameraOff}
                >
                  {cameraOff ? 'Turn camera on' : 'Turn camera off'}
                </button>
              )}
              <button
                type="button"
                className={styles.secondaryBtn}
                disabled={pending}
                onClick={() => void handleLeaveCall()}
              >
                Leave call
              </button>
              <button
                type="button"
                className={styles.dangerBtn}
                disabled={pending}
                onClick={() => void handleEndCall(activeCall.callId)}
              >
                End for all
              </button>
            </div>
          </section>
        ) : (
          <section className={styles.card}>
            <h2 className={styles.cardTitle}>Start a group call</h2>
            <div className={styles.row}>
              <button
                type="button"
                className={styles.greenBtn}
                disabled={pending || !groupId || !featureEnabled}
                onClick={() => void handleStartCall(CallType.AUDIO)}
              >
                Start audio call
              </button>
              <button
                type="button"
                className={styles.primaryBtn}
                disabled={pending || !groupId || !featureEnabled}
                onClick={() => void handleStartCall(CallType.VIDEO)}
              >
                Start video call
              </button>
            </div>
          </section>
        )}

        {liveCalls.length > 0 && (
          <section className={styles.card}>
            <h2 className={styles.cardTitle}>Active rooms</h2>
            <ul className={styles.list}>
              {liveCalls.map(call => (
                <li key={call.callId} className={styles.listItem}>
                  <div className={styles.meta}>
                    <strong>{typeLabel(call.type)} call</strong>
                    <span>
                      Host: {call.createdById.slice(0, 8)} · Max {call.maxParticipants} ·{' '}
                      {formatDuration(call.maxDurationSeconds)}
                    </span>
                  </div>
                  <div className={styles.row}>
                    <span className={`${styles.badge} ${styles.badgeGreen}`}>
                      {statusLabel(call.status)}
                    </span>
                    {activeCall?.callId !== call.callId && (
                      <button
                        type="button"
                        className={styles.greenBtn}
                        disabled={pending || !featureEnabled}
                        onClick={() => void joinCallById(call.callId)}
                      >
                        Join
                      </button>
                    )}
                    <button
                      type="button"
                      className={styles.dangerBtn}
                      disabled={pending}
                      onClick={() => void handleEndCall(call.callId)}
                    >
                      End
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className={styles.card}>
          <h2 className={styles.cardTitle}>Call history</h2>
          {pastCalls.length === 0 ? (
            <p className={styles.empty}>No completed calls in this group yet.</p>
          ) : (
            <ul className={styles.list}>
              {pastCalls.map(call => (
                <li key={call.callId} className={styles.listItem}>
                  <div className={styles.meta}>
                    <strong>{typeLabel(call.type)} call</strong>
                    <span>
                      {call.createdAt
                        ? new Date(Number(call.createdAt.seconds) * 1000).toLocaleString()
                        : call.callId.slice(0, 8)}
                    </span>
                  </div>
                  <span className={styles.badge}>{statusLabel(call.status)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
