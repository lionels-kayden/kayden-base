"use client";

import * as React from "react";
import { Globe } from "lucide-react";
import { useI18n } from "@/lib/i18n/locale-store";
import { cn } from "@/lib/utils";

interface LanguageToggleProps {
  variant?: "compact" | "pill" | "segmented";
  className?: string;
}

export function LanguageToggle({
  variant = "compact",
  className,
}: LanguageToggleProps) {
  const { locale, setLocale, toggleLocale, t } = useI18n();

  if (variant === "segmented") {
    return (
      <div
        role="group"
        aria-label={t.nav.languageLabel}
        className={cn(
          "inline-flex items-center rounded-lg border border-border bg-muted/60 p-0.5 text-xs font-semibold",
          className
        )}
      >
        <button
          type="button"
          onClick={() => setLocale("vi")}
          aria-pressed={locale === "vi"}
          className={cn(
            "px-3 py-1.5 rounded-md transition-colors",
            locale === "vi"
              ? "bg-background text-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          Tiếng Việt
        </button>
        <button
          type="button"
          onClick={() => setLocale("en")}
          aria-pressed={locale === "en"}
          className={cn(
            "px-3 py-1.5 rounded-md transition-colors",
            locale === "en"
              ? "bg-background text-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          English
        </button>
      </div>
    );
  }

  if (variant === "pill") {
    return (
      <button
        type="button"
        onClick={toggleLocale}
        title={t.nav.switchLanguage}
        aria-label={t.nav.switchLanguage}
        className={cn(
          "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-border/70 bg-background/70 hover:bg-accent text-[11px] font-semibold text-foreground transition-colors",
          className
        )}
      >
        <Globe className="h-3.5 w-3.5 text-muted-foreground" />
        <span>{locale === "vi" ? "VN" : "EN"}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={toggleLocale}
      title={t.nav.switchLanguage}
      aria-label={t.nav.switchLanguage}
      className={cn(
        "inline-flex h-8 min-w-8 px-1.5 items-center justify-center rounded-lg border border-border/60 bg-background/60 text-[10px] font-bold tracking-tight text-muted-foreground hover:text-foreground hover:bg-accent/70 transition-colors shrink-0",
        className
      )}
    >
      {locale === "vi" ? "VN" : "EN"}
    </button>
  );
}
