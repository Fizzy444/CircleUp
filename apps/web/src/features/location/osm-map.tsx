'use client';

import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import styles from '../features.module.css';

export interface OsmMapMarker {
  id: string;
  label: string;
  subtitle?: string;
  latitude: number;
  longitude: number;
  kind: 'live' | 'stale' | 'pin';
  initials: string;
}

export interface OsmMapFocusTarget {
  id: string;
  nonce: number;
}

const DEFAULT_CENTER: [number, number] = [13.0827, 80.2707];
const DEFAULT_ZOOM = 12;

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function buildMarkerIcon(marker: OsmMapMarker): L.DivIcon {
  const safeInitials = escapeHtml((marker.initials || '?').slice(0, 2).toUpperCase());
  const safeLabel = escapeHtml(marker.label);
  const variantClass =
    marker.kind === 'live'
      ? styles.osmPinLive
      : marker.kind === 'stale'
        ? styles.osmPinStale
        : styles.osmPinStatic;

  return L.divIcon({
    className: styles.osmDivIconReset,
    html: `<div class="${styles.osmPinCircle} ${variantClass}" title="${safeLabel}">${safeInitials}</div>`,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
    popupAnchor: [0, -18],
  });
}

function fitMarkers(map: L.Map, markers: OsmMapMarker[]): void {
  if (markers.length === 0) return;
  if (markers.length === 1) {
    const only = markers[0];
    if (only) map.setView([only.latitude, only.longitude], 14);
    return;
  }
  const bounds = L.latLngBounds(markers.map(m => [m.latitude, m.longitude] as [number, number]));
  map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 });
}

export function OsmMap({
  markers,
  fitAllSignal = 0,
  focusTarget,
  ariaLabel = 'Group locations map',
}: {
  markers: OsmMapMarker[];
  fitAllSignal?: number;
  focusTarget?: OsmMapFocusTarget;
  ariaLabel?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const markerInstancesRef = useRef<Map<string, L.Marker>>(new Map());
  const prevIdsSignatureRef = useRef('');
  const latestMarkersRef = useRef<OsmMapMarker[]>(markers);
  latestMarkersRef.current = markers;

  // Initialize Leaflet map once and keep it resized cleanly inside tabs/flex layouts.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const map = L.map(container, {
      center: DEFAULT_CENTER,
      zoom: DEFAULT_ZOOM,
      zoomControl: true,
      attributionControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    const layerGroup = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = layerGroup;

    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize();
    });
    resizeObserver.observe(container);

    const initialTimer = window.setTimeout(() => {
      map.invalidateSize();
    }, 150);

    return () => {
      window.clearTimeout(initialTimer);
      resizeObserver.disconnect();
      markerInstancesRef.current.clear();
      layerGroupRef.current = null;
      mapRef.current = null;
      map.remove();
    };
  }, []);

  // Reconcile markers & auto-fit bounds when the set of marker IDs changes.
  useEffect(() => {
    const map = mapRef.current;
    const layerGroup = layerGroupRef.current;
    if (!map || !layerGroup) return;

    layerGroup.clearLayers();
    const instances = new Map<string, L.Marker>();

    for (const marker of markers) {
      if (!Number.isFinite(marker.latitude) || !Number.isFinite(marker.longitude)) continue;
      const leafletMarker = L.marker([marker.latitude, marker.longitude], {
        icon: buildMarkerIcon(marker),
      });

      const statusLabel =
        marker.kind === 'live' ? 'Live' : marker.kind === 'stale' ? 'Stale' : 'Pinned location';
      const popupLines = [
        `<strong>${escapeHtml(marker.label)}</strong>`,
        `<div>${escapeHtml(statusLabel)}</div>`,
      ];
      if (marker.subtitle) {
        popupLines.push(`<div>${escapeHtml(marker.subtitle)}</div>`);
      }
      popupLines.push(
        `<div>${escapeHtml(`${marker.latitude.toFixed(5)}, ${marker.longitude.toFixed(5)}`)}</div>`,
      );
      leafletMarker.bindPopup(popupLines.join(''));
      leafletMarker.addTo(layerGroup);
      instances.set(marker.id, leafletMarker);
    }

    markerInstancesRef.current = instances;

    const signature = markers
      .map(m => m.id)
      .sort()
      .join('|');
    if (signature && signature !== prevIdsSignatureRef.current) {
      fitMarkers(map, markers);
      prevIdsSignatureRef.current = signature;
    } else if (!signature) {
      prevIdsSignatureRef.current = '';
    }
  }, [markers]);

  // Explicit "Fit all" trigger.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || fitAllSignal === 0) return;
    fitMarkers(map, latestMarkersRef.current);
  }, [fitAllSignal]);

  // Explicit focus/zoom to a marker and open its popup.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusTarget) return;
    const target = latestMarkersRef.current.find(m => m.id === focusTarget.id);
    if (!target) return;
    map.setView([target.latitude, target.longitude], Math.max(map.getZoom(), 15));
    const leafletMarker = markerInstancesRef.current.get(target.id);
    leafletMarker?.openPopup();
  }, [focusTarget]);

  return (
    <div
      ref={containerRef}
      className={styles.osmMapHost}
      role="region"
      aria-label={ariaLabel}
    />
  );
}
