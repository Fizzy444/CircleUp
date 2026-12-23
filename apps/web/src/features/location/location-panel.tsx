'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ConnectError } from '@connectrpc/connect';
import type { MapPin, SharingSession, VisibleLocation } from '@circleup/generated/web/location/v1/location_pb';

function toTimestamp(ms: number): { seconds: bigint; nanos: number } {
  return {
    seconds: BigInt(Math.floor(ms / 1000)),
    nanos: (ms % 1000) * 1_000_000,
  };
}
import { locationClient } from '../auth/grpc';
import styles from '../features.module.css';

const DURATION_OPTIONS = [
  { label: '15m', seconds: 900 },
  { label: '1h', seconds: 3600 },
  { label: '4h', seconds: 14_400 },
  { label: '8h', seconds: 28_800 },
  { label: '24h', seconds: 86_400 },
];

function projectToPercent(value: number, min: number, max: number): number {
  if (max === min) return 50;
  return Math.min(90, Math.max(10, ((value - min) / (max - min)) * 80 + 10));
}

export function LocationPanel({
  groupId,
  groupName,
  featureEnabled = true,
  maxSharingSeconds = 86_400,
}: {
  groupId: string;
  groupName: string;
  featureEnabled?: boolean;
  maxSharingSeconds?: number;
}) {
  const [locations, setLocations] = useState<VisibleLocation[]>([]);
  const [pins, setPins] = useState<MapPin[]>([]);
  const [activeSession, setActiveSession] = useState<SharingSession>();
  const [durationSeconds, setDurationSeconds] = useState(3600);
  const [pinLabel, setPinLabel] = useState('');
  const [pinLat, setPinLat] = useState('13.0827');
  const [pinLng, setPinLng] = useState('80.2707');
  const [pinDurationSeconds, setPinDurationSeconds] = useState(3600);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadState = useCallback(async () => {
    if (!groupId) return;
    try {
      const [visible, active] = await Promise.all([
        locationClient.listVisibleLocations({ groupId, includePins: true }),
        locationClient.getActiveSharingSession({ groupId }),
      ]);
      setLocations(visible.locations);
      setPins(visible.pins);
      setActiveSession(active.session);
      setError('');
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    }
  }, [groupId]);

  useEffect(() => {
    void loadState();
    const timer = setInterval(() => void loadState(), 15_000);
    return () => clearInterval(timer);
  }, [loadState]);

  async function handleStartSharing() {
    if (!groupId || pending) return;
    setPending(true);
    setError('');
    setNotice('');
    try {
      const capped = Math.min(durationSeconds, maxSharingSeconds);
      const expiresAt = toTimestamp(Date.now() + capped * 1000);
      await locationClient.startSharing({ groupId, expiresAt });
      setNotice('Live location sharing started.');
      await loadState();
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setPending(false);
    }
  }

  async function handleStopSharing() {
    if (!activeSession || pending) return;
    setPending(true);
    setError('');
    setNotice('');
    try {
      await locationClient.stopSharing({ sessionId: activeSession.sessionId });
      setActiveSession(undefined);
      setNotice('Location sharing stopped. Group access revoked.');
      await loadState();
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setPending(false);
    }
  }

  async function handleSendCurrentPosition() {
    if (!activeSession || pending) return;
    if (!navigator.geolocation) {
      setError('Geolocation is not supported in this browser.');
      return;
    }
    setPending(true);
    setError('');
    navigator.geolocation.getCurrentPosition(
      async pos => {
        try {
          await locationClient.updateLocation({
            sessionId: activeSession.sessionId,
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
          });
          setPinLat(pos.coords.latitude.toFixed(5));
          setPinLng(pos.coords.longitude.toFixed(5));
          setNotice('Current position updated.');
          await loadState();
        } catch (reason) {
          setError(ConnectError.from(reason).rawMessage);
        } finally {
          setPending(false);
        }
      },
      geoErr => {
        setError(geoErr.message || 'Unable to read GPS location.');
        setPending(false);
      },
    );
  }

  async function handleCreatePin(event: FormEvent) {
    event.preventDefault();
    if (!groupId || pending) return;
    const latitude = Number(pinLat);
    const longitude = Number(pinLng);
    if (!pinLabel.trim() || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      setError('Enter a valid pin label and coordinates.');
      return;
    }
    setPending(true);
    setError('');
    setNotice('');
    try {
      await locationClient.createMapPin({
        groupId,
        label: pinLabel.trim(),
        latitude,
        longitude,
        expiresAt: toTimestamp(Date.now() + pinDurationSeconds * 1000),
      });
      setPinLabel('');
      setNotice('Expiring pin dropped on the group map.');
      await loadState();
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setPending(false);
    }
  }

  async function handleDeletePin(pinId: string) {
    if (pending) return;
    setPending(true);
    setError('');
    try {
      await locationClient.deleteMapPin({ pinId });
      setNotice('Pin removed.');
      await loadState();
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setPending(false);
    }
  }

  const allLats = [...locations.map(l => l.latitude), ...pins.map(p => p.latitude)];
  const allLngs = [...locations.map(l => l.longitude), ...pins.map(p => p.longitude)];
  const minLat = allLats.length ? Math.min(...allLats) - 0.01 : 13.05;
  const maxLat = allLats.length ? Math.max(...allLats) + 0.01 : 13.12;
  const minLng = allLngs.length ? Math.min(...allLngs) - 0.01 : 80.23;
  const maxLng = allLngs.length ? Math.max(...allLngs) + 0.01 : 80.31;

  const hasMapsKey = Boolean(process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY);

  return (
    <div className={styles.wrap}>
      <div className={styles.container}>
        <div className={styles.headerRow}>
          <div>
            <h1 className={styles.title}>Location — {groupName || 'Select a group'}</h1>
            <p className={styles.subtitle}>Timed per-group sharing and expiring one-time map pins.</p>
          </div>
          <button type="button" className={styles.secondaryBtn} onClick={() => void loadState()} disabled={!groupId}>
            Refresh map
          </button>
        </div>

        {!featureEnabled && (
          <p className={styles.policyBanner} role="status">
            Location sharing is currently disabled by administrator policy.
          </p>
        )}
        {!groupId && (
          <p className={styles.policyBanner}>Select or create a group first in the Groups tab.</p>
        )}
        {error && <p className={styles.error} role="alert">{error}</p>}
        {notice && <p className={styles.notice} role="status">{notice}</p>}

        {activeSession && (
          <div className={styles.activeBar} role="status">
            <div className={styles.row}>
              <span className={styles.pulseDot} aria-hidden="true" />
              <strong>You are actively sharing your location</strong>
            </div>
            <div className={styles.row}>
              <button type="button" className={styles.secondaryBtn} disabled={pending} onClick={() => void handleSendCurrentPosition()}>
                Send GPS update
              </button>
              <button type="button" className={styles.dangerBtn} disabled={pending} onClick={() => void handleStopSharing()}>
                Stop sharing
              </button>
            </div>
          </div>
        )}

        <section className={styles.card}>
          <div className={styles.rowBetween}>
            <h2 className={styles.cardTitle}>Group map ({locations.length} live, {pins.length} pins)</h2>
            <span className={styles.badge}>
              {hasMapsKey ? 'Google Maps key detected' : 'Local coordinate view'}
            </span>
          </div>
          <div className={styles.mapCanvas} aria-label="Group locations map">
            {locations.map(loc => {
              const left = `${projectToPercent(loc.longitude, minLng, maxLng)}%`;
              const top = `${100 - projectToPercent(loc.latitude, minLat, maxLat)}%`;
              return (
                <div
                  key={loc.sessionId}
                  className={`${styles.mapMarker} ${loc.stale ? styles.mapMarkerStale : ''}`}
                  style={{ left, top }}
                >
                  <span>{loc.userId.slice(0, 6)}</span>
                  <span>{loc.stale ? 'stale' : 'live'}</span>
                </div>
              );
            })}
            {pins.map(pin => {
              const left = `${projectToPercent(pin.longitude, minLng, maxLng)}%`;
              const top = `${100 - projectToPercent(pin.latitude, minLat, maxLat)}%`;
              return (
                <div key={pin.pinId} className={styles.mapPin} style={{ left, top }}>
                  {pin.label}
                </div>
              );
            })}
            <span className={styles.mapHint}>
              {hasMapsKey
                ? 'Tiles enabled via NEXT_PUBLIC_GOOGLE_MAPS_API_KEY'
                : 'Add NEXT_PUBLIC_GOOGLE_MAPS_API_KEY (CU-134) for Google Maps tiles'}
            </span>
          </div>
        </section>

        <div className={styles.split}>
          <section className={styles.card}>
            <h2 className={styles.cardTitle}>Share live location</h2>
            <label className={styles.field}>
              Duration
              <select
                className={styles.select}
                value={durationSeconds}
                onChange={e => setDurationSeconds(Number(e.target.value))}
                disabled={Boolean(activeSession) || !featureEnabled}
              >
                {DURATION_OPTIONS.filter(opt => opt.seconds <= maxSharingSeconds).map(opt => (
                  <option key={opt.seconds} value={opt.seconds}>{opt.label}</option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className={styles.greenBtn}
              disabled={pending || !groupId || !featureEnabled || Boolean(activeSession)}
              onClick={() => void handleStartSharing()}
            >
              Start sharing
            </button>
          </section>

          <section className={styles.card}>
            <h2 className={styles.cardTitle}>Drop expiring map pin</h2>
            <form className={styles.form} onSubmit={e => void handleCreatePin(e)}>
              <label className={styles.field}>
                Label
                <input
                  className={styles.input}
                  value={pinLabel}
                  onChange={e => setPinLabel(e.target.value)}
                  placeholder="Meet at Gate 2"
                  maxLength={120}
                  required
                />
              </label>
              <div className={styles.row}>
                <input className={styles.input} value={pinLat} onChange={e => setPinLat(e.target.value)} aria-label="Latitude" style={{ flex: 1 }} />
                <input className={styles.input} value={pinLng} onChange={e => setPinLng(e.target.value)} aria-label="Longitude" style={{ flex: 1 }} />
                <select className={styles.select} value={pinDurationSeconds} onChange={e => setPinDurationSeconds(Number(e.target.value))} aria-label="Pin expiry" style={{ maxWidth: 100 }}>
                  <option value={1800}>30m</option>
                  <option value={3600}>1h</option>
                  <option value={21_600}>6h</option>
                  <option value={86_400}>24h</option>
                </select>
              </div>
              <button type="submit" className={styles.primaryBtn} disabled={pending || !groupId || !featureEnabled}>
                Drop pin
              </button>
            </form>
          </section>
        </div>

        <section className={styles.card}>
          <h2 className={styles.cardTitle}>Active pins</h2>
          {pins.length === 0 ? (
            <p className={styles.empty}>No active expiring pins in this group.</p>
          ) : (
            <ul className={styles.list}>
              {pins.map(pin => (
                <li key={pin.pinId} className={styles.listItem}>
                  <div className={styles.meta}>
                    <strong>{pin.label}</strong>
                    <span>{pin.latitude.toFixed(4)}, {pin.longitude.toFixed(4)}</span>
                  </div>
                  <button type="button" className={styles.dangerBtn} disabled={pending} onClick={() => void handleDeletePin(pin.pinId)}>
                    Delete
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
