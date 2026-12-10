import { randomUUID } from "node:crypto";
import { one, rows } from "./db.js";
import { contact, fail, field } from "./policy.js";
import { avatarUrlFor } from "./profile.js";

export async function areFriends(tx, uidA, uidB) {
  const existing = await one(
    tx,
    `SELECT id FROM friend_requests
     WHERE status='accepted'
       AND ((from_uid=$1 AND to_uid=$2) OR (from_uid=$2 AND to_uid=$1))`,
    [uidA, uidB],
  );
  return Boolean(existing);
}

export async function ensureDmThread(tx, uidA, uidB) {
  const [u1, u2] = uidA < uidB ? [uidA, uidB] : [uidB, uidA];
  const existing = await one(
    tx,
    "SELECT id, user1_id, user2_id FROM dm_threads WHERE user1_id=$1 AND user2_id=$2",
    [u1, u2],
  );
  if (existing) return existing;
  return one(
    tx,
    `INSERT INTO dm_threads(id, user1_id, user2_id)
     VALUES ($1, $2, $3)
     ON CONFLICT (user1_id, user2_id) DO UPDATE SET updated_at=dm_threads.updated_at
     RETURNING id, user1_id, user2_id`,
    [randomUUID(), u1, u2],
  );
}

export async function loadFriendsData(tx, uid) {
  const friendRows = await rows(
    tx,
    `SELECT u.id, u.name, u.status_text, u.avatar_color, u.avatar_key, u.avatar_version,
            fr.updated_at::text AS "since", t.id AS "dmThreadId"
     FROM friend_requests fr
     JOIN users u ON u.id = CASE WHEN fr.from_uid=$1 THEN fr.to_uid ELSE fr.from_uid END
     LEFT JOIN dm_threads t ON t.user1_id = LEAST(fr.from_uid, fr.to_uid)
                           AND t.user2_id = GREATEST(fr.from_uid, fr.to_uid)
     WHERE fr.status='accepted' AND (fr.from_uid=$1 OR fr.to_uid=$1) AND NOT u.suspended
     ORDER BY u.name, u.id`,
    [uid],
  );
  const friends = friendRows.map((u) => ({
    id: u.id,
    name: u.name,
    since: u.since,
    dmThreadId: u.dmThreadId,
    statusText: u.status_text || "",
    avatarColor: u.avatar_color || "",
    avatarUrl: avatarUrlFor(u),
  }));
  const incomingRows = await rows(
    tx,
    `SELECT fr.id, u.id AS "uid", u.name, u.avatar_color, u.avatar_key, u.avatar_version,
            fr.created_at::text AS "createdAt"
     FROM friend_requests fr
     JOIN users u ON u.id=fr.from_uid
     WHERE fr.to_uid=$1 AND fr.status='pending' AND NOT u.suspended
     ORDER BY fr.created_at DESC, fr.id ASC`,
    [uid],
  );
  const incoming = incomingRows.map((r) => ({
    id: r.id,
    uid: r.uid,
    name: r.name,
    createdAt: r.createdAt,
    avatarColor: r.avatar_color || "",
    avatarUrl: avatarUrlFor({ id: r.uid, avatar_key: r.avatar_key, avatar_version: r.avatar_version }),
  }));
  const outgoingRows = await rows(
    tx,
    `SELECT fr.id, u.id AS "uid", u.name, u.avatar_color, u.avatar_key, u.avatar_version,
            fr.created_at::text AS "createdAt"
     FROM friend_requests fr
     JOIN users u ON u.id=fr.to_uid
     WHERE fr.from_uid=$1 AND fr.status='pending' AND NOT u.suspended
     ORDER BY fr.created_at DESC, fr.id ASC`,
    [uid],
  );
  const outgoing = outgoingRows.map((r) => ({
    id: r.id,
    uid: r.uid,
    name: r.name,
    createdAt: r.createdAt,
    avatarColor: r.avatar_color || "",
    avatarUrl: avatarUrlFor({ id: r.uid, avatar_key: r.avatar_key, avatar_version: r.avatar_version }),
  }));
  return { friends, incoming, outgoing };
}

export function friendRoutes(app, db, liveHub) {
  async function notifyPair(uidA, uidB, payload = {}) {
    await Promise.all([
      liveHub?.publishToUser(uidA, "friend_updated", payload),
      liveHub?.publishToUser(uidB, "friend_updated", payload),
    ]);
  }

  app.get("/friends", (req) =>
    db.transaction((tx) => loadFriendsData(tx, req.user.id)),
  );

  app.post("/friends/requests", async (req) => {
    const rawUid = req.body?.uid;
    const rawContact = req.body?.contact;
    if (!rawUid && !rawContact) {
      fail(400, "Enter an email address to send a friend request.");
    }
    const targetUid = rawUid ? field(rawUid, 100) : null;
    const targetContact = !targetUid ? contact(rawContact) : null;

    const result = await db.transaction(async (tx) => {
      const target = targetUid
        ? await one(tx, "SELECT id, name, suspended FROM users WHERE id=$1", [
            targetUid,
          ])
        : await one(
            tx,
            "SELECT id, name, suspended FROM users WHERE contact=$1",
            [targetContact],
          );
      if (!target || target.suspended) {
        fail(404, "No user found with that contact.");
      }
      if (target.id === req.user.id) {
        fail(400, "You cannot send a friend request to yourself.");
      }

      const existing = await one(
        tx,
        `SELECT * FROM friend_requests
         WHERE (from_uid=$1 AND to_uid=$2) OR (from_uid=$2 AND to_uid=$1)
         FOR UPDATE`,
        [req.user.id, target.id],
      );

      if (existing) {
        if (existing.status === "accepted") {
          fail(409, "You are already friends.");
        }
        if (existing.status === "pending") {
          if (existing.from_uid === req.user.id) {
            fail(409, "Friend request already sent.");
          }
          await tx.query(
            "UPDATE friend_requests SET status='accepted', updated_at=now() WHERE id=$1",
            [existing.id],
          );
          const thread = await ensureDmThread(tx, req.user.id, target.id);
          return {
            id: existing.id,
            status: "accepted",
            uid: target.id,
            name: target.name,
            dmThreadId: thread.id,
          };
        }
        await tx.query(
          `UPDATE friend_requests
           SET from_uid=$2, to_uid=$3, status='pending', updated_at=now()
           WHERE id=$1`,
          [existing.id, req.user.id, target.id],
        );
        return {
          id: existing.id,
          status: "pending",
          uid: target.id,
          name: target.name,
        };
      }

      const id = randomUUID();
      await tx.query(
        `INSERT INTO friend_requests(id, from_uid, to_uid, status)
         VALUES ($1, $2, $3, 'pending')`,
        [id, req.user.id, target.id],
      );
      return {
        id,
        status: "pending",
        uid: target.id,
        name: target.name,
      };
    });

    await notifyPair(req.user.id, result.uid, { requestId: result.id });
    return result;
  });

  app.post("/friends/requests/:id/accept", async (req) => {
    const result = await db.transaction(async (tx) => {
      const fr = await one(
        tx,
        "SELECT * FROM friend_requests WHERE id=$1 AND to_uid=$2 FOR UPDATE",
        [req.params.id, req.user.id],
      );
      if (!fr) fail(404, "Friend request not found.");
      if (fr.status === "accepted") {
        const thread = await ensureDmThread(tx, fr.from_uid, fr.to_uid);
        return {
          id: fr.id,
          status: "accepted",
          fromUid: fr.from_uid,
          dmThreadId: thread.id,
        };
      }
      if (fr.status !== "pending") {
        fail(409, "Friend request is no longer pending.");
      }
      const sender = await one(
        tx,
        "SELECT id FROM users WHERE id=$1 AND NOT suspended",
        [fr.from_uid],
      );
      if (!sender) fail(404, "User unavailable.");

      await tx.query(
        "UPDATE friend_requests SET status='accepted', updated_at=now() WHERE id=$1",
        [fr.id],
      );
      const thread = await ensureDmThread(tx, fr.from_uid, fr.to_uid);
      return {
        id: fr.id,
        status: "accepted",
        fromUid: fr.from_uid,
        dmThreadId: thread.id,
      };
    });

    await notifyPair(req.user.id, result.fromUid, { requestId: result.id });
    return {
      id: result.id,
      status: result.status,
      dmThreadId: result.dmThreadId,
    };
  });

  app.post("/friends/requests/:id/decline", async (req) => {
    const result = await db.transaction(async (tx) => {
      const fr = await one(
        tx,
        "SELECT * FROM friend_requests WHERE id=$1 AND to_uid=$2 FOR UPDATE",
        [req.params.id, req.user.id],
      );
      if (!fr) fail(404, "Friend request not found.");
      if (fr.status !== "pending") {
        fail(409, "Friend request is no longer pending.");
      }
      await tx.query(
        "UPDATE friend_requests SET status='declined', updated_at=now() WHERE id=$1",
        [fr.id],
      );
      return { id: fr.id, status: "declined", fromUid: fr.from_uid };
    });

    await notifyPair(req.user.id, result.fromUid, { requestId: result.id });
    return { id: result.id, status: result.status };
  });

  app.delete("/friends/requests/:id", async (req) => {
    const removed = await db.transaction(async (tx) => {
      const row = await one(
        tx,
        `DELETE FROM friend_requests
         WHERE id=$1 AND status='pending' AND (from_uid=$2 OR to_uid=$2)
         RETURNING id, from_uid, to_uid`,
        [req.params.id, req.user.id],
      );
      if (!row) fail(404, "Pending friend request not found.");
      return row;
    });

    await notifyPair(removed.from_uid, removed.to_uid, {
      requestId: removed.id,
    });
    return { ok: true };
  });

  app.delete("/friends/:uid", async (req) => {
    const targetUid = req.params.uid;
    await db.transaction(async (tx) => {
      const removed = await one(
        tx,
        `DELETE FROM friend_requests
         WHERE status='accepted'
           AND ((from_uid=$1 AND to_uid=$2) OR (from_uid=$2 AND to_uid=$1))
         RETURNING id`,
        [req.user.id, targetUid],
      );
      if (!removed) fail(404, "Friend not found.");
    });

    await notifyPair(req.user.id, targetUid);
    return { ok: true };
  });
}
