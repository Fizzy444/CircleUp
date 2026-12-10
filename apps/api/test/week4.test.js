import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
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
    secret: "test-only-week4-secret-longer-than-32-bytes",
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
  const tokens = await call("POST", "/auth/register", {
    name,
    contact: name + "@example.test",
    dob,
    password,
  });
  const me = await call("GET", "/me", undefined, tokens);
  return { ...tokens, id: me.id, name: me.name };
}

test("STRIDE security audit: client-tampered DOB, oversized image, cross-group IDOR, and observability", async () => {
  // Out-of-range / invalid DOBs
  for (const [dob, code] of [
    [new Date().toISOString().slice(0, 10), 403],
    ["1890-01-01", 403],
    ["2020-02-30", 400],
    ["2999-01-01", 400],
  ]) {
    await call(
      "POST",
      "/auth/register",
      {
        name: "BadDob",
        contact: "dob-" + dob + "@example.test",
        dob,
        password,
      },
      null,
      code,
    );
  }

  const alice = await register("sec-alice");
  const bob = await register("sec-bob");
  const groupA = await call("POST", "/groups", { name: "Group A" }, alice);
  const groupB = await call("POST", "/groups", { name: "Group B" }, bob);

  const eventB = await call(
    "POST",
    `/groups/${groupB.id}/events`,
    {
      title: "Private B",
      startsAt: new Date(Date.now() + 3600_000).toISOString(),
      locationText: "Room B",
      reminderMinutes: 0,
    },
    bob,
  );

  // Cross-group IDOR attempts by Alice against Group B
  await call("GET", `/groups/${groupB.id}`, undefined, alice, 404);
  await call("GET", `/groups/${groupB.id}/locations`, undefined, alice, 404);
  await call("GET", `/groups/${groupB.id}/photos`, undefined, alice, 404);
  await call("GET", `/groups/${groupB.id}/expenses`, undefined, alice, 404);
  await call("GET", `/groups/${groupB.id}/events`, undefined, alice, 404);
  await call("GET", `/groups/${groupB.id}/calls`, undefined, alice, 404);
  // Cross-group event splicing into Group A call
  await call(
    "POST",
    `/groups/${groupA.id}/calls`,
    { eventId: eventB.id },
    alice,
    404,
  );

  // Oversized image presign & tampered upload size
  await db.query("UPDATE users SET admin=true WHERE id=$1", [alice.id]);
  await call(
    "PUT",
    "/admin/rules",
    { scope: "global", target: "", key: "media.max_image_bytes", value: 128 },
    alice,
  );
  const tooBig = await call(
    "POST",
    `/groups/${groupA.id}/photos/presign`,
    { filename: "big.png", contentType: "image/png", sizeBytes: 512 },
    alice,
    403,
  );
  assert.equal(tooBig.code, "RULE_VIOLATION");

  const smallPresign = await call(
    "POST",
    `/groups/${groupA.id}/photos/presign`,
    { filename: "small.png", contentType: "image/png", sizeBytes: 32 },
    alice,
  );
  const tamperedUpload = await app.inject({
    method: "PUT",
    url: smallPresign.uploadUrl,
    headers: {
      authorization: "Bearer " + alice.accessToken,
      "content-type": "image/png",
    },
    payload: Buffer.alloc(64, 0x41),
  });
  assert.equal(tamperedUpload.statusCode, 403);
  await call(
    "DELETE",
    "/admin/rules",
    { scope: "global", target: "", key: "media.max_image_bytes" },
    alice,
  );

  // Observability endpoints
  const readyRes = await app.inject({ method: "GET", url: "/ready" });
  assert.equal(readyRes.statusCode, 200);
  assert.equal(readyRes.json().ok, true);

  const metricsRes = await app.inject({ method: "GET", url: "/metrics" });
  assert.equal(metricsRes.statusCode, 200);
  assert.match(metricsRes.body, /circleup_up 1/);
  assert.match(metricsRes.body, /circleup_http_requests_total/);
});

test("6-step live demo checklist end-to-end verification", async () => {
  const webUser = await register("demo-web");
  const mobileUser = await register("demo-mobile");
  const thirdUser = await register("demo-third");
  const fourthUser = await register("demo-fourth");

  // 1. Web user creates group + invite -> Mobile user joins (< 2s)
  const group = await call(
    "POST",
    "/groups",
    { name: "Demo Walkers" },
    webUser,
  );
  const inv1 = await call("POST", `/groups/${group.id}/invites`, {}, webUser);
  const t0 = performance.now();
  await call("POST", `/invites/${inv1.token}/accept`, undefined, mobileUser);
  assert.ok(performance.now() - t0 < 2000);

  // 2. Mobile turns on live location -> visible to Web -> toggles off
  await call(
    "POST",
    `/groups/${group.id}/location`,
    { kind: "live", lat: 37.7749, lng: -122.4194, durationSec: 3600 },
    mobileUser,
  );
  const locs = await call(
    "GET",
    `/groups/${group.id}/locations`,
    undefined,
    webUser,
  );
  assert.equal(locs.shares.length, 1);
  await call("POST", `/groups/${group.id}/location/stop`, {}, mobileUser);
  const locsAfterStop = await call(
    "GET",
    `/groups/${group.id}/locations`,
    undefined,
    webUser,
  );
  assert.equal(locsAfterStop.shares.length, 0);

  // 3. Web user uploads photo -> Mobile user views thumbnail & downloads original
  const png = await sharp({
    create: {
      width: 64,
      height: 64,
      channels: 3,
      background: { r: 25, g: 88, b: 62 },
    },
  })
    .png()
    .toBuffer();
  const presigned = await call(
    "POST",
    `/groups/${group.id}/photos/presign`,
    { filename: "demo.png", contentType: "image/png", sizeBytes: png.length },
    webUser,
  );
  await app.inject({
    method: "PUT",
    url: presigned.uploadUrl,
    headers: {
      authorization: "Bearer " + webUser.accessToken,
      "content-type": "image/png",
    },
    payload: png,
  });
  await call(
    "POST",
    `/groups/${group.id}/photos/confirm`,
    { reservationId: presigned.reservationId },
    webUser,
  );
  const album = await call("GET", `/groups/${group.id}/photos`, undefined, mobileUser);
  assert.equal(album.photos.length, 1);
  const dl = await app.inject({
    method: "GET",
    url: album.photos[0].downloadUrl,
  });
  assert.equal(dl.statusCode, 200);
  const photoMessage = await call(
    "POST", `/groups/${group.id}/messages`,
    { body: "", photoIds: [album.photos[0].id] }, webUser,
  );
  const chat = await call("GET", `/groups/${group.id}/messages`, undefined, mobileUser);
  const attachment = chat.messages.find((message) => message.id === photoMessage.id).photos[0];
  assert.equal(attachment.id, album.photos[0].id);
  assert.notEqual(attachment.downloadUrl, photoMessage.photos[0].downloadUrl);
  const otherGroup = await call("POST", "/groups", { name: "Other album" }, webUser);
  await call(
    "POST", `/groups/${otherGroup.id}/messages`,
    { body: "", photoIds: [attachment.id] }, webUser, 404,
  );

  // 4. Third member joins -> $100.00 dinner split 3 ways (3334/3333/3333) -> settle debt
  const inv3 = await call("POST", `/groups/${group.id}/invites`, {}, webUser);
  await call("POST", `/invites/${inv3.token}/accept`, undefined, thirdUser);
  const preIssuedInvite = await call(
    "POST",
    `/groups/${group.id}/invites`,
    {},
    webUser,
  );

  const expense = await call(
    "POST",
    `/groups/${group.id}/expenses`,
    {
      title: "Demo dinner",
      currency: "USD",
      totalCents: "10000",
      splitType: "equal",
      payerId: mobileUser.id,
      participants: [
        { uid: webUser.id },
        { uid: mobileUser.id },
        { uid: thirdUser.id },
      ],
    },
    mobileUser,
  );
  assert.deepEqual(
    expense.splits.map((s) => s.amountCents).sort(),
    ["3333", "3333", "3334"],
  );
  const ledger = await call(
    "GET",
    `/groups/${group.id}/expenses`,
    undefined,
    webUser,
  );
  const webDebt = ledger.transfers.find((t) => t.fromUserId === webUser.id);
  await call(
    "POST",
    `/groups/${group.id}/settlements`,
    {
      fromUserId: webUser.id,
      toUserId: mobileUser.id,
      currency: "USD",
      amountCents: webDebt.amountCents,
    },
    webUser,
  );

  // 5. Event created -> Mobile RSVPs Yes -> Call group -> both join and leave
  const ev = await call(
    "POST",
    `/groups/${group.id}/events`,
    {
      title: "Sunday walk",
      startsAt: new Date(Date.now() + 3600_000).toISOString(),
      locationText: "Park gate",
      reminderMinutes: 30,
    },
    webUser,
  );
  await call(
    "POST",
    `/groups/${group.id}/events/${ev.id}/rsvp`,
    { status: "yes" },
    mobileUser,
  );
  const startedCall = await call(
    "POST",
    `/groups/${group.id}/calls`,
    { eventId: ev.id },
    webUser,
  );
  await call(
    "POST",
    `/groups/${group.id}/calls/${startedCall.call.id}/join`,
    undefined,
    mobileUser,
  );
  await call(
    "POST",
    `/groups/${group.id}/calls/${startedCall.call.id}/leave`,
    undefined,
    mobileUser,
  );
  await call(
    "POST",
    `/groups/${group.id}/calls/${startedCall.call.id}/leave`,
    undefined,
    webUser,
  );

  // 6. Admin disables location while sharing is active & lowers group.max_size to 3
  await call(
    "POST",
    `/groups/${group.id}/location`,
    { kind: "live", lat: 37.775, lng: -122.419, durationSec: 3600 },
    mobileUser,
  );
  await db.query("UPDATE users SET admin=true WHERE id=$1", [webUser.id]);
  await call(
    "PUT",
    "/admin/rules",
    { scope: "global", target: "", key: "feature.location_enabled", value: false },
    webUser,
  );
  await call(
    "PUT",
    "/admin/rules",
    { scope: "global", target: "", key: "group.max_size", value: 3 },
    webUser,
  );

  const clearedLocs = await call(
    "GET",
    `/groups/${group.id}/locations`,
    undefined,
    webUser,
  );
  assert.equal(clearedLocs.enabled, false);
  assert.deepEqual(clearedLocs.shares, []);

  // Inviting 4th member & accepting pre-issued invite both fail while 3 members stay intact
  await call("POST", `/groups/${group.id}/invites`, {}, webUser, 409);
  await call(
    "POST",
    `/invites/${preIssuedInvite.token}/accept`,
    undefined,
    fourthUser,
    409,
  );
  const detail = await call("GET", `/groups/${group.id}`, undefined, webUser);
  assert.equal(detail.members.length, 3);

  // Restore defaults
  await call(
    "DELETE",
    "/admin/rules",
    { scope: "global", target: "", key: "feature.location_enabled" },
    webUser,
  );
  await call(
    "DELETE",
    "/admin/rules",
    { scope: "global", target: "", key: "group.max_size" },
    webUser,
  );
});

test("group chat messages, replies, WebSocket broadcast, delete authorization, and IDOR isolation", async () => {
  const owner = await register("chat-owner");
  const member = await register("chat-member");
  const outsider = await register("chat-outsider");

  const group = await call(
    "POST",
    "/groups",
    { name: "Chat Circle" },
    owner,
  );
  const inv = await call("POST", `/groups/${group.id}/invites`, {}, owner);
  await call("POST", `/invites/${inv.token}/accept`, undefined, member);

  const ws = new WebSocket(
    "ws://127.0.0.1:" + app.server.address().port + "/events",
  );
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  const wsEvent = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("Chat WS timed out")), 4000);
    ws.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      if (msg.type === "chat_message" && msg.gid === group.id) {
        clearTimeout(timer);
        resolve(msg);
      }
    };
  });

  const m1 = await call(
    "POST",
    `/groups/${group.id}/messages`,
    { body: "Hello circle!" },
    owner,
  );
  assert.equal(m1.body, "Hello circle!");
  assert.equal((await wsEvent).messageId, m1.id);
  ws.close();

  const m2 = await call(
    "POST",
    `/groups/${group.id}/messages`,
    { body: "On my way!", replyTo: m1.id },
    member,
  );
  assert.equal(m2.replyTo, m1.id);
  assert.equal(m2.replyBody, "Hello circle!");

  const latestPage = await call(
    "GET",
    `/groups/${group.id}/messages?limit=1`,
    undefined,
    member,
  );
  assert.equal(latestPage.messages.length, 1);
  assert.equal(latestPage.hasMore, true);
  const cursor = latestPage.messages[0];
  const olderPage = await call(
    "GET",
    `/groups/${group.id}/messages?limit=1&before=${encodeURIComponent(cursor.createdAt)}&beforeId=${encodeURIComponent(cursor.id)}`,
    undefined,
    member,
  );
  assert.equal(olderPage.messages.length, 1);
  assert.notEqual(olderPage.messages[0].id, cursor.id);
  assert.equal(olderPage.hasMore, false);

  const firstMessage = `/groups/${group.id}/messages/${m1.id}`;
  await call("PATCH", firstMessage, { body: "Other member edit" }, member, 403);
  await call("PATCH", firstMessage, { body: "Outside edit" }, outsider, 404);
  await call("PATCH", firstMessage, { body: "" }, owner, 400);
  await call("PATCH", firstMessage, { body: "Hello, everyone!" }, owner);
  const edited = await call("GET", `/groups/${group.id}/messages`, undefined, member);
  assert.equal(edited.messages[0].body, "Hello, everyone!");
  assert.ok(edited.messages[0].editedAt);
  assert.equal(edited.messages[1].replyBody, "Hello, everyone!");
  await call("PUT", firstMessage + "/reaction", { emoji: "🎉", selected: true }, outsider, 404);
  await call("PUT", firstMessage + "/reaction", { emoji: "🎉", selected: true }, member);
  const reacted = await call("GET", `/groups/${group.id}/messages`, undefined, owner);
  assert.deepEqual(reacted.messages[0].reactions, [{ emoji: "🎉", count: 1, mine: false }]);

  // Outsider blocked (IDOR)
  await call("GET", `/groups/${group.id}/messages`, undefined, outsider, 404);
  await call(
    "POST",
    `/groups/${group.id}/messages`,
    { body: "Sneak in" },
    outsider,
    404,
  );

  // Member cannot delete owner's message; owner can delete member's message
  await call(
    "DELETE",
    `/groups/${group.id}/messages/${m1.id}`,
    undefined,
    member,
    403,
  );
  await call(
    "DELETE",
    `/groups/${group.id}/messages/${m2.id}`,
    undefined,
    owner,
  );
  const list = await call(
    "GET",
    `/groups/${group.id}/messages`,
    undefined,
    member,
  );
  assert.deepEqual(
    list.messages.map((m) => m.id),
    [m1.id],
  );
});

test("WebRTC rtc:signal relays between group call participants", async () => {
  const caller = await register("rtc-caller");
  const callee = await register("rtc-callee");
  const group = await call("POST", "/groups", { name: "RTC Group" }, caller);
  const inv = await call("POST", `/groups/${group.id}/invites`, {}, caller);
  await call("POST", `/invites/${inv.token}/accept`, undefined, callee);

  const started = await call("POST", `/groups/${group.id}/calls`, {}, caller);
  await call(
    "POST",
    `/groups/${group.id}/calls/${started.call.id}/join`,
    undefined,
    callee,
  );

  const port = app.server.address().port;
  const wsA = new WebSocket(
    `ws://127.0.0.1:${port}/events?token=${encodeURIComponent(caller.accessToken)}`,
  );
  const wsB = new WebSocket(
    `ws://127.0.0.1:${port}/events?token=${encodeURIComponent(callee.accessToken)}`,
  );
  await Promise.all([
    new Promise((resolve, reject) => {
      wsA.onopen = resolve;
      wsA.onerror = reject;
    }),
    new Promise((resolve, reject) => {
      wsB.onopen = resolve;
      wsB.onerror = reject;
    }),
  ]);

  const received = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("RTC signal timed out")), 4000);
    wsB.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.type === "rtc:signal" && msg.callId === started.call.id) {
        clearTimeout(timer);
        resolve(msg);
      }
    };
  });

  wsA.send(
    JSON.stringify({
      type: "rtc:signal",
      gid: group.id,
      callId: started.call.id,
      to: callee.id,
      signal: { sdp: { type: "offer", sdp: "v=0-test" } },
    }),
  );

  const relayed = await received;
  assert.equal(relayed.from, caller.id);
  assert.equal(relayed.signal.sdp.type, "offer");
  wsA.close();
  wsB.close();
});


