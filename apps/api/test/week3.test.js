import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import { database } from "../db.js";
import { createApp } from "../app.js";
import { mockEmailOtp, verifyIssued } from "./email-fixture.js";
const emailOtp = mockEmailOtp();
import { processDueReminders } from "../events.js";
import { reconcileExpiredCalls } from "../calls.js";

let db, app;
const pushes = [];

before(async () => {
  db = await database({ url: "", directory: "memory://" });
  app = await createApp({
    db,
    emailOtp,
    secret: "test-only-week3-secret-longer-than-32-bytes",
    redisUrl: "",
    deliverPush: async (payload) => {
      pushes.push(payload);
    },
  });
  await app.listen({ host: "127.0.0.1", port: 0 });
});

after(async () => app?.close());

const password = "correct horse globe 85";

async function call(method, url, body, user, status = 200) {
  const res = await app.inject({
    method,
    url,
    payload: body,
    headers: user ? { authorization: "Bearer " + user.accessToken } : {},
  });
  assert.equal(res.statusCode, status, method + " " + url + " " + res.body);
  const result = res.json();
  return url === "/auth/register" && result.verificationRequired ? verifyIssued(app, result, emailOtp) : result;
}

async function register(name) {
  const tokens = await call("POST", "/auth/register", {
    name,
    contact: name + "@example.test",
    dob: "2000-04-05",
    password,
  });
  const me = await call("GET", "/me", undefined, tokens);
  return { ...tokens, id: me.id, name: me.name };
}

async function addMember(owner, gid, guest) {
  const invite = await call("POST", `/groups/${gid}/invites`, {}, owner);
  await call("POST", `/invites/${invite.token}/accept`, undefined, guest);
}

test("events CRUD, RSVP, and editing or cancelling invalidates pending reminders", async () => {
  pushes.length = 0;
  const owner = await register("ev-owner");
  const guest = await register("ev-guest");
  await call(
    "POST",
    "/me/push-token",
    { platform: "fcm", token: "guest-fcm-token" },
    guest,
  );
  const group = await call(
    "POST",
    "/groups",
    { name: "Weekend hikers" },
    owner,
  );
  await addMember(owner, group.id, guest);

  const startsAt = new Date(Date.now() + 2 * 3600_000).toISOString();
  const created = await call(
    "POST",
    `/groups/${group.id}/events`,
    {
      title: "Ridge walk",
      startsAt,
      locationText: "North trailhead",
      reminderMinutes: 30,
    },
    owner,
  );
  assert.equal(created.title, "Ridge walk");

  const rsvped = await call(
    "POST",
    `/groups/${group.id}/events/${created.id}/rsvp`,
    { status: "yes" },
    guest,
  );
  assert.equal(rsvped.counts.yes, 1);
  assert.equal(rsvped.myRsvp, "yes");

  // Edit event -> old version reminder becomes cancelled
  const newStartsAt = new Date(Date.now() + 3 * 3600_000).toISOString();
  const edited = await call(
    "PUT",
    `/groups/${group.id}/events/${created.id}`,
    {
      title: "Ridge walk updated",
      startsAt: newStartsAt,
      locationText: "South gate",
      reminderMinutes: 30,
    },
    owner,
  );
  assert.equal(edited.version, 2);

  const remindersAfterEdit = await db.query(
    "SELECT event_version, status FROM event_reminders WHERE event_id=$1 ORDER BY event_version",
    [created.id],
  );
  assert.deepEqual(
    remindersAfterEdit.rows.map((r) => [r.event_version, r.status]),
    [
      [1, "cancelled"],
      [2, "pending"],
    ],
  );

  // Force version 2 reminder due -> sends once with updated title
  await db.query(
    "UPDATE event_reminders SET remind_at=now()-interval '1 second' WHERE event_id=$1 AND event_version=2",
    [created.id],
  );
  const sentCount = await processDueReminders(db, { publish: async () => {} }, async (p) => {
    pushes.push(p);
  });
  assert.equal(sentCount, 1);
  assert.equal(pushes.at(-1).title, "Ridge walk updated");

  // Create second event and cancel it -> pending reminder is invalidated and never sends
  const toCancel = await call(
    "POST",
    `/groups/${group.id}/events`,
    {
      title: "Cancelled picnic",
      startsAt,
      locationText: "Oak lawn",
      reminderMinutes: 15,
    },
    owner,
  );
  await call("DELETE", `/groups/${group.id}/events/${toCancel.id}`, undefined, owner);
  const cancelledCheck = await db.query(
    "SELECT status FROM event_reminders WHERE event_id=$1",
    [toCancel.id],
  );
  assert.equal(cancelledCheck.rows[0].status, "cancelled");
  const extraSent = await processDueReminders(db, { publish: async () => {} }, async () => {
    throw new Error("Cancelled reminder must not deliver");
  });
  assert.equal(extraSent, 0);
});

test("group calls, ringing push, 8-person participant cap, overdue reconciliation, and policy disable", async () => {
  pushes.length = 0;
  const members = [];
  for (let i = 0; i < 9; i++) {
    members.push(await register("caller" + i));
  }
  const owner = members[0];
  await call(
    "POST",
    "/me/push-token",
    { platform: "apns", token: "member1-apns-token" },
    members[1],
  );

  const group = await call(
    "POST",
    "/groups",
    { name: "Eight person call" },
    owner,
  );
  for (let i = 1; i < 9; i++) {
    await addMember(owner, group.id, members[i]);
  }

  const event = await call(
    "POST",
    `/groups/${group.id}/events`,
    {
      title: "Sunday meetup",
      startsAt: new Date(Date.now() + 3600_000).toISOString(),
      locationText: "East gate",
      reminderMinutes: 0,
    },
    owner,
  );

  const started = await call(
    "POST",
    `/groups/${group.id}/calls`,
    { eventId: event.id },
    owner,
  );
  assert.equal(started.call.status, "active");
  assert.ok(started.token.split(".").length === 3);
  const payload = JSON.parse(
    Buffer.from(started.token.split(".")[1], "base64url").toString("utf8"),
  );
  assert.equal(payload.video.room, started.call.livekitRoom);
  assert.equal(payload.video.roomJoin, true);

  // Verify high-priority ringing push dispatched to non-caller member
  const ringPush = pushes.find((p) => p.type === "call_ringing");
  assert.ok(ringPush);
  assert.equal(ringPush.title, "Sunday meetup");

  // Join members 1..7 (total 8 active participants) -> all succeed
  for (let i = 1; i < 8; i++) {
    const joined = await call(
      "POST",
      `/groups/${group.id}/calls/${started.call.id}/join`,
      undefined,
      members[i],
    );
    assert.equal(joined.call.participants.length, i + 1);
  }

  // 9th participant exceeds default call.max_participants = 8 -> 403 RULE_VIOLATION
  const blocked = await call(
    "POST",
    `/groups/${group.id}/calls/${started.call.id}/join`,
    undefined,
    members[8],
    403,
  );
  assert.equal(blocked.code, "RULE_VIOLATION");

  // Member 8 declines, member 1 leaves -> member 8 can now join
  await call(
    "POST",
    `/groups/${group.id}/calls/${started.call.id}/decline`,
    undefined,
    members[8],
  );
  await call(
    "POST",
    `/groups/${group.id}/calls/${started.call.id}/leave`,
    undefined,
    members[1],
  );
  await call(
    "POST",
    `/groups/${group.id}/calls/${started.call.id}/join`,
    undefined,
    members[8],
  );

  // Backdate expiry to simulate worker restart reconciling overdue room
  await db.query(
    "UPDATE call_sessions SET expires_at=now()-interval '1 minute' WHERE id=$1",
    [started.call.id],
  );
  const closedCount = await reconcileExpiredCalls(db, { publish: async () => {} });
  assert.equal(closedCount, 1);

  // Opening an old notification reloads ended room status
  const reloaded = await call(
    "GET",
    `/groups/${group.id}/calls/${started.call.id}`,
    undefined,
    members[1],
  );
  assert.equal(reloaded.status, "ended");
  assert.equal(reloaded.endReason, "expired");
  await call(
    "POST",
    `/groups/${group.id}/calls/${started.call.id}/join`,
    undefined,
    members[1],
    410,
  );

  // Admin disables calls -> ends any active calls and blocks new ones
  await call("POST", `/groups/${group.id}/calls`, {}, owner);
  await db.query("UPDATE users SET admin=true WHERE id=$1", [owner.id]);
  await call(
    "PUT",
    "/admin/rules",
    { scope: "global", target: "", key: "feature.calls_enabled", value: false },
    owner,
  );
  const callList = await call("GET", `/groups/${group.id}/calls`, undefined, owner);
  assert.equal(callList.enabled, false);
  assert.equal(callList.activeCalls.length, 0);
  const denied = await call("POST", `/groups/${group.id}/calls`, {}, owner, 403);
  assert.equal(denied.code, "RULE_VIOLATION");
  await call(
    "DELETE",
    "/admin/rules",
    { scope: "global", target: "", key: "feature.calls_enabled" },
    owner,
  );
});
