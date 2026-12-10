import { randomUUID } from "node:crypto";
import { one, rows } from "./db.js";
import { areFriends } from "./friends.js";
import { effective, fail } from "./policy.js";

export async function currentDirectCall(tx, uid) {
  const call = await one(tx, `
    SELECT c.id, c.tid, c.kind, c.status, c.started_by AS "startedBy",
           c.created_at AS "createdAt", c.expires_at AS "expiresAt",
           a.id AS "firstId", a.name AS "firstName", b.id AS "secondId", b.name AS "secondName"
    FROM direct_calls c JOIN dm_threads t ON t.id=c.tid
    JOIN users a ON a.id=t.user1_id JOIN users b ON b.id=t.user2_id
    WHERE $1 IN (a.id, b.id) AND NOT a.suspended AND NOT b.suspended
      AND c.status<>'ended' AND c.expires_at>now()
      AND EXISTS (SELECT 1 FROM friend_requests f WHERE f.status='accepted'
        AND ((f.from_uid=a.id AND f.to_uid=b.id) OR (f.from_uid=b.id AND f.to_uid=a.id)))`, [uid]);
  if (!call) return null;
  const { firstId, firstName, secondId, secondName, ...details } = call;
  const participants = [{ uid: firstId, name: firstName }, { uid: secondId, name: secondName }];
  return {
    ...details,
    peer: participants.find((person) => person.uid !== uid),
    participants: participants.filter((person) => details.status === "active" || person.uid === details.startedBy)
      .map((person) => ({ ...person, status: "joined" })),
  };
}

export function directCallRoutes(app, db, liveHub, dmThreadFor) {
  const notify = (thread) => Promise.all([thread.user1_id, thread.user2_id].map((uid) =>
    liveHub?.publishToUser(uid, "dm_call", { tid: thread.id }),
  ));

  app.get("/dms/calls/current", async (req) => ({ call: await currentDirectCall(db, req.user.id) }));

  app.post("/dms/:id/call", async (req) => {
    const kind = req.body?.kind;
    if (kind !== "voice" && kind !== "video") fail(400, "Choose a voice or video call.");
    const { thread, call } = await db.transaction(async (tx) => {
      const t = await dmThreadFor(tx, req.params.id, req.user);
      const users = await rows(tx, "SELECT id, org, region, suspended FROM users WHERE id=ANY($1::text[]) ORDER BY id FOR UPDATE", [[t.user1_id, t.user2_id]]);
      if (users.some((person) => person.suspended) || !(await areFriends(tx, t.user1_id, t.user2_id))) fail(403, "This conversation is unavailable.");
      for (const person of users) {
        if (!(await effective(tx, person))["feature.calls_enabled"]) fail(403, "Calls are disabled by policy.");
      }
      const existing = await currentDirectCall(tx, req.user.id);
      if (existing?.tid === t.id) return { thread: t, call: existing };
      const peer = req.user.id === t.user1_id ? t.user2_id : t.user1_id;
      if (existing || await currentDirectCall(tx, peer)) fail(409, "One of you is already in a call.");
      await tx.query("UPDATE direct_calls SET status='ended' WHERE tid=$1 AND status<>'ended' AND expires_at<=now()", [t.id]);
      await tx.query("INSERT INTO direct_calls (id, tid, started_by, kind, status, expires_at) VALUES ($1, $2, $3, $4, 'ringing', now() + interval '60 seconds')", [randomUUID(), t.id, req.user.id, kind]);
      return { thread: t, call: await currentDirectCall(tx, req.user.id) };
    });
    await notify(thread);
    return { call };
  });

  async function change(req, answer) {
    const { thread, call } = await db.transaction(async (tx) => {
      const t = await dmThreadFor(tx, req.params.id, req.user);
      const existing = await one(tx, "SELECT started_by, status, expires_at>now() AS open FROM direct_calls WHERE id=$1 AND tid=$2 FOR UPDATE", [req.params.cid, t.id]);
      if (!existing) fail(404, "Call not found.");
      if (answer) {
        if (existing.started_by === req.user.id) fail(403, "Only the recipient can answer.");
        if (!existing.open || existing.status === "ended") fail(409, "This call has ended.");
        if (t.peerSuspended || !(await areFriends(tx, t.user1_id, t.user2_id))) fail(403, "This conversation is unavailable.");
        if (existing.status === "ringing") await tx.query("UPDATE direct_calls SET status='active', expires_at=now() + interval '2 hours' WHERE id=$1", [req.params.cid]);
      } else {
        await tx.query("UPDATE direct_calls SET status='ended' WHERE id=$1", [req.params.cid]);
      }
      return { thread: t, call: await currentDirectCall(tx, req.user.id) };
    });
    await notify(thread);
    return { call };
  }

  app.post("/dms/:id/call/:cid/answer", (req) => change(req, true));
  app.post("/dms/:id/call/:cid/end", (req) => change(req, false));
}
