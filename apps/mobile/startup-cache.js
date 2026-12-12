import { File, Paths } from "expo-file-system";

const CACHE_FILENAME = "circleup-bootstrap-v1.json";

function cacheFile() {
  return new File(Paths.cache, CACHE_FILENAME);
}

/**
 * Read the last persisted signed-in workspace snapshot for the given API base URL.
 * @param {string} base
 */
export function readStartupCache(base) {
  try {
    const file = cacheFile();
    if (!file.exists) return null;
    const raw = file.textSync();
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.base !== base || !parsed.user?.id) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Persist the signed-in workspace snapshot so subsequent cold opens render immediately.
 * @param {string} base
 * @param {{ user: unknown, groups: unknown[], friendsData: unknown, dms: unknown[] }} snapshot
 */
export function writeStartupCache(base, snapshot) {
  try {
    if (!snapshot?.user?.id) return;
    const file = cacheFile();
    if (!file.exists) file.create({ intermediates: true, overwrite: true });
    file.write(
      JSON.stringify({
        base,
        savedAt: Date.now(),
        user: snapshot.user,
        groups: snapshot.groups ?? [],
        friendsData: snapshot.friendsData ?? {
          friends: [],
          incoming: [],
          outgoing: [],
        },
        dms: snapshot.dms ?? [],
      }),
    );
  } catch {}
}

/**
 * Remove any cached signed-in workspace snapshot on logout or session expiry.
 */
export function clearStartupCache() {
  try {
    const file = cacheFile();
    if (file.exists) file.delete();
  } catch {}
}
