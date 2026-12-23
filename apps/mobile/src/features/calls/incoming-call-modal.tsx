import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { CallType } from '@circleup/generated/web/calls/v1/calls_pb';
import type { MobileIncomingCall } from './calls-screen';
import { mobileColors } from '../mobile-styles';

export function parseIncomingCallPushPayload(data: Record<string, unknown>): MobileIncomingCall | undefined {
  const callId = typeof data.callId === 'string' ? data.callId : undefined;
  const groupId = typeof data.groupId === 'string' ? data.groupId : undefined;
  if (!callId || !groupId) return undefined;
  return {
    callId,
    groupId,
    groupName: typeof data.groupName === 'string' ? data.groupName : undefined,
    callerLabel: typeof data.callerName === 'string' ? data.callerName : 'Group member',
    type: data.callType === 'VIDEO' ? CallType.VIDEO : CallType.AUDIO,
  };
}

export function IncomingCallModal({
  call,
  onAccept,
  onDecline,
}: {
  call?: MobileIncomingCall;
  onAccept: (call: MobileIncomingCall) => void;
  onDecline: (call: MobileIncomingCall) => void;
}) {
  if (!call) return null;
  const kind = call.type === CallType.VIDEO ? 'Video' : 'Audio';

  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => onDecline(call)}>
      <View style={modalStyles.backdrop}>
        <View style={modalStyles.sheet} accessibilityViewIsModal>
          <Text style={modalStyles.eyebrow}>Incoming {kind.toLowerCase()} call</Text>
          <Text style={modalStyles.caller}>{call.callerLabel}</Text>
          <Text style={modalStyles.group}>{call.groupName || 'CircleUp group'}</Text>
          <View style={modalStyles.actions}>
            <Pressable
              accessibilityRole="button"
              style={[modalStyles.actionBtn, modalStyles.decline]}
              onPress={() => onDecline(call)}
            >
              <Text style={modalStyles.declineText}>Decline</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              style={[modalStyles.actionBtn, modalStyles.accept]}
              onPress={() => onAccept(call)}
            >
              <Text style={modalStyles.acceptText}>Accept</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const modalStyles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(23, 43, 34, 0.72)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  sheet: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: mobileColors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: mobileColors.border,
    padding: 24,
    gap: 10,
    alignItems: 'center',
  },
  eyebrow: {
    color: mobileColors.primary,
    fontSize: 13,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  caller: { color: mobileColors.ink, fontSize: 24, fontWeight: '700' },
  group: { color: mobileColors.secondary, fontSize: 15, marginBottom: 12 },
  actions: { flexDirection: 'row', gap: 12, width: '100%' },
  actionBtn: {
    flex: 1,
    minHeight: 50,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  accept: { backgroundColor: mobileColors.primary },
  acceptText: { color: '#ffffff', fontSize: 15, fontWeight: '700' },
  decline: {
    borderWidth: 1,
    borderColor: mobileColors.danger,
    backgroundColor: mobileColors.surface,
  },
  declineText: { color: mobileColors.danger, fontSize: 15, fontWeight: '700' },
});
