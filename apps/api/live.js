import { createClient } from "redis";
import { one, rows } from "./db.js";

export async function live(app, db, url) {
  const sockets = new Set();
  const userSockets = new Map();
  let pub, sub;
  let onMessage = null;

  const trackUser = (uid, socket) => {
    let set = userSockets.get(uid);
    if (!set) {
      set = new Set();
      userSockets.set(uid, set);
    }
    set.add(socket);
  };

  const untrackUser = (uid, socket) => {
    if (!uid) return;
    const set = userSockets.get(uid);
    if (!set) return;
    set.delete(socket);
    if (set.size === 0) userSockets.delete(uid);
  };

  const sendToUser = (targetUid, payload) => {
    const text = typeof payload === "string" ? payload : JSON.stringify(payload);
    const set = userSockets.get(targetUid);
    if (!set) return;
    for (const sock of set) {
      if (sock.readyState === 1) sock.send(text);
    }
  };

  const sendAll = (payload) => {
    const text = typeof payload === "string" ? payload : JSON.stringify(payload);
    for (const socket of sockets) {
      if (socket.readyState === 1) socket.send(text);
    }
  };

  const broadcastRule = (version) =>
    sendAll({ type: "rule_updated", version });

  const broadcastGroup = (raw) => {
    sendAll(raw);
  };

  const deliverSignal = (raw) => {
    try {
      const msg = typeof raw === "string" ? JSON.parse(raw) : raw;
      if (msg?.to) sendToUser(msg.to, msg);
    } catch {}
  };

  if (url) {
    pub = createClient({ url });
    sub = pub.duplicate();
    for (const client of [pub, sub])
      client.on("error", (error) => app.log.error(error));
    await Promise.all([pub.connect(), sub.connect()]);
    await sub.subscribe("rules:invalidated", broadcastRule);
    await sub.subscribe("groups:events", broadcastGroup);
    await sub.subscribe("rtc:signals", deliverSignal);
    await sub.subscribe("user:events", deliverSignal);
    sub.on("ready", () => {
      one(db, "SELECT COALESCE(MAX(id),0)::text AS version FROM rule_events")
        .then(({ version }) => broadcastRule(version))
        .catch((error) => app.log.error(error));
    });
  }

  let running;
  async function flush() {
    const check = await one(
      db,
      "SELECT EXISTS (SELECT 1 FROM rule_events WHERE NOT delivered) AS pending",
    );
    if (!check?.pending) return;
    await db.transaction(async (tx) => {
      const events = await rows(
        tx,
        "SELECT id FROM rule_events WHERE NOT delivered ORDER BY id LIMIT 100 FOR UPDATE SKIP LOCKED",
      );
      if (!events.length) return;
      const version = String(events.at(-1).id);
      if (pub) await pub.publish("rules:invalidated", version);
      else broadcastRule(version);
      await tx.query(
        "UPDATE rule_events SET delivered=true WHERE id=ANY($1::bigint[])",
        [events.map((e) => e.id)],
      );
    });
  }

  const timer = setInterval(() => {
    running ??= flush()
      .catch((error) => app.log.error(error))
      .finally(() => {
        running = null;
      });
  }, 500);
  timer.unref();

  app.get("/events", { websocket: true }, async (socket, req) => {
    sockets.add(socket);
    let uid = null;
    const queryToken = req.query?.token;
    if (typeof queryToken === "string" && queryToken) {
      try {
        const decoded = app.jwt.verify(queryToken);
        if (decoded.scope) throw Error("Invalid session token.");
        const user = await one(
          db,
          "SELECT id FROM users WHERE id=$1 AND NOT suspended AND email_verified",
          [decoded.sub],
        );
        if (user) {
          uid = user.id;
          trackUser(uid, socket);
        }
      } catch {}
    }
    socket.on("message", async (raw) => {
      let msg;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== "string") return;
      if (msg.type === "auth" && typeof msg.token === "string") {
        try {
          const decoded = app.jwt.verify(msg.token);
          if (decoded.scope) throw Error("Invalid session token.");
          const user = await one(
            db,
            "SELECT id FROM users WHERE id=$1 AND NOT suspended AND email_verified",
            [decoded.sub],
          );
          if (user) {
            untrackUser(uid, socket);
            uid = user.id;
            trackUser(uid, socket);
            socket.send(JSON.stringify({ type: "authed" }));
          }
        } catch {
          socket.send(
            JSON.stringify({
              type: "error",
              status: 401,
              message: "Invalid session token.",
            }),
          );
        }
        return;
      }
      if (msg.type === "rtc:signal" && uid && typeof msg.tid === "string" && typeof msg.callId === "string") {
        try {
          const peer = await one(db, `
            SELECT CASE WHEN t.user1_id=$3 THEN t.user2_id ELSE t.user1_id END AS uid
            FROM direct_calls c JOIN dm_threads t ON t.id=c.tid
            JOIN users a ON a.id=t.user1_id JOIN users b ON b.id=t.user2_id
            WHERE c.id=$1 AND t.id=$2 AND $3 IN (a.id, b.id)
              AND c.status='active' AND c.expires_at>now() AND NOT a.suspended AND NOT b.suspended
              AND EXISTS (SELECT 1 FROM friend_requests f WHERE f.status='accepted'
                AND ((f.from_uid=a.id AND f.to_uid=b.id) OR (f.from_uid=b.id AND f.to_uid=a.id)))`,
            [msg.callId, msg.tid, uid]);
          if (!peer || (msg.to && msg.to !== peer.uid)) return;
          const envelope = { type: "rtc:signal", tid: msg.tid, callId: msg.callId, from: uid, to: peer.uid, signal: msg.signal };
          if (pub?.isReady) await pub.publish("rtc:signals", JSON.stringify(envelope));
          else sendToUser(peer.uid, envelope);
        } catch {}
        return;
      }
      if (msg.type === "rtc:signal" && uid && typeof msg.gid === "string" && typeof msg.callId === "string") {
        try {
          const sender = await one(
            db,
            "SELECT uid FROM members WHERE gid=$1 AND uid=$2",
            [msg.gid, uid],
          );
          if (!sender) return;
          const targets = msg.to
            ? [msg.to]
            : (
                await rows(
                  db,
                  `SELECT uid FROM call_participants
                   WHERE call_id=$1 AND status='joined' AND uid<>$2`,
                  [msg.callId, uid],
                )
              ).map((r) => r.uid);
          for (const targetUid of targets) {
            const member = await one(
              db,
              "SELECT uid FROM members WHERE gid=$1 AND uid=$2",
              [msg.gid, targetUid],
            );
            if (!member) continue;
            const envelope = {
              type: "rtc:signal",
              gid: msg.gid,
              callId: msg.callId,
              from: uid,
              to: targetUid,
              signal: msg.signal,
            };
            if (pub?.isReady) {
              await pub.publish("rtc:signals", JSON.stringify(envelope));
            } else {
              sendToUser(targetUid, envelope);
            }
          }
        } catch {}
        return;
      }
      if (onMessage && (msg.type === "location:update" || msg.type === "location:stop")) {
        if (!uid) {
          socket.send(
            JSON.stringify({
              type: "error",
              status: 401,
              message: "Sign in to update location.",
            }),
          );
          return;
        }
        try {
          const user = await one(
            db,
            "SELECT id,name,contact,dob::text,org,region,admin,admin_scope,verified FROM users WHERE id=$1 AND NOT suspended",
            [uid],
          );
          if (!user) {
            socket.send(
              JSON.stringify({
                type: "error",
                status: 401,
                message: "Account unavailable.",
              }),
            );
            return;
          }
          const result = await onMessage(msg, user);
          socket.send(
            JSON.stringify({ type: msg.type + ":ack", ok: true, result }),
          );
        } catch (error) {
          socket.send(
            JSON.stringify({
              type: "error",
              status: error?.statusCode || 400,
              code: error?.code,
              message: error?.message || "Location update failed.",
            }),
          );
        }
      }
    });
    socket.on("close", () => {
      sockets.delete(socket);
      untrackUser(uid, socket);
    });
  });

  app.addHook("onClose", async () => {
    clearInterval(timer);
    await running;
    for (const socket of sockets) socket.close();
    if (sub) await Promise.all([sub.quit(), pub.quit()]);
  });

  async function cache(tx, user, resolve) {
    const { version } = await one(
      tx,
      "SELECT COALESCE(MAX(id),0)::text AS version FROM rule_events",
    );
    const key = JSON.stringify([
      "circleup:rules",
      version,
      user.region,
      user.org,
    ]);
    const cached = pub?.isReady && (await pub.get(key));
    if (cached) return JSON.parse(cached);
    const result = await resolve(tx, user);
    if (pub?.isReady) await pub.set(key, JSON.stringify(result), { EX: 300 });
    return result;
  }

  async function publish(type, gid, payload = {}) {
    const message = JSON.stringify({ type, gid, ...payload });
    if (pub?.isReady) {
      await pub.publish("groups:events", message);
    } else {
      sendAll(message);
    }
  }

  async function publishToUser(targetUid, type, payload = {}) {
    if (!targetUid) return;
    const envelope = { to: targetUid, type, ...payload };
    if (pub?.isReady) {
      await pub.publish("user:events", JSON.stringify(envelope));
    } else {
      sendToUser(targetUid, envelope);
    }
  }

  async function setCacheValue(key, value, ttlSec) {
    if (pub?.isReady) {
      await pub.set(key, JSON.stringify(value), { EX: ttlSec });
    }
  }

  async function deleteCacheKey(key) {
    if (pub?.isReady) {
      await pub.del(key);
    }
  }

  function setMessageHandler(fn) {
    onMessage = fn;
  }

  function socketCount() {
    return sockets.size;
  }

  function redisReady() {
    return Boolean(pub?.isReady);
  }

  return {
    cache,
    publish,
    publishToUser,
    setCacheValue,
    deleteCacheKey,
    setMessageHandler,
    socketCount,
    redisReady,
  };
}
