import { createServerClient } from "@supabase/ssr";
import { SupabaseClient } from "@supabase/supabase-js";
import { type NextRequest, NextResponse } from "next/server";
import { Database } from "@/types/database.types";
import { encryptSecret } from "@/lib/security/crypto";
import { UNLOCK_COOKIE_NAME, clearSecurityUnlockCookie } from "@/lib/security/unlock-cookie";

interface CookieToSet {
  name: string;
  value: string;
  options?: Record<string, unknown>;
}

function sanitizeRedirectPath(raw: string | null): string {
  if (!raw) return "/dashboard";
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return "/dashboard";
  }
  return trimmed;
}

export async function GET(request: NextRequest) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get("code");
  const next = sanitizeRedirectPath(requestUrl.searchParams.get("next"));

  if (code) {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    const redirectBase =
      process.env.NODE_ENV === "production" && process.env.NEXT_PUBLIC_APP_URL
        ? process.env.NEXT_PUBLIC_APP_URL
        : request.url;

    if (!supabaseUrl || !supabaseAnonKey) {
      return NextResponse.redirect(new URL("/login?error=ConfigurationError", redirectBase));
    }

    const response = NextResponse.redirect(new URL(next, redirectBase));
    // Clear any stale 2-layer PIN unlock cookie when establishing an OAuth session
    response.cookies.set(UNLOCK_COOKIE_NAME, "", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 0,
    });
    await clearSecurityUnlockCookie();

    const rawClient = createServerClient(supabaseUrl, supabaseAnonKey, {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet: CookieToSet[]) {
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options as any)
          );
        },
      },
    });

    const supabase = rawClient as unknown as SupabaseClient<Database>;

    const { data, error } = await supabase.auth.exchangeCodeForSession(code);

    if (error) {
      console.error("[AuthCallback] Exchange code error:", error.message);
      return NextResponse.redirect(new URL("/login?error=OAuthCallbackFailed", redirectBase));
    }

    // Capture & Encrypt Google OAuth Provider Tokens into user_google_tokens with user AAD
    const session = data?.session;
    const user = data?.user;

    if (session && user) {
      const providerToken = session.provider_token;
      const providerRefreshToken = session.provider_refresh_token;
      const tokenAad = `user_google_tokens:${user.id}`;

      if (providerRefreshToken || providerToken) {
        try {
          const encryptedAccess = providerToken ? encryptSecret(providerToken, tokenAad) : null;
          // Google access tokens expire in ~3600s; use 50 minutes to trigger proactive refresh before expiry
          const expiresAt = new Date(Date.now() + 50 * 60 * 1000).toISOString();

          if (providerRefreshToken) {
            // Full refresh token grant received
            const encryptedRefresh = encryptSecret(providerRefreshToken, tokenAad);

            const { error: upsertErr } = await supabase.from("user_google_tokens").upsert(
              {
                user_id: user.id,
                encrypted_refresh_token: encryptedRefresh,
                encrypted_access_token: encryptedAccess,
                token_type: "Bearer",
                connected_email: user.email || null,
                scopes: [
                  "https://www.googleapis.com/auth/drive.file",
                  "https://www.googleapis.com/auth/calendar.events",
                ],
                is_valid: true,
                expires_at: expiresAt,
                updated_at: new Date().toISOString(),
              },
              { onConflict: "user_id" }
            );
            if (upsertErr) {
              console.error("[AuthCallback] Failed to upsert user_google_tokens:", upsertErr.message);
            }
          } else if (encryptedAccess) {
            // Access token update only (refresh token was persisted on prior consent)
            const { error: updateErr } = await supabase
              .from("user_google_tokens")
              .update({
                encrypted_access_token: encryptedAccess,
                expires_at: expiresAt,
                updated_at: new Date().toISOString(),
              })
              .eq("user_id", user.id);
            if (updateErr) {
              console.error("[AuthCallback] Failed to update user_google_tokens:", updateErr.message);
            }
          }
        } catch (vaultError) {
          console.error("[AuthCallback] Token vault encryption error:", vaultError);
        }
      }
    }

    return response;
  }

  // Redirect to login with error if no code provided
  const fallbackBase =
    process.env.NODE_ENV === "production" && process.env.NEXT_PUBLIC_APP_URL
      ? process.env.NEXT_PUBLIC_APP_URL
      : request.url;
  return NextResponse.redirect(new URL("/login?error=MissingAuthCode", fallbackBase));
}
