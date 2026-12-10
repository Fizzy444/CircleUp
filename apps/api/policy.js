import { defaults, ageOn } from "@circleup/shared/rules";
import { one, rows } from "./db.js";
export function fail(statusCode, message, code) {
  throw Object.assign(new Error(message), {
    statusCode,
    ...(code ? { code } : {}),
  });
}
export function enforceFeature(policy, key, message) {
  if (!policy[key]) fail(403, message, "RULE_VIOLATION");
}
export function field(value, max = 100) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max)
    fail(400, "Enter a valid value.");
  return value.trim();
}
export function contact(value) {
  const normalized = field(value, 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized))
    fail(400, "Enter a valid email address.");
  return normalized;
}
export async function effective(tx, { org = "", region = "" } = {}) {
  const result = { ...defaults };
  const entries = await rows(
    tx,
    `SELECT key,value FROM rules WHERE scope='global' OR
    (scope='region' AND target=$1) OR (scope='org' AND target=$2)
    ORDER BY CASE scope WHEN 'global' THEN 1 WHEN 'region' THEN 2 ELSE 3 END`,
    [region, org],
  );
  for (const { key, value } of entries) result[key] = value;
  return result;
}
export function enforceAge(dob, policy, action) {
  const age = ageOn(dob);
  if (!Number.isFinite(age)) fail(400, "Enter a valid date of birth.");
  if (age < policy["age.min_" + action] || age > policy["age.max_" + action])
    fail(403, "Your age is outside the permitted range.");
}
export async function groupFor(tx, gid, user, owner = false, write = false) {
  const group = await one(
    tx,
    `SELECT g.* FROM groups g JOIN members m ON m.gid=g.id
    WHERE g.id=$1 AND m.uid=$2 FOR UPDATE OF g`,
    [gid, user.id],
  );
  if (!group) fail(404, "Group unavailable.");
  if (owner && group.owner !== user.id)
    fail(403, "Only the group owner can do that.");
  if (write && group.locked) fail(409, "This group is locked.");
  return group;
}
export async function capacity(tx, group, policy) {
  const { count } = await one(
    tx,
    "SELECT count(*)::int AS count FROM members WHERE gid=$1",
    [group.id],
  );
  if (count >= policy["group.max_size"]) fail(409, "This group is full.");
}
