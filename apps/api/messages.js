import { randomUUID } from "node:crypto";
import { maxMessagePhotos } from "@circleup/shared/chat";
import { one, rows } from "./db.js";
import { effective, enforceFeature, fail, field, groupFor } from "./policy.js";
import { formatPhoto } from "./photos.js";
import { avatarUrlFor } from "./profile.js";
import { setMessageReaction, withReactions } from "./reactions.js";

async function loadMessages(tx, gid, limit = 100, before = null, beforeId = null) {
  const list = await rows(
    tx,
    `SELECT * FROM (
       SELECT m.id, m.gid, m.uid, u.name AS "senderName", m.body,
              u.avatar_color AS "senderAvatarColor", u.avatar_key AS "senderAvatarKey",
              u.avatar_version AS "senderAvatarVersion",
              m.reply_to AS "replyTo", r.body AS "replyBody", ru.name AS "replySenderName",
              m.created_at::text AS "createdAt", m.edited_at::text AS "editedAt", m.photo_ids AS "photoIds"
       FROM messages m
       JOIN users u ON u.id=m.uid
       LEFT JOIN messages r ON r.id=m.reply_to AND r.deleted_at IS NULL
       LEFT JOIN users ru ON ru.id=r.uid
       WHERE m.gid=$1 AND m.deleted_at IS NULL
         AND ($3::timestamptz IS NULL OR (m.created_at, m.id) < ($3::timestamptz, $4::text))
       ORDER BY m.created_at DESC, m.id DESC
       LIMIT $2
     ) recent
     ORDER BY recent."createdAt" ASC, recent.id ASC`,
    [gid, limit, before, beforeId],
  );
  return list.map(({ senderAvatarKey, senderAvatarVersion, ...rest }) => ({
    ...rest,
    senderAvatarUrl: avatarUrlFor({
      id: rest.uid,
      avatar_key: senderAvatarKey,
      avatar_version: senderAvatarVersion,
    }),
  }));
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

async function loadPage(tx, gid, query) {
  const { limit, before, beforeId } = pageParams(query);
  const list = await loadMessages(tx, gid, limit + 1, before, beforeId);
  const hasMore = list.length > limit;
  return {
    messages: hasMore ? list.slice(-limit) : list,
    hasMore,
  };
}

async function publishedPhotos(tx, gid, ids) {
  if (!ids.length) return [];
  return rows(
    tx,
    "SELECT * FROM photos WHERE gid=$1 AND id=ANY($2::text[]) AND status='published'",
    [gid, ids],
  );
}

async function withPhotos(tx, gid, messages, signingKey, viewer) {
  const ids = [...new Set(messages.flatMap((message) => message.photoIds))];
  const photos = await publishedPhotos(tx, gid, ids);
  const byId = new Map(
    photos.map((photo) => [photo.id, formatPhoto(photo, signingKey, viewer)]),
  );
  return messages.map(({ photoIds, ...message }) => ({
    ...message,
    ...(photoIds.length
      ? { photos: photoIds.map((id) => byId.get(id)).filter(Boolean) }
      : {}),
  }));
}

export function messageRoutes(app, db, liveHub, signingKey) {
  app.get("/groups/:id/messages", (req) =>
    db.transaction(async (tx) => {
      const group = await groupFor(tx, req.params.id, req.user);
      const page = await loadPage(tx, group.id, req.query);
      const messages = await withPhotos(
        tx,
        group.id,
        page.messages,
        signingKey,
        req.user.id,
      );
      return {
        messages: await withReactions(tx, messages, req.user.id),
        hasMore: page.hasMore,
      };
    }),
  );

  app.post("/groups/:id/messages", async (req) => {
    const rawPhotoIds = req.body?.photoIds ?? [];
    if (!Array.isArray(rawPhotoIds) || rawPhotoIds.length > maxMessagePhotos)
      fail(400, "Choose up to four album photos.");
    const photoIds = [...new Set(rawPhotoIds.map((id) => field(id, 100)))];
    const body =
      photoIds.length && req.body?.body === ""
        ? ""
        : field(req.body?.body, 2000);
    const replyTo = req.body?.replyTo ? field(req.body.replyTo, 100) : null;

    const message = await db.transaction(async (tx) => {
      const group = await groupFor(tx, req.params.id, req.user, false, true);
      if (photoIds.length) {
        await tx.query("LOCK TABLE rules IN SHARE MODE");
        enforceFeature(
          await effective(tx, group),
          "feature.images_enabled",
          "Photo sharing is disabled by policy.",
        );
        const photos = await publishedPhotos(tx, group.id, photoIds);
        if (photos.length !== photoIds.length)
          fail(404, "An album photo is unavailable.");
      }
      if (replyTo) {
        const target = await one(
          tx,
          "SELECT id FROM messages WHERE id=$1 AND gid=$2 AND deleted_at IS NULL",
          [replyTo, group.id],
        );
        if (!target) fail(404, "Message being replied to was not found.");
      }
      const id = randomUUID();
      await tx.query(
        `INSERT INTO messages(id, gid, uid, body, reply_to, photo_ids)
         VALUES ($1, $2, $3, $4, $5, $6::text[])`,
        [id, group.id, req.user.id, body, replyTo, photoIds],
      );
      const sent = await one(
        tx,
        `SELECT m.id, m.gid, m.uid, u.name AS "senderName", m.body,
                m.reply_to AS "replyTo", r.body AS "replyBody", ru.name AS "replySenderName",
                m.created_at::text AS "createdAt", m.photo_ids AS "photoIds"
         FROM messages m
         JOIN users u ON u.id=m.uid
         LEFT JOIN messages r ON r.id=m.reply_to AND r.deleted_at IS NULL
         LEFT JOIN users ru ON ru.id=r.uid
         WHERE m.id=$1`,
        [id],
      );
      const [formatted] = await withPhotos(
        tx,
        group.id,
        [sent],
        signingKey,
        req.user.id,
      );
      return formatted;
    });

    await liveHub.publish("chat_message", req.params.id, {
      messageId: message.id,
    });
    return message;
  });

  app.put("/groups/:id/messages/:mid/reaction", async (req) => {
    await db.transaction(async (tx) => {
      const group = await groupFor(tx, req.params.id, req.user, false, true);
      const message = await one(tx, "SELECT id FROM messages WHERE id=$1 AND gid=$2 AND deleted_at IS NULL FOR UPDATE", [req.params.mid, group.id]);
      if (!message) fail(404, "Message not found.");
      await setMessageReaction(tx, { id: message.id, uid: req.user.id, emoji: req.body?.emoji, selected: req.body?.selected });
    });
    await liveHub.publish("chat_message", req.params.id, { messageId: req.params.mid });
    return { ok: true };
  });

  app.patch("/groups/:id/messages/:mid", async (req) => {
    const body = req.body?.body === "" ? "" : field(req.body?.body, 2000);
    await db.transaction(async (tx) => {
      const group = await groupFor(tx, req.params.id, req.user, false, true);
      const message = await one(
        tx,
        "SELECT uid, photo_ids FROM messages WHERE id=$1 AND gid=$2 AND deleted_at IS NULL FOR UPDATE",
        [req.params.mid, group.id],
      );
      if (!message) fail(404, "Message not found.");
      if (message.uid !== req.user.id) fail(403, "Only the sender can edit this message.");
      if (!body && !message.photo_ids.length) fail(400, "Enter a message.");
      await tx.query(
        "UPDATE messages SET body=$2, edited_at=now() WHERE id=$1 AND body<>$2",
        [req.params.mid, body],
      );
    });
    await liveHub.publish("chat_message", req.params.id, { messageId: req.params.mid });
    return { ok: true };
  });

  app.delete("/groups/:id/messages/:mid", async (req) => {
    await db.transaction(async (tx) => {
      const group = await groupFor(tx, req.params.id, req.user, false, true);
      const existing = await one(
        tx,
        "SELECT id, uid FROM messages WHERE id=$1 AND gid=$2 AND deleted_at IS NULL FOR UPDATE",
        [req.params.mid, group.id],
      );
      if (!existing) fail(404, "Message not found.");
      if (existing.uid !== req.user.id && group.owner !== req.user.id) {
        fail(403, "Only the sender or group owner can delete this message.");
      }
      await tx.query("UPDATE messages SET deleted_at=now() WHERE id=$1", [
        existing.id,
      ]);
    });

    await liveHub.publish("chat_message", req.params.id, {
      messageId: req.params.mid,
    });
    return { ok: true };
  });
}
