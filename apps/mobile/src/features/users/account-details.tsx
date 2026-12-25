import Feather from '@expo/vector-icons/Feather';
import { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { identityClient } from '../auth/grpc';
import { NotificationPreferences } from './notification-preferences';
import { Safety } from './safety';
import { mobileColors } from '../mobile-styles';
import { DiscordAvatar } from '../../components/discord-ui';

type Account = Awaited<ReturnType<typeof identityClient.getMe>>;

export function AccountDetails({ accessToken }: { accessToken: string }) {
  const [account, setAccount] = useState<Account>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saveMessage, setSaveMessage] = useState('');
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [safetyOpen, setSafetyOpen] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setAccount(undefined);
    setError('');
    async function load() {
      try {
        const result = await identityClient.getMe({}, {
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: controller.signal,
        });
        if (!controller.signal.aborted) {
          setAccount(result);
          setName(result.displayName);
        }
      } catch (reason) {
        if (!controller.signal.aborted) {
          setError(reason instanceof Error ? reason.message : 'Unable to load account details.');
        }
      }
    }
    void load();
    return () => controller.abort();
  }, [accessToken, attempt]);

  async function save() {
    setSaving(true);
    setSaveError('');
    setSaveMessage('');
    try {
      const result = await identityClient.updateProfile(
        { displayName: name.trim() },
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );
      setAccount(previous => previous && { ...previous, displayName: result.displayName });
      setName(result.displayName);
      setSaveMessage('Profile updated.');
    } catch (reason) {
      setSaveError(reason instanceof Error ? reason.message : 'Unable to save profile.');
    } finally {
      setSaving(false);
    }
  }

  async function clearAvatar() {
    setSaving(true);
    setSaveError('');
    setSaveMessage('');
    try {
      const result = await identityClient.updateProfile(
        { clearAvatar: true },
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );
      setAccount(previous => previous && { ...previous, avatarKey: result.avatarKey });
      setSaveMessage('Profile avatar removed.');
    } catch (reason) {
      setSaveError(reason instanceof Error ? reason.message : 'Unable to remove avatar.');
    } finally {
      setSaving(false);
    }
  }

  if (error) {
    return (
      <View style={styles.card}>
        <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
        <Pressable accessibilityRole="button" onPress={() => setAttempt(previous => previous + 1)} style={styles.button}>
          <Text style={styles.buttonText}>Try again</Text>
        </Pressable>
      </View>
    );
  }
  if (!account) {
    return <Text accessibilityLiveRegion="polite" style={styles.muted}>Loading account details…</Text>;
  }

  const unchanged = !name.trim() || name.trim() === account.displayName;

  return (
    <View style={styles.container}>
      {/* Discord-style Profile Hero Card */}
      <View style={styles.heroCard}>
        <View style={styles.heroBanner} />
        <View style={styles.heroBody}>
          <View style={styles.heroAvatarWrap}>
            <DiscordAvatar
              name={account.displayName || 'CircleUp'}
              size={72}
              online
              dotBorderColor={mobileColors.surface}
            />
          </View>
          <Text accessibilityRole="header" style={styles.name}>
            {account.displayName || 'Your account'}
          </Text>
          <Text style={styles.email}>{account.email}</Text>
          <View style={styles.statusChip}>
            <View style={styles.statusDot} />
            <Text style={styles.statusChipText}>{account.accountStatus}</Text>
          </View>
        </View>
      </View>

      {/* Edit Profile Card */}
      <View style={styles.card}>
        <Text style={styles.sectionLabel}>EDIT PROFILE</Text>
        <Text style={styles.fieldLabel}>Display name</Text>
        <TextInput
          accessibilityLabel="Display name"
          style={styles.input}
          value={name}
          onChangeText={setName}
          placeholder="Your display name"
          placeholderTextColor={mobileColors.secondary}
          maxLength={80}
        />
        {saveError ? <Text accessibilityRole="alert" style={styles.error}>{saveError}</Text> : null}
        {saveMessage ? <Text accessibilityLiveRegion="polite" style={styles.success}>{saveMessage}</Text> : null}
        <Pressable
          accessibilityRole="button"
          disabled={saving || unchanged}
          onPress={save}
          style={[styles.button, (saving || unchanged) && { opacity: 0.45 }]}
        >
          <Text style={styles.buttonText}>{saving ? 'Saving…' : 'Save changes'}</Text>
        </Pressable>
        {account.avatarKey ? (
          <Pressable
            accessibilityRole="button"
            disabled={saving}
            onPress={() =>
              Alert.alert('Remove profile avatar?', 'The avatar will be cleared from your profile.', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Remove', style: 'destructive', onPress: () => void clearAvatar() },
              ])
            }
            style={styles.secondaryRow}
          >
            <Feather name="trash-2" size={16} color={mobileColors.danger} />
            <Text style={[styles.secondaryRowText, { color: mobileColors.danger }]}>
              Remove profile avatar
            </Text>
          </Pressable>
        ) : null}
      </View>

      {/* Account Info Card */}
      <View style={styles.card}>
        <Text style={styles.sectionLabel}>ACCOUNT ID</Text>
        <View style={styles.idBox}>
          <Text selectable style={styles.idText}>{account.userId}</Text>
        </View>
      </View>

      {/* Settings Toggles Card */}
      <View style={styles.menuCard}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: preferencesOpen }}
          onPress={() => setPreferencesOpen(value => !value)}
          style={styles.menuRow}
        >
          <Feather name="bell" size={18} color={mobileColors.body} />
          <Text style={styles.menuLabel}>
            {preferencesOpen ? 'Hide notification settings' : 'Notification settings'}
          </Text>
          <Feather
            name={preferencesOpen ? 'chevron-up' : 'chevron-right'}
            size={18}
            color={mobileColors.secondary}
          />
        </Pressable>
        {preferencesOpen ? (
          <View style={styles.expanded}>
            <NotificationPreferences accessToken={accessToken} />
          </View>
        ) : null}

        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: safetyOpen }}
          onPress={() => setSafetyOpen(value => !value)}
          style={[styles.menuRow, styles.menuRowBorder]}
        >
          <Feather name="shield" size={18} color={mobileColors.body} />
          <Text style={styles.menuLabel}>
            {safetyOpen ? 'Hide safety settings' : 'Safety and privacy'}
          </Text>
          <Feather
            name={safetyOpen ? 'chevron-up' : 'chevron-right'}
            size={18}
            color={mobileColors.secondary}
          />
        </Pressable>
        {safetyOpen ? (
          <View style={styles.expanded}>
            <Safety accessToken={accessToken} />
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 12 },
  heroCard: {
    backgroundColor: mobileColors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: mobileColors.divider,
    overflow: 'hidden',
  },
  heroBanner: {
    height: 68,
    backgroundColor: mobileColors.primary,
  },
  heroBody: {
    paddingHorizontal: 16,
    paddingBottom: 16,
    gap: 4,
  },
  heroAvatarWrap: {
    marginTop: -36,
    marginBottom: 6,
    alignSelf: 'flex-start',
    padding: 4,
    borderRadius: 40,
    backgroundColor: mobileColors.surface,
  },
  name: { color: mobileColors.ink, fontSize: 22, fontWeight: '700' },
  email: { color: mobileColors.secondary, fontSize: 13 },
  statusChip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    marginTop: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: mobileColors.dock,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: mobileColors.live,
  },
  statusChipText: {
    color: mobileColors.body,
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'capitalize',
  },
  card: {
    gap: 10,
    padding: 14,
    backgroundColor: mobileColors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: mobileColors.divider,
  },
  sectionLabel: {
    color: mobileColors.secondary,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.7,
  },
  fieldLabel: { color: mobileColors.body, fontSize: 13, fontWeight: '600' },
  muted: { color: mobileColors.secondary, fontSize: 14 },
  error: { color: mobileColors.danger, fontSize: 13 },
  success: { color: '#5FD18B', fontSize: 13, fontWeight: '600' },
  input: {
    borderWidth: 1,
    borderColor: mobileColors.divider,
    backgroundColor: mobileColors.input,
    borderRadius: 10,
    minHeight: 48,
    paddingHorizontal: 14,
    color: mobileColors.ink,
    fontSize: 15,
  },
  button: {
    backgroundColor: mobileColors.primary,
    borderRadius: 10,
    minHeight: 46,
    justifyContent: 'center',
    alignItems: 'center',
  },
  buttonText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
  secondaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
  },
  secondaryRowText: { fontSize: 13, fontWeight: '600' },
  idBox: {
    backgroundColor: mobileColors.rail,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  idText: { color: mobileColors.body, fontSize: 12, fontFamily: 'monospace' },
  menuCard: {
    backgroundColor: mobileColors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: mobileColors.divider,
    overflow: 'hidden',
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    minHeight: 52,
  },
  menuRowBorder: {
    borderTopWidth: 1,
    borderColor: mobileColors.divider,
  },
  menuLabel: { flex: 1, color: mobileColors.ink, fontSize: 15, fontWeight: '600' },
  expanded: {
    paddingHorizontal: 14,
    paddingBottom: 14,
    borderTopWidth: 1,
    borderColor: mobileColors.divider,
  },
});
