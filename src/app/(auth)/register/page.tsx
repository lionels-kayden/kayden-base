import { Suspense } from "react";
import { redirect } from "next/navigation";
import { AuthCardLayout, AuthForm } from "@/features/auth";
import { Loader2 } from "lucide-react";

export default function RegisterPage() {
  if (process.env.NEXT_PUBLIC_ALLOW_SIGNUP === "false") {
    redirect("/login");
  }

  return (
    <AuthCardLayout
      title="Tạo tài khoản Kayden Base"
      subtitle="Khởi tạo không gian làm việc an toàn của riêng bạn"
    >
      <Suspense
        fallback={
          <div className="flex h-48 items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-primary" />
          </div>
        }
      >
        <AuthForm defaultMode="register" />
      </Suspense>
    </AuthCardLayout>
  );
}
