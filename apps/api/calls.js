import { createHmac, randomUUID } from "node:crypto";
import { one, rows } from "./db.js";
import { notifyGroupMembers } from "./notifications.js";
import {
  effective,
  enforceFeature,
  fail,
  groupFor,
} from "./policy.js";

function base64Url(input) {
  return Buffer.from(input)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function signHs256Jwt(payload, secret) {
  const header = base64Url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = base64Url(JSON.stringify(payload));
  const sig = base64Url(
    createHmac("sha256", secret).update(`${header}.${body}`).digest(),
  );
  return `${header}.${body}.${sig}`;
}

export function createLivekitToken({
  room,
  uid,
  name,
  ttlSec,
  apiKey,
  apiSecret,
}) {
  const now = Math.floor(Date.now() / 1000);
  const exp = now + Math.max(30, Math.min(ttlSec, 3600));
  return signHs256Jwt(
    {
      iss: apiKey,
      sub: uid,
      name,
      nbf: now - 5,
      exp,
      video: {
        room,
        roomJoin: true,
        canPublish: true,
        canSubscribe: true,
      },
    },
    apiSecret,
  );
}

async function deleteLivekitRoom(room, livekitUrl, apiKey, apiSecret) {
  if (!livekitUrl || !apiKey || !apiSecret) return;
  try {
    const httpUrl = livekitUrl.replace(/^ws:/, "http:").replace(/^wss:/, "https:");
    const now = Math.floor(Date.now() / 1000);
    const adminToken = signHs256Jwt(
      { iss: apiKey, nbf: now - 5, exp: now + 60, video: { roomAdmin: true, room } },
      apiSecret,
    );
    await fetch(
      httpUrl.replace(/\/$/, "") + "/twirp/livekit.RoomService/DeleteRoom",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + adminToken,
        },
        body: JSON.stringify({ room }),
      },
    );
  } catch {}
}

async function loadCall(tx, callId) {
  const call = await one(
    tx,
    `SELECT c.id, c.gid, c.event_id AS "eventId", c.livekit_room AS "livekitRoom",
            c.started_by AS "startedBy", u.name AS "startedByName",
            c.max_participants AS "maxParticipants", c.max_duration_sec AS "maxDurationSec",
            c.expires_at::text AS "expiresAt", c.ended_at::text AS "endedAt",
            c.end_reason AS "endReason", c.created_at::text AS "createdAt",
            e.title AS "eventTitle"
     FROM call_sessions c
     JOIN users u ON u.id=c.started_by
     LEFT JOIN events e ON e.id=c.event_id
     WHERE c.id=$1`,
    [callId],
  );
  if (!call) return null;
  const participants = await rows(
    tx,
    `SELECT p.uid, u.name, p.status, p.joined_at::text AS "joinedAt", p.left_at::text AS "leftAt"
     FROM call_participants p
     JOIN users u ON u.id=p.uid
     WHERE p.call_id=$1
     ORDER BY p.joined_at ASC NULLS LAST, p.uid ASC`,
    [callId],
  );
  return {
    ...call,
    status: call.endedAt ? "ended" : "active",
    participants,
  };
}

export async function reconcileExpiredCalls(
  db,
  liveHub,
  { gid = null, livekitUrl = "", apiKey = "", apiSecret = "" } = {},
) {
  const closed = await db.transaction(async (tx) => {
    const overdue = await rows(
      tx,
      gid
        ? `UPDATE call_sessions
           SET ended_at=expires_at, end_reason='expired'
           WHERE gid=$1 AND ended_at IS NULL AND expires_at<=now()
           RETURNING id, gid, livekit_room`
        : `UPDATE call_sessions
           SET ended_at=expires_at, end_reason='expired'
           WHERE ended_at IS NULL AND expires_at<=now()
           RETURNING id, gid, livekit_room`,
      gid ? [gid] : [],
    );
    if (overdue.length) {
      await tx.query(
        `UPDATE call_participants
         SET status='left', left_at=now()
         WHERE call_id = ANY($1::text[]) AND status='joined'`,
        [overdue.map((c) => c.id)],
      );
    }
    return overdue;
  });

  for (const room of closed) {
    await deleteLivekitRoom(room.livekit_room, livekitUrl, apiKey, apiSecret);
    await liveHub.publish("call_ended", room.gid, {
      callId: room.id,
      reason: "expired",
    });
  }
  return closed.length;
}

export async function callRoutes(app, db, liveHub, deliverPush, signingKey) {
  const livekitUrl = process.env.LIVEKIT_URL || "";
  const apiKey = process.env.LIVEKIT_API_KEY || "circleup-dev";
  const apiSecret = process.env.LIVEKIT_API_SECRET || signingKey;

  await reconcileExpiredCalls(db, liveHub, {
    livekitUrl,
    apiKey,
    apiSecret,
  });

  let runningCallCleanup;
  const callTimer = setInterval(() => {
    runningCallCleanup ??= reconcileExpiredCalls(db, liveHub, {
      livekitUrl,
      apiKey,
      apiSecret,
    })
      .catch((err) => app.log.error(err))
      .finally(() => {
        runningCallCleanup = null;
      });
  }, 5000);
  callTimer.unref();
  app.addHook("onClose", async () => {
    clearInterval(callTimer);
    await runningCallCleanup;
  });

  function issueRoomToken(call, user) {
    const remainingSec = Math.max(
      30,
      Math.floor((new Date(call.expiresAt).getTime() - Date.now()) / 1000),
    );
    return createLivekitToken({
      room: call.livekitRoom,
      uid: user.id,
      name: user.name,
      ttlSec: remainingSec,
      apiKey,
      apiSecret,
    });
  }

  app.get("/groups/:id/calls", async (req) => {
    await reconcileExpiredCalls(db, liveHub, {
      gid: req.params.id,
      livekitUrl,
      apiKey,
      apiSecret,
    });
    return db.transaction(async (tx) => {
      const group = await groupFor(tx, req.params.id, req.user);
      const policy = await effective(tx, group);
      const sessionRows = await rows(
        tx,
        `SELECT id FROM call_sessions WHERE gid=$1 ORDER BY created_at DESC LIMIT 15`,
        [group.id],
      );
      const calls = [];
      for (const s of sessionRows) {
        const loaded = await loadCall(tx, s.id);
        if (loaded) calls.push(loaded);
      }
      return {
        enabled: Boolean(policy["feature.calls_enabled"]),
        maxParticipants: policy["call.max_participants"],
        maxDurationSec: policy["call.max_duration_sec"],
        livekitUrl,
        activeCalls: calls.filter((c) => c.status === "active"),
        history: calls.filter((c) => c.status === "ended"),
      };
    });
  });

  app.get("/groups/:id/calls/:cid", async (req) => {
    await reconcileExpiredCalls(db, liveHub, {
      gid: req.params.id,
      livekitUrl,
      apiKey,
      apiSecret,
    });
    return db.transaction(async (tx) => {
      const group = await groupFor(tx, req.params.id, req.user);
      const row = await one(
        tx,
        "SELECT id FROM call_sessions WHERE id=$1 AND gid=$2",
        [req.params.cid, group.id],
      );
      if (!row) fail(404, "Call not found.");
      const call = await loadCall(tx, row.id);
      return { ...call, livekitUrl };
    });
  });

  app.post("/groups/:id/calls", async (req) => {
    const eventId = req.body?.eventId || null;
    await reconcileExpiredCalls(db, liveHub, {
      gid: req.params.id,
      livekitUrl,
      apiKey,
      apiSecret,
    });

    const outcome = await db.transaction(async (tx) => {
      const group = await groupFor(tx, req.params.id, req.user, false, true);
      await tx.query("LOCK TABLE rules IN SHARE MODE");
      const policy = await effective(tx, group);
      enforceFeature(
        policy,
        "feature.calls_enabled",
        "Group calls are disabled by policy.",
      );

      let eventTitle = null;
      if (eventId) {
        const ev = await one(
          tx,
          "SELECT id, title FROM events WHERE id=$1 AND gid=$2 AND cancelled_at IS NULL",
          [eventId, group.id],
        );
        if (!ev) fail(404, "Event not found.");
        eventTitle = ev.title;
      }

      const existing = await one(
        tx,
        eventId
          ? `SELECT * FROM call_sessions
             WHERE gid=$1 AND event_id=$2 AND ended_at IS NULL AND expires_at>now()
             FOR UPDATE`
          : `SELECT * FROM call_sessions
             WHERE gid=$1 AND event_id IS NULL AND ended_at IS NULL AND expires_at>now()
             FOR UPDATE`,
        eventId ? [group.id, eventId] : [group.id],
      );

      let callId;
      let created = false;
      if (existing) {
        callId = existing.id;
        const already = await one(
          tx,
          "SELECT status FROM call_participants WHERE call_id=$1 AND uid=$2",
          [callId, req.user.id],
        );
        if (already?.status !== "joined") {
          const { count } = await one(
            tx,
            "SELECT count(*)::int AS count FROM call_participants WHERE call_id=$1 AND status='joined'",
            [callId],
          );
          const cap = Math.min(
            existing.max_participants,
            policy["call.max_participants"],
          );
          if (count >= cap) {
            fail(403, "Call participant limit reached.", "RULE_VIOLATION");
          }
          await tx.query(
            `INSERT INTO call_participants(call_id, uid, status, joined_at, left_at)
             VALUES ($1, $2, 'joined', now(), NULL)
             ON CONFLICT(call_id, uid) DO UPDATE SET status='joined', joined_at=now(), left_at=NULL`,
            [callId, req.user.id],
          );
        }
      } else {
        callId = randomUUID();
        created = true;
        const maxParticipants = policy["call.max_participants"];
        const maxDurationSec = policy["call.max_duration_sec"];
        const expiresAt = new Date(
          Date.now() + maxDurationSec * 1000,
        ).toISOString();
        await tx.query(
          `INSERT INTO call_sessions(id, gid, event_id, livekit_room, started_by, max_participants, max_duration_sec, expires_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz)`,
          [
            callId,
            group.id,
            eventId,
            `circleup-${callId}`,
            req.user.id,
            maxParticipants,
            maxDurationSec,
            expiresAt,
          ],
        );
        await tx.query(
          `INSERT INTO call_participants(call_id, uid, status, joined_at)
           VALUES ($1, $2, 'joined', now())`,
          [callId, req.user.id],
        );
      }

      const call = await loadCall(tx, callId);
      return {
        created,
        groupName: group.name,
        eventTitle,
        call,
        token: issueRoomToken(call, req.user),
      };
    });

    if (outcome.created) {
      await liveHub.publish("call_ringing", req.params.id, {
        callId: outcome.call.id,
        eventId: outcome.call.eventId,
        eventTitle: outcome.eventTitle,
        groupName: outcome.groupName,
        startedBy: req.user.id,
        startedByName: req.user.name,
      });
      await notifyGroupMembers(db, deliverPush, {
        gid: req.params.id,
        excludeUid: req.user.id,
        type: "call_ringing",
        title: outcome.eventTitle || outcome.groupName,
        body: `${req.user.name} started a group call`,
        data: {
          gid: req.params.id,
          callId: outcome.call.id,
          eventId: outcome.call.eventId,
        },
      }).catch(() => {});
    } else {
      await liveHub.publish("call_updated", req.params.id, {
        callId: outcome.call.id,
      });
    }

    return {
      call: outcome.call,
      token: outcome.token,
      livekitUrl,
    };
  });

  app.post("/groups/:id/calls/:cid/join", async (req) => {
    await reconcileExpiredCalls(db, liveHub, {
      gid: req.params.id,
      livekitUrl,
      apiKey,
      apiSecret,
    });
    const outcome = await db.transaction(async (tx) => {
      const group = await groupFor(tx, req.params.id, req.user, false, true);
      await tx.query("LOCK TABLE rules IN SHARE MODE");
      const policy = await effective(tx, group);
      enforceFeature(
        policy,
        "feature.calls_enabled",
        "Group calls are disabled by policy.",
      );

      const session = await one(
        tx,
        "SELECT * FROM call_sessions WHERE id=$1 AND gid=$2 FOR UPDATE",
        [req.params.cid, group.id],
      );
      if (!session) fail(404, "Call not found.");
      if (
        session.ended_at !== null ||
        new Date(session.expires_at).getTime() <= Date.now()
      ) {
        fail(410, "This call has ended.");
      }

      const existing = await one(
        tx,
        "SELECT status FROM call_participants WHERE call_id=$1 AND uid=$2",
        [session.id, req.user.id],
      );
      if (existing?.status !== "joined") {
        const { count } = await one(
          tx,
          "SELECT count(*)::int AS count FROM call_participants WHERE call_id=$1 AND status='joined'",
          [session.id],
        );
        const cap = Math.min(
          session.max_participants,
          policy["call.max_participants"],
        );
        if (count >= cap) {
          fail(403, "Call participant limit reached.", "RULE_VIOLATION");
        }
        await tx.query(
          `INSERT INTO call_participants(call_id, uid, status, joined_at, left_at)
           VALUES ($1, $2, 'joined', now(), NULL)
           ON CONFLICT(call_id, uid) DO UPDATE SET status='joined', joined_at=now(), left_at=NULL`,
          [session.id, req.user.id],
        );
      }
      const call = await loadCall(tx, session.id);
      return { call, token: issueRoomToken(call, req.user) };
    });

    await liveHub.publish("call_updated", req.params.id, {
      callId: outcome.call.id,
    });
    return {
      call: outcome.call,
      token: outcome.token,
      livekitUrl,
    };
  });

  app.post("/groups/:id/calls/:cid/decline", async (req) => {
    const call = await db.transaction(async (tx) => {
      const group = await groupFor(tx, req.params.id, req.user);
      const session = await one(
        tx,
        "SELECT id, ended_at FROM call_sessions WHERE id=$1 AND gid=$2 FOR UPDATE",
        [req.params.cid, group.id],
      );
      if (!session) fail(404, "Call not found.");
      if (!session.ended_at) {
        await tx.query(
          `INSERT INTO call_participants(call_id, uid, status)
           VALUES ($1, $2, 'declined')
           ON CONFLICT(call_id, uid) DO UPDATE
             SET status = CASE WHEN call_participants.status='joined' THEN 'joined' ELSE 'declined' END`,
          [session.id, req.user.id],
        );
      }
      return loadCall(tx, session.id);
    });
    await liveHub.publish("call_updated", req.params.id, {
      callId: call.id,
    });
    return call;
  });

  app.post("/groups/:id/calls/:cid/leave", async (req) => {
    const outcome = await db.transaction(async (tx) => {
      const group = await groupFor(tx, req.params.id, req.user);
      const session = await one(
        tx,
        "SELECT * FROM call_sessions WHERE id=$1 AND gid=$2 FOR UPDATE",
        [req.params.cid, group.id],
      );
      if (!session) fail(404, "Call not found.");
      await tx.query(
        `UPDATE call_participants
         SET status='left', left_at=now()
         WHERE call_id=$1 AND uid=$2 AND status='joined'`,
        [session.id, req.user.id],
      );
      const { count } = await one(
        tx,
        "SELECT count(*)::int AS count FROM call_participants WHERE call_id=$1 AND status='joined'",
        [session.id],
      );
      let ended = false;
      if (count === 0 && !session.ended_at) {
        await tx.query(
          "UPDATE call_sessions SET ended_at=now(), end_reason='empty' WHERE id=$1",
          [session.id],
        );
        ended = true;
      }
      return { ended, room: session.livekit_room, call: await loadCall(tx, session.id) };
    });

    if (outcome.ended) {
      await deleteLivekitRoom(outcome.room, livekitUrl, apiKey, apiSecret);
      await liveHub.publish("call_ended", req.params.id, {
        callId: outcome.call.id,
        reason: "empty",
      });
    } else {
      await liveHub.publish("call_updated", req.params.id, {
        callId: outcome.call.id,
      });
    }
    return outcome.call;
  });

  app.post("/groups/:id/calls/:cid/end", async (req) => {
    const outcome = await db.transaction(async (tx) => {
      const group = await groupFor(tx, req.params.id, req.user);
      const session = await one(
        tx,
        "SELECT * FROM call_sessions WHERE id=$1 AND gid=$2 FOR UPDATE",
        [req.params.cid, group.id],
      );
      if (!session) fail(404, "Call not found.");
      if (session.started_by !== req.user.id && group.owner !== req.user.id) {
        fail(403, "Only the caller or group owner can end this call.");
      }
      if (!session.ended_at) {
        await tx.query(
          "UPDATE call_sessions SET ended_at=now(), end_reason='ended' WHERE id=$1",
          [session.id],
        );
        await tx.query(
          "UPDATE call_participants SET status='left', left_at=now() WHERE call_id=$1 AND status='joined'",
          [session.id],
        );
      }
      return { room: session.livekit_room, call: await loadCall(tx, session.id) };
    });

    await deleteLivekitRoom(outcome.room, livekitUrl, apiKey, apiSecret);
    await liveHub.publish("call_ended", req.params.id, {
      callId: outcome.call.id,
      reason: "ended",
    });
    return outcome.call;
  });
}
