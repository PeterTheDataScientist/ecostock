/**
 * Database connection factory.
 *
 * DATABASE_URL set   -> node-postgres against a real Postgres (Replit, Neon, AWS RDS).
 * DATABASE_URL empty -> embedded PGlite: real Postgres semantics, no server to run.
 *
 * Both paths use the same Drizzle schema and the same migration files, so code
 * written against one runs unchanged on the other (adapter pattern).
 */
import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { migrate as migratePg } from "drizzle-orm/node-postgres/migrator";
import type { PgDatabase } from "drizzle-orm/pg-core";
import pg from "pg";
import * as schema from "./schema";

// Both drivers produce a PgDatabase; typing against the shared base keeps the
// rest of the app driver-agnostic.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Db = PgDatabase<any, typeof schema>;

export interface DbHandle {
  db: Db;
  kind: "postgres" | "pglite";
  close: () => Promise<void>;
}

const migrationsFolder = path.resolve(process.cwd(), "server/db/migrations");

export async function createDb(options: { url?: string; dataDir?: string } = {}): Promise<DbHandle> {
  if (options.url) {
    const pool = new pg.Pool({ connectionString: options.url, max: 5 });
    const db = drizzlePg(pool, { schema }) as unknown as Db;
    await migratePg(drizzlePg(pool), { migrationsFolder });
    return { db, kind: "postgres", close: () => pool.end() };
  }
  // "memory://" gives a throwaway database (used by the tests).
  const dataDir = options.dataDir ?? ".data/pglite";
  if (!dataDir.startsWith("memory://")) fs.mkdirSync(path.dirname(path.resolve(dataDir)), { recursive: true });
  const client = new PGlite(dataDir);
  const pgliteDb = drizzlePglite(client, { schema });
  await migratePglite(pgliteDb, { migrationsFolder });
  return { db: pgliteDb as unknown as Db, kind: "pglite", close: () => client.close() };
}
