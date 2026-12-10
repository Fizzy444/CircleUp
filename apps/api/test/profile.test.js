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
    secret: "test-only-profile-secret-longer-than-32-bytes",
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

test("profile edit, icon upload/removal, and password change", async () => {
  const alice = await register("prof-alice");
  const bob = await register("prof-bob");

  // Invalid color or empty name rejected
  await call("PATCH", "/me", { avatarColor: "not-hex" }, alice, 400);
  await call("PATCH", "/me", { name: "   " }, alice, 400);

  // Update profile details
  const edited = await call(
    "PATCH",
    "/me",
    {
      name: "Alice Updated",
      statusText: "Exploring trails",
      bio: "Weekend hiker and photographer",
      avatarColor: "#5865F2",
    },
    alice,
  );
  assert.equal(edited.name, "Alice Updated");
  assert.equal(edited.statusText, "Exploring trails");
  assert.equal(edited.bio, "Weekend hiker and photographer");
  assert.equal(edited.avatarColor, "#5865f2");
  assert.equal(edited.avatarUrl, null);

  // Reject non-image avatar upload
  const badAvatar = await app.inject({
    method: "PUT",
    url: "/me/avatar",
    headers: {
      authorization: "Bearer " + alice.accessToken,
      "content-type": "image/png",
    },
    payload: Buffer.from("not an image"),
  });
  assert.equal(badAvatar.statusCode, 400);

  // Upload valid PNG avatar -> served as WebP
  const png = await sharp({
    create: {
      width: 64,
      height: 64,
      channels: 3,
      background: { r: 88, g: 101, b: 242 },
    },
  })
    .png()
    .toBuffer();

  const uploaded = await app.inject({
    method: "PUT",
    url: "/me/avatar",
    headers: {
      authorization: "Bearer " + alice.accessToken,
      "content-type": "image/png",
    },
    payload: png,
  });
  assert.equal(uploaded.statusCode, 200);
  const withAvatar = uploaded.json();
  assert.ok(withAvatar.avatarUrl?.startsWith(`/users/${alice.id}/avatar?v=`));

  const fetchedAvatar = await app.inject({
    method: "GET",
    url: withAvatar.avatarUrl,
  });
  assert.equal(fetchedAvatar.statusCode, 200);
  assert.equal(fetchedAvatar.headers["content-type"], "image/webp");
  const meta = await sharp(fetchedAvatar.rawPayload).metadata();
  assert.equal(meta.width, 256);
  assert.equal(meta.height, 256);

  // Propagated to group members and friends
  const group = await call("POST", "/groups", { name: "Hikers" }, alice);
  const groupDetail = await call("GET", `/groups/${group.id}`, undefined, alice);
  assert.equal(groupDetail.members[0].avatarUrl, withAvatar.avatarUrl);
  assert.equal(groupDetail.members[0].statusText, "Exploring trails");

  const req = await call(
    "POST",
    "/friends/requests",
    { contact: bob.contact },
    alice,
  );
  await call("POST", `/friends/requests/${req.id}/accept`, undefined, bob);
  const bobDms = await call("GET", "/dms", undefined, bob);
  assert.equal(bobDms.threads[0].peer.name, "Alice Updated");
  assert.equal(bobDms.threads[0].peer.avatarUrl, withAvatar.avatarUrl);

  // Remove profile icon
  const removed = await call("DELETE", "/me/avatar", undefined, alice);
  assert.equal(removed.avatarUrl, null);
  const afterDelete = await app.inject({
    method: "GET",
    url: withAvatar.avatarUrl,
  });
  assert.equal(afterDelete.statusCode, 404);

  // Change password validation and login check
  await call(
    "POST",
    "/me/password",
    { currentPassword: "wrong password", newPassword: "new strong pass 123" },
    alice,
    401,
  );
  await call(
    "POST",
    "/me/password",
    { currentPassword: password, newPassword: "short" },
    alice,
    400,
  );
  await call(
    "POST",
    "/me/password",
    { currentPassword: password, newPassword: "new strong pass 123" },
    alice,
  );
  await call(
    "POST",
    "/auth/login",
    { contact: alice.contact, password },
    null,
    401,
  );
  const relogin = await call("POST", "/auth/login", {
    contact: alice.contact,
    password: "new strong pass 123",
  });
  assert.ok(relogin.accessToken);
});
