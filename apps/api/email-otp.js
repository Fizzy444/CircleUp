import {
  createHmac,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { createClient } from "redis";
import { one } from "./db.js";
import { normalizeMailbox } from "./email.js";
import { fail } from "./policy.js";

const purpose = "email-verification";
const genericResponse = {
  message: "If verification is available, check your inbox for a code.",
};

function integer(value, fallback, max, min = 1) {
  if (value === undefined || value === "") return fallback;
  const result = Number(value);
  if (!Number.isInteger(result) || result < min || result > max)
    throw Error("Invalid email OTP configuration.");
  return result;
}

export function normalizedEmail(value) {
  const email = normalizeMailbox(value);
  if (!email) fail(400, "Enter a valid email address.");
  return email;
}

export function createEmailOtp(
  app,
  db,
  { signingKey, redisUrl, deliverEmail, settings = {} },
) {
  const expiry = integer(
    settings.expiry ?? process.env.OTP_EXPIRY_SECONDS,
    300,
    300,
  );
  const cooldown = integer(
    settings.cooldown ?? process.env.OTP_RESEND_COOLDOWN_SECONDS,
    60,
    900,
    60,
  );
  const maxAttempts = integer(
    settings.maxAttempts ?? process.env.OTP_MAX_ATTEMPTS,
    5,
    5,
  );
  const now = settings.now ?? Date.now;
  const configuredSecret = settings.secret ?? process.env.OTP_SECRET;
  if (
    process.env.NODE_ENV === "production" &&
    !settings.deliver &&
    (configuredSecret?.length ?? 0) < 32
  ) {
    throw Error("Configure an OTP_SECRET of at least 32 characters.");
  }
  const secret = configuredSecret || signingKey;
  const deliver = settings.deliver ?? deliverEmail;
  const hmac = (...values) =>
    createHmac("sha256", secret)
      .update(JSON.stringify([purpose, ...values]))
      .digest("hex");
  const storageKey = (uid, email) =>
    `circleup:otp:${hmac("storage", uid, email)}`;
  const redis = redisUrl
    ? createClient({
        url: redisUrl,
        disableOfflineQueue: true,
        socket: { connectTimeout: 5000 },
      })
    : null;
  if (redis) {
    redis.on("error", () => app.log.warn("Email OTP storage is unavailable."));
    app.addHook("onClose", () => {
      if (redis.isOpen) redis.destroy();
    });
    void redis.connect().catch(() => {});
  }

  const cleanup = setInterval(async () => {
    try {
      await db.query(
        "DELETE FROM email_otp_challenges WHERE expires_at<=now()",
      );
      await db.query("DELETE FROM email_otp_limits WHERE expires_at<=now()");
      await db.query(
        "DELETE FROM email_delivery_budget WHERE send_date < (now() AT TIME ZONE 'UTC')::date - 7",
      );
    } catch {
      app.log.warn("Could not clean up expired email verification records.");
    }
  }, 60_000);
  cleanup.unref();
  app.addHook("onClose", () => clearInterval(cleanup));

  async function read(tx, user) {
    if (redis) {
      const result = await redis.get(storageKey(user.id, user.contact));
      return result && JSON.parse(result);
    }
    return (
      await one(tx, "SELECT record FROM email_otp_challenges WHERE uid=$1", [
        user.id,
      ])
    )?.record;
  }

  async function write(tx, user, record) {
    const expiresAt = Math.max(record.expiresAt, record.resendAt);
    if (redis) {
      const ttl = Math.max(1, expiresAt - now());
      await redis.set(
        storageKey(user.id, user.contact),
        JSON.stringify(record),
        { PX: ttl },
      );
    } else {
      await tx.query(
        `INSERT INTO email_otp_challenges (uid, record, expires_at) VALUES ($1,$2::jsonb,$3)
        ON CONFLICT(uid) DO UPDATE SET record=excluded.record, expires_at=excluded.expires_at`,
        [user.id, JSON.stringify(record), new Date(expiresAt)],
      );
    }
  }

  async function forget(tx, user) {
    if (redis) await redis.del(storageKey(user.id, user.contact));
    else
      await tx.query("DELETE FROM email_otp_challenges WHERE uid=$1", [
        user.id,
      ]);
  }

  async function quota(action, req, email) {
    const caps = action === "verify" ? [60, 20] : [30, 5];
    for (const [index, key] of [
      hmac(action, "ip", req.ip),
      hmac(action, "email", email),
    ].entries()) {
      const value = await one(
        db,
        `INSERT INTO email_otp_limits(key,hits,expires_at) VALUES ($1,1,now()+interval '1 hour')
        ON CONFLICT(key) DO UPDATE SET hits=CASE WHEN email_otp_limits.expires_at<=now() THEN 1 ELSE LEAST(email_otp_limits.hits+1, $2::int+1) END,
        expires_at=CASE WHEN email_otp_limits.expires_at<=now() THEN excluded.expires_at ELSE email_otp_limits.expires_at END RETURNING hits`,
        [key, caps[index]],
      );
      if (value.hits > caps[index])
        fail(429, "Too many requests. Try again later.");
    }
  }

  function capability(req, email) {
    let claims;
    try {
      claims = app.jwt.verify(
        req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1] ?? "",
      );
    } catch {}
    if (claims?.scope !== purpose || claims.email !== email)
      fail(401, "Sign in again to verify your email.");
    return claims.sub;
  }

  async function lockedUser(tx, uid, email) {
    return one(
      tx,
      `SELECT id, contact FROM users WHERE id=$1 AND contact=$2 AND NOT suspended AND NOT email_verified FOR UPDATE`,
      [uid, email],
    );
  }

  function usable(record) {
    return record?.expiresAt > now() && record.attempts < maxAttempts;
  }

  async function issue(req, user, { onlyIfNeeded = false } = {}) {
    if (onlyIfNeeded) {
      const existing = await read(db, user);
      if (usable(existing)) return { resendAvailableAt: existing.resendAt };
    }
    await quota("send", req, user.contact);
    return db.transaction(async (tx) => {
      if (!(await lockedUser(tx, user.id, user.contact))) return {};
      const previous = await read(tx, user);
      if (onlyIfNeeded && usable(previous)) return { resendAvailableAt: previous.resendAt };
      if (previous?.resendAt > now()) {
        if (onlyIfNeeded) return { resendAvailableAt: previous.resendAt };
        const err = Object.assign(
          new Error("Wait before requesting another code."),
          { statusCode: 429, code: "OTP_COOLDOWN", retryAt: previous.resendAt },
        );
        throw err;
      }
      if (!deliver) return { deliveryFailed: true };
      const id = randomUUID();
      let code;
      do {
        code = String(randomInt(0, 1_000_000)).padStart(6, "0");
      } while (
        previous &&
        hmac("code", user.id, user.contact, previous.id, code) ===
          previous.digest
      );
      try {
        await deliver(
          { email: user.contact, code, expirySeconds: expiry, id },
          tx,
        );
      } catch {
        return { deliveryFailed: true };
      }
      const issuedAt = now();
      const record = {
        id,
        digest: hmac("code", user.id, user.contact, id, code),
        attempts: 0,
        expiresAt: issuedAt + expiry * 1000,
        resendAt: issuedAt + cooldown * 1000,
      };
      await write(tx, user, record);
      return { resendAvailableAt: record.resendAt };
    });
  }

  async function pending(user, issued) {
    const email = user.contact;
    const [local, domain] = email.split("@");
    const resendAvailableAt = issued
      ? issued.resendAvailableAt
      : (await read(db, user).catch(() => null))?.resendAt;
    return {
      verificationRequired: true,
      email,
      maskedEmail: `${local[0]}•••@${domain}`,
      verificationToken: app.jwt.sign(
        { sub: user.id, scope: purpose, email },
        { expiresIn: "20m" },
      ),
      resendAvailableAt: resendAvailableAt || 0,
      ...(issued?.deliveryFailed ? { deliveryFailed: true } : {}),
    };
  }

  function routes(session) {
    const send = async (req) => {
      const email = normalizedEmail(req.body?.email);
      if (req.body?.purpose !== undefined && req.body.purpose !== purpose)
        fail(400, "Invalid verification purpose.");
      const uid = capability(req, email);
      const outcome = await issue(req, { id: uid, contact: email });
      if (outcome.deliveryFailed)
        fail(503, "Email could not be sent. Try again in a moment.");
      return { ...genericResponse, ...outcome };
    };
    app.post("/auth/send-otp", send);
    app.post("/auth/resend-otp", send);
    app.post("/auth/verify-otp", async (req) => {
      const email = normalizedEmail(req.body?.email);
      const uid = capability(req, email);
      await quota("verify", req, email);
      const code = req.body?.otp;
      if (typeof code !== "string" || !/^\d{6}$/.test(code))
        fail(400, "Enter the six-digit code.");
      const result = await db.transaction(async (tx) => {
        const user = await lockedUser(tx, uid, email);
        if (!user) return null;
        const record = await read(tx, user);
        if (
          !record ||
          record.expiresAt <= now() ||
          record.attempts >= maxAttempts
        )
          return null;
        const actual = hmac("code", uid, email, record.id, code);
        if (
          !timingSafeEqual(
            Buffer.from(actual, "hex"),
            Buffer.from(record.digest, "hex"),
          )
        ) {
          await write(tx, user, { ...record, attempts: record.attempts + 1 });
          return null;
        }
        await tx.query(
          "UPDATE users SET email_verified=true, email_verified_at=now(), verified=true WHERE id=$1",
          [uid],
        );
        await tx.query("DELETE FROM sessions WHERE uid=$1", [uid]);
        if (!redis) await forget(tx, user);
        return session(tx, user);
      });
      if (!result)
        fail(400, "Code invalid or expired. Check it or request a new code.");
      if (redis) await forget(db, { id: uid, contact: email }).catch(() => {});
      return result;
    });

    app.post("/auth/change-email", async (req) => {
      const email = normalizedEmail(req.body?.email);
      const next = normalizedEmail(req.body?.newEmail);
      const uid = capability(req, email);
      if (email === next) fail(400, "Enter a different email address.");
      await quota("change", req, email);
      const user = await db
        .transaction(async (tx) => {
          const previous = await lockedUser(tx, uid, email);
          if (!previous) fail(401, "Sign in again to change your email.");
          const changed = await one(
            tx,
            `UPDATE users SET contact=$2, verified=false WHERE id=$1
          AND NOT EXISTS (SELECT 1 FROM users WHERE contact=$2) RETURNING id, contact`,
            [uid, next],
          );
          if (!changed)
            fail(409, "Unable to use that email address. Try another address.");
          if (!redis) await forget(tx, previous);
          return changed;
        })
        .catch((error) => {
          if (error.code === "23505")
            fail(409, "Unable to use that email address. Try another address.");
          throw error;
        });
      const outcome = await issue(req, user).catch(() => ({
        deliveryFailed: true,
      }));
      return pending(user, outcome);
    });
  }

  return { routes, issue, pending };
}
