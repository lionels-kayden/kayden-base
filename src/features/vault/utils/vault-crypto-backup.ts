import { DecryptedVaultSecret, VaultCategory, VaultItem } from "@/types/database.types";
import { SaveVaultItemInput } from "../schemas";
import { parseCsvMatrix } from "@/features/finance/utils/import-csv";

export interface VaultBackupPlainEntry {
  title: string;
  category: VaultCategory;
  username_or_identifier: string | null;
  website_url: string | null;
  is_favorite: boolean;
  secret: DecryptedVaultSecret;
}

export interface EncryptedVaultBackupEnvelope {
  format: "workspace-os-vault-e2e";
  version: 1;
  exportedAt: string;
  itemCount: number;
  kdf: "PBKDF2-SHA256";
  iterations: 250000;
  cipher: "AES-256-GCM";
  saltBase64: string;
  ivBase64: string;
  ciphertextBase64: string;
}

function getWebCrypto(): Crypto {
  if (typeof globalThis !== "undefined" && globalThis.crypto?.subtle) {
    return globalThis.crypto;
  }
  throw new Error("Web Crypto API không khả dụng trên môi trường này.");
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  if (typeof Buffer !== "undefined") {
    const buf = Buffer.from(b64, "base64");
    const ab = new ArrayBuffer(buf.length);
    const out = new Uint8Array(ab);
    out.set(buf);
    return out;
  }
  const binary = atob(b64);
  const ab = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(ab);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveBackupAesKey(
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number
): Promise<CryptoKey> {
  const cryptoApi = getWebCrypto();
  const encoder = new TextEncoder();
  const baseKey = await cryptoApi.subtle.importKey(
    "raw",
    encoder.encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return cryptoApi.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt,
      iterations,
      hash: "SHA-256",
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

export async function encryptVaultBackupE2E(
  entries: VaultBackupPlainEntry[],
  passphrase: string
): Promise<EncryptedVaultBackupEnvelope> {
  if (!passphrase || passphrase.length < 8) {
    throw new Error("Mật khẩu sao lưu phải có ít nhất 8 ký tự.");
  }

  const cryptoApi = getWebCrypto();
  const saltBuf = new ArrayBuffer(16);
  const salt = new Uint8Array(saltBuf);
  cryptoApi.getRandomValues(salt);

  const ivBuf = new ArrayBuffer(12);
  const iv = new Uint8Array(ivBuf);
  cryptoApi.getRandomValues(iv);

  const key = await deriveBackupAesKey(passphrase, salt, 250000);
  const plaintextBytes = new TextEncoder().encode(JSON.stringify({ entries }));
  const cipherBuffer = await cryptoApi.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    plaintextBytes
  );

  return {
    format: "workspace-os-vault-e2e",
    version: 1,
    exportedAt: new Date().toISOString(),
    itemCount: entries.length,
    kdf: "PBKDF2-SHA256",
    iterations: 250000,
    cipher: "AES-256-GCM",
    saltBase64: bytesToBase64(salt),
    ivBase64: bytesToBase64(iv),
    ciphertextBase64: bytesToBase64(new Uint8Array(cipherBuffer)),
  };
}

export async function decryptVaultBackupE2E(
  rawJsonOrObj: string | EncryptedVaultBackupEnvelope,
  passphrase: string
): Promise<VaultBackupPlainEntry[]> {
  if (!passphrase) {
    throw new Error("Vui lòng nhập mật khẩu giải mã.");
  }

  const envelope: EncryptedVaultBackupEnvelope =
    typeof rawJsonOrObj === "string" ? JSON.parse(rawJsonOrObj) : rawJsonOrObj;

  if (
    !envelope ||
    envelope.format !== "workspace-os-vault-e2e" ||
    envelope.version !== 1 ||
    !envelope.saltBase64 ||
    !envelope.ivBase64 ||
    !envelope.ciphertextBase64
  ) {
    throw new Error("Tệp sao lưu Vault không đúng định dạng mã hóa E2E v1.");
  }

  const cryptoApi = getWebCrypto();
  const salt = base64ToBytes(envelope.saltBase64);
  const iv = base64ToBytes(envelope.ivBase64);
  const ciphertext = base64ToBytes(envelope.ciphertextBase64);
  const iterations = Number(envelope.iterations) || 250000;
  const key = await deriveBackupAesKey(passphrase, salt, iterations);

  try {
    const plainBuffer = await cryptoApi.subtle.decrypt(
      { name: "AES-GCM", iv },
      key,
      ciphertext
    );
    const decoded = JSON.parse(new TextDecoder().decode(plainBuffer)) as {
      entries?: VaultBackupPlainEntry[];
    };
    if (!Array.isArray(decoded.entries)) {
      throw new Error("Dữ liệu sao lưu không hợp lệ.");
    }
    return decoded.entries;
  } catch {
    throw new Error("Sai mật khẩu giải mã hoặc tệp sao lưu đã bị hỏng.");
  }
}

export function normalizeUrlForVault(rawUrl?: string | null): string {
  const trimmed = (rawUrl || "").trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) return "";
  if (trimmed.includes(".")) return `https://${trimmed}`;
  return "";
}

export function mapPlainBackupEntryToSaveInput(entry: VaultBackupPlainEntry): SaveVaultItemInput {
  const s = entry.secret || {};
  return {
    title: (entry.title || "Mục đã khôi phục").slice(0, 100),
    category: entry.category || "login",
    username_or_identifier: entry.username_or_identifier || null,
    website_url: normalizeUrlForVault(entry.website_url),
    secret_password: s.password || null,
    secret_pin: s.pin || null,
    secret_cvv: s.cvv || null,
    secret_card_number: s.cardNumber || null,
    secret_card_expiry: s.cardExpiry || null,
    secret_id_number: s.idNumber || null,
    secret_seed_phrase: s.seedPhrase || null,
    secret_private_key: s.privateKey || null,
    secret_note: s.secretNote || null,
    custom_fields: s.customFields || undefined,
    is_favorite: Boolean(entry.is_favorite),
    project_id: null,
  };
}

export function buildVaultDuplicateKey(params: {
  title?: string | null;
  username_or_identifier?: string | null;
  website_url?: string | null;
}): string {
  const title = (params.title || "").trim().toLowerCase();
  const user = (params.username_or_identifier || "").trim().toLowerCase();
  let host = "";
  try {
    const normUrl = normalizeUrlForVault(params.website_url);
    if (normUrl) host = new URL(normUrl).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    host = "";
  }
  return `${title}|${user}|${host}`;
}

export interface ImportedPasswordCsvItem {
  input: SaveVaultItemInput;
  duplicateKey: string;
  isDuplicate: boolean;
  sourceFormat: "chrome" | "bitwarden" | "generic";
}

/**
 * Parses CSV exports from Chrome / Edge (name,url,username,password,note)
 * and Bitwarden (folder,favorite,type,name,notes,fields,...,login_uri,login_username,login_password,login_totp).
 */
export function parsePasswordManagerCsv(
  rawCsv: string,
  existingItems: Pick<VaultItem, "title" | "username_or_identifier" | "website_url">[] = []
): ImportedPasswordCsvItem[] {
  const matrix = parseCsvMatrix(rawCsv);
  if (matrix.length < 2) return [];

  const headers = matrix[0].map((h) => h.trim().toLowerCase());
  const existingKeys = new Set(existingItems.map((it) => buildVaultDuplicateKey(it)));

  const isBitwarden =
    headers.includes("login_username") ||
    headers.includes("login_password") ||
    headers.includes("login_uri");
  const isChrome =
    headers.includes("name") &&
    headers.includes("username") &&
    headers.includes("password");

  const sourceFormat: "chrome" | "bitwarden" | "generic" = isBitwarden
    ? "bitwarden"
    : isChrome
      ? "chrome"
      : "generic";

  const colIdx = (...candidates: string[]): number => {
    for (const c of candidates) {
      const idx = headers.indexOf(c);
      if (idx >= 0) return idx;
    }
    return -1;
  };

  const nameIdx = colIdx("name", "title", "tieu de");
  const urlIdx = colIdx("login_uri", "url", "website", "uri");
  const userIdx = colIdx("login_username", "username", "email", "user", "login");
  const passIdx = colIdx("login_password", "password", "pass");
  const noteIdx = colIdx("notes", "note", "ghi chu");
  const totpIdx = colIdx("login_totp", "totp");
  const typeIdx = colIdx("type");
  const favIdx = colIdx("favorite");

  const items: ImportedPasswordCsvItem[] = [];

  for (const row of matrix.slice(1)) {
    const get = (i: number) => (i >= 0 && i < row.length ? row[i].trim() : "");
    const title = get(nameIdx) || get(urlIdx) || get(userIdx);
    if (!title) continue;

    const rawType = get(typeIdx).toLowerCase();
    const category: VaultCategory =
      rawType === "note" || (!get(passIdx) && !get(userIdx) && get(noteIdx))
        ? "secure_note"
        : "login";

    const username = get(userIdx) || null;
    const websiteUrl = normalizeUrlForVault(get(urlIdx));
    const password = get(passIdx) || null;
    const secretNote = get(noteIdx) || null;
    const totp = get(totpIdx);
    const isFav = get(favIdx) === "1" || get(favIdx).toLowerCase() === "true";

    const input: SaveVaultItemInput = {
      title: title.slice(0, 100),
      category,
      username_or_identifier: username,
      website_url: websiteUrl,
      secret_password: password,
      secret_note: secretNote,
      custom_fields: totp ? { "TOTP Secret": totp } : undefined,
      is_favorite: isFav,
      project_id: null,
    };

    const duplicateKey = buildVaultDuplicateKey(input);
    items.push({
      input,
      duplicateKey,
      isDuplicate: existingKeys.has(duplicateKey),
      sourceFormat,
    });
  }

  return items;
}
