import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Linking,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { Image } from 'expo-image';
import { mobileColors } from '../mobile-styles';

export interface OsmTileMarker {
  id: string;
  label: string;
  subtitle?: string;
  latitude: number;
  longitude: number;
  kind: 'live' | 'stale' | 'pin';
  initials: string;
}

export interface OsmTileFocusTarget {
  id: string;
  nonce: number;
}

const TILE_SIZE = 256;
const MIN_ZOOM = 2;
const MAX_ZOOM = 18;
const DEFAULT_LAT = 13.0827;
const DEFAULT_LNG = 80.2707;
const DEFAULT_ZOOM = 12;
const OSM_USER_AGENT = 'CircleUp/1.0';

function clampLat(lat: number): number {
  return Math.max(-85.0511, Math.min(85.0511, lat));
}

function clampZoom(zoom: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(zoom)));
}

function wrapLng(lng: number): number {
  let value = lng;
  while (value < -180) value += 360;
  while (value > 180) value -= 360;
  return value;
}

function lngToWorldX(lng: number, zoom: number): number {
  return ((lng + 180) / 360) * TILE_SIZE * 2 ** zoom;
}

function latToWorldY(lat: number, zoom: number): number {
  const rad = (clampLat(lat) * Math.PI) / 180;
  const n = Math.log(Math.tan(Math.PI / 4 + rad / 2));
  return ((1 - n / Math.PI) / 2) * TILE_SIZE * 2 ** zoom;
}

function worldXToLng(worldX: number, zoom: number): number {
  return wrapLng((worldX / (TILE_SIZE * 2 ** zoom)) * 360 - 180);
}

function worldYToLat(worldY: number, zoom: number): number {
  const n = Math.PI - (2 * Math.PI * worldY) / (TILE_SIZE * 2 ** zoom);
  return clampLat((180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))));
}

function computeFitView(
  markers: OsmTileMarker[],
  width: number,
  height: number,
): { lat: number; lng: number; zoom: number } {
  if (markers.length === 0) {
    return { lat: DEFAULT_LAT, lng: DEFAULT_LNG, zoom: DEFAULT_ZOOM };
  }
  if (markers.length === 1 && markers[0]) {
    return { lat: clampLat(markers[0].latitude), lng: wrapLng(markers[0].longitude), zoom: 14 };
  }

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const m of markers) {
    if (!Number.isFinite(m.latitude) || !Number.isFinite(m.longitude)) continue;
    minLat = Math.min(minLat, m.latitude);
    maxLat = Math.max(maxLat, m.latitude);
    minLng = Math.min(minLng, m.longitude);
    maxLng = Math.max(maxLng, m.longitude);
  }
  if (!Number.isFinite(minLat)) {
    return { lat: DEFAULT_LAT, lng: DEFAULT_LNG, zoom: DEFAULT_ZOOM };
  }

  const centerLat = clampLat((minLat + maxLat) / 2);
  const centerLng = wrapLng((minLng + maxLng) / 2);
  const usableW = Math.max(120, width - 64);
  const usableH = Math.max(120, height - 64);

  for (let z = 16; z >= MIN_ZOOM; z--) {
    const dx = Math.abs(lngToWorldX(maxLng, z) - lngToWorldX(minLng, z));
    const dy = Math.abs(latToWorldY(minLat, z) - latToWorldY(maxLat, z));
    if (dx <= usableW && dy <= usableH) {
      return { lat: centerLat, lng: centerLng, zoom: z };
    }
  }
  return { lat: centerLat, lng: centerLng, zoom: MIN_ZOOM };
}

export function OsmTileMap({
  markers,
  fitAllSignal = 0,
  focusTarget,
  liveCount = 0,
  pinCount = 0,
}: {
  markers: OsmTileMarker[];
  fitAllSignal?: number;
  focusTarget?: OsmTileFocusTarget;
  liveCount?: number;
  pinCount?: number;
}) {
  const [size, setSize] = useState({ width: 320, height: 240 });
  const [center, setCenter] = useState({ lat: DEFAULT_LAT, lng: DEFAULT_LNG });
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  const [panDelta, setPanDelta] = useState({ dx: 0, dy: 0 });
  const [tileErrors, setTileErrors] = useState(0);
  const [selectedId, setSelectedId] = useState<string>();

  const centerRef = useRef(center);
  const zoomRef = useRef(zoom);
  const markersRef = useRef(markers);
  const sizeRef = useRef(size);
  const prevSignatureRef = useRef('');

  centerRef.current = center;
  zoomRef.current = zoom;
  markersRef.current = markers;
  sizeRef.current = size;

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_evt, g) => Math.abs(g.dx) > 4 || Math.abs(g.dy) > 4,
        onPanResponderMove: (_evt, g) => {
          setPanDelta({ dx: g.dx, dy: g.dy });
        },
        onPanResponderRelease: (_evt, g) => {
          const z = zoomRef.current;
          const nextWorldX = lngToWorldX(centerRef.current.lng, z) - g.dx;
          const nextWorldY = latToWorldY(centerRef.current.lat, z) - g.dy;
          const maxWorld = TILE_SIZE * 2 ** z;
          setCenter({
            lat: worldYToLat(Math.max(0, Math.min(maxWorld, nextWorldY)), z),
            lng: worldXToLng(nextWorldX, z),
          });
          setPanDelta({ dx: 0, dy: 0 });
        },
        onPanResponderTerminate: () => {
          setPanDelta({ dx: 0, dy: 0 });
        },
      }),
    [],
  );

  const fitAll = useCallback(() => {
    const view = computeFitView(markersRef.current, sizeRef.current.width, sizeRef.current.height);
    setCenter({ lat: view.lat, lng: view.lng });
    setZoom(view.zoom);
    setPanDelta({ dx: 0, dy: 0 });
  }, []);

  // Auto-fit when marker IDs change.
  useEffect(() => {
    const signature = markers
      .map(m => m.id)
      .sort()
      .join('|');
    if (signature && signature !== prevSignatureRef.current) {
      const view = computeFitView(markers, size.width, size.height);
      setCenter({ lat: view.lat, lng: view.lng });
      setZoom(view.zoom);
      prevSignatureRef.current = signature;
    } else if (!signature) {
      prevSignatureRef.current = '';
    }
  }, [markers, size.height, size.width]);

  // Explicit "Fit all" trigger.
  useEffect(() => {
    if (fitAllSignal > 0) fitAll();
  }, [fitAll, fitAllSignal]);

  // Explicit focus trigger.
  useEffect(() => {
    if (!focusTarget) return;
    const match = markersRef.current.find(m => m.id === focusTarget.id);
    if (!match) return;
    setSelectedId(match.id);
    setCenter({ lat: clampLat(match.latitude), lng: wrapLng(match.longitude) });
    setZoom(prev => clampZoom(Math.max(prev, 15)));
  }, [focusTarget]);

  const onLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    if (width > 0 && height > 0) {
      setSize({ width, height });
    }
  }, []);

  const worldCenterX = lngToWorldX(center.lng, zoom) - panDelta.dx;
  const worldCenterY = latToWorldY(center.lat, zoom) - panDelta.dy;
  const originX = worldCenterX - size.width / 2;
  const originY = worldCenterY - size.height / 2;
  const tileCount = 2 ** zoom;

  const minTx = Math.floor(originX / TILE_SIZE);
  const maxTx = Math.floor((originX + size.width) / TILE_SIZE);
  const minTy = Math.max(0, Math.floor(originY / TILE_SIZE));
  const maxTy = Math.min(tileCount - 1, Math.floor((originY + size.height) / TILE_SIZE));

  const tiles: { key: string; uri: string; left: number; top: number }[] = [];
  for (let tx = minTx; tx <= maxTx; tx++) {
    const wrappedX = ((tx % tileCount) + tileCount) % tileCount;
    for (let ty = minTy; ty <= maxTy; ty++) {
      tiles.push({
        key: `${zoom}-${tx}-${ty}`,
        uri: `https://tile.openstreetmap.org/${zoom}/${wrappedX}/${ty}.png`,
        left: tx * TILE_SIZE - originX,
        top: ty * TILE_SIZE - originY,
      });
    }
  }

  const selectedMarker = markers.find(m => m.id === selectedId);

  function openExternalOsm() {
    const lat = center.lat.toFixed(5);
    const lng = center.lng.toFixed(5);
    const url = `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=${zoom}/${lat}/${lng}`;
    void Linking.openURL(url);
  }

  return (
    <View style={mapStyles.wrapper}>
      <View style={mapStyles.viewport} onLayout={onLayout} {...panResponder.panHandlers}>
        {tiles.map(tile => (
          <Image
            key={tile.key}
            source={{ uri: tile.uri, headers: { 'User-Agent': OSM_USER_AGENT } }}
            style={[mapStyles.tile, { left: tile.left, top: tile.top }]}
            contentFit="cover"
            onError={() => setTileErrors(prev => prev + 1)}
          />
        ))}

        {markers.map(marker => {
          if (!Number.isFinite(marker.latitude) || !Number.isFinite(marker.longitude)) return null;
          const px = lngToWorldX(marker.longitude, zoom) - originX;
          const py = latToWorldY(marker.latitude, zoom) - originY;
          if (px < -40 || px > size.width + 40 || py < -40 || py > size.height + 40) return null;

          const pinStyle =
            marker.kind === 'live'
              ? mapStyles.pinLive
              : marker.kind === 'stale'
                ? mapStyles.pinStale
                : mapStyles.pinStatic;

          return (
            <Pressable
              key={marker.id}
              accessibilityRole="button"
              accessibilityLabel={`Focus ${marker.label}`}
              onPress={() => {
                setSelectedId(marker.id);
                setCenter({ lat: clampLat(marker.latitude), lng: wrapLng(marker.longitude) });
                setZoom(prev => clampZoom(Math.max(prev, 15)));
              }}
              style={[mapStyles.pin, pinStyle, { left: px - 16, top: py - 16 }]}
            >
              <Text style={mapStyles.pinText}>{(marker.initials || '?').slice(0, 2).toUpperCase()}</Text>
            </Pressable>
          );
        })}

        <View style={mapStyles.zoomControls}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Zoom in"
            style={mapStyles.controlBtn}
            onPress={() => setZoom(z => clampZoom(z + 1))}
          >
            <Text style={mapStyles.controlText}>+</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Zoom out"
            style={mapStyles.controlBtn}
            onPress={() => setZoom(z => clampZoom(z - 1))}
          >
            <Text style={mapStyles.controlText}>−</Text>
          </Pressable>
          {markers.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Fit all markers"
              style={mapStyles.controlBtn}
              onPress={fitAll}
            >
              <Text style={mapStyles.controlSmallText}>Fit</Text>
            </Pressable>
          ) : null}
        </View>

        {tileErrors > 0 ? (
          <View style={mapStyles.fallbackBadge}>
            <Text style={mapStyles.fallbackText}>
              Tile unavailable · {center.lat.toFixed(4)}, {center.lng.toFixed(4)}
            </Text>
          </View>
        ) : null}

        {selectedMarker ? (
          <View style={mapStyles.callout}>
            <Text style={mapStyles.calloutTitle}>{selectedMarker.label}</Text>
            <Text style={mapStyles.calloutMeta}>
              {selectedMarker.subtitle ? `${selectedMarker.subtitle} · ` : ''}
              {selectedMarker.latitude.toFixed(4)}, {selectedMarker.longitude.toFixed(4)}
            </Text>
          </View>
        ) : null}
      </View>

      <View style={mapStyles.footer}>
        <Text style={mapStyles.attribution}>
          © OpenStreetMap · {liveCount} live, {pinCount} pins
        </Text>
        <Pressable accessibilityRole="link" onPress={openExternalOsm}>
          <Text style={mapStyles.externalLink}>Open full map</Text>
        </Pressable>
      </View>
    </View>
  );
}

const mapStyles = StyleSheet.create({
  wrapper: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: mobileColors.divider,
    overflow: 'hidden',
    backgroundColor: '#20242C',
  },
  viewport: {
    height: 260,
    width: '100%',
    position: 'relative',
    overflow: 'hidden',
    backgroundColor: '#242A34',
  },
  tile: {
    position: 'absolute',
    width: TILE_SIZE,
    height: TILE_SIZE,
  },
  pin: {
    position: 'absolute',
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  pinLive: { backgroundColor: mobileColors.live },
  pinStale: { backgroundColor: mobileColors.secondary, borderStyle: 'dashed' },
  pinStatic: { backgroundColor: mobileColors.primary },
  pinText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
  zoomControls: {
    position: 'absolute',
    right: 10,
    top: 10,
    gap: 6,
  },
  controlBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: 'rgba(30, 31, 34, 0.92)',
    borderWidth: 1,
    borderColor: mobileColors.divider,
    alignItems: 'center',
    justifyContent: 'center',
  },
  controlText: { color: mobileColors.ink, fontSize: 18, fontWeight: '700', lineHeight: 20 },
  controlSmallText: { color: mobileColors.ink, fontSize: 11, fontWeight: '700' },
  fallbackBadge: {
    position: 'absolute',
    left: 10,
    top: 10,
    backgroundColor: 'rgba(30, 31, 34, 0.9)',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  fallbackText: { color: mobileColors.body, fontSize: 11 },
  callout: {
    position: 'absolute',
    left: 10,
    right: 10,
    bottom: 10,
    backgroundColor: 'rgba(30, 31, 34, 0.95)',
    borderWidth: 1,
    borderColor: mobileColors.divider,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  calloutTitle: { color: mobileColors.ink, fontSize: 13, fontWeight: '700' },
  calloutMeta: { color: mobileColors.secondary, fontSize: 11 },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 9,
    backgroundColor: mobileColors.dock,
    borderTopWidth: 1,
    borderTopColor: mobileColors.divider,
  },
  attribution: { color: mobileColors.secondary, fontSize: 11 },
  externalLink: { color: mobileColors.link, fontSize: 12, fontWeight: '700' },
});
