import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import { database } from "../db.js";
import { createApp } from "../app.js";
import { mockEmailOtp, verifyIssued } from "./email-fixture.js";
const emailOtp = mockEmailOtp();

let db, app;

before(async () => {
  db = await database({ url: "", directory: "memory://" });
  app = await createApp({
    db,
    emailOtp,
    secret: "test-only-friends-dms-secret-longer-than-32-bytes",
    redisUrl: "",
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

async function register(name, dob = "2000-04-05") {
  const contact = name + "@example.test";
  const tokens = await call("POST", "/auth/register", {
    name,
    contact,
    dob,
    password,
  });
  const me = await call("GET", "/me", undefined, tokens);
  return { ...tokens, id: me.id, name: me.name, contact };
}

test("friend requests lifecycle: send, duplicate, cancel, decline, re-send, accept, mutual auto-accept, and unfriend", async () => {
  const alice = await register("fr-alice");
  const bob = await register("fr-bob");
  const carol = await register("fr-carol");

  // Self and missing user rejections
  await call(
    "POST",
    "/friends/requests",
    { contact: alice.contact },
    alice,
    400,
  );
  await call(
    "POST",
    "/friends/requests",
    { contact: "missing@example.test" },
    alice,
    404,
  );

  // Alice sends friend request to Bob by contact
  const req1 = await call(
    "POST",
    "/friends/requests",
    { contact: bob.contact },
    alice,
  );
  assert.equal(req1.status, "pending");

  // Duplicate request blocked
  await call(
    "POST",
    "/friends/requests",
    { contact: bob.contact },
    alice,
    409,
  );

  // Carol cannot accept Alice -> Bob's request
  await call(
    "POST",
    `/friends/requests/${req1.id}/accept`,
    undefined,
    carol,
    404,
  );

  // Alice cancels outgoing request
  await call("DELETE", `/friends/requests/${req1.id}`, undefined, alice);
  const bobListAfterCancel = await call("GET", "/friends", undefined, bob);
  assert.equal(bobListAfterCancel.incoming.length, 0);

  // Alice re-sends; Bob declines; Alice re-sends again
  const req2 = await call("POST", "/friends/requests", { uid: bob.id }, alice);
  await call("POST", `/friends/requests/${req2.id}/decline`, undefined, bob);
  const req3 = await call("POST", "/friends/requests", { uid: bob.id }, alice);
  assert.equal(req3.status, "pending");

  // Bob accepts
  const accepted = await call(
    "POST",
    `/friends/requests/${req3.id}/accept`,
    undefined,
    bob,
  );
  assert.equal(accepted.status, "accepted");
  assert.ok(accepted.dmThreadId);

  const aliceFriends = await call("GET", "/friends", undefined, alice);
  assert.equal(aliceFriends.friends.length, 1);
  assert.equal(aliceFriends.friends[0].id, bob.id);

  // Mutual pending request auto-accepts
  await call("POST", "/friends/requests", { contact: carol.contact }, alice);
  const mutual = await call(
    "POST",
    "/friends/requests",
    { contact: alice.contact },
    carol,
  );
  assert.equal(mutual.status, "accepted");
  assert.ok(mutual.dmThreadId);

  // Unfriend Carol
  await call("DELETE", `/friends/${carol.id}`, undefined, alice);
  const carolFriends = await call("GET", "/friends", undefined, carol);
  assert.equal(carolFriends.friends.length, 0);
});

test("direct messages: private chat, replies, delete authorization, IDOR isolation, and scoped WebSocket delivery", async () => {
  const alice = await register("dm-alice");
  const bob = await register("dm-bob");
  const outsider = await register("dm-outsider");

  // Non-friends cannot start a DM
  await call("POST", "/dms", { uid: bob.id }, alice, 403);

  // Connect WebSockets for Bob (participant) and Outsider
  const port = app.server.address().port;
  const wsBob = new WebSocket(
    `ws://127.0.0.1:${port}/events?token=${encodeURIComponent(bob.accessToken)}`,
  );
  const wsOutsider = new WebSocket(
    `ws://127.0.0.1:${port}/events?token=${encodeURIComponent(outsider.accessToken)}`,
  );
  await Promise.all([
    new Promise((resolve, reject) => {
      wsBob.onopen = resolve;
      wsBob.onerror = reject;
    }),
    new Promise((resolve, reject) => {
      wsOutsider.onopen = resolve;
      wsOutsider.onerror = reject;
    }),
  ]);

  let outsiderSawPrivateEvent = false;
  wsOutsider.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (["friend_updated", "dm_message", "dm_call", "rtc:signal"].includes(msg.type)) {
      outsiderSawPrivateEvent = true;
    }
  };

  const bobSawFriend = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("Friend WS timed out")), 4000);
    wsBob.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.type === "friend_updated") {
        clearTimeout(timer);
        resolve(msg);
      }
    };
  });

  const req = await call(
    "POST",
    "/friends/requests",
    { contact: bob.contact },
    alice,
  );
  await bobSawFriend;
  await call("POST", `/friends/requests/${req.id}/accept`, undefined, bob);

  const bobDms = await call("GET", "/dms", undefined, bob);
  assert.equal(bobDms.threads.length, 1);
  const tid = bobDms.threads[0].id;
  assert.equal(bobDms.threads[0].peer.id, alice.id);

  // Send a DM and verify Bob receives dm_message over WS
  const bobSawDm = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("DM WS timed out")), 4000);
    wsBob.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.type === "dm_message" && msg.tid === tid) {
        clearTimeout(timer);
        resolve(msg);
      }
    };
  });

  const m1 = await call(
    "POST",
    `/dms/${tid}/messages`,
    { body: "Hey Bob, private check-in!" },
    alice,
  );
  assert.equal(m1.body, "Hey Bob, private check-in!");
  assert.equal((await bobSawDm).messageId, m1.id);

  // Bob replies
  const m2 = await call(
    "POST",
    `/dms/${tid}/messages`,
    { body: "Got it!", replyTo: m1.id },
    bob,
  );
  assert.equal(m2.replyTo, m1.id);
  assert.equal(m2.replyBody, "Hey Bob, private check-in!");

  const latestPage = await call(
    "GET",
    `/dms/${tid}/messages?limit=1`,
    undefined,
    bob,
  );
  assert.equal(latestPage.messages.length, 1);
  assert.equal(latestPage.hasMore, true);
  const cursor = latestPage.messages[0];
  const olderPage = await call(
    "GET",
    `/dms/${tid}/messages?limit=1&before=${encodeURIComponent(cursor.createdAt)}&beforeId=${encodeURIComponent(cursor.id)}`,
    undefined,
    bob,
  );
  assert.equal(olderPage.messages.length, 1);
  assert.notEqual(olderPage.messages[0].id, cursor.id);
  assert.equal(olderPage.hasMore, false);

  const firstMessage = `/dms/${tid}/messages/${m1.id}`;
  await call("PATCH", firstMessage, { body: "Other member edit" }, bob, 403);
  await call("PATCH", firstMessage, { body: "Outside edit" }, outsider, 404);
  await call("PATCH", firstMessage, { body: "Hey Bob, checking in." }, alice);
  const edited = await call("GET", `/dms/${tid}`, undefined, bob);
  assert.equal(edited.messages[0].body, "Hey Bob, checking in.");
  assert.ok(edited.messages[0].editedAt);
  assert.equal(edited.messages[1].replyBody, "Hey Bob, checking in.");

  const reaction = firstMessage + "/reaction";
  await call("PUT", reaction, { emoji: "👍", selected: true }, outsider, 404);
  await call("PUT", reaction, { emoji: "👍", selected: true }, alice);
  await call("PUT", reaction, { emoji: "👍", selected: true }, alice);
  await call("PUT", reaction, { emoji: "👍", selected: true }, bob);
  const reacted = await call("GET", `/dms/${tid}/messages`, undefined, bob);
  assert.deepEqual(reacted.messages[0].reactions, [{ emoji: "👍", count: 2, mine: true }]);
  await call("PUT", reaction, { emoji: "👍", selected: false }, bob);
  const removed = await call("GET", `/dms/${tid}/messages`, undefined, bob);
  assert.deepEqual(removed.messages[0].reactions, [{ emoji: "👍", count: 1, mine: false }]);

  const waitingFor = (predicate) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("Direct call event timed out")), 4000);
    wsBob.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (predicate(message)) {
        clearTimeout(timer);
        resolve(message);
      }
    };
  });
  const ring = waitingFor((msg) => msg.type === "dm_call" && msg.tid === tid);
  const video = await call("POST", `/dms/${tid}/call`, { kind: "video" }, alice);
  await ring;
  assert.equal(video.call.status, "ringing");
  const path = `/dms/${tid}/call/${video.call.id}`;
  const incoming = await call("GET", "/dms/calls/current", undefined, bob);
  assert.equal(incoming.call.kind, "video");
  assert.equal(incoming.call.peer.uid, alice.id);
  assert.equal((await call("GET", "/dms/calls/current", undefined, outsider)).call, null);
  await call("POST", path + "/answer", undefined, outsider, 404);
  await call("POST", path + "/answer", undefined, alice, 403);
  const answered = await call("POST", path + "/answer", undefined, bob);
  assert.equal(answered.call.status, "active");
  assert.equal(answered.call.participants.length, 2);
  const wsAlice = new WebSocket(`ws://127.0.0.1:${port}/events?token=${encodeURIComponent(alice.accessToken)}`);
  try {
    await new Promise((resolve, reject) => { wsAlice.onopen = resolve; wsAlice.onerror = reject; });
    const relayed = waitingFor((msg) => msg.type === "rtc:signal" && msg.callId === video.call.id);
    wsAlice.send(JSON.stringify({ type: "rtc:signal", tid, callId: video.call.id, to: outsider.id, signal: { ready: true } }));
    wsAlice.send(JSON.stringify({ type: "rtc:signal", tid, callId: video.call.id, to: bob.id, signal: { ready: true } }));
    assert.equal((await relayed).from, alice.id);
  } finally { wsAlice.close(); }
  await call("POST", path + "/end", undefined, bob);
  assert.equal((await call("GET", "/dms/calls/current", undefined, alice)).call, null);
  const voice = await call("POST", `/dms/${tid}/call`, { kind: "voice" }, bob);
  assert.equal(voice.call.kind, "voice");
  await call("POST", `/dms/${tid}/call/${voice.call.id}/end`, undefined, alice);

  // Outsider blocked from reading, sending, or deleting in private DM (IDOR)
  await call("GET", `/dms/${tid}`, undefined, outsider, 404);
  await call("GET", `/dms/${tid}/messages`, undefined, outsider, 404);
  await call(
    "POST",
    `/dms/${tid}/messages`,
    { body: "Eavesdrop" },
    outsider,
    404,
  );
  await call("DELETE", `/dms/${tid}/messages/${m1.id}`, undefined, outsider, 404);

  // Bob cannot delete Alice's message; Alice can delete her own message
  await call("DELETE", `/dms/${tid}/messages/${m1.id}`, undefined, bob, 403);
  await call("DELETE", `/dms/${tid}/messages/${m1.id}`, undefined, alice);

  const dmThread = await call("GET", `/dms/${tid}`, undefined, bob);
  assert.deepEqual(
    dmThread.messages.map((m) => m.id),
    [m2.id],
  );

  // Verify Main menu /dms includes last message preview
  const aliceDms = await call("GET", "/dms", undefined, alice);
  assert.equal(aliceDms.threads[0].lastMessage.body, "Got it!");

  // Outsider never received private friend or DM WebSocket events
  assert.equal(outsiderSawPrivateEvent, false);

  wsBob.close();
  wsOutsider.close();
});
