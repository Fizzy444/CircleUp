import Feather from '@expo/vector-icons/Feather';
import {
  AudioSession,
  LiveKitRoom,
  VideoTrack,
  isTrackReference,
  useLocalParticipant,
  useTracks,
} from '@livekit/react-native';
import { Track } from 'livekit-client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Linking,
  PermissionsAndroid,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { requestRecordingPermissionsAsync } from 'expo-audio';
import * as ImagePicker from 'expo-image-picker';
import { ConnectError } from '@connectrpc/connect';
import {
  CallStatus,
  CallType,
  type CallSummary,
  type LiveKitConnection,
} from '@circleup/generated/web/calls/v1/calls_pb';
import { callsClient, groupsClient } from '../auth/grpc';
import { DiscordAvatar, DiscordIconButton } from '../../components/discord-ui';
import { mobileColors, sharedStyles as styles } from '../mobile-styles';

function resolveLiveKitUrl(serverUrl?: string): string {
  if (!serverUrl) return '';
  // If backend returned localhost/127.0.0.1, rewrite to the gateway host IP so physical phones can reach LiveKit on LAN.
  const grpcUrl = process.env.EXPO_PUBLIC_GRPC_URL?.trim() ?? '';
  const match = grpcUrl.match(/^https?:\/\/([^/:]+)/i);
  const gatewayHost = match?.[1];
  if (gatewayHost && /^wss?:\/\/(localhost|127\.0\.0\.1)(?::|\/|$)/i.test(serverUrl)) {
    return serverUrl.replace(/^(wss?:\/\/)(localhost|127\.0\.0\.1)/i, `$1${gatewayHost}`);
  }
  return serverUrl;
}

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
  return type === CallType.VIDEO ? 'Video' : 'Voice';
}

type PermissionStateLabel = 'prompt' | 'granted' | 'denied';

export interface MobileIncomingCall {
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
  startedAtMs: number;
  participants: CallSummary['participants'];
}

function LiveKitStageContent({
  groupName,
  callType,
  timer,
  maxParticipants,
  currentUserId,
  memberNames,
  fallbackParticipants,
  split,
  onSplitChange,
  pending,
  error,
  micEnabled,
  camEnabled,
  speakerOn,
  onToggleMic,
  onToggleCam,
  onToggleSpeaker,
  onHangUp,
}: {
  groupName: string;
  callType: CallType;
  timer: string;
  maxParticipants: number;
  currentUserId?: string;
  memberNames: Record<string, string>;
  fallbackParticipants: Array<{ id: string; name: string; isSelf: boolean }>;
  split: boolean;
  onSplitChange?: (split: boolean) => void;
  pending: boolean;
  error: string;
  micEnabled: boolean;
  camEnabled: boolean;
  speakerOn: boolean;
  onToggleMic: () => Promise<boolean>;
  onToggleCam: () => Promise<boolean>;
  onToggleSpeaker: () => void;
  onHangUp: () => void;
}) {
  const { localParticipant } = useLocalParticipant();
  const cameraTracks = useTracks([Track.Source.Camera], { onlySubscribed: false });

  // Sync local mic/camera hardware with UI toggle buttons.
  const handleMicPress = async () => {
    const nextEnabled = await onToggleMic();
    try {
      await localParticipant.setMicrophoneEnabled(nextEnabled);
    } catch {
      // Permission or device error already surfaced by parent.
    }
  };

  const handleCamPress = async () => {
    const nextEnabled = await onToggleCam();
    try {
      await localParticipant.setCameraEnabled(nextEnabled);
    } catch {
      // Permission or device error already surfaced by parent.
    }
  };

  // Build participant tiles from LiveKit tracks + fallback DB participant list.
  const tiles = useMemo(() => {
    const byId = new Map<
      string,
      {
        id: string;
        name: string;
        isSelf: boolean;
        trackRef?: ReturnType<typeof useTracks>[number];
        speaking: boolean;
      }
    >();

    for (const p of fallbackParticipants) {
      byId.set(p.id, { id: p.id, name: p.name, isSelf: p.isSelf, speaking: false });
    }

    for (const ref of cameraTracks) {
      const id = ref.participant.identity;
      const isSelf = Boolean(ref.participant.isLocal || (currentUserId && id === currentUserId));
      const existing = byId.get(id);
      const name =
        existing?.name ||
        ref.participant.name ||
        memberNames[id] ||
        (isSelf ? 'You' : id.slice(0, 6));
      const hasVideo = isTrackReference(ref) && !ref.publication.isMuted;
      byId.set(id, {
        id,
        name,
        isSelf,
        trackRef: hasVideo ? ref : undefined,
        speaking: ref.participant.isSpeaking,
      });
    }

    const list = Array.from(byId.values());
    if (!list.length) {
      list.push({
        id: currentUserId || 'self',
        name: (currentUserId && memberNames[currentUserId]) || 'You',
        isSelf: true,
        speaking: false,
      });
    }
    return list;
  }, [cameraTracks, currentUserId, fallbackParticipants, memberNames]);

  const columns = split
    ? Math.max(1, tiles.length)
    : tiles.length <= 4
      ? Math.min(2, tiles.length || 1)
      : Math.ceil(tiles.length / 2);
  const rows = Array.from(
    { length: Math.ceil(tiles.length / columns) },
    (_, idx) => tiles.slice(idx * columns, (idx + 1) * columns),
  );

  const muted = !micEnabled;
  const controlButtons = (
    <View style={cs.controlsRow}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={muted ? 'Unmute' : 'Mute'}
        accessibilityState={{ selected: muted }}
        style={[cs.roundBtn, muted && cs.roundBtnActive]}
        onPress={() => void handleMicPress()}
      >
        <Feather
          name={muted ? 'mic-off' : 'mic'}
          size={20}
          color={muted ? mobileColors.rail : mobileColors.text}
        />
      </Pressable>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={camEnabled ? 'Turn camera off' : 'Turn camera on'}
        accessibilityState={{ selected: camEnabled }}
        style={[cs.roundBtn, camEnabled && cs.roundBtnActive]}
        onPress={() => void handleCamPress()}
      >
        <Feather
          name={camEnabled ? 'video' : 'video-off'}
          size={20}
          color={camEnabled ? mobileColors.rail : mobileColors.text}
        />
      </Pressable>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={speakerOn ? 'Speaker on' : 'Speaker off'}
        accessibilityState={{ selected: speakerOn }}
        style={[cs.roundBtn, speakerOn && cs.roundBtnActive]}
        onPress={onToggleSpeaker}
      >
        <Feather
          name={speakerOn ? 'volume-2' : 'volume-1'}
          size={20}
          color={speakerOn ? mobileColors.rail : mobileColors.text}
        />
      </Pressable>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Hang up"
        disabled={pending}
        style={cs.hangUp}
        onPress={onHangUp}
      >
        <Feather name="phone-off" size={20} color="#FFFFFF" />
      </Pressable>
    </View>
  );

  return (
    <View style={cs.stage}>
      <View style={cs.callTop}>
        {onSplitChange ? (
          <DiscordIconButton
            name={split ? 'maximize-2' : 'chevron-down'}
            label={split ? 'Full call' : 'Call with chat'}
            onPress={() => onSplitChange(!split)}
          />
        ) : null}
        <View style={cs.callHeading}>
          <Text style={cs.callTitle} numberOfLines={1}>
            {groupName || `${typeLabel(callType)} call`}
          </Text>
          <View style={cs.callTime}>
            <View style={cs.liveDot} />
            <Text style={cs.timer}>{timer}</Text>
            {!split ? (
              <Text style={cs.roomChip}>
                · {tiles.length}/{maxParticipants}
              </Text>
            ) : null}
          </View>
        </View>
      </View>

      {error ? (
        <View style={cs.stageError}>
          <Text accessibilityRole="alert" style={styles.errorText}>
            {error}
          </Text>
        </View>
      ) : null}

      <View style={cs.tileGrid}>
        {rows.map((row, rIdx) => (
          <View key={rIdx} style={cs.tileRow}>
            {row.map(tile => (
              <View key={tile.id} style={cs.tileSlot}>
                <View
                  style={[
                    cs.tile,
                    (tile.speaking || (!muted && tile.isSelf)) && cs.tileActive,
                  ]}
                >
                  {tile.trackRef && isTrackReference(tile.trackRef) ? (
                    <VideoTrack
                      trackRef={tile.trackRef}
                      objectFit="cover"
                      mirror={tile.isSelf}
                      style={StyleSheet.absoluteFillObject}
                    />
                  ) : (
                    <DiscordAvatar
                      name={tile.name}
                      size={split ? 38 : 64}
                      online={tile.isSelf ? !muted : true}
                      dotBorderColor={mobileColors.surface}
                    />
                  )}
                  <View style={cs.tileNamePill}>
                    <Text style={cs.tileNameText} numberOfLines={1}>
                      {tile.name}
                      {tile.isSelf ? ' (you)' : ''}
                    </Text>
                  </View>
                </View>
              </View>
            ))}
          </View>
        ))}
      </View>

      {split ? (
        <View style={cs.splitControls}>{controlButtons}</View>
      ) : (
        <View style={cs.bottomSheet}>
          <View style={cs.sheetHandle} />
          {controlButtons}
          {onSplitChange ? (
            <Pressable
              accessibilityRole="button"
              style={({ pressed }) => [cs.openChatPill, pressed && { opacity: 0.75 }]}
              onPress={() => onSplitChange(true)}
            >
              <Text style={cs.openChatText}>Open Chat</Text>
            </Pressable>
          ) : null}
        </View>
      )}
    </View>
  );
}

export function CallsScreen({
  accessToken,
  groupId,
  groupName,
  currentUserId,
  featureEnabled = true,
  maxParticipantsLimit = 8,
  maxDurationSecondsLimit = 3600,
  split = false,
  onSplitChange,
  onActiveChange,
  onIncomingCall,
  autoJoinCallId,
  onAutoJoinConsumed,
}: {
  accessToken: string;
  groupId: string;
  groupName: string;
  currentUserId?: string;
  featureEnabled?: boolean;
  maxParticipantsLimit?: number;
  maxDurationSecondsLimit?: number;
  split?: boolean;
  onSplitChange?: (split: boolean) => void;
  onActiveChange?: (active: boolean) => void;
  onIncomingCall?: (call: MobileIncomingCall | undefined) => void;
  autoJoinCallId?: string;
  onAutoJoinConsumed?: () => void;
}) {
  const [calls, setCalls] = useState<CallSummary[]>([]);
  const [activeCall, setActiveCall] = useState<ActiveCallView>();
  const [memberNames, setMemberNames] = useState<Record<string, string>>({});
  const [livekit, setLivekit] = useState<LiveKitConnection>();
  const [micEnabled, setMicEnabled] = useState(true);
  const [camEnabled, setCamEnabled] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [micPermission, setMicPermission] = useState<PermissionStateLabel>('prompt');
  const [camPermission, setCamPermission] = useState<PermissionStateLabel>('prompt');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [now, setNow] = useState(() => Date.now());

  const authHeaders = { Authorization: `Bearer ${accessToken}` };

  useEffect(() => {
    onActiveChange?.(Boolean(activeCall));
  }, [activeCall, onActiveChange]);

  useEffect(() => {
    if (!activeCall) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [activeCall]);

  // Manage LiveKit native AudioSession lifecycle during active call.
  useEffect(() => {
    if (!activeCall) return;
    let started = false;
    void (async () => {
      try {
        await AudioSession.startAudioSession();
        started = true;
      } catch {
        // Ignore in JS-only environments without native audio module.
      }
    })();
    return () => {
      if (started) {
        void AudioSession.stopAudioSession().catch(() => undefined);
      }
    };
  }, [activeCall?.callId]);

  useEffect(() => {
    if (!groupId) return;
    const controller = new AbortController();
    groupsClient
      .listMembers(
        { groupId, page: { limit: 100 } },
        { headers: { Authorization: `Bearer ${accessToken}` }, signal: controller.signal },
      )
      .then(res => {
        if (controller.signal.aborted) return;
        const map: Record<string, string> = {};
        for (const m of res.members) {
          map[m.userId] = m.displayName || m.userId.slice(0, 6);
        }
        setMemberNames(map);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [accessToken, groupId]);

  const requestCallPermissions = useCallback(async (wantVideo: boolean): Promise<boolean> => {
    try {
      let micOk = false;
      let camOk = !wantVideo;

      if (Platform.OS === 'android') {
        const toRequest = wantVideo
          ? [PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, PermissionsAndroid.PERMISSIONS.CAMERA]
          : [PermissionsAndroid.PERMISSIONS.RECORD_AUDIO];
        const results = await PermissionsAndroid.requestMultiple(toRequest);
        micOk = results[PermissionsAndroid.PERMISSIONS.RECORD_AUDIO] === PermissionsAndroid.RESULTS.GRANTED;
        if (wantVideo) {
          camOk = results[PermissionsAndroid.PERMISSIONS.CAMERA] === PermissionsAndroid.RESULTS.GRANTED;
        }
      } else {
        const audioPerm = await requestRecordingPermissionsAsync();
        micOk = audioPerm.granted;
        if (wantVideo) {
          const cameraPerm = await ImagePicker.requestCameraPermissionsAsync();
          camOk = cameraPerm.granted;
        }
      }

      setMicPermission(micOk ? 'granted' : 'denied');
      if (wantVideo) {
        setCamPermission(camOk ? 'granted' : 'denied');
      }

      if (!micOk || (wantVideo && !camOk)) {
        setError('Microphone/camera permission is required for calls. Enable access in device Settings.');
        return false;
      }
      return true;
    } catch {
      setError('Unable to request audio/video permissions on this device.');
      return false;
    }
  }, []);

  const handleToggleMic = useCallback(async (): Promise<boolean> => {
    setError('');
    if (micPermission !== 'granted') {
      const ok = await requestCallPermissions(false);
      if (!ok) return false;
      setMicEnabled(true);
      return true;
    }
    const next = !micEnabled;
    setMicEnabled(next);
    return next;
  }, [micEnabled, micPermission, requestCallPermissions]);

  const handleToggleCam = useCallback(async (): Promise<boolean> => {
    setError('');
    if (camPermission !== 'granted') {
      const ok = await requestCallPermissions(true);
      if (!ok) return false;
      setCamEnabled(true);
      return true;
    }
    const next = !camEnabled;
    setCamEnabled(next);
    return next;
  }, [camEnabled, camPermission, requestCallPermissions]);

  const loadCalls = useCallback(async () => {
    if (!groupId) {
      setCalls([]);
      return;
    }
    try {
      const headers = { Authorization: `Bearer ${accessToken}` };
      const res = await callsClient.listCalls({ groupId, page: { limit: 25 } }, { headers });
      setCalls(res.calls);
      setError('');

      if (activeCall) {
        const latest = res.calls.find(c => c.callId === activeCall.callId);
        if (latest && latest.status === CallStatus.ENDED) {
          setActiveCall(undefined);
          setLivekit(undefined);
        } else if (latest) {
          setActiveCall(prev =>
            prev
              ? {
                  ...prev,
                  status: latest.status,
                  participants: latest.participants.length ? latest.participants : prev.participants,
                }
              : prev,
          );
        }
      }

      const ringing = res.calls.find(
        c =>
          (c.status === CallStatus.PENDING || c.status === CallStatus.ACTIVE) &&
          (!currentUserId || c.createdById !== currentUserId),
      );
      if (ringing && ringing.callId !== activeCall?.callId && onIncomingCall) {
        onIncomingCall({
          callId: ringing.callId,
          groupId: ringing.groupId,
          groupName,
          callerLabel: memberNames[ringing.createdById] || ringing.createdById.slice(0, 8),
          type: ringing.type,
        });
      } else if ((!ringing || ringing.callId === activeCall?.callId) && onIncomingCall) {
        onIncomingCall(undefined);
      }
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    }
  }, [accessToken, activeCall, currentUserId, groupId, groupName, memberNames, onIncomingCall]);

  useEffect(() => {
    void loadCalls();
    const timer = setInterval(() => void loadCalls(), 10_000);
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
        const ok = await requestCallPermissions(wantVideo);
        if (!ok) {
          setPending(false);
          return;
        }

        const headers = { Authorization: `Bearer ${accessToken}` };
        const joined = await callsClient.joinCall({ callId }, { headers });
        let detailCall: CallSummary | undefined;
        try {
          const detail = await callsClient.getCall({ callId }, { headers });
          detailCall = detail.call;
        } catch {
          // Fallback to joined status if GetCall fails.
        }
        const startedAtMs = detailCall?.createdAt
          ? Number(detailCall.createdAt.seconds) * 1000
          : Date.now();
        setActiveCall({
          callId,
          type: detailCall?.type ?? existing?.type ?? (wantVideo ? CallType.VIDEO : CallType.AUDIO),
          status: detailCall?.status ?? joined.status,
          maxParticipants: detailCall?.maxParticipants ?? maxParticipantsLimit,
          startedAtMs,
          participants: detailCall?.participants ?? [],
        });
        setLivekit(joined.livekit);
        setMicEnabled(true);
        setCamEnabled(wantVideo);
        onIncomingCall?.(undefined);
        onSplitChange?.(false);
        await loadCalls();
      } catch (reason) {
        setError(ConnectError.from(reason).rawMessage);
      } finally {
        setPending(false);
      }
    },
    [accessToken, calls, camEnabled, loadCalls, maxParticipantsLimit, onIncomingCall, onSplitChange, pending, requestCallPermissions],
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
      const ok = await requestCallPermissions(wantVideo);
      if (!ok) {
        setPending(false);
        return;
      }

      const started = await callsClient.startCall({ groupId, type }, { headers: authHeaders });
      const joined = await callsClient.joinCall({ callId: started.callId }, { headers: authHeaders });
      let detailCall: CallSummary | undefined;
      try {
        const detail = await callsClient.getCall({ callId: started.callId }, { headers: authHeaders });
        detailCall = detail.call;
      } catch {
        // Fallback to started/joined response if GetCall fails.
      }
      setActiveCall({
        callId: started.callId,
        type: detailCall?.type ?? type,
        status: detailCall?.status ?? joined.status,
        maxParticipants: detailCall?.maxParticipants ?? started.maxParticipants,
        startedAtMs: Date.now(),
        participants: detailCall?.participants ?? [],
      });
      setLivekit(joined.livekit);
      setMicEnabled(true);
      setCamEnabled(wantVideo);
      onIncomingCall?.(undefined);
      onSplitChange?.(false);
      await loadCalls();
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setPending(false);
    }
  }

  async function handleLeave() {
    if (!activeCall || pending) return;
    setPending(true);
    setError('');
    try {
      await callsClient.leaveCall({ callId: activeCall.callId }, { headers: authHeaders });
      setActiveCall(undefined);
      setLivekit(undefined);
      onSplitChange?.(false);
      setNotice('Left the call.');
      await loadCalls();
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setPending(false);
    }
  }

  const fallbackParticipants = useMemo(() => {
    if (!activeCall) return [];
    const active = activeCall.participants.filter(p => !p.leftAt);
    const list = active.map(p => ({
      id: p.userId,
      name: memberNames[p.userId] || (p.userId === currentUserId ? 'You' : p.userId.slice(0, 6)),
      isSelf: Boolean(currentUserId && p.userId === currentUserId),
    }));
    if (!list.length) {
      list.push({
        id: currentUserId || 'self',
        name: (currentUserId && memberNames[currentUserId]) || 'You',
        isSelf: true,
      });
    }
    return list;
  }, [activeCall, currentUserId, memberNames]);

  // ── ACTIVE CALL STAGE (LiveKit WebRTC video + audio) ──
  if (activeCall) {
    const elapsed = Math.max(0, Math.floor((now - activeCall.startedAtMs) / 1000));
    const timer = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}`;
    const serverUrl = resolveLiveKitUrl(livekit?.serverUrl);
    const lkToken = livekit?.accessToken;

    return (
      <LiveKitRoom
        serverUrl={serverUrl || undefined}
        token={lkToken || undefined}
        connect={Boolean(serverUrl && lkToken)}
        audio={micEnabled}
        video={camEnabled}
        onError={err => setError(err.message || 'LiveKit connection error.')}
        onMediaDeviceFailure={() => setError('Unable to access camera or microphone.')}
      >
        <LiveKitStageContent
          groupName={groupName}
          callType={activeCall.type}
          timer={timer}
          maxParticipants={activeCall.maxParticipants}
          currentUserId={currentUserId}
          memberNames={memberNames}
          fallbackParticipants={fallbackParticipants}
          split={split}
          onSplitChange={onSplitChange}
          pending={pending}
          error={error}
          micEnabled={micEnabled}
          camEnabled={camEnabled}
          speakerOn={speakerOn}
          onToggleMic={handleToggleMic}
          onToggleCam={handleToggleCam}
          onToggleSpeaker={() => setSpeakerOn(v => !v)}
          onHangUp={() => void handleLeave()}
        />
      </LiveKitRoom>
    );
  }

  // ── PRE-CALL / LOBBY VIEW ──
  const activeRooms = calls.filter(
    c => c.status === CallStatus.ACTIVE || c.status === CallStatus.PENDING,
  );
  const history = calls.filter(
    c => c.status === CallStatus.ENDED || c.status === CallStatus.CANCELLED,
  );
  const permissionDenied = micPermission === 'denied' || camPermission === 'denied';

  return (
    <ScrollView
      contentContainerStyle={cs.lobby}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      <View style={cs.lobbyHeader}>
        <Text accessibilityRole="header" style={cs.title}>
          Calls
        </Text>
        <Text style={cs.muted}>
          Max {maxParticipantsLimit} · {Math.floor(maxDurationSecondsLimit / 60)}m
        </Text>
      </View>

      {!featureEnabled ? (
        <View style={styles.policyBanner}>
          <Text style={styles.value}>Group calls are disabled by policy.</Text>
        </View>
      ) : null}

      {error ? (
        <View style={styles.errorBox}>
          <Text accessibilityRole="alert" style={styles.errorText}>
            {error}
          </Text>
          {permissionDenied ? (
            <Pressable
              accessibilityRole="button"
              style={[styles.secondaryButton, { marginTop: 8 }]}
              onPress={() => void Linking.openSettings()}
            >
              <Text style={styles.secondaryButtonText}>Open device settings</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {notice ? (
        <View style={styles.noticeBox}>
          <Text style={styles.noticeText}>{notice}</Text>
        </View>
      ) : null}

      <View style={cs.startRow}>
        <Pressable
          accessibilityRole="button"
          disabled={pending || !groupId || !featureEnabled}
          onPress={() => void handleStartCall(CallType.AUDIO)}
          style={({ pressed }) => [
            cs.startBtn,
            cs.startVoiceBtn,
            (pending || !groupId || !featureEnabled) && styles.buttonDisabled,
            pressed && { opacity: 0.85 },
          ]}
        >
          <Feather name="phone" size={18} color="#FFFFFF" />
          <Text style={cs.startBtnText}>Start voice call</Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          disabled={pending || !groupId || !featureEnabled}
          onPress={() => void handleStartCall(CallType.VIDEO)}
          style={({ pressed }) => [
            cs.startBtn,
            cs.startVideoBtn,
            (pending || !groupId || !featureEnabled) && styles.buttonDisabled,
            pressed && { opacity: 0.85 },
          ]}
        >
          <Feather name="video" size={18} color="#FFFFFF" />
          <Text style={cs.startBtnText}>Video call</Text>
        </Pressable>
      </View>

      {activeRooms.length > 0 ? (
        <View style={cs.section}>
          <Text style={cs.sectionLabel}>LIVE NOW · {activeRooms.length}</Text>
          {activeRooms.map(call => (
            <View key={call.callId} style={cs.roomCard}>
              <View style={cs.liveDot} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={cs.roomTitle} numberOfLines={1}>
                  {groupName || `${typeLabel(call.type)} call`}
                </Text>
                <Text style={cs.muted} numberOfLines={1}>
                  {typeLabel(call.type)} · Started by{' '}
                  {memberNames[call.createdById] || call.createdById.slice(0, 8)}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                disabled={pending || !featureEnabled}
                onPress={() => void joinCallById(call.callId)}
                style={cs.joinBtn}
              >
                <Text style={cs.joinBtnText}>Join</Text>
              </Pressable>
            </View>
          ))}
        </View>
      ) : null}

      <View style={cs.section}>
        <Text style={cs.sectionLabel}>CALL HISTORY</Text>
        {history.length === 0 ? (
          <View style={cs.emptyHistory}>
            <Feather name="phone" size={22} color={mobileColors.secondary} />
            <Text style={cs.muted}>No past calls yet.</Text>
          </View>
        ) : (
          <View style={cs.historyCard}>
            {history.map((call, idx) => (
              <View
                key={call.callId}
                style={[cs.historyRow, idx < history.length - 1 && cs.historyBorder]}
              >
                <View style={cs.historyIcon}>
                  <Feather
                    name={call.type === CallType.VIDEO ? 'video' : 'phone'}
                    size={16}
                    color={mobileColors.body}
                  />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={cs.roomTitle}>{typeLabel(call.type)} call</Text>
                  <Text style={cs.muted}>
                    {call.createdAt
                      ? new Date(Number(call.createdAt.seconds) * 1000).toLocaleString()
                      : call.callId.slice(0, 8)}
                  </Text>
                </View>
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{statusLabel(call.status)}</Text>
                </View>
              </View>
            ))}
          </View>
        )}
      </View>
    </ScrollView>
  );
}

const cs = StyleSheet.create({
  stage: {
    flex: 1,
    minHeight: 0,
    backgroundColor: mobileColors.rail,
  },
  callTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  callHeading: { flex: 1, minWidth: 0 },
  callTitle: { color: mobileColors.text, fontSize: 16, fontWeight: '700' },
  callTime: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: mobileColors.live,
  },
  timer: {
    color: mobileColors.secondary,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },
  roomChip: {
    color: mobileColors.secondary,
    fontSize: 12,
  },
  stageError: {
    marginHorizontal: 12,
    marginBottom: 8,
    padding: 8,
    borderRadius: 8,
    backgroundColor: mobileColors.dangerSurface,
  },
  tileGrid: {
    flex: 1,
    minHeight: 0,
    paddingHorizontal: 10,
    paddingBottom: 10,
    gap: 8,
  },
  tileRow: { flex: 1, minHeight: 0, flexDirection: 'row', gap: 8 },
  tileSlot: { flex: 1, minWidth: 0, minHeight: 0 },
  tile: {
    flex: 1,
    width: '100%',
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: mobileColors.divider,
    borderRadius: 16,
    backgroundColor: mobileColors.surface,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 8,
  },
  tileActive: { borderColor: mobileColors.live },
  tileNamePill: {
    position: 'absolute',
    left: 8,
    bottom: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: 'rgba(0, 0, 0, 0.58)',
    maxWidth: '88%',
  },
  tileNameText: { color: mobileColors.text, fontSize: 12, fontWeight: '600' },
  bottomSheet: {
    backgroundColor: mobileColors.surface,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingTop: 10,
    paddingBottom: 18,
    paddingHorizontal: 16,
    gap: 14,
    alignItems: 'center',
  },
  sheetHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: mobileColors.inputBorder,
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
  },
  splitControls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 10,
  },
  roundBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: mobileColors.input,
    justifyContent: 'center',
    alignItems: 'center',
  },
  roundBtnActive: { backgroundColor: mobileColors.text },
  hangUp: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: mobileColors.dangerSolid,
    justifyContent: 'center',
    alignItems: 'center',
  },
  openChatPill: {
    paddingHorizontal: 20,
    minHeight: 36,
    borderRadius: 18,
    backgroundColor: mobileColors.input,
    justifyContent: 'center',
    alignItems: 'center',
  },
  openChatText: { color: mobileColors.body, fontSize: 13, fontWeight: '600' },

  lobby: { padding: 14, gap: 16, paddingBottom: 28 },
  lobbyHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 8,
  },
  title: { color: mobileColors.text, fontSize: 22, fontWeight: '700' },
  muted: { color: mobileColors.secondary, fontSize: 13 },
  startRow: { flexDirection: 'row', gap: 10 },
  startBtn: {
    flex: 1,
    minHeight: 50,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 14,
  },
  startVoiceBtn: { backgroundColor: mobileColors.live },
  startVideoBtn: { backgroundColor: mobileColors.primary },
  startBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  section: { gap: 8 },
  sectionLabel: {
    color: mobileColors.secondary,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.7,
    marginHorizontal: 4,
  },
  roomCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 14,
    backgroundColor: mobileColors.surface,
    borderWidth: 1,
    borderColor: mobileColors.divider,
  },
  roomTitle: { color: mobileColors.text, fontSize: 15, fontWeight: '600' },
  joinBtn: {
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: 18,
    backgroundColor: mobileColors.live,
    justifyContent: 'center',
    alignItems: 'center',
  },
  joinBtnText: { color: mobileColors.rail, fontSize: 13, fontWeight: '700' },
  emptyHistory: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 28,
    gap: 8,
    borderRadius: 14,
    backgroundColor: mobileColors.surface,
    borderWidth: 1,
    borderColor: mobileColors.divider,
  },
  historyCard: {
    borderRadius: 14,
    backgroundColor: mobileColors.surface,
    borderWidth: 1,
    borderColor: mobileColors.divider,
    overflow: 'hidden',
  },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  historyBorder: { borderBottomWidth: 1, borderColor: mobileColors.divider },
  historyIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: mobileColors.dock,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
