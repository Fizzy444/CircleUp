import { readFile, mkdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";

export async function database({
  url = process.env.DATABASE_URL,
  directory = process.env.DATA_DIR || ".data/db",
} = {}) {
  let db;
  if (url) {
    const pool = new pg.Pool({ connectionString: url });
    db = {
      query: (sql, args) => pool.query(sql, args),
      async transaction(run) {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const value = await run(client);
          await client.query("COMMIT");
          return value;
        } catch (error) {
          await client.query("ROLLBACK");
          throw error;
        } finally {
          client.release();
        }
      },
      close: () => pool.end(),
    };
  } else {
    if (directory !== "memory://") await mkdir(directory, { recursive: true });
    db = new PGlite(directory);
  }
  const schema = await readFile(
    new URL("./schema.sql", import.meta.url),
    "utf8",
  );
  await db.transaction(async (tx) => {
    for (const statement of schema.split(";").filter((s) => s.trim()))
      await tx.query(statement);
  });
  return db;
}
export const rows = async (db, sql, args = []) =>
  (await db.query(sql, args)).rows;
export const one = async (db, sql, args = []) => (await rows(db, sql, args))[0];
