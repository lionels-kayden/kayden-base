import { z } from "zod";
import { SUPPORTED_CURRENCIES } from "@/lib/currency/exchange-rate";

export const loginSchema = z.object({
  email: z.string().email("Địa chỉ email không hợp lệ"),
  password: z.string().min(6, "Mật khẩu phải có ít nhất 6 ký tự"),
});

export type LoginFormData = z.infer<typeof loginSchema>;

export const registerSchema = z
  .object({
    fullName: z.string().min(2, "Họ và tên phải có ít nhất 2 ký tự"),
    email: z.string().email("Địa chỉ email không hợp lệ"),
    password: z.string().min(10, "Mật khẩu phải có ít nhất 10 ký tự để đảm bảo an toàn"),
    confirmPassword: z.string().min(10, "Mật khẩu xác nhận không được để trống"),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Mật khẩu xác nhận không khớp",
    path: ["confirmPassword"],
  });

export type RegisterFormData = z.infer<typeof registerSchema>;

export const pinSetupSchema = z
  .object({
    currentPin: z.string().length(6, "Mã PIN hiện tại phải đúng 6 chữ số").regex(/^\d+$/, "Chỉ chứa chữ số").optional(),
    pin: z.string().length(6, "Mã PIN bảo mật phải đúng 6 chữ số").regex(/^\d+$/, "Chỉ chứa các chữ số 0-9"),
    confirmPin: z.string().length(6, "Xác nhận mã PIN phải đúng 6 chữ số"),
  })
  .refine((data) => data.pin === data.confirmPin, {
    message: "Mã PIN xác nhận không trùng khớp",
    path: ["confirmPin"],
  });

export type PinSetupFormData = z.infer<typeof pinSetupSchema>;

export const pinVerifySchema = z.object({
  pin: z.string().length(6, "Mã PIN phải đúng 6 chữ số").regex(/^\d+$/, "Mã PIN chỉ gồm số"),
});

export type PinVerifyFormData = z.infer<typeof pinVerifySchema>;

export const aiKeySetupSchema = z.object({
  provider: z.enum(["openai", "anthropic", "google"]),
  apiKey: z.string().min(10, "Khóa API không hợp lệ hoặc quá ngắn").trim(),
});

export type AIKeySetupFormData = z.infer<typeof aiKeySetupSchema>;

const SAFE_AVATAR_DATA_URL_REGEX =
  /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/i;

function isValidAvatarUrl(val: string | null | undefined): boolean {
  if (val === null || val === undefined || val === "") return true;
  if (SAFE_AVATAR_DATA_URL_REGEX.test(val)) return true;
  try {
    const parsed = new URL(val);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export const profileUpdateSchema = z.object({
  fullName: z.string().min(2, "Họ và tên phải có ít nhất 2 ký tự"),
  defaultCurrency: z.enum(SUPPORTED_CURRENCIES as unknown as [string, ...string[]]),
  timezone: z.string().min(1, "Vui lòng chọn múi giờ"),
  avatarUrl: z
    .string()
    .max(150_000, "Ảnh đại diện quá lớn (tối đa ~100KB sau nén)")
    .nullable()
    .optional()
    .refine(isValidAvatarUrl, "Ảnh đại diện phải là ảnh PNG/JPG/WebP hợp lệ hoặc liên kết HTTPS"),
});

export type ProfileUpdateFormData = z.infer<typeof profileUpdateSchema>;

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(6, "Vui lòng nhập mật khẩu hiện tại"),
    newPassword: z
      .string()
      .min(10, "Mật khẩu mới phải có ít nhất 10 ký tự để đảm bảo an toàn"),
    confirmNewPassword: z.string().min(10, "Vui lòng xác nhận mật khẩu mới"),
  })
  .refine((data) => data.newPassword === data.confirmNewPassword, {
    message: "Mật khẩu xác nhận không khớp",
    path: ["confirmNewPassword"],
  })
  .refine((data) => data.newPassword !== data.currentPassword, {
    message: "Mật khẩu mới phải khác mật khẩu hiện tại",
    path: ["newPassword"],
  });

export type ChangePasswordFormData = z.infer<typeof changePasswordSchema>;

export const securitySettingsSchema = z.object({
  lockFinanceModule: z.boolean(),
  lockVaultModule: z.boolean(),
  autoLockTimeoutMinutes: z.number().int().min(1).max(120),
  biometricEnabled: z.boolean(),
});

export type SecuritySettingsFormData = z.infer<typeof securitySettingsSchema>;

export const notificationSettingsSchema = z.object({
  morningBriefingEnabled: z.boolean(),
  morningBriefingTime: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, "Định dạng giờ phải là HH:mm (VD: 07:00)"),
  notificationChannels: z.array(z.enum(["in_app", "telegram", "email", "push"])),
  telegramChatId: z.string().optional().nullable(),
  unlinkTelegram: z.boolean().optional(),
});

export type NotificationSettingsFormData = z.infer<typeof notificationSettingsSchema>;

