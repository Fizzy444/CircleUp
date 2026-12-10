import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import { database } from "../db.js";
import { createApp } from "../app.js";
import { mockEmailOtp, verifyIssued } from "./email-fixture.js";
const emailOtp = mockEmailOtp();
import { ageOn } from "@circleup/shared/rules";
let db, app, delivery;
before(async () => {
  db = await database({ url: "", directory: "memory://" });
  app = await createApp({
    db,
    emailOtp,
    secret: "test-only-secret-longer-than-thirty-two-bytes",
    redisUrl: "",
    deliver: async (message) => {
      delivery = message;
    },
  });
});
after(async () => app?.close());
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
const password = "correct horse globe 85";
function register(name, dob = "2000-04-05", status = 200) {
  return call(
    "POST",
    "/auth/register",
    { name, contact: name + "@example.test", dob, password },
    null,
    status,
  );
}
test("birthday boundary, invalid dates, registration and rotating refresh", async () => {
  assert.equal(ageOn("2010-05-03", "2023-05-02"), 12);
  assert.equal(ageOn("2010-05-03", "2023-05-03"), 13);
  assert.ok(Number.isNaN(ageOn("2010-02-30")));
  await register("young", new Date().toISOString().slice(0, 10), 403);
  const first = await register("session");
  const second = await call("POST", "/auth/refresh", {
    refreshToken: first.refreshToken,
  });
  await call(
    "POST",
    "/auth/refresh",
    { refreshToken: first.refreshToken },
    null,
    401,
  );
  assert.equal((await call("GET", "/me", undefined, second)).name, "session");
  await call("POST", "/auth/logout", { refreshToken: second.refreshToken });
  await call(
    "POST",
    "/auth/refresh",
    { refreshToken: second.refreshToken },
    null,
    401,
  );
});
test("scoped rules, single remaining seat, ownership and moderation", async () => {
  const owner = await register("owner"),
    a = await register("alice"),
    b = await register("bob");
  await call("GET", "/admin/overview", undefined, a, 403);
  await db.query(
    "UPDATE users SET admin=true,org='walkers',region='west' WHERE contact='owner@example.test'",
  );
  const rule = (scope, target, value) =>
    call(
      "PUT",
      "/admin/rules",
      { scope, target, key: "group.max_size", value },
      owner,
    );
  await rule("global", "", 5);
  await rule("region", "west", 3);
  await rule("org", "walkers", 2);
  assert.equal(
    (await call("GET", "/rules", undefined, owner))["group.max_size"],
    2,
  );
  const group = await call(
    "POST",
    "/groups",
    { name: "Sunday walkers" },
    owner,
  );
  const path = "/groups/" + group.id;
  await call("GET", path, undefined, b, 404);
  const invites = await Promise.all(
    [1, 2].map(() => call("POST", path + "/invites", {}, owner)),
  );
  const actors = [a, b];
  const attempts = await Promise.all(
    invites.map((i, index) =>
      app.inject({
        method: "POST",
        url: "/invites/" + i.token + "/accept",
        headers: { authorization: "Bearer " + actors[index].accessToken },
      }),
    ),
  );
  assert.deepEqual(attempts.map((r) => r.statusCode).sort(), [200, 409]);
  const index = attempts.findIndex((r) => r.statusCode === 200),
    member = actors[index];
  await call(
    "POST",
    "/invites/" + invites[index].token + "/accept",
    undefined,
    member,
  );
  assert.equal((await call("GET", path, undefined, owner)).members.length, 2);
  await call("POST", path + "/invites", {}, owner, 409);
  await call(
    "DELETE",
    "/admin/rules",
    { scope: "org", target: "walkers", key: "group.max_size" },
    owner,
  );
  assert.equal(
    (await call("GET", "/rules", undefined, owner))["group.max_size"],
    3,
  );
  const targeted = await call(
    "POST",
    path + "/invites",
    { contact: "alice@example.test" },
    owner,
  );
  await call(
    "POST",
    "/invites/" + targeted.token + "/accept",
    undefined,
    b,
    403,
  );
  await db.query("UPDATE users SET verified=false WHERE contact=$1", ["alice@example.test"]);
  await call(
    "POST",
    "/invites/" + targeted.token + "/accept",
    undefined,
    a,
    403,
  );
  await call("POST", "/me/verification", undefined, a);
  assert.equal(delivery.contact, "alice@example.test");
  await call("POST", "/me/verification/confirm", { code: "00000000" }, a, 400);
  await call("POST", "/me/verification/confirm", { code: delivery.code }, a);
  await call("POST", "/invites/" + targeted.token + "/decline", undefined, a);
  const mid = (await call("GET", "/me", undefined, member)).id;
  await call("POST", path + "/reports", { reason: "Please review" }, member);
  const report = (await call("GET", "/admin/overview", undefined, owner))
    .reports[0];
  await call(
    "POST",
    "/admin/reports/" + report.id + "/resolve",
    undefined,
    owner,
  );
  await call("POST", "/admin" + path + "/lock", { locked: true }, owner);
  await call("POST", path + "/transfer", { uid: mid }, owner, 409);
  await call("POST", "/admin" + path + "/lock", { locked: false }, owner);
  await call("POST", path + "/transfer", { uid: mid }, owner);
  const oid = (await call("GET", "/me", undefined, owner)).id;
  await call("DELETE", path + "/members/" + oid, undefined, owner);
  await call("GET", path, undefined, owner, 404);
  await call("POST", "/admin/users/" + mid + "/suspend", undefined, owner);
  await call("GET", "/me", undefined, member, 401);
  await call("DELETE", "/admin" + path, undefined, owner);
});
test("scoped administration only manages its assigned organization", async () => {
  const admin = await register("steward"),
    stranger = await register("outside");
  await db.query(
    "UPDATE users SET admin=true,admin_scope='org',org='field' WHERE contact='steward@example.test'",
  );
  const other = await call(
    "POST",
    "/groups",
    { name: "Outside group" },
    stranger,
  );
  const managed = await call("POST", "/groups", { name: "Field group" }, admin);
  const screen = await call("GET", "/admin/overview", undefined, admin);
  assert.deepEqual(
    screen.groups.map((g) => g.id),
    [managed.id],
  );
  await call(
    "POST",
    "/admin/groups/" + other.id + "/lock",
    { locked: true },
    admin,
    404,
  );
  await call(
    "PUT",
    "/admin/rules",
    { scope: "global", key: "feature.calls_enabled", value: false },
    admin,
    403,
  );
  await call(
    "PUT",
    "/admin/rules",
    {
      scope: "org",
      target: "field",
      key: "feature.calls_enabled",
      value: false,
    },
    admin,
  );
  await call("DELETE", "/admin/groups/" + managed.id, undefined, admin);
});

test("contact validation accepts email addresses and rejects phone numbers", async () => {
  await call(
    "POST",
    "/auth/register",
    {
      name: "Phone User",
      contact: "+15551234567",
      dob: "2000-01-01",
      password,
    },
    null,
    400,
  );
});
