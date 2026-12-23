'use client';
import { activitySectionForNotification, type ActivitySection } from '@circleup/circles';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ConnectError } from '@connectrpc/connect';
import {
  DevicePlatform,
  type NotificationItem,
} from '@circleup/generated/web/notifications/v1/notifications_pb';
import { notificationsClient } from '../auth/grpc';
import styles from '../features.module.css';

export type NotificationTargetView =
  | 'messages'
  | 'groups'
  | 'activity'
  | 'location'
  | 'calls'
  | 'notifications'
  | 'guardian'
  | 'safety'
  | 'account';

export function resolveNotificationRoute(item: Pick<NotificationItem, 'category' | 'templateKey'>): NotificationTargetView {
  const key = `${item.category} ${item.templateKey}`.toLowerCase();
  if (key.includes('call')) return 'calls';
  if (key.includes('location') || key.includes('pin')) return 'location';
  if (/expense|event|poll|media|photo/.test(key)) return 'activity';
  if (key.includes('group') || key.includes('invite')) return 'groups';
  if (key.includes('guardian') || key.includes('consent')) return 'guardian';
  if (key.includes('safety') || key.includes('report') || key.includes('block')) return 'safety';
  return 'notifications';
}

export function NotificationsPanel({
  onUnreadCountChange,
  onNavigate,
}: {
  onUnreadCountChange?: (count: number) => void;
  onNavigate?: (view: NotificationTargetView, groupId?: string, section?: ActivitySection) => void;
}) {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [deviceTokenInput, setDeviceTokenInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadInbox = useCallback(async () => {
    setLoading(true);
    try {
      const res = await notificationsClient.listNotifications({ page: { limit: 40 } });
      setItems(res.items);
      setUnreadCount(res.unreadCount);
      onUnreadCountChange?.(res.unreadCount);
      setError('');
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setLoading(false);
    }
  }, [onUnreadCountChange]);

  useEffect(() => {
    void loadInbox();
  }, [loadInbox]);

  async function handleMarkRead(notificationId: string) {
    if (pending) return;
    setPending(true);
    setError('');
    try {
      await notificationsClient.markNotificationRead({ notificationId });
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
    setNotice('');
    try {
      const res = await notificationsClient.markAllNotificationsRead({});
      setNotice(`Marked ${res.updatedCount} notifications as read.`);
      await loadInbox();
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setPending(false);
    }
  }

  async function handleRegisterPush(event: FormEvent) {
    event.preventDefault();
    if (!deviceTokenInput.trim() || pending) return;
    setPending(true);
    setError('');
    setNotice('');
    try {
      await notificationsClient.registerDeviceToken({
        token: deviceTokenInput.trim(),
        platform: DevicePlatform.WEB,
      });
      setDeviceTokenInput('');
      setNotice('Web push token registered.');
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className={styles.wrap}>
      <div className={styles.container}>
        <div className={styles.headerRow}>
          <div>
            <h1 className={styles.title}>Notifications</h1>
            <p className={styles.subtitle}>
              {unreadCount === 0 ? 'All caught up.' : `${unreadCount} unread`}
            </p>
          </div>
          <div className={styles.row}>
            <button
              type="button"
              className={styles.secondaryBtn}
              disabled={pending || unreadCount === 0}
              onClick={() => void handleMarkAllRead()}
            >
              Mark all read
            </button>
            <button
              type="button"
              className={styles.secondaryBtn}
              disabled={loading}
              onClick={() => void loadInbox()}
            >
              Refresh
            </button>
          </div>
        </div>

        {error && <p className={styles.error} role="alert">{error}</p>}
        {notice && <p className={styles.notice} role="status">{notice}</p>}

        <section className={styles.card}>
          <h2 className={styles.cardTitle}>Browser push registration</h2>
          <form className={styles.row} onSubmit={e => void handleRegisterPush(e)}>
            <input
              className={styles.input}
              style={{ flex: 1, minWidth: 220 }}
              value={deviceTokenInput}
              onChange={e => setDeviceTokenInput(e.target.value)}
              placeholder="Paste FCM web registration token"
              aria-label="FCM web token"
            />
            <button
              type="submit"
              className={styles.primaryBtn}
              disabled={pending || !deviceTokenInput.trim()}
            >
              Register device
            </button>
          </form>
        </section>

        <section className={styles.card}>
          <h2 className={styles.cardTitle}>Inbox</h2>
          {loading ? (
            <p className={styles.empty} role="status">Loading notifications…</p>
          ) : items.length === 0 ? (
            <p className={styles.empty}>No notifications yet.</p>
          ) : (
            <ul className={styles.list}>
              {items.map(item => {
                const target = resolveNotificationRoute(item);
                return (
                  <li
                    key={item.id}
                    className={`${styles.listItem} ${!item.read ? styles.listItemUnread : ''}`}
                  >
                    <div className={styles.meta}>
                      <strong>{item.title || item.templateKey}</strong>
                      <span>{item.body}</span>
                      <span>
                        {item.category || 'general'}
                        {item.createdAt
                          ? ` · ${new Date(Number(item.createdAt.seconds) * 1000).toLocaleString()}`
                          : ''}
                      </span>
                    </div>
                    <div className={styles.row}>
                      {onNavigate && target !== 'notifications' && (
                        <button
                          type="button"
                          className={styles.secondaryBtn}
                          onClick={() => {
                            let groupId: string | undefined;
                            try { const payload = JSON.parse(item.payloadJson); if (typeof payload?.groupId === 'string') groupId = payload.groupId; } catch { /* No group context. */ }
                            onNavigate(target, groupId, target === 'activity' ? activitySectionForNotification(item.category, item.templateKey) : undefined);
                          }}
                        >
                          Open {target}
                        </button>
                      )}
                      {!item.read && (
                        <button
                          type="button"
                          className={styles.secondaryBtn}
                          disabled={pending}
                          onClick={() => void handleMarkRead(item.id)}
                        >
                          Mark read
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
