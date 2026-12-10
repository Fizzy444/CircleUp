import {
  randomInt,
  randomBytes,
  createHmac,
  timingSafeEqual,
} from "node:crypto";
import { one } from "./db.js";
import { fail } from "./policy.js";

export function contactRoutes(app, db, deliver, secret) {
  const hash = (user, nonce, code) =>
    createHmac("sha256", secret)
      .update([user, nonce, code].join(":"))
      .digest("hex");
  app.post("/me/verification", async (req) => {
    if (req.user.verified) return { verified: true };
    if (!deliver)
      fail(
        503,
        "Automatic verification is unavailable. Contact your administrator.",
      );
    const nonce = randomBytes(16).toString("hex");
    const code = String(randomInt(10000000, 100000000));
    const outcome = await db.transaction(async (tx) => {
      const user = await one(
        tx,
        "SELECT id, contact, verified FROM users WHERE id=$1 FOR UPDATE",
        [req.user.id],
      );
      if (!user) fail(401, "Account unavailable.");
      if (user.verified) return "verified";
      const cooldown = await one(
        tx,
        "SELECT 1 FROM verification WHERE uid=$1 AND issued>now()-interval '1 minute'",
        [user.id],
      );
      if (cooldown) fail(429, "Wait a minute before requesting a new code.");
      try {
        await deliver(
          { type: "verify_contact", contact: user.contact, code },
          tx,
        );
      } catch {
        return "failed";
      }
      await tx.query(
        `INSERT INTO verification(uid,nonce,digest) VALUES ($1,$2,$3)
        ON CONFLICT(uid) DO UPDATE SET nonce=excluded.nonce,digest=excluded.digest, issued=now(),tries=0`,
        [user.id, nonce, hash(user.id, nonce, code)],
      );
      return "sent";
    });
    if (outcome === "failed")
      fail(503, "Email could not be sent. Try again in a moment.");
    return { verified: outcome === "verified" };
  });
  app.post("/me/verification/confirm", async (req) => {
    const { code } = req.body || {};
    if (typeof code !== "string" || !/^\d{8}$/.test(code))
      fail(400, "Enter the eight-digit code.");
    const verified = await db.transaction(async (tx) => {
      await tx.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [req.user.id]);
      const row = await one(
        tx,
        `UPDATE verification SET tries=tries+1 WHERE uid=$1 AND tries<5
        AND issued>now()-interval '10 minutes' RETURNING nonce,digest`,
        [req.user.id],
      );
      if (
        !row ||
        !timingSafeEqual(
          Buffer.from(row.digest, "hex"),
          Buffer.from(hash(req.user.id, row.nonce, code), "hex"),
        )
      )
        return false;
      await tx.query("UPDATE users SET verified=true WHERE id=$1", [
        req.user.id,
      ]);
      await tx.query("DELETE FROM verification WHERE uid=$1", [req.user.id]);
      return true;
    });
    if (!verified)
      fail(
        400,
        "Code invalid or expired. Check the code or request a new one.",
      );
    return { verified };
  });
}
