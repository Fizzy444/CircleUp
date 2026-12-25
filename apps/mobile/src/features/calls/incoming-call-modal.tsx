import Feather from '@expo/vector-icons/Feather';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { CallType } from '@circleup/generated/web/calls/v1/calls_pb';
import type { MobileIncomingCall } from './calls-screen';
import { mobileColors } from '../mobile-styles';
import { DiscordAvatar } from '../../components/discord-ui';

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
  const isVideo = call.type === CallType.VIDEO;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => onDecline(call)}>
      <View style={modalStyles.backdrop}>
        <View style={modalStyles.sheet} accessibilityViewIsModal>
          <View style={modalStyles.avatarRing}>
            <DiscordAvatar
              name={call.groupName || call.callerLabel}
              size={76}
              online
              dotBorderColor={mobileColors.surface}
            />
          </View>
          <Text style={modalStyles.eyebrow}>
            Incoming {isVideo ? 'video' : 'voice'} call
          </Text>
          <Text style={modalStyles.caller}>{call.callerLabel}</Text>
          <Text style={modalStyles.group}>{call.groupName || 'CircleUp circle'}</Text>
          <View style={modalStyles.actions}>
            <View style={modalStyles.actionCol}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Decline"
                style={({ pressed }) => [
                  modalStyles.roundBtn,
                  modalStyles.decline,
                  pressed && { opacity: 0.8 },
                ]}
                onPress={() => onDecline(call)}
              >
                <Feather name="phone-off" size={24} color="#FFFFFF" />
              </Pressable>
              <Text style={modalStyles.actionLabel}>Decline</Text>
            </View>
            <View style={modalStyles.actionCol}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Accept"
                style={({ pressed }) => [
                  modalStyles.roundBtn,
                  modalStyles.accept,
                  pressed && { opacity: 0.8 },
                ]}
                onPress={() => onAccept(call)}
              >
                <Feather name={isVideo ? 'video' : 'phone'} size={24} color="#FFFFFF" />
              </Pressable>
              <Text style={modalStyles.actionLabel}>Join</Text>
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const modalStyles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  sheet: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: mobileColors.rail,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: mobileColors.divider,
    paddingVertical: 28,
    paddingHorizontal: 24,
    gap: 8,
    alignItems: 'center',
  },
  avatarRing: {
    padding: 6,
    borderRadius: 46,
    borderWidth: 2,
    borderColor: 'rgba(35, 165, 90, 0.45)',
    marginBottom: 6,
  },
  eyebrow: {
    color: mobileColors.live,
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  caller: { color: mobileColors.ink, fontSize: 24, fontWeight: '700' },
  group: { color: mobileColors.secondary, fontSize: 14, marginBottom: 18 },
  actions: { flexDirection: 'row', gap: 40, justifyContent: 'center' },
  actionCol: { alignItems: 'center', gap: 8 },
  roundBtn: {
    width: 62,
    height: 62,
    borderRadius: 31,
    justifyContent: 'center',
    alignItems: 'center',
  },
  accept: { backgroundColor: mobileColors.live },
  decline: { backgroundColor: mobileColors.dangerSolid },
  actionLabel: { color: mobileColors.body, fontSize: 13, fontWeight: '600' },
});
