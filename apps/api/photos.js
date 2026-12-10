import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { basename } from "node:path";
import { one, rows } from "./db.js";
import {
  effective,
  enforceFeature,
  fail,
  field,
  groupFor,
} from "./policy.js";
import { normalizeContentType, verifyAndThumbnail } from "./storage.js";

const RESERVATION_TTL_MS = 15 * 60 * 1000;
const MEDIA_URL_TTL_MS = 15 * 60 * 1000;

function signMedia(secret, pid, uid, kind, exp) {
  return createHmac("sha256", secret)
    .update(`${pid}:${uid}:${kind}:${exp}`)
    .digest("hex");
}

export function formatPhoto(row, secret, viewerUid) {
  const exp = String(Date.now() + MEDIA_URL_TTL_MS);
  const thumbSig = signMedia(secret, row.id, viewerUid, "thumb", exp);
  const dlSig = signMedia(secret, row.id, viewerUid, "download", exp);
  const query = (sig) =>
    `?uid=${encodeURIComponent(viewerUid)}&exp=${encodeURIComponent(exp)}&sig=${encodeURIComponent(sig)}`;
  return {
    id: row.id,
    gid: row.gid,
    uploaderId: row.uploader_id,
    uploaderName: row.uploader_name || "",
    filename: row.filename,
    contentType: row.content_type,
    sizeBytes: String(row.size_bytes),
    width: row.width,
    height: row.height,
    createdAt: row.created_at,
    confirmedAt: row.confirmed_at,
    thumbUrl: `/groups/${row.gid}/photos/${row.id}/thumb${query(thumbSig)}`,
    downloadUrl: `/groups/${row.gid}/photos/${row.id}/download${query(dlSig)}`,
  };
}

export async function reclaimExpiredReservations(db, storage, gid = null) {
  const expired = await db.transaction(async (tx) => {
    const query = gid
      ? `UPDATE photos SET status='reclaimed'
         WHERE gid=$1 AND status='reserved' AND expires_at<=now()
         RETURNING id, object_key`
      : `UPDATE photos SET status='reclaimed'
         WHERE status='reserved' AND expires_at<=now()
         RETURNING id, object_key`;
    return rows(tx, query, gid ? [gid] : []);
  });
  for (const row of expired) {
    await storage.deleteObject(row.object_key);
  }
  return expired.length;
}

export function photoRoutes(app, db, storage, liveHub, signingKey) {
  const cleanupTimer = setInterval(() => {
    reclaimExpiredReservations(db, storage).catch((err) => app.log.error(err));
  }, 60_000);
  cleanupTimer.unref();
  app.addHook("onClose", () => clearInterval(cleanupTimer));

  app.get("/groups/:id/photos", async (req) => {
    await reclaimExpiredReservations(db, storage, req.params.id);
    return db.transaction(async (tx) => {
      const group = await groupFor(tx, req.params.id, req.user);
      const policy = await effective(tx, group);
      const { reserved } = await one(
        tx,
        `SELECT COALESCE(SUM(reserved_bytes),0)::text AS reserved
         FROM photos WHERE gid=$1 AND status='reserved' AND expires_at>now()`,
        [group.id],
      );
      const list = await rows(
        tx,
        `SELECT p.id, p.gid, p.uploader_id, u.name AS uploader_name, p.filename,
                p.content_type, p.size_bytes::text AS size_bytes, p.width, p.height,
                p.created_at::text AS created_at, p.confirmed_at::text AS confirmed_at
         FROM photos p
         JOIN users u ON u.id=p.uploader_id
         WHERE p.gid=$1 AND p.status='published'
         ORDER BY p.created_at DESC, p.id DESC`,
        [group.id],
      );
      return {
        enabled: Boolean(policy["feature.images_enabled"]),
        storageUsedBytes: String(group.storage_used_bytes || 0),
        storageReservedBytes: String(reserved || 0),
        maxGroupStorageBytes: String(policy["media.max_group_storage_bytes"]),
        maxImageBytes: String(policy["media.max_image_bytes"]),
        photos: list.map((row) => formatPhoto(row, signingKey, req.user.id)),
      };
    });
  });

  app.post("/groups/:id/photos/presign", async (req) => {
    const { filename, contentType, sizeBytes } = req.body || {};
    const cleanName = basename(field(filename, 160)).replace(/[^\w.\- ]+/g, "_");
    if (!cleanName) fail(400, "Enter a valid file name.");
    const cleanType = normalizeContentType(contentType);
    if (!Number.isSafeInteger(sizeBytes) || sizeBytes <= 0) {
      fail(400, "Specify a valid positive file size.");
    }

    const result = await db.transaction(async (tx) => {
      const group = await groupFor(tx, req.params.id, req.user, false, true);
      await tx.query("LOCK TABLE rules IN SHARE MODE");
      const policy = await effective(tx, group);
      enforceFeature(
        policy,
        "feature.images_enabled",
        "Photo sharing is disabled by policy.",
      );

      if (sizeBytes > policy["media.max_image_bytes"]) {
        fail(
          403,
          `Image exceeds the ${policy["media.max_image_bytes"]} byte limit.`,
          "RULE_VIOLATION",
        );
      }

      const expired = await rows(
        tx,
        `UPDATE photos SET status='reclaimed'
         WHERE gid=$1 AND status='reserved' AND expires_at<=now()
         RETURNING object_key`,
        [group.id],
      );
      const { reserved } = await one(
        tx,
        `SELECT COALESCE(SUM(reserved_bytes),0)::text AS reserved
         FROM photos WHERE gid=$1 AND status='reserved' AND expires_at>now()`,
        [group.id],
      );
      const used = BigInt(group.storage_used_bytes || 0);
      const pending = BigInt(reserved || 0);
      const maxStorage = BigInt(policy["media.max_group_storage_bytes"]);
      if (used + pending + BigInt(sizeBytes) > maxStorage) {
        fail(403, "Group storage quota exceeded.", "RULE_VIOLATION");
      }

      const reservationId = randomUUID();
      const objectKey = `staged/${group.id}/${reservationId}`;
      const expiresAt = new Date(Date.now() + RESERVATION_TTL_MS).toISOString();
      await tx.query(
        `INSERT INTO photos(id, gid, uploader_id, filename, content_type, object_key, reserved_bytes, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz)`,
        [
          reservationId,
          group.id,
          req.user.id,
          cleanName,
          cleanType,
          objectKey,
          sizeBytes,
          expiresAt,
        ],
      );
      return {
        expired,
        reservationId,
        objectKey,
        expiresAt,
        gid: group.id,
      };
    });

    for (const row of result.expired) {
      await storage.deleteObject(row.object_key);
    }

    const signed = await storage.presignUpload({
      gid: result.gid,
      reservationId: result.reservationId,
      key: result.objectKey,
      contentType: cleanType,
    });
    return {
      reservationId: result.reservationId,
      uploadUrl: signed.uploadUrl,
      direct: signed.direct,
      expiresAt: result.expiresAt,
      headers: { "Content-Type": cleanType },
    };
  });

  app.register(async (uploadScope) => {
    uploadScope.addContentTypeParser(
      [
        "image/jpeg",
        "image/png",
        "image/webp",
        "image/gif",
        "application/octet-stream",
      ],
      { parseAs: "buffer", bodyLimit: 50 * 1024 * 1024 },
      (_req, body, done) => done(null, body),
    );

    uploadScope.put(
      "/groups/:id/photos/upload/:pid",
      { bodyLimit: 50 * 1024 * 1024 },
      async (req) => {
        if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
          fail(400, "Upload image bytes.");
        }
        const reservation = await db.transaction(async (tx) => {
          const group = await groupFor(tx, req.params.id, req.user, false, true);
          const policy = await effective(tx, group);
          enforceFeature(
            policy,
            "feature.images_enabled",
            "Photo sharing is disabled by policy.",
          );
          const row = await one(
            tx,
            `SELECT * FROM photos
             WHERE id=$1 AND gid=$2 AND uploader_id=$3`,
            [req.params.pid, group.id, req.user.id],
          );
          if (!row) fail(404, "Upload reservation not found.");
          if (
            row.status !== "reserved" ||
            new Date(row.expires_at).getTime() <= Date.now()
          ) {
            fail(410, "Upload reservation expired. Request a new upload URL.");
          }
          if (BigInt(req.body.length) > BigInt(row.reserved_bytes)) {
            fail(
              403,
              "Uploaded payload exceeds reserved storage size.",
              "RULE_VIOLATION",
            );
          }
          return row;
        });

        await storage.putObject(
          reservation.object_key,
          req.body,
          reservation.content_type,
        );
        return { ok: true, bytes: req.body.length };
      },
    );
  });

  app.post("/groups/:id/photos/confirm", async (req) => {
    const reservationId = field(req.body?.reservationId, 100);
    const outcome = await db.transaction(async (tx) => {
      const group = await groupFor(tx, req.params.id, req.user, false, true);
      const row = await one(
        tx,
        "SELECT * FROM photos WHERE id=$1 AND gid=$2 FOR UPDATE",
        [reservationId, group.id],
      );
      if (!row) fail(404, "Photo reservation not found.");
      if (row.status === "published") {
        const published = await one(
          tx,
          `SELECT p.id, p.gid, p.uploader_id, u.name AS uploader_name, p.filename,
                  p.content_type, p.size_bytes::text AS size_bytes, p.width, p.height,
                  p.created_at::text AS created_at, p.confirmed_at::text AS confirmed_at
           FROM photos p JOIN users u ON u.id=p.uploader_id
           WHERE p.id=$1`,
          [row.id],
        );
        return { duplicate: true, photo: published };
      }
      if (row.uploader_id !== req.user.id) {
        fail(403, "Only the uploader can confirm this photo.");
      }
      if (
        row.status !== "reserved" ||
        new Date(row.expires_at).getTime() <= Date.now()
      ) {
        fail(410, "Upload reservation expired. Request a new upload URL.");
      }
      await tx.query("LOCK TABLE rules IN SHARE MODE");
      const policy = await effective(tx, group);
      enforceFeature(
        policy,
        "feature.images_enabled",
        "Photo sharing is disabled by policy.",
      );

      const staged = await storage.getObject(row.object_key);
      if (!staged || staged.length === 0) {
        fail(400, "No uploaded file found for this reservation.");
      }
      const actualBytes = staged.length;
      if (actualBytes > policy["media.max_image_bytes"]) {
        await tx.query("UPDATE photos SET status='reclaimed' WHERE id=$1", [
          row.id,
        ]);
        return { rejectKey: row.object_key, reason: "size" };
      }
      const used = BigInt(group.storage_used_bytes || 0);
      if (used + BigInt(actualBytes) > BigInt(policy["media.max_group_storage_bytes"])) {
        await tx.query("UPDATE photos SET status='reclaimed' WHERE id=$1", [
          row.id,
        ]);
        return { rejectKey: row.object_key, reason: "quota" };
      }

      const processed = await verifyAndThumbnail(staged, row.content_type);
      const verifiedKey = `verified/${group.id}/${row.id}`;
      const thumbKey = `thumbs/${group.id}/${row.id}.webp`;
      await storage.putObject(verifiedKey, staged, processed.mime);
      await storage.putObject(
        thumbKey,
        processed.thumbBuffer,
        processed.thumbType,
      );

      await tx.query(
        `UPDATE photos
         SET object_key=$2, thumb_key=$3, size_bytes=$4, width=$5, height=$6,
             status='published', confirmed_at=now()
         WHERE id=$1`,
        [
          row.id,
          verifiedKey,
          thumbKey,
          actualBytes,
          processed.width,
          processed.height,
        ],
      );
      await tx.query(
        "UPDATE groups SET storage_used_bytes = storage_used_bytes + $2 WHERE id=$1",
        [group.id, actualBytes],
      );
      const published = await one(
        tx,
        `SELECT p.id, p.gid, p.uploader_id, u.name AS uploader_name, p.filename,
                p.content_type, p.size_bytes::text AS size_bytes, p.width, p.height,
                p.created_at::text AS created_at, p.confirmed_at::text AS confirmed_at
         FROM photos p JOIN users u ON u.id=p.uploader_id
         WHERE p.id=$1`,
        [row.id],
      );
      return {
        duplicate: false,
        cleanupStagedKey: row.object_key,
        photo: published,
      };
    });

    if (outcome.rejectKey) {
      await storage.deleteObject(outcome.rejectKey);
      fail(
        403,
        outcome.reason === "size"
          ? "Uploaded image exceeds the maximum allowed size."
          : "Group storage quota exceeded.",
        "RULE_VIOLATION",
      );
    }
    if (outcome.cleanupStagedKey) {
      await storage.deleteObject(outcome.cleanupStagedKey);
    }
    if (!outcome.duplicate) {
      await liveHub.publish("photo_added", req.params.id);
    }
    return formatPhoto(outcome.photo, signingKey, req.user.id);
  });

  app.delete("/groups/:id/photos/:pid", async (req) => {
    const removed = await db.transaction(async (tx) => {
      const group = await groupFor(tx, req.params.id, req.user, false, true);
      const photo = await one(
        tx,
        "SELECT * FROM photos WHERE id=$1 AND gid=$2 AND status='published' FOR UPDATE",
        [req.params.pid, group.id],
      );
      if (!photo) fail(404, "Photo not found.");
      if (photo.uploader_id !== req.user.id && group.owner !== req.user.id) {
        fail(403, "Only the uploader or group owner can delete this photo.");
      }
      await tx.query("DELETE FROM photos WHERE id=$1", [photo.id]);
      await tx.query(
        "UPDATE groups SET storage_used_bytes = GREATEST(0, storage_used_bytes - $2) WHERE id=$1",
        [group.id, photo.size_bytes],
      );
      return photo;
    });
    await Promise.all([
      storage.deleteObject(removed.object_key),
      storage.deleteObject(removed.thumb_key),
    ]);
    await liveHub.publish("photo_added", req.params.id);
    return { ok: true };
  });
}

export function publicPhotoMediaRoutes(app, db, storage, signingKey) {
  async function authorizeMedia(req, kind) {
    const { uid, exp, sig } = req.query || {};
    let actorId = "";
    if (
      typeof uid === "string" &&
      typeof exp === "string" &&
      typeof sig === "string"
    ) {
      const expiry = Number(exp);
      if (!Number.isFinite(expiry) || expiry < Date.now()) {
        fail(401, "Media link expired.");
      }
      const expected = signMedia(signingKey, req.params.pid, uid, kind, exp);
      const a = Buffer.from(sig, "utf8");
      const b = Buffer.from(expected, "utf8");
      if (a.length !== b.length || !timingSafeEqual(a, b)) {
        fail(401, "Invalid media signature.");
      }
      actorId = uid;
    } else {
      await req.jwtVerify();
      if (req.user.scope) fail(403, "Verify your email before continuing.");
      actorId = req.user.sub;
    }

    const user = await one(
      db,
      "SELECT id FROM users WHERE id=$1 AND NOT suspended AND email_verified",
      [actorId],
    );
    if (!user) fail(401, "Account unavailable.");

    return db.transaction(async (tx) => {
      await groupFor(tx, req.params.id, user);
      const photo = await one(
        tx,
        "SELECT * FROM photos WHERE id=$1 AND gid=$2 AND status='published'",
        [req.params.pid, req.params.id],
      );
      if (!photo) fail(404, "Photo not found.");
      return photo;
    });
  }

  app.get("/groups/:id/photos/:pid/thumb", async (req, reply) => {
    const photo = await authorizeMedia(req, "thumb");
    const data = await storage.getObject(photo.thumb_key);
    if (!data) fail(404, "Thumbnail unavailable.");
    return reply.header("Content-Type", "image/webp").send(data);
  });

  app.get("/groups/:id/photos/:pid/download", async (req, reply) => {
    const photo = await authorizeMedia(req, "download");
    const data = await storage.getObject(photo.object_key);
    if (!data) fail(404, "Photo unavailable.");
    const safeName = photo.filename.replace(/"/g, "");
    return reply
      .header("Content-Type", photo.content_type)
      .header("Content-Disposition", `attachment; filename="${safeName}"`)
      .send(data);
  });
}
