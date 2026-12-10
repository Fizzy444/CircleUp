import { database } from "./db.js";
import { normalizeMailbox } from "./email.js";
import { createGmailEmailService, gmailConfiguration } from "./gmail.js";

if (process.env.NODE_ENV === "production") {
  throw Error("The test email command is only available for development.");
}
const to = normalizeMailbox(process.argv[2]);
if (!to || process.argv.length !== 3)
  throw Error("Provide one recipient email address.");
const config = gmailConfiguration();
const db = await database();
try {
  await createGmailEmailService(config, { db, log: console }).sendEmail({
    to,
    subject: "CircleUp email delivery test",
    text: "CircleUp can send email through the Gmail API.",
    html: "<p>CircleUp can send email through the Gmail API.</p>",
  });
  console.log("Gmail accepted the CircleUp test message.");
} catch (error) {
  console.error(`Test email failed (${error.category || "delivery"}).`);
  process.exitCode = 1;
} finally {
  await db.close();
}
