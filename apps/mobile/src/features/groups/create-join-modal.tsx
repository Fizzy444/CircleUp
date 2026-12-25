import Feather from '@expo/vector-icons/Feather';
import { useState } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { ConnectError } from '@connectrpc/connect';
import { groupsClient } from '../auth/grpc';
import { useKeyboardOffset } from '../../components/discord-ui';
import { mobileColors } from '../mobile-styles';

type Mode = 'choose' | 'create' | 'join';

export function CreateJoinGroupModal({
  visible,
  accessToken,
  onClose,
  onSuccess,
}: {
  visible: boolean;
  accessToken: string;
  onClose: () => void;
  onSuccess: (groupId: string, groupName: string) => void | Promise<void>;
}) {
  const [mode, setMode] = useState<Mode>('choose');
  const [groupName, setGroupName] = useState('');
  const [inviteToken, setInviteToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const keyboardOffset = useKeyboardOffset(20);

  function resetAndClose() {
    setMode('choose');
    setGroupName('');
    setInviteToken('');
    setError('');
    setBusy(false);
    onClose();
  }

  async function handleCreate() {
    const name = groupName.trim();
    if (!name || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await groupsClient.createGroup(
        { name },
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );
      setMode('choose');
      setGroupName('');
      await onSuccess(res.groupId, name);
      onClose();
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage || 'Unable to create group.');
    } finally {
      setBusy(false);
    }
  }

  async function handleJoin() {
    const token = inviteToken.trim();
    if (!token || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await groupsClient.acceptInvitation(
        { token },
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );
      setMode('choose');
      setInviteToken('');
      await onSuccess(res.groupId, '');
      onClose();
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage || 'Invalid or expired invite token.');
    } finally {
      setBusy(false);
    }
  }

  if (!visible) return null;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={resetAndClose}>
      <Pressable style={[s.backdrop, { paddingBottom: keyboardOffset }]} onPress={resetAndClose}>
        <Pressable style={s.sheet} onPress={() => undefined} accessibilityViewIsModal>
          <View style={s.handle} />

          <View style={s.header}>
            {mode !== 'choose' ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Back"
                onPress={() => {
                  setMode('choose');
                  setError('');
                }}
                style={s.iconBtn}
              >
                <Feather name="arrow-left" size={20} color={mobileColors.body} />
              </Pressable>
            ) : null}
            <Text style={s.title}>
              {mode === 'choose'
                ? 'Add a Group'
                : mode === 'create'
                  ? 'Create a Group'
                  : 'Join a Group'}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              onPress={resetAndClose}
              style={s.iconBtn}
            >
              <Feather name="x" size={20} color={mobileColors.body} />
            </Pressable>
          </View>

          {error ? (
            <View style={s.errorBox}>
              <Text accessibilityRole="alert" style={s.errorText}>
                {error}
              </Text>
            </View>
          ) : null}

          {mode === 'choose' ? (
            <View style={s.options}>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setError('');
                  setMode('create');
                }}
                style={({ pressed }) => [s.optionCard, pressed && s.optionPressed]}
              >
                <View style={[s.optionIcon, { backgroundColor: mobileColors.primary }]}>
                  <Feather name="plus-circle" size={22} color="#FFFFFF" />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.optionTitle}>Create a Group</Text>
                  <Text style={s.optionSub}>
                    Start a new circle for your friends or family
                  </Text>
                </View>
                <Feather name="chevron-right" size={18} color={mobileColors.secondary} />
              </Pressable>

              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setError('');
                  setMode('join');
                }}
                style={({ pressed }) => [s.optionCard, pressed && s.optionPressed]}
              >
                <View style={[s.optionIcon, { backgroundColor: mobileColors.live }]}>
                  <Feather name="log-in" size={22} color="#FFFFFF" />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.optionTitle}>Join a Group</Text>
                  <Text style={s.optionSub}>
                    Enter an invite token from a friend
                  </Text>
                </View>
                <Feather name="chevron-right" size={18} color={mobileColors.secondary} />
              </Pressable>
            </View>
          ) : mode === 'create' ? (
            <View style={s.form}>
              <Text style={s.label}>GROUP NAME</Text>
              <TextInput
                accessibilityLabel="Group name"
                style={s.input}
                placeholder="Weekend trip"
                placeholderTextColor={mobileColors.secondary}
                maxLength={80}
                value={groupName}
                onChangeText={setGroupName}
                autoFocus
              />
              <Pressable
                accessibilityRole="button"
                disabled={busy || !groupName.trim()}
                onPress={() => void handleCreate()}
                style={[
                  s.primaryBtn,
                  (busy || !groupName.trim()) && { opacity: 0.45 },
                ]}
              >
                <Text style={s.primaryBtnText}>
                  {busy ? 'Creating…' : 'Create Group'}
                </Text>
              </Pressable>
            </View>
          ) : (
            <View style={s.form}>
              <Text style={s.label}>INVITE TOKEN</Text>
              <TextInput
                accessibilityLabel="Invite token"
                style={s.input}
                placeholder="Paste invite token"
                placeholderTextColor={mobileColors.secondary}
                autoCapitalize="none"
                autoCorrect={false}
                value={inviteToken}
                onChangeText={setInviteToken}
                autoFocus
              />
              <Pressable
                accessibilityRole="button"
                disabled={busy || !inviteToken.trim()}
                onPress={() => void handleJoin()}
                style={[
                  s.joinBtn,
                  (busy || !inviteToken.trim()) && { opacity: 0.45 },
                ]}
              >
                <Text style={s.primaryBtnText}>
                  {busy ? 'Joining…' : 'Join Group'}
                </Text>
              </Pressable>
            </View>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
  },
  sheet: {
    backgroundColor: mobileColors.surface,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 28,
    gap: 14,
    borderTopWidth: 1,
    borderColor: mobileColors.divider,
  },
  handle: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: mobileColors.inputBorder,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  title: { flex: 1, color: mobileColors.ink, fontSize: 20, fontWeight: '700' },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: mobileColors.dock,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorBox: {
    padding: 10,
    borderRadius: 10,
    backgroundColor: mobileColors.dangerSurface,
    borderWidth: 1,
    borderColor: 'rgba(218, 55, 60, 0.5)',
  },
  errorText: { color: mobileColors.danger, fontSize: 13 },
  options: { gap: 10 },
  optionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 14,
    borderRadius: 14,
    backgroundColor: mobileColors.dock,
    borderWidth: 1,
    borderColor: mobileColors.divider,
  },
  optionPressed: { backgroundColor: mobileColors.hover },
  optionIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionTitle: { color: mobileColors.ink, fontSize: 16, fontWeight: '700' },
  optionSub: { color: mobileColors.secondary, fontSize: 13, marginTop: 2 },
  form: { gap: 10 },
  label: {
    color: mobileColors.body,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.7,
  },
  input: {
    minHeight: 48,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: mobileColors.divider,
    backgroundColor: mobileColors.input,
    color: mobileColors.ink,
    fontSize: 15,
    paddingHorizontal: 14,
  },
  primaryBtn: {
    minHeight: 48,
    borderRadius: 10,
    backgroundColor: mobileColors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  joinBtn: {
    minHeight: 48,
    borderRadius: 10,
    backgroundColor: mobileColors.live,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
});
