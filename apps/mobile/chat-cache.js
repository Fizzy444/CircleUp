export const MESSAGE_PAGE_SIZE = 40;

export function createConversationCache(maxEntries = 8) {
  const entries = new Map();

  return {
    get(key) {
      return entries.get(key);
    },
    set(key, entry) {
      const { dm, messages, hasMore } = entry;
      const cachedMessages = messages?.slice(-MESSAGE_PAGE_SIZE);
      // DM details also contain the message page; keep only one cached copy.
      const dmDetails = dm ? { ...dm } : undefined;
      if (dmDetails) {
        delete dmDetails.messages;
        delete dmDetails.hasMore;
      }
      entries.set(key, {
        ...entry,
        dm: dmDetails,
        messages: cachedMessages,
        hasMore: Boolean(hasMore || messages?.length > MESSAGE_PAGE_SIZE),
      });
      if (entries.size > maxEntries) {
        entries.delete(entries.keys().next().value);
      }
    },
    touch(key) {
      const entry = entries.get(key);
      if (!entry) return;
      entries.delete(key);
      entries.set(key, entry);
    },
    delete: (key) => entries.delete(key),
    clear: () => entries.clear(),
  };
}

function compareMessages(left, right) {
  const leftTime = String(left.createdAt ?? "");
  const rightTime = String(right.createdAt ?? "");
  if (leftTime < rightTime) return -1;
  if (leftTime > rightTime) return 1;
  return String(left.id ?? "").localeCompare(String(right.id ?? ""));
}

export function mergeMessages(existing = [], incoming = []) {
  if (!incoming.length) return existing;
  if (!existing.length) return incoming;
  const byId = new Map();
  for (const message of existing) byId.set(message.id, message);
  for (const message of incoming) byId.set(message.id, message);
  return [...byId.values()].sort(compareMessages);
}

export function mergeLatest(existing = [], latest = [], hasMore = true) {
  if (!hasMore) return latest;
  if (!latest.length) return existing;
  if (!existing.length) return latest;
  const oldestLatest = latest[0];
  const newestLatest = latest[latest.length - 1];
  const kept = existing.filter(
    (message) =>
      compareMessages(message, oldestLatest) < 0 ||
      compareMessages(message, newestLatest) > 0,
  );
  return kept.length ? mergeMessages(kept, latest) : latest;
}
