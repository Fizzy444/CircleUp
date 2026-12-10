import { messageReactions } from "@circleup/shared/chat";
import { rows } from "./db.js";
import { fail } from "./policy.js";

const allowedEmoji = new Set(messageReactions.map(({ emoji }) => emoji));

export async function withReactions(tx, messages, uid, direct = false) {
  if (!messages.length) return messages;
  const column = direct ? "dm_message_id" : "message_id";
  const reactions = await rows(tx, `
    SELECT ${column} AS id, emoji, count(*)::int AS count, bool_or(uid=$2) AS mine
    FROM message_reactions WHERE ${column}=ANY($1::text[])
    GROUP BY ${column}, emoji ORDER BY emoji`, [messages.map(({ id }) => id), uid]);
  const byMessage = new Map();
  for (const { id, ...reaction } of reactions) {
    if (!byMessage.has(id)) byMessage.set(id, []);
    byMessage.get(id).push(reaction);
  }
  return messages.map((message) => ({ ...message, reactions: byMessage.get(message.id) ?? [] }));
}

export async function setMessageReaction(tx, { id, uid, emoji, selected, direct }) {
  if (!allowedEmoji.has(emoji) || typeof selected !== "boolean") fail(400, "Choose a reaction.");
  const column = direct ? "dm_message_id" : "message_id";
  if (selected) {
    await tx.query(`INSERT INTO message_reactions (${column}, uid, emoji) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [id, uid, emoji]);
  } else {
    await tx.query(`DELETE FROM message_reactions WHERE ${column}=$1 AND uid=$2 AND emoji=$3`, [id, uid, emoji]);
  }
}
