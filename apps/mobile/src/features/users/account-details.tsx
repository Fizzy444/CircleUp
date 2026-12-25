import { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { identityClient } from '../auth/grpc';
import { NotificationPreferences } from './notification-preferences';
import { Safety } from './safety';
import { mobileColors } from '../mobile-styles';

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
          headers: { Authorization: `Bearer ${accessToken}` }, signal: controller.signal,
        });
        if (!controller.signal.aborted) { setAccount(result); setName(result.displayName); }
      } catch (reason) {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Unable to load account details.');
      }
    }
    void load();
    return () => controller.abort();
  }, [accessToken, attempt]);

  async function save() {
    setSaving(true); setSaveError(''); setSaveMessage('');
    try {
      const result = await identityClient.updateProfile({ displayName: name.trim() }, { headers: { Authorization: `Bearer ${accessToken}` } });
      setAccount(previous => previous && { ...previous, displayName: result.displayName });
      setName(result.displayName);
      setSaveMessage('Profile updated.');
    } catch (reason) { setSaveError(reason instanceof Error ? reason.message : 'Unable to save profile.'); }
    finally { setSaving(false); }
  }

  async function clearAvatar() {
    setSaving(true); setSaveError(''); setSaveMessage('');
    try {
      const result = await identityClient.updateProfile({ clearAvatar: true }, { headers: { Authorization: `Bearer ${accessToken}` } });
      setAccount(previous => previous && { ...previous, avatarKey: result.avatarKey });
      setSaveMessage('Profile avatar removed.');
    } catch (reason) { setSaveError(reason instanceof Error ? reason.message : 'Unable to remove avatar.'); }
    finally { setSaving(false); }
  }

  if (error) return <View style={styles.details}>
    <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
    <Pressable accessibilityRole="button" onPress={() => setAttempt(previous => previous + 1)} style={styles.button}><Text style={styles.buttonText}>Try again</Text></Pressable>
  </View>;
  if (!account) return <Text accessibilityLiveRegion="polite" style={styles.label}>Loading account details…</Text>;

  return <View style={styles.details}>
    <View style={styles.avatar}><Text style={styles.avatarText}>{(account.displayName || 'C').charAt(0).toUpperCase()}</Text></View>
    <Text accessibilityRole="header" style={styles.name}>{account.displayName || 'Your account'}</Text>
    <Text style={styles.label}>{account.email}</Text>
    <Text style={styles.label}>Display name</Text>
    <TextInput accessibilityLabel="Display name" style={styles.input} value={name} onChangeText={setName} maxLength={80} />
    {saveError ? <Text accessibilityRole="alert" style={styles.error}>{saveError}</Text> : null}
    {saveMessage ? <Text accessibilityLiveRegion="polite" style={styles.label}>{saveMessage}</Text> : null}
    <Pressable accessibilityRole="button" disabled={saving || !name.trim() || name.trim() === account.displayName} onPress={save} style={[styles.button, (saving || !name.trim() || name.trim() === account.displayName) && { opacity: .5 }]}><Text style={styles.buttonText}>{saving ? 'Saving…' : 'Save changes'}</Text></Pressable>
    {account.avatarKey && <Pressable accessibilityRole="button" disabled={saving} onPress={() => Alert.alert('Remove profile avatar?', 'The avatar will be cleared from your profile.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: () => void clearAvatar() }])} style={styles.preferencesButton}><Text style={styles.preferencesLabel}>Remove profile avatar</Text></Pressable>}
    <View><Text style={styles.label}>Account status</Text><Text style={styles.value}>{account.accountStatus}</Text></View>
    <View><Text style={styles.label}>Account ID</Text><Text selectable style={styles.value}>{account.userId}</Text></View>
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: preferencesOpen }} onPress={() => setPreferencesOpen(value => !value)} style={styles.preferencesButton}><Text style={styles.preferencesLabel}>{preferencesOpen ? 'Hide notification settings' : 'Notification settings'}</Text></Pressable>
    {preferencesOpen && <NotificationPreferences accessToken={accessToken} />}
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: safetyOpen }} onPress={() => setSafetyOpen(value => !value)} style={styles.preferencesButton}><Text style={styles.preferencesLabel}>{safetyOpen ? 'Hide safety settings' : 'Safety and privacy'}</Text></Pressable>
    {safetyOpen && <Safety accessToken={accessToken} />}
  </View>;
}

const styles = StyleSheet.create({
  details: { gap: 16, padding: 16, backgroundColor: mobileColors.surface, borderRadius: 12 },
  avatar: { width: 60, height: 60, borderRadius: 30, backgroundColor: mobileColors.primary, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#fff', fontSize: 24, fontWeight: '700' },
  name: { color: mobileColors.ink, fontSize: 22, fontWeight: '700' },
  label: { color: mobileColors.secondary, fontSize: 14 },
  value: { color: mobileColors.ink, fontSize: 16, marginTop: 4 },
  error: { color: mobileColors.danger },
  input: { borderWidth: 1, borderColor: mobileColors.inputBorder, backgroundColor: mobileColors.rail, borderRadius: 8, minHeight: 48, padding: 12, color: mobileColors.ink },
  button: { backgroundColor: mobileColors.primary, borderRadius: 8, minHeight: 48, justifyContent: 'center', alignItems: 'center' },
  buttonText: { color: '#fff', fontWeight: '700' },
  preferencesButton: { minHeight: 48, justifyContent: 'center', borderTopWidth: 1, borderColor: mobileColors.border },
  preferencesLabel: { color: mobileColors.link, fontWeight: '600' },
});
