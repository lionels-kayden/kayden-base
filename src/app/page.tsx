import Link from "next/link";
import {
  Kanban,
  Wallet,
  Clock,
  Calendar,
  CheckCircle2,
  Brain,
  Shield,
  Bot,
  ArrowRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";

export default function HomePage() {
  const modules = [
    {
      icon: Kanban,
      title: "4gaBoards Kanban",
      desc: "Quản lý dự án trực quan, quy trình Agile và tự động đồng bộ thời gian thực.",
      color: "text-blue-500",
    },
    {
      icon: Wallet,
      title: "Tài chính & Chia tiền",
      desc: "Theo dõi dòng tiền đa tiền tệ (ưu tiên VND), chia tiền nhóm và OCR hóa đơn AI.",
      color: "text-emerald-500",
    },
    {
      icon: Clock,
      title: "Pomodoro Studio",
      desc: "Không gian làm việc tập trung sâu (Deep Work) với âm thanh môi trường và thống kê năng suất.",
      color: "text-rose-500",
    },
    {
      icon: Calendar,
      title: "Lịch hợp nhất đa tầng",
      desc: "Tích hợp 2 chiều Google Calendar, Time-blocking theo thời gian thực.",
      color: "text-amber-500",
    },
    {
      icon: CheckCircle2,
      title: "Thói quen & Personal CRM",
      desc: "Theo dõi chuỗi thói quen (Streak), quản lý mạng lưới mối quan hệ cá nhân.",
      color: "text-indigo-500",
    },
    {
      icon: Brain,
      title: "Second Brain (RAG Notes)",
      desc: "Ghi chú tri thức cá nhân, tìm kiếm ngữ nghĩa Vector Search với pgvector.",
      color: "text-purple-500",
    },
    {
      icon: Shield,
      title: "Két bảo mật mã hóa",
      desc: "Bảo vệ khóa bí mật và ghi chú nhạy cảm bằng mã hóa AES-256-GCM kết hợp mã PIN/WebAuthn.",
      color: "text-teal-500",
    },
    {
      icon: Bot,
      title: "AI Gateway Đa nhà cung cấp",
      desc: "Hỗ trợ BYOK (Google Gemini, OpenAI, Claude) và xử lý ngôn ngữ tiếng Việt tự nhiên.",
      color: "text-orange-500",
    },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-950 text-slate-50 selection:bg-primary selection:text-white">
      {/* Header */}
      <header className="border-b border-slate-800/80 backdrop-blur-md sticky top-0 z-50 bg-slate-950/80">
        <div className="container mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="h-9 w-9 shrink-0 rounded-lg bg-primary flex items-center justify-center font-bold text-white shadow-lg shadow-primary/30">
              JK
            </div>
            <span className="font-semibold text-base sm:text-lg tracking-tight truncate">
              Kayden Base
            </span>
          </div>
          <div className="flex items-center shrink-0">
            <Button asChild className="font-medium px-3 text-xs sm:px-4 sm:text-sm">
              <Link href="/dashboard">
                Vào Không gian làm việc
                <ArrowRight className="ml-1.5 sm:ml-2 h-4 w-4 shrink-0" />
              </Link>
            </Button>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="py-20 md:py-28 px-6 text-center container mx-auto max-w-5xl">
        <div className="inline-flex items-center space-x-2 px-3.5 py-1.5 rounded-full border border-sky-400/30 bg-sky-500/10 text-sky-300 text-xs font-semibold mb-6">
          <span>Enterprise-Grade • Offline-First • Multi-Provider AI</span>
        </div>
        <h1 className="text-4xl md:text-6xl font-extrabold tracking-tight leading-tight md:leading-tight mb-6">
          Không gian điều hành Cá nhân &amp; Công việc{" "}
          <span className="text-transparent bg-clip-text bg-gradient-to-r from-blue-400 via-sky-300 to-indigo-400">
            Toàn diện
          </span>
        </h1>
        <p className="text-lg md:text-xl text-slate-400 max-w-3xl mx-auto leading-relaxed mb-10">
          Kết hợp sức mạnh của 4gaBoards Kanban, quản lý tài chính chuẩn VND, Pomodoro Studio, Lịch đa tầng,
          Second Brain RAG và Trí tuệ nhân tạo thế hệ mới.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-4">
          <Button asChild size="lg" className="h-12 px-8 text-base shadow-xl shadow-primary/25">
            <Link href="/dashboard">
              Khám phá Dashboard
              <ArrowRight className="ml-2 h-5 w-5" />
            </Link>
          </Button>
        </div>
      </section>

      {/* Core Modules Grid */}
      <section className="py-16 px-6 bg-slate-900/50 border-t border-slate-800/80">
        <div className="container mx-auto max-w-6xl">
          <div className="text-center mb-12">
            <h2 className="text-2xl md:text-3xl font-bold tracking-tight mb-3">
              Kiến trúc Module hoàn chỉnh
            </h2>
            <p className="text-slate-400">
              Được thiết kế cho hiệu suất cao, bảo mật mã hóa AES-256-GCM và khả năng hoạt động ngoại tuyến.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            {modules.map((m, idx) => {
              const Icon = m.icon;
              return (
                <div
                  key={idx}
                  className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 flex flex-col justify-between hover:border-slate-700 transition-all hover:shadow-lg hover:shadow-primary/5"
                >
                  <div>
                    <div className="h-10 w-10 rounded-lg bg-slate-800/80 flex items-center justify-center mb-4">
                      <Icon className={`h-5 w-5 ${m.color}`} />
                    </div>
                    <h3 className="font-semibold text-base mb-2">{m.title}</h3>
                    <p className="text-sm text-slate-400 leading-relaxed">{m.desc}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="mt-auto border-t border-slate-800/80 py-8 px-6 text-center text-xs text-slate-500">
        <p>Kayden Base • by Jev Kayden • Offline-First • Mã hóa AES-256-GCM • PWA &amp; Desktop</p>
      </footer>
    </div>
  );
}

