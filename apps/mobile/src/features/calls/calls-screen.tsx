import { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { ConnectError } from '@connectrpc/connect';
import {
  CallStatus,
  CallType,
  type CallSummary,
  type LiveKitConnection,
} from '@circleup/generated/web/calls/v1/calls_pb';
import { callsClient } from '../auth/grpc';
import { sharedStyles as styles } from '../mobile-styles';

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

export interface MobileIncomingCall {
  callId: string;
  groupId: string;
  groupName?: string;
  callerLabel: string;
  type: CallType;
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
  const [activeCall, setActiveCall] = useState<CallSummary>();
  const [livekit, setLivekit] = useState<LiveKitConnection>();
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const authHeaders = { Authorization: `Bearer ${accessToken}` };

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
        const headers = { Authorization: `Bearer ${accessToken}` };
        const joined = await callsClient.joinCall({ callId }, { headers });
        const detail = await callsClient.getCall({ callId }, { headers });
        setActiveCall(detail.call);
        setLivekit(joined.livekit);
        setCameraOff(detail.call?.type !== CallType.VIDEO);
        setMuted(false);
        onIncomingCall?.(undefined);
        setNotice(joined.livekit?.roomName ? `Joined room ${joined.livekit.roomName}.` : 'Joined call.');
        await loadCalls();
      } catch (reason) {
        setError(ConnectError.from(reason).rawMessage);
      } finally {
        setPending(false);
      }
    },
    [accessToken, loadCalls, onIncomingCall, pending],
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
      const started = await callsClient.startCall({ groupId, type }, { headers: authHeaders });
      const joined = await callsClient.joinCall({ callId: started.callId }, { headers: authHeaders });
      const detail = await callsClient.getCall({ callId: started.callId }, { headers: authHeaders });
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

  return (
    <View style={styles.scroll}>
      <View style={styles.headerRow}>
        <View>
          <Text accessibilityRole="header" style={styles.title}>Calls</Text>
          <Text style={styles.subtitle}>
            {groupName || 'Select a group'} · Max {maxParticipantsLimit}, {Math.floor(maxDurationSecondsLimit / 60)}m
          </Text>
        </View>
        <Pressable accessibilityRole="button" style={styles.secondaryButton} onPress={() => void loadCalls()}>
          <Text style={styles.secondaryButtonText}>Refresh</Text>
        </Pressable>
      </View>

      {!featureEnabled ? (
        <View style={styles.policyBanner}>
          <Text style={styles.value}>Calling is disabled by administrator policy.</Text>
        </View>
      ) : null}
      {error ? <View style={styles.errorBox}><Text accessibilityRole="alert" style={styles.errorText}>{error}</Text></View> : null}
      {notice ? <View style={styles.noticeBox}><Text style={styles.noticeText}>{notice}</Text></View> : null}

      {activeCall ? (
        <View style={styles.card}>
          <View style={styles.rowBetween}>
            <Text style={styles.cardTitle}>
              {typeLabel(activeCall.type)} call — {statusLabel(activeCall.status)}
            </Text>
            <View style={[styles.badge, styles.badgeActive]}>
              <Text style={[styles.badgeText, styles.badgeActiveText]}>
                {activeCall.participants.filter(p => !p.leftAt).length}/{activeCall.maxParticipants}
              </Text>
            </View>
          </View>
          {livekit ? (
            <View style={styles.tokenBox}>
              <Text style={styles.tokenText}>Room: {livekit.roomName}</Text>
            </View>
          ) : null}
          <View style={styles.row}>
            <Pressable
              accessibilityRole="button"
              style={muted ? styles.dangerButton : styles.secondaryButton}
              onPress={() => setMuted(v => !v)}
            >
              <Text style={muted ? styles.dangerButtonText : styles.secondaryButtonText}>
                {muted ? 'Unmute' : 'Mute'}
              </Text>
            </Pressable>
            {activeCall.type === CallType.VIDEO ? (
              <Pressable
                accessibilityRole="button"
                style={cameraOff ? styles.dangerButton : styles.secondaryButton}
                onPress={() => setCameraOff(v => !v)}
              >
                <Text style={cameraOff ? styles.dangerButtonText : styles.secondaryButtonText}>
                  {cameraOff ? 'Cam on' : 'Cam off'}
                </Text>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              style={styles.secondaryButton}
              onPress={() => setSpeakerOn(v => !v)}
            >
              <Text style={styles.secondaryButtonText}>
                {speakerOn ? 'Speaker on' : 'Earpiece'}
              </Text>
            </Pressable>
          </View>
          <View style={styles.row}>
            <Pressable accessibilityRole="button" style={[styles.secondaryButton, { flex: 1 }]} disabled={pending} onPress={() => void handleLeave()}>
              <Text style={styles.secondaryButtonText}>Leave</Text>
            </Pressable>
            <Pressable accessibilityRole="button" style={[styles.dangerButton, { flex: 1 }]} disabled={pending} onPress={() => confirmEnd(activeCall.callId)}>
              <Text style={styles.dangerButtonText}>End call</Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Start a group call</Text>
          <View style={styles.row}>
            <Pressable
              accessibilityRole="button"
              disabled={pending || !groupId || !featureEnabled}
              onPress={() => void handleStartCall(CallType.AUDIO)}
              style={[styles.button, { flex: 1 }, (pending || !groupId || !featureEnabled) && styles.buttonDisabled]}
            >
              <Text style={styles.buttonText}>Audio call</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={pending || !groupId || !featureEnabled}
              onPress={() => void handleStartCall(CallType.VIDEO)}
              style={[styles.secondaryButton, { flex: 1 }, (pending || !groupId || !featureEnabled) && styles.buttonDisabled]}
            >
              <Text style={styles.secondaryButtonText}>Video call</Text>
            </Pressable>
          </View>
        </View>
      )}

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
