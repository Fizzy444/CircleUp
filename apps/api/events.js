import { randomUUID } from "node:crypto";
import { Queue, Worker } from "bullmq";
import { one, rows } from "./db.js";
import { notifyGroupMembers } from "./notifications.js";
import { fail, field, groupFor } from "./policy.js";

function parseTimestamp(raw) {
  if (typeof raw !== "string") fail(400, "Enter a valid event date and time.");
  const d = new Date(raw);
  if (Number.isNaN(d.valueOf())) fail(400, "Enter a valid event date and time.");
  return d;
}

function validateCoordinates(lat, lng) {
  if (lat === undefined && lng === undefined) return { lat: null, lng: null };
  if (
    typeof lat !== "number" ||
    typeof lng !== "number" ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    fail(400, "Enter valid event coordinates.");
  }
  return { lat, lng };
}

async function formatEvents(tx, gid, viewerUid) {
  const list = await rows(
    tx,
    `SELECT e.id, e.gid, e.creator_id AS "creatorId", u.name AS "creatorName",
            e.title, e.starts_at::text AS "startsAt", e.location_text AS "locationText",
            e.lat, e.lng, e.reminder_minutes AS "reminderMinutes", e.version,
            e.created_at::text AS "createdAt"
     FROM events e
     JOIN users u ON u.id=e.creator_id
     WHERE e.gid=$1 AND e.cancelled_at IS NULL
     ORDER BY e.starts_at ASC, e.id ASC`,
    [gid],
  );
  const rsvps = list.length
    ? await rows(
        tx,
        `SELECT r.event_id AS "eventId", r.uid, u.name, r.status
         FROM event_rsvps r
         JOIN members m ON m.uid=r.uid AND m.gid=$2
         JOIN users u ON u.id=r.uid AND NOT u.suspended
         WHERE r.event_id = ANY($1::text[])
         ORDER BY u.name, r.uid`,
        [list.map((e) => e.id), gid],
      )
    : [];
  const byEvent = new Map();
  for (const r of rsvps) {
    const arr = byEvent.get(r.eventId) || [];
    arr.push({ uid: r.uid, name: r.name, status: r.status });
    byEvent.set(r.eventId, arr);
  }
  return list.map((ev) => {
    const attendees = byEvent.get(ev.id) || [];
    const counts = { yes: 0, maybe: 0, no: 0 };
    let myRsvp = null;
    for (const a of attendees) {
      counts[a.status] += 1;
      if (a.uid === viewerUid) myRsvp = a.status;
    }
    return { ...ev, counts, attendees, myRsvp };
  });
}

export async function processDueReminders(db, liveHub, deliverPush) {
  const sent = await db.transaction(async (tx) => {
    const due = await rows(
      tx,
      `SELECT r.id, r.event_id, r.gid, r.event_version, e.title, e.starts_at::text AS starts_at,
              e.location_text, e.cancelled_at, e.version AS current_version
       FROM event_reminders r
       JOIN events e ON e.id=r.event_id
       WHERE r.status='pending' AND r.remind_at <= now()
       ORDER BY r.remind_at ASC
       LIMIT 50
       FOR UPDATE OF r SKIP LOCKED`,
    );
    const delivered = [];
    for (const row of due) {
      if (row.cancelled_at !== null || row.current_version !== row.event_version) {
        await tx.query(
          "UPDATE event_reminders SET status='cancelled' WHERE id=$1",
          [row.id],
        );
        continue;
      }
      await tx.query(
        "UPDATE event_reminders SET status='sent', sent_at=now() WHERE id=$1",
        [row.id],
      );
      delivered.push(row);
    }
    return delivered;
  });

  for (const row of sent) {
    await liveHub.publish("event_reminder", row.gid, {
      eventId: row.event_id,
      title: row.title,
      startsAt: row.starts_at,
      locationText: row.location_text,
    });
    await notifyGroupMembers(db, deliverPush, {
      gid: row.gid,
      type: "event_reminder",
      title: row.title,
      body: `Starting soon at ${row.location_text}`,
      data: { eventId: row.event_id, gid: row.gid },
    }).catch(() => {});
  }
  return sent.length;
}

export async function eventRoutes(app, db, liveHub, deliverPush, redisUrl) {
  let queue = null;
  let worker = null;

  if (redisUrl) {
    const connection = { url: redisUrl };
    queue = new Queue("circleup-reminders", { connection });
    worker = new Worker(
      "circleup-reminders",
      async (job) => {
        const reminderId = job.data?.reminderId;
        if (!reminderId) return;
        const fired = await db.transaction(async (tx) => {
          const row = await one(
            tx,
            `SELECT r.id, r.event_id, r.gid, r.event_version, r.status,
                    e.title, e.starts_at::text AS starts_at, e.location_text,
                    e.cancelled_at, e.version AS current_version
             FROM event_reminders r
             JOIN events e ON e.id=r.event_id
             WHERE r.id=$1
             FOR UPDATE OF r`,
            [reminderId],
          );
          if (!row || row.status !== "pending") return null;
          if (
            row.cancelled_at !== null ||
            row.current_version !== row.event_version
          ) {
            await tx.query(
              "UPDATE event_reminders SET status='cancelled' WHERE id=$1",
              [row.id],
            );
            return null;
          }
          await tx.query(
            "UPDATE event_reminders SET status='sent', sent_at=now() WHERE id=$1",
            [row.id],
          );
          return row;
        });
        if (fired) {
          await liveHub.publish("event_reminder", fired.gid, {
            eventId: fired.event_id,
            title: fired.title,
            startsAt: fired.starts_at,
            locationText: fired.location_text,
          });
          await notifyGroupMembers(db, deliverPush, {
            gid: fired.gid,
            type: "event_reminder",
            title: fired.title,
            body: `Starting soon at ${fired.location_text}`,
            data: { eventId: fired.event_id, gid: fired.gid },
          }).catch(() => {});
        }
      },
      { connection },
    );
    worker.on("error", (err) => app.log.error(err));
  }

  let runningReminderFlush;
  const reminderTimer = setInterval(() => {
    runningReminderFlush ??= processDueReminders(db, liveHub, deliverPush)
      .catch((err) => app.log.error(err))
      .finally(() => {
        runningReminderFlush = null;
      });
  }, 1000);
  reminderTimer.unref();

  app.addHook("onClose", async () => {
    clearInterval(reminderTimer);
    await runningReminderFlush;
    await worker?.close();
    await queue?.close();
  });

  async function scheduleReminder(tx, { eventId, gid, version, startsAt, reminderMinutes }) {
    if (!Number.isSafeInteger(reminderMinutes) || reminderMinutes <= 0) return null;
    const remindAt = new Date(startsAt.getTime() - reminderMinutes * 60_000);
    if (remindAt.getTime() <= Date.now()) return null;
    const reminderId = randomUUID();
    await tx.query(
      `INSERT INTO event_reminders(id, event_id, gid, event_version, remind_at)
       VALUES ($1, $2, $3, $4, $5::timestamptz)`,
      [reminderId, eventId, gid, version, remindAt.toISOString()],
    );
    return { reminderId, delayMs: Math.max(0, remindAt.getTime() - Date.now()) };
  }

  async function cancelBullJobs(ids) {
    if (!queue || !ids.length) return;
    await Promise.all(
      ids.map((id) =>
        queue.getJob("reminder:" + id).then((j) => j?.remove()).catch(() => {}),
      ),
    );
  }

  async function enqueueBullJob(scheduled) {
    if (!queue || !scheduled) return;
    await queue.add(
      "event-reminder",
      { reminderId: scheduled.reminderId },
      {
        jobId: "reminder:" + scheduled.reminderId,
        delay: scheduled.delayMs,
        removeOnComplete: true,
        removeOnFail: true,
      },
    );
  }

  app.get("/groups/:id/events", (req) =>
    db.transaction(async (tx) => {
      const group = await groupFor(tx, req.params.id, req.user);
      const events = await formatEvents(tx, group.id, req.user.id);
      const nowIso = new Date().toISOString();
      const nextEvent =
        events.find((e) => e.startsAt >= nowIso) || events[0] || null;
      return { events, nextEvent };
    }),
  );

  app.post("/groups/:id/events", async (req) => {
    const body = req.body || {};
    const title = field(body.title, 140);
    const locationText = field(body.locationText, 200);
    const startsAt = parseTimestamp(body.startsAt);
    const coords = validateCoordinates(body.lat, body.lng);
    const reminderMinutes =
      body.reminderMinutes === undefined ? 30 : body.reminderMinutes;
    if (
      !Number.isSafeInteger(reminderMinutes) ||
      reminderMinutes < 0 ||
      reminderMinutes > 10080
    ) {
      fail(400, "Reminder minutes must be between 0 and 10080.");
    }

    const result = await db.transaction(async (tx) => {
      const group = await groupFor(tx, req.params.id, req.user, false, true);
      const eventId = randomUUID();
      await tx.query(
        `INSERT INTO events(id, gid, creator_id, title, starts_at, location_text, lat, lng, reminder_minutes)
         VALUES ($1, $2, $3, $4, $5::timestamptz, $6, $7, $8, $9)`,
        [
          eventId,
          group.id,
          req.user.id,
          title,
          startsAt.toISOString(),
          locationText,
          coords.lat,
          coords.lng,
          reminderMinutes,
        ],
      );
      const scheduled = await scheduleReminder(tx, {
        eventId,
        gid: group.id,
        version: 1,
        startsAt,
        reminderMinutes,
      });
      const list = await formatEvents(tx, group.id, req.user.id);
      return {
        scheduled,
        event: list.find((e) => e.id === eventId),
      };
    });

    await enqueueBullJob(result.scheduled);
    await liveHub.publish("event_updated", req.params.id);
    return result.event;
  });

  app.put("/groups/:id/events/:eid", async (req) => {
    const body = req.body || {};
    const title = field(body.title, 140);
    const locationText = field(body.locationText, 200);
    const startsAt = parseTimestamp(body.startsAt);
    const coords = validateCoordinates(body.lat, body.lng);
    const reminderMinutes =
      body.reminderMinutes === undefined ? 30 : body.reminderMinutes;
    if (
      !Number.isSafeInteger(reminderMinutes) ||
      reminderMinutes < 0 ||
      reminderMinutes > 10080
    ) {
      fail(400, "Reminder minutes must be between 0 and 10080.");
    }

    const result = await db.transaction(async (tx) => {
      const group = await groupFor(tx, req.params.id, req.user, false, true);
      const existing = await one(
        tx,
        "SELECT * FROM events WHERE id=$1 AND gid=$2 AND cancelled_at IS NULL FOR UPDATE",
        [req.params.eid, group.id],
      );
      if (!existing) fail(404, "Event not found.");
      if (existing.creator_id !== req.user.id && group.owner !== req.user.id) {
        fail(403, "Only the event creator or group owner can edit this event.");
      }

      const nextVersion = existing.version + 1;
      await tx.query(
        `UPDATE events
         SET title=$2, starts_at=$3::timestamptz, location_text=$4, lat=$5, lng=$6,
             reminder_minutes=$7, version=$8, updated_at=now()
         WHERE id=$1`,
        [
          existing.id,
          title,
          startsAt.toISOString(),
          locationText,
          coords.lat,
          coords.lng,
          reminderMinutes,
          nextVersion,
        ],
      );
      const cancelled = await rows(
        tx,
        `UPDATE event_reminders SET status='cancelled'
         WHERE event_id=$1 AND status='pending'
         RETURNING id`,
        [existing.id],
      );
      const scheduled = await scheduleReminder(tx, {
        eventId: existing.id,
        gid: group.id,
        version: nextVersion,
        startsAt,
        reminderMinutes,
      });
      const list = await formatEvents(tx, group.id, req.user.id);
      return {
        cancelledIds: cancelled.map((r) => r.id),
        scheduled,
        event: list.find((e) => e.id === existing.id),
      };
    });

    await cancelBullJobs(result.cancelledIds);
    await enqueueBullJob(result.scheduled);
    await liveHub.publish("event_updated", req.params.id);
    return result.event;
  });

  app.delete("/groups/:id/events/:eid", async (req) => {
    const cancelledIds = await db.transaction(async (tx) => {
      const group = await groupFor(tx, req.params.id, req.user, false, true);
      const existing = await one(
        tx,
        "SELECT * FROM events WHERE id=$1 AND gid=$2 AND cancelled_at IS NULL FOR UPDATE",
        [req.params.eid, group.id],
      );
      if (!existing) fail(404, "Event not found.");
      if (existing.creator_id !== req.user.id && group.owner !== req.user.id) {
        fail(403, "Only the event creator or group owner can cancel this event.");
      }
      await tx.query(
        "UPDATE events SET cancelled_at=now(), version=version+1, updated_at=now() WHERE id=$1",
        [existing.id],
      );
      const cancelled = await rows(
        tx,
        `UPDATE event_reminders SET status='cancelled'
         WHERE event_id=$1 AND status='pending'
         RETURNING id`,
        [existing.id],
      );
      return cancelled.map((r) => r.id);
    });

    await cancelBullJobs(cancelledIds);
    await liveHub.publish("event_updated", req.params.id);
    return { ok: true };
  });

  app.post("/groups/:id/events/:eid/rsvp", async (req) => {
    const status = req.body?.status;
    if (!["yes", "maybe", "no"].includes(status)) {
      fail(400, "Choose yes, maybe, or no.");
    }
    const event = await db.transaction(async (tx) => {
      const group = await groupFor(tx, req.params.id, req.user, false, true);
      const existing = await one(
        tx,
        "SELECT id FROM events WHERE id=$1 AND gid=$2 AND cancelled_at IS NULL",
        [req.params.eid, group.id],
      );
      if (!existing) fail(404, "Event not found.");
      await tx.query(
        `INSERT INTO event_rsvps(event_id, uid, status, updated_at)
         VALUES ($1, $2, $3, now())
         ON CONFLICT(event_id, uid) DO UPDATE SET status=excluded.status, updated_at=now()`,
        [existing.id, req.user.id, status],
      );
      const list = await formatEvents(tx, group.id, req.user.id);
      return list.find((e) => e.id === existing.id);
    });
    await liveHub.publish("event_updated", req.params.id);
    return event;
  });
}
