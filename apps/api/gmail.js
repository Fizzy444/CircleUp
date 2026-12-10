import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { google } from "googleapis";
import { one } from "./db.js";
import { buildRawEmail, normalizeMailbox } from "./email.js";

const playground = "https://developers.google.com/oauthplayground";

export function gmailConfiguration(env = process.env) {
  const keys = [
    "GMAIL_USER",
    "GOOGLE_CLIENT_ID",
    "GOOGLE_CLIENT_SECRET",
    "GOOGLE_REFRESH_TOKEN",
  ];
  const missing = keys.filter((key) => !env[key]?.trim());
  if (missing.length)
    throw Error(`Configure Gmail API settings: ${missing.join(", ")}.`);
  const from = normalizeMailbox(env.GMAIL_USER);
  if (!from) throw Error("GMAIL_USER must be a single email address.");
  const fromName = env.EMAIL_FROM_NAME?.trim() || "CircleUp";
  if (
    [...fromName].some((character) => /[\p{Cc}\p{Zl}\p{Zp}]/u.test(character))
  )
    throw Error("Invalid EMAIL_FROM_NAME.");
  const redirectUri = env.GOOGLE_REDIRECT_URI?.trim() || playground;
  let redirect;
  try {
    redirect = new URL(redirectUri);
  } catch {
    throw Error("Invalid GOOGLE_REDIRECT_URI.");
  }
  if (redirect.protocol !== "https:" || redirect.username || redirect.password)
    throw Error("GOOGLE_REDIRECT_URI must use HTTPS.");

  function limit(key, fallback) {
    const value = Number(env[key]?.trim() || fallback);
    if (!Number.isSafeInteger(value) || value < 1 || value > 10_000)
      throw Error(`Invalid ${key}.`);
    return value;
  }
  return {
    from,
    fromName,
    redirectUri,
    clientId: env.GOOGLE_CLIENT_ID.trim(),
    clientSecret: env.GOOGLE_CLIENT_SECRET.trim(),
    refreshToken: env.GOOGLE_REFRESH_TOKEN.trim(),
    dailyLimit: limit("EMAIL_DAILY_SEND_LIMIT", 200),
    recipientLimit: limit("EMAIL_RECIPIENT_DAILY_LIMIT", 10),
  };
}

function deliveryError(category) {
  const error = Error("Email delivery failed.");
  error.category = category;
  return error;
}

function classify(error) {
  const status = error?.response?.status;
  const detail = error?.response?.data?.error;
  const reasons = (Array.isArray(detail?.errors) ? detail.errors : []).map(
    (entry) => entry?.reason,
  );
  if (detail === "invalid_grant") return "revoked_token";
  if (status === 401) return "authentication";
  if (
    reasons.includes("dailyLimitExceeded") ||
    (status === 429 &&
      /mail sending|daily|bandwidth/i.test(detail?.message || ""))
  )
    return "gmail_quota";
  if (
    status === 429 ||
    reasons.includes("rateLimitExceeded") ||
    reasons.includes("userRateLimitExceeded")
  )
    return "rate_limit";
  if (status === 403 || detail === "invalid_client") return "authentication";
  if (status === 400) return "invalid_request";
  if (
    error?.name === "AbortError" ||
    error?.name === "TimeoutError" ||
    ["ETIMEDOUT", "ECONNABORTED"].includes(error?.code)
  )
    return "timeout";
  return status >= 500 ? "unavailable" : "network";
}

function retryWait(error, attempt) {
  const headers = error?.response?.headers;
  const retryAfter = headers?.get?.("retry-after") ?? headers?.["retry-after"];
  const requested =
    retryAfter == null
      ? 0
      : /^\d+$/.test(retryAfter)
        ? Number(retryAfter) * 1000
        : Date.parse(retryAfter) - Date.now();
  return Math.max(
    1000 * 2 ** attempt,
    Number.isFinite(requested) ? requested : 0,
  );
}

async function withinDeadline(task, signal) {
  signal.throwIfAborted();
  let abort;
  const aborted = new Promise((_, reject) => {
    abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
  });
  try {
    return await Promise.race([task(), aborted]);
  } finally {
    signal.removeEventListener("abort", abort);
  }
}

async function reserve(tx, from, to, config) {
  const hash = (value) => createHash("sha256").update(value).digest("hex");
  for (const [bucket, limit] of [
    [hash(`recipient:${from}:${to}`), config.recipientLimit],
    [hash(`sender:${from}`), config.dailyLimit],
  ]) {
    const result = await one(
      tx,
      `INSERT INTO email_delivery_budget(bucket,send_date,attempts)
      VALUES ($1, (now() AT TIME ZONE 'UTC')::date, 1)
      ON CONFLICT(bucket) DO UPDATE SET send_date=excluded.send_date,
      attempts=CASE WHEN email_delivery_budget.send_date=excluded.send_date THEN email_delivery_budget.attempts+1 ELSE 1 END
      WHERE email_delivery_budget.send_date<>excluded.send_date OR email_delivery_budget.attempts<$2
      RETURNING attempts`,
      [bucket, limit],
    );
    if (!result) return false;
  }
  return true;
}

export function createGmailEmailService(
  config,
  { db, log, sdk = google, pause = delay },
) {
  const auth = new sdk.auth.OAuth2({
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    redirectUri: config.redirectUri,
    transporterOptions: { timeout: 2500 },
  });
  auth.setCredentials({ refresh_token: config.refreshToken });
  const gmail = sdk.gmail({ version: "v1" });
  const outcomes = new Map();
  const count = (outcome) =>
    outcomes.set(outcome, (outcomes.get(outcome) || 0) + 1);

  async function token(signal, refresh = false) {
    for (let attempt = 0; ; attempt++) {
      try {
        const result = await withinDeadline(
          () => (refresh ? auth.refreshAccessToken() : auth.getAccessToken()),
          signal,
        );
        const accessToken = refresh
          ? result.credentials?.access_token
          : result.token;
        if (!accessToken) throw deliveryError("authentication");
        return accessToken;
      } catch (error) {
        const category = error.category || classify(error);
        const wait = retryWait(error, attempt);
        if (
          attempt >= 1 ||
          wait > 2000 ||
          signal.aborted ||
          !["rate_limit", "unavailable", "timeout", "network"].includes(
            category,
          )
        )
          throw deliveryError(category);
        await pause(wait, undefined, { signal });
      }
    }
  }

  async function sendEmail(options, tx) {
    const signal = AbortSignal.timeout(9000);
    try {
      let raw;
      try {
        raw = buildRawEmail({
          ...options,
          from: config.from,
          fromName: config.fromName,
        });
      } catch {
        throw deliveryError("invalid_message");
      }
      const to = normalizeMailbox(options.to);
      const allowed = tx
        ? await reserve(tx, config.from, to, config)
        : await db.transaction((client) =>
            reserve(client, config.from, to, config),
          );
      if (!allowed) throw deliveryError("app_limit");

      let accessToken = await token(signal);
      let refreshed = false;
      let retries = 0;
      for (;;) {
        try {
          const result = await withinDeadline(
            () =>
              gmail.users.messages.send(
                { userId: "me", requestBody: { raw } },
                {
                  headers: { Authorization: `Bearer ${accessToken}` },
                  retry: false,
                  timeout: 3000,
                  signal,
                },
              ),
            signal,
          );
          if (!result.data?.id) throw deliveryError("unavailable");
          count("accepted");
          return;
        } catch (error) {
          const category = error.category || classify(error);
          if (!refreshed && error.response?.status === 401 && !signal.aborted) {
            refreshed = true;
            accessToken = await token(signal, true);
            continue;
          }
          const wait = retryWait(error, retries);
          // A rejected rate-limited request can be retried. Network and 5xx responses may follow an accepted send.
          if (
            category !== "rate_limit" ||
            retries >= 2 ||
            wait > 2000 ||
            signal.aborted
          )
            throw deliveryError(category);
          retries++;
          await pause(wait, undefined, { signal });
        }
      }
    } catch (error) {
      const category = signal.aborted
        ? "timeout"
        : error.category || classify(error);
      count(category);
      log?.warn({ category }, "Gmail email request failed.");
      throw deliveryError(category);
    }
  }

  return { sendEmail, outcomes: () => outcomes.entries() };
}
