# OpenStreetMap (OSM) Tile Setup (replaces Google Maps API)

CircleUp uses **OpenStreetMap raster tiles** on both Web and Mobile—no Google Cloud billing account, paid map SDK, or Google Maps API key is required.

## Architecture
- **Web (`apps/web`)**: Leaflet (`leaflet`) loaded dynamically with `ssr: false` in `apps/web/src/features/location/osm-map.tsx`.
  - Tile URL: `https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png`
  - Dark-theme invert filter applied on `.leaflet-tile-pane` to match CircleUp's dark-slate web UI.
  - Uses browser `navigator.geolocation` (`getCurrentPosition` with high→low accuracy fallback and `watchPosition`) with manual coordinate entry fallback.
- **Mobile (`apps/mobile`)**: Lightweight Web Mercator raster tile viewer (`apps/mobile/src/features/location/osm-tile-map.tsx`) using `expo-image` and `PanResponder`.
  - Tile URL: `https://tile.openstreetmap.org/{z}/{x}/{y}.png` with `User-Agent: CircleUp/1.0`.
  - Attribution footer links to `https://www.openstreetmap.org/` for the full interactive map.
  - Uses `expo-location` (`requestForegroundPermissionsAsync`, `getCurrentPositionAsync`, `watchPositionAsync`) with manual coordinate entry fallback.

## Fair-Use Policy
OpenStreetMap's public tile servers (`tile.openstreetmap.org`) are intended for light development and modest traffic.
- Always keep the visible **© OpenStreetMap contributors** attribution.
- Keep the explicit app `User-Agent` header (`CircleUp/1.0`) on mobile tile requests.
- For heavy production traffic, switch the tile URL to a self-hosted tile server or commercial OSM provider (e.g., Stadia Maps, MapTiler, Protomaps).

## Recommended Places Note
CircleUp's recommended places feature (`CU-082` / `CU-143`) is backed by CircleUp's own PostgreSQL data rather than Google Places API. No Google Geocoding, Places, or Directions API replacement is currently required.
