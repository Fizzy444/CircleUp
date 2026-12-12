import assert from "node:assert/strict";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { database, one } from "../apps/api/db.js";
import { createApp } from "../apps/api/app.js";
import { mockEmailOtp, verifyIssued } from "../apps/api/test/email-fixture.js";

const workDir = await mkdtemp(join(tmpdir(), "circleup-drill-"));
const sourceDir = join(workDir, "primary-db");
const backupDir = join(workDir, "backup-db");
const restoreDir = join(workDir, "restored-db");

try {
  const startWrite = new Date().toISOString();
  const db1 = await database({ url: "", directory: sourceDir });
  const emailOtp = mockEmailOtp();
  const app1 = await createApp({
    db: db1,
    emailOtp,
    secret: "drill-secret-key-longer-than-thirty-two-bytes",
    redisUrl: "",
    mediaDir: join(workDir, "media"),
  });
  let groupId;
  try {
    const reg = await app1.inject({
      method: "POST",
      url: "/auth/register",
      payload: {
        name: "Drill User",
        contact: "drill@example.test",
        dob: "2000-01-01",
        password: "correct horse globe 85",
      },
    });
    assert.equal(reg.statusCode, 200);
    const { accessToken } = await verifyIssued(app1, reg.json(), emailOtp);
    const grp = await app1.inject({
      method: "POST",
      url: "/groups",
      headers: { authorization: "Bearer " + accessToken },
      payload: { name: "Drill Group" },
    });
    assert.equal(grp.statusCode, 200);
    groupId = grp.json().id;
  } finally {
    await app1.close();
  }

  const backupStartedAt = Date.now();
  await cp(sourceDir, backupDir, { recursive: true });
  const backupFinishedAt = Date.now();

  // Simulate primary loss and restore into fresh location
  const restoreStartedAt = Date.now();
  await cp(backupDir, restoreDir, { recursive: true });
  const db2 = await database({ url: "", directory: restoreDir });
  const restoredGroup = await one(db2, "SELECT id, name FROM groups WHERE id=$1", [
    groupId,
  ]);
  await db2.close();
  const restoreFinishedAt = Date.now();

  assert.equal(restoredGroup?.name, "Drill Group");
  const rtoMs = restoreFinishedAt - restoreStartedAt;
  const rpoMs = backupFinishedAt - backupStartedAt;
  console.log(
    JSON.stringify(
      {
        ok: true,
        drillTimestamp: startWrite,
        restoredGroup,
        backupDurationMs: rpoMs,
        restoreRtoMs: rtoMs,
      },
      null,
      2,
    ),
  );
} finally {
  await rm(workDir, { recursive: true, force: true });
}
