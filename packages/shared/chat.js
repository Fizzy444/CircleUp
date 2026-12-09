export const maxMessagePhotos = 4;
export const messageReactions = [
  { emoji: "👍", label: "Thumbs up" },
  { emoji: "❤️", label: "Heart" },
  { emoji: "😂", label: "Laugh" },
  { emoji: "😮", label: "Surprised" },
  { emoji: "🎉", label: "Celebrate" },
  { emoji: "🙌", label: "Raised hands" },
];

export function formatBytes(raw) {
  const bytes = Number(raw || 0);
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  if (bytes < 1024 * 1024 * 1024)
    return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  return (bytes / (1024 * 1024 * 1024)).toFixed(2) + " GB";
}

export function chatTimeline(messages, calls) {
  return [
    ...messages.map((message) => ({ ...message, kind: "message" })),
    ...(calls?.activeCalls ?? []).map((call) => ({ ...call, kind: "call" })),
    ...(calls?.history ?? []).map((call) => ({ ...call, kind: "call" })),
  ].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  );
}

export function callLogLabel(call, userId) {
  const missed = Boolean(
    call.endedAt &&
    call.startedBy !== userId &&
    !call.participants.some((participant) => participant.uid === userId),
  );
  if (missed) return { missed, label: "Missed call" };
  const seconds = Math.max(
    0,
    Math.floor(
      (new Date(call.endedAt).getTime() - new Date(call.createdAt).getTime()) /
        1000,
    ),
  );
  const duration =
    seconds < 60 ? seconds + "s" : Math.floor(seconds / 60) + "m";
  return {
    missed,
    label:
      call.startedByName +
      " started a call" +
      (call.endedAt ? " · " + duration : ""),
  };
}

export function initials(name) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase();
}
