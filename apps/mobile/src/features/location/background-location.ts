import { NativeModules, Platform } from 'react-native';

export interface BackgroundLocationConfig {
  sessionId: string;
  groupId: string;
  intervalMs: number;
  notificationTitle: string;
  notificationBody: string;
  expiresAtIso: string;
}

export interface BackgroundLocationStatus {
  available: boolean;
  running: boolean;
  platform: 'android' | 'ios' | 'other';
  note: string;
}

interface NativeLocationBridge {
  startForegroundTracking(config: BackgroundLocationConfig): Promise<void>;
  stopForegroundTracking(): Promise<void>;
  isTracking(): Promise<boolean>;
}

const nativeBridge = (NativeModules as Record<string, unknown>).CircleUpBackgroundLocation as
  | NativeLocationBridge
  | undefined;

export function getBackgroundLocationAvailability(): BackgroundLocationStatus {
  const platform = Platform.OS === 'android' ? 'android' : Platform.OS === 'ios' ? 'ios' : 'other';
  if (nativeBridge) {
    return {
      available: true,
      running: false,
      platform,
      note: `Native ${platform} background location module connected.`,
    };
  }
  return {
    available: false,
    running: false,
    platform,
    note:
      'Running in Expo/JS fallback mode. Compile CircleUpLocationService.kt (Android) or CircleUpLocationManager.swift (iOS) in an Expo dev build for background tracking.',
  };
}

export async function startNativeBackgroundTracking(
  config: BackgroundLocationConfig,
): Promise<BackgroundLocationStatus> {
  const status = getBackgroundLocationAvailability();
  if (!nativeBridge) {
    return status;
  }
  await nativeBridge.startForegroundTracking(config);
  return { ...status, running: true };
}

export async function stopNativeBackgroundTracking(): Promise<BackgroundLocationStatus> {
  const status = getBackgroundLocationAvailability();
  if (!nativeBridge) {
    return status;
  }
  await nativeBridge.stopForegroundTracking();
  return { ...status, running: false };
}

export async function checkNativeBackgroundTracking(): Promise<boolean> {
  if (!nativeBridge) return false;
  return nativeBridge.isTracking();
}
