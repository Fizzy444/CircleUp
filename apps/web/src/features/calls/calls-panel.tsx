'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ConnectError } from '@connectrpc/connect';
import { Room, RoomEvent, Track, type RemoteParticipant } from 'livekit-client';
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

type PermissionStateLabel = 'prompt' | 'granted' | 'denied' | 'unavailable';

function MediaIcon({ name }: { name: 'mic' | 'micOff' | 'cam' | 'camOff' | 'phoneOff' }) {
  return (
    <svg
      aria-hidden="true"
      width={16}
      height={16}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {name === 'mic' && (
        <>
          <rect x="9" y="2" width="6" height="12" rx="3" />
          <path d="M5 10a7 7 0 0 0 14 0M12 19v3M8 22h8" />
        </>
      )}
      {name === 'micOff' && (
        <>
          <path d="m2 2 20 20M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V5a3 3 0 0 0-5.94-.6" />
          <path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2c0 .74-.12 1.46-.33 2.13M12 19v3M8 22h8" />
        </>
      )}
      {name === 'cam' && (
        <>
          <rect x="2" y="6" width="14" height="12" rx="2" />
          <path d="m22 8-6 4 6 4V8Z" />
        </>
      )}
      {name === 'camOff' && (
        <>
          <path d="m2 2 20 20M10.66 6H14a2 2 0 0 1 2 2v2.34l6-4v8l-3.44-2.3M16 16a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h2" />
        </>
      )}
      {name === 'phoneOff' && (
        <path d="M10.68 13.31a16 16 0 0 0 3.41 2.6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7 2 2 0 0 1 1.72 2v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.42 19.42 0 0 1-3.33-2.67m-2.67-3.34a19.79 19.79 0 0 1-3.07-8.63A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91" />
      )}
    </svg>
  );
}

function RemoteVideoTile({ participant }: { participant: RemoteParticipant }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    const syncTracks = () => {
      for (const pub of participant.trackPublications.values()) {
        if (!pub.track) continue;
        if (pub.track.kind === Track.Kind.Video && videoRef.current) {
          pub.track.attach(videoRef.current);
        }
        if (pub.track.kind === Track.Kind.Audio && audioRef.current) {
          pub.track.attach(audioRef.current);
        }
      }
    };
    syncTracks();
    participant.on(RoomEvent.TrackSubscribed, syncTracks);
    participant.on(RoomEvent.TrackUnsubscribed, syncTracks);
    return () => {
      participant.off(RoomEvent.TrackSubscribed, syncTracks);
      participant.off(RoomEvent.TrackUnsubscribed, syncTracks);
      for (const pub of participant.trackPublications.values()) {
        pub.track?.detach();
      }
    };
  }, [participant]);

  const hasVideo = Array.from(participant.trackPublications.values()).some(
    pub => pub.track?.kind === Track.Kind.Video && !pub.isMuted,
  );

  return (
    <div className={styles.callTile}>
      <video
        ref={videoRef}
        autoPlay
        playsInline
        className={styles.callVideo}
        style={{ display: hasVideo ? 'block' : 'none' }}
      />
      <audio ref={audioRef} autoPlay />
      {!hasVideo && (
        <div className={styles.callAvatar}>
          {(participant.identity || '?').slice(0, 2).toUpperCase()}
        </div>
      )}
      <strong>{participant.name || participant.identity.slice(0, 8)}</strong>
      <span className={styles.subtitle}>{participant.isMicrophoneEnabled ? 'Mic on' : 'Muted'}</span>
    </div>
  );
}

export interface IncomingCallEvent {
  callId: string;
  groupId: string;
  groupName?: string;
  callerLabel: string;
  type: CallType;
}

interface ActiveCallView {
  callId: string;
  type: CallType;
  status: CallStatus;
  maxParticipants: number;
  participants: CallSummary['participants'];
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
  const [activeCall, setActiveCall] = useState<ActiveCallView>();
  const [livekit, setLivekit] = useState<LiveKitConnection>();
  const [roomConnected, setRoomConnected] = useState(false);
  const [remoteParticipants, setRemoteParticipants] = useState<RemoteParticipant[]>([]);
  const [micEnabled, setMicEnabled] = useState(true);
  const [camEnabled, setCamEnabled] = useState(false);
  const [micPermission, setMicPermission] = useState<PermissionStateLabel>('prompt');
  const [camPermission, setCamPermission] = useState<PermissionStateLabel>('prompt');
  const [localHasVideo, setLocalHasVideo] = useState(false);
  const [pending, setPending] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const localStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const roomRef = useRef<Room | null>(null);

  const attachLocalPreview = useCallback((stream: MediaStream | null) => {
    const videoEl = localVideoRef.current;
    if (videoEl) {
      videoEl.srcObject = stream;
    }
    setLocalHasVideo(Boolean(stream && stream.getVideoTracks().some(t => t.enabled)));
  }, []);

  const stopLocalMedia = useCallback(() => {
    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        track.stop();
      }
      localStreamRef.current = null;
    }
    attachLocalPreview(null);
  }, [attachLocalPreview]);

  const disconnectRoom = useCallback(async () => {
    if (roomRef.current) {
      try {
        await roomRef.current.disconnect();
      } catch {
        // Ignore disconnect errors on teardown.
      }
      roomRef.current = null;
    }
    setRoomConnected(false);
    setRemoteParticipants([]);
  }, []);

  // Re-attach local preview whenever activeCall or video element mounts.
  useEffect(() => {
    if (localVideoRef.current && localStreamRef.current) {
      localVideoRef.current.srcObject = localStreamRef.current;
    }
  }, [activeCall, localHasVideo]);

  // Cleanup camera/mic and LiveKit room on unmount.
  useEffect(() => {
    return () => {
      stopLocalMedia();
      if (roomRef.current) {
        void roomRef.current.disconnect();
        roomRef.current = null;
      }
    };
  }, [stopLocalMedia]);

  // Probe existing browser permission states if Permissions API is available.
  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.permissions) return;
    const probe = async (name: 'microphone' | 'camera', setter: (s: PermissionStateLabel) => void) => {
      try {
        const result = await navigator.permissions.query({ name: name as PermissionName });
        setter(result.state);
        result.onchange = () => setter(result.state);
      } catch {
        // Browser does not support querying this permission name.
      }
    };
    void probe('microphone', setMicPermission);
    void probe('camera', setCamPermission);
  }, []);

  const requestLocalMedia = useCallback(
    async (wantAudio: boolean, wantVideo: boolean): Promise<MediaStream | null> => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        if (wantAudio) setMicPermission('unavailable');
        if (wantVideo) setCamPermission('unavailable');
        setError('Your browser does not support camera/microphone access (requires HTTPS or localhost).');
        return null;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: wantAudio,
          video: wantVideo,
        });
        // Stop any previous stream before replacing it.
        if (localStreamRef.current) {
          for (const track of localStreamRef.current.getTracks()) {
            track.stop();
          }
        }
        localStreamRef.current = stream;
        if (wantAudio) {
          setMicPermission('granted');
          setMicEnabled(true);
        }
        if (wantVideo) {
          setCamPermission('granted');
          setCamEnabled(true);
        }
        attachLocalPreview(stream);
        return stream;
      } catch (reason) {
        const err = reason instanceof DOMException ? reason : undefined;
        if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
          if (wantAudio) setMicPermission('denied');
          if (wantVideo) setCamPermission('denied');
          setError('Microphone/camera permission denied. Allow access in your browser site settings and try again.');
        } else if (err?.name === 'NotFoundError') {
          setError('No microphone or camera device found on this computer.');
        } else {
          setError(reason instanceof Error ? reason.message : 'Unable to access microphone/camera.');
        }
        return null;
      }
    },
    [attachLocalPreview],
  );

  const connectLiveKitRoom = useCallback(
    async (conn: LiveKitConnection | undefined, wantAudio: boolean, wantVideo: boolean) => {
      if (!conn?.serverUrl || !conn.accessToken) return;
      await disconnectRoom();
      const room = new Room();
      const refreshParticipants = () => {
        setRemoteParticipants(Array.from(room.remoteParticipants.values()));
      };
      room.on(RoomEvent.ParticipantConnected, refreshParticipants);
      room.on(RoomEvent.ParticipantDisconnected, refreshParticipants);
      room.on(RoomEvent.TrackSubscribed, refreshParticipants);
      room.on(RoomEvent.TrackUnsubscribed, refreshParticipants);
      room.on(RoomEvent.Disconnected, () => {
        setRoomConnected(false);
        setRemoteParticipants([]);
      });

      try {
        await room.connect(conn.serverUrl, conn.accessToken);
        roomRef.current = room;
        setRoomConnected(true);
        refreshParticipants();
        await room.localParticipant.setMicrophoneEnabled(wantAudio);
        if (wantVideo) {
          await room.localParticipant.setCameraEnabled(true);
        }
      } catch (reason) {
        setRoomConnected(false);
        setNotice(
          `Joined call signaling, but LiveKit media server could not connect (${reason instanceof Error ? reason.message : 'offline'}). Local mic/camera preview is active.`,
        );
      }
    },
    [disconnectRoom],
  );

  const handleToggleMic = useCallback(async () => {
    setError('');
    const currentStream = localStreamRef.current;
    const audioTracks = currentStream?.getAudioTracks() ?? [];

    // If we don't have a mic track yet, explicitly request permission!
    if (audioTracks.length === 0) {
      const stream = await requestLocalMedia(true, camEnabled);
      if (!stream) return;
      if (roomRef.current) {
        try {
          await roomRef.current.localParticipant.setMicrophoneEnabled(true);
        } catch {
          // Ignore LiveKit sync error if server is disconnected.
        }
      }
      setNotice('Microphone enabled.');
      return;
    }

    const nextEnabled = !micEnabled;
    for (const track of audioTracks) {
      track.enabled = nextEnabled;
    }
    setMicEnabled(nextEnabled);
    if (roomRef.current) {
      try {
        await roomRef.current.localParticipant.setMicrophoneEnabled(nextEnabled);
      } catch {
        // Ignore LiveKit sync error if server is disconnected.
      }
    }
  }, [camEnabled, micEnabled, requestLocalMedia]);

  const handleToggleCamera = useCallback(async () => {
    setError('');
    const currentStream = localStreamRef.current;
    const videoTracks = currentStream?.getVideoTracks() ?? [];

    // If we don't have a camera track yet, explicitly request camera permission!
    if (videoTracks.length === 0) {
      const stream = await requestLocalMedia(micEnabled || true, true);
      if (!stream) return;
      if (micEnabled === false) {
        for (const t of stream.getAudioTracks()) t.enabled = false;
      }
      if (roomRef.current) {
        try {
          await roomRef.current.localParticipant.setCameraEnabled(true);
        } catch {
          // Ignore LiveKit sync error if server is disconnected.
        }
      }
      setNotice('Camera enabled.');
      return;
    }

    const nextEnabled = !camEnabled;
    for (const track of videoTracks) {
      track.enabled = nextEnabled;
    }
    setCamEnabled(nextEnabled);
    setLocalHasVideo(nextEnabled);
    if (roomRef.current) {
      try {
        await roomRef.current.localParticipant.setCameraEnabled(nextEnabled);
      } catch {
        // Ignore LiveKit sync error if server is disconnected.
      }
    }
  }, [camEnabled, micEnabled, requestLocalMedia]);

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
            await disconnectRoom();
            stopLocalMedia();
            setActiveCall(undefined);
            setLivekit(undefined);
            setNotice('Call ended.');
          } else {
            setActiveCall({
              callId: refreshed.callId,
              type: refreshed.type,
              status: refreshed.status,
              maxParticipants: refreshed.maxParticipants,
              participants: refreshed.participants,
            });
          }
        }
      }
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setLoading(false);
    }
  }, [activeCall, disconnectRoom, groupId, groupName, onIncomingCall, stopLocalMedia]);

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
        const existing = calls.find(c => c.callId === callId);
        const wantVideo = existing ? existing.type === CallType.VIDEO : camEnabled;
        // Prompt real browser mic/cam permission right away when joining.
        const stream = await requestLocalMedia(true, wantVideo);

        const joined = await callsClient.joinCall({ callId });
        let detailCall: CallSummary | undefined;
        try {
          const detail = await callsClient.getCall({ callId });
          detailCall = detail.call;
        } catch {
          // Fallback to minimal room view if GetCall fails.
        }

        const effectiveType = detailCall?.type ?? existing?.type ?? (wantVideo ? CallType.VIDEO : CallType.AUDIO);
        setActiveCall({
          callId,
          type: effectiveType,
          status: detailCall?.status ?? joined.status,
          maxParticipants: detailCall?.maxParticipants ?? maxParticipantsLimit,
          participants: detailCall?.participants ?? [],
        });
        setLivekit(joined.livekit);
        onIncomingCall?.(undefined);

        if (stream) {
          await connectLiveKitRoom(joined.livekit, true, wantVideo);
        }
        setNotice(
          joined.livekit?.roomName
            ? `Joined room ${joined.livekit.roomName}.`
            : 'Joined call session.',
        );
        await loadCalls();
      } catch (reason) {
        setError(ConnectError.from(reason).rawMessage);
      } finally {
        setPending(false);
      }
    },
    [calls, camEnabled, connectLiveKitRoom, loadCalls, maxParticipantsLimit, onIncomingCall, pending, requestLocalMedia],
  );

  useEffect(() => {
    if (autoJoinCallId) {
      void joinCallById(autoJoinCallId);
      onAutoJoinConsumed?.();
    }
  }, [autoJoinCallId, joinCallById, onAutoJoinConsumed]);

  async function handleStartCall(type: CallType) {
    if (!groupId || pending || !featureEnabled) return;
    const wantVideo = type === CallType.VIDEO;
    setPending(true);
    setError('');
    setNotice('');
    try {
      // Prompt real browser mic/camera permission immediately on user gesture.
      const stream = await requestLocalMedia(true, wantVideo);
      if (!stream) {
        setPending(false);
        return;
      }

      const started = await callsClient.startCall({ groupId, type });
      const joined = await callsClient.joinCall({ callId: started.callId });
      let detailCall: CallSummary | undefined;
      try {
        const detail = await callsClient.getCall({ callId: started.callId });
        detailCall = detail.call;
      } catch {
        // Fallback to started/joined response fields if GetCall fails.
      }

      setActiveCall({
        callId: started.callId,
        type: detailCall?.type ?? type,
        status: detailCall?.status ?? joined.status,
        maxParticipants: detailCall?.maxParticipants ?? started.maxParticipants,
        participants: detailCall?.participants ?? [],
      });
      setLivekit(joined.livekit);
      await connectLiveKitRoom(joined.livekit, true, wantVideo);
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
      await disconnectRoom();
      stopLocalMedia();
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
        await disconnectRoom();
        stopLocalMedia();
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

        {/* Always-visible device controls & permission check bar */}
        <section className={styles.card} aria-label="Audio and video controls">
          <div className={styles.rowBetween}>
            <h2 className={styles.cardTitle}>
              {activeCall
                ? `${typeLabel(activeCall.type)} call — ${statusLabel(activeCall.status)}`
                : 'Audio & video setup'}
            </h2>
            <div className={styles.row}>
              <span className={`${styles.badge} ${micPermission === 'granted' ? styles.badgeGreen : micPermission === 'denied' ? styles.badgeDanger : ''}`}>
                Mic: {micPermission}
              </span>
              <span className={`${styles.badge} ${camPermission === 'granted' ? styles.badgeGreen : camPermission === 'denied' ? styles.badgeDanger : ''}`}>
                Cam: {camPermission}
              </span>
              {activeCall && (
                <span className={styles.badge}>
                  {roomConnected ? 'LiveKit connected' : 'Signaling only'}
                </span>
              )}
            </div>
          </div>

          {livekit && activeCall && (
            <div className={styles.tokenBox}>
              Room: {livekit.roomName} · Endpoint: {livekit.serverUrl}
            </div>
          )}

          <div className={styles.callGrid}>
            <div className={styles.callTile}>
              <video
                ref={localVideoRef}
                autoPlay
                muted
                playsInline
                className={styles.callVideo}
                style={{ display: localHasVideo ? 'block' : 'none', transform: 'scaleX(-1)' }}
              />
              {!localHasVideo && <div className={styles.callAvatar}>You</div>}
              <strong>You</strong>
              <span className={styles.subtitle}>
                {micEnabled && micPermission === 'granted' ? 'Mic on' : 'Mic off'} ·{' '}
                {camEnabled && localHasVideo ? 'Camera on' : 'Camera off'}
              </span>
            </div>

            {remoteParticipants.map(participant => (
              <RemoteVideoTile key={participant.sid} participant={participant} />
            ))}

            {activeCall && remoteParticipants.length === 0 &&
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
                ))}
          </div>

          <div className={styles.row}>
            <button
              type="button"
              className={micEnabled && micPermission === 'granted' ? styles.greenBtn : styles.secondaryBtn}
              onClick={() => void handleToggleMic()}
              aria-pressed={micEnabled && micPermission === 'granted'}
            >
              <span className={styles.callBtnInner}>
                <MediaIcon name={micEnabled && micPermission === 'granted' ? 'mic' : 'micOff'} />
                {micPermission !== 'granted' ? 'Allow / enable mic' : micEnabled ? 'Mute mic' : 'Unmute mic'}
              </span>
            </button>

            <button
              type="button"
              className={camEnabled && camPermission === 'granted' ? styles.primaryBtn : styles.secondaryBtn}
              onClick={() => void handleToggleCamera()}
              aria-pressed={camEnabled && camPermission === 'granted'}
            >
              <span className={styles.callBtnInner}>
                <MediaIcon name={camEnabled && camPermission === 'granted' ? 'cam' : 'camOff'} />
                {camPermission !== 'granted' ? 'Allow / enable cam' : camEnabled ? 'Turn camera off' : 'Turn camera on'}
              </span>
            </button>

            {activeCall ? (
              <>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  disabled={pending}
                  onClick={() => void handleLeaveCall()}
                >
                  <span className={styles.callBtnInner}>
                    <MediaIcon name="phoneOff" />
                    Leave call
                  </span>
                </button>
                <button
                  type="button"
                  className={styles.dangerBtn}
                  disabled={pending}
                  onClick={() => void handleEndCall(activeCall.callId)}
                >
                  End for all
                </button>
              </>
            ) : (
              <>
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
              </>
            )}
          </div>
        </section>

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
