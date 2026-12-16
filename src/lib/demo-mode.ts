/**
 * Zero-latency short-circuit helper for Local Interactive Demo Mode.
 * Returns true if explicit demo mode is set or placeholder Supabase credentials are used.
 */
export function isLocalDemoMode(): boolean {
  if (process.env.NEXT_PUBLIC_LOCAL_DEMO_MODE === "true") {
    return true;
  }
  // In production builds, require explicit opt-in via NEXT_PUBLIC_LOCAL_DEMO_MODE=true
  if (process.env.NODE_ENV === "production") {
    return false;
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url || url.includes("demo-local") || url.includes("placeholder")) {
    return true;
  }
  return false;
}

