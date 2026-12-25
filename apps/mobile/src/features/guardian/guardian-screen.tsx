import { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, Switch, Text, TextInput, View } from 'react-native';
import { ConnectError } from '@connectrpc/connect';
import {
  ConsentScope,
  GuardianLinkStatus,
  type ConsentRecord,
  type GuardianLink,
} from '@circleup/generated/web/guardian/v1/guardian_pb';
import { guardianClient } from '../auth/grpc';
import { mobileColors, sharedStyles as styles } from '../mobile-styles';

const CONSENT_SCOPES: { scope: ConsentScope; label: string }[] = [
  { scope: ConsentScope.ACCOUNT, label: 'Account' },
  { scope: ConsentScope.GROUPS, label: 'Groups' },
  { scope: ConsentScope.LOCATION, label: 'Location' },
  { scope: ConsentScope.CALLS, label: 'Calls' },
  { scope: ConsentScope.MEDIA, label: 'Media' },
  { scope: ConsentScope.NOTIFICATIONS, label: 'Notifications' },
];

const POLICY_VERSION = '2026-12';

function statusLabel(status: GuardianLinkStatus): string {
  switch (status) {
    case GuardianLinkStatus.PENDING:
      return 'Pending';
    case GuardianLinkStatus.ACTIVE:
      return 'Active';
    case GuardianLinkStatus.DECLINED:
      return 'Declined';
    case GuardianLinkStatus.REVOKED:
      return 'Revoked';
    default:
      return 'Unknown';
  }
}

export function GuardianScreen({ accessToken }: { accessToken: string }) {
  const [asGuardian, setAsGuardian] = useState<GuardianLink[]>([]);
  const [asWard, setAsWard] = useState<GuardianLink[]>([]);
  const [consentsByLink, setConsentsByLink] = useState<Record<string, ConsentRecord[]>>({});
  const [identifier, setIdentifier] = useState('');
  const [relationship, setRelationship] = useState('parent');
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const authHeaders = { Authorization: `Bearer ${accessToken}` };

  const loadLinks = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const headers = { Authorization: `Bearer ${accessToken}` };
      const res = await guardianClient.listGuardianLinks({}, { headers });
      setAsGuardian(res.asGuardian);
      setAsWard(res.asWard);
      setError('');

      const active = [...res.asGuardian, ...res.asWard].filter(
        l => l.status === GuardianLinkStatus.ACTIVE,
      );
      const entries = await Promise.all(
        active.map(async link => {
          try {
            const c = await guardianClient.listConsentRecords({ linkId: link.linkId }, { headers });
            return [link.linkId, [...c.consents]] as const;
          } catch {
            return [link.linkId, [] as ConsentRecord[]] as const;
          }
        }),
      );
      const next: Record<string, ConsentRecord[]> = {};
      for (const [id, records] of entries) {
        next[id] = [...records];
      }
      setConsentsByLink(next);
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    void loadLinks();
    const timer = setInterval(() => void loadLinks(true), 15_000);
    return () => clearInterval(timer);
  }, [loadLinks]);

  async function handleRequest() {
    const value = identifier.trim();
    if (!value || pending) return;
    setPending(true);
    setError('');
    setNotice('');
    try {
      const isEmail = value.includes('@');
      await guardianClient.requestGuardianLink(
        {
          guardianEmail: isEmail ? value : undefined,
          guardianUserId: isEmail ? undefined : value,
          relationship: relationship.trim() || 'guardian',
        },
        { headers: authHeaders },
      );
      setIdentifier('');
      setNotice('Guardian link request sent.');
      await loadLinks();
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setPending(false);
    }
  }

  async function handleRespond(linkId: string, accept: boolean) {
    if (pending) return;
    setPending(true);
    setError('');
    try {
      await guardianClient.respondGuardianLink({ linkId, accept }, { headers: authHeaders });
      setNotice(accept ? 'Link accepted.' : 'Link declined.');
      await loadLinks();
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setPending(false);
    }
  }

  function confirmRevoke(linkId: string) {
    Alert.alert('Revoke guardian link?', 'This stops supervision access immediately.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Revoke',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            setPending(true);
            setError('');
            try {
              await guardianClient.revokeGuardianLink({ linkId }, { headers: authHeaders });
              setNotice('Guardian link revoked.');
              await loadLinks();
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

  async function handleToggleConsent(linkId: string, scope: ConsentScope, granted: boolean) {
    if (pending) return;
    setPending(true);
    setError('');
    try {
      await guardianClient.recordConsent(
        { linkId, scope, granted, policyVersion: POLICY_VERSION },
        { headers: authHeaders },
      );
      setNotice('Consent updated.');
      await loadLinks();
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setPending(false);
    }
  }

  function isScopeGranted(linkId: string, scope: ConsentScope): boolean {
    const latest = (consentsByLink[linkId] ?? []).find(r => r.scope === scope);
    return Boolean(latest && latest.granted && !latest.revokedAt);
  }

  return (
    <View style={styles.scroll}>
      <View style={styles.headerRow}>
        <View>
          <Text accessibilityRole="header" style={styles.title}>Guardian & Consent</Text>
          <Text style={styles.subtitle}>Supervised account links and permissions.</Text>
        </View>
      </View>

      {error ? <View style={styles.errorBox}><Text accessibilityRole="alert" style={styles.errorText}>{error}</Text></View> : null}
      {notice ? <View style={styles.noticeBox}><Text style={styles.noticeText}>{notice}</Text></View> : null}

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Request a guardian link</Text>
        <TextInput
          accessibilityLabel="Guardian email or user ID"
          style={styles.input}
          value={identifier}
          onChangeText={setIdentifier}
          autoCapitalize="none"
          placeholder="Guardian email or user ID"
          placeholderTextColor={mobileColors.secondary}
        />
        <TextInput
          accessibilityLabel="Relationship"
          style={styles.input}
          value={relationship}
          onChangeText={setRelationship}
          placeholder="parent"
          placeholderTextColor={mobileColors.secondary}
        />
        <Pressable
          accessibilityRole="button"
          disabled={pending || !identifier.trim()}
          style={[styles.button, (pending || !identifier.trim()) && styles.buttonDisabled]}
          onPress={() => void handleRequest()}
        >
          <Text style={styles.buttonText}>Send request</Text>
        </Pressable>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Who supervises me</Text>
        {loading ? (
          <Text style={styles.empty}>Loading…</Text>
        ) : asWard.length === 0 ? (
          <Text style={styles.empty}>No guardian links on your account.</Text>
        ) : (
          asWard.map(link => (
            <View key={link.linkId} style={styles.listItem}>
              <View style={styles.rowBetween}>
                <Text style={styles.itemTitle}>{link.relationship || 'Guardian'}</Text>
                <View style={[styles.badge, link.status === GuardianLinkStatus.ACTIVE && styles.badgeActive]}>
                  <Text style={[styles.badgeText, link.status === GuardianLinkStatus.ACTIVE && styles.badgeActiveText]}>
                    {statusLabel(link.status)}
                  </Text>
                </View>
              </View>
              <Text style={styles.itemMeta}>{link.guardianUserId}</Text>
              {link.status === GuardianLinkStatus.ACTIVE ? (
                <>
                  {CONSENT_SCOPES.map(item => (
                    <View key={item.scope} style={styles.rowBetween}>
                      <Text style={styles.value}>{item.label}</Text>
                      <Switch
                        accessibilityLabel={`${item.label} consent`}
                        value={isScopeGranted(link.linkId, item.scope)}
                        trackColor={{ true: mobileColors.primary, false: mobileColors.border }}
                        onValueChange={val => void handleToggleConsent(link.linkId, item.scope, val)}
                      />
                    </View>
                  ))}
                  <Pressable accessibilityRole="button" style={styles.dangerButton} onPress={() => confirmRevoke(link.linkId)}>
                    <Text style={styles.dangerButtonText}>Revoke link</Text>
                  </Pressable>
                </>
              ) : null}
            </View>
          ))
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>People I supervise</Text>
        {asGuardian.length === 0 ? (
          <Text style={styles.empty}>No wards linked to your account.</Text>
        ) : (
          asGuardian.map(link => (
            <View key={link.linkId} style={styles.listItem}>
              <View style={styles.rowBetween}>
                <Text style={styles.itemTitle}>{link.relationship || 'Ward'}</Text>
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{statusLabel(link.status)}</Text>
                </View>
              </View>
              <Text style={styles.itemMeta}>{link.wardUserId}</Text>
              <View style={styles.row}>
                {link.status === GuardianLinkStatus.PENDING ? (
                  <>
                    <Pressable accessibilityRole="button" style={[styles.button, { flex: 1 }]} onPress={() => void handleRespond(link.linkId, true)}>
                      <Text style={styles.buttonText}>Accept</Text>
                    </Pressable>
                    <Pressable accessibilityRole="button" style={[styles.secondaryButton, { flex: 1 }]} onPress={() => void handleRespond(link.linkId, false)}>
                      <Text style={styles.secondaryButtonText}>Decline</Text>
                    </Pressable>
                  </>
                ) : null}
                {link.status === GuardianLinkStatus.ACTIVE ? (
                  <Pressable accessibilityRole="button" style={[styles.dangerButton, { flex: 1 }]} onPress={() => confirmRevoke(link.linkId)}>
                    <Text style={styles.dangerButtonText}>Revoke</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          ))
        )}
      </View>
    </View>
  );
}
