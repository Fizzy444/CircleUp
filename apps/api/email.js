import { randomUUID } from "node:crypto";

export function normalizeMailbox(value) {
  if (typeof value !== "string" || /[\r\n\0]/.test(value)) return null;
  const email = value.trim().toLowerCase();
  const [local, domain, extra] = email.split("@");
  if (
    extra !== undefined ||
    email.length > 254 ||
    !local ||
    local.length > 64 ||
    !/^[a-z0-9!#$%&'*+\/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+\/=?^_`{|}~-]+)*$/.test(
      local,
    ) ||
    !domain?.includes(".") ||
    !domain
      .split(".")
      .every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
  )
    return null;
  return email;
}

function encodedHeader(value) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    [...value].some((character) => /[\p{Cc}\p{Zl}\p{Zp}]/u.test(character))
  ) {
    throw Error("Invalid email header.");
  }
  const words = [];
  let current = "";
  for (const character of value) {
    if (Buffer.byteLength(current + character) > 42) {
      words.push(current);
      current = "";
    }
    current += character;
  }
  words.push(current);
  return words
    .map((word) => `=?UTF-8?B?${Buffer.from(word).toString("base64")}?=`)
    .join("\r\n ");
}

export function buildRawEmail({ from, fromName, to, subject, html, text }) {
  const sender = normalizeMailbox(from);
  const recipient = normalizeMailbox(to);
  if (!sender || !recipient) throw Error("Invalid email address.");
  const headers = [
    `From: ${encodedHeader(fromName)}\r\n <${sender}>`,
    `To: <${recipient}>`,
    `Subject: ${encodedHeader(subject)}`,
    `Date: ${new Date().toUTCString().replace(/GMT$/, "+0000")}`,
    `Message-ID: <${randomUUID()}@${sender.split("@")[1]}>`,
    "MIME-Version: 1.0",
  ];
  const part = (type, body) => [
    `Content-Type: text/${type}; charset=UTF-8`,
    "Content-Transfer-Encoding: base64",
    "",
    ...(Buffer.from(body.replace(/\r\n|\r|\n/g, "\r\n"))
      .toString("base64")
      .match(/.{1,76}/g) || []),
  ];
  let message;
  if (typeof text === "string") {
    const boundary = `circleup-${randomUUID()}`;
    message = [
      ...headers,
      `Content-Type: multipart/alternative; boundary="${boundary}"`,
      "",
      `--${boundary}`,
      ...part("plain", text),
      `--${boundary}`,
      ...part("html", html),
      `--${boundary}--`,
      "",
    ];
  } else {
    message = [...headers, ...part("html", html), ""];
  }
  return Buffer.from(message.join("\r\n")).toString("base64url");
}

export function verificationEmail(code, expirySeconds) {
  const minutes = expirySeconds / 60;
  const expiry = Number.isInteger(minutes)
    ? `${minutes} ${minutes === 1 ? "minute" : "minutes"}`
    : `${expirySeconds} ${expirySeconds === 1 ? "second" : "seconds"}`;
  const title = "Verify your CircleUp email";
  const html = `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title></head>
  <body style="margin:0;background:#1e1f22;color:#f2f3f5;font-family:Arial,sans-serif">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:24px 12px">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:480px;background:#2b2d31;border-radius:16px"><tr><td style="padding:24px">
  <p style="margin:0;color:#f2f3f5;font-size:18px;font-weight:bold"><span aria-hidden="true" style="display:inline-block;background:#5865f2;color:#fff;border-radius:8px;padding:6px 10px">C</span> CircleUp</p>
  <h1 style="font-size:24px;color:#f2f3f5;margin:24px 0 12px">Verify your email</h1>
  <p style="color:#dbdee1;line-height:1.5">Enter this code in CircleUp within ${expiry}.</p>
  <p style="background:#1e1f22;color:#f2f3f5;padding:14px;border-radius:8px;font-size:28px;letter-spacing:0.18em;font-weight:bold;text-align:center">${code}</p>
  <p style="color:#dbdee1;line-height:1.5">Keep this code private. If you didn’t request it, you can ignore this email.</p>
  </td></tr></table></td></tr></table></body></html>`;
  const text = `${title}\n\nYour verification code is ${code}. Enter it in CircleUp within ${expiry}.\n\nKeep this code private. If you didn’t request it, you can ignore this email.`;
  return { subject: title, html, text };
}
