// Run against isolated servers and an in-memory database after both Next apps build.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { join as joinPath } from "node:path";
import sharp from "sharp";
import { chromium } from "playwright-core";
import { createApp } from "../app.js";
import { database } from "../db.js";
import { mockEmailOtp } from "./email-fixture.js";
const emailOtp = mockEmailOtp();

const db = await database({ url: "", directory: "memory://" });
const app = await createApp({
  db,
  emailOtp,
  secret: "browser-test-only-signing-key-32-bytes",
  redisUrl: "",
});
const servers = [];
let browser;
async function startNext(name, port, apiUrl) {
  const cwd = fileURLToPath(new URL("../../" + name + "/", import.meta.url));
  const cli = fileURLToPath(
    new URL("../../../node_modules/next/dist/bin/next", import.meta.url),
  );
  const child = spawn(
    process.execPath,
    [cli, "start", "-H", "127.0.0.1", "-p", String(port)],
    {
      cwd,
      windowsHide: true,
      stdio: "ignore",
      env: { ...process.env, API_URL: apiUrl },
    },
  );
  servers.push(child);
  const url = "http://127.0.0.1:" + port;
  for (let attempt = 0; attempt < 80; attempt++) {
    if (child.exitCode !== null) throw Error(name + " exited during startup");
    if (
      await fetch(url)
        .then((r) => r.ok)
        .catch(() => false)
    )
      return url;
    await delay(250);
  }
  throw Error(name + " did not start");
}
try {
  await app.listen({ host: "127.0.0.1", port: Number(process.env.API_PORT || 4000) });
  const apiUrl = "http://127.0.0.1:" + app.server.address().port;
  const [web, admin] = await Promise.all([
    startNext("web", 3100, apiUrl),
    startNext("admin", 3101, apiUrl),
  ]);
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "msedge",
    headless: true,
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
  });
  const owner = await browser.newPage({
    viewport: { width: 1280, height: 860 },
  });
  const guest = await browser.newPage({
    viewport: { width: 320, height: 760 },
  });
  await guest.addInitScript(() => {
    const getUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      if (!constraints.video) return getUserMedia(constraints);
      const canvas = document.createElement("canvas");
      canvas.width = 320;
      canvas.height = 180;
      const draw = canvas.getContext("2d");
      draw.fillStyle = "#41465c";
      draw.fillRect(0, 0, 320, 180);
      draw.fillStyle = "#aeb6ff";
      draw.fillRect(0, 0, 100, 180);
      const stream = canvas.captureStream();
      const [camera] = stream.getVideoTracks();
      const getSettings = camera.getSettings.bind(camera);
      camera.getSettings = () => ({ ...getSettings(), facingMode: "user" });
      return stream;
    };
  });
  async function screenshot(page, name) {
    if (!process.argv.includes("--screenshots")) return;
    const path = joinPath(tmpdir(), "circleup-week1-" + name + ".png");
    await page.screenshot({ path, animations: "disabled" });
    console.log("Screenshot", path);
  }
  async function guestSection(name) {
    await guest.getByRole("button", { name: "Open navigation" }).click();
    await guest.getByRole("button", { name, exact: true }).click();
  }
  const password = "browser-test-password-123";
  async function signUp(page, name) {
    await page.getByRole("button", { name: "Create an account" }).click();
    await page.getByLabel("Your name").fill(name);
    await page.getByLabel("Email", { exact: true }).fill(name + "@example.test");
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByLabel("Date of birth").fill("2000-04-05");
    await page
      .getByRole("button", { name: "Create account", exact: true })
      .click();
    const firstDigit = page.getByLabel("Digit 1 of 6");
    const secondDigit = page.getByLabel("Digit 2 of 6");
    await firstDigit.waitFor();
    assert.equal(await firstDigit.evaluate((node) => node === document.activeElement), true);
    await firstDigit.press("1");
    assert.equal(await secondDigit.evaluate((node) => node === document.activeElement), true);
    await secondDigit.press("Backspace");
    assert.equal(await firstDigit.inputValue(), "");
    const code = emailOtp.codes.get(name.toLowerCase() + "@example.test");
    assert.ok(code);
    await firstDigit.evaluate((node, pastedCode) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", pastedCode);
      node.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, clipboardData }));
    }, code);
    await page.getByRole("button", { name: "Verify email" }).click();
  }
  await owner.goto(web);
  await signUp(owner, "Owner");
  await owner.getByRole("button", { name: "New group", exact: true }).click();
  await owner.getByLabel("New group name").fill("Sunday walkers");
  await owner.getByRole("button", { name: "Create group" }).click();
  await owner.getByRole("button", { name: "Invite someone" }).click();
  await screenshot(owner, "invite");
  await owner.getByRole("button", { name: "Create invite link" }).click();
  const invite = await owner
    .getByLabel("Invitation link", { exact: true })
    .inputValue();
  await owner.getByRole("button", { name: "Close", exact: true }).click();
  assert.equal(await owner.getByRole("button", { name: "Sign out" }).count(), 0);
  await owner.getByRole("button", { name: "Profile settings" }).click();
  const settings = owner.getByRole("dialog", { name: "Profile settings" });
  await settings.getByRole("button", { name: "Sign out" }).waitFor();
  await screenshot(owner, "profile-settings");
  await settings.getByRole("button", { name: "Close profile settings" }).click();
  await guest.goto(invite);
  await signUp(guest, "Guest");
  const join = guest.getByRole("button", { name: "Join group" });
  await join.waitFor();
  const start = performance.now();
  await join.click();
  await guest.getByRole("button", { name: "Sunday walkers" }).waitFor();
  const elapsed = Math.round(performance.now() - start);
  await guest.getByRole("button", { name: "Sunday walkers" }).click();
  await guest.getByLabel("Message", { exact: true }).waitFor();
  await guest.getByRole("button", { name: "Members", exact: true }).click();
  await guest.getByText("Guest (you)").waitFor();
  await guest.getByRole("button", { name: "Close members" }).click();
  assert.ok(
    await guest.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  await db.query(
    "UPDATE users SET admin=true WHERE contact='owner@example.test'",
  );
  const operator = await browser.newPage();
  await operator.goto(admin);
  await operator.getByLabel("Email", { exact: true }).fill("Owner@example.test");
  await operator.getByLabel("Password", { exact: true }).fill(password);
  await operator.getByRole("button", { name: "Sign in", exact: true }).click();
  await operator
    .getByRole("combobox", { name: /^Rule\b/ })
    .selectOption("group.min_size");
  await operator.getByLabel("New value").fill("3");
  operator.once("dialog", (d) => d.accept());
  await operator.getByRole("button", { name: "Save rule" }).click();
  await guest.getByText(/Forming group/).waitFor({ timeout: 8000 });

  // Week 2: Map share + live admin disable
  await guestSection("Map");
  await guest.getByRole("button", { name: "Share live location" }).click();
  await guest.getByText(/Live sharing/).waitFor({ timeout: 8000 });
  await operator
    .getByRole("combobox", { name: /^Rule\b/ })
    .selectOption("feature.location_enabled");
  await operator.getByLabel("New value").selectOption("false");
  operator.once("dialog", (d) => d.accept());
  await operator.getByRole("button", { name: "Save rule" }).click();
  await guest
    .getByText(/Location sharing is disabled by policy/)
    .waitFor({ timeout: 8000 });

  // Week 2: Album upload + thumbnail render
  const samplePng = await sharp({
    create: {
      width: 80,
      height: 60,
      channels: 3,
      background: { r: 25, g: 88, b: 62 },
    },
  })
    .png()
    .toBuffer();
  await guestSection("Album");
  const filePicker = guest.waitForEvent("filechooser");
  await guest.getByRole("button", { name: "Browse photos" }).click();
  await (await filePicker).setFiles({ name: "trail.png", mimeType: "image/png", buffer: samplePng });
  await guest.locator('img[alt="trail.png"]').waitFor({ timeout: 8000 });

  // Week 2: Expenses live split + settlement
  await guestSection("Expenses");
  await guest.getByLabel("Description").fill("Dinner");
  await guest.getByLabel("Amount", { exact: true }).fill("100.00");
  await guest.getByText("$50.00").first().waitFor();
  await guest.getByRole("button", { name: "Save expense" }).click();
  await guest.getByText("Dinner").waitFor({ timeout: 8000 });
  await guest.getByRole("button", { name: "Settle up" }).click();
  await guest.getByRole("button", { name: "Record payment" }).click();
  await guest.getByText("All settled up").waitFor({ timeout: 8000 });

  // Week 3: Events create + RSVP + Call group + Leave
  await guestSection("Events");
  await guest.getByLabel("Event title").fill("Lakeside loop");
  await guest.getByLabel("Meeting place").fill("East gate");
  await guest.getByRole("button", { name: "Create event" }).click();
  await guest.getByText("Lakeside loop").waitFor({ timeout: 8000 });
  await guest.getByRole("button", { name: "Yes", exact: true }).click();
  await guest.getByRole("button", { name: "✓ Yes" }).waitFor({ timeout: 8000 });
  await guest.getByRole("button", { name: "Call group" }).click();
  await guest.getByText(/Lakeside loop · In call/).waitFor({ timeout: 8000 });
  await owner.getByRole("alertdialog", { name: "Incoming group call" })
    .getByRole("button", { name: "Answer", exact: true }).click();
  const callStage = guest.getByRole("region", { name: "Active call" });
  const callStageNode = await callStage.elementHandle();
  await callStage.getByText("Owner", { exact: true }).waitFor();
  const composerInCall = guest.getByRole("textbox", { name: "Message", exact: true });
  async function checkCallFits() {
    assert.ok(await callStage.evaluate((node) => {
      const controls = node.querySelector(".callControls").getBoundingClientRect();
      return node.scrollHeight <= node.clientHeight + 1 &&
        node.scrollWidth <= node.clientWidth + 1 &&
        controls.bottom <= node.getBoundingClientRect().bottom &&
        controls.bottom <= window.innerHeight;
    }));
  }
  await checkCallFits();
  await guest.setViewportSize({ width: 390, height: 844 });
  await guest.getByRole("button", { name: "Call with chat", exact: true }).click();
  await guest.getByText(/Lakeside loop · In call/).waitFor();
  await composerInCall.fill("Draft stays here");
  await checkCallFits();
  const narrowCall = await callStage.boundingBox();
  assert.ok((await composerInCall.boundingBox()).y > narrowCall.y + narrowCall.height);
  await screenshot(guest, "call-390");
  await guest.getByRole("button", { name: "Full call", exact: true }).click();
  await composerInCall.waitFor({ state: "hidden" });
  await screenshot(guest, "call-full-390");
  assert.ok(await callStage.evaluate((node, previous) => node === previous, callStageNode));
  assert.ok((await callStage.boundingBox()).height > narrowCall.height);
  await checkCallFits();
  await guest.getByRole("button", { name: "Call with chat", exact: true }).click();
  assert.equal(await composerInCall.inputValue(), "Draft stays here");
  await guest.setViewportSize({ width: 1280, height: 860 });
  await checkCallFits();
  const voiceShortcuts = guest.getByRole("group", { name: "Voice shortcuts" });
  const stageControls = callStage.getByRole("group", { name: "Call controls" });
  await stageControls.getByRole("button", { name: "Turn camera on" }).click();
  const mirroredCamera = callStage.locator("video.mirrored");
  await mirroredCamera.waitFor({ timeout: 8000 });
  assert.equal(await mirroredCamera.evaluate((video) => getComputedStyle(video).transform), "matrix(-1, 0, 0, 1, 0, 0)");
  await voiceShortcuts.getByRole("button", { name: "Turn camera off" }).click();
  await stageControls.getByRole("button", { name: "Turn camera on" }).waitFor();
  const profileControls = guest.getByRole("group", { name: "Profile controls" });
  await profileControls.getByRole("button", { name: "Deafen", exact: true }).click();
  assert.ok(await stageControls.getByRole("button", { name: "Unmute", exact: true }).isDisabled());
  const wideCall = await callStage.boundingBox();
  assert.ok((await composerInCall.boundingBox()).x >= wideCall.x + wideCall.width);
  await screenshot(guest, "call-split-desktop");
  await profileControls.getByRole("button", { name: "Undeafen", exact: true }).click();
  await guest.evaluate(() => { document.documentElement.dir = "rtl"; });
  const rtlCall = await callStage.boundingBox();
  assert.ok((await composerInCall.boundingBox()).x < rtlCall.x);
  await guest.evaluate(() => { document.documentElement.removeAttribute("dir"); });
  const fullscreenButton = guest.getByRole("button", { name: "Enter fullscreen", exact: true });
  if (await fullscreenButton.isVisible()) {
    await fullscreenButton.click();
    await guest.getByRole("button", { name: "Exit fullscreen", exact: true }).click();
    await fullscreenButton.waitFor();
  }
  await guest.setViewportSize({ width: 640, height: 430 });
  await checkCallFits();
  await owner.getByRole("region", { name: "Active call" })
    .getByRole("button", { name: "Leave", exact: true }).click();
  await owner.getByRole("button", { name: "Chat", exact: true }).click();
  await guest.setViewportSize({ width: 390, height: 844 });
  await guestSection("Map");
  await guest.getByRole("button", { name: "Open navigation" }).click();
  await guest.getByRole("button", { name: "Voice connected" }).waitFor();
  await screenshot(guest, "navigation-390");
  await guest.getByRole("button", { name: "Calls", exact: true }).click();
  await guest.getByRole("button", { name: "Leave", exact: true }).click();
  await guest.getByRole("button", { name: "Start group call" }).waitFor({ timeout: 8000 });
  await guest.setViewportSize({ width: 320, height: 760 });

  // Chat messages: send and verify visible
  await guestSection("Chat");
  assert.equal(await guest.getByText(/Guest started a call ·/).count(), 0);
  await guest.getByLabel("Message", { exact: true }).fill("See everyone at East gate!");
  await guest.getByRole("button", { name: "Send", exact: true }).click();
  await guest.getByText("See everyone at East gate!").waitFor({ timeout: 8000 });

  await owner.getByText("See everyone at East gate!").waitFor({ timeout: 8000 });
  const reply = owner.getByRole("button", { name: "Reply", exact: true });
  await reply.focus();
  await owner.keyboard.press("Enter");
  assert.equal(
    await owner
      .getByLabel("Message", { exact: true })
      .evaluate((input) => input === document.activeElement),
    true,
  );
  await owner.getByLabel("Message", { exact: true }).fill("I'll be there.");
  await owner.keyboard.press("Enter");
  await guest.getByText("I'll be there.", { exact: true }).waitFor();
  await guest.getByRole("button", { name: "Attach album photos" }).click();
  await screenshot(guest, "attach-320");
  await guest.getByRole("checkbox", { name: "trail.png" }).check();
  await guest.getByRole("button", { name: "Done", exact: true }).click();
  await guest.getByRole("button", { name: "Send", exact: true }).click();
  const download = owner.getByRole("link", { name: "Download trail.png", exact: true });
  await download.waitFor();
  const downloadUrl = new URL(await download.getAttribute("href"), owner.url());
  assert.equal((await owner.request.get(downloadUrl.href)).status(), 200);

  assert.ok(
    await guest.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  const composer = await guest.getByLabel("Message", { exact: true }).boundingBox();
  assert.ok(
    composer && composer.y + composer.height <= guest.viewportSize().height,
  );

  await screenshot(guest, "member");
  await screenshot(owner, "member-desktop");
  await screenshot(operator, "admin");
  await guest.getByRole("button", { name: "Open navigation" }).click();
  await guest.getByRole("button", { name: "Sunday walkers" }).waitFor();
  console.log(
    "Browser passed registration, invitation, 320px group detail, admin rule editing and live update. Local accept-to-membership:",
    elapsed,
    "ms.",
  );
} catch (error) {
  for (const context of browser?.contexts() || []) {
    for (const page of context.pages()) {
      const alerts = await page.getByRole("alert").allTextContents();
      console.error(
        "Page",
        new URL(page.url()).port,
        "headings",
        await page.getByRole("heading").allTextContents(),
        "alerts",
        alerts,
      );
    }
  }
  throw error;
} finally {
  await browser?.close();
  for (const server of servers) server.kill();
  await app.close();
}
