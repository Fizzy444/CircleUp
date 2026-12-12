import * as SecureStore from "expo-secure-store";

const SESSION_KEY = "circleup-session";

let cachedSession;
let hydrated = false;
let pendingRead = null;

function readFromDisk() {
  if (hydrated) return Promise.resolve(cachedSession);
  if (!pendingRead) {
    pendingRead = SecureStore.getItemAsync(SESSION_KEY)
      .then((raw) => {
        cachedSession = raw ? JSON.parse(raw) : null;
        hydrated = true;
        return cachedSession;
      })
      .catch(() => {
        cachedSession = null;
        hydrated = true;
        return null;
      })
      .finally(() => {
        pendingRead = null;
      });
  }
  return pendingRead;
}

export function preloadSession() {
  return readFromDisk();
}

export function peekSession() {
  return hydrated ? cachedSession : undefined;
}

export const sessionStore = {
  get: readFromDisk,
  async set(value) {
    const next = value ?? null;
    cachedSession = next;
    hydrated = true;
    if (next) {
      await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(next));
    } else {
      await SecureStore.deleteItemAsync(SESSION_KEY);
    }
  },
};
