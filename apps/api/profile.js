import {
  randomBytes,
  randomUUID,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import sharp from "sharp";
import { one, rows } from "./db.js";
import { fail, field } from "./policy.js";
import { detectImageType } from "./storage.js";

const derive = promisify(scrypt);
const MAX_AVATAR_BYTES = 10 * 1024 * 1024;

export function avatarUrlFor(row) {
  return row?.avatar_key
    ? `/users/${row.id}/avatar?v=${row.avatar_version || 0}`
    : null;
}

export function formatMe(row) {
  return {
    id: row.id,
    name: row.name,
    contact: row.contact,
    dob: row.dob,
    org: row.org,
    region: row.region,
    admin: row.admin,
    admin_scope: row.admin_scope,
    verified: row.verified,
    emailVerified: Boolean(row.email_verified),
    emailVerifiedAt: row.email_verified_at ?? null,
    bio: row.bio || "",
    statusText: row.status_text || "",
    avatarColor: row.avatar_color || "",
    avatarUrl: avatarUrlFor(row),
  };
}

function optionalText(value, max, label) {
  if (typeof value !== "string") fail(400, `Enter a valid ${label}.`);
  const trimmed = value.trim();
  if (trimmed.length > max) {
    fail(400, `${label} must be ${max} characters or fewer.`);
  }
  return trimmed;
}

export function publicProfileRoutes(app, db, storage) {
  app.get("/users/:id/avatar", async (req, reply) => {
    const user = await one(
      db,
      "SELECT avatar_key FROM users WHERE id=$1 AND NOT suspended",
      [req.params.id],
    );
    if (!user?.avatar_key) fail(404, "Profile icon not found.");
    const data = await storage.getObject(user.avatar_key);
    if (!data) fail(404, "Profile icon unavailable.");
    return reply
      .header("Content-Type", "image/webp")
      .header("Cache-Control", "public, max-age=300")
      .send(data);
  });
}

export function profileRoutes(app, db, storage, liveHub) {
  async function notifyProfileChange(uid) {
    if (!liveHub) return;
    const [groupRows, friendRows] = await Promise.all([
      rows(db, "SELECT gid FROM members WHERE uid=$1", [uid]),
      rows(
        db,
        `SELECT CASE WHEN from_uid=$1 THEN to_uid ELSE from_uid END AS peer_id
         FROM friend_requests
         WHERE status='accepted' AND (from_uid=$1 OR to_uid=$1)`,
        [uid],
      ),
    ]);
    await Promise.all([
      liveHub.publishToUser(uid, "profile_updated", { uid }),
      ...groupRows.map((g) =>
        liveHub.publish("profile_updated", g.gid, { uid }),
      ),
      ...friendRows.map((f) =>
        liveHub.publishToUser(f.peer_id, "profile_updated", { uid }),
      ),
    ]);
  }

  app.patch("/me", async (req) => {
    const body = req.body || {};
    const updates = [];
    const args = [req.user.id];

    if (body.name !== undefined) {
      args.push(field(body.name, 80));
      updates.push(`name=$${args.length}`);
    }
    if (body.bio !== undefined) {
      args.push(optionalText(body.bio, 240, "bio"));
      updates.push(`bio=$${args.length}`);
    }
    if (body.statusText !== undefined) {
      args.push(optionalText(body.statusText, 80, "status"));
      updates.push(`status_text=$${args.length}`);
    }
    if (body.avatarColor !== undefined) {
      if (
        typeof body.avatarColor !== "string" ||
        (body.avatarColor !== "" &&
          !/^#[0-9a-fA-F]{6}$/.test(body.avatarColor))
      ) {
        fail(400, "Choose a valid hex color.");
      }
      args.push(body.avatarColor.toLowerCase());
      updates.push(`avatar_color=$${args.length}`);
    }
    if (body.clearAvatar) {
      updates.push("avatar_key=''");
      updates.push("avatar_version=avatar_version+1");
    }

    if (!updates.length) {
      return formatMe(req.user);
    }

    const oldAvatarKey = body.clearAvatar ? req.user.avatar_key : "";
    const updated = await one(
      db,
      `UPDATE users SET ${updates.join(", ")}
       WHERE id=$1 AND NOT suspended
       RETURNING id,name,contact,dob::text,org,region,admin,admin_scope,verified,email_verified,email_verified_at,
                 bio,status_text,avatar_color,avatar_key,avatar_version`,
      args,
    );
    if (!updated) fail(401, "Account unavailable.");
    if (oldAvatarKey) {
      await storage.deleteObject(oldAvatarKey);
    }
    await notifyProfileChange(req.user.id);
    return formatMe(updated);
  });

  app.post("/me/password", async (req) => {
    const { currentPassword, newPassword } = req.body || {};
    if (typeof currentPassword !== "string" || currentPassword.length > 256) {
      fail(400, "Enter your current password.");
    }
    if (
      typeof newPassword !== "string" ||
      newPassword.length < 12 ||
      newPassword.length > 256
    ) {
      fail(400, "Use a new password of 12 to 256 characters.");
    }
    const row = await one(
      db,
      "SELECT password FROM users WHERE id=$1 AND NOT suspended",
      [req.user.id],
    );
    if (!row) fail(401, "Account unavailable.");
    const [salt, hash] = row.password.split(".");
    const valid = timingSafeEqual(
      await derive(currentPassword, salt, 64),
      Buffer.from(hash, "hex"),
    );
    if (!valid) fail(401, "Current password is incorrect.");

    const nextSalt = randomBytes(32).toString("hex");
    const nextHash = (await derive(newPassword, nextSalt, 64)).toString("hex");
    await db.query("UPDATE users SET password=$2 WHERE id=$1", [
      req.user.id,
      nextSalt + "." + nextHash,
    ]);
    return { ok: true };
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
      { parseAs: "buffer", bodyLimit: MAX_AVATAR_BYTES },
      (_req, body, done) => done(null, body),
    );

    uploadScope.put(
      "/me/avatar",
      { bodyLimit: MAX_AVATAR_BYTES },
      async (req) => {
        if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
          fail(400, "Upload an image file for your profile icon.");
        }
        detectImageType(req.body);
        let avatarBuffer;
        try {
          avatarBuffer = await sharp(req.body, { failOn: "error" })
            .rotate()
            .resize({ width: 256, height: 256, fit: "cover" })
            .webp({ quality: 85 })
            .toBuffer();
        } catch {
          fail(400, "Uploaded file could not be decoded as an image.");
        }

        const key = `avatars/${req.user.id}/${randomUUID()}.webp`;
        await storage.putObject(key, avatarBuffer, "image/webp");
        const oldKey = req.user.avatar_key;
        const updated = await one(
          db,
          `UPDATE users
           SET avatar_key=$2, avatar_version=avatar_version+1
           WHERE id=$1 AND NOT suspended
           RETURNING id,name,contact,dob::text,org,region,admin,admin_scope,verified,email_verified,email_verified_at,
                     bio,status_text,avatar_color,avatar_key,avatar_version`,
          [req.user.id, key],
        );
        if (!updated) {
          await storage.deleteObject(key);
          fail(401, "Account unavailable.");
        }
        if (oldKey && oldKey !== key) {
          await storage.deleteObject(oldKey);
        }
        await notifyProfileChange(req.user.id);
        return formatMe(updated);
      },
    );
  });

  app.delete("/me/avatar", async (req) => {
    const oldKey = req.user.avatar_key;
    const updated = await one(
      db,
      `UPDATE users
       SET avatar_key='', avatar_version=avatar_version+1
       WHERE id=$1 AND NOT suspended
       RETURNING id,name,contact,dob::text,org,region,admin,admin_scope,verified,email_verified,email_verified_at,
                 bio,status_text,avatar_color,avatar_key,avatar_version`,
      [req.user.id],
    );
    if (!updated) fail(401, "Account unavailable.");
    if (oldKey) {
      await storage.deleteObject(oldKey);
    }
    await notifyProfileChange(req.user.id);
    return formatMe(updated);
  });
}
