export const AUTH_FEATURE_META = {
  name: "auth",
  version: "1.1.0",
  title: "Xác thực & Quản trị phiên người dùng, Google OAuth và Khóa bảo mật 2 lớp",
} as const;

export * from "./schemas";
export * from "./actions";
export * from "./store/use-auth-store";
export { useAuthUser } from "./hooks/use-auth-user";
export * from "./hooks/use-security-lock";
export * from "./components/auth-form";
export * from "./components/auth-card-layout";
export * from "./components/security-lock-guard";
export * from "./components/pin-setup-dialog";
