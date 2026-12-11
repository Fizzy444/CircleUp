"use client";
import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

function initials(name) {
  return String(name || "?")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || "")
    .join("");
}

function escapeHtml(text) {
  return String(text || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export default function MapView({
  shares,
  centerLat,
  centerLng,
  focusTarget,
  fitNonce,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);
  const markersRef = useRef(new Map());
  const lastParticipantKeyRef = useRef("");

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [
        Number.isFinite(centerLat) ? centerLat : 20.5937,
        Number.isFinite(centerLng) ? centerLng : 78.9629,
      ],
      zoom: Number.isFinite(centerLat) ? 12 : 5,
      zoomControl: true,
      attributionControl: true,
    });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 19,
    }).addTo(map);
    const layer = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerRef.current = layer;

    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize();
    });
    resizeObserver.observe(containerRef.current);
    const timer = setTimeout(() => map.invalidateSize(), 150);

    return () => {
      clearTimeout(timer);
      resizeObserver.disconnect();
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
      markersRef.current.clear();
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    markersRef.current.clear();

    if (!shares.length) {
      lastParticipantKeyRef.current = "";
      if (Number.isFinite(centerLat) && Number.isFinite(centerLng)) {
        map.setView([centerLat, centerLng], 12);
      }
      map.invalidateSize();
      return;
    }

    const bounds = [];
    for (const s of shares) {
      if (!Number.isFinite(s.lat) || !Number.isFinite(s.lng)) continue;
      bounds.push([s.lat, s.lng]);
      const isLive = s.kind === "live";
      const icon = L.divIcon({
        className: "circleup-map-pin-wrap",
        html: `<div class="circleup-map-pin ${isLive ? "live" : "pin"}">${escapeHtml(initials(s.name))}</div>`,
        iconSize: [34, 34],
        iconAnchor: [17, 17],
      });
      const marker = L.marker([s.lat, s.lng], { icon });
      marker.bindPopup(
        `<strong>${escapeHtml(s.name)}</strong><br/>${isLive ? "Live sharing" : "One-time pin"}<br/>${s.lat.toFixed(5)}, ${s.lng.toFixed(5)}`,
      );
      marker.addTo(layer);
      markersRef.current.set(s.id, marker);
    }

    // Fit map bounds to cover all sharers when the set of sharers changes (or initial load)
    const participantKey = shares
      .map((s) => s.id)
      .sort()
      .join(",");
    if (participantKey !== lastParticipantKeyRef.current) {
      lastParticipantKeyRef.current = participantKey;
      if (bounds.length === 1) {
        map.setView(bounds[0], 15);
      } else if (bounds.length > 1) {
        map.fitBounds(bounds, { padding: [48, 48], maxZoom: 15 });
      }
    }
    map.invalidateSize();
  }, [shares, centerLat, centerLng]);

  // Explicit "Fit all" button trigger
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !fitNonce || !shares.length) return;
    const bounds = shares
      .filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lng))
      .map((s) => [s.lat, s.lng]);
    if (bounds.length === 1) {
      map.setView(bounds[0], 15);
    } else if (bounds.length > 1) {
      map.fitBounds(bounds, { padding: [48, 48], maxZoom: 15 });
    }
  }, [fitNonce]);

  // Explicit zoom-to-member click from the list
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusTarget) return;
    if (Number.isFinite(focusTarget.lat) && Number.isFinite(focusTarget.lng)) {
      map.setView([focusTarget.lat, focusTarget.lng], 16, { animate: true });
      const marker = markersRef.current.get(focusTarget.id);
      marker?.openPopup();
    }
  }, [focusTarget]);

  return (
    <div
      ref={containerRef}
      className="leafletContainer"
      aria-label={shares.length + " shared locations"}
    />
  );
}
