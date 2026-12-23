'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ConnectError } from '@connectrpc/connect';
import {
  ConsentScope,
  GuardianLinkStatus,
  type ConsentRecord,
  type GuardianLink,
} from '@circleup/generated/web/guardian/v1/guardian_pb';
import { guardianClient } from '../auth/grpc';
import styles from '../features.module.css';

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

export function GuardianPanel() {
  const [asGuardian, setAsGuardian] = useState<GuardianLink[]>([]);
  const [asWard, setAsWard] = useState<GuardianLink[]>([]);
  const [consentsByLink, setConsentsByLink] = useState<Record<string, ConsentRecord[]>>({});
  const [identifier, setIdentifier] = useState('');
  const [relationship, setRelationship] = useState('parent');
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadConsents = useCallback(async (links: GuardianLink[]) => {
    const entries = await Promise.all(
      links
        .filter(l => l.status === GuardianLinkStatus.ACTIVE)
        .map(async link => {
          try {
            const res = await guardianClient.listConsentRecords({ linkId: link.linkId });
            return [link.linkId, res.consents] as const;
          } catch {
            return [link.linkId, []] as const;
          }
        }),
    );
    setConsentsByLink(prev => {
      const next = { ...prev };
      for (const [id, records] of entries) {
        next[id] = [...records];
      }
      return next;
    });
  }, []);

  const loadLinks = useCallback(async () => {
    setLoading(true);
    try {
      const res = await guardianClient.listGuardianLinks({});
      setAsGuardian(res.asGuardian);
      setAsWard(res.asWard);
      setError('');
      await loadConsents([...res.asGuardian, ...res.asWard]);
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setLoading(false);
    }
  }, [loadConsents]);

  useEffect(() => {
    void loadLinks();
  }, [loadLinks]);

  async function handleRequest(event: FormEvent) {
    event.preventDefault();
    const value = identifier.trim();
    if (!value || pending) return;
    setPending(true);
    setError('');
    setNotice('');
    try {
      const isEmail = value.includes('@');
      await guardianClient.requestGuardianLink({
        guardianEmail: isEmail ? value : undefined,
        guardianUserId: isEmail ? undefined : value,
        relationship: relationship.trim() || 'guardian',
      });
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
    setNotice('');
    try {
      await guardianClient.respondGuardianLink({ linkId, accept });
      setNotice(accept ? 'Guardian link accepted.' : 'Guardian link declined.');
      await loadLinks();
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setPending(false);
    }
  }

  async function handleRevoke(linkId: string) {
    if (pending || !window.confirm('Revoke this guardian link?')) return;
    setPending(true);
    setError('');
    setNotice('');
    try {
      await guardianClient.revokeGuardianLink({ linkId });
      setNotice('Guardian link revoked.');
      await loadLinks();
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setPending(false);
    }
  }

  async function handleToggleConsent(linkId: string, scope: ConsentScope, granted: boolean) {
    if (pending) return;
    setPending(true);
    setError('');
    try {
      await guardianClient.recordConsent({
        linkId,
        scope,
        granted,
        policyVersion: POLICY_VERSION,
      });
      setNotice('Consent preference updated.');
      await loadLinks();
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setPending(false);
    }
  }

  function isScopeGranted(linkId: string, scope: ConsentScope): boolean {
    const records = consentsByLink[linkId] ?? [];
    const latest = records.find(r => r.scope === scope);
    return Boolean(latest && latest.granted && !latest.revokedAt);
  }

  return (
    <div className={styles.wrap}>
      <div className={styles.container}>
        <div className={styles.headerRow}>
          <div>
            <h1 className={styles.title}>Guardian & Consent</h1>
            <p className={styles.subtitle}>Manage supervised account links and per-scope consent records.</p>
          </div>
          <button type="button" className={styles.secondaryBtn} onClick={() => void loadLinks()} disabled={loading}>
            Refresh
          </button>
        </div>

        {error && <p className={styles.error} role="alert">{error}</p>}
        {notice && <p className={styles.notice} role="status">{notice}</p>}

        <section className={styles.card}>
          <h2 className={styles.cardTitle}>Request a guardian link</h2>
          <form className={styles.form} onSubmit={e => void handleRequest(e)}>
            <div className={styles.row}>
              <input
                className={styles.input}
                style={{ flex: 2, minWidth: 220 }}
                value={identifier}
                onChange={e => setIdentifier(e.target.value)}
                placeholder="Guardian email or user ID"
                required
              />
              <input
                className={styles.input}
                style={{ flex: 1, minWidth: 140 }}
                value={relationship}
                onChange={e => setRelationship(e.target.value)}
                placeholder="Relationship (e.g. parent)"
              />
              <button type="submit" className={styles.primaryBtn} disabled={pending || !identifier.trim()}>
                Send request
              </button>
            </div>
          </form>
        </section>

        <section className={styles.card}>
          <h2 className={styles.cardTitle}>Who supervises me</h2>
          {loading ? (
            <p className={styles.empty} role="status">Loading links…</p>
          ) : asWard.length === 0 ? (
            <p className={styles.empty}>No guardian links on your account.</p>
          ) : (
            <ul className={styles.list}>
              {asWard.map(link => (
                <li key={link.linkId} className={styles.listItem} style={{ alignItems: 'stretch', flexDirection: 'column' }}>
                  <div className={styles.rowBetween}>
                    <div className={styles.meta}>
                      <strong>{link.relationship || 'Guardian'}</strong>
                      <span>Guardian ID: {link.guardianUserId}</span>
                    </div>
                    <div className={styles.row}>
                      <span
                        className={`${styles.badge} ${
                          link.status === GuardianLinkStatus.ACTIVE
                            ? styles.badgeGreen
                            : link.status === GuardianLinkStatus.REVOKED
                              ? styles.badgeDanger
                              : ''
                        }`}
                      >
                        {statusLabel(link.status)}
                      </span>
                      {link.status === GuardianLinkStatus.ACTIVE && (
                        <button
                          type="button"
                          className={styles.dangerBtn}
                          disabled={pending}
                          onClick={() => void handleRevoke(link.linkId)}
                        >
                          Revoke
                        </button>
                      )}
                    </div>
                  </div>
                  {link.status === GuardianLinkStatus.ACTIVE && (
                    <div className={styles.row}>
                      {CONSENT_SCOPES.map(item => {
                        const checked = isScopeGranted(link.linkId, item.scope);
                        return (
                          <label key={item.scope} className={styles.checkboxLabel}>
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={pending}
                              onChange={e =>
                                void handleToggleConsent(link.linkId, item.scope, e.target.checked)
                              }
                            />
                            {item.label}
                          </label>
                        );
                      })}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className={styles.card}>
          <h2 className={styles.cardTitle}>People I supervise</h2>
          {asGuardian.length === 0 ? (
            <p className={styles.empty}>You are not currently linked as a guardian for anyone.</p>
          ) : (
            <ul className={styles.list}>
              {asGuardian.map(link => (
                <li key={link.linkId} className={styles.listItem}>
                  <div className={styles.meta}>
                    <strong>{link.relationship || 'Ward'}</strong>
                    <span>Ward ID: {link.wardUserId}</span>
                  </div>
                  <div className={styles.row}>
                    <span
                      className={`${styles.badge} ${
                        link.status === GuardianLinkStatus.ACTIVE
                          ? styles.badgeGreen
                          : link.status === GuardianLinkStatus.PENDING
                            ? styles.badgeAccent
                            : ''
                      }`}
                    >
                      {statusLabel(link.status)}
                    </span>
                    {link.status === GuardianLinkStatus.PENDING && (
                      <>
                        <button
                          type="button"
                          className={styles.greenBtn}
                          disabled={pending}
                          onClick={() => void handleRespond(link.linkId, true)}
                        >
                          Accept
                        </button>
                        <button
                          type="button"
                          className={styles.secondaryBtn}
                          disabled={pending}
                          onClick={() => void handleRespond(link.linkId, false)}
                        >
                          Decline
                        </button>
                      </>
                    )}
                    {link.status === GuardianLinkStatus.ACTIVE && (
                      <button
                        type="button"
                        className={styles.dangerBtn}
                        disabled={pending}
                        onClick={() => void handleRevoke(link.linkId)}
                      >
                        Revoke
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
