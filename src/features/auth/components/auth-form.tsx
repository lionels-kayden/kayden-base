"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { createClient } from "@/lib/supabase/client";
import {
  loginSchema,
  registerSchema,
  LoginFormData,
  RegisterFormData,
} from "../schemas";
import { loginWithEmailAction, registerWithEmailAction } from "../actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { Loader2, ArrowRight, Eye, EyeOff } from "lucide-react";

interface AuthFormProps {
  defaultMode?: "login" | "register";
}

function sanitizeRedirectTarget(raw: string | null): string {
  if (!raw) return "/dashboard";
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return "/dashboard";
  }
  return trimmed;
}

function getPasswordStrength(password: string): {
  level: 1 | 2 | 3 | 4;
  label: string;
  barClass: string;
  textClass: string;
} {
  let checks = 0;
  if (password.length >= 10) checks++;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) checks++;
  if (/\d/.test(password)) checks++;
  if (/[^A-Za-z0-9]/.test(password)) checks++;

  if (checks === 4 && password.length >= 12) {
    return {
      level: 4,
      label: "Mạnh",
      barClass: "bg-emerald-500",
      textClass: "text-emerald-600 dark:text-emerald-400",
    };
  }
  if (checks >= 3) {
    return {
      level: 3,
      label: "Khá",
      barClass: "bg-primary",
      textClass: "text-primary",
    };
  }
  if (checks === 2 || password.length >= 10) {
    return {
      level: 2,
      label: "Trung bình",
      barClass: "bg-amber-500",
      textClass: "text-amber-600 dark:text-amber-400",
    };
  }
  return {
    level: 1,
    label: "Yếu",
    barClass: "bg-destructive",
    textClass: "text-destructive",
  };
}

const AUTH_ERROR_MESSAGES: Record<string, string> = {
  OAuthCallbackFailed: "Đăng nhập Google thất bại hoặc đã bị hủy. Vui lòng thử lại.",
  ConfigurationError: "Hệ thống chưa được cấu hình thông số Supabase hợp lệ.",
  MissingAuthCode: "Thiếu mã xác thực từ nhà cung cấp đăng nhập.",
};

export function AuthForm({ defaultMode = "login" }: AuthFormProps) {
  const isGoogleOAuthEnabled = process.env.NEXT_PUBLIC_ENABLE_GOOGLE_OAUTH !== "false";
  const isSignupAllowed = process.env.NEXT_PUBLIC_ALLOW_SIGNUP !== "false";

  const [mode, setMode] = useState<"login" | "register">(
    isSignupAllowed ? defaultMode : "login"
  );
  const [isLoading, setIsLoading] = useState(false);
  const [isOAuthLoading, setIsOAuthLoading] = useState(false);

  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [showRegConfirm, setShowRegConfirm] = useState(false);

  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectTarget = sanitizeRedirectTarget(searchParams.get("redirect"));
  const authCallbackError = searchParams.get("error");

  useEffect(() => {
    if (authCallbackError) {
      toast.error(
        AUTH_ERROR_MESSAGES[authCallbackError] || `Lỗi xác thực: ${authCallbackError}`
      );
    }
  }, [authCallbackError]);

  const loginForm = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  const registerForm = useForm<RegisterFormData>({
    resolver: zodResolver(registerSchema),
    defaultValues: { fullName: "", email: "", password: "", confirmPassword: "" },
  });

  const regPassword =
    useWatch({ control: registerForm.control, name: "password" }) || "";
  const passwordStrength = regPassword ? getPasswordStrength(regPassword) : null;

  const onLoginSubmit = async (data: LoginFormData) => {
    setIsLoading(true);
    try {
      const res = await loginWithEmailAction(data);
      if (res.success) {
        toast.success("Đăng nhập thành công! Đang chuyển hướng...");
        router.push(redirectTarget);
        router.refresh();
      } else {
        toast.error(res.error || "Đăng nhập thất bại.");
      }
    } catch {
      toast.error("Đã xảy ra lỗi kết nối khi đăng nhập.");
    } finally {
      setIsLoading(false);
    }
  };

  const onRegisterSubmit = async (data: RegisterFormData) => {
    setIsLoading(true);
    try {
      const res = await registerWithEmailAction(data);
      if (res.success) {
        if ("needsEmailConfirmation" in res && res.needsEmailConfirmation) {
          toast.success(
            "Đăng ký thành công! Vui lòng kiểm tra hộp thư email để xác nhận tài khoản trước khi đăng nhập."
          );
          setMode("login");
        } else {
          toast.success("Đăng ký thành công! Chào mừng bạn đến với Kayden Base.");
          router.push(redirectTarget);
          router.refresh();
        }
      } else {
        toast.error(res.error || "Đăng ký thất bại.");
      }
    } catch {
      toast.error("Đã xảy ra lỗi kết nối khi đăng ký.");
    } finally {
      setIsLoading(false);
    }
  };

  /**
   * Google OAuth "All-in-One":
   * Requests scopes for OpenID, Email, Profile, Google Drive (.file), and Google Calendar (.events).
   * Forces access_type=offline and prompt=consent to ensure provider_refresh_token is issued.
   */
  const handleGoogleOAuth = async () => {
    setIsOAuthLoading(true);
    try {
      const supabase = createClient();
      const origin = window.location.origin;

      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          scopes:
            "openid email profile https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/calendar.events",
          queryParams: {
            access_type: "offline",
            prompt: "consent",
          },
          redirectTo: `${origin}/api/auth/callback?next=${encodeURIComponent(redirectTarget)}`,
        },
      });

      if (error) {
        toast.error(`Đăng nhập Google thất bại: ${error.message}`);
        setIsOAuthLoading(false);
      }
    } catch {
      toast.error("Không thể kết nối đến Google OAuth.");
      setIsOAuthLoading(false);
    }
  };

  return (
    <div className="w-full space-y-5">
      {/* Mode Switcher Tabs */}
      {isSignupAllowed && (
        <div className="grid grid-cols-2 rounded-xl bg-muted p-1 border border-border">
          <button
            type="button"
            onClick={() => setMode("login")}
            className={`py-2 text-xs font-semibold rounded-lg transition-all ${
              mode === "login"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Đăng nhập
          </button>
          <button
            type="button"
            onClick={() => setMode("register")}
            className={`py-2 text-xs font-semibold rounded-lg transition-all ${
              mode === "register"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Đăng ký tài khoản
          </button>
        </div>
      )}

      {/* Google OAuth "All-in-One" Trigger Button */}
      {isGoogleOAuthEnabled && (
        <>
          <Button
            type="button"
            variant="outline"
            className="w-full justify-center h-auto min-h-11 py-2.5 bg-background text-foreground text-xs font-medium gap-2.5 whitespace-normal text-center leading-snug"
            disabled={isOAuthLoading || isLoading}
            onClick={handleGoogleOAuth}
          >
            {isOAuthLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                />
              </svg>
            )}
            <span>Tiếp tục với Google (Tự động cấp quyền Drive & Calendar)</span>
          </Button>

          {/* Divider */}
          <div className="relative">
            <div className="absolute inset-0 flex items-center">
              <span className="w-full border-t border-border" />
            </div>
            <div className="relative flex justify-center text-[11px] uppercase">
              <span className="bg-card px-2 text-muted-foreground">hoặc dùng Email</span>
            </div>
          </div>
        </>
      )}

      {/* Forms */}
      {mode === "login" || !isSignupAllowed ? (
        <form onSubmit={loginForm.handleSubmit(onLoginSubmit)} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="login-email" className="text-xs text-foreground/90">
              Email
            </Label>
            <Input
              id="login-email"
              type="email"
              placeholder="tenban@example.com"
              className="bg-background"
              {...loginForm.register("email")}
            />
            {loginForm.formState.errors.email && (
              <p className="text-[11px] text-destructive">
                {loginForm.formState.errors.email.message}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="login-password" className="text-xs text-foreground/90">
                Mật khẩu
              </Label>
              <Link
                href="/forgot-password"
                className="text-[11px] text-primary hover:underline"
              >
                Quên mật khẩu?
              </Link>
            </div>
            <div className="relative">
              <Input
                id="login-password"
                type={showLoginPassword ? "text" : "password"}
                placeholder="••••••••"
                className="pr-10 bg-background"
                {...loginForm.register("password")}
              />
              <button
                type="button"
                onClick={() => setShowLoginPassword((v) => !v)}
                aria-label={showLoginPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground transition-colors"
              >
                {showLoginPassword ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
            {loginForm.formState.errors.password && (
              <p className="text-[11px] text-destructive">
                {loginForm.formState.errors.password.message}
              </p>
            )}
          </div>

          <Button
            type="submit"
            className="w-full justify-center h-11 text-xs font-semibold"
            disabled={isLoading}
          >
            {isLoading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Đang xác thực...
              </>
            ) : (
              <>
                <span>Đăng nhập</span>
                <ArrowRight className="ml-2 h-4 w-4" />
              </>
            )}
          </Button>
        </form>
      ) : (
        <form onSubmit={registerForm.handleSubmit(onRegisterSubmit)} className="space-y-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="reg-name" className="text-xs text-foreground/90">
              Họ và tên
            </Label>
            <Input
              id="reg-name"
              placeholder="Nguyễn Văn A"
              className="bg-background"
              {...registerForm.register("fullName")}
            />
            {registerForm.formState.errors.fullName && (
              <p className="text-[11px] text-destructive">
                {registerForm.formState.errors.fullName.message}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="reg-email" className="text-xs text-foreground/90">
              Email
            </Label>
            <Input
              id="reg-email"
              type="email"
              placeholder="tenban@example.com"
              className="bg-background"
              {...registerForm.register("email")}
            />
            {registerForm.formState.errors.email && (
              <p className="text-[11px] text-destructive">
                {registerForm.formState.errors.email.message}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="reg-password" className="text-xs text-foreground/90">
                Mật khẩu (tối thiểu 10 ký tự)
              </Label>
              {passwordStrength && (
                <span className={`text-[11px] font-medium ${passwordStrength.textClass}`}>
                  {passwordStrength.label}
                </span>
              )}
            </div>
            <div className="relative">
              <Input
                id="reg-password"
                type={showRegPassword ? "text" : "password"}
                placeholder="••••••••••"
                className="pr-10 bg-background"
                {...registerForm.register("password")}
              />
              <button
                type="button"
                onClick={() => setShowRegPassword((v) => !v)}
                aria-label={showRegPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground transition-colors"
              >
                {showRegPassword ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
            {passwordStrength && (
              <div className="grid grid-cols-4 gap-1 pt-0.5" aria-hidden="true">
                {[1, 2, 3, 4].map((seg) => (
                  <span
                    key={seg}
                    className={`h-1 rounded-full transition-colors ${
                      seg <= passwordStrength.level ? passwordStrength.barClass : "bg-muted"
                    }`}
                  />
                ))}
              </div>
            )}
            {registerForm.formState.errors.password && (
              <p className="text-[11px] text-destructive">
                {registerForm.formState.errors.password.message}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="reg-confirm" className="text-xs text-foreground/90">
              Xác nhận lại mật khẩu
            </Label>
            <div className="relative">
              <Input
                id="reg-confirm"
                type={showRegConfirm ? "text" : "password"}
                placeholder="••••••••••"
                className="pr-10 bg-background"
                {...registerForm.register("confirmPassword")}
              />
              <button
                type="button"
                onClick={() => setShowRegConfirm((v) => !v)}
                aria-label={showRegConfirm ? "Ẩn mật khẩu xác nhận" : "Hiện mật khẩu xác nhận"}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground transition-colors"
              >
                {showRegConfirm ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
            {registerForm.formState.errors.confirmPassword && (
              <p className="text-[11px] text-destructive">
                {registerForm.formState.errors.confirmPassword.message}
              </p>
            )}
          </div>

          <Button
            type="submit"
            className="w-full justify-center h-11 text-xs font-semibold mt-2"
            disabled={isLoading}
          >
            {isLoading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Đang khởi tạo tài khoản...
              </>
            ) : (
              <>
                <span>Đăng ký ngay</span>
                <ArrowRight className="ml-2 h-4 w-4" />
              </>
            )}
          </Button>
        </form>
      )}
    </div>
  );
}
