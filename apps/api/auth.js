import {
  randomBytes,
  randomUUID,
  scrypt,
  timingSafeEqual,
  createHash,
} from "node:crypto";
import { promisify } from "node:util";
import { one } from "./db.js";
import { effective, enforceAge, fail, field } from "./policy.js";
import { normalizedEmail } from "./email-otp.js";
const derive = promisify(scrypt);
export const token = () => randomBytes(32).toString("hex");
export const digest = (value) =>
  createHash("sha256").update(field(value, 512)).digest("hex");
export async function authRoutes(app, db, otp) {
  async function session(tx, user) {
    const refreshToken = token();
    await tx.query(
      "INSERT INTO sessions VALUES ($1,$2,now()+interval '30 days')",
      [digest(refreshToken), user.id],
    );
    return {
      accessToken: app.jwt.sign({ sub: user.id }, { expiresIn: "15m" }),
      refreshToken,
    };
  }
  app.post("/auth/register", async (req) => {
    const { name, dob, password } = req.body || {};
    const identifier = normalizedEmail(req.body?.contact);
    const displayName = field(name, 80);
    if (
      typeof password !== "string" ||
      password.length < 12 ||
      password.length > 256
    )
      fail(400, "Use a password of 12 to 256 characters.");
    const salt = token();
    const hash = (await derive(password, salt, 64)).toString("hex");
    const result = await db.transaction(async (tx) => {
      await tx.query("LOCK TABLE rules IN SHARE MODE");
      const org = process.env.REGISTRATION_ORG || "",
        region = process.env.REGISTRATION_REGION || "";
      enforceAge(dob, await effective(tx, { org, region }), "register");
      const user = await one(
        tx,
        `INSERT INTO users(id,name,contact,password,dob,org,region) VALUES ($1,$2,$3,$4,$5,$6,$7)
        ON CONFLICT(contact) DO NOTHING RETURNING id,contact`,
        [
          randomUUID(),
          displayName,
          identifier,
          salt + "." + hash,
          dob,
          org,
          region,
        ],
      );
      if (!user)
        fail(409, "That contact is already registered. Sign in to continue.");
      return user;
    });
    const issued = await otp.issue(req, result).catch(() => ({ deliveryFailed: true }));
    return otp.pending(result, issued);
  });
  app.post("/auth/login", async (req) => {
    const user = await one(
      db,
      "SELECT id,password,suspended,contact,email_verified FROM users WHERE contact=$1",
      [normalizedEmail(req.body?.contact)],
    );
    const password = req.body?.password;
    if (typeof password !== "string" || password.length > 256)
      fail(400, "Enter your password.");
    const [salt, hash] = (user?.password || "unknown." + "00".repeat(64)).split(
      ".",
    );
    const valid = timingSafeEqual(
      await derive(password, salt, 64),
      Buffer.from(hash, "hex"),
    );
    if (!valid || !user || user.suspended)
      fail(401, "Unable to sign in with these details.");
    if (!user.email_verified) {
      const issued = await otp
        .issue(req, user, { onlyIfNeeded: true })
        .catch(() => ({ deliveryFailed: true }));
      return otp.pending(user, issued);
    }
    return db.transaction((tx) => session(tx, user));
  });
  app.post("/auth/refresh", (req) =>
    db.transaction(async (tx) => {
      const old = await one(
        tx,
        "DELETE FROM sessions WHERE digest=$1 AND expires>now() RETURNING uid",
        [digest(req.body?.refreshToken)],
      );
      const user =
        old &&
        (await one(tx, "SELECT id FROM users WHERE id=$1 AND NOT suspended AND email_verified", [
          old.uid,
        ]));
      if (!user) fail(401, "Your session expired. Sign in again.");
      return session(tx, user);
    }),
  );
  app.post("/auth/logout", async (req) => {
    await db.query("DELETE FROM sessions WHERE digest=$1", [
      digest(req.body?.refreshToken),
    ]);
    return { ok: true };
  });
  otp.routes(session);
}
