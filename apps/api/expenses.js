import { randomUUID } from "node:crypto";
import {
  allocateExpense,
  normalizeCurrency,
  simplifyDebts,
  toCents,
} from "@circleup/shared/expenses";
import { one, rows } from "./db.js";
import {
  effective,
  enforceFeature,
  fail,
  field,
  groupFor,
} from "./policy.js";

async function loadExpenseRecord(tx, expenseId) {
  const exp = await one(
    tx,
    `SELECT e.id, e.gid, e.payer_id AS "payerId", p.name AS "payerName",
            e.created_by AS "createdBy", e.title,
            e.total_cents::text AS "totalCents", e.currency,
            e.split_type AS "splitType", e.created_at::text AS "createdAt"
     FROM expenses e
     JOIN users p ON p.id=e.payer_id
     WHERE e.id=$1`,
    [expenseId],
  );
  if (!exp) return null;
  const splits = await rows(
    tx,
    `SELECT s.uid, u.name, s.amount_cents::text AS "amountCents"
     FROM expense_splits s
     JOIN users u ON u.id=s.uid
     WHERE s.expense_id=$1
     ORDER BY s.uid`,
    [expenseId],
  );
  return { ...exp, splits };
}

export function expenseRoutes(app, db, liveHub) {
  app.get("/groups/:id/expenses", (req) =>
    db.transaction(async (tx) => {
      const group = await groupFor(tx, req.params.id, req.user);
      const policy = await effective(tx, group);
      const rawExpenses = await rows(
        tx,
        `SELECT e.id, e.gid, e.payer_id AS "payerId", p.name AS "payerName",
                e.created_by AS "createdBy", e.title,
                e.total_cents::text AS "totalCents", e.currency,
                e.split_type AS "splitType", e.created_at::text AS "createdAt"
         FROM expenses e
         JOIN users p ON p.id=e.payer_id
         WHERE e.gid=$1
         ORDER BY e.created_at DESC, e.id DESC`,
        [group.id],
      );
      const splitRows = rawExpenses.length
        ? await rows(
            tx,
            `SELECT s.expense_id AS "expenseId", s.uid, u.name,
                    s.amount_cents::text AS "amountCents"
             FROM expense_splits s
             JOIN users u ON u.id=s.uid
             WHERE s.expense_id = ANY($1::text[])
             ORDER BY s.uid`,
            [rawExpenses.map((e) => e.id)],
          )
        : [];
      const splitMap = new Map();
      for (const s of splitRows) {
        const list = splitMap.get(s.expenseId) || [];
        list.push({ uid: s.uid, name: s.name, amountCents: s.amountCents });
        splitMap.set(s.expenseId, list);
      }
      const expenses = rawExpenses.map((e) => ({
        ...e,
        splits: splitMap.get(e.id) || [],
      }));

      const settlements = await rows(
        tx,
        `SELECT s.id, s.gid, s.from_user_id AS "fromUserId", fu.name AS "fromName",
                s.to_user_id AS "toUserId", tu.name AS "toName",
                s.amount_cents::text AS "amountCents", s.currency,
                s.settled_at::text AS "settledAt"
         FROM settlements s
         JOIN users fu ON fu.id=s.from_user_id
         JOIN users tu ON tu.id=s.to_user_id
         WHERE s.gid=$1
         ORDER BY s.settled_at DESC, s.id DESC`,
        [group.id],
      );

      const simplified = simplifyDebts({ expenses, settlements });
      return {
        enabled: Boolean(policy["feature.expenses_enabled"]),
        expenses,
        settlements,
        byCurrency: simplified.byCurrency,
        transfers: simplified.transfers,
      };
    }),
  );

  app.post("/groups/:id/expenses", async (req) => {
    const body = req.body || {};
    const title = field(body.title, 140);
    let currency, totalCents, splits;
    try {
      currency = normalizeCurrency(body.currency);
      totalCents = toCents(body.totalCents, { allowZero: false });
      splits = allocateExpense({
        totalCents,
        splitType: body.splitType,
        participants: body.participants,
      });
    } catch (error) {
      fail(400, error.message);
    }

    const idempotencyKey =
      typeof body.idempotencyKey === "string"
        ? body.idempotencyKey.trim().slice(0, 120)
        : "";
    const payerId = body.payerId ? field(body.payerId, 100) : req.user.id;

    const outcome = await db.transaction(async (tx) => {
      const group = await groupFor(tx, req.params.id, req.user, false, true);
      await tx.query("LOCK TABLE rules IN SHARE MODE");
      const policy = await effective(tx, group);
      enforceFeature(
        policy,
        "feature.expenses_enabled",
        "Expenses are disabled by policy.",
      );

      if (idempotencyKey) {
        const existing = await one(
          tx,
          `SELECT id FROM expenses
           WHERE gid=$1 AND created_by=$2 AND idempotency_key=$3`,
          [group.id, req.user.id, idempotencyKey],
        );
        if (existing) {
          return {
            duplicate: true,
            expense: await loadExpenseRecord(tx, existing.id),
          };
        }
      }

      const memberRows = await rows(
        tx,
        "SELECT uid FROM members WHERE gid=$1",
        [group.id],
      );
      const memberIds = new Set(memberRows.map((m) => m.uid));
      if (!memberIds.has(payerId)) {
        fail(400, "Payer must be an active member of the group.");
      }
      for (const s of splits) {
        if (!memberIds.has(s.uid)) {
          fail(400, "All split participants must belong to the group.");
        }
      }

      const expenseId = randomUUID();
      await tx.query(
        `INSERT INTO expenses(id, gid, payer_id, created_by, title, total_cents, currency, split_type, idempotency_key)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          expenseId,
          group.id,
          payerId,
          req.user.id,
          title,
          String(totalCents),
          currency,
          body.splitType,
          idempotencyKey,
        ],
      );
      for (const s of splits) {
        await tx.query(
          "INSERT INTO expense_splits(expense_id, uid, amount_cents) VALUES ($1, $2, $3)",
          [expenseId, s.uid, s.amountCents],
        );
      }
      return {
        duplicate: false,
        expense: await loadExpenseRecord(tx, expenseId),
      };
    });

    if (!outcome.duplicate) {
      await liveHub.publish("expense_updated", req.params.id);
    }
    return outcome.expense;
  });

  app.post("/groups/:id/settlements", async (req) => {
    const body = req.body || {};
    const fromUserId = field(body.fromUserId, 100);
    const toUserId = field(body.toUserId, 100);
    if (fromUserId === toUserId) {
      fail(400, "Payer and recipient must be different members.");
    }
    let currency, amountCents;
    try {
      currency = normalizeCurrency(body.currency);
      amountCents = toCents(body.amountCents, { allowZero: false });
    } catch (error) {
      fail(400, error.message);
    }
    const idempotencyKey =
      typeof body.idempotencyKey === "string"
        ? body.idempotencyKey.trim().slice(0, 120)
        : "";

    const outcome = await db.transaction(async (tx) => {
      const group = await groupFor(tx, req.params.id, req.user, false, true);
      await tx.query("LOCK TABLE rules IN SHARE MODE");
      const policy = await effective(tx, group);
      enforceFeature(
        policy,
        "feature.expenses_enabled",
        "Expenses are disabled by policy.",
      );

      if (idempotencyKey) {
        const existing = await one(
          tx,
          `SELECT s.id, s.gid, s.from_user_id AS "fromUserId", fu.name AS "fromName",
                  s.to_user_id AS "toUserId", tu.name AS "toName",
                  s.amount_cents::text AS "amountCents", s.currency,
                  s.settled_at::text AS "settledAt"
           FROM settlements s
           JOIN users fu ON fu.id=s.from_user_id
           JOIN users tu ON tu.id=s.to_user_id
           WHERE s.gid=$1 AND s.created_by=$2 AND s.idempotency_key=$3`,
          [group.id, req.user.id, idempotencyKey],
        );
        if (existing) return { duplicate: true, settlement: existing };
      }

      const memberRows = await rows(
        tx,
        "SELECT uid FROM members WHERE gid=$1",
        [group.id],
      );
      const memberIds = new Set(memberRows.map((m) => m.uid));
      if (!memberIds.has(fromUserId) || !memberIds.has(toUserId)) {
        fail(400, "Both settlement parties must belong to the group.");
      }

      const id = randomUUID();
      await tx.query(
        `INSERT INTO settlements(id, gid, from_user_id, to_user_id, created_by, amount_cents, currency, idempotency_key)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          id,
          group.id,
          fromUserId,
          toUserId,
          req.user.id,
          String(amountCents),
          currency,
          idempotencyKey,
        ],
      );
      const settlement = await one(
        tx,
        `SELECT s.id, s.gid, s.from_user_id AS "fromUserId", fu.name AS "fromName",
                s.to_user_id AS "toUserId", tu.name AS "toName",
                s.amount_cents::text AS "amountCents", s.currency,
                s.settled_at::text AS "settledAt"
         FROM settlements s
         JOIN users fu ON fu.id=s.from_user_id
         JOIN users tu ON tu.id=s.to_user_id
         WHERE s.id=$1`,
        [id],
      );
      return { duplicate: false, settlement };
    });

    if (!outcome.duplicate) {
      await liveHub.publish("expense_updated", req.params.id);
    }
    return outcome.settlement;
  });
}
