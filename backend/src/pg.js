import fs from "node:fs";
import pg from "pg";
import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../.env") });
dotenv.config();

const connectionString = process.env.DATABASE_URL || process.env.SUPABASE_DB_URL;

export const isPgConfigured = Boolean(
  connectionString &&
  (connectionString.startsWith("postgres://") || connectionString.startsWith("postgresql://"))
);

export const pool = isPgConfigured
  ? new pg.Pool({
      connectionString,
      ssl: connectionString.includes("localhost") || connectionString.includes("127.0.0.1")
        ? false
        : { rejectUnauthorized: false },
    })
  : null;

if (isPgConfigured) {
  console.log("[PostgreSQL] Live database pool initialized from DATABASE_URL / SUPABASE_DB_URL");
}

let schemaBootstrapped = false;

/**
 * Automatically creates all public schema tables & constraints when DATABASE_URL is configured.
 */
export async function ensurePostgresSchema() {
  if (!isPgConfigured || !pool || schemaBootstrapped) return false;
  try {
    const schemaPath = path.resolve(__dirname, "../supabase-schema.sql");
    if (!fs.existsSync(schemaPath)) return false;
    const sql = fs.readFileSync(schemaPath, "utf8");
    await pool.query(sql);
    schemaBootstrapped = true;
    console.log("[PostgreSQL] Verified & synced public schema tables automatically.");
    return true;
  } catch (err) {
    console.warn("[PostgreSQL] Automatic schema bootstrap skipped:", err?.message);
    return false;
  }
}
