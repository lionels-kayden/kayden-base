import { z } from "zod";

const serverEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1, "SUPABASE_SERVICE_ROLE_KEY is required"),
  ENCRYPTION_MASTER_KEY: z
    .string()
    .length(64, "ENCRYPTION_MASTER_KEY must be a 64-character (32-byte) hex string")
    .regex(/^[0-9a-fA-F]+$/, "ENCRYPTION_MASTER_KEY must contain only valid hex characters"),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  OPENAI_API_KEY: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  GOOGLE_GENERATIVE_AI_API_KEY: z.string().optional(),
  EXCHANGE_RATE_API_KEY: z.string().optional(),
  TELEGRAM_BOT_TOKEN: z.string().optional(),
  TELEGRAM_WEBHOOK_SECRET: z.string().min(16).optional(),
  CRON_SECRET: z.string().min(16).optional(),
  RESEND_API_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
});

const clientEnvSchema = z.object({
  NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url("NEXT_PUBLIC_SUPABASE_URL must be a valid URL"),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1, "NEXT_PUBLIC_SUPABASE_ANON_KEY is required"),
  NEXT_PUBLIC_VAPID_PUBLIC_KEY: z.string().optional(),
  NEXT_PUBLIC_LOCAL_DEMO_MODE: z.string().optional().default("false"),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;
export type ClientEnv = z.infer<typeof clientEnvSchema>;
export type FullEnv = ServerEnv & ClientEnv;

function validateEnv(): FullEnv {
  const isServer = typeof window === "undefined";

  const clientParsed = clientEnvSchema.safeParse({
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    NEXT_PUBLIC_VAPID_PUBLIC_KEY: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY,
    NEXT_PUBLIC_LOCAL_DEMO_MODE: process.env.NEXT_PUBLIC_LOCAL_DEMO_MODE || "false",
  });

  if (!clientParsed.success) {
    const errorMsg = `[ENV VALIDATION ERROR - CLIENT]: ${JSON.stringify(clientParsed.error.format(), null, 2)}`;
    if (process.env.NODE_ENV === "production") {
      throw new Error(errorMsg);
    } else {
      console.warn(errorMsg);
    }
  }

  if (isServer) {
    const serverParsed = serverEnvSchema.safeParse({
      NODE_ENV: process.env.NODE_ENV,
      SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
      ENCRYPTION_MASTER_KEY: process.env.ENCRYPTION_MASTER_KEY,
      GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
      GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
      OPENAI_API_KEY: process.env.OPENAI_API_KEY,
      ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
      GOOGLE_GENERATIVE_AI_API_KEY: process.env.GOOGLE_GENERATIVE_AI_API_KEY,
      EXCHANGE_RATE_API_KEY: process.env.EXCHANGE_RATE_API_KEY,
      TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN,
      TELEGRAM_WEBHOOK_SECRET: process.env.TELEGRAM_WEBHOOK_SECRET,
      CRON_SECRET: process.env.CRON_SECRET,
      RESEND_API_KEY: process.env.RESEND_API_KEY,
      VAPID_PRIVATE_KEY: process.env.VAPID_PRIVATE_KEY,
    });

    if (!serverParsed.success) {
      const errorMsg = `[ENV VALIDATION ERROR - SERVER]: ${JSON.stringify(serverParsed.error.format(), null, 2)}`;
      if (process.env.NODE_ENV === "production") {
        throw new Error(errorMsg);
      } else {
        console.warn(errorMsg);
      }
    }

    return {
      ...(clientParsed.success ? clientParsed.data : ({} as ClientEnv)),
      ...(serverParsed.success ? serverParsed.data : ({} as ServerEnv)),
    } as FullEnv;
  }

  return {
    ...(clientParsed.success ? clientParsed.data : ({} as ClientEnv)),
  } as FullEnv;
}

export const env = validateEnv();

