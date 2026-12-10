import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { database } from "../db.js";
import { createApp } from "../app.js";
import { mockEmailOtp, verifyIssued } from "./email-fixture.js";
const emailOtp = mockEmailOtp();
import {
  allocateExpense,
  formatCents,
  parseMoneyToCents,
  simplifyDebts,
} from "@circleup/shared/expenses";

let db, app;

before(async () => {
  db = await database({ url: "", directory: "memory://" });
  app = await createApp({
    db,
    emailOtp,
    secret: "test-only-week2-secret-longer-than-32-bytes",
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

test("shared integer-cent expense math and debt simplification", () => {
  assert.equal(parseMoneyToCents("100.00"), 10000n);
  assert.equal(parseMoneyToCents("12.5"), 1250n);
  assert.equal(formatCents(1250n, "USD"), "$12.50");

  const equal = allocateExpense({
    totalCents: "10000",
    splitType: "equal",
    participants: [{ uid: "u3" }, { uid: "u1" }, { uid: "u2" }],
  });
  assert.deepEqual(equal, [
    { uid: "u1", amountCents: "3334" },
    { uid: "u2", amountCents: "3333" },
    { uid: "u3", amountCents: "3333" },
  ]);

  const pct = allocateExpense({
    totalCents: 100,
    splitType: "percent",
    participants: [
      { uid: "a", bps: 3333 },
      { uid: "b", bps: 3333 },
      { uid: "c", bps: 3334 },
    ],
  });
  assert.equal(
    pct.reduce((acc, row) => acc + Number(row.amountCents), 0),
    100,
  );

  assert.throws(() =>
    allocateExpense({
      totalCents: 100,
      splitType: "equal",
      participants: [{ uid: "a" }, { uid: "a" }],
    }),
  );

  const simplified = simplifyDebts({
    expenses: [
      {
        payerId: "u1",
        currency: "USD",
        splits: equal,
      },
    ],
    settlements: [
      {
        fromUserId: "u2",
        toUserId: "u1",
        currency: "USD",
        amountCents: "3333",
      },
    ],
  });
  assert.deepEqual(simplified.transfers, [
    {
      currency: "USD",
      fromUserId: "u3",
      toUserId: "u1",
      amountCents: "3333",
    },
  ]);
});

test("location sharing lifecycle, delayed update rejection, removal, and admin disable", async () => {
  const owner = await register("loc-owner");
  const guest = await register("loc-guest");
  const outsider = await register("loc-outsider");

  const group = await call(
    "POST",
    "/groups",
    { name: "Trail runners" },
    owner,
  );
  await addMember(owner, group.id, guest);

  const live = await call(
    "POST",
    `/groups/${group.id}/location`,
    { kind: "live", lat: 37.7749, lng: -122.4194, durationSec: 3600 },
    guest,
  );
  assert.equal(live.kind, "live");

  const pin = await call(
    "POST",
    `/groups/${group.id}/location`,
    { kind: "pin", lat: 37.8, lng: -122.4 },
    owner,
  );
  assert.equal(pin.kind, "pin");
  await call(
    "POST",
    `/groups/${group.id}/location`,
    { shareId: pin.id, kind: "live", lat: 37.81, lng: -122.41 },
    owner,
    409,
  );

  // Update via authenticated WebSocket
  const ws = new WebSocket(
    "ws://127.0.0.1:" +
      app.server.address().port +
      "/events?token=" +
      encodeURIComponent(guest.accessToken),
  );
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  const ack = new Promise((resolve) => {
    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.type === "location:update:ack") resolve(msg);
    };
  });
  ws.send(
    JSON.stringify({
      type: "location:update",
      gid: group.id,
      shareId: live.id,
      kind: "live",
      lat: 37.7755,
      lng: -122.4188,
    }),
  );
  const wsResult = await ack;
  assert.equal(wsResult.result.lat, 37.7755);
  ws.close();

  // Outsider blocked
  await call("GET", `/groups/${group.id}/locations`, undefined, outsider, 404);

  // Stop sharing -> delayed update cannot revive closed share
  await call(
    "POST",
    `/groups/${group.id}/location/stop`,
    { shareId: live.id },
    guest,
  );
  await call(
    "POST",
    `/groups/${group.id}/location`,
    { shareId: live.id, kind: "live", lat: 37.776, lng: -122.41 },
    guest,
    409,
  );

  // Guest shares again, then gets removed -> share is cleared
  await call(
    "POST",
    `/groups/${group.id}/location`,
    { kind: "live", lat: 37.77, lng: -122.41, durationSec: 900 },
    guest,
  );
  await call("DELETE", `/groups/${group.id}/members/${guest.id}`, undefined, owner);
  const afterRemove = await call(
    "GET",
    `/groups/${group.id}/locations`,
    undefined,
    owner,
  );
  assert.equal(
    afterRemove.shares.some((s) => s.uid === guest.id),
    false,
  );

  // Admin disables location -> 403 RULE_VIOLATION and markers cleared
  await db.query("UPDATE users SET admin=true WHERE id=$1", [owner.id]);
  await call(
    "PUT",
    "/admin/rules",
    { scope: "global", target: "", key: "feature.location_enabled", value: false },
    owner,
  );
  const disabledView = await call(
    "GET",
    `/groups/${group.id}/locations`,
    undefined,
    owner,
  );
  assert.equal(disabledView.enabled, false);
  assert.deepEqual(disabledView.shares, []);
  const denied = await call(
    "POST",
    `/groups/${group.id}/location`,
    { kind: "pin", lat: 37.77, lng: -122.41 },
    owner,
    403,
  );
  assert.equal(denied.code, "RULE_VIOLATION");
  await call(
    "DELETE",
    "/admin/rules",
    { scope: "global", target: "", key: "feature.location_enabled" },
    owner,
  );
});

test("photo reservation, verification, thumbnailing, idempotent confirm, quota, and cleanup", async () => {
  const owner = await register("photo-owner");
  const outsider = await register("photo-outsider");
  const group = await call(
    "POST",
    "/groups",
    { name: "Photo club" },
    owner,
  );

  const samplePng = await sharp({
    create: {
      width: 64,
      height: 48,
      channels: 3,
      background: { r: 25, g: 88, b: 62 },
    },
  })
    .png()
    .toBuffer();

  // Set tight storage quota so only 1 copy fits
  await db.query("UPDATE users SET admin=true WHERE id=$1", [owner.id]);
  await call(
    "PUT",
    "/admin/rules",
    {
      scope: "global",
      target: "",
      key: "media.max_group_storage_bytes",
      value: samplePng.length + 10,
    },
    owner,
  );

  // Concurrent presigns: exactly one succeeds under group row lock
  const [r1, r2] = await Promise.all([
    app.inject({
      method: "POST",
      url: `/groups/${group.id}/photos/presign`,
      headers: { authorization: "Bearer " + owner.accessToken },
      payload: {
        filename: "trail.png",
        contentType: "image/png",
        sizeBytes: samplePng.length,
      },
    }),
    app.inject({
      method: "POST",
      url: `/groups/${group.id}/photos/presign`,
      headers: { authorization: "Bearer " + owner.accessToken },
      payload: {
        filename: "trail2.png",
        contentType: "image/png",
        sizeBytes: samplePng.length,
      },
    }),
  ]);
  assert.deepEqual([r1.statusCode, r2.statusCode].sort(), [200, 403]);
  const presigned = (r1.statusCode === 200 ? r1 : r2).json();

  // Upload non-image -> confirm must reject
  const badUpload = await app.inject({
    method: "PUT",
    url: presigned.uploadUrl,
    headers: {
      authorization: "Bearer " + owner.accessToken,
      "content-type": "image/png",
    },
    payload: Buffer.from("<html>not an image</html>"),
  });
  assert.equal(badUpload.statusCode, 200);
  await call(
    "POST",
    `/groups/${group.id}/photos/confirm`,
    { reservationId: presigned.reservationId },
    owner,
    400,
  );

  // Upload valid PNG -> confirm twice -> bytes counted once
  const goodUpload = await app.inject({
    method: "PUT",
    url: presigned.uploadUrl,
    headers: {
      authorization: "Bearer " + owner.accessToken,
      "content-type": "image/png",
    },
    payload: samplePng,
  });
  assert.equal(goodUpload.statusCode, 200);

  const firstConfirm = await call(
    "POST",
    `/groups/${group.id}/photos/confirm`,
    { reservationId: presigned.reservationId },
    owner,
  );
  assert.equal(firstConfirm.width, 64);
  assert.equal(firstConfirm.height, 48);

  const replayConfirm = await call(
    "POST",
    `/groups/${group.id}/photos/confirm`,
    { reservationId: presigned.reservationId },
    owner,
  );
  assert.equal(replayConfirm.id, firstConfirm.id);

  const album = await call("GET", `/groups/${group.id}/photos`, undefined, owner);
  assert.equal(album.storageUsedBytes, String(samplePng.length));
  assert.equal(album.photos.length, 1);

  // Member can fetch thumbnail and download; outsider cannot
  const thumbRes = await app.inject({
    method: "GET",
    url: album.photos[0].thumbUrl,
  });
  assert.equal(thumbRes.statusCode, 200);
  assert.equal(thumbRes.headers["content-type"], "image/webp");

  const dlRes = await app.inject({
    method: "GET",
    url: `/groups/${group.id}/photos/${firstConfirm.id}/download`,
    headers: { authorization: "Bearer " + outsider.accessToken },
  });
  assert.equal(dlRes.statusCode, 404);

  // Delete frees quota, then restore global default
  await call(
    "DELETE",
    `/groups/${group.id}/photos/${firstConfirm.id}`,
    undefined,
    owner,
  );
  const afterDelete = await call(
    "GET",
    `/groups/${group.id}/photos`,
    undefined,
    owner,
  );
  assert.equal(afterDelete.storageUsedBytes, "0");

  await call(
    "DELETE",
    "/admin/rules",
    { scope: "global", target: "", key: "media.max_group_storage_bytes" },
    owner,
  );
});

test("expenses, idempotent replay, partial settlements, and policy disable", async () => {
  const alice = await register("exp-alice");
  const bob = await register("exp-bob");
  const carol = await register("exp-carol");

  const group = await call(
    "POST",
    "/groups",
    { name: "Dinner club" },
    alice,
  );
  await addMember(alice, group.id, bob);
  await addMember(alice, group.id, carol);

  const participants = [
    { uid: alice.id },
    { uid: bob.id },
    { uid: carol.id },
  ];
  const payload = {
    title: "Team dinner",
    currency: "USD",
    totalCents: "10000",
    splitType: "equal",
    payerId: alice.id,
    idempotencyKey: "dinner-001",
    participants,
  };
  const first = await call(
    "POST",
    `/groups/${group.id}/expenses`,
    payload,
    alice,
  );
  const replay = await call(
    "POST",
    `/groups/${group.id}/expenses`,
    payload,
    alice,
  );
  assert.equal(replay.id, first.id);

  const ledger1 = await call(
    "GET",
    `/groups/${group.id}/expenses`,
    undefined,
    alice,
  );
  assert.equal(ledger1.expenses.length, 1);
  assert.equal(ledger1.transfers.length, 2);

  // Settle one member's debt idempotently; other member's debt remains
  const bobTransfer = ledger1.transfers.find((t) => t.fromUserId === bob.id);
  const settleBody = {
    fromUserId: bob.id,
    toUserId: alice.id,
    currency: "USD",
    amountCents: bobTransfer.amountCents,
    idempotencyKey: "settle-bob-1",
  };
  const s1 = await call(
    "POST",
    `/groups/${group.id}/settlements`,
    settleBody,
    bob,
  );
  const s2 = await call(
    "POST",
    `/groups/${group.id}/settlements`,
    settleBody,
    bob,
  );
  assert.equal(s2.id, s1.id);

  const ledger2 = await call(
    "GET",
    `/groups/${group.id}/expenses`,
    undefined,
    alice,
  );
  assert.equal(ledger2.settlements.length, 1);
  assert.equal(ledger2.transfers.length, 1);
  assert.equal(ledger2.transfers[0].fromUserId, carol.id);

  // Admin disables expenses -> 403 RULE_VIOLATION
  await db.query("UPDATE users SET admin=true WHERE id=$1", [alice.id]);
  await call(
    "PUT",
    "/admin/rules",
    { scope: "global", target: "", key: "feature.expenses_enabled", value: false },
    alice,
  );
  const blocked = await call(
    "POST",
    `/groups/${group.id}/expenses`,
    {
      title: "Blocked snack",
      currency: "USD",
      totalCents: 500,
      splitType: "equal",
      participants: [{ uid: alice.id }, { uid: bob.id }],
    },
    alice,
    403,
  );
  assert.equal(blocked.code, "RULE_VIOLATION");
  await call(
    "DELETE",
    "/admin/rules",
    { scope: "global", target: "", key: "feature.expenses_enabled" },
    alice,
  );
});
