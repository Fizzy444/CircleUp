import { useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, Text, TextInput, View } from 'react-native';
import { ConnectError } from '@connectrpc/connect';
import type { MapPin, SharingSession, VisibleLocation } from '@circleup/generated/web/location/v1/location_pb';
import { locationClient } from '../auth/grpc';
import {
  getBackgroundLocationAvailability,
  startNativeBackgroundTracking,
  stopNativeBackgroundTracking,
} from './background-location';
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

function projectToPercent(value: number, min: number, max: number): number {
  if (max === min) return 45;
  return Math.min(82, Math.max(8, ((value - min) / (max - min)) * 74 + 8));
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
  const [bgNote, setBgNote] = useState(() => getBackgroundLocationAvailability().note);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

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

  const allLats = [...locations.map(l => l.latitude), ...pins.map(p => p.latitude)];
  const allLngs = [...locations.map(l => l.longitude), ...pins.map(p => p.longitude)];
  const minLat = allLats.length ? Math.min(...allLats) - 0.01 : 13.05;
  const maxLat = allLats.length ? Math.max(...allLats) + 0.01 : 13.12;
  const minLng = allLngs.length ? Math.min(...allLngs) - 0.01 : 80.23;
  const maxLng = allLngs.length ? Math.max(...allLngs) + 0.01 : 80.31;

  const mapsKey =
    Platform.OS === 'ios'
      ? process.env.EXPO_PUBLIC_GOOGLE_MAPS_IOS_KEY
      : process.env.EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_KEY;

  return (
    <View style={styles.scroll}>
      <View style={styles.headerRow}>
        <View>
          <Text accessibilityRole="header" style={styles.title}>Location</Text>
          <Text style={styles.subtitle}>{groupName || 'Select a group in Groups tab'}</Text>
        </View>
        <Pressable accessibilityRole="button" style={styles.secondaryButton} onPress={() => void loadState()}>
          <Text style={styles.secondaryButtonText}>Refresh</Text>
        </Pressable>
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
          <Pressable
            accessibilityRole="button"
            style={[styles.dangerButton, { marginTop: 8 }]}
            disabled={pending}
            onPress={() => void handleStopSharing()}
          >
            <Text style={styles.dangerButtonText}>Stop sharing</Text>
          </Pressable>
        </View>
      ) : null}

      <View style={styles.card}>
        <View style={styles.rowBetween}>
          <Text style={styles.cardTitle}>Group map ({locations.length} live, {pins.length} pins)</Text>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{mapsKey ? 'Maps key set' : 'Grid preview'}</Text>
          </View>
        </View>
        <View style={styles.mapCanvas}>
          {locations.map(loc => {
            const left = `${projectToPercent(loc.longitude, minLng, maxLng)}%` as const;
            const top = `${100 - projectToPercent(loc.latitude, minLat, maxLat)}%` as const;
            return (
              <View
                key={loc.sessionId}
                style={[styles.mapMarker, loc.stale && styles.mapMarkerStale, { left, top }]}
              >
                <Text style={styles.mapMarkerText}>
                  {loc.userId.slice(0, 5)} · {loc.stale ? 'stale' : 'live'}
                </Text>
              </View>
            );
          })}
          {pins.map(pin => {
            const left = `${projectToPercent(pin.longitude, minLng, maxLng)}%` as const;
            const top = `${100 - projectToPercent(pin.latitude, minLat, maxLat)}%` as const;
            return (
              <View key={pin.pinId} style={[styles.mapPin, { left, top }]}>
                <Text style={styles.mapMarkerText}>{pin.label}</Text>
              </View>
            );
          })}
          <Text style={styles.mapHint}>
            {mapsKey
              ? 'Google Maps key configured (CU-134)'
              : 'Set EXPO_PUBLIC_GOOGLE_MAPS_* keys (CU-134) for native tiles'}
          </Text>
        </View>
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
        <Text style={styles.cardTitle}>Drop expiring map pin</Text>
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
                <Pressable accessibilityRole="button" style={styles.dangerButton} onPress={() => void handleDeletePin(pin.pinId)}>
                  <Text style={styles.dangerButtonText}>Delete</Text>
                </Pressable>
              </View>
            </View>
          ))
        )}
      </View>
    </View>
  );
}
