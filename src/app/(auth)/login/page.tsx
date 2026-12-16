import { Suspense } from "react";
import { AuthCardLayout, AuthForm } from "@/features/auth";
import { Loader2 } from "lucide-react";

export default function LoginPage() {
  return (
    <AuthCardLayout
      title="Kayden Base"
      subtitle="Đăng nhập vào không gian làm việc cá nhân của bạn"
    >
      <Suspense
        fallback={
          <div className="flex h-48 items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-primary" />
          </div>
        }
      >
        <AuthForm defaultMode="login" />
      </Suspense>
    </AuthCardLayout>
  );
}
