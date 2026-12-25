import { useCallback, useEffect, useState } from 'react';
import { activitySectionForNotification, type ActivitySection } from '@circleup/circles';
import { Platform, Pressable, Text, TextInput, View } from 'react-native';
import { ConnectError } from '@connectrpc/connect';
import {
  DevicePlatform,
  type NotificationItem,
} from '@circleup/generated/web/notifications/v1/notifications_pb';
import { notificationsClient } from '../auth/grpc';
import { mobileColors, sharedStyles as styles } from '../mobile-styles';

export type MobileTab = 'groups' | 'activity' | 'location' | 'calls' | 'notifications' | 'guardian' | 'account';

export function resolveNotificationRoute(
  item: Pick<NotificationItem, 'category' | 'templateKey'>,
): MobileTab {
  const key = `${item.category} ${item.templateKey}`.toLowerCase();
  if (key.includes('call')) return 'calls';
  if (key.includes('location') || key.includes('pin')) return 'location';
  if (/expense|event|poll|media|photo/.test(key)) return 'activity';
  if (key.includes('group') || key.includes('invite')) return 'groups';
  if (key.includes('guardian') || key.includes('consent')) return 'guardian';
  return 'notifications';
}

export function NotificationsScreen({
  accessToken,
  onUnreadCountChange,
  onNavigate,
}: {
  accessToken: string;
  onUnreadCountChange?: (count: number) => void;
  onNavigate?: (tab: MobileTab, groupId?: string, section?: ActivitySection) => void;
}) {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [tokenInput, setTokenInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const authHeaders = { Authorization: `Bearer ${accessToken}` };

  const loadInbox = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await notificationsClient.listNotifications(
        { page: { limit: 40 } },
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );
      setItems(res.items);
      setUnreadCount(res.unreadCount);
      onUnreadCountChange?.(res.unreadCount);
      setError('');
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [accessToken, onUnreadCountChange]);

  useEffect(() => {
    void loadInbox();
    const timer = setInterval(() => void loadInbox(true), 15_000);
    return () => clearInterval(timer);
  }, [loadInbox]);

  async function handleMarkRead(notificationId: string) {
    if (pending) return;
    setPending(true);
    setError('');
    try {
      await notificationsClient.markNotificationRead({ notificationId }, { headers: authHeaders });
      await loadInbox();
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setPending(false);
    }
  }

  async function handleMarkAllRead() {
    if (pending) return;
    setPending(true);
    setError('');
    try {
      const res = await notificationsClient.markAllNotificationsRead({}, { headers: authHeaders });
      setNotice(`Marked ${res.updatedCount} notifications as read.`);
      await loadInbox();
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setPending(false);
    }
  }

  async function handleRegisterToken() {
    if (!tokenInput.trim() || pending) return;
    setPending(true);
    setError('');
    setNotice('');
    try {
      const platform = Platform.OS === 'ios' ? DevicePlatform.IOS : DevicePlatform.ANDROID;
      await notificationsClient.registerDeviceToken(
        { token: tokenInput.trim(), platform },
        { headers: authHeaders },
      );
      setTokenInput('');
      setNotice('Device push token registered.');
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setPending(false);
    }
  }

  return (
    <View style={styles.scroll}>
      <View style={styles.headerRow}>
        <View>
          <Text accessibilityRole="header" style={styles.title}>Notifications</Text>
          <Text style={styles.subtitle}>{unreadCount === 0 ? 'All caught up.' : `${unreadCount} unread`}</Text>
        </View>
        <View style={styles.row}>
          <Pressable
            accessibilityRole="button"
            disabled={pending || unreadCount === 0}
            style={[styles.secondaryButton, (pending || unreadCount === 0) && styles.buttonDisabled]}
            onPress={() => void handleMarkAllRead()}
          >
            <Text style={styles.secondaryButtonText}>Read all</Text>
          </Pressable>
        </View>
      </View>

      {error ? <View style={styles.errorBox}><Text accessibilityRole="alert" style={styles.errorText}>{error}</Text></View> : null}
      {notice ? <View style={styles.noticeBox}><Text style={styles.noticeText}>{notice}</Text></View> : null}

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Push device registration</Text>
        <TextInput
          accessibilityLabel="FCM device token"
          style={styles.input}
          value={tokenInput}
          onChangeText={setTokenInput}
          autoCapitalize="none"
          placeholder="Paste FCM token"
          placeholderTextColor={mobileColors.secondary}
        />
        <Pressable
          accessibilityRole="button"
          disabled={pending || !tokenInput.trim()}
          style={[styles.button, (pending || !tokenInput.trim()) && styles.buttonDisabled]}
          onPress={() => void handleRegisterToken()}
        >
          <Text style={styles.buttonText}>Register device</Text>
        </Pressable>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Inbox</Text>
        {loading ? (
          <Text style={styles.empty}>Loading notifications…</Text>
        ) : items.length === 0 ? (
          <Text style={styles.empty}>No notifications yet.</Text>
        ) : (
          items.map(item => {
            const target = resolveNotificationRoute(item);
            return (
              <View key={item.id} style={[styles.listItem, !item.read && styles.listItemUnread]}>
                <Text style={styles.itemTitle}>{item.title || item.templateKey}</Text>
                <Text style={styles.value}>{item.body}</Text>
                <Text style={styles.itemMeta}>
                  {item.category || 'general'}
                  {item.createdAt
                    ? ` · ${new Date(Number(item.createdAt.seconds) * 1000).toLocaleString()}`
                    : ''}
                </Text>
                <View style={styles.row}>
                  {onNavigate && target !== 'notifications' ? (
                    <Pressable accessibilityRole="button" style={styles.secondaryButton} onPress={() => {
                      let groupId: string | undefined;
                      try { const payload = JSON.parse(item.payloadJson); if (typeof payload?.groupId === 'string') groupId = payload.groupId; } catch { /* No group context. */ }
                      onNavigate(target, groupId, target === 'activity' ? activitySectionForNotification(item.category, item.templateKey) : undefined);
                    }}>
                      <Text style={styles.secondaryButtonText}>Open {target}</Text>
                    </Pressable>
                  ) : null}
                  {!item.read ? (
                    <Pressable accessibilityRole="button" style={styles.secondaryButton} onPress={() => void handleMarkRead(item.id)}>
                      <Text style={styles.secondaryButtonText}>Mark read</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            );
          })
        )}
      </View>
    </View>
  );
}
