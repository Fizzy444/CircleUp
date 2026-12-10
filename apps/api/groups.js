import { randomUUID } from "node:crypto";
import { digest, token } from "./auth.js";
import { rows, one } from "./db.js";
import { avatarUrlFor } from "./profile.js";
import {
  capacity,
  contact,
  effective,
  enforceAge,
  fail,
  field,
  groupFor,
} from "./policy.js";

export function listGroupsForUser(db, uid) {
  return rows(
    db,
    `SELECT g.id,g.name,g.locked FROM groups g JOIN members m ON m.gid=g.id
    WHERE m.uid=$1 ORDER BY g.name,g.id`,
    [uid],
  );
}

export function groups(app, db, liveHub) {
  app.get("/groups", (req) => listGroupsForUser(db, req.user.id));
  app.post("/groups", (req) =>
    db.transaction(async (tx) => {
      const user = req.user;
      await tx.query("LOCK TABLE rules IN SHARE MODE");
      enforceAge(user.dob, await effective(tx, user), "join_group");
      const group = await one(
        tx,
        "INSERT INTO groups(id,name,owner,org,region) VALUES ($1,$2,$3,$4,$5) RETURNING *",
        [randomUUID(), field(req.body?.name), user.id, user.org, user.region],
      );
      await tx.query("INSERT INTO members VALUES ($1,$2)", [group.id, user.id]);
      return group;
    }),
  );
  app.get("/groups/:id", (req) =>
    db.transaction(async (tx) => {
      const group = await groupFor(tx, req.params.id, req.user);
      const memberRows = await rows(
        tx,
        `SELECT u.id,u.name,u.bio,u.status_text,u.avatar_color,u.avatar_key,u.avatar_version
         FROM members m JOIN users u ON u.id=m.uid WHERE gid=$1 ORDER BY name,u.id`,
        [group.id],
      );
      const members = memberRows.map((u) => ({
        id: u.id,
        name: u.name,
        bio: u.bio || "",
        statusText: u.status_text || "",
        avatarColor: u.avatar_color || "",
        avatarUrl: avatarUrlFor(u),
      }));
      const policy = await effective(tx, group);
      const { count: photoCount } = await one(
        tx,
        "SELECT count(*)::int AS count FROM photos WHERE gid=$1 AND status='published'",
        [group.id],
      );
      const { count: sharingCount } = policy["feature.location_enabled"]
        ? await one(
            tx,
            `SELECT count(*)::int AS count FROM location_shares s
             JOIN members m ON m.gid=s.gid AND m.uid=s.uid
             WHERE s.gid=$1 AND s.stopped_at IS NULL AND s.expires_at > now()`,
            [group.id],
          )
        : { count: 0 };
      const { count: upcomingEventCount } = await one(
        tx,
        "SELECT count(*)::int AS count FROM events WHERE gid=$1 AND cancelled_at IS NULL AND starts_at >= now()",
        [group.id],
      );
      const { count: messageCount } = await one(
        tx,
        "SELECT count(*)::int AS count FROM messages WHERE gid=$1 AND deleted_at IS NULL",
        [group.id],
      );
      return {
        ...group,
        storage_used_bytes: String(group.storage_used_bytes || 0),
        members,
        draft: members.length < policy["group.min_size"],
        rules: policy,
        photoCount,
        sharingCount,
        upcomingEventCount,
        messageCount,
      };
    }),
  );
  app.post("/groups/:id/invites", (req) =>
    db.transaction(async (tx) => {
      const group = await groupFor(tx, req.params.id, req.user, true, true);
      await tx.query("LOCK TABLE rules IN SHARE MODE");
      await capacity(tx, group, await effective(tx, group));
      const target = req.body?.contact ? contact(req.body.contact) : "";
      const raw = token();
      await tx.query(
        "INSERT INTO invites(digest,gid,contact,expires) VALUES ($1,$2,$3,now()+interval '7 days')",
        [digest(raw), group.id, target],
      );
      return { token: raw };
    }),
  );
  app.post("/invites/:token/:decision", (req) =>
    db.transaction(async (tx) => {
      const { decision } = req.params;
      if (!["accept", "decline"].includes(decision))
        fail(404, "Unknown invitation action.");
      const key = digest(req.params.token);
      const invite = await one(
        tx,
        "SELECT *,expires>now() AS valid FROM invites WHERE digest=$1 FOR UPDATE",
        [key],
      );
      if (!invite) fail(404, "Invitation unavailable.");
      const user = req.user;
      if (invite.contact && (invite.contact !== user.contact || !user.verified))
        fail(
          403,
          "Sign in with the verified contact named on this invitation.",
        );
      const status = decision === "accept" ? "accepted" : "declined";
      if (invite.status === status && invite.actor === user.id)
        return { gid: invite.gid, status };
      if (!invite.valid || invite.status !== "pending")
        fail(410, "This invitation has closed. Ask the owner for a new link.");
      const group = await one(
        tx,
        "SELECT * FROM groups WHERE id=$1 FOR UPDATE",
        [invite.gid],
      );
      if (status === "accepted") {
        if (group.locked) fail(409, "This group is locked.");
        await tx.query("LOCK TABLE rules IN SHARE MODE");
        const policy = await effective(tx, group);
        enforceAge(user.dob, policy, "join_group");
        const member = await one(
          tx,
          "SELECT uid FROM members WHERE gid=$1 AND uid=$2",
          [group.id, user.id],
        );
        if (!member) {
          await capacity(tx, group, policy);
          await tx.query("INSERT INTO members VALUES ($1,$2)", [
            group.id,
            user.id,
          ]);
        }
      }
      await tx.query("UPDATE invites SET status=$2,actor=$3 WHERE digest=$1", [
        key,
        status,
        user.id,
      ]);
      return { gid: group.id, status };
    }),
  );
  app.post("/groups/:id/transfer", (req) =>
    db.transaction(async (tx) => {
      const group = await groupFor(tx, req.params.id, req.user, true, true);
      const member = await one(
        tx,
        `SELECT uid FROM members JOIN users ON users.id=uid
      WHERE gid=$1 AND uid=$2 AND NOT suspended`,
        [group.id, field(req.body?.uid)],
      );
      if (!member) fail(409, "Select an active group member.");
      await tx.query("UPDATE groups SET owner=$2 WHERE id=$1", [
        group.id,
        member.uid,
      ]);
      return { ok: true };
    }),
  );
  app.delete("/groups/:id/members/:uid", async (req) => {
    const { id, uid } = req.params;
    await db.transaction(async (tx) => {
      const leaving = uid === req.user.id;
      const group = await groupFor(tx, id, req.user, !leaving, !leaving);
      if (group.owner === uid)
        fail(409, "Transfer ownership before leaving the group.");
      await tx.query("DELETE FROM members WHERE gid=$1 AND uid=$2", [id, uid]);
      await tx.query(
        "UPDATE location_shares SET stopped_at=now() WHERE gid=$1 AND uid=$2 AND stopped_at IS NULL",
        [id, uid],
      );
    });
    await liveHub?.publish("location_updated", id);
    return { ok: true };
  });
  app.post("/groups/:id/reports", (req) =>
    db.transaction(async (tx) => {
      const group = await groupFor(tx, req.params.id, req.user);
      await tx.query(
        "INSERT INTO reports(id,gid,reporter,reason) VALUES ($1,$2,$3,$4)",
        [randomUUID(), group.id, req.user.id, field(req.body?.reason, 1000)],
      );
      return { ok: true };
    }),
  );
}
