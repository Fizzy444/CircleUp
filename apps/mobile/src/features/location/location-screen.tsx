import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import * as Location from 'expo-location';
import { ConnectError } from '@connectrpc/connect';
import type { MapPin, SharingSession, VisibleLocation } from '@circleup/generated/web/location/v1/location_pb';
import { locationClient } from '../auth/grpc';
import {
  getBackgroundLocationAvailability,
  startNativeBackgroundTracking,
  stopNativeBackgroundTracking,
} from './background-location';
import { OsmTileMap, type OsmTileFocusTarget, type OsmTileMarker } from './osm-tile-map';
import { sharedStyles as styles } from '../mobile-styles';

const DURATION_OPTIONS = [
  { label: '15m', seconds: 900 },
  { label: '1h', seconds: 3600 },
  { label: '4h', seconds: 14_400 },
  { label: '8h', seconds: 28_800 },
];

function toTimestamp(ms: number): { seconds: bigint; nanos: number } {
  return {
    seconds: BigInt(Math.floor(ms / 1000)),
    nanos: (ms % 1000) * 1_000_000,
  };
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

export function LocationScreen({
  accessToken,
  groupId,
  groupName,
  featureEnabled = true,
  maxSharingSeconds = 86_400,
}: {
  accessToken: string;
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
  const [fitAllSignal, setFitAllSignal] = useState(0);
  const [focusTarget, setFocusTarget] = useState<OsmTileFocusTarget>();
  const [bgNote, setBgNote] = useState(() => getBackgroundLocationAvailability().note);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const lastWatchPushRef = useRef(0);

  const authHeaders = { Authorization: `Bearer ${accessToken}` };

  const loadState = useCallback(async () => {
    if (!groupId) return;
    try {
      const headers = { Authorization: `Bearer ${accessToken}` };
      const [visible, active] = await Promise.all([
        locationClient.listVisibleLocations({ groupId, includePins: true }, { headers }),
        locationClient.getActiveSharingSession({ groupId }, { headers }),
      ]);
      setLocations(visible.locations);
      setPins(visible.pins);
      setActiveSession(active.session);
      setError('');
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    }
  }, [accessToken, groupId]);

  useEffect(() => {
    void loadState();
    const timer = setInterval(() => void loadState(), 15_000);
    return () => clearInterval(timer);
  }, [loadState]);

  // Foreground GPS watch via expo-location while sharing is active.
  useEffect(() => {
    if (!activeSession) return;
    let cancelled = false;
    let subscription: Location.LocationSubscription | undefined;

    void (async () => {
      try {
        const perm = await Location.requestForegroundPermissionsAsync();
        if (perm.status !== 'granted' || cancelled) return;
        const headers = { Authorization: `Bearer ${accessToken}` };
        const sessionId = activeSession.sessionId;
        subscription = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.Balanced,
            timeInterval: 10_000,
            distanceInterval: 20,
          },
          position => {
            const now = Date.now();
            if (now - lastWatchPushRef.current < 8_000) return;
            lastWatchPushRef.current = now;
            setPinLat(position.coords.latitude.toFixed(5));
            setPinLng(position.coords.longitude.toFixed(5));
            void locationClient
              .updateLocation(
                {
                  sessionId,
                  latitude: position.coords.latitude,
                  longitude: position.coords.longitude,
                },
                { headers },
              )
              .then(() => loadState())
              .catch(() => {
                // Keep manual fallback available if an update tick fails.
              });
          },
        );
      } catch {
        // Permission denied or GPS unavailable; manual coordinate entry remains usable.
      }
    })();

    return () => {
      cancelled = true;
      subscription?.remove();
    };
  }, [accessToken, activeSession, loadState]);

  async function handleUseCurrentGps(pushToActiveSession: boolean) {
    setError('');
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        setError('Location permission denied. Enter coordinates manually below.');
        return;
      }
      const position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      const lat = position.coords.latitude;
      const lng = position.coords.longitude;
      setPinLat(lat.toFixed(5));
      setPinLng(lng.toFixed(5));
      if (pushToActiveSession && activeSession) {
        await locationClient.updateLocation(
          { sessionId: activeSession.sessionId, latitude: lat, longitude: lng },
          { headers: authHeaders },
        );
        setNotice('Live GPS position updated.');
        await loadState();
      } else {
        setNotice('Pin coordinates filled from device GPS.');
      }
    } catch {
      setError('Unable to read device GPS. Enter coordinates manually below.');
    }
  }

  async function handleStartSharing() {
    if (!groupId || pending || !featureEnabled) return;
    setPending(true);
    setError('');
    setNotice('');
    try {
      const capped = Math.min(durationSeconds, maxSharingSeconds);
      const expiresMs = Date.now() + capped * 1000;
      const started = await locationClient.startSharing(
        { groupId, expiresAt: toTimestamp(expiresMs) },
        { headers: authHeaders },
      );
      if (started.sessionId) {
        const bg = await startNativeBackgroundTracking({
          sessionId: started.sessionId,
          groupId,
          intervalMs: 15_000,
          notificationTitle: 'CircleUp location sharing active',
          notificationBody: `Sharing live location with ${groupName || 'your group'}.`,
          expiresAtIso: new Date(expiresMs).toISOString(),
        });
        setBgNote(bg.note);
      }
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
      await locationClient.stopSharing({ sessionId: activeSession.sessionId }, { headers: authHeaders });
      const bg = await stopNativeBackgroundTracking();
      setBgNote(bg.note);
      setActiveSession(undefined);
      setNotice('Location sharing stopped.');
      await loadState();
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setPending(false);
    }
  }

  async function handleCreatePin() {
    if (!groupId || pending || !featureEnabled) return;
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
      await locationClient.createMapPin(
        {
          groupId,
          label: pinLabel.trim(),
          latitude,
          longitude,
          expiresAt: toTimestamp(Date.now() + 3600 * 1000),
        },
        { headers: authHeaders },
      );
      setPinLabel('');
      setNotice('Expiring pin dropped.');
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
      await locationClient.deleteMapPin({ pinId }, { headers: authHeaders });
      setNotice('Pin removed.');
      await loadState();
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setPending(false);
    }
  }

  const markers = useMemo<OsmTileMarker[]>(() => {
    const liveMarkers: OsmTileMarker[] = locations.map(loc => ({
      id: `loc:${loc.sessionId}`,
      label: `Member ${loc.userId.slice(0, 6)}`,
      subtitle: loc.stale ? 'Signal stale' : 'Actively sharing',
      latitude: loc.latitude,
      longitude: loc.longitude,
      kind: loc.stale ? 'stale' : 'live',
      initials: makeInitials(loc.userId),
    }));
    const pinMarkers: OsmTileMarker[] = pins.map(pin => ({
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
    <View style={styles.scroll}>
      <View style={styles.headerRow}>
        <View>
          <Text accessibilityRole="header" style={styles.title}>Location</Text>
          <Text style={styles.subtitle}>{groupName || 'Select a group in Groups tab'}</Text>
        </View>
        <View style={styles.row}>
          <Pressable
            accessibilityRole="button"
            style={[styles.secondaryButton, markers.length === 0 && styles.buttonDisabled]}
            disabled={markers.length === 0}
            onPress={() => setFitAllSignal(v => v + 1)}
          >
            <Text style={styles.secondaryButtonText}>Fit all</Text>
          </Pressable>
          <Pressable accessibilityRole="button" style={styles.secondaryButton} onPress={() => void loadState()}>
            <Text style={styles.secondaryButtonText}>Refresh</Text>
          </Pressable>
        </View>
      </View>

      {!featureEnabled ? (
        <View style={styles.policyBanner}>
          <Text style={styles.value}>Location sharing is currently disabled by administrator policy.</Text>
        </View>
      ) : null}
      {error ? <View style={styles.errorBox}><Text accessibilityRole="alert" style={styles.errorText}>{error}</Text></View> : null}
      {notice ? <View style={styles.noticeBox}><Text style={styles.noticeText}>{notice}</Text></View> : null}

      {activeSession ? (
        <View style={styles.noticeBox}>
          <Text style={styles.itemTitle}>Actively sharing location</Text>
          <Text style={styles.itemMeta}>{bgNote}</Text>
          <View style={[styles.row, { marginTop: 8 }]}>
            <Pressable
              accessibilityRole="button"
              style={[styles.secondaryButton, { flex: 1 }]}
              disabled={pending}
              onPress={() => void handleUseCurrentGps(true)}
            >
              <Text style={styles.secondaryButtonText}>Send GPS update</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              style={[styles.dangerButton, { flex: 1 }]}
              disabled={pending}
              onPress={() => void handleStopSharing()}
            >
              <Text style={styles.dangerButtonText}>Stop sharing</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      <View style={styles.card}>
        <View style={styles.rowBetween}>
          <Text style={styles.cardTitle}>Group map ({locations.length} live, {pins.length} pins)</Text>
          <View style={[styles.badge, styles.badgeActive]}>
            <Text style={[styles.badgeText, styles.badgeActiveText]}>OpenStreetMap</Text>
          </View>
        </View>
        <OsmTileMap
          markers={markers}
          fitAllSignal={fitAllSignal}
          focusTarget={focusTarget}
          liveCount={locations.length}
          pinCount={pins.length}
        />
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Share live location</Text>
        <View style={styles.row}>
          {DURATION_OPTIONS.filter(opt => opt.seconds <= maxSharingSeconds).map(opt => (
            <Pressable
              key={opt.seconds}
              accessibilityRole="button"
              style={[styles.secondaryButton, durationSeconds === opt.seconds && styles.listItemActive]}
              onPress={() => setDurationSeconds(opt.seconds)}
            >
              <Text style={styles.secondaryButtonText}>{opt.label}</Text>
            </Pressable>
          ))}
        </View>
        <Pressable
          accessibilityRole="button"
          disabled={pending || !groupId || !featureEnabled || Boolean(activeSession)}
          onPress={() => void handleStartSharing()}
          style={[
            styles.button,
            (pending || !groupId || !featureEnabled || Boolean(activeSession)) && styles.buttonDisabled,
          ]}
        >
          <Text style={styles.buttonText}>Start sharing</Text>
        </Pressable>
        <Text style={styles.itemMeta}>{bgNote}</Text>
      </View>

      <View style={styles.card}>
        <View style={styles.rowBetween}>
          <Text style={styles.cardTitle}>Drop expiring map pin</Text>
          <Pressable accessibilityRole="button" style={styles.secondaryButton} onPress={() => void handleUseCurrentGps(false)}>
            <Text style={styles.secondaryButtonText}>Use GPS</Text>
          </Pressable>
        </View>
        <TextInput
          accessibilityLabel="Pin label"
          style={styles.input}
          value={pinLabel}
          onChangeText={setPinLabel}
          placeholder="Meet at Gate 2"
          maxLength={120}
        />
        <View style={styles.row}>
          <TextInput
            accessibilityLabel="Latitude"
            style={[styles.input, { flex: 1 }]}
            value={pinLat}
            onChangeText={setPinLat}
            keyboardType="numeric"
          />
          <TextInput
            accessibilityLabel="Longitude"
            style={[styles.input, { flex: 1 }]}
            value={pinLng}
            onChangeText={setPinLng}
            keyboardType="numeric"
          />
        </View>
        <Pressable
          accessibilityRole="button"
          disabled={pending || !groupId || !featureEnabled || !pinLabel.trim()}
          onPress={() => void handleCreatePin()}
          style={[styles.button, (pending || !groupId || !featureEnabled || !pinLabel.trim()) && styles.buttonDisabled]}
        >
          <Text style={styles.buttonText}>Drop pin (1h)</Text>
        </Pressable>
      </View>

      {locations.length > 0 ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Live members</Text>
          {locations.map(loc => (
            <View key={loc.sessionId} style={styles.listItem}>
              <View style={styles.rowBetween}>
                <View>
                  <Text style={styles.itemTitle}>Member {loc.userId.slice(0, 6)}</Text>
                  <Text style={styles.itemMeta}>
                    {loc.stale ? 'Stale' : 'Live'} · {loc.latitude.toFixed(4)}, {loc.longitude.toFixed(4)}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  style={styles.secondaryButton}
                  onPress={() => setFocusTarget({ id: `loc:${loc.sessionId}`, nonce: Date.now() })}
                >
                  <Text style={styles.secondaryButtonText}>Focus</Text>
                </Pressable>
              </View>
            </View>
          ))}
        </View>
      ) : null}

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Active pins</Text>
        {pins.length === 0 ? (
          <Text style={styles.empty}>No active pins in this group.</Text>
        ) : (
          pins.map(pin => (
            <View key={pin.pinId} style={styles.listItem}>
              <View style={styles.rowBetween}>
                <View>
                  <Text style={styles.itemTitle}>{pin.label}</Text>
                  <Text style={styles.itemMeta}>{pin.latitude.toFixed(4)}, {pin.longitude.toFixed(4)}</Text>
                </View>
                <View style={styles.row}>
                  <Pressable
                    accessibilityRole="button"
                    style={styles.secondaryButton}
                    onPress={() => setFocusTarget({ id: `pin:${pin.pinId}`, nonce: Date.now() })}
                  >
                    <Text style={styles.secondaryButtonText}>Focus</Text>
                  </Pressable>
                  <Pressable accessibilityRole="button" style={styles.dangerButton} onPress={() => void handleDeletePin(pin.pinId)}>
                    <Text style={styles.dangerButtonText}>Delete</Text>
                  </Pressable>
                </View>
              </View>
            </View>
          ))
        )}
      </View>
    </View>
  );
}
