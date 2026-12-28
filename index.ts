import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

const databaseUrl = process.env.DATABASE_URL;

type Db = ReturnType<typeof drizzle>;

const globalForDb = globalThis as typeof globalThis & {
  __iranDrivePostgresqlPool?: Pool;
};

let pool: Pool | null = null;
let db: Db | null = null;

if (databaseUrl) {
  pool = globalForDb.__iranDrivePostgresqlPool ?? new Pool({ connectionString: databaseUrl });
  if (process.env.NODE_ENV !== "production") globalForDb.__iranDrivePostgresqlPool = pool;
  db = drizzle(pool);
}

// The game supports offline/local play without a database. API handlers check
// for null and keep local browser storage as the source of profile/garage data.
export { pool, db };
