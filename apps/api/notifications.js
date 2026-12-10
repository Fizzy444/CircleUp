import { rows } from "./db.js";
import { field } from "./policy.js";

export function pushDispatcher(url, token) {
  if (!url) return async () => {};
  return async (payload) => {
    const headers = { "Content-Type": "application/json" };
    if (token) headers.Authorization = "Bearer " + token;
    const response = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      throw new Error(`Push webhook returned ${response.status}`);
    }
  };
}

export async function notifyGroupMembers(
  db,
  deliverPush,
  { gid, excludeUid = "", type, title, body, data = {} },
) {
  if (!deliverPush) return;
  const targets = await rows(
    db,
    `SELECT p.uid, p.platform, p.token
     FROM push_tokens p
     JOIN members m ON m.uid=p.uid
     JOIN users u ON u.id=p.uid AND NOT u.suspended
     WHERE m.gid=$1 AND p.uid<>$2`,
    [gid, excludeUid],
  );
  if (!targets.length) return;
  await deliverPush({ type, gid, title, body, data, targets });
}

export function notificationRoutes(app, db) {
  app.post("/me/push-token", async (req) => {
    const { platform, token } = req.body || {};
    if (!["fcm", "apns", "expo", "web"].includes(platform)) {
      throw Object.assign(new Error("Unsupported push platform."), {
        statusCode: 400,
      });
    }
    const cleanToken = field(token, 512);
    await db.query(
      `INSERT INTO push_tokens(uid, platform, token, updated_at)
       VALUES ($1, $2, $3, now())
       ON CONFLICT(uid, token) DO UPDATE SET platform=excluded.platform, updated_at=now()`,
      [req.user.id, platform, cleanToken],
    );
    return { ok: true };
  });
}
