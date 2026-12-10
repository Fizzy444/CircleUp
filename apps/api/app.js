import Fastify from "fastify";
import jwt from "@fastify/jwt";
import limit from "@fastify/rate-limit";
import websocket from "@fastify/websocket";
import { randomBytes } from "node:crypto";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { database, one } from "./db.js";
import { authRoutes, digest } from "./auth.js";
import { createEmailOtp } from "./email-otp.js";
import { verificationEmail } from "./email.js";
import { createGmailEmailService, gmailConfiguration } from "./gmail.js";
import { effective, fail } from "./policy.js";
import { groups, listGroupsForUser } from "./groups.js";
import { moderation } from "./moderation.js";
import { live } from "./live.js";
import { contactRoutes } from "./contact.js";
import { createMediaStorage } from "./storage.js";
import { locationRoutes } from "./location.js";
import { photoRoutes, publicPhotoMediaRoutes } from "./photos.js";
import { expenseRoutes } from "./expenses.js";
import { notificationRoutes, pushDispatcher } from "./notifications.js";
import { eventRoutes } from "./events.js";
import { callRoutes } from "./calls.js";
import { messageRoutes } from "./messages.js";
import { friendRoutes, loadFriendsData } from "./friends.js";
import { dmRoutes, listDmThreads } from "./dms.js";
import { currentDirectCall } from "./direct-calls.js";
import {
  formatMe,
  profileRoutes,
  publicProfileRoutes,
} from "./profile.js";
import { createMetrics } from "./metrics.js";
import { openapi, requestBodies } from "@circleup/shared/contracts";
async function localSecret(dir) {
  await mkdir(dir, { recursive: true });
  const file = dir + "/jwt-secret";
  try {
    await writeFile(file, randomBytes(48).toString("hex"), {
      flag: "wx",
      mode: 0o600,
    });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
  return readFile(file, "utf8");
}
export async function createApp(options = {}) {
  const app = Fastify({
    logger: options.logger ?? false,
    bodyLimit: 16384,
    trustProxy: options.trustProxy ?? (process.env.TRUST_PROXY?.split(",").map((entry) => entry.trim()).filter(Boolean) || false),
    ajv: { customOptions: { coerceTypes: false, removeAdditional: false } },
  });
  app.addHook("onRoute", (route) => {
    const body = requestBodies.get(route.method + " " + route.url);
    if (body) route.schema = { ...route.schema, body };
  });
  app.get("/openapi.json", async () => openapi);
  const secret = options.secret || process.env.JWT_SECRET;
  if (
    !secret &&
    (process.env.NODE_ENV === "production" || process.env.DATABASE_URL)
  )
    throw Error("Set JWT_SECRET for shared deployments.");
  const gmailConfig = options.emailOtp?.deliver ? null : gmailConfiguration();
  const db = options.db || (await database());
  const emailService = gmailConfig && createGmailEmailService(gmailConfig, { db, log: options.emailLog || app.log });
  const deliverEmail = (email, code, expirySeconds, tx) => emailService.sendEmail({ to: email, ...verificationEmail(code, expirySeconds) }, tx);
  app.addHook("onClose", () => db.close());
  const signingKey =
    secret || (await localSecret(process.env.DATA_DIR || ".data"));
  await app.register(jwt, { secret: signingKey });
  await app.register(limit, {
    max: options.rateLimitMax ?? Number(process.env.RATE_LIMIT_MAX || 600),
    timeWindow: "1 minute",
  });
  await app.register(websocket);
  app.setErrorHandler((err, req, reply) => {
    const status = err.statusCode || 500;
    if (status >= 500) req.log.error(err);
    reply
      .code(status)
      .send({
        message: status >= 500 ? "Request failed. Try again." : err.message,
        ...(status < 500 && err.code ? { code: err.code } : {}),
        ...(status === 429 && err.retryAt ? { retryAt: err.retryAt } : {}),
      });
  });
  const emailOtp = createEmailOtp(app, db, {
    signingKey, redisUrl: options.redisUrl ?? process.env.REDIS_URL, settings: options.emailOtp,
    deliverEmail: emailService && (({ email, code, expirySeconds }, tx) => deliverEmail(email, code, expirySeconds, tx)),
  });
  await authRoutes(app, db, emailOtp);
  const liveHub = await live(app, db, options.redisUrl ?? process.env.REDIS_URL);
  const metrics = createMetrics({ db, liveHub, emailOutcomes: emailService?.outcomes });
  app.addHook("onRequest", async (req) => {
    req.startedAtNs = process.hrtime.bigint();
  });
  app.addHook("onResponse", async (req, reply) => {
    if (!req.startedAtNs) return;
    const elapsedSec = Number(process.hrtime.bigint() - req.startedAtNs) / 1e9;
    const route = req.routeOptions?.url || req.url.split("?")[0];
    metrics.observeRequest(req.method, route, reply.statusCode, elapsedSec);
  });
  const storage =
    options.storage ||
    createMediaStorage({
      mediaDir:
        options.mediaDir ??
        (options.db && !process.env.DATA_DIR ? "memory://" : undefined),
    });
  publicPhotoMediaRoutes(app, db, storage, signingKey);
  publicProfileRoutes(app, db, storage);
  app.get("/health", async () => ({ ok: true }));
  app.get("/ready", async (_req, reply) => {
    try {
      await db.query("SELECT 1");
      const redisConfigured = Boolean(
        options.redisUrl ?? process.env.REDIS_URL,
      );
      const redisOk = !redisConfigured || liveHub.redisReady();
      if (!redisOk) {
        return reply.code(503).send({ ok: false, db: true, redis: false });
      }
      return { ok: true, db: true, redis: redisOk };
    } catch {
      return reply.code(503).send({ ok: false, db: false });
    }
  });
  app.get("/metrics", async (_req, reply) =>
    reply
      .header("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
      .send(await metrics.render()),
  );
  app.get("/invites/:token", async (req) => {
    const invite = await one(
      db,
      `SELECT g.name,(i.contact<>'') AS addressed FROM groups g JOIN invites i ON i.gid=g.id
      WHERE i.digest=$1 AND i.status='pending' AND i.expires>now()`,
      [digest(req.params.token)],
    );
    if (!invite)
      fail(410, "Invitation unavailable. Ask the owner for a new link.");
    return invite;
  });
  await app.register(async (secure) => {
    secure.addHook("preHandler", async (req) => {
      await req.jwtVerify();
      if (req.user.scope) fail(403, "Verify your email before continuing.", "EMAIL_VERIFICATION_REQUIRED");
      const user = await one(
        db,
        `SELECT id,name,contact,dob::text,org,region,admin,admin_scope,verified,email_verified,email_verified_at,
                bio,status_text,avatar_color,avatar_key,avatar_version
         FROM users
         WHERE id=$1 AND NOT suspended`,
        [req.user.sub],
      );
      if (!user) fail(401, "Account unavailable.");
      if (!user.email_verified) fail(403, "Verify your email before continuing.", "EMAIL_VERIFICATION_REQUIRED");
      req.user = user;
    });
    secure.get("/me", async (req) => formatMe(req.user));
    secure.get("/bootstrap", (req) =>
      db.transaction(async (tx) => {
        const groupList = await listGroupsForUser(tx, req.user.id);
        const friends = await loadFriendsData(tx, req.user.id);
        const dms = await listDmThreads(tx, req.user.id);
        const directCall = await currentDirectCall(tx, req.user.id);
        return {
          user: formatMe(req.user),
          groups: groupList,
          friends,
          dms: dms.threads,
          directCall,
        };
      }),
    );
    profileRoutes(secure, db, storage, liveHub);
    contactRoutes(
      secure,
      db,
      options.deliver || (emailService && (({ contact, code }, tx) => deliverEmail(contact, code, 600, tx))),
      signingKey,
    );
    secure.get("/rules", (req) =>
      db.transaction((tx) => liveHub.cache(tx, req.user, effective)),
    );
    groups(secure, db, liveHub);
    locationRoutes(secure, db, liveHub);
    photoRoutes(secure, db, storage, liveHub, signingKey);
    expenseRoutes(secure, db, liveHub);
    messageRoutes(secure, db, liveHub, signingKey);
    friendRoutes(secure, db, liveHub);
    dmRoutes(secure, db, liveHub);
    const deliverPush =
      options.deliverPush ||
      pushDispatcher(
        process.env.PUSH_WEBHOOK_URL,
        process.env.PUSH_WEBHOOK_TOKEN,
      );
    notificationRoutes(secure, db);
    await eventRoutes(
      secure,
      db,
      liveHub,
      deliverPush,
      options.redisUrl ?? process.env.REDIS_URL,
    );
    await callRoutes(secure, db, liveHub, deliverPush, signingKey);
    await secure.register(async (admin) => moderation(admin, db), {
      prefix: "/admin",
    });
  });
  return app;
}
