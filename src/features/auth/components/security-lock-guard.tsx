"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { startAuthentication } from "@simplewebauthn/browser";
import { useAuthUser } from "../hooks/use-auth-user";
import { useSecurityLock } from "../hooks/use-security-lock";
import {
  verifySecurityPinAction,
  generateWebAuthnAuthOptionsAction,
  verifyWebAuthnAuthAction,
} from "../actions";
import { isLocalDemoMode } from "@/lib/demo-mode";
import { PinSetupDialog } from "./pin-setup-dialog";
import { Button } from "@/components/ui/button";
import {
  Lock,
  Fingerprint,
  Delete,
  ShieldAlert,
  Loader2,
  KeyRound,
} from "lucide-react";
import { toast } from "@/components/ui/sonner";

interface SecurityLockGuardProps {
  moduleName: "Tài chính" | "Két sắt bảo mật" | string;
  moduleKey?: "finance" | "vault";
  children: React.ReactNode;
}

export function SecurityLockGuard({
  moduleName,
  moduleKey,
  children,
}: SecurityLockGuardProps) {
  const { profile, loading: isUserLoading, refreshProfile } = useAuthUser();
  const { isUnlocked, unlock, checkAutoLock, hydrate, touchActivity } = useSecurityLock();

  useEffect(() => {
    hydrate(profile?.auto_lock_timeout_minutes || 15);
  }, [hydrate, profile?.auto_lock_timeout_minutes]);

  const [pinDigits, setPinDigits] = useState<string[]>([]);
  const pinDigitsRef = useRef<string[]>([]);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isShaking, setIsShaking] = useState(false);
  const [isSetupOpen, setIsSetupOpen] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const isUnlockingRef = useRef(false);

  const updatePinDigits = useCallback((next: string[]) => {
    pinDigitsRef.current = next;
    setPinDigits(next);
  }, []);

  useEffect(() => {
    if (!isUnlocked) {
      isUnlockingRef.current = false;
      updatePinDigits([]);
    }
  }, [isUnlocked, updatePinDigits]);

  const normalizedModule = moduleName.toLowerCase();
  const isFinanceModule =
    moduleKey === "finance" ||
    normalizedModule.includes("tài chính") ||
    normalizedModule.includes("finance");
  const isVaultModule =
    moduleKey === "vault" ||
    normalizedModule.includes("két sắt") ||
    normalizedModule.includes("vault");

  const isLockRequired = isFinanceModule
    ? profile?.lock_finance_module ?? true
    : isVaultModule
      ? profile?.lock_vault_module ?? true
      : true;

  const hasNoPin = Boolean(profile && !profile.security_pin_hash);

  // Auto-lock timer evaluation + user activity reset while unlocked
  useEffect(() => {
    if (!profile) return;
    const timeout = profile.auto_lock_timeout_minutes || 15;
    checkAutoLock(timeout);

    const interval = setInterval(() => {
      checkAutoLock(timeout);
    }, 30000);

    const handleActivity = () => {
      touchActivity();
    };

    if (isUnlocked) {
      window.addEventListener("pointerdown", handleActivity, { passive: true });
      window.addEventListener("keydown", handleActivity, { passive: true });
    }

    return () => {
      clearInterval(interval);
      window.removeEventListener("pointerdown", handleActivity);
      window.removeEventListener("keydown", handleActivity);
    };
  }, [profile, isUnlocked, checkAutoLock, touchActivity]);

  const handleVerifyPin = useCallback(
    async (pinToVerify: string) => {
      if (isUnlockingRef.current || isUnlocked || useSecurityLock.getState().isUnlocked) {
        return;
      }
      isUnlockingRef.current = true;
      setIsVerifying(true);
      setErrorMessage(null);

      try {
        // In Local Demo Mode, allow user-customized demo PIN stored in profile
        if (isLocalDemoMode() && profile?.security_pin_hash && profile.security_pin_hash !== "123456") {
          if (pinToVerify === profile.security_pin_hash) {
            updatePinDigits([]);
            const didTransition = unlock();
            if (didTransition) {
              toast.success("Mở khóa thành công!", { id: "security-unlock" });
            }
          } else {
            isUnlockingRef.current = false;
            setIsShaking(true);
            setErrorMessage("Mã PIN không đúng.");
            setTimeout(() => setIsShaking(false), 450);
            updatePinDigits([]);
          }
          return;
        }

        const res = await verifySecurityPinAction(pinToVerify);

        if (res.success) {
          updatePinDigits([]);
          const didTransition = unlock();
          if (didTransition) {
            toast.success("Mở khóa thành công!", { id: "security-unlock" });
          }
        } else {
          isUnlockingRef.current = false;
          setIsShaking(true);
          setErrorMessage(res.error || "Mã PIN không đúng.");
          setTimeout(() => setIsShaking(false), 450);
          updatePinDigits([]);
        }
      } catch {
        isUnlockingRef.current = false;
        setErrorMessage("Lỗi kết nối kiểm tra mã PIN.");
        updatePinDigits([]);
      } finally {
        setIsVerifying(false);
      }
    },
    [isUnlocked, unlock, updatePinDigits, profile?.security_pin_hash]
  );

  const appendDigitAndVerifyIfComplete = useCallback(
    (digit: string) => {
      if (isUnlockingRef.current || isVerifying || isUnlocked) return;
      const current = pinDigitsRef.current;
      if (current.length >= 6) return;

      setErrorMessage(null);
      const next = [...current, digit];
      updatePinDigits(next);

      if (next.length === 6) {
        handleVerifyPin(next.join(""));
      }
    },
    [isVerifying, isUnlocked, updatePinDigits, handleVerifyPin]
  );

  useEffect(() => {
    if (isUnlocked || !isLockRequired || isSetupOpen || hasNoPin) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (isUnlockingRef.current || isVerifying) return;

      const target = e.target as HTMLElement | null;
      if (
        target &&
        target.closest(
          "input, textarea, select, [contenteditable='true'], [role='dialog'], [role='alertdialog']"
        )
      ) {
        return;
      }

      if (/^[0-9]$/.test(e.key)) {
        appendDigitAndVerifyIfComplete(e.key);
      } else if (e.key === "Backspace") {
        updatePinDigits(pinDigitsRef.current.slice(0, -1));
      } else if (e.key === "Escape") {
        updatePinDigits([]);
        setErrorMessage(null);
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (pinDigitsRef.current.length === 6) {
          handleVerifyPin(pinDigitsRef.current.join(""));
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    isUnlocked,
    isLockRequired,
    isSetupOpen,
    hasNoPin,
    isVerifying,
    appendDigitAndVerifyIfComplete,
    updatePinDigits,
    handleVerifyPin,
  ]);

  const handleNumClick = (digit: string) => {
    appendDigitAndVerifyIfComplete(digit);
  };

  const handleDelete = () => {
    setErrorMessage(null);
    updatePinDigits(pinDigitsRef.current.slice(0, -1));
  };

  const handleClear = () => {
    setErrorMessage(null);
    updatePinDigits([]);
  };

  const handleBiometricUnlock = async () => {
    if (isUnlockingRef.current || isUnlocked || useSecurityLock.getState().isUnlocked) {
      return;
    }

    if (typeof window === "undefined" || !window.PublicKeyCredential) {
      toast.error("Thiết bị không hỗ trợ FaceID / TouchID.");
      return;
    }

    if (!profile?.biometric_enabled) {
      toast.info("Chưa có khóa sinh trắc học nào được đăng ký cho tài khoản này.");
      return;
    }

    isUnlockingRef.current = true;
    setIsVerifying(true);
    setErrorMessage(null);
    try {
      const optRes = await generateWebAuthnAuthOptionsAction();
      if (!optRes.success || !optRes.options) {
        throw new Error(optRes.error || "Không thể khởi tạo phiên xác thực sinh trắc học.");
      }

      const authResponse = await startAuthentication({
        optionsJSON: optRes.options,
      });

      const res = await verifyWebAuthnAuthAction(authResponse);
      if (res.success) {
        const didTransition = unlock();
        if (didTransition) {
          toast.success("Mở khóa sinh trắc học thành công!", { id: "security-unlock" });
        }
      } else {
        isUnlockingRef.current = false;
        toast.error(res.error || "Khóa sinh trắc học không hợp lệ.");
      }
    } catch (err: unknown) {
      isUnlockingRef.current = false;
      const msg = err instanceof Error ? err.message : "Xác thực sinh trắc học bị hủy.";
      toast.error(msg);
    } finally {
      setIsVerifying(false);
    }
  };

  if (isUserLoading) {
    return (
      <div className="flex h-96 items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!isLockRequired || isUnlocked) {
    return <>{children}</>;
  }

  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center p-4">
      <div
        className={`w-full max-w-sm rounded-2xl border border-border bg-card/90 p-6 sm:p-8 shadow-2xl backdrop-blur-xl transition-transform duration-150 ${
          isShaking ? "translate-x-1.5 border-rose-500/60" : ""
        }`}
      >
        <div className="flex flex-col items-center text-center">
          <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary shadow-inner">
            <Lock className="h-7 w-7" />
          </div>
          <h2 className="text-xl font-bold tracking-tight">Khóa Bảo Mật 2 Lớp</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Khu vực <span className="font-semibold text-primary">{moduleName}</span> được bảo vệ bằng mã PIN & Sinh trắc học.
          </p>
        </div>

        {!profile && !isLocalDemoMode() ? (
          <div className="mt-6 space-y-4 rounded-xl border border-rose-200 bg-rose-50/50 p-4 text-center dark:border-rose-900/50 dark:bg-rose-950/20">
            <ShieldAlert className="mx-auto h-8 w-8 text-rose-600 dark:text-rose-400" />
            <div className="text-xs text-rose-800 dark:text-rose-300">
              <p className="font-semibold">Không thể tải trạng thái bảo mật tài khoản</p>
              <p className="mt-1 text-muted-foreground">
                Vui lòng thử tải lại hồ sơ bảo mật trước khi truy cập dữ liệu nhạy cảm.
              </p>
            </div>
            <Button
              className="w-full justify-center text-xs"
              onClick={() => refreshProfile()}
            >
              Thử lại
            </Button>
          </div>
        ) : hasNoPin ? (
          <div className="mt-6 space-y-4 rounded-xl border border-amber-200 bg-amber-50/50 p-4 text-center dark:border-amber-900/50 dark:bg-amber-950/20">
            <ShieldAlert className="mx-auto h-8 w-8 text-amber-600 dark:text-amber-400" />
            <div className="text-xs text-amber-800 dark:text-amber-300">
              <p className="font-semibold">Bạn chưa thiết lập mã PIN bảo mật</p>
              <p className="mt-1 text-muted-foreground">
                Hãy tạo mã PIN 6 số để bảo vệ an toàn các thông tin tài chính và dữ liệu bí mật của bạn.
              </p>
            </div>

            <Button
              className="w-full justify-center text-xs"
              onClick={() => setIsSetupOpen(true)}
            >
              <KeyRound className="mr-2 h-4 w-4" />
              Thiết lập mã PIN 6 số ngay
            </Button>

            <Button
              variant="ghost"
              className="w-full justify-center text-xs text-muted-foreground"
              onClick={() => unlock()}
            >
              Tạm thời bỏ qua (Mở khóa một lần)
            </Button>
          </div>
        ) : (
          <div className="mt-6 flex flex-col items-center">
            <div className="flex items-center space-x-3 py-4">
              {[0, 1, 2, 3, 4, 5].map((index) => {
                const isFilled = index < pinDigits.length;
                return (
                  <div
                    key={index}
                    className={`h-4 w-4 rounded-full transition-all duration-200 ${
                      isFilled
                        ? "scale-110 bg-primary shadow-md shadow-primary/40"
                        : "border-2 border-muted-foreground/30 bg-muted/40"
                    }`}
                  />
                );
              })}
            </div>

            {errorMessage && (
              <p className="mt-1 text-xs font-semibold text-rose-600 dark:text-rose-400 text-center animate-in fade-in-0">
                {errorMessage}
              </p>
            )}

            <div className="mt-5 grid grid-cols-3 gap-3 w-full max-w-[280px]">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((digit) => (
                <button
                  key={digit}
                  type="button"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    handleNumClick(digit);
                  }}
                  disabled={isVerifying}
                  className="flex h-14 items-center justify-center rounded-2xl border border-border/80 bg-background text-lg font-semibold text-foreground shadow-sm transition-all hover:bg-accent active:scale-95 active:bg-primary active:text-primary-foreground"
                >
                  {digit}
                </button>
              ))}

              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  handleClear();
                }}
                disabled={isVerifying}
                className="flex h-14 items-center justify-center rounded-2xl text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground active:scale-95"
              >
                Xóa hết
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  handleNumClick("0");
                }}
                disabled={isVerifying}
                className="flex h-14 items-center justify-center rounded-2xl border border-border/80 bg-background text-lg font-semibold text-foreground shadow-sm transition-all hover:bg-accent active:scale-95 active:bg-primary active:text-primary-foreground"
              >
                0
              </button>

              <button
                type="button"
                aria-label="Xóa một số"
                onClick={(e) => {
                  e.currentTarget.blur();
                  handleDelete();
                }}
                disabled={isVerifying}
                className="flex h-14 items-center justify-center rounded-2xl text-muted-foreground hover:bg-accent hover:text-foreground active:scale-95"
              >
                <Delete className="h-5 w-5" />
              </button>
            </div>

            {profile?.biometric_enabled && (
              <Button
                variant="outline"
                className="mt-5 w-full justify-center space-x-2"
                onClick={handleBiometricUnlock}
                disabled={isVerifying}
              >
                <Fingerprint className="h-4 w-4 text-emerald-500" />
                <span>Mở khóa bằng FaceID / TouchID</span>
              </Button>
            )}

            <button
              type="button"
              className="mt-4 text-xs text-muted-foreground hover:text-primary transition-colors underline-offset-4 hover:underline"
              onClick={() => setIsSetupOpen(true)}
            >
              Đổi hoặc khôi phục mã PIN?
            </button>
          </div>
        )}
      </div>

      <PinSetupDialog
        isOpen={isSetupOpen}
        onOpenChange={setIsSetupOpen}
        hasExistingPin={!!profile?.security_pin_hash}
        allowBiometricSetup={false}
        onSuccess={() => {
          refreshProfile();
          unlock();
        }}
      />
    </div>
  );
}
