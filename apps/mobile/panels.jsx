import { formatBytes, initials } from "@circleup/shared/chat";
import { colors } from "./colors";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Keyboard,
  Linking,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import * as Location from "expo-location";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  allocateExpense,
  formatCents,
  parseMoneyToCents,
} from "@circleup/shared/expenses";

const s = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderColor: colors.divider,
    borderRadius: 12,
    backgroundColor: colors.surface,
    padding: 14,
    gap: 10,
  },
  row: {
    borderBottomWidth: 1,
    borderColor: colors.divider,
    paddingVertical: 10,
    gap: 4,
  },
  between: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
  },
  title: { fontSize: 22, fontWeight: "700", color: colors.text },
  text: { color: colors.text, fontSize: 16 },
  muted: { color: colors.mutedText, fontSize: 14 },
  input: {
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.divider,
    backgroundColor: colors.input,
    color: colors.text,
    fontSize: 15,
  },
  btn: {
    minHeight: 46,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  btnOutline: {
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.divider,
    backgroundColor: colors.input,
    alignItems: "center",
    justifyContent: "center",
  },
  btnDanger: {
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.danger,
    alignItems: "center",
    justifyContent: "center",
  },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  tile: {
    width: "48%",
    borderRadius: 12,
    overflow: "hidden",
    backgroundColor: colors.input,
  },
  modalPage: { flex: 1, backgroundColor: colors.surface, padding: 20, gap: 12 },
  payerList: { gap: 8, paddingBottom: 12 },
  participant: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 44,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderWidth: 1,
    borderColor: colors.mutedText,
    borderRadius: 5,
    alignItems: "center",
    justifyContent: "center",
  },
  checked: { backgroundColor: colors.accent, borderColor: colors.accent },
  memberName: { flex: 1 },
  shareInput: { width: 96 },
  mapCard: {
    borderRadius: 14,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: colors.divider,
    backgroundColor: "#20242c",
  },
  mapViewport: {
    height: 260,
    width: "100%",
    position: "relative",
    overflow: "hidden",
    backgroundColor: "#242a34",
  },
  mapControls: {
    position: "absolute",
    top: 10,
    right: 10,
    gap: 6,
  },
  mapControlBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: "rgba(30, 31, 34, 0.9)",
    borderWidth: 1,
    borderColor: colors.divider,
    alignItems: "center",
    justifyContent: "center",
  },
  mapControlText: {
    color: colors.text,
    fontSize: 17,
    fontWeight: "700",
  },
  mapFooterBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: colors.dock,
    borderTopWidth: 1,
    borderColor: colors.divider,
  },
  mapPinWrap: {
    position: "absolute",
    alignItems: "center",
    width: 72,
  },
  mapPinCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: "#ffffff",
  },
  mapPinLive: { backgroundColor: colors.live },
  mapPinStatic: { backgroundColor: colors.accent },
  mapPinInitials: { color: "#ffffff", fontSize: 11, fontWeight: "700" },
  mapPinLabel: {
    marginTop: 2,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 6,
    backgroundColor: "rgba(18, 19, 22, 0.85)",
  },
  mapPinLabelText: { color: colors.text, fontSize: 10, fontWeight: "600" },
});

const TILE_SIZE = 256;
function clampLat(lat) {
  return Math.max(-85.0511, Math.min(85.0511, lat));
}
function lngToWorldX(lng, zoom) {
  return ((lng + 180) / 360) * TILE_SIZE * Math.pow(2, zoom);
}
function latToWorldY(lat, zoom) {
  const rad = (clampLat(lat) * Math.PI) / 180;
  return (
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) *
    TILE_SIZE *
    Math.pow(2, zoom)
  );
}
function worldXToLng(wx, zoom) {
  return (wx / (TILE_SIZE * Math.pow(2, zoom))) * 360 - 180;
}
function worldYToLat(wy, zoom) {
  const n = Math.PI - (2 * Math.PI * wy) / (TILE_SIZE * Math.pow(2, zoom));
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

function MobileMapView({ shares, centerLat, centerLng, focusTarget, fitNonce }) {
  const [size, setSize] = useState({ width: 320, height: 260 });
  const [zoom, setZoom] = useState(13);
  const [center, setCenter] = useState(() => ({
    lat: Number.isFinite(centerLat) ? centerLat : 20.5937,
    lng: Number.isFinite(centerLng) ? centerLng : 78.9629,
  }));
  const [panDelta, setPanDelta] = useState({ x: 0, y: 0 });
  const [tileError, setTileError] = useState(false);
  const lastShareKeyRef = useRef("");
  const centerRef = useRef(center);
  const zoomRef = useRef(zoom);
  centerRef.current = center;
  zoomRef.current = zoom;

  function fitShares(list) {
    const valid = list.filter(
      (item) => Number.isFinite(item.lat) && Number.isFinite(item.lng),
    );
    if (!valid.length) return false;
    if (valid.length === 1) {
      setCenter({ lat: valid[0].lat, lng: valid[0].lng });
      setZoom(14);
      return true;
    }
    let minLat = Infinity,
      maxLat = -Infinity,
      minLng = Infinity,
      maxLng = -Infinity;
    for (const sItem of valid) {
      minLat = Math.min(minLat, sItem.lat);
      maxLat = Math.max(maxLat, sItem.lat);
      minLng = Math.min(minLng, sItem.lng);
      maxLng = Math.max(maxLng, sItem.lng);
    }
    setCenter({ lat: (minLat + maxLat) / 2, lng: (minLng + maxLng) / 2 });
    const span = Math.max(maxLat - minLat, maxLng - minLng);
    const z =
      span > 20
        ? 4
        : span > 5
          ? 6
          : span > 1
            ? 8
            : span > 0.2
              ? 11
              : span > 0.04
                ? 13
                : 14;
    setZoom(z);
    return true;
  }

  useEffect(() => {
    const key = shares
      .map((item) => item.id)
      .sort()
      .join(",");
    if (key && key !== lastShareKeyRef.current) {
      lastShareKeyRef.current = key;
      fitShares(shares);
    } else if (!key && Number.isFinite(centerLat) && Number.isFinite(centerLng)) {
      lastShareKeyRef.current = "";
      setCenter({ lat: centerLat, lng: centerLng });
    }
  }, [shares, centerLat, centerLng]);

  useEffect(() => {
    if (fitNonce > 0) fitShares(shares);
  }, [fitNonce]);

  useEffect(() => {
    if (
      focusTarget &&
      Number.isFinite(focusTarget.lat) &&
      Number.isFinite(focusTarget.lng)
    ) {
      setCenter({ lat: focusTarget.lat, lng: focusTarget.lng });
      setZoom(15);
    }
  }, [focusTarget]);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, g) =>
        Math.abs(g.dx) > 4 || Math.abs(g.dy) > 4,
      onPanResponderMove: (_, g) => {
        setPanDelta({ x: g.dx, y: g.dy });
      },
      onPanResponderRelease: (_, g) => {
        const z = zoomRef.current;
        const c = centerRef.current;
        const nextWx = lngToWorldX(c.lng, z) - g.dx;
        const nextWy = latToWorldY(c.lat, z) - g.dy;
        setCenter({
          lat: clampLat(worldYToLat(nextWy, z)),
          lng: ((worldXToLng(nextWx, z) + 540) % 360) - 180,
        });
        setPanDelta({ x: 0, y: 0 });
      },
      onPanResponderTerminate: () => setPanDelta({ x: 0, y: 0 }),
    }),
  ).current;

  const numTiles = Math.pow(2, zoom);
  const centerWx = lngToWorldX(center.lng, zoom) - panDelta.x;
  const centerWy = latToWorldY(center.lat, zoom) - panDelta.y;
  const originX = centerWx - size.width / 2;
  const originY = centerWy - size.height / 2;

  const minTx = Math.floor(originX / TILE_SIZE);
  const maxTx = Math.floor((originX + size.width) / TILE_SIZE);
  const minTy = Math.max(0, Math.floor(originY / TILE_SIZE));
  const maxTy = Math.min(numTiles - 1, Math.floor((originY + size.height) / TILE_SIZE));

  const tiles = [];
  for (let tx = minTx; tx <= maxTx; tx++) {
    const wrappedX = ((tx % numTiles) + numTiles) % numTiles;
    for (let ty = minTy; ty <= maxTy; ty++) {
      tiles.push({
        key: `${zoom}-${tx}-${ty}`,
        left: tx * TILE_SIZE - originX,
        top: ty * TILE_SIZE - originY,
        uri: `https://tile.openstreetmap.org/${zoom}/${wrappedX}/${ty}.png`,
      });
    }
  }

  return (
    <View style={s.mapCard}>
      <View
        style={s.mapViewport}
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout;
          if (width > 0 && height > 0) setSize({ width, height });
        }}
        {...panResponder.panHandlers}
      >
        {tiles.map((tile) => (
          <Image
            key={tile.key}
            source={{
              uri: tile.uri,
              headers: { "User-Agent": "CircleUp/1.0" },
            }}
            style={{
              position: "absolute",
              left: tile.left,
              top: tile.top,
              width: TILE_SIZE,
              height: TILE_SIZE,
            }}
            onError={() => setTileError(true)}
            contentFit="cover"
          />
        ))}
        {shares.map((item) => {
          if (!Number.isFinite(item.lat) || !Number.isFinite(item.lng))
            return null;
          const px = lngToWorldX(item.lng, zoom) - originX;
          const py = latToWorldY(item.lat, zoom) - originY;
          return (
            <Pressable
              key={item.id}
              onPress={() => {
                setCenter({ lat: item.lat, lng: item.lng });
                setZoom(15);
              }}
              style={[s.mapPinWrap, { left: px - 36, top: py - 16 }]}
            >
              <View
                style={[
                  s.mapPinCircle,
                  item.kind === "live" ? s.mapPinLive : s.mapPinStatic,
                ]}
              >
                <Text style={s.mapPinInitials}>{initials(item.name)}</Text>
              </View>
              <View style={s.mapPinLabel}>
                <Text style={s.mapPinLabelText} numberOfLines={1}>
                  {item.name}
                </Text>
              </View>
            </Pressable>
          );
        })}
        <View style={s.mapControls}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Zoom in"
            style={s.mapControlBtn}
            onPress={() => setZoom((z) => Math.min(18, z + 1))}
          >
            <Text style={s.mapControlText}>+</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Zoom out"
            style={s.mapControlBtn}
            onPress={() => setZoom((z) => Math.max(2, z - 1))}
          >
            <Text style={s.mapControlText}>−</Text>
          </Pressable>
        </View>
      </View>
      <View style={s.mapFooterBar}>
        <Text style={s.muted} numberOfLines={1}>
          {tileError
            ? `${center.lat.toFixed(4)}, ${center.lng.toFixed(4)}`
            : `© OpenStreetMap · ${shares.length} active`}
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() =>
            Linking.openURL(
              `https://www.openstreetmap.org/?mlat=${center.lat}&mlon=${center.lng}#map=${zoom}/${center.lat}/${center.lng}`,
            )
          }
        >
          <Text style={{ color: colors.link, fontSize: 13, fontWeight: "600" }}>
            Open full map
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

function formatTime(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.valueOf())
    ? iso
    : d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function makeKey() {
  return (
    Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10)
  );
}

export function MobileLocation({ api, group, user, data, reload, run, busy }) {
  const [durationSec, setDurationSec] = useState(3600);
  const [latText, setLatText] = useState("20.5937");
  const [lngText, setLngText] = useState("78.9629");
  const [note, setNote] = useState("");
  const [focusTarget, setFocusTarget] = useState(null);
  const [fitNonce, setFitNonce] = useState(0);
  const watchRef = useRef(null);

  const enabled = data
    ? data.enabled
    : Boolean(group.rules["feature.location_enabled"]);
  const shares = data?.shares || [];
  const myShares = shares.filter((item) => item.uid === user.id);
  const myLive = myShares.find((item) => item.kind === "live");

  useEffect(() => {
    let mounted = true;
    Location.getForegroundPermissionsAsync()
      .then((perm) => {
        if (!mounted || perm.status !== "granted") return null;
        return Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
      })
      .then((pos) => {
        if (!mounted || !pos) return;
        setLatText(String(Number(pos.coords.latitude.toFixed(6))));
        setLngText(String(Number(pos.coords.longitude.toFixed(6))));
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [group.id]);

  useEffect(() => {
    if (!enabled || !myLive) {
      watchRef.current?.remove();
      watchRef.current = null;
      return;
    }
    let mounted = true;
    Location.getForegroundPermissionsAsync()
      .then((perm) => {
        if (!mounted || perm.status !== "granted") return null;
        return Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.Balanced,
            timeInterval: 15000,
            distanceInterval: 25,
          },
          (pos) => {
            if (!mounted) return;
            api
              .request("/groups/" + group.id + "/location", "POST", {
                shareId: myLive.id,
                kind: "live",
                lat: pos.coords.latitude,
                lng: pos.coords.longitude,
              })
              .catch(() => {});
          },
        );
      })
      .then((sub) => {
        if (mounted) watchRef.current = sub;
        else sub?.remove();
      })
      .catch(() => {});
    return () => {
      mounted = false;
      watchRef.current?.remove();
      watchRef.current = null;
    };
  }, [enabled, myLive?.id, group.id]);

  async function resolveCoords() {
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status === "granted") {
        const pos = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        setLatText(String(lat));
        setLngText(String(lng));
        setNote("");
        return { lat, lng };
      }
      setNote("Location permission denied; using entered coordinates.");
    } catch {
      setNote("Device GPS unavailable; using entered coordinates.");
    }
    return { lat: Number(latText), lng: Number(lngText) };
  }

  function share(kind) {
    run(async () => {
      const coords = await resolveCoords();
      await api.request("/groups/" + group.id + "/location", "POST", {
        kind,
        lat: coords.lat,
        lng: coords.lng,
        ...(kind === "live" ? { durationSec } : {}),
        ...(kind === "live" && myLive ? { shareId: myLive.id } : {}),
      });
      await reload();
    });
  }

  if (!enabled) {
    return (
      <View style={s.card}>
        <Text style={s.title}>Map</Text>
        <Text style={s.muted}>
          Location sharing is disabled by policy for {group.name}.
        </Text>
      </View>
    );
  }

  return (
    <View style={{ gap: 12 }}>
      <View style={s.between}>
        <Text style={s.title}>Map & location</Text>
        {shares.length > 0 && (
          <Pressable
            accessibilityRole="button"
            style={s.btnOutline}
            onPress={() => setFitNonce((n) => n + 1)}
          >
            <Text style={{ color: colors.link, fontSize: 13 }}>
              Show all ({shares.length})
            </Text>
          </Pressable>
        )}
      </View>
      <MobileMapView
        shares={shares}
        centerLat={Number(latText)}
        centerLng={Number(lngText)}
        focusTarget={focusTarget}
        fitNonce={fitNonce}
      />
      <View style={s.card}>
        <Text style={s.text}>Audience: Members of {group.name}</Text>
        {myShares[0] && (
          <Text style={s.muted}>
            Ends {formatTime(myShares[0].expiresAt)} (
            {myShares[0].kind === "live" ? "Live sharing" : "One-time pin"})
          </Text>
        )}
        {myShares.length > 0 && (
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            style={s.btnDanger}
            onPress={() =>
              run(async () => {
                await api.request(
                  "/groups/" + group.id + "/location/stop",
                  "POST",
                  {},
                );
                await reload();
              })
            }
          >
            <Text style={{ color: colors.dangerText, fontSize: 16 }}>
              Stop sharing
            </Text>
          </Pressable>
        )}
      </View>

      {!group.locked && (
        <View style={s.card}>
          <Text style={s.muted}>Duration</Text>
          <View style={{ flexDirection: "row", gap: 8 }}>
            {[
              [900, "15m"],
              [3600, "1h"],
              [28800, "8h"],
            ].map(([sec, label]) => (
              <Pressable
                key={sec}
                style={durationSec === sec ? s.btn : s.btnOutline}
                onPress={() => setDurationSec(sec)}
              >
                <Text
                  style={{ color: durationSec === sec ? "white" : colors.link }}
                >
                  {label}
                </Text>
              </Pressable>
            ))}
          </View>
          <TextInput
            placeholderTextColor={colors.mutedText}
            accessibilityLabel="Latitude"
            style={s.input}
            value={latText}
            onChangeText={setLatText}
            keyboardType="numeric"
          />
          <TextInput
            placeholderTextColor={colors.mutedText}
            accessibilityLabel="Longitude"
            style={s.input}
            value={lngText}
            onChangeText={setLngText}
            keyboardType="numeric"
          />
          {Boolean(note) && <Text style={s.muted}>{note}</Text>}
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            style={s.btn}
            onPress={() => share("live")}
          >
            <Text style={{ color: "white", fontSize: 16 }}>
              {myLive ? "Update live location" : "Share live location"}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            style={s.btnOutline}
            onPress={() => share("pin")}
          >
            <Text style={{ color: colors.link, fontSize: 16 }}>
              Share one-time pin (24h)
            </Text>
          </Pressable>
        </View>
      )}

      {shares.map((item) => (
        <Pressable
          key={item.id}
          style={s.row}
          onPress={() =>
            setFocusTarget({
              id: item.id,
              lat: item.lat,
              lng: item.lng,
              at: Date.now(),
            })
          }
        >
          <View style={s.between}>
            <Text style={s.text}>
              {item.name}
              {item.uid === user.id ? " (you)" : ""} ·{" "}
              {item.kind === "live" ? "Live" : "One-time pin"}
            </Text>
            <Text style={{ color: colors.link, fontSize: 13 }}>Focus</Text>
          </View>
          <Text style={s.muted}>
            {item.lat.toFixed(4)}, {item.lng.toFixed(4)} · Updated{" "}
            {formatTime(item.updatedAt)} · Ends {formatTime(item.expiresAt)}
          </Text>
        </Pressable>
      ))}
      {!shares.length && <Text style={s.muted}>No active locations.</Text>}
    </View>
  );
}

export function MobileAlbum({
  api,
  base,
  group,
  user,
  data,
  reload,
  run,
  busy,
}) {
  const [selected, setSelected] = useState(null);
  const [failedAssets, setFailedAssets] = useState([]);
  const [uploadProgress, setUploadProgress] = useState("");

  const enabled = data
    ? data.enabled
    : Boolean(group.rules["feature.images_enabled"]);
  const photos = data?.photos || [];
  const used = data?.storageUsedBytes ?? group.storage_used_bytes ?? "0";
  const maxTotal =
    data?.maxGroupStorageBytes ??
    String(group.rules["media.max_group_storage_bytes"]);

  async function uploadSingleAsset(asset) {
    const response = await fetch(asset.uri);
    const blob = await response.blob();
    const contentType = asset.mimeType || blob.type || "image/jpeg";
    const presigned = await api.request(
      "/groups/" + group.id + "/photos/presign",
      "POST",
      {
        filename: asset.fileName || "photo.jpg",
        contentType,
        sizeBytes: asset.fileSize || blob.size,
      },
    );
    await api.upload(presigned.uploadUrl, blob, contentType);
    await api.request("/groups/" + group.id + "/photos/confirm", "POST", {
      reservationId: presigned.reservationId,
    });
  }

  async function uploadAssets(assets) {
    setFailedAssets([]);
    const failures = [];
    let firstError = null;
    try {
      for (let i = 0; i < assets.length; i++) {
        setUploadProgress(
          assets.length > 1
            ? `Uploading ${i + 1} of ${assets.length} photos…`
            : "Uploading photo…",
        );
        try {
          await uploadSingleAsset(assets[i]);
        } catch (err) {
          failures.push(assets[i]);
          if (!firstError) firstError = err;
        }
      }
      await reload();
      if (failures.length) {
        setFailedAssets(failures);
        throw firstError;
      }
    } finally {
      setUploadProgress("");
    }
  }

  function pickAndUpload() {
    run(async () => {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsMultipleSelection: true,
        selectionLimit: 0,
        quality: 0.9,
      });
      if (res.canceled || !res.assets?.length) return;
      await uploadAssets(res.assets);
    });
  }

  return (
    <View style={{ gap: 12 }}>
      <Text style={s.title}>Album</Text>
      <Text style={s.muted}>
        Storage: {formatBytes(used)} of {formatBytes(maxTotal)}
      </Text>
      {!enabled && (
        <Text style={s.muted}>Photo uploads are disabled by policy.</Text>
      )}
      {enabled && !group.locked && (
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          style={s.btn}
          onPress={pickAndUpload}
        >
          <Text style={{ color: "white", fontSize: 16 }}>Upload photos</Text>
        </Pressable>
      )}
      {Boolean(uploadProgress) && <Text style={s.muted}>{uploadProgress}</Text>}
      {failedAssets.length > 0 && (
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          style={s.btnOutline}
          onPress={() => run(() => uploadAssets(failedAssets))}
        >
          <Text style={{ color: colors.link, fontSize: 16 }}>
            Retry failed ({failedAssets.length})
          </Text>
        </Pressable>
      )}
      <View style={s.grid}>
        {photos.map((p) => (
          <Pressable key={p.id} style={s.tile} onPress={() => setSelected(p)}>
            <Image
              source={{ uri: base + p.thumbUrl }}
              style={{
                width: "100%",
                aspectRatio: p.width && p.height ? p.width / p.height : 1,
              }}
              contentFit="cover"
            />
          </Pressable>
        ))}
      </View>
      {!photos.length && <Text style={s.muted}>No photos shared yet.</Text>}

      <Modal visible={Boolean(selected)} animationType="slide">
        {selected && (
          <ScrollView contentContainerStyle={s.modalPage}>
            <View style={s.between}>
              <Text style={s.text}>{selected.filename}</Text>
              <Pressable style={s.btnOutline} onPress={() => setSelected(null)}>
                <Text style={{ color: colors.link }}>Close</Text>
              </Pressable>
            </View>
            <Image
              source={{ uri: base + selected.downloadUrl }}
              style={{ width: "100%", height: 360 }}
              contentFit="contain"
            />
            <Text style={s.muted}>
              Shared by {selected.uploaderName} ·{" "}
              {formatBytes(selected.sizeBytes)}
            </Text>
            <Pressable
              style={s.btn}
              onPress={() => Linking.openURL(base + selected.downloadUrl)}
            >
              <Text style={{ color: "white", fontSize: 16 }}>
                Download original
              </Text>
            </Pressable>
            {(selected.uploaderId === user.id || group.owner === user.id) &&
              !group.locked && (
                <Pressable
                  style={s.btnDanger}
                  onPress={() =>
                    Alert.alert("Delete photo?", selected.filename, [
                      { text: "Cancel" },
                      {
                        text: "Delete",
                        style: "destructive",
                        onPress: () =>
                          run(async () => {
                            await api.request(
                              "/groups/" + group.id + "/photos/" + selected.id,
                              "DELETE",
                            );
                            setSelected(null);
                            await reload();
                          }),
                      },
                    ])
                  }
                >
                  <Text style={{ color: colors.dangerText }}>Delete photo</Text>
                </Pressable>
              )}
          </ScrollView>
        )}
      </Modal>
    </View>
  );
}

function expenseDate(value) {
  const iso = value.replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00");
  return new Date(iso).toLocaleDateString();
}

export function MobileExpenses({ api, group, user, data, reload, run, busy }) {
  const [title, setTitle] = useState("");
  const [amountText, setAmountText] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [chosenPayer, setChosenPayer] = useState(user.id);
  const [payerPickerOpen, setPayerPickerOpen] = useState(false);
  const [splitType, setSplitType] = useState("equal");
  const [excludedIds, setExcludedIds] = useState(() => new Set());
  const [exactInputs, setExactInputs] = useState({});
  const [percentInputs, setPercentInputs] = useState({});
  const [idempotencyKey, setIdempotencyKey] = useState(makeKey);

  const enabled = data
    ? data.enabled
    : Boolean(group.rules["feature.expenses_enabled"]);
  const names = useMemo(
    () => new Map(group.members.map((m) => [m.id, m.name])),
    [group.members],
  );
  const transfers = data?.transfers || [];
  const expenses = data?.expenses || [];
  const settlements = data?.settlements || [];
  const payerId = names.has(chosenPayer) ? chosenPayer : user.id;
  const selectedMembers = useMemo(
    () => group.members.filter((member) => !excludedIds.has(member.id)),
    [group.members, excludedIds],
  );
  const myTransfer = transfers.find(
    (transfer) => transfer.fromUserId === user.id || transfer.toUserId === user.id,
  );
  let summary = "You have no outstanding balances.";
  if (myTransfer) {
    const amount = formatCents(myTransfer.amountCents, myTransfer.currency);
    summary = myTransfer.fromUserId === user.id
      ? `You owe ${names.get(myTransfer.toUserId) || "a member"} ${amount}`
      : `${names.get(myTransfer.fromUserId) || "A member"} owes you ${amount}`;
  }

  const preview = useMemo(() => {
    if (!amountText.trim()) return { splits: [], error: "" };
    try {
      const totalCents = parseMoneyToCents(amountText);
      const participants = selectedMembers.map((m) => {
        if (splitType === "exact") {
          const val = (exactInputs[m.id] || "0").trim();
          const cents =
            val === "0" || val === "0.00" || val === ""
              ? 0n
              : parseMoneyToCents(val);
          return { uid: m.id, amountCents: String(cents) };
        }
        if (splitType === "percent") {
          return {
            uid: m.id,
            bps: Math.round(Number(percentInputs[m.id] || 0) * 100),
          };
        }
        return { uid: m.id };
      });
      const splits = allocateExpense({ totalCents, splitType, participants });
      return { totalCents, participants, splits, error: "" };
    } catch (error) {
      return { splits: [], error: error.message };
    }
  }, [amountText, splitType, selectedMembers, exactInputs, percentInputs]);

  function toggleParticipant(id) {
    setExcludedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function confirmSettle(t) {
    const fromName = names.get(t.fromUserId) || "Member";
    const toName = names.get(t.toUserId) || "Member";
    const formatted = formatCents(t.amountCents, t.currency);
    const key = makeKey();
    Alert.alert(
      "Confirm settlement",
      `Record ${fromName} paying ${toName} ${formatted}?`,
      [
        { text: "Cancel" },
        {
          text: "Record payment",
          onPress: () =>
            run(async () => {
              await api.request(
                "/groups/" + group.id + "/settlements",
                "POST",
                {
                  fromUserId: t.fromUserId,
                  toUserId: t.toUserId,
                  currency: t.currency,
                  amountCents: t.amountCents,
                  idempotencyKey: key,
                },
              );
              await reload();
            }),
        },
      ],
    );
  }

  return (
    <View style={{ gap: 12 }}>
      <Text style={s.title}>Expenses</Text>
      <View style={s.card}>
        <Text style={s.text}>{summary}</Text>
      </View>
      <Text style={s.text} accessibilityRole="header">Who owes whom</Text>
      {transfers.map((t, i) => (
        <View key={i} style={[s.card, s.between]}>
          <Text style={s.text}>
            {names.get(t.fromUserId) || "Member"} owes{" "}
            {names.get(t.toUserId) || "Member"}{" "}
            {formatCents(t.amountCents, t.currency)}
          </Text>
          {enabled && !group.locked && (
            <Pressable
              style={s.btnOutline}
              disabled={busy}
              onPress={() => confirmSettle(t)}
            >
              <Text style={{ color: colors.link }}>Settle up</Text>
            </Pressable>
          )}
        </View>
      ))}
      {!transfers.length && <Text style={s.muted}>All settled up.</Text>}

      {!enabled && (
        <Text style={s.muted}>Expenses are disabled by policy.</Text>
      )}

      {enabled && !group.locked && (
        <View style={s.card}>
          <Text style={s.text}>Add expense</Text>
          <TextInput
            placeholderTextColor={colors.mutedText}
            accessibilityLabel="Expense description"
            style={s.input}
            maxLength={140}
            placeholder="Dinner"
            value={title}
            onChangeText={setTitle}
          />
          <TextInput
            placeholderTextColor={colors.mutedText}
            accessibilityLabel="Expense amount"
            style={s.input}
            placeholder="100.00"
            keyboardType="decimal-pad"
            value={amountText}
            onChangeText={setAmountText}
          />
          <Text style={s.muted}>Currency</Text>
          <View style={s.grid}>
            {["USD", "EUR", "GBP", "INR"].map((code) => (
              <Pressable
                key={code}
                accessibilityRole="radio"
                accessibilityState={{ checked: currency === code }}
                style={currency === code ? s.btn : s.btnOutline}
                onPress={() => setCurrency(code)}
              >
                <Text
                  style={{ color: currency === code ? "white" : colors.link }}
                >
                  {code}
                </Text>
              </Pressable>
            ))}
          </View>
          <Text style={s.muted}>Paid by</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Paid by ${names.get(payerId) || "you"}. Choose payer`}
            style={[s.input, s.between]}
            onPress={() => {
              Keyboard.dismiss();
              setPayerPickerOpen(true);
            }}
          >
            <Text style={s.text}>
              {names.get(payerId)}{payerId === user.id ? " (you)" : ""}
            </Text>
            <Text style={s.muted}>Change</Text>
          </Pressable>
          <Modal
            visible={payerPickerOpen}
            animationType="slide"
            presentationStyle="pageSheet"
            onRequestClose={() => setPayerPickerOpen(false)}
          >
            <SafeAreaView style={s.modalPage}>
              <View style={s.between}>
                <Text style={s.title} accessibilityRole="header">Who paid?</Text>
                <Pressable
                  accessibilityRole="button"
                  style={s.btnOutline}
                  onPress={() => setPayerPickerOpen(false)}
                >
                  <Text style={s.text}>Cancel</Text>
                </Pressable>
              </View>
              <ScrollView contentContainerStyle={s.payerList}>
                {group.members.map((member) => (
                  <Pressable
                    key={member.id}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: member.id === payerId }}
                    style={member.id === payerId ? s.btn : s.btnOutline}
                    onPress={() => {
                      setChosenPayer(member.id);
                      setPayerPickerOpen(false);
                    }}
                  >
                    <Text style={s.text}>
                      {member.name}{member.id === user.id ? " (you)" : ""}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
            </SafeAreaView>
          </Modal>
          <Text style={s.muted}>Split method</Text>
          <View style={s.grid}>
            {[
              ["equal", "Equal"],
              ["exact", "Exact amounts"],
              ["percent", "Percentages"],
            ].map(([mode, label]) => (
              <Pressable
                key={mode}
                accessibilityRole="radio"
                accessibilityState={{ checked: splitType === mode }}
                style={splitType === mode ? s.btn : s.btnOutline}
                onPress={() => setSplitType(mode)}
              >
                <Text
                  style={{ color: splitType === mode ? "white" : colors.link }}
                >
                  {label}
                </Text>
              </Pressable>
            ))}
          </View>
          <Text style={s.text} accessibilityRole="header">
            Participants ({selectedMembers.length} of {group.members.length})
          </Text>
          {group.members.map((member) => {
            const checked = !excludedIds.has(member.id);
            const exact = splitType === "exact";
            return (
              <View key={member.id} style={s.between}>
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked }}
                  style={s.participant}
                  onPress={() => toggleParticipant(member.id)}
                >
                  <View style={[s.checkbox, checked && s.checked]}>
                    {checked && <Text style={s.text}>✓</Text>}
                  </View>
                  <Text style={[s.text, s.memberName]}>
                    {member.name}{member.id === user.id ? " (you)" : ""}
                  </Text>
                </Pressable>
                {checked && splitType !== "equal" && (
                  <TextInput
                    accessibilityLabel={`${exact ? "Exact" : "Percentage"} share for ${member.name}`}
                    placeholderTextColor={colors.mutedText}
                    style={[s.input, s.shareInput]}
                    keyboardType="decimal-pad"
                    placeholder={exact ? "0.00" : "50%"}
                    value={(exact ? exactInputs : percentInputs)[member.id] || ""}
                    onChangeText={(value) => {
                      const setInputs = exact ? setExactInputs : setPercentInputs;
                      setInputs((current) => ({ ...current, [member.id]: value }));
                    }}
                  />
                )}
              </View>
            );
          })}
          {Boolean(preview.error) && (
            <Text style={{ color: colors.dangerText }}>{preview.error}</Text>
          )}
          {preview.splits.map((split) => (
            <View key={split.uid} style={s.between}>
              <Text style={s.muted}>{names.get(split.uid) || "Member"}</Text>
              <Text style={s.text}>
                {formatCents(split.amountCents, currency)}
              </Text>
            </View>
          ))}
          <Pressable
            accessibilityRole="button"
            disabled={busy || !title.trim() || !preview.splits.length}
            style={s.btn}
            onPress={() =>
              run(async () => {
                await api.request("/groups/" + group.id + "/expenses", "POST", {
                  title,
                  currency,
                  totalCents: String(preview.totalCents),
                  splitType,
                  payerId,
                  idempotencyKey,
                  participants: preview.participants,
                });
                setTitle("");
                setAmountText("");
                setExactInputs({});
                setPercentInputs({});
                setIdempotencyKey(makeKey());
                await reload();
              })
            }
          >
            <Text style={{ color: "white", fontSize: 16 }}>Save expense</Text>
          </Pressable>
        </View>
      )}

      <Text style={s.text} accessibilityRole="header">Ledger</Text>
      {!expenses.length && <Text style={s.muted}>No expenses recorded yet.</Text>}
      {expenses.map((ex) => (
        <View key={ex.id} style={[s.row, s.between]}>
          <View>
            <Text style={s.text}>{ex.title}</Text>
            <Text style={s.muted}>
              Paid by {ex.payerName} · {expenseDate(ex.createdAt)} · {ex.splitType}
            </Text>
          </View>
          <Text style={s.text}>{formatCents(ex.totalCents, ex.currency)}</Text>
        </View>
      ))}
      {settlements.length > 0 && (
        <>
          <Text style={s.text} accessibilityRole="header">Recorded settlements</Text>
          {settlements.map((settlement) => (
            <View key={settlement.id} style={[s.row, s.between]}>
              <View style={s.memberName}>
                <Text style={s.text}>{settlement.fromName} paid {settlement.toName}</Text>
                <Text style={s.muted}>{expenseDate(settlement.settledAt)}</Text>
              </View>
              <Text style={s.text}>{formatCents(settlement.amountCents, settlement.currency)}</Text>
            </View>
          ))}
        </>
      )}
    </View>
  );
}
