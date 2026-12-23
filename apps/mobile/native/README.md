# CircleUp Native Background Location Reference Modules (CU-117)

This directory holds the native Android and iOS reference implementations for timed, user-consented background location sharing used by `apps/mobile/src/features/location/background-location.ts`.

## Files
- `android/CircleUpLocationService.kt`: Android `Service` running with an ongoing notification (`foregroundServiceType="location"`) while a sharing session is active.
- `ios/CircleUpLocationManager.swift`: iOS `CLLocationManagerDelegate` enabling `allowsBackgroundLocationUpdates` and `showsBackgroundLocationIndicator` with automatic stop when `expiresAt` passes.

## Permissions
Declared in `apps/mobile/app.json`:
- Android: `ACCESS_COARSE_LOCATION`, `ACCESS_FINE_LOCATION`, `ACCESS_BACKGROUND_LOCATION`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_LOCATION`, `POST_NOTIFICATIONS`, `CAMERA`, `RECORD_AUDIO`.
- iOS: `NSLocationWhenInUseUsageDescription`, `NSLocationAlwaysAndWhenInUseUsageDescription`, `NSMicrophoneUsageDescription`, `NSCameraUsageDescription`, `UIBackgroundModes: ["location", "audio", "voip"]`.

## Wiring into an Expo Dev Build
1. Run `npx expo prebuild` to generate `android/` and `ios/` projects (cannot run in Expo Go).
2. Register the React Native bridge module named `CircleUpBackgroundLocation` exposing `startForegroundTracking`, `stopForegroundTracking`, and `isTracking`.
3. Add `<service android:name="app.circleup.location.CircleUpLocationService" android:foregroundServiceType="location" android:exported="false" />` to `AndroidManifest.xml`.
4. Test background updates on physical Android and iOS devices while verifying the OS indicator remains visible until **Stop sharing** or session expiry.
