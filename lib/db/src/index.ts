import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

const { Pool } = pg;

const rawConnectionString = process.env.AIVEN_DATABASE_URL || process.env.DATABASE_URL;

if (!rawConnectionString) {
  throw new Error(
    "DATABASE_URL or AIVEN_DATABASE_URL must be set. Did you forget to provision a database?",
  );
}

const isAiven = rawConnectionString.includes("aivencloud.com");

const connectionString = isAiven
  ? rawConnectionString.replace(/[?&]sslmode=[^&]+/, "")
  : rawConnectionString;

export const pool = new Pool({
  connectionString,
  ssl: isAiven ? { rejectUnauthorized: false } : undefined,
});
export const db = drizzle(pool, { schema });

export * from "./schema";
