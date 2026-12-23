import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { ConnectError } from '@connectrpc/connect';
import { rulesClient } from '../auth/grpc';

export interface MobileEffectiveConfigState {
  values: Record<string, unknown>;
  version: string;
  etag: string;
  pollIntervalMs: number;
  loading: boolean;
  error: string;
  lastSyncedAt: string;
  refresh: () => void;
  isFeatureEnabled: (feature: string, fallback?: boolean) => boolean;
  getInt: (key: string, fallback: number) => number;
}

const DEFAULT_POLL_MS = 60_000;

export function useEffectiveConfig(
  accessToken?: string,
  scope: { regionId?: string; organizationId?: string } = {},
): MobileEffectiveConfigState {
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [version, setVersion] = useState('');
  const [etag, setEtag] = useState('');
  const [pollIntervalMs, setPollIntervalMs] = useState(DEFAULT_POLL_MS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastSyncedAt, setLastSyncedAt] = useState('');
  const [tick, setTick] = useState(0);

  const versionRef = useRef('');
  const etagRef = useRef('');
  versionRef.current = version;
  etagRef.current = etag;

  const refresh = useCallback(() => setTick(v => v + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let appState = AppState.currentState;

    async function poll() {
      try {
        const res = await rulesClient.getEffectiveConfiguration(
          {
            regionId: scope.regionId ?? '',
            organizationId: scope.organizationId ?? '',
            conditional:
              etagRef.current || versionRef.current
                ? { ifNoneMatch: etagRef.current, ifVersion: versionRef.current }
                : undefined,
          },
          {
            signal: controller.signal,
            headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
          },
        );
        if (controller.signal.aborted) return;

        const nextInterval = Math.max(5_000, Math.min(300_000, res.pollIntervalMs || DEFAULT_POLL_MS));
        setPollIntervalMs(nextInterval);
        setLastSyncedAt(new Date().toISOString());
        setError('');

        if (res.version) {
          setVersion(res.version.version);
          setEtag(res.version.etag);
        }
        if (!res.notModified) {
          const parsed: Record<string, unknown> = {};
          for (const entry of res.rules) {
            try {
              parsed[entry.key] = JSON.parse(entry.valueJson);
            } catch {
              // Ignore malformed entries without discarding valid rules.
            }
          }
          setValues(parsed);
        }
        setLoading(false);
        timer = setTimeout(() => {
          if (appState === 'active') {
            void poll();
          }
        }, nextInterval);
      } catch (reason) {
        if (controller.signal.aborted) return;
        setError(ConnectError.from(reason).rawMessage);
        setLoading(false);
        timer = setTimeout(() => void poll(), DEFAULT_POLL_MS);
      }
    }

    void poll();
    const subscription = AppState.addEventListener('change', nextState => {
      appState = nextState;
      if (nextState === 'active') {
        void poll();
      }
    });

    return () => {
      controller.abort();
      if (timer) clearTimeout(timer);
      subscription.remove();
    };
  }, [accessToken, scope.organizationId, scope.regionId, tick]);

  const isFeatureEnabled = useCallback(
    (feature: string, fallback = true) => {
      const value = values[`features.${feature}.enabled`];
      return typeof value === 'boolean' ? value : fallback;
    },
    [values],
  );

  const getInt = useCallback(
    (key: string, fallback: number) => {
      const value = values[key];
      return typeof value === 'number' && Number.isInteger(value) ? value : fallback;
    },
    [values],
  );

  return {
    values,
    version,
    etag,
    pollIntervalMs,
    loading,
    error,
    lastSyncedAt,
    refresh,
    isFeatureEnabled,
    getInt,
  };
}
