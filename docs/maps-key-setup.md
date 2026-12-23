# Google Cloud Maps Key Setup & Restrictions (CU-134)

Coordinate billing and project access with **Mantraa** (DevOps).

## 1. Google Cloud Project Setup
1. Create or select the team project `circleup-<env>` (separate keys for `dev`, `staging`, `prod`).
2. Link a billing account and configure a **budget alert** (recommended: \$10 / \$25 / \$50 thresholds).
3. Enable only required APIs:
   * **Maps JavaScript API** (Web `apps/web`)
   * **Maps SDK for Android** (Mobile Android `apps/mobile`)
   * **Maps SDK for iOS** (Mobile iOS `apps/mobile`)
   * **Places API (New)** *(optional — coordinate with Prakash for `CU-143` recommended places)*

## 2. Create & Restrict Separate Keys

Never reuse one unrestricted API key across web and mobile.

| Platform | Env Variable | Application Restriction | API Restriction |
|---|---|---|---|
| **Web (`apps/web`)** | `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` | HTTP referrers: `http://localhost:3001/*`, `https://<staging-domain>/*`, `https://<prod-domain>/*` | Maps JavaScript API |
| **Android (`apps/mobile`)** | `EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_KEY` | Package name `com.circleup.app` + SHA-1 fingerprint (dev debug & release keystore) | Maps SDK for Android |
| **iOS (`apps/mobile`)** | `EXPO_PUBLIC_GOOGLE_MAPS_IOS_KEY` | Bundle ID `com.circleup.app` | Maps SDK for iOS |

## 3. Local Development Without Billing / Key
* Both web (`apps/web/src/features/location/location-panel.tsx`) and mobile (`apps/mobile/src/features/location/location-screen.tsx`) include a clean **coordinate grid fallback map** so all live-sharing, marker freshness, stale status, and expiring-pin flows work locally even before a Google Maps key is added.
* When `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` is configured, enable Google Maps tiles using the restricted key.

## 4. Security Checklist
* Never commit real API keys into `.env.example`, Git, or screenshots.
* Store staging/prod keys in Secrets Manager (`CU-011`) and CI environment variables.
* Rotate immediately if a key appears in logs or public commits.
