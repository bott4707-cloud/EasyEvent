import { createClient } from "@supabase/supabase-js";
import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../.env") });
dotenv.config(); // fallback to cwd

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_KEY;

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
  supabaseKey &&
  supabaseUrl.startsWith("http") &&
  !supabaseUrl.includes("your-project")
);

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  })
  : null;

export const STORAGE_BUCKET = "event-images";

let bucketEnsured = false;

export async function ensureStorageBucket(bucketName = STORAGE_BUCKET) {
  if (!isSupabaseConfigured || !supabase) return false;
  if (bucketEnsured && bucketName === STORAGE_BUCKET) return true;
  try {
    const { data: buckets, error } = await supabase.storage.listBuckets();
    if (!error && Array.isArray(buckets)) {
      if (buckets.some((b) => b.name === bucketName)) {
        if (bucketName === STORAGE_BUCKET) bucketEnsured = true;
        return true;
      }
      const { error: createErr } = await supabase.storage.createBucket(bucketName, {
        public: true,
        fileSizeLimit: 12582912,
      });
      if (!createErr || createErr.message?.toLowerCase().includes("already exists")) {
        if (bucketName === STORAGE_BUCKET) bucketEnsured = true;
        console.log(`[Supabase Storage] Public bucket '${bucketName}' ready.`);
        return true;
      }
      console.warn(`[Supabase Storage] Could not create bucket '${bucketName}':`, createErr.message);
    }
  } catch (err) {
    console.warn("[Supabase Storage] Bucket check skipped:", err?.message);
  }
  return false;
}

if (isSupabaseConfigured) {
  console.log(`[Supabase] Live client initialized for: ${supabaseUrl}`);
  if (process.env.NODE_ENV !== "test") {
    void ensureStorageBucket(STORAGE_BUCKET);
  }
} else {
  console.log(
    `[Supabase] SUPABASE_URL / SUPABASE_KEY not configured. Running in local fallback store mode. Configure .env with your Supabase credentials to enable live database persistence.`
  );
}
