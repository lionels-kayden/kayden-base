import { describe, expect, it } from "vitest";
import { mergeVaultSecretsForSave, saveVaultItemSchema } from "./schemas";

describe("mergeVaultSecretsForSave", () => {
  it("clears requested secret fields and custom_fields explicitly", () => {
    const merged = mergeVaultSecretsForSave(
      "login",
      {
        password: "OldPassword!123",
        pin: "1234",
        secretNote: "Old note",
        customFields: { "Backup Code": "9999" },
      },
      {
        secret_password: "",
        secret_pin: "5678",
        custom_fields: {},
      },
      ["password", "custom_fields"]
    );

    expect(merged.password).toBeUndefined();
    expect(merged.pin).toBe("5678");
    expect(merged.secretNote).toBe("Old note");
    expect(merged.customFields).toBeUndefined();
  });

  it("drops fields belonging to a previous category when switching category", () => {
    const merged = mergeVaultSecretsForSave(
      "secure_note",
      {
        password: "ShouldNotLeak",
        cvv: "888",
        cardNumber: "4111 1111 1111 1111",
        secretNote: "Top secret memo",
      },
      {}
    );

    expect(merged.password).toBeUndefined();
    expect(merged.cvv).toBeUndefined();
    expect(merged.cardNumber).toBeUndefined();
    expect(merged.secretNote).toBe("Top secret memo");
  });
});

describe("saveVaultItemSchema", () => {
  it("accepts valid http/https website URLs and rejects javascript: URIs", () => {
    const valid = saveVaultItemSchema.safeParse({
      title: "Gmail",
      category: "login",
      website_url: "https://mail.google.com",
    });
    expect(valid.success).toBe(true);

    const invalid = saveVaultItemSchema.safeParse({
      title: "Bad link",
      category: "login",
      website_url: "javascript:alert(1)",
    });
    expect(invalid.success).toBe(false);
  });
});
