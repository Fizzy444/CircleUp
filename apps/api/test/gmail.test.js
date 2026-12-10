import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { database } from "../db.js";
import { buildRawEmail, verificationEmail } from "../email.js";
import { createGmailEmailService, gmailConfiguration } from "../gmail.js";

const env = {
  GMAIL_USER: "sender@gmail.com",
  GOOGLE_CLIENT_ID: "mock-client",
  GOOGLE_CLIENT_SECRET: "mock-secret",
  GOOGLE_REFRESH_TOKEN: "mock-refresh",
  EMAIL_FROM_NAME: "CircleUp 東京",
};
const config = gmailConfiguration(env);
let db;
before(async () => {
  db = await database({ url: "", directory: "memory://" });
});
after(async () => db?.close());

const apiFailure = (status, error) =>
  Object.assign(Error("Private provider detail"), {
    response: { status, data: { error } },
  });
const message = (to) => ({ to, ...verificationEmail("123456", 300) });

function fixture({ send, get, refresh, options = {} } = {}) {
  const calls = {
    oauth: [],
    credentials: [],
    gmail: [],
    send: [],
    wait: [],
    logs: [],
  };
  const sdk = {
    auth: {
      OAuth2: class {
        constructor(settings) {
          calls.oauth.push(settings);
        }
        setCredentials(value) {
          calls.credentials.push(value);
        }
        getAccessToken() {
          return get ? get() : { token: "first-token" };
        }
        refreshAccessToken() {
          return refresh
            ? refresh()
            : { credentials: { access_token: "new-token" } };
        }
      },
    },
    gmail(settings) {
      calls.gmail.push(settings);
      return {
        users: {
          messages: {
            async send(params, config) {
              calls.send.push({ params, config });
              return send
                ? send(calls.send.length)
                : { data: { id: "message" } };
            },
          },
        },
      };
    },
  };
  const service = createGmailEmailService(
    { ...config, ...options },
    {
      db,
      sdk,
      log: { warn: (...args) => calls.logs.push(args) },
      pause: async (wait) => calls.wait.push(wait),
    },
  );
  return { service, calls };
}

test("startup validates Gmail credentials and avoids leaking their values", () => {
  assert.throws(
    () => gmailConfiguration({ GOOGLE_CLIENT_SECRET: "must-not-appear" }),
    /GMAIL_USER, GOOGLE_CLIENT_ID, GOOGLE_REFRESH_TOKEN/,
  );
  assert.throws(
    () =>
      gmailConfiguration({
        ...env,
        GOOGLE_REDIRECT_URI: "http://insecure.example",
      }),
    /must use HTTPS/,
  );
  assert.equal(
    config.redirectUri,
    "https://developers.google.com/oauthplayground",
  );
});

test("Gmail uses one OAuth client and sends multipart MIME using me", async () => {
  const { service, calls } = fixture();
  await service.sendEmail(message("recipient@outlook.com"));
  await service.sendEmail(message("other@example.net"));
  assert.equal(calls.oauth.length, 1);
  assert.equal(calls.oauth[0].clientId, env.GOOGLE_CLIENT_ID);
  assert.equal(calls.oauth[0].redirectUri, config.redirectUri);
  assert.deepEqual(calls.credentials, [
    { refresh_token: env.GOOGLE_REFRESH_TOKEN },
  ]);
  assert.deepEqual(calls.gmail, [{ version: "v1" }]);
  const [{ params, config: requestOptions }] = calls.send;
  assert.equal(params.userId, "me");
  assert.equal(requestOptions.retry, false);
  assert.equal(requestOptions.headers.Authorization, "Bearer first-token");
  assert.match(params.requestBody.raw, /^[a-zA-Z0-9_-]+$/);
  const mime = Buffer.from(params.requestBody.raw, "base64url").toString();
  assert.match(mime, /To: <recipient@outlook\.com>\r\n/);
  assert.match(mime, /multipart\/alternative/);
  const payloads = [
    ...mime.matchAll(
      /Content-Transfer-Encoding: base64\r\n\r\n([\s\S]+?)\r\n--circleup-/g,
    ),
  ].map((match) => Buffer.from(match[1], "base64").toString());
  assert.match(payloads[0], /123456.*5 minutes/);
  assert.match(payloads[1], /Verify your email/);
  assert.deepEqual([...service.outcomes()], [["accepted", 2]]);
});

test("MIME rejects header injection and invalid recipients", () => {
  const fields = {
    from: env.GMAIL_USER,
    fromName: "CircleUp",
    ...message("recipient@example.net"),
  };
  for (const field of ["from", "fromName", "to", "subject"]) {
    assert.throws(
      () =>
        buildRawEmail({
          ...fields,
          [field]: fields[field] + "\r\nBcc: leak@example.net",
        }),
      /Invalid email/,
    );
  }
  assert.throws(
    () => buildRawEmail({ ...fields, to: "recipient@" }),
    /Invalid email address/,
  );
});

test("a rejected stale access token refreshes once, with a reused MIME body", async () => {
  const { service, calls } = fixture({
    send: (number) => {
      if (number === 1)
        throw apiFailure(401, { message: "Authentication required" });
      return { data: { id: "message" } };
    },
  });
  await service.sendEmail(message("retry@example.net"));
  assert.deepEqual(
    calls.send.map(({ config }) => config.headers.Authorization),
    ["Bearer first-token", "Bearer new-token"],
  );
  assert.equal(
    calls.send[0].params.requestBody.raw,
    calls.send[1].params.requestBody.raw,
  );
});

test("revoked refresh tokens and rejected permissions are classified without leaking provider data", async () => {
  const revoked = fixture({
    get: () => {
      throw apiFailure(400, "invalid_grant");
    },
  });
  await assert.rejects(
    revoked.service.sendEmail(message("revoked@example.net")),
    { category: "revoked_token", message: "Email delivery failed." },
  );
  assert.equal(revoked.calls.send.length, 0);
  assert.deepEqual(revoked.calls.logs, [
    [{ category: "revoked_token" }, "Gmail email request failed."],
  ]);
  const denied = fixture({
    send: () => {
      throw apiFailure(403, {
        errors: [{ reason: "insufficientPermissions" }],
      });
    },
  });
  await assert.rejects(denied.service.sendEmail(message("auth@example.net")), {
    category: "authentication",
  });
  assert.equal(denied.calls.send.length, 1);
});

test("retries Gmail throttling with exponential delay while daily and ambiguous errors are terminal", async () => {
  const throttled = fixture({
    send: (number) => {
      if (number < 3)
        throw apiFailure(403, { errors: [{ reason: "rateLimitExceeded" }] });
      return { data: { id: "message" } };
    },
  });
  await throttled.service.sendEmail(message("slow@example.net"));
  assert.deepEqual(throttled.calls.wait, [1000, 2000]);
  for (const [error, category] of [
    [apiFailure(429, { message: "Mail sending limit" }), "gmail_quota"],
    [apiFailure(503, {}), "unavailable"],
    [Object.assign(Error("Dial timeout"), { code: "ETIMEDOUT" }), "timeout"],
  ]) {
    const { service, calls } = fixture({
      send: () => {
        throw error;
      },
    });
    await assert.rejects(service.sendEmail(message("terminal@example.net")), {
      category,
    });
    assert.equal(calls.send.length, 1);
    assert.deepEqual(calls.wait, []);
  }
});

test("daily budgets apply atomically across senders and recipients", async () => {
  const { service, calls } = fixture({
    options: { from: "quota@gmail.com", dailyLimit: 2, recipientLimit: 1 },
  });
  const concurrent = await Promise.allSettled([
    service.sendEmail(message("limited@example.net")),
    service.sendEmail(message("limited@example.net")),
  ]);
  assert.equal(
    concurrent.filter((result) => result.status === "fulfilled").length,
    1,
  );
  assert.equal(
    concurrent.find((result) => result.status === "rejected").reason.category,
    "app_limit",
  );
  await service.sendEmail(message("second@example.net"));
  await assert.rejects(service.sendEmail(message("third@example.net")), {
    category: "app_limit",
  });
  assert.equal(calls.send.length, 2);
});
