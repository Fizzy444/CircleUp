import { defaults } from "@circleup/shared/rules";
import { rows, one } from "./db.js";
import { effective, fail, field } from "./policy.js";

export function moderation(app, db) {
  const scopeArgs = (user) => [user.admin_scope, user.org, user.region];
  const visible =
    "($1='global' OR ($1='org' AND org<>'' AND org=$2) OR ($1='region' AND region<>'' AND region=$3))";
  app.addHook("preHandler", async (req) => {
    if (!req.user.admin) fail(403, "Administrator access required.");
  });
  app.get("/overview", async (req) => ({
    users: await rows(
      db,
      "SELECT id,name,contact,suspended,verified FROM users WHERE " +
        visible +
        " ORDER BY name",
      scopeArgs(req.user),
    ),
    groups: await rows(
      db,
      "SELECT id,name,locked FROM groups WHERE " + visible + " ORDER BY name",
      scopeArgs(req.user),
    ),
    reports: await rows(
      db,
      "SELECT r.* FROM reports r LEFT JOIN groups g ON g.id=r.gid WHERE " +
        visible +
        " ORDER BY resolved_by NULLS FIRST",
      scopeArgs(req.user),
    ),
    rules: await rows(
      db,
      "SELECT * FROM rules WHERE $1='global' OR scope='global' OR (scope='org' AND target=$2) OR (scope='region' AND target=$3) ORDER BY key,scope,target",
      scopeArgs(req.user),
    ),
    defaults,
    administrator: {
      scope: req.user.admin_scope,
      org: req.user.org,
      region: req.user.region,
    },
  }));
  for (const method of ["PUT", "DELETE"])
    app.route({
      method,
      url: "/rules",
      handler: (req) =>
        db.transaction(async (tx) => {
          const { scope, target = "", key, value } = req.body || {};
          if (
            !Object.hasOwn(defaults, key) ||
            !["org", "region", "global"].includes(scope)
          )
            fail(400, "Choose a valid rule and scope.");
          if (scope === "global" ? target !== "" : field(target) !== target)
            fail(400, "Choose a valid scope identifier.");
          if (
            req.user.admin_scope !== "global" &&
            (req.user.admin_scope !== scope || req.user[scope] !== target)
          )
            fail(403, "Choose your assigned scope.");
          await tx.query("LOCK TABLE rules IN SHARE ROW EXCLUSIVE MODE");
          if (method === "DELETE")
            await tx.query(
              "DELETE FROM rules WHERE scope=$1 AND target=$2 AND key=$3",
              [scope, target, key],
            );
          else {
            if (
              typeof defaults[key] === "boolean"
                ? typeof value !== "boolean"
                : !Number.isSafeInteger(value) ||
                  value < (key.startsWith("age.") ? 0 : 1)
            )
              fail(400, "Enter a valid rule value.");
            await tx.query(
              `INSERT INTO rules VALUES ($1,$2,$3,$4::jsonb)
        ON CONFLICT(scope,target,key) DO UPDATE SET value=excluded.value`,
              [scope, target, key, JSON.stringify(value)],
            );
          }
          const scopes = await rows(
            tx,
            `SELECT org,region FROM users UNION SELECT org,region FROM groups UNION SELECT '', ''
      UNION SELECT CASE WHEN scope='org' THEN target ELSE '' END,CASE WHEN scope='region' THEN target ELSE '' END FROM rules`,
          );
          for (const context of scopes) {
            const policy = await effective(tx, context);
            for (const [min, max] of [
              ["group.min_size", "group.max_size"],
              ["age.min_register", "age.max_register"],
              ["age.min_join_group", "age.max_join_group"],
            ]) {
              if (policy[min] > policy[max])
                fail(400, "Minimum exceeds maximum for an affected scope.");
            }
          }
          if (key === "feature.location_enabled" && value === false) {
            await tx.query(
              `UPDATE location_shares s SET stopped_at=now()
               FROM groups g
               WHERE s.gid=g.id AND s.stopped_at IS NULL
                 AND ($1='global' OR ($1='region' AND g.region=$2) OR ($1='org' AND g.org=$2))`,
              [scope, target],
            );
          }
          if (key === "feature.calls_enabled" && value === false) {
            const ended = await rows(
              tx,
              `UPDATE call_sessions c SET ended_at=now(), end_reason='policy'
               FROM groups g
               WHERE c.gid=g.id AND c.ended_at IS NULL
                 AND ($1='global' OR ($1='region' AND g.region=$2) OR ($1='org' AND g.org=$2))
               RETURNING c.id`,
              [scope, target],
            );
            if (ended.length) {
              await tx.query(
                "UPDATE call_participants SET status='left', left_at=now() WHERE call_id=ANY($1::text[]) AND status='joined'",
                [ended.map((c) => c.id)],
              );
            }
          }
          await tx.query(
            "INSERT INTO rule_events(actor,scope,target,key,value) VALUES ($1,$2,$3,$4,$5::jsonb)",
            [
              req.user.id,
              scope,
              target,
              key,
              method === "DELETE" ? null : JSON.stringify(value),
            ],
          );
          return { ok: true };
        }),
    });
  app.post("/users/:id/suspend", (req) =>
    db.transaction(async (tx) => {
      if (req.params.id === req.user.id) fail(409, "Choose another account.");
      const user = await one(
        tx,
        "UPDATE users SET suspended=true WHERE " +
          visible +
          " AND id=$4 AND (NOT admin OR $1='global') RETURNING id",
        [...scopeArgs(req.user), req.params.id],
      );
      if (!user) fail(404, "User unavailable.");
      await tx.query("DELETE FROM sessions WHERE uid=$1", [user.id]);
      return { ok: true };
    }),
  );
  app.post("/groups/:id/lock", async (req) => {
    if (typeof req.body?.locked !== "boolean")
      fail(400, "Choose a lock state.");
    if (
      !(await one(
        db,
        "UPDATE groups SET locked=$5 WHERE " +
          visible +
          " AND id=$4 RETURNING id",
        [...scopeArgs(req.user), req.params.id, req.body.locked],
      ))
    )
      fail(404, "Group unavailable.");
    return { ok: true };
  });
  app.delete("/groups/:id", async (req) => {
    if (
      !(await one(
        db,
        "DELETE FROM groups WHERE " + visible + " AND id=$4 RETURNING id",
        [...scopeArgs(req.user), req.params.id],
      ))
    )
      fail(404, "Group unavailable.");
    return { ok: true };
  });
  app.post("/reports/:id/resolve", async (req) => {
    if (
      !(await one(
        db,
        "UPDATE reports SET resolved_by=COALESCE(resolved_by,$5) WHERE id=$4 AND ($1='global' OR gid IN(SELECT id FROM groups WHERE " +
          visible +
          ")) RETURNING id",
        [...scopeArgs(req.user), req.params.id, req.user.id],
      ))
    )
      fail(404, "Report unavailable.");
    return { ok: true };
  });
}
