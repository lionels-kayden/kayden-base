"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { ThemeToggle } from "@/components/layout/theme-toggle";

interface AuthCardLayoutProps {
  title: string;
  subtitle: string;
  icon?: ReactNode;
  children: ReactNode;
}

export function AuthCardLayout({
  title,
  subtitle,
  icon,
  children,
}: AuthCardLayoutProps) {
  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      <div className="max-w-md w-full mx-auto pt-6 px-4 sm:px-0 flex items-center justify-between">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Trang chủ</span>
        </Link>
        <ThemeToggle variant="icon" />
      </div>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 sm:p-8 shadow-sm space-y-6">
          <div className="text-center space-y-2">
            {icon ? (
              <div className="h-10 w-10 mx-auto rounded-xl bg-primary/10 text-primary border border-primary/20 flex items-center justify-center">
                {icon}
              </div>
            ) : (
              <div className="h-10 w-10 mx-auto rounded-xl bg-primary text-primary-foreground flex items-center justify-center font-bold text-base shadow-sm">
                JK
              </div>
            )}
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
              {title}
            </h1>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {subtitle}
            </p>
          </div>

          {children}
        </div>
      </main>
    </div>
  );
}
