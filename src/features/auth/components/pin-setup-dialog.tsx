"use client";

import { useState, useEffect } from "react";
import { startRegistration } from "@simplewebauthn/browser";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { KeyRound, Fingerprint, ShieldCheck, Loader2, ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import {
  setupSecurityPinAction,
  verifySecurityPinAction,
  resetSecurityPinWithPasswordAction,
  generateWebAuthnRegistrationOptionsAction,
  verifyWebAuthnRegistrationAction,
} from "../actions";
import { isLocalDemoMode } from "@/lib/demo-mode";
import { readDemoProfile, saveDemoProfilePatch } from "../hooks/use-auth-user";

interface PinSetupDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  hasExistingPin?: boolean;
  allowBiometricSetup?: boolean;
  initialIntent?: "pin" | "biometric";
  onSuccess?: () => void;
}

export function PinSetupDialog({
  isOpen,
  onOpenChange,
  hasExistingPin = false,
  allowBiometricSetup = true,
  initialIntent = "pin",
  onSuccess,
}: PinSetupDialogProps) {
  const canRegisterBiometric = !hasExistingPin || allowBiometricSetup;
  const [mode, setMode] = useState<"change" | "forgot">("change");
  const [currentPin, setCurrentPin] = useState("");
  const [accountPassword, setAccountPassword] = useState("");
  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isRegisteringBiometric, setIsRegisteringBiometric] = useState(false);

  // Reset form state whenever dialog closes or opens
  useEffect(() => {
    if (!isOpen) {
      setMode("change");
      setCurrentPin("");
      setAccountPassword("");
      setPin("");
      setConfirmPin("");
    }
  }, [isOpen]);

  const handleSubmitPin = async (e: React.FormEvent) => {
    e.preventDefault();

    if (pin.length !== 6 || !/^\d{6}$/.test(pin)) {
      toast.error("Mã PIN mới phải gồm đúng 6 chữ số.");
      return;
    }

    if (pin !== confirmPin) {
      toast.error("Mã PIN xác nhận không trùng khớp.");
      return;
    }

    if (mode === "forgot" && hasExistingPin) {
      if (!isLocalDemoMode() && accountPassword.length < 6) {
        toast.error("Vui lòng nhập mật khẩu tài khoản để đặt lại mã PIN.");
        return;
      }

      setIsLoading(true);
      try {
        if (isLocalDemoMode()) {
          saveDemoProfilePatch({ security_pin_hash: pin });
          await resetSecurityPinWithPasswordAction("demo-reset", pin);
          toast.success("Đã đặt lại mã PIN thành công!");
          onOpenChange(false);
          onSuccess?.();
          return;
        }

        const res = await resetSecurityPinWithPasswordAction(accountPassword, pin);
        if (res.success) {
          toast.success("Đã xác minh mật khẩu và đặt lại mã PIN mới thành công!");
          onOpenChange(false);
          onSuccess?.();
        } else {
          toast.error(res.error || "Không thể đặt lại mã PIN.");
        }
      } catch {
        toast.error("Đã xảy ra lỗi kết nối khi đặt lại mã PIN.");
      } finally {
        setIsLoading(false);
      }
      return;
    }

    if (hasExistingPin && (!currentPin || currentPin.length !== 6)) {
      toast.error("Vui lòng nhập mã PIN hiện tại.");
      return;
    }

    setIsLoading(true);
    try {
      if (isLocalDemoMode()) {
        const currentStored = readDemoProfile().security_pin_hash || "123456";
        if (hasExistingPin && currentPin !== currentStored) {
          toast.error("Mã PIN hiện tại không chính xác.");
          return;
        }
        saveDemoProfilePatch({ security_pin_hash: pin });
        await setupSecurityPinAction(pin, hasExistingPin ? currentPin : undefined);
        toast.success(
          hasExistingPin
            ? "Đổi mã PIN bảo mật thành công!"
            : "Thiết lập mã PIN bảo mật 6 số thành công!"
        );
        onOpenChange(false);
        onSuccess?.();
        return;
      }

      const res = await setupSecurityPinAction(pin, hasExistingPin ? currentPin : undefined);
      if (res.success) {
        toast.success(
          hasExistingPin
            ? "Đổi mã PIN bảo mật thành công!"
            : "Thiết lập mã PIN bảo mật 6 số thành công!"
        );
        onOpenChange(false);
        onSuccess?.();
      } else {
        toast.error(res.error || "Không thể cập nhật mã PIN.");
      }
    } catch {
      toast.error("Đã xảy ra lỗi kết nối khi lưu mã PIN.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleRegisterBiometric = async () => {
    if (!canRegisterBiometric) {
      toast.error("Vui lòng mở khóa mã PIN hiện tại trước khi đăng ký sinh trắc học.");
      return;
    }

    if (typeof window === "undefined" || !window.PublicKeyCredential) {
      toast.error("Thiết bị hoặc trình duyệt của bạn không hỗ trợ WebAuthn / Sinh trắc học.");
      return;
    }

    setIsRegisteringBiometric(true);
    try {
      if (hasExistingPin && /^\d{6}$/.test(currentPin)) {
        if (isLocalDemoMode()) {
          const demoProfile = readDemoProfile();
          if (demoProfile?.security_pin_hash && currentPin !== demoProfile.security_pin_hash) {
            toast.error("Mã PIN hiện tại không chính xác.");
            return;
          }
        } else {
          const pinUnlockRes = await verifySecurityPinAction(currentPin);
          if (!pinUnlockRes.success) {
            toast.error(pinUnlockRes.error || "Mã PIN hiện tại không chính xác.");
            return;
          }
        }
      }

      const optRes = await generateWebAuthnRegistrationOptionsAction();
      if (!optRes.success || !optRes.options) {
        if (hasExistingPin && optRes.error?.includes("PIN")) {
          toast.error("Vui lòng nhập Mã PIN hiện tại (6 số) vào ô phía trên rồi bấm lại Đăng ký sinh trắc học.");
        } else {
          toast.error(optRes.error || "Không thể khởi tạo phiên đăng ký sinh trắc học.");
        }
        return;
      }

      const registrationResponse = await startRegistration({
        optionsJSON: optRes.options,
      });

      const verifyRes = await verifyWebAuthnRegistrationAction(registrationResponse);
      if (verifyRes.success) {
        if (isLocalDemoMode()) {
          saveDemoProfilePatch({
            biometric_enabled: true,
            webauthn_credential_id: registrationResponse.id,
          });
        }
        toast.success("Đăng ký FaceID / TouchID / Windows Hello thành công!");
        onOpenChange(false);
        onSuccess?.();
      } else {
        toast.error(verifyRes.error || "Xác thực sinh trắc học thất bại.");
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Đăng ký sinh trắc học bị hủy hoặc lỗi.";
      toast.error(message);
    } finally {
      setIsRegisteringBiometric(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="flex items-center space-x-2 text-primary mb-1">
            <KeyRound className="h-5 w-5" />
            <DialogTitle>
              {initialIntent === "biometric"
                ? "Đăng ký sinh trắc học (Passkey)"
                : mode === "forgot" && hasExistingPin
                  ? "Khôi phục & Đặt lại mã PIN"
                  : hasExistingPin
                    ? "Đổi mã PIN bảo mật"
                    : "Thiết lập mã PIN bảo mật"}
            </DialogTitle>
          </div>
          <DialogDescription>
            {initialIntent === "biometric"
              ? hasExistingPin
                ? "Nhập mã PIN 6 số hiện tại để mở khóa bảo mật, sau đó kích hoạt FaceID / TouchID / Windows Hello."
                : "Bạn có thể đăng ký trực tiếp FaceID / TouchID / Windows Hello hoặc thiết lập thêm mã PIN 6 số dự phòng."
              : mode === "forgot" && hasExistingPin
                ? isLocalDemoMode()
                  ? "Đặt lại mã PIN mới cho chế độ Local Demo."
                  : "Nhập mật khẩu tài khoản đăng nhập để xác minh chủ sở hữu và tạo mã PIN 6 số mới."
                : "Mã PIN 6 số và khóa sinh trắc học dùng để bảo vệ các mục nhạy cảm (Tài chính & Két sắt bí mật)."}
          </DialogDescription>
        </DialogHeader>

        {initialIntent === "biometric" && canRegisterBiometric && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3.5 space-y-3">
            {hasExistingPin && (
              <div className="space-y-1.5">
                <Label htmlFor="bioCurrentPin" className="text-xs font-semibold">
                  Nhập mã PIN hiện tại để xác thực đăng ký Passkey
                </Label>
                <Input
                  id="bioCurrentPin"
                  type="password"
                  maxLength={6}
                  inputMode="numeric"
                  pattern="[0-9]*"
                  placeholder="••••••"
                  value={currentPin}
                  onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, ""))}
                />
              </div>
            )}
            <Button
              type="button"
              className="w-full justify-center bg-emerald-600 hover:bg-emerald-700 text-white"
              disabled={
                isRegisteringBiometric ||
                (hasExistingPin && currentPin.length !== 6)
              }
              onClick={handleRegisterBiometric}
            >
              {isRegisteringBiometric ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Đang chờ xác thực thiết bị...
                </>
              ) : (
                <>
                  <Fingerprint className="mr-2 h-4 w-4" />
                  {hasExistingPin
                    ? "Mở PIN & Đăng ký FaceID / TouchID"
                    : "Đăng ký FaceID / TouchID / Windows Hello"}
                </>
              )}
            </Button>
          </div>
        )}

        <form onSubmit={handleSubmitPin} className="space-y-4 py-2">
          {hasExistingPin && mode === "change" && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="currentPin">Mã PIN hiện tại</Label>
                <button
                  type="button"
                  onClick={() => setMode("forgot")}
                  className="text-xs text-primary hover:underline font-medium"
                >
                  Quên mã PIN?
                </button>
              </div>
              <Input
                id="currentPin"
                type="password"
                maxLength={6}
                inputMode="numeric"
                pattern="[0-9]*"
                placeholder="••••••"
                value={currentPin}
                onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, ""))}
                required
              />
            </div>
          )}

          {hasExistingPin && mode === "forgot" && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                {!isLocalDemoMode() ? (
                  <Label htmlFor="accountPassword">Mật khẩu tài khoản *</Label>
                ) : (
                  <span className="text-xs font-medium text-muted-foreground">Khôi phục PIN Demo</span>
                )}
                <button
                  type="button"
                  onClick={() => setMode("change")}
                  className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                >
                  <ArrowLeft className="h-3 w-3" />
                  <span>Nhập PIN cũ</span>
                </button>
              </div>
              {!isLocalDemoMode() && (
                <Input
                  id="accountPassword"
                  type="password"
                  placeholder="Nhập mật khẩu đăng nhập..."
                  value={accountPassword}
                  onChange={(e) => setAccountPassword(e.target.value)}
                  required
                />
              )}
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="newPin">Mã PIN mới (6 chữ số)</Label>
            <Input
              id="newPin"
              type="password"
              maxLength={6}
              inputMode="numeric"
              pattern="[0-9]*"
              placeholder="••••••"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
              required
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="confirmPin">Xác nhận mã PIN mới</Label>
            <Input
              id="confirmPin"
              type="password"
              maxLength={6}
              inputMode="numeric"
              pattern="[0-9]*"
              placeholder="••••••"
              value={confirmPin}
              onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, ""))}
              required
            />
          </div>

          <Button type="submit" className="w-full justify-center" disabled={isLoading}>
            {isLoading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Đang lưu mã PIN...
              </>
            ) : (
              <>
                <ShieldCheck className="mr-2 h-4 w-4" />
                {mode === "forgot" && hasExistingPin ? "Đặt lại mã PIN mới" : "Lưu mã PIN bảo mật"}
              </>
            )}
          </Button>
        </form>

        {canRegisterBiometric && mode === "change" && initialIntent !== "biometric" && (
          <>
            <div className="relative my-2">
              <div className="absolute inset-0 flex items-center">
                <span className="w-full border-t" />
              </div>
              <div className="relative flex justify-center text-xs uppercase">
                <span className="bg-background px-2 text-muted-foreground">hoặc</span>
              </div>
            </div>

            <Button
              type="button"
              variant="outline"
              className="w-full justify-center"
              disabled={isRegisteringBiometric}
              onClick={handleRegisterBiometric}
            >
              {isRegisteringBiometric ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Đang chờ xác thực thiết bị...
                </>
              ) : (
                <>
                  <Fingerprint className="mr-2 h-4 w-4 text-emerald-500" />
                  Đăng ký FaceID / TouchID / Windows Hello
                </>
              )}
            </Button>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
