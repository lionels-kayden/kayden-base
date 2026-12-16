import { createBrowserClient } from "@supabase/ssr";
import { SupabaseClient } from "@supabase/supabase-js";
import { Database } from "@/types/database.types";

let clientInstance: SupabaseClient<Database> | null = null;

/**
 * Creates a Supabase client for client-side React components.
 * Singleton pattern ensuring one client per browser session.
 * Gracefully falls back to placeholder during Next.js static prerendering.
 */
export function createClient(): SupabaseClient<Database> {
  if (clientInstance) return clientInstance;

  const supabaseUrl =
    process.env.NEXT_PUBLIC_SUPABASE_URL || "https://placeholder.supabase.co";
  const supabaseAnonKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "placeholder-anon-key";

  const rawClient = createBrowserClient(supabaseUrl, supabaseAnonKey);
  clientInstance = rawClient as unknown as SupabaseClient<Database>;
  return clientInstance;
}
