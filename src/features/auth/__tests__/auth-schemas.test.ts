import { describe, it, expect } from "vitest";
import { profileUpdateSchema, changePasswordSchema } from "../schemas";

describe("profileUpdateSchema", () => {
  const baseProfile = {
    fullName: "Nguyễn Văn A",
    defaultCurrency: "VND",
    timezone: "Asia/Ho_Chi_Minh",
  };

  it("accepts valid raster data URLs, HTTPS URLs, and null avatarUrl", () => {
    expect(
      profileUpdateSchema.safeParse({
        ...baseProfile,
        avatarUrl: "data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=",
      }).success
    ).toBe(true);

    expect(
      profileUpdateSchema.safeParse({
        ...baseProfile,
        avatarUrl: "https://lh3.googleusercontent.com/a/example-avatar",
      }).success
    ).toBe(true);

    expect(
      profileUpdateSchema.safeParse({
        ...baseProfile,
        avatarUrl: null,
      }).success
    ).toBe(true);
  });

  it("rejects SVG payloads, non-HTTPS URLs, and oversized avatar strings", () => {
    expect(
      profileUpdateSchema.safeParse({
        ...baseProfile,
        avatarUrl: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
      }).success
    ).toBe(false);

    expect(
      profileUpdateSchema.safeParse({
        ...baseProfile,
        avatarUrl: "javascript:alert(1)",
      }).success
    ).toBe(false);

    expect(
      profileUpdateSchema.safeParse({
        ...baseProfile,
        avatarUrl: "http://example.com/avatar.png",
      }).success
    ).toBe(false);

    expect(
      profileUpdateSchema.safeParse({
        ...baseProfile,
        avatarUrl: `data:image/webp;base64,${"A".repeat(160_000)}`,
      }).success
    ).toBe(false);
  });
});

describe("changePasswordSchema", () => {
  it("accepts a valid strong password change", () => {
    const res = changePasswordSchema.safeParse({
      currentPassword: "old-password-123",
      newPassword: "new-strong-password-456",
      confirmNewPassword: "new-strong-password-456",
    });
    expect(res.success).toBe(true);
  });

  it("rejects short passwords, mismatched confirmations, and reusing current password", () => {
    expect(
      changePasswordSchema.safeParse({
        currentPassword: "old-password-123",
        newPassword: "short",
        confirmNewPassword: "short",
      }).success
    ).toBe(false);

    expect(
      changePasswordSchema.safeParse({
        currentPassword: "old-password-123",
        newPassword: "new-strong-password-456",
        confirmNewPassword: "different-password-789",
      }).success
    ).toBe(false);

    expect(
      changePasswordSchema.safeParse({
        currentPassword: "same-password-123",
        newPassword: "same-password-123",
        confirmNewPassword: "same-password-123",
      }).success
    ).toBe(false);
  });
});
