import "server-only";
import crypto from "crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH_BYTES = 12; // 96 bits recommended for AES-GCM
const AUTH_TAG_LENGTH_BYTES = 16; // 128 bits standard auth tag
const V2_PREFIX = "v2";

function getMasterKey(): Buffer {
  const masterKeyHex = process.env.ENCRYPTION_MASTER_KEY;

  if (!masterKeyHex) {
    throw new Error(
      "[CryptoService] Missing ENCRYPTION_MASTER_KEY environment variable. Cannot encrypt/decrypt secrets."
    );
  }

  const cleanedKey = masterKeyHex.trim();
  if (cleanedKey.length !== 64) {
    throw new Error(
      `[CryptoService] Invalid ENCRYPTION_MASTER_KEY length: expected 64 hex characters (32 bytes), received ${cleanedKey.length}`
    );
  }

  const keyBuffer = Buffer.from(cleanedKey, "hex");
  if (keyBuffer.length !== 32) {
    throw new Error(
      `[CryptoService] Invalid ENCRYPTION_MASTER_KEY byte length: expected 32 bytes, received ${keyBuffer.length}`
    );
  }

  return keyBuffer;
}

function deriveScopedKey(masterKey: Buffer, aad?: string): Buffer {
  const salt = Buffer.from(aad && aad.length > 0 ? aad : "default", "utf8");
  const info = Buffer.from("workspace-os-v2", "utf8");
  const derived = crypto.hkdfSync("sha256", masterKey, salt, info, 32);
  return Buffer.from(derived);
}

/**
 * Returns a server-side pepper for strengthening low-entropy PIN hashes.
 */
export function getPinPepper(): Buffer {
  const masterKeyHex = process.env.ENCRYPTION_MASTER_KEY?.trim();
  if (masterKeyHex && masterKeyHex.length === 64 && /^[0-9a-fA-F]+$/.test(masterKeyHex)) {
    return Buffer.from(
      crypto.hkdfSync(
        "sha256",
        Buffer.from(masterKeyHex, "hex"),
        Buffer.from("pin-pepper-v2", "utf8"),
        Buffer.from("workspace-os-pin", "utf8"),
        32
      )
    );
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error("[CryptoService] ENCRYPTION_MASTER_KEY is required for PIN peppering in production.");
  }

  const devFallback = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || "local-dev-pin-pepper";
  return crypto.createHash("sha256").update(`pin-pepper-dev:${devFallback}`).digest();
}

/**
 * Encrypts a plaintext string using AES-256-GCM.
 * When `aad` is provided (or for all v2 payloads), binds a scoped HKDF key + GCM AAD
 * (`v2:iv:authTag:cipherText`) to prevent cross-user / cross-row ciphertext swapping.
 */
export function encryptSecret(plainText: string, aad?: string): string {
  if (typeof plainText !== "string" || plainText.length === 0) {
    throw new Error("[CryptoService] Plaintext to encrypt must be a non-empty string");
  }

  const masterKey = getMasterKey();
  const iv = crypto.randomBytes(IV_LENGTH_BYTES);

  if (aad !== undefined) {
    const scopedKey = deriveScopedKey(masterKey, aad);
    const cipher = crypto.createCipheriv(ALGORITHM, scopedKey, iv, {
      authTagLength: AUTH_TAG_LENGTH_BYTES,
    });
    if (aad.length > 0) {
      cipher.setAAD(Buffer.from(aad, "utf8"));
    }
    const cipherTextBuffer = Buffer.concat([
      cipher.update(plainText, "utf8"),
      cipher.final(),
    ]);
    const authTag = cipher.getAuthTag();
    return `${V2_PREFIX}:${iv.toString("base64")}:${authTag.toString("base64")}:${cipherTextBuffer.toString("base64")}`;
  }

  const cipher = crypto.createCipheriv(ALGORITHM, masterKey, iv, {
    authTagLength: AUTH_TAG_LENGTH_BYTES,
  });

  const cipherTextBuffer = Buffer.concat([
    cipher.update(plainText, "utf8"),
    cipher.final(),
  ]);

  const authTag = cipher.getAuthTag();

  return `${iv.toString("base64")}:${authTag.toString("base64")}:${cipherTextBuffer.toString("base64")}`;
}

/**
 * Decrypts both v2 (`v2:iv:authTag:cipherText` with HKDF + AAD) and legacy v1 (`iv:authTag:cipherText`) payloads.
 */
export function decryptSecret(cipherPayload: string, aad?: string): string {
  if (typeof cipherPayload !== "string" || !cipherPayload.includes(":")) {
    throw new Error("[CryptoService] Invalid cipher payload format");
  }

  const parts = cipherPayload.split(":");
  const masterKey = getMasterKey();

  if (parts.length === 4 && parts[0] === V2_PREFIX) {
    const [, ivBase64, authTagBase64, cipherTextBase64] = parts;
    if (!ivBase64 || !authTagBase64 || !cipherTextBase64) {
      throw new Error("[CryptoService] Missing v2 payload components");
    }

    const iv = Buffer.from(ivBase64, "base64");
    const authTag = Buffer.from(authTagBase64, "base64");
    const cipherTextBuffer = Buffer.from(cipherTextBase64, "base64");

    if (iv.length !== IV_LENGTH_BYTES || authTag.length !== AUTH_TAG_LENGTH_BYTES) {
      throw new Error("[CryptoService] Invalid v2 IV or AuthTag length");
    }

    const scopedKey = deriveScopedKey(masterKey, aad);
    const decipher = crypto.createDecipheriv(ALGORITHM, scopedKey, iv, {
      authTagLength: AUTH_TAG_LENGTH_BYTES,
    });
    if (aad && aad.length > 0) {
      decipher.setAAD(Buffer.from(aad, "utf8"));
    }
    decipher.setAuthTag(authTag);

    try {
      return Buffer.concat([
        decipher.update(cipherTextBuffer),
        decipher.final(),
      ]).toString("utf8");
    } catch (error) {
      throw new Error(
        `[CryptoService] v2 decryption failed (${
          error instanceof Error ? error.message : "Unknown error"
        })`
      );
    }
  }

  if (parts.length !== 3) {
    throw new Error(
      `[CryptoService] Malformed cipher payload: expected 3 or 4 delimited parts, received ${parts.length}`
    );
  }

  const [ivBase64, authTagBase64, cipherTextBase64] = parts;

  if (!ivBase64 || !authTagBase64 || !cipherTextBase64) {
    throw new Error("[CryptoService] Missing one or more payload components (iv, authTag, or cipherText)");
  }

  const iv = Buffer.from(ivBase64, "base64");
  const authTag = Buffer.from(authTagBase64, "base64");
  const cipherTextBuffer = Buffer.from(cipherTextBase64, "base64");

  if (iv.length !== IV_LENGTH_BYTES) {
    throw new Error(`[CryptoService] Invalid IV byte length: expected ${IV_LENGTH_BYTES}, got ${iv.length}`);
  }

  if (authTag.length !== AUTH_TAG_LENGTH_BYTES) {
    throw new Error(
      `[CryptoService] Invalid AuthTag byte length: expected ${AUTH_TAG_LENGTH_BYTES}, got ${authTag.length}`
    );
  }

  const decipher = crypto.createDecipheriv(ALGORITHM, masterKey, iv, {
    authTagLength: AUTH_TAG_LENGTH_BYTES,
  });
  decipher.setAuthTag(authTag);

  try {
    return Buffer.concat([
      decipher.update(cipherTextBuffer),
      decipher.final(),
    ]).toString("utf8");
  } catch (error) {
    throw new Error(
      `[CryptoService] Decryption failed: authentication tag verification error or tampered ciphertext (${
        error instanceof Error ? error.message : "Unknown error"
      })`
    );
  }
}
