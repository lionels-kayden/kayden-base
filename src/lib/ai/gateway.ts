import "server-only";
import { createOpenAI } from "@ai-sdk/openai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { EmbeddingModel, LanguageModelV1 } from "ai";
import { createAdminClient } from "@/lib/supabase/server";
import { decryptSecret } from "@/lib/security/crypto";
import { AITaskType } from "@/types/database.types";

export type AIProvider = "openai" | "anthropic" | "google";

export interface ResolvedAIModel {
  model: LanguageModelV1;
  provider: AIProvider;
  modelId: string;
  isBYOK: boolean;
}

export interface ResolvedEmbeddingModel {
  model: EmbeddingModel<string>;
  provider: "openai" | "google";
  modelId: string;
  dimensions: 1536;
  isBYOK: boolean;
}

export interface LogTokenUsageParams {
  userId: string;
  provider: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  taskType: AITaskType;
}

// Recommended model profiles optimized for performance, quality, and cost
const MODEL_MAPPING: Record<AIProvider, Record<AITaskType, string>> = {
  google: {
    fast_nlp: "gemini-2.0-flash",
    vision_ocr: "gemini-2.0-flash",
    deep_reasoning: "gemini-2.5-pro",
    embedding: "gemini-embedding-001",
    voice_stt: "gemini-2.0-flash",
  },
  openai: {
    fast_nlp: "gpt-4o-mini",
    vision_ocr: "gpt-4o",
    deep_reasoning: "gpt-4o",
    embedding: "text-embedding-3-small",
    voice_stt: "whisper-1",
  },
  anthropic: {
    fast_nlp: "claude-3-5-haiku-latest",
    vision_ocr: "claude-3-5-sonnet-latest",
    deep_reasoning: "claude-3-5-sonnet-latest",
    embedding: "claude-3-5-haiku-latest", // Fallback, embeddings typically routed to OpenAI/Google
    voice_stt: "claude-3-5-haiku-latest",
  },
};

/**
 * Resolves an AI language model for a specific task and user.
 * Prioritizes user BYOK (Bring-Your-Own-Key) stored securely with AES-256-GCM.
 * Falls back safely to server system keys if BYOK is not configured.
 */
export async function getAIModel(
  userId: string,
  taskType: AITaskType,
  preferredProvider?: AIProvider
): Promise<ResolvedAIModel> {
  const supabase = createAdminClient();

  // 1. Check if user has active BYOK keys
  const { data: userKeys, error: keyError } = await supabase
    .from("user_ai_keys")
    .select("provider, encrypted_api_key, is_active")
    .eq("user_id", userId)
    .eq("is_active", true);

  if (keyError) {
    console.warn(`[AIGateway] Failed to query BYOK keys for user ${userId}:`, keyError.message);
  }

  // 2. Determine target provider
  const availableBYOK = (userKeys || []).reduce<Record<string, string>>((acc, item) => {
    try {
      acc[item.provider] = decryptSecret(item.encrypted_api_key, `user_ai_keys:${userId}`);
    } catch (err) {
      console.error(`[AIGateway] Error decrypting user key for ${item.provider}:`, err);
    }
    return acc;
  }, {});

  let chosenProvider: AIProvider;
  let chosenApiKey: string | undefined;
  let isBYOK = false;

  if (preferredProvider && availableBYOK[preferredProvider]) {
    chosenProvider = preferredProvider;
    chosenApiKey = availableBYOK[preferredProvider];
    isBYOK = true;
  } else if (availableBYOK.google) {
    chosenProvider = "google";
    chosenApiKey = availableBYOK.google;
    isBYOK = true;
  } else if (availableBYOK.openai) {
    chosenProvider = "openai";
    chosenApiKey = availableBYOK.openai;
    isBYOK = true;
  } else if (availableBYOK.anthropic) {
    chosenProvider = "anthropic";
    chosenApiKey = availableBYOK.anthropic;
    isBYOK = true;
  } else {
    // 3. Fallback to System Server Environment Keys
    if (preferredProvider === "anthropic" && process.env.ANTHROPIC_API_KEY) {
      chosenProvider = "anthropic";
      chosenApiKey = process.env.ANTHROPIC_API_KEY;
    } else if (preferredProvider === "openai" && process.env.OPENAI_API_KEY) {
      chosenProvider = "openai";
      chosenApiKey = process.env.OPENAI_API_KEY;
    } else if (process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
      chosenProvider = "google";
      chosenApiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    } else if (process.env.OPENAI_API_KEY) {
      chosenProvider = "openai";
      chosenApiKey = process.env.OPENAI_API_KEY;
    } else if (process.env.ANTHROPIC_API_KEY) {
      chosenProvider = "anthropic";
      chosenApiKey = process.env.ANTHROPIC_API_KEY;
    } else {
      throw new Error(
        "[AIGateway] No AI provider available. User has not provided BYOK keys, and no server fallback keys are configured."
      );
    }
  }

  const modelId = MODEL_MAPPING[chosenProvider][taskType];

  // 4. Instantiate Vercel AI SDK provider instance
  let modelInstance: LanguageModelV1;

  switch (chosenProvider) {
    case "google": {
      const google = createGoogleGenerativeAI({ apiKey: chosenApiKey });
      modelInstance = google(modelId);
      break;
    }
    case "openai": {
      const openai = createOpenAI({ apiKey: chosenApiKey });
      modelInstance = openai(modelId);
      break;
    }
    case "anthropic": {
      const anthropic = createAnthropic({ apiKey: chosenApiKey });
      modelInstance = anthropic(modelId);
      break;
    }
  }

  return {
    model: modelInstance,
    provider: chosenProvider,
    modelId,
    isBYOK,
  };
}

/**
 * Resolves a 1536-dimensional embedding model compatible with pgvector vector(1536).
 * Supports both OpenAI (`text-embedding-3-small`, 1536d) and Google Gemini
 * (`gemini-embedding-001` with `outputDimensionality: 1536`).
 * Returns null if neither provider key is configured so callers cleanly fall back to keyword search.
 */
export async function getEmbeddingModel(
  userId: string
): Promise<ResolvedEmbeddingModel | null> {
  const byokKeys: Partial<Record<"openai" | "google", string>> = {};

  try {
    const supabase = createAdminClient();
    const { data: userKeys } = await supabase
      .from("user_ai_keys")
      .select("provider, encrypted_api_key")
      .eq("user_id", userId)
      .in("provider", ["openai", "google"])
      .eq("is_active", true);

    for (const row of userKeys || []) {
      if (row.encrypted_api_key && (row.provider === "openai" || row.provider === "google")) {
        try {
          byokKeys[row.provider] = decryptSecret(row.encrypted_api_key, `user_ai_keys:${userId}`);
        } catch (err) {
          console.warn(`[AIGateway] Failed decrypting ${row.provider} embedding key:`, err);
        }
      }
    }
  } catch (err) {
    console.warn(`[AIGateway] Unable to resolve BYOK embedding keys:`, err);
  }

  // 1. OpenAI BYOK (native 1536d)
  if (byokKeys.openai) {
    const openai = createOpenAI({ apiKey: byokKeys.openai });
    const modelId = MODEL_MAPPING.openai.embedding;
    return {
      model: openai.embedding(modelId),
      provider: "openai",
      modelId,
      dimensions: 1536,
      isBYOK: true,
    };
  }

  // 2. Google Gemini BYOK (gemini-embedding-001 @ 1536d)
  if (byokKeys.google) {
    const google = createGoogleGenerativeAI({ apiKey: byokKeys.google });
    const modelId = MODEL_MAPPING.google.embedding;
    return {
      model: google.textEmbeddingModel(modelId, { outputDimensionality: 1536 }),
      provider: "google",
      modelId,
      dimensions: 1536,
      isBYOK: true,
    };
  }

  // 3. Server OpenAI fallback
  if (process.env.OPENAI_API_KEY) {
    const openai = createOpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const modelId = MODEL_MAPPING.openai.embedding;
    return {
      model: openai.embedding(modelId),
      provider: "openai",
      modelId,
      dimensions: 1536,
      isBYOK: false,
    };
  }

  // 4. Server Google Gemini fallback
  if (process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
    const google = createGoogleGenerativeAI({ apiKey: process.env.GOOGLE_GENERATIVE_AI_API_KEY });
    const modelId = MODEL_MAPPING.google.embedding;
    return {
      model: google.textEmbeddingModel(modelId, { outputDimensionality: 1536 }),
      provider: "google",
      modelId,
      dimensions: 1536,
      isBYOK: false,
    };
  }

  return null;
}

/**
 * Logs token usage metrics into Supabase for cost tracking and auditing.
 */
export async function logTokenUsage({
  userId,
  provider,
  model,
  promptTokens,
  completionTokens,
  taskType,
}: LogTokenUsageParams): Promise<void> {
  try {
    const supabase = createAdminClient();
    const { error } = await supabase.from("ai_token_logs").insert({
      user_id: userId,
      provider,
      model,
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      task_type: taskType,
    });

    if (error) {
      console.error("[AIGateway] Failed to log AI token usage:", error.message);
    }
  } catch (err) {
    console.error("[AIGateway] Unexpected error logging tokens:", err);
  }
}

