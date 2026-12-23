'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ConnectError } from '@connectrpc/connect';
import type { MapPin, SharingSession, VisibleLocation } from '@circleup/generated/web/location/v1/location_pb';
import { locationClient } from '../auth/grpc';
import type { OsmMapFocusTarget, OsmMapMarker } from './osm-map';
import styles from '../features.module.css';

const OsmMap = dynamic(() => import('./osm-map').then(mod => mod.OsmMap), {
  ssr: false,
  loading: () => <div className={styles.osmMapLoading}>Loading OpenStreetMap tiles…</div>,
});

function toTimestamp(ms: number): { seconds: bigint; nanos: number } {
  return {
    seconds: BigInt(Math.floor(ms / 1000)),
    nanos: (ms % 1000) * 1_000_000,
  };
}

function getBrowserPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Geolocation is not supported in this browser.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      resolve,
      () => {
        // Retry with lower accuracy if high-accuracy GPS times out indoors.
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: false,
          timeout: 12_000,
          maximumAge: 60_000,
        });
      },
      { enableHighAccuracy: true, timeout: 8_000, maximumAge: 10_000 },
    );
  });
}

function makeInitials(value: string): string {
  const cleaned = value.trim();
  if (!cleaned) return '??';
  const parts = cleaned.split(/\s+/);
  if (parts.length >= 2 && parts[0] && parts[1]) {
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

const DURATION_OPTIONS = [
  { label: '15m', seconds: 900 },
  { label: '1h', seconds: 3600 },
  { label: '4h', seconds: 14_400 },
  { label: '8h', seconds: 28_800 },
  { label: '24h', seconds: 86_400 },
];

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
  const [fitAllSignal, setFitAllSignal] = useState(0);
  const [focusTarget, setFocusTarget] = useState<OsmMapFocusTarget>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const lastWatchPushRef = useRef(0);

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

  // Continuously watch browser GPS while sharing is active (throttled to ~10s).
  useEffect(() => {
    if (!activeSession || typeof navigator === 'undefined' || !navigator.geolocation) {
      return;
    }
    const sessionId = activeSession.sessionId;
    const watchId = navigator.geolocation.watchPosition(
      pos => {
        const now = Date.now();
        if (now - lastWatchPushRef.current < 10_000) return;
        lastWatchPushRef.current = now;
        setPinLat(pos.coords.latitude.toFixed(5));
        setPinLng(pos.coords.longitude.toFixed(5));
        void locationClient
          .updateLocation({
            sessionId,
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
          })
          .then(() => loadState())
          .catch(() => {
            // Keep manual GPS update available if a background tick fails.
          });
      },
      () => {
        // Permission denied or GPS unavailable; manual coordinate entry remains usable.
      },
      { enableHighAccuracy: false, maximumAge: 10_000, timeout: 15_000 },
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [activeSession, loadState]);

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
    setPending(true);
    setError('');
    try {
      const pos = await getBrowserPosition();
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
      setError(
        reason instanceof Error
          ? `${reason.message} You can still drop a pin with manual coordinates.`
          : 'Unable to read GPS location.',
      );
    } finally {
      setPending(false);
    }
  }

  async function handleFillPinFromGps() {
    setError('');
    try {
      const pos = await getBrowserPosition();
      setPinLat(pos.coords.latitude.toFixed(5));
      setPinLng(pos.coords.longitude.toFixed(5));
      setNotice('Pin coordinates filled from device GPS.');
    } catch (reason) {
      setError(
        reason instanceof Error
          ? `${reason.message} Enter coordinates manually below.`
          : 'Unable to read GPS location.',
      );
    }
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

  const markers = useMemo<OsmMapMarker[]>(() => {
    const liveMarkers: OsmMapMarker[] = locations.map(loc => ({
      id: `loc:${loc.sessionId}`,
      label: `Member ${loc.userId.slice(0, 6)}`,
      subtitle: loc.stale ? 'Signal stale' : 'Actively sharing',
      latitude: loc.latitude,
      longitude: loc.longitude,
      kind: loc.stale ? 'stale' : 'live',
      initials: makeInitials(loc.userId),
    }));
    const pinMarkers: OsmMapMarker[] = pins.map(pin => ({
      id: `pin:${pin.pinId}`,
      label: pin.label,
      subtitle: 'One-time pin',
      latitude: pin.latitude,
      longitude: pin.longitude,
      kind: 'pin',
      initials: makeInitials(pin.label),
    }));
    return [...liveMarkers, ...pinMarkers];
  }, [locations, pins]);

  return (
    <div className={styles.wrap}>
      <div className={styles.container}>
        <div className={styles.headerRow}>
          <div>
            <h1 className={styles.title}>Location — {groupName || 'Select a group'}</h1>
            <p className={styles.subtitle}>Timed per-group sharing and expiring one-time map pins.</p>
          </div>
          <div className={styles.row}>
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={() => setFitAllSignal(v => v + 1)}
              disabled={markers.length === 0}
            >
              Fit all
            </button>
            <button type="button" className={styles.secondaryBtn} onClick={() => void loadState()} disabled={!groupId}>
              Refresh map
            </button>
          </div>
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
            <span className={`${styles.badge} ${styles.badgeGreen}`}>OpenStreetMap</span>
          </div>
          <OsmMap
            markers={markers}
            fitAllSignal={fitAllSignal}
            focusTarget={focusTarget}
            ariaLabel={`Group map for ${groupName || 'CircleUp'}`}
          />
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
            <div className={styles.rowBetween}>
              <h2 className={styles.cardTitle}>Drop expiring map pin</h2>
              <button type="button" className={styles.secondaryBtn} onClick={() => void handleFillPinFromGps()}>
                Use GPS
              </button>
            </div>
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

        {locations.length > 0 && (
          <section className={styles.card}>
            <h2 className={styles.cardTitle}>Live members</h2>
            <ul className={styles.list}>
              {locations.map(loc => (
                <li key={loc.sessionId} className={styles.listItem}>
                  <div className={styles.meta}>
                    <strong>Member {loc.userId.slice(0, 6)}</strong>
                    <span>
                      {loc.stale ? 'Stale' : 'Live'} · {loc.latitude.toFixed(4)}, {loc.longitude.toFixed(4)}
                    </span>
                  </div>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={() => setFocusTarget({ id: `loc:${loc.sessionId}`, nonce: Date.now() })}
                  >
                    Focus
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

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
                  <div className={styles.row}>
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      onClick={() => setFocusTarget({ id: `pin:${pin.pinId}`, nonce: Date.now() })}
                    >
                      Focus
                    </button>
                    <button type="button" className={styles.dangerBtn} disabled={pending} onClick={() => void handleDeletePin(pin.pinId)}>
                      Delete
                    </button>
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
