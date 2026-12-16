"use client";

import { useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { isLocalDemoMode } from "@/lib/demo-mode";
import { AuthCardLayout } from "@/features/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { ArrowLeft, CheckCircle2, Loader2, Mail } from "lucide-react";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [sentEmail, setSentEmail] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      toast.error("Vui lòng nhập địa chỉ email hợp lệ.");
      return;
    }

    if (isLocalDemoMode()) {
      setSentEmail(cleanEmail);
      toast.info(
        "Chế độ Local Demo không gửi email thật. Bạn có thể đăng nhập trực tiếp vào Workspace."
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const supabase = createClient();
      const origin = typeof window !== "undefined" ? window.location.origin : "";
      const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
        redirectTo: `${origin}/reset-password`,
      });
      if (error) {
        toast.error(error.message || "Không thể gửi liên kết khôi phục mật khẩu.");
        return;
      }
      setSentEmail(cleanEmail);
      toast.success("Đã gửi liên kết đặt lại mật khẩu tới email của bạn!");
    } catch {
      toast.error("Lỗi kết nối khi gửi yêu cầu khôi phục mật khẩu.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthCardLayout
      title="Quên mật khẩu"
      subtitle="Nhập email tài khoản để nhận liên kết đặt lại mật khẩu mới."
      icon={<Mail className="h-5 w-5" />}
    >
      <div className="space-y-5">
        {sentEmail ? (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 space-y-3 text-center">
            <CheckCircle2 className="h-8 w-8 text-emerald-500 mx-auto" />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                Kiểm tra hộp thư của bạn
              </p>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Nếu email <strong className="text-foreground">{sentEmail}</strong> tồn tại trong hệ thống, liên kết đặt lại mật khẩu đã được gửi đi. Vui lòng kiểm tra cả thư mục Spam/Quảng cáo.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSentEmail(null)}
            >
              Gửi lại cho email khác
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="forgot-email" className="text-xs text-foreground/90">
                Email đăng ký
              </Label>
              <Input
                id="forgot-email"
                type="email"
                placeholder="tenban@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="bg-background"
              />
            </div>

            <Button
              type="submit"
              className="w-full h-10 text-xs font-semibold"
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Đang gửi yêu cầu...
                </>
              ) : (
                "Gửi liên kết đặt lại mật khẩu"
              )}
            </Button>
          </form>
        )}

        <div className="text-center pt-1">
          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Quay lại đăng nhập</span>
          </Link>
        </div>
      </div>
    </AuthCardLayout>
  );
}
