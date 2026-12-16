import { describe, expect, it } from "vitest";
import {
  decryptVaultBackupE2E,
  encryptVaultBackupE2E,
  parsePasswordManagerCsv,
} from "./vault-crypto-backup";

describe("vault-crypto-backup (E2E & Chrome/Bitwarden CSV)", () => {
  it("encrypts and decrypts Vault entries end-to-end with PBKDF2 + AES-GCM", async () => {
    const envelope = await encryptVaultBackupE2E(
      [
        {
          title: "GitHub Enterprise",
          category: "login",
          username_or_identifier: "dev@workspace.vn",
          website_url: "https://github.com",
          is_favorite: true,
          secret: {
            password: "SuperSecret!Password#2026",
            customFields: { "Recovery Key": "ABCD-1234" },
          },
        },
      ],
      "MasterBackupPass#2026"
    );

    expect(envelope.format).toBe("workspace-os-vault-e2e");
    expect(envelope.cipher).toBe("AES-256-GCM");
    expect(envelope.ciphertextBase64).not.toContain("SuperSecret");

    const decrypted = await decryptVaultBackupE2E(envelope, "MasterBackupPass#2026");
    expect(decrypted).toHaveLength(1);
    expect(decrypted[0].title).toBe("GitHub Enterprise");
    expect(decrypted[0].secret.password).toBe("SuperSecret!Password#2026");
    expect(decrypted[0].secret.customFields?.["Recovery Key"]).toBe("ABCD-1234");

    await expect(decryptVaultBackupE2E(envelope, "WrongPassword123")).rejects.toThrow();
  });

  it("parses Chrome CSV and Bitwarden CSV with duplicate detection", () => {
    const chromeCsv = [
      "name,url,username,password,note",
      "Notion,https://www.notion.so,anh@workspace.vn,Pass123!,Workspace note",
      "Figma,https://figma.com,design@workspace.vn,Fig456!,",
    ].join("\n");

    const importedChrome = parsePasswordManagerCsv(chromeCsv, [
      {
        title: "Notion",
        username_or_identifier: "anh@workspace.vn",
        website_url: "https://notion.so/login",
      },
    ]);
    expect(importedChrome).toHaveLength(2);
    expect(importedChrome[0].sourceFormat).toBe("chrome");
    expect(importedChrome[0].isDuplicate).toBe(true);
    expect(importedChrome[1].isDuplicate).toBe(false);
    expect(importedChrome[1].input.secret_password).toBe("Fig456!");

    const bitwardenCsv = [
      "folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp",
      ",1,login,Vercel,Cloud deploy,,,https://vercel.com,admin@vercel,Vrc#999,JBSWY3DPEHPK3PXP",
    ].join("\n");
    const importedBw = parsePasswordManagerCsv(bitwardenCsv);
    expect(importedBw).toHaveLength(1);
    expect(importedBw[0].sourceFormat).toBe("bitwarden");
    expect(importedBw[0].input.is_favorite).toBe(true);
    expect(importedBw[0].input.custom_fields?.["TOTP Secret"]).toBe("JBSWY3DPEHPK3PXP");
  });
});
