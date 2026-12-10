import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import { database } from "../db.js";
import { createApp } from "../app.js";
import { mockEmailOtp, verifyIssued } from "./email-fixture.js";
const emailOtp = mockEmailOtp();
import { createClient } from "@circleup/shared/client";

let db, app, baseUrl;

before(async () => {
  db = await database({ url: "", directory: "memory://" });
  app = await createApp({
    db,
    emailOtp,
    secret: "test-only-bootstrap-secret-longer-than-32-bytes",
    redisUrl: "",
  });
  await app.listen({ host: "127.0.0.1", port: 0 });
  baseUrl = "http://127.0.0.1:" + app.server.address().port;
});

after(async () => app?.close());

const password = "correct horse globe 85";

function makeJwt(expSeconds) {
  const encode = (obj) =>
    Buffer.from(JSON.stringify(obj))
      .toString("base64")
      .replace(/=/g, "")
      .replace(/\+/g, "-")
      .replace(/\//g, "_");
  return `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: "u1", exp: expSeconds })}.sig`;
}

test("GET /bootstrap returns user, groups, friends, dms, and directCall in one call", async () => {
  const regA = await app.inject({
    method: "POST",
    url: "/auth/register",
    payload: { name: "Boot Alice", contact: "boot-a@example.test", dob: "2000-01-01", password },
  });
  const regB = await app.inject({
    method: "POST",
    url: "/auth/register",
    payload: { name: "Boot Bob", contact: "boot-b@example.test", dob: "2000-01-01", password },
  });
  const tokenA = (await verifyIssued(app, regA.json(), emailOtp)).accessToken;
  const tokenB = (await verifyIssued(app, regB.json(), emailOtp)).accessToken;

  const groupRes = await app.inject({
    method: "POST",
    url: "/groups",
    headers: { authorization: "Bearer " + tokenA },
    payload: { name: "Boot Circle" },
  });
  assert.equal(groupRes.statusCode, 200);

  const reqFriend = await app.inject({
    method: "POST",
    url: "/friends/requests",
    headers: { authorization: "Bearer " + tokenA },
    payload: { contact: "boot-b@example.test" },
  });
  assert.equal(reqFriend.statusCode, 200);

  await app.inject({
    method: "POST",
    url: `/friends/requests/${reqFriend.json().id}/accept`,
    headers: { authorization: "Bearer " + tokenB },
  });

  const bootRes = await app.inject({
    method: "GET",
    url: "/bootstrap",
    headers: { authorization: "Bearer " + tokenA },
  });
  assert.equal(bootRes.statusCode, 200);
  const boot = bootRes.json();
  assert.equal(boot.user.name, "Boot Alice");
  assert.equal(boot.groups.length, 1);
  assert.equal(boot.groups[0].name, "Boot Circle");
  assert.equal(boot.friends.friends.length, 1);
  assert.equal(boot.friends.friends[0].name, "Boot Bob");
  assert.equal(boot.dms.length, 1);
  assert.equal(boot.dms[0].peer.name, "Boot Bob");
  assert.equal(boot.directCall, null);
});

test("createClient proactively refreshes expiring access tokens before sending requests", async () => {
  const reg = await app.inject({
    method: "POST",
    url: "/auth/register",
    payload: { name: "Refresh User", contact: "boot-refresh@example.test", dob: "2000-01-01", password },
  });
  const { refreshToken } = await verifyIssued(app, reg.json(), emailOtp);
  let session = {
    accessToken: makeJwt(Math.floor(Date.now() / 1000) - 60),
    refreshToken,
  };
  let gets = 0;
  let sets = 0;
  const client = createClient(baseUrl, {
    get: async () => {
      gets += 1;
      return session;
    },
    set: async (next) => {
      sets += 1;
      session = next;
    },
  });

  const me = await client.request("/me");
  assert.equal(me.name, "Refresh User");
  assert.equal(sets, 1);
  assert.ok(gets >= 1);
  assert.notEqual(session.accessToken, undefined);
});
