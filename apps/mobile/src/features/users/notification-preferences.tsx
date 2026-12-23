import { useEffect, useState } from 'react';
import { mobileColors } from '../mobile-styles';
import { StyleSheet, Switch, Text, View } from 'react-native';
import { Channel, type NotificationPreference } from '@circleup/generated/web/notifications/v1/notifications_pb';
import { notificationsClient } from '../auth/grpc';

const categories = ['safety', 'location', 'calls', 'events', 'expenses', 'media', 'groups', 'system'];
const channels = [[Channel.PUSH, 'Push'], [Channel.EMAIL, 'Email'], [Channel.SMS, 'SMS']] as const;

export function NotificationPreferences({ accessToken }: { accessToken: string }) {
  const [preferences, setPreferences] = useState<NotificationPreference[]>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    notificationsClient.getPreferences({}, { headers: { Authorization: `Bearer ${accessToken}` }, signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) setPreferences(result.preferences);
    }).catch(reason => { if (!controller.signal.aborted) setError(String(reason.message ?? reason)); });
    return () => controller.abort();
  }, [accessToken]);

  async function change(channel: Channel, category: string, enabled: boolean) {
    setPending(true); setError('');
    try {
      const { preference } = await notificationsClient.updatePreference({ channel, category, enabled }, { headers: { Authorization: `Bearer ${accessToken}` } });
      if (preference) setPreferences(previous => [...(previous ?? []).filter(item => item.channel !== channel || item.category !== category), preference]);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to update preferences.'); }
    finally { setPending(false); }
  }

  return <View style={styles.section}>
    <Text accessibilityRole="header" style={styles.heading}>Notifications</Text>
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    {!preferences && !error ? <Text>Loading preferences…</Text> : null}
    {preferences && categories.map(category => <View key={category} style={styles.category}>
      <Text style={styles.categoryTitle}>{category}</Text>
      {channels.map(([channel, label]) => {
        const preference = preferences.find(item => item.channel === channel && item.category === category);
        return <View key={channel} style={styles.row}><Text style={styles.label}>{label}{preference?.guardianLocked ? ' (locked)' : ''}</Text><Switch accessibilityLabel={`${category} ${label} notifications`} value={preference?.enabled ?? true} disabled={pending || preference?.guardianLocked} onValueChange={enabled => void change(channel, category, enabled)} /></View>;
      })}
    </View>)}
  </View>;
}

const styles = StyleSheet.create({
  section: { gap: 12, marginTop: 12 }, heading: { fontSize: 20, fontWeight: '700', color: mobileColors.ink },
  category: { borderTopWidth: 1, borderColor: mobileColors.border, paddingTop: 12 }, categoryTitle: { fontWeight: '600', textTransform: 'capitalize', color: mobileColors.ink },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48 }, label: { color: mobileColors.secondary }, error: { color: mobileColors.danger },
});
