import Feather from '@expo/vector-icons/Feather';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Linking, PermissionsAndroid, Platform, Pressable, Text, View } from 'react-native';
import { requestRecordingPermissionsAsync } from 'expo-audio';
import * as ImagePicker from 'expo-image-picker';
import { ConnectError } from '@connectrpc/connect';
import {
  CallStatus,
  CallType,
  type CallSummary,
  type LiveKitConnection,
} from '@circleup/generated/web/calls/v1/calls_pb';
import { callsClient } from '../auth/grpc';
import { mobileColors, sharedStyles as styles } from '../mobile-styles';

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
  participants: CallSummary['participants'];
}

export function CallsScreen({
  accessToken,
  groupId,
  groupName,
  featureEnabled = true,
  maxParticipantsLimit = 8,
  maxDurationSecondsLimit = 3600,
  onIncomingCall,
  autoJoinCallId,
  onAutoJoinConsumed,
}: {
  accessToken: string;
  groupId: string;
  groupName: string;
  featureEnabled?: boolean;
  maxParticipantsLimit?: number;
  maxDurationSecondsLimit?: number;
  onIncomingCall?: (call: MobileIncomingCall | undefined) => void;
  autoJoinCallId?: string;
  onAutoJoinConsumed?: () => void;
}) {
  const [calls, setCalls] = useState<CallSummary[]>([]);
  const [activeCall, setActiveCall] = useState<ActiveCallView>();
  const [livekit, setLivekit] = useState<LiveKitConnection>();
  const [micEnabled, setMicEnabled] = useState(true);
  const [camEnabled, setCamEnabled] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [micPermission, setMicPermission] = useState<PermissionStateLabel>('prompt');
  const [camPermission, setCamPermission] = useState<PermissionStateLabel>('prompt');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const authHeaders = { Authorization: `Bearer ${accessToken}` };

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

  const handleToggleMic = useCallback(async () => {
    setError('');
    if (micPermission !== 'granted') {
      const ok = await requestCallPermissions(false);
      if (!ok) return;
      setMicEnabled(true);
      setNotice('Microphone permission granted.');
      return;
    }
    setMicEnabled(v => !v);
  }, [micPermission, requestCallPermissions]);

  const handleToggleCam = useCallback(async () => {
    setError('');
    if (camPermission !== 'granted') {
      const ok = await requestCallPermissions(true);
      if (!ok) return;
      setCamEnabled(true);
      setNotice('Camera permission granted.');
      return;
    }
    setCamEnabled(v => !v);
  }, [camPermission, requestCallPermissions]);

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
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    }
  }, [accessToken, activeCall?.callId, groupId, groupName, onIncomingCall]);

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
        setActiveCall({
          callId,
          type: detailCall?.type ?? existing?.type ?? (wantVideo ? CallType.VIDEO : CallType.AUDIO),
          status: detailCall?.status ?? joined.status,
          maxParticipants: detailCall?.maxParticipants ?? maxParticipantsLimit,
          participants: detailCall?.participants ?? [],
        });
        setLivekit(joined.livekit);
        setMicEnabled(true);
        setCamEnabled(wantVideo);
        onIncomingCall?.(undefined);
        setNotice(joined.livekit?.roomName ? `Joined call session ${joined.livekit.roomName}.` : 'Joined call session.');
        await loadCalls();
      } catch (reason) {
        setError(ConnectError.from(reason).rawMessage);
      } finally {
        setPending(false);
      }
    },
    [accessToken, calls, camEnabled, loadCalls, maxParticipantsLimit, onIncomingCall, pending, requestCallPermissions],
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
        participants: detailCall?.participants ?? [],
      });
      setLivekit(joined.livekit);
      setMicEnabled(true);
      setCamEnabled(wantVideo);
      setNotice(`${typeLabel(type)} call started.`);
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
      setNotice('Left the call.');
      await loadCalls();
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setPending(false);
    }
  }

  function confirmEnd(callId: string) {
    if (!callId || pending) return;
    Alert.alert('End call?', 'This ends the call for all participants.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'End call',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            setPending(true);
            setError('');
            try {
              await callsClient.endCall({ callId }, { headers: authHeaders });
              if (activeCall?.callId === callId) {
                setActiveCall(undefined);
                setLivekit(undefined);
              }
              setNotice('Call ended.');
              await loadCalls();
            } catch (reason) {
              setError(ConnectError.from(reason).rawMessage);
            } finally {
              setPending(false);
            }
          })();
        },
      },
    ]);
  }

  const activeRooms = calls.filter(c => c.status === CallStatus.ACTIVE || c.status === CallStatus.PENDING);
  const history = calls.filter(c => c.status === CallStatus.ENDED || c.status === CallStatus.CANCELLED);
  const permissionDenied = micPermission === 'denied' || camPermission === 'denied';

  return (
    <View style={styles.scroll}>
      <View style={styles.headerRow}>
        <View>
          <Text accessibilityRole="header" style={styles.title}>Calls</Text>
          <Text style={styles.subtitle}>
            Max {maxParticipantsLimit}, {Math.floor(maxDurationSecondsLimit / 60)}m
          </Text>
        </View>
      </View>

      {!featureEnabled ? (
        <View style={styles.policyBanner}>
          <Text style={styles.value}>Calling is disabled by administrator policy.</Text>
        </View>
      ) : null}
      {error ? (
        <View style={styles.errorBox}>
          <Text accessibilityRole="alert" style={styles.errorText}>{error}</Text>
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
      {notice ? <View style={styles.noticeBox}><Text style={styles.noticeText}>{notice}</Text></View> : null}

      {/* Always-visible mic, cam, speaker controls & permission badges */}
      <View style={styles.card}>
        <View style={styles.rowBetween}>
          <Text style={styles.cardTitle}>
            {activeCall
              ? `${typeLabel(activeCall.type)} call — ${statusLabel(activeCall.status)}`
              : 'Audio & video setup'}
          </Text>
          <View style={styles.row}>
            <View style={[styles.badge, micPermission === 'granted' && styles.badgeActive]}>
              <Text style={[styles.badgeText, micPermission === 'granted' && styles.badgeActiveText]}>
                Mic: {micPermission}
              </Text>
            </View>
            <View style={[styles.badge, camPermission === 'granted' && styles.badgeActive]}>
              <Text style={[styles.badgeText, camPermission === 'granted' && styles.badgeActiveText]}>
                Cam: {camPermission}
              </Text>
            </View>
          </View>
        </View>

        {livekit && activeCall ? (
          <View style={styles.tokenBox}>
            <Text style={styles.tokenText}>
              Room: {livekit.roomName} · {activeCall.participants.filter(p => !p.leftAt).length}/{activeCall.maxParticipants}
            </Text>
          </View>
        ) : null}

        <View style={[styles.row, { justifyContent: 'center', gap: 16, paddingVertical: 6 }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={micPermission !== 'granted' ? 'Allow mic' : micEnabled ? 'Mute mic' : 'Unmute mic'}
            style={{
              width: 54,
              height: 54,
              borderRadius: 27,
              backgroundColor: micEnabled && micPermission === 'granted' ? mobileColors.text : mobileColors.input,
              alignItems: 'center',
              justifyContent: 'center',
            }}
            onPress={() => void handleToggleMic()}
          >
            <Feather
              name={micEnabled && micPermission === 'granted' ? 'mic' : 'mic-off'}
              size={22}
              color={micEnabled && micPermission === 'granted' ? mobileColors.rail : mobileColors.text}
            />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={camPermission !== 'granted' ? 'Allow cam' : camEnabled ? 'Cam off' : 'Cam on'}
            style={{
              width: 54,
              height: 54,
              borderRadius: 27,
              backgroundColor: camEnabled && camPermission === 'granted' ? mobileColors.text : mobileColors.input,
              alignItems: 'center',
              justifyContent: 'center',
            }}
            onPress={() => void handleToggleCam()}
          >
            <Feather
              name={camEnabled && camPermission === 'granted' ? 'video' : 'video-off'}
              size={22}
              color={camEnabled && camPermission === 'granted' ? mobileColors.rail : mobileColors.text}
            />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={speakerOn ? 'Speaker on' : 'Earpiece'}
            style={{
              width: 54,
              height: 54,
              borderRadius: 27,
              backgroundColor: speakerOn ? mobileColors.selected : mobileColors.input,
              alignItems: 'center',
              justifyContent: 'center',
            }}
            onPress={() => setSpeakerOn(v => !v)}
          >
            <Feather
              name={speakerOn ? 'volume-2' : 'volume-1'}
              size={22}
              color={mobileColors.text}
            />
          </Pressable>
          {activeCall ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Leave call"
              disabled={pending}
              style={{
                width: 54,
                height: 54,
                borderRadius: 27,
                backgroundColor: mobileColors.dangerSolid,
                alignItems: 'center',
                justifyContent: 'center',
              }}
              onPress={() => void handleLeave()}
            >
              <Feather name="phone-off" size={22} color="#FFFFFF" />
            </Pressable>
          ) : null}
        </View>

        {activeCall ? (
          <View style={styles.row}>
            <Pressable accessibilityRole="button" style={[styles.secondaryButton, { flex: 1 }]} disabled={pending} onPress={() => void handleLeave()}>
              <Text style={styles.secondaryButtonText}>Leave</Text>
            </Pressable>
            <Pressable accessibilityRole="button" style={[styles.dangerButton, { flex: 1 }]} disabled={pending} onPress={() => confirmEnd(activeCall.callId)}>
              <Text style={styles.dangerButtonText}>End call</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.row}>
            <Pressable
              accessibilityRole="button"
              disabled={pending || !groupId || !featureEnabled}
              onPress={() => void handleStartCall(CallType.AUDIO)}
              style={[styles.button, { flex: 1, flexDirection: 'row', gap: 8, backgroundColor: mobileColors.live }, (pending || !groupId || !featureEnabled) && styles.buttonDisabled]}
            >
              <Feather name="phone" size={16} color="#FFFFFF" />
              <Text style={styles.buttonText}>Audio call</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={pending || !groupId || !featureEnabled}
              onPress={() => void handleStartCall(CallType.VIDEO)}
              style={[styles.button, { flex: 1, flexDirection: 'row', gap: 8 }, (pending || !groupId || !featureEnabled) && styles.buttonDisabled]}
            >
              <Feather name="video" size={16} color="#FFFFFF" />
              <Text style={styles.buttonText}>Video call</Text>
            </Pressable>
          </View>
        )}
      </View>

      {activeRooms.length > 0 ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Active rooms</Text>
          {activeRooms.map(call => (
            <View key={call.callId} style={styles.listItem}>
              <View style={styles.rowBetween}>
                <Text style={styles.itemTitle}>{typeLabel(call.type)} call</Text>
                <View style={[styles.badge, styles.badgeActive]}>
                  <Text style={[styles.badgeText, styles.badgeActiveText]}>{statusLabel(call.status)}</Text>
                </View>
              </View>
              <Text style={styles.itemMeta}>Host: {call.createdById.slice(0, 8)}</Text>
              <View style={styles.row}>
                {activeCall?.callId !== call.callId ? (
                  <Pressable accessibilityRole="button" style={[styles.button, { flex: 1 }]} onPress={() => void joinCallById(call.callId)}>
                    <Text style={styles.buttonText}>Join</Text>
                  </Pressable>
                ) : null}
                <Pressable accessibilityRole="button" style={[styles.dangerButton, { flex: 1 }]} onPress={() => confirmEnd(call.callId)}>
                  <Text style={styles.dangerButtonText}>End</Text>
                </Pressable>
              </View>
            </View>
          ))}
        </View>
      ) : null}

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Call history</Text>
        {history.length === 0 ? (
          <Text style={styles.empty}>No past calls yet.</Text>
        ) : (
          history.map(call => (
            <View key={call.callId} style={styles.listItem}>
              <View style={styles.rowBetween}>
                <Text style={styles.itemTitle}>{typeLabel(call.type)} call</Text>
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{statusLabel(call.status)}</Text>
                </View>
              </View>
              <Text style={styles.itemMeta}>
                {call.createdAt
                  ? new Date(Number(call.createdAt.seconds) * 1000).toLocaleString()
                  : call.callId.slice(0, 8)}
              </Text>
            </View>
          ))
        )}
      </View>
    </View>
  );
}
