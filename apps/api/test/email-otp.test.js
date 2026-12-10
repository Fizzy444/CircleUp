import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../app.js";
import { database } from "../db.js";
import { mockEmailOtp } from "./email-fixture.js";

const sent = mockEmailOtp();
const password = "long test password 321";
let clock = Date.now();
let failDelivery = false;
let app, db;

before(async () => {
  db = await database({ url: "", directory: "memory://" });
  app = await createApp({
    db,
    redisUrl: "",
    rateLimitMax: 1000,
    secret: "test-only-email-verification-long-secret",
    emailOtp: {
      now: () => clock,
      deliver: async (message) => {
        if (failDelivery) throw Error("Provider failure");
        await sent.deliver(message);
      },
    },
  });
});
after(async () => app?.close());

async function request(url, payload, bearer, status = 200, method = "POST") {
  const response = await app.inject({
    method,
    url,
    payload,
    headers: bearer
      ? {
          authorization: `Bearer ${bearer.verificationToken || bearer.accessToken}`,
        }
      : {},
  });
  assert.equal(response.statusCode, status, `${url} ${response.body}`);
  return response.json();
}
const register = (email) =>
  request("/auth/register", {
    contact: email,
    name: "OTP test",
    dob: "2000-04-05",
    password,
  });
const submit = (state, otp, status) =>
  request("/auth/verify-otp", { email: state.email, otp }, state, status);
const resend = (state, status) =>
  request("/auth/resend-otp", { email: state.email }, state, status);
const login = (state) =>
  request("/auth/login", { contact: state.email, password });
const wrong = (otp) => (otp === "000000" ? "000001" : "000000");

test("register, restrict access before verification, then log in with a verified session", async () => {
  const state = await register("SignUp@Example.test");
  assert.equal(state.email, "signup@example.test");
  assert.equal(state.maskedEmail, "s•••@example.test");
  assert.equal(state.verificationRequired, true);
  assert.equal(state.accessToken, undefined);
  assert.equal(state.refreshToken, undefined);
  const code = sent.codes.get(state.email);
  assert.match(code, /^\d{6}$/);
  const { rows } = await db.query("SELECT record FROM email_otp_challenges");
  assert.match(rows[0].record.digest, /^[a-f0-9]{64}$/);
  assert.equal(rows[0].record.otp, undefined);
  assert.equal((await login(state)).verificationRequired, true);
  assert.equal(sent.codes.get(state.email), code);
  await request("/me", undefined, state, 403, "GET");
  const oldAccessToken = app.jwt.sign({
    sub: app.jwt.verify(state.verificationToken).sub,
  });
  await request("/me", undefined, { accessToken: oldAccessToken }, 403, "GET");
  await submit(state, wrong(code), 400);
  const session = await submit(state, code);
  assert.ok(session.accessToken && session.refreshToken);
  const me = await request("/me", undefined, session, 200, "GET");
  assert.equal(me.emailVerified, true);
  assert.ok(me.emailVerifiedAt);
  await request("/me", undefined, state, 403, "GET");
  await submit(state, code, 400);
  assert.ok((await login(state)).accessToken);
});

test("sign-in sends a fresh code after expiry without duplicating a current code", async () => {
  const state = await register("sign-in-code@example.test");
  const original = sent.codes.get(state.email);
  clock += 300_001;
  const [first, second] = await Promise.all([login(state), login(state)]);
  const current = sent.codes.get(state.email);
  assert.notEqual(current, original);
  assert.equal(first.resendAvailableAt, second.resendAvailableAt);
  await submit(first, original, 400);
  assert.ok((await submit(second, current)).accessToken);
});

test("cooldown, expiry, attempt limit, and concurrent OTP consumption", async () => {
  const state = await register("limits@example.test");
  const original = sent.codes.get(state.email);
  const limited = await resend(state, 429);
  assert.equal(limited.code, "OTP_COOLDOWN");
  assert.equal(limited.retryAt, state.resendAvailableAt);
  for (let attempt = 0; attempt < 5; attempt++)
    await submit(state, wrong(original), 400);
  await submit(state, original, 400);
  clock += 300_001;
  const stale = await register("expired@example.test");
  clock += 300_001;
  await submit(stale, sent.codes.get(stale.email), 400);
  const sentAgain = await request(
    "/auth/send-otp",
    { email: state.email, purpose: "email-verification" },
    state,
  );
  assert.ok(sentAgain.resendAvailableAt);
  const current = sent.codes.get(state.email);
  assert.notEqual(current, original);
  await submit(state, original, 400);
  const path = {
    method: "POST",
    url: "/auth/verify-otp",
    payload: { email: state.email, otp: current },
    headers: { authorization: `Bearer ${state.verificationToken}` },
  };
  const attempts = await Promise.all([app.inject(path), app.inject(path)]);
  assert.deepEqual(
    attempts.map((entry) => entry.statusCode).sort(),
    [200, 400],
  );
});

test("failed delivery preserves an existing code and permits a later retry", async () => {
  const active = await register("previous@example.test");
  const code = sent.codes.get(active.email);
  clock += 60_001;
  failDelivery = true;
  let state;
  try {
    await resend(active, 503);
    const session = await submit(active, code);
    assert.ok(session.accessToken);
    state = await register("delivery-failure@example.test");
    assert.equal(state.deliveryFailed, true);
    assert.equal(sent.codes.has(state.email), false);
  } finally {
    failDelivery = false;
  }
  await resend(state);
  assert.ok((await submit(state, sent.codes.get(state.email))).accessToken);
});

test("email change binds the new code and capability, and repeated sends are rate-limited", async () => {
  const state = await register("original@example.test");
  const original = sent.codes.get(state.email);
  const next = await request(
    "/auth/change-email",
    { email: state.email, newEmail: "replacement@example.test" },
    state,
  );
  await submit(state, original, 400);
  await request(
    "/auth/verify-otp",
    { email: next.email, otp: sent.codes.get(next.email) },
    state,
    401,
  );
  await request(
    "/auth/send-otp",
    { email: next.email, purpose: "login" },
    next,
    400,
  );
  await request("/auth/send-otp", { email: next.email }, null, 401);
  for (let sentCount = 0; sentCount < 4; sentCount++) {
    clock += 60_001;
    await resend(next);
  }
  clock += 60_001;
  await resend(next, 429);
  assert.ok((await submit(next, sent.codes.get(next.email))).accessToken);
});
