import { z } from "zod";
import { safeHttpUrlSchema, uuidSchema } from "@/lib/security/validators";
import type { DecryptedVaultSecret, VaultCategory } from "@/types/database.types";

export const vaultCategoryEnum = z.enum([
  "login",
  "bank_card",
  "identity_doc",
  "crypto_seed",
  "api_ssh_key",
  "secure_note",
  "contract_pdf",
]);

export const vaultSecretFieldEnum = z.enum([
  "password",
  "pin",
  "cvv",
  "cardNumber",
  "cardExpiry",
  "idNumber",
  "seedPhrase",
  "privateKey",
  "secretNote",
  "custom_fields",
]);

export type VaultSecretFieldKey = z.infer<typeof vaultSecretFieldEnum>;

export const VAULT_CATEGORY_SECRET_FIELDS: Record<VaultCategory, readonly VaultSecretFieldKey[]> = {
  login: ["password", "pin", "secretNote"],
  bank_card: ["cardNumber", "cardExpiry", "cvv", "pin", "secretNote"],
  identity_doc: ["idNumber", "secretNote"],
  crypto_seed: ["seedPhrase", "privateKey", "password", "pin", "secretNote"],
  api_ssh_key: ["privateKey", "password", "secretNote"],
  secure_note: ["secretNote"],
  contract_pdf: ["secretNote", "password"],
};

export const saveVaultItemSchema = z.object({
  title: z.string().min(1, "Tiêu đề mục bảo mật không được để trống").max(100),
  category: vaultCategoryEnum.default("login"),
  username_or_identifier: z.string().max(255).optional().nullable(),
  website_url: safeHttpUrlSchema.optional().nullable().or(z.literal("")),

  // Sensitive secret payload fields
  secret_password: z.string().max(4096).optional().nullable(),
  secret_pin: z.string().max(64).optional().nullable(),
  secret_cvv: z.string().max(16).optional().nullable(),
  secret_card_number: z.string().max(64).optional().nullable(),
  secret_card_expiry: z.string().max(32).optional().nullable(),
  secret_id_number: z.string().max(64).optional().nullable(),
  secret_seed_phrase: z.string().max(4096).optional().nullable(),
  secret_private_key: z.string().max(16384).optional().nullable(),
  secret_note: z.string().max(16384).optional().nullable(),
  clear_secret_fields: z.array(vaultSecretFieldEnum).optional(),
  custom_fields: z.record(z.string().max(4096)).optional(),

  // Google Drive & attached files
  drive_file_id: z.string().max(255).optional().nullable(),
  file_url: safeHttpUrlSchema.optional().nullable().or(z.literal("")),
  file_name: z.string().max(255).optional().nullable(),

  is_favorite: z.boolean().default(false),
  project_id: uuidSchema.optional().nullable().or(z.literal("")),
});

export const updateVaultItemSchema = saveVaultItemSchema.partial().extend({
  id: uuidSchema,
});

export type SaveVaultItemInput = z.infer<typeof saveVaultItemSchema>;
export type UpdateVaultItemInput = z.infer<typeof updateVaultItemSchema>;

/**
 * Merges incoming Vault secret updates with existing secrets while:
 * 1. Dropping any secret fields not belonging to the target category (prevents cross-category leaks)
 * 2. Explicitly removing any fields requested in `clearFields`
 */
export function mergeVaultSecretsForSave(
  category: VaultCategory,
  existingSecret: DecryptedVaultSecret,
  incoming: Pick<
    SaveVaultItemInput,
    | "secret_password"
    | "secret_pin"
    | "secret_cvv"
    | "secret_card_number"
    | "secret_card_expiry"
    | "secret_id_number"
    | "secret_seed_phrase"
    | "secret_private_key"
    | "secret_note"
    | "custom_fields"
  >,
  clearFields?: readonly VaultSecretFieldKey[]
): DecryptedVaultSecret {
  const allowed = new Set(VAULT_CATEGORY_SECRET_FIELDS[category] || []);
  const cleared = new Set(clearFields || []);

  const pick = (
    field: VaultSecretFieldKey,
    incomingVal: string | null | undefined,
    existingVal: string | undefined
  ): string | undefined => {
    if (!allowed.has(field) || cleared.has(field)) return undefined;
    return incomingVal && incomingVal.length > 0 ? incomingVal : existingVal;
  };

  const result: DecryptedVaultSecret = {};
  const password = pick("password", incoming.secret_password, existingSecret.password);
  const pin = pick("pin", incoming.secret_pin, existingSecret.pin);
  const cvv = pick("cvv", incoming.secret_cvv, existingSecret.cvv);
  const cardNumber = pick("cardNumber", incoming.secret_card_number, existingSecret.cardNumber);
  const cardExpiry = pick("cardExpiry", incoming.secret_card_expiry, existingSecret.cardExpiry);
  const idNumber = pick("idNumber", incoming.secret_id_number, existingSecret.idNumber);
  const seedPhrase = pick("seedPhrase", incoming.secret_seed_phrase, existingSecret.seedPhrase);
  const privateKey = pick("privateKey", incoming.secret_private_key, existingSecret.privateKey);
  const secretNote = pick("secretNote", incoming.secret_note, existingSecret.secretNote);

  if (password) result.password = password;
  if (pin) result.pin = pin;
  if (cvv) result.cvv = cvv;
  if (cardNumber) result.cardNumber = cardNumber;
  if (cardExpiry) result.cardExpiry = cardExpiry;
  if (idNumber) result.idNumber = idNumber;
  if (seedPhrase) result.seedPhrase = seedPhrase;
  if (privateKey) result.privateKey = privateKey;
  if (secretNote) result.secretNote = secretNote;

  const baseCustom = cleared.has("custom_fields")
    ? {}
    : existingSecret.customFields || {};
  const mergedCustom =
    incoming.custom_fields && Object.keys(incoming.custom_fields).length > 0
      ? { ...baseCustom, ...incoming.custom_fields }
      : baseCustom;
  if (Object.keys(mergedCustom).length > 0) {
    result.customFields = mergedCustom;
  }

  return result;
}

