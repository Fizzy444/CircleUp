import { randomUUID } from "node:crypto";
import { one, rows } from "./db.js";
import { effective, enforceFeature, fail, groupFor } from "./policy.js";

export const LIVE_DURATIONS_SEC = [900, 3600, 28800];
export const PIN_TTL_SEC = 86400;

function validateCoordinates(lat, lng) {
  if (
    typeof lat !== "number" ||
    typeof lng !== "number" ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    fail(400, "Enter valid latitude and longitude coordinates.");
  }
}

export async function upsertLocation(db, liveHub, gid, user, body) {
  const { shareId, kind, lat, lng, durationSec } = body || {};
  if (!["live", "pin"].includes(kind)) {
    fail(400, "Choose live sharing or a one-time pin.");
  }
  validateCoordinates(lat, lng);

  let ttl = PIN_TTL_SEC;
  if (!shareId && kind === "live") {
    ttl = durationSec === undefined ? 3600 : durationSec;
    if (!LIVE_DURATIONS_SEC.includes(ttl)) {
      fail(400, "Choose a 15-minute, 1-hour, or 8-hour duration.");
    }
  }

  const saved = await db.transaction(async (tx) => {
    const group = await groupFor(tx, gid, user, false, true);
    await tx.query("LOCK TABLE rules IN SHARE MODE");
    const policy = await effective(tx, group);
    enforceFeature(
      policy,
      "feature.location_enabled",
      "Location sharing is disabled by policy.",
    );

    if (shareId) {
      const existing = await one(
        tx,
        "SELECT * FROM location_shares WHERE id=$1 AND gid=$2 AND uid=$3 FOR UPDATE",
        [shareId, gid, user.id],
      );
      if (!existing) fail(404, "Location share not found.");
      if (
        existing.stopped_at !== null ||
        new Date(existing.expires_at).getTime() <= Date.now()
      ) {
        fail(409, "This location share has ended and cannot be resumed.");
      }
      if (existing.kind !== "live") {
        fail(409, "One-time pins cannot be updated in place.");
      }
      return one(
        tx,
        `UPDATE location_shares
         SET lat=$2, lng=$3, updated_at=now()
         WHERE id=$1
         RETURNING id, gid, uid, kind, lat, lng, expires_at::text AS "expiresAt", updated_at::text AS "updatedAt"`,
        [shareId, lat, lng],
      );
    }

    await tx.query(
      "UPDATE location_shares SET stopped_at=now() WHERE gid=$1 AND uid=$2 AND kind=$3 AND stopped_at IS NULL",
      [gid, user.id, kind],
    );
    const expiresAt = new Date(Date.now() + ttl * 1000).toISOString();
    return one(
      tx,
      `INSERT INTO location_shares(id, gid, uid, kind, lat, lng, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz)
       RETURNING id, gid, uid, kind, lat, lng, expires_at::text AS "expiresAt", updated_at::text AS "updatedAt"`,
      [randomUUID(), gid, user.id, kind, lat, lng, expiresAt],
    );
  });

  const remainingSec = Math.max(
    1,
    Math.ceil((new Date(saved.expiresAt).getTime() - Date.now()) / 1000),
  );
  await liveHub.setCacheValue(
    `circleup:loc:${gid}:${user.id}:${saved.kind}`,
    saved,
    remainingSec,
  );
  await liveHub.publish("location_updated", gid);
  return saved;
}

export async function stopLocation(db, liveHub, gid, user, shareId) {
  await db.transaction(async (tx) => {
    await groupFor(tx, gid, user, false, false);
    if (shareId) {
      await tx.query(
        "UPDATE location_shares SET stopped_at=now() WHERE id=$1 AND gid=$2 AND uid=$3 AND stopped_at IS NULL",
        [shareId, gid, user.id],
      );
    } else {
      await tx.query(
        "UPDATE location_shares SET stopped_at=now() WHERE gid=$1 AND uid=$2 AND stopped_at IS NULL",
        [gid, user.id],
      );
    }
  });
  await Promise.all([
    liveHub.deleteCacheKey(`circleup:loc:${gid}:${user.id}:live`),
    liveHub.deleteCacheKey(`circleup:loc:${gid}:${user.id}:pin`),
  ]);
  await liveHub.publish("location_updated", gid);
  return { ok: true };
}

export function locationRoutes(app, db, liveHub) {
  liveHub.setMessageHandler(async (msg, user) => {
    if (typeof msg.gid !== "string" || !msg.gid) {
      fail(400, "Group identifier is required.");
    }
    if (msg.type === "location:update") {
      return upsertLocation(db, liveHub, msg.gid, user, msg);
    }
    if (msg.type === "location:stop") {
      return stopLocation(db, liveHub, msg.gid, user, msg.shareId);
    }
  });

  app.get("/groups/:id/locations", (req) =>
    db.transaction(async (tx) => {
      const group = await groupFor(tx, req.params.id, req.user);
      const policy = await effective(tx, group);
      if (!policy["feature.location_enabled"]) {
        return {
          enabled: false,
          audience: group.name,
          pinTtlSec: PIN_TTL_SEC,
          liveDurationsSec: LIVE_DURATIONS_SEC,
          shares: [],
        };
      }
      const shares = await rows(
        tx,
        `SELECT s.id, s.gid, s.uid, u.name, s.kind, s.lat, s.lng,
                s.expires_at::text AS "expiresAt", s.updated_at::text AS "updatedAt"
         FROM location_shares s
         JOIN members m ON m.gid=s.gid AND m.uid=s.uid
         JOIN users u ON u.id=s.uid AND NOT u.suspended
         WHERE s.gid=$1 AND s.stopped_at IS NULL AND s.expires_at > now()
         ORDER BY s.updated_at DESC, s.id`,
        [group.id],
      );
      return {
        enabled: true,
        audience: group.name,
        pinTtlSec: PIN_TTL_SEC,
        liveDurationsSec: LIVE_DURATIONS_SEC,
        shares,
      };
    }),
  );

  app.post("/groups/:id/location", (req) =>
    upsertLocation(db, liveHub, req.params.id, req.user, req.body),
  );

  app.post("/groups/:id/location/stop", (req) =>
    stopLocation(db, liveHub, req.params.id, req.user, req.body?.shareId),
  );
}
