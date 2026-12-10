import { randomUUID } from "node:crypto";
import { one, rows } from "./db.js";
import { areFriends, ensureDmThread } from "./friends.js";
import { fail, field } from "./policy.js";
import { avatarUrlFor } from "./profile.js";
import { setMessageReaction, withReactions } from "./reactions.js";
import { directCallRoutes } from "./direct-calls.js";

async function dmThreadFor(tx, tid, user) {
  const thread = await one(
    tx,
    `SELECT t.id, t.user1_id, t.user2_id, t.updated_at::text AS "updatedAt",
            u.id AS "peerId", u.name AS "peerName", u.suspended AS "peerSuspended",
            u.status_text AS "peerStatusText", u.avatar_color AS "peerAvatarColor",
            u.avatar_key AS "peerAvatarKey", u.avatar_version AS "peerAvatarVersion"
     FROM dm_threads t
     JOIN users u ON u.id = CASE WHEN t.user1_id=$2 THEN t.user2_id ELSE t.user1_id END
     WHERE t.id=$1 AND (t.user1_id=$2 OR t.user2_id=$2)
     FOR UPDATE OF t`,
    [tid, user.id],
  );
  if (!thread) fail(404, "Direct message conversation unavailable.");
  return thread;
}

async function loadDmMessages(tx, tid, limit = 100, before = null, beforeId = null) {
  const list = await rows(
    tx,
    `SELECT * FROM (
       SELECT m.id, m.tid, m.uid, u.name AS "senderName", m.body,
              u.avatar_color AS "senderAvatarColor", u.avatar_key AS "senderAvatarKey",
              u.avatar_version AS "senderAvatarVersion",
              m.reply_to AS "replyTo", r.body AS "replyBody", ru.name AS "replySenderName",
              m.created_at::text AS "createdAt", m.edited_at::text AS "editedAt"
       FROM dm_messages m
       JOIN users u ON u.id=m.uid
       LEFT JOIN dm_messages r ON r.id=m.reply_to AND r.deleted_at IS NULL
       LEFT JOIN users ru ON ru.id=r.uid
       WHERE m.tid=$1 AND m.deleted_at IS NULL
         AND ($3::timestamptz IS NULL OR (m.created_at, m.id) < ($3::timestamptz, $4::text))
       ORDER BY m.created_at DESC, m.id DESC
       LIMIT $2
     ) recent
     ORDER BY recent."createdAt" ASC, recent.id ASC`,
    [tid, limit, before, beforeId],
  );
  return list.map(
    ({ senderAvatarKey, senderAvatarVersion, ...rest }) => ({
      ...rest,
      senderAvatarUrl: avatarUrlFor({
        id: rest.uid,
        avatar_key: senderAvatarKey,
        avatar_version: senderAvatarVersion,
      }),
    }),
  );
}

function pageParams(query) {
  const requested = Number(query?.limit);
  const limit = Number.isFinite(requested)
    ? Math.min(Math.max(Math.trunc(requested), 1), 100)
    : 100;
  const before =
    typeof query?.before === "string" && query.before ? query.before : null;
  const beforeId =
    before && typeof query?.beforeId === "string" && query.beforeId
      ? query.beforeId
      : null;
  if (!beforeId) return { limit, before: null, beforeId: null };
  return { limit, before, beforeId };
}

async function loadDmPage(tx, tid, query) {
  const { limit, before, beforeId } = pageParams(query);
  const list = await loadDmMessages(tx, tid, limit + 1, before, beforeId);
  const hasMore = list.length > limit;
  return {
    messages: hasMore ? list.slice(-limit) : list,
    hasMore,
  };
}

export function listDmThreads(db, uid) {
  return rows(
    db,
    `SELECT t.id,
            t.updated_at::text AS "updatedAt",
            u.id AS "peerId",
            u.name AS "peerName",
            u.status_text AS "peerStatusText",
            u.avatar_color AS "peerAvatarColor",
            u.avatar_key AS "peerAvatarKey",
            u.avatar_version AS "peerAvatarVersion",
            last_msg.id AS "lastMessageId",
            last_msg.uid AS "lastMessageUid",
            last_msg.body AS "lastMessageBody",
            last_msg.created_at::text AS "lastMessageAt"
     FROM dm_threads t
     JOIN users u ON u.id = CASE WHEN t.user1_id=$1 THEN t.user2_id ELSE t.user1_id END
     LEFT JOIN LATERAL (
       SELECT id, uid, body, created_at
       FROM dm_messages
       WHERE tid=t.id AND deleted_at IS NULL
       ORDER BY created_at DESC, id DESC
       LIMIT 1
     ) last_msg ON true
     WHERE (t.user1_id=$1 OR t.user2_id=$1)
       AND NOT u.suspended
       AND EXISTS (
         SELECT 1 FROM friend_requests fr
         WHERE fr.status='accepted'
           AND ((fr.from_uid=t.user1_id AND fr.to_uid=t.user2_id)
             OR (fr.from_uid=t.user2_id AND fr.to_uid=t.user1_id))
       )
     ORDER BY COALESCE(last_msg.created_at, t.updated_at) DESC, t.id ASC`,
    [uid],
  ).then((threads) => ({
    threads: threads.map((t) => ({
      id: t.id,
      updatedAt: t.updatedAt,
      peer: {
        id: t.peerId,
        name: t.peerName,
        statusText: t.peerStatusText || "",
        avatarColor: t.peerAvatarColor || "",
        avatarUrl: avatarUrlFor({
          id: t.peerId,
          avatar_key: t.peerAvatarKey,
          avatar_version: t.peerAvatarVersion,
        }),
      },
      lastMessage: t.lastMessageId
        ? {
            id: t.lastMessageId,
            uid: t.lastMessageUid,
            body: t.lastMessageBody,
            createdAt: t.lastMessageAt,
          }
        : null,
    })),
  }));
}

export function dmRoutes(app, db, liveHub) {
  directCallRoutes(app, db, liveHub, dmThreadFor);
  async function notifyThread(thread, messageId) {
    await Promise.all([
      liveHub?.publishToUser(thread.user1_id, "dm_message", {
        tid: thread.id,
        messageId,
      }),
      liveHub?.publishToUser(thread.user2_id, "dm_message", {
        tid: thread.id,
        messageId,
      }),
    ]);
  }

  app.get("/dms", (req) => listDmThreads(db, req.user.id));

  app.post("/dms", (req) =>
    db.transaction(async (tx) => {
      const targetUid = field(req.body?.uid, 100);
      if (targetUid === req.user.id) {
        fail(400, "You cannot start a direct message with yourself.");
      }
      const target = await one(
        tx,
        "SELECT id, name, suspended, status_text, avatar_color, avatar_key, avatar_version FROM users WHERE id=$1",
        [targetUid],
      );
      if (!target || target.suspended) {
        fail(404, "User unavailable.");
      }
      if (!(await areFriends(tx, req.user.id, targetUid))) {
        fail(403, "Send and accept a friend request before messaging.");
      }
      const thread = await ensureDmThread(tx, req.user.id, targetUid);
      return {
        id: thread.id,
        peer: {
          id: target.id,
          name: target.name,
          statusText: target.status_text || "",
          avatarColor: target.avatar_color || "",
          avatarUrl: avatarUrlFor(target),
        },
      };
    }),
  );

  app.get("/dms/:id", (req) =>
    db.transaction(async (tx) => {
      const thread = await dmThreadFor(tx, req.params.id, req.user);
      const page = await loadDmPage(tx, thread.id, req.query);
      return {
        id: thread.id,
        peer: {
          id: thread.peerId,
          name: thread.peerName,
          statusText: thread.peerStatusText || "",
          avatarColor: thread.peerAvatarColor || "",
          avatarUrl: avatarUrlFor({
            id: thread.peerId,
            avatar_key: thread.peerAvatarKey,
            avatar_version: thread.peerAvatarVersion,
          }),
        },
        messages: await withReactions(tx, page.messages, req.user.id, true),
        hasMore: page.hasMore,
      };
    }),
  );

  app.get("/dms/:id/messages", (req) =>
    db.transaction(async (tx) => {
      const thread = await dmThreadFor(tx, req.params.id, req.user);
      const page = await loadDmPage(tx, thread.id, req.query);
      return {
        messages: await withReactions(tx, page.messages, req.user.id, true),
        hasMore: page.hasMore,
      };
    }),
  );

  app.post("/dms/:id/messages", async (req) => {
    const body = field(req.body?.body, 2000);
    const replyTo = req.body?.replyTo ? field(req.body.replyTo, 100) : null;

    const { thread, message } = await db.transaction(async (tx) => {
      const t = await dmThreadFor(tx, req.params.id, req.user);
      if (t.peerSuspended) {
        fail(404, "Direct message conversation unavailable.");
      }
      if (!(await areFriends(tx, t.user1_id, t.user2_id))) {
        fail(403, "Add each other as friends to send direct messages.");
      }
      if (replyTo) {
        const target = await one(
          tx,
          "SELECT id FROM dm_messages WHERE id=$1 AND tid=$2 AND deleted_at IS NULL",
          [replyTo, t.id],
        );
        if (!target) fail(404, "Message being replied to was not found.");
      }
      const id = randomUUID();
      await tx.query(
        `INSERT INTO dm_messages(id, tid, uid, body, reply_to)
         VALUES ($1, $2, $3, $4, $5)`,
        [id, t.id, req.user.id, body, replyTo],
      );
      await tx.query("UPDATE dm_threads SET updated_at=now() WHERE id=$1", [
        t.id,
      ]);
      const sent = await one(
        tx,
        `SELECT m.id, m.tid, m.uid, u.name AS "senderName", m.body,
                m.reply_to AS "replyTo", r.body AS "replyBody", ru.name AS "replySenderName",
                m.created_at::text AS "createdAt"
         FROM dm_messages m
         JOIN users u ON u.id=m.uid
         LEFT JOIN dm_messages r ON r.id=m.reply_to AND r.deleted_at IS NULL
         LEFT JOIN users ru ON ru.id=r.uid
         WHERE m.id=$1`,
        [id],
      );
      return { thread: t, message: sent };
    });

    await notifyThread(thread, message.id);
    return message;
  });

  app.put("/dms/:id/messages/:mid/reaction", async (req) => {
    const thread = await db.transaction(async (tx) => {
      const t = await dmThreadFor(tx, req.params.id, req.user);
      if (t.peerSuspended || !(await areFriends(tx, t.user1_id, t.user2_id))) fail(403, "This conversation is unavailable.");
      const message = await one(tx, "SELECT id FROM dm_messages WHERE id=$1 AND tid=$2 AND deleted_at IS NULL FOR UPDATE", [req.params.mid, t.id]);
      if (!message) fail(404, "Message not found.");
      await setMessageReaction(tx, { id: message.id, uid: req.user.id, emoji: req.body?.emoji, selected: req.body?.selected, direct: true });
      return t;
    });
    await notifyThread(thread, req.params.mid);
    return { ok: true };
  });

  app.patch("/dms/:id/messages/:mid", async (req) => {
    const body = field(req.body?.body, 2000);
    const thread = await db.transaction(async (tx) => {
      const t = await dmThreadFor(tx, req.params.id, req.user);
      if (t.peerSuspended) fail(404, "Direct message conversation unavailable.");
      if (!(await areFriends(tx, t.user1_id, t.user2_id))) {
        fail(403, "Add each other as friends to edit direct messages.");
      }
      const message = await one(
        tx,
        "SELECT uid FROM dm_messages WHERE id=$1 AND tid=$2 AND deleted_at IS NULL FOR UPDATE",
        [req.params.mid, t.id],
      );
      if (!message) fail(404, "Message not found.");
      if (message.uid !== req.user.id) fail(403, "Only the sender can edit this message.");
      await tx.query(
        "UPDATE dm_messages SET body=$2, edited_at=now() WHERE id=$1 AND body<>$2",
        [req.params.mid, body],
      );
      return t;
    });
    await notifyThread(thread, req.params.mid);
    return { ok: true };
  });

  app.delete("/dms/:id/messages/:mid", async (req) => {
    const thread = await db.transaction(async (tx) => {
      const t = await dmThreadFor(tx, req.params.id, req.user);
      const existing = await one(
        tx,
        "SELECT id, uid FROM dm_messages WHERE id=$1 AND tid=$2 AND deleted_at IS NULL FOR UPDATE",
        [req.params.mid, t.id],
      );
      if (!existing) fail(404, "Message not found.");
      if (existing.uid !== req.user.id) {
        fail(403, "Only the sender can delete this message.");
      }
      await tx.query("UPDATE dm_messages SET deleted_at=now() WHERE id=$1", [
        existing.id,
      ]);
      return t;
    });

    await notifyThread(thread, req.params.mid);
    return { ok: true };
  });
}
