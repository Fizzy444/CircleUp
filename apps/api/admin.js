import { database, one } from "./db.js";
import { contact } from "./policy.js";
const [action, identifier, region = "", org = ""] = process.argv.slice(2);
if (
  !["promote", "promote-org", "promote-region", "verify", "assign"].includes(
    action,
  )
)
  throw Error(
    "Use promote, promote-org, promote-region, verify, or assign with an existing contact.",
  );
const db = await database();
try {
  const assignment = {
    promote: "admin=true,admin_scope='global'",
    "promote-org": "admin=true,admin_scope='org'",
    "promote-region": "admin=true,admin_scope='region'",
    verify: "verified=true",
    assign: "region=$2,org=$3",
  }[action];
  const args =
    action === "assign"
      ? [contact(identifier), region, org]
      : [contact(identifier)];
  const user = await one(
    db,
    "UPDATE users SET " + assignment + " WHERE contact=$1 RETURNING id",
    args,
  );
  if (!user) throw Error("Account not found.");
  console.log(action, "completed for", user.id);
} finally {
  await db.close();
}
