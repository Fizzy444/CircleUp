/**
 * Exact integer-cent expense math and debt simplification.
 * All monetary amounts are represented as non-negative integer cents (BigInt internally, decimal strings externally).
 */

const CURRENCY_SYMBOLS = {
  USD: "$",
  EUR: "€",
  GBP: "£",
  INR: "₹",
};

/**
 * Convert an integer number, BigInt, or decimal integer string into a BigInt cent count.
 * @param {bigint | number | string} value
 * @param {{ allowZero?: boolean }} [options]
 * @returns {bigint}
 */
export function toCents(value, { allowZero = true } = {}) {
  let cents;
  if (typeof value === "bigint") {
    cents = value;
  } else if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) {
      throw new Error("Amount must be a safe integer count of cents.");
    }
    cents = BigInt(value);
  } else if (typeof value === "string") {
    const trimmed = value.trim();
    if (!/^-?\d+$/.test(trimmed)) {
      throw new Error("Amount must be an integer count of cents.");
    }
    cents = BigInt(trimmed);
  } else {
    throw new Error("Amount must be an integer count of cents.");
  }
  if (cents < 0n || (!allowZero && cents === 0n)) {
    throw new Error(
      allowZero ? "Amount cannot be negative." : "Amount must be greater than zero.",
    );
  }
  return cents;
}

/**
 * Parse a decimal currency string (e.g. "12.50" or "100") into integer cents without floating-point rounding.
 * @param {string} input
 * @returns {bigint}
 */
export function parseMoneyToCents(input) {
  if (typeof input !== "string") {
    throw new Error("Enter a valid monetary amount.");
  }
  const clean = input.trim().replaceAll(",", "");
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(clean);
  if (!match) {
    throw new Error("Enter a positive amount with up to two decimal places.");
  }
  const whole = BigInt(match[1]);
  const frac = BigInt((match[2] || "").padEnd(2, "0"));
  const cents = whole * 100n + frac;
  if (cents <= 0n) {
    throw new Error("Amount must be greater than zero.");
  }
  return cents;
}

/**
 * Format integer cents into a human-readable currency string.
 * @param {bigint | number | string} value
 * @param {string} [currency]
 * @returns {string}
 */
export function formatCents(value, currency = "USD") {
  let cents =
    typeof value === "bigint"
      ? value
      : typeof value === "number"
        ? BigInt(Math.trunc(value))
        : BigInt(String(value).trim());
  const negative = cents < 0n;
  if (negative) cents = -cents;
  const whole = cents / 100n;
  const frac = String(cents % 100n).padStart(2, "0");
  const code = normalizeCurrency(currency);
  const symbol = CURRENCY_SYMBOLS[code];
  const formattedWhole = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const prefix = symbol || code + " ";
  return (negative ? "-" : "") + prefix + formattedWhole + "." + frac;
}

/**
 * Normalize and validate a 3-letter ISO currency code.
 * @param {string} currency
 * @returns {string}
 */
export function normalizeCurrency(currency) {
  if (typeof currency !== "string") {
    throw new Error("Currency code is required.");
  }
  const code = currency.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(code)) {
    throw new Error("Use a 3-letter currency code such as USD.");
  }
  return code;
}

/**
 * Compare two strings using code-unit ordering for deterministic tie-breaking.
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
function compareIds(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Allocate an expense across participants using exact integer-cent arithmetic.
 * @param {{
 *   totalCents: bigint | number | string,
 *   splitType: "equal" | "exact" | "percent",
 *   participants: Array<{ uid: string, amountCents?: bigint | number | string, bps?: number }>
 * }} input
 * @returns {Array<{ uid: string, amountCents: string }>}
 */
export function allocateExpense({ totalCents, splitType, participants }) {
  const total = toCents(totalCents, { allowZero: false });
  if (!Array.isArray(participants) || participants.length === 0) {
    throw new Error("Select at least one participant.");
  }
  const seen = new Set();
  for (const p of participants) {
    if (!p || typeof p.uid !== "string" || !p.uid.trim()) {
      throw new Error("Every split participant requires a valid user id.");
    }
    if (seen.has(p.uid)) {
      throw new Error("Duplicate participant in expense split.");
    }
    seen.add(p.uid);
  }

  if (splitType === "equal") {
    const sorted = [...participants].sort((a, b) => compareIds(a.uid, b.uid));
    const count = BigInt(sorted.length);
    const base = total / count;
    const remainder = Number(total % count);
    return sorted.map((p, index) => ({
      uid: p.uid,
      amountCents: String(base + (index < remainder ? 1n : 0n)),
    }));
  }

  if (splitType === "exact") {
    let sum = 0n;
    const result = participants
      .map((p) => {
        if (p.amountCents === undefined) {
          throw new Error("Exact splits require an amount for every participant.");
        }
        const amount = toCents(p.amountCents, { allowZero: true });
        sum += amount;
        return { uid: p.uid, amountCents: String(amount) };
      })
      .sort((a, b) => compareIds(a.uid, b.uid));
    if (sum !== total) {
      throw new Error("Exact split amounts must equal the expense total.");
    }
    return result;
  }

  if (splitType === "percent") {
    let bpsSum = 0;
    const rows = participants.map((p) => {
      if (!Number.isSafeInteger(p.bps) || p.bps < 0 || p.bps > 10000) {
        throw new Error(
          "Percentage splits require whole basis points between 0 and 10000.",
        );
      }
      bpsSum += p.bps;
      const product = total * BigInt(p.bps);
      return {
        uid: p.uid,
        base: product / 10000n,
        rem: product % 10000n,
      };
    });
    if (bpsSum !== 10000) {
      throw new Error("Percentage basis points must total 10000 (100.00%).");
    }
    const baseSum = rows.reduce((acc, row) => acc + row.base, 0n);
    const leftover = Number(total - baseSum);
    const ranked = [...rows].sort((a, b) => {
      if (a.rem !== b.rem) return a.rem > b.rem ? -1 : 1;
      return compareIds(a.uid, b.uid);
    });
    const extra = new Set(ranked.slice(0, leftover).map((row) => row.uid));
    return rows
      .map((row) => ({
        uid: row.uid,
        amountCents: String(row.base + (extra.has(row.uid) ? 1n : 0n)),
      }))
      .sort((a, b) => compareIds(a.uid, b.uid));
  }

  throw new Error("Unsupported split type.");
}

/**
 * Compute per-currency net balances and greedy simplified debt transfers.
 * @param {{
 *   expenses: Array<{
 *     payerId: string,
 *     currency: string,
 *     splits: Array<{ uid: string, amountCents: bigint | number | string }>
 *   }>,
 *   settlements: Array<{
 *     fromUserId: string,
 *     toUserId: string,
 *     currency: string,
 *     amountCents: bigint | number | string
 *   }>
 * }} ledger
 * @returns {{
 *   byCurrency: Record<string, {
 *     balances: Record<string, string>,
 *     transfers: Array<{ currency: string, fromUserId: string, toUserId: string, amountCents: string }>
 *   }>,
 *   transfers: Array<{ currency: string, fromUserId: string, toUserId: string, amountCents: string }>
 * }}
 */
export function simplifyDebts({ expenses = [], settlements = [] }) {
  /** @type {Map<string, Map<string, bigint>>} */
  const ledgers = new Map();

  /**
   * @param {string} currency
   * @param {string} uid
   * @param {bigint} delta
   */
  function add(currency, uid, delta) {
    const code = normalizeCurrency(currency);
    let map = ledgers.get(code);
    if (!map) {
      map = new Map();
      ledgers.set(code, map);
    }
    map.set(uid, (map.get(uid) || 0n) + delta);
  }

  for (const expense of expenses) {
    let total = 0n;
    for (const split of expense.splits) {
      const share = toCents(split.amountCents, { allowZero: true });
      total += share;
      add(expense.currency, split.uid, -share);
    }
    add(expense.currency, expense.payerId, total);
  }

  for (const s of settlements) {
    const amt = toCents(s.amountCents, { allowZero: false });
    add(s.currency, s.fromUserId, amt);
    add(s.currency, s.toUserId, -amt);
  }

  /** @type {Record<string, { balances: Record<string, string>, transfers: Array<{ currency: string, fromUserId: string, toUserId: string, amountCents: string }> }>} */
  const byCurrency = {};
  /** @type {Array<{ currency: string, fromUserId: string, toUserId: string, amountCents: string }>} */
  const allTransfers = [];

  for (const currency of [...ledgers.keys()].sort(compareIds)) {
    const map = ledgers.get(currency);
    let checksum = 0n;
    /** @type {Record<string, string>} */
    const balances = {};
    /** @type {Array<{ uid: string, amount: bigint }>} */
    const creditors = [];
    /** @type {Array<{ uid: string, amount: bigint }>} */
    const debtors = [];

    for (const uid of [...map.keys()].sort(compareIds)) {
      const bal = map.get(uid) || 0n;
      checksum += bal;
      if (bal !== 0n) {
        balances[uid] = String(bal);
        if (bal > 0n) creditors.push({ uid, amount: bal });
        else debtors.push({ uid, amount: -bal });
      }
    }
    if (checksum !== 0n) {
      throw new Error("Ledger invariant failed: balances do not sum to zero.");
    }

    /** @type {Array<{ currency: string, fromUserId: string, toUserId: string, amountCents: string }>} */
    const transfers = [];
    while (creditors.length > 0 && debtors.length > 0) {
      creditors.sort((a, b) =>
        a.amount !== b.amount
          ? a.amount > b.amount
            ? -1
            : 1
          : compareIds(a.uid, b.uid),
      );
      debtors.sort((a, b) =>
        a.amount !== b.amount
          ? a.amount > b.amount
            ? -1
            : 1
          : compareIds(a.uid, b.uid),
      );
      const creditor = creditors[0];
      const debtor = debtors[0];
      const payment =
        creditor.amount < debtor.amount ? creditor.amount : debtor.amount;
      transfers.push({
        currency,
        fromUserId: debtor.uid,
        toUserId: creditor.uid,
        amountCents: String(payment),
      });
      creditor.amount -= payment;
      debtor.amount -= payment;
      if (creditor.amount === 0n) creditors.shift();
      if (debtor.amount === 0n) debtors.shift();
    }

    byCurrency[currency] = { balances, transfers };
    allTransfers.push(...transfers);
  }

  return { byCurrency, transfers: allTransfers };
}
