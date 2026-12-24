"use client";

import * as React from "react";
import { useTheme } from "next-themes";
import { Sun, Moon, Monitor } from "lucide-react";
import { useI18n } from "@/lib/i18n/locale-store";
import { cn } from "@/lib/utils";

interface ThemeToggleProps {
  variant?: "icon" | "segmented";
  className?: string;
}

export function ThemeToggle({ variant = "icon", className }: ThemeToggleProps) {
  const { theme, resolvedTheme, setTheme } = useTheme();
  const { locale } = useI18n();
  const [mounted, setMounted] = React.useState(false);

  React.useEffect(() => {
    setMounted(true);
  }, []);

  if (variant === "segmented") {
    const activeTheme = mounted ? theme || "system" : "system";
    const options =
      locale === "en"
        ? ([
            { value: "light", label: "Light", icon: Sun },
            { value: "dark", label: "Dark", icon: Moon },
            { value: "system", label: "System", icon: Monitor },
          ] as const)
        : ([
            { value: "light", label: "Sáng", icon: Sun },
            { value: "dark", label: "Tối", icon: Moon },
            { value: "system", label: "Hệ thống", icon: Monitor },
          ] as const);

    return (
      <div
        role="radiogroup"
        aria-label="Chọn giao diện sáng hoặc tối"
        className={cn(
          "inline-flex items-center rounded-xl border border-border bg-muted/50 p-1 gap-1",
          className
        )}
      >
        {options.map((opt) => {
          const Icon = opt.icon;
          const isActive = activeTheme === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={isActive}
              onClick={() => setTheme(opt.value)}
              className={cn(
                "flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-all",
                isActive
                  ? "bg-background text-foreground shadow-sm border border-border/60"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span>{opt.label}</span>
            </button>
          );
        })}
      </div>
    );
  }

  const isDark = mounted && resolvedTheme === "dark";
  const label = isDark ? "Chuyển sang giao diện Sáng" : "Chuyển sang giao diện Tối";

  return (
    <button
      type="button"
      onClick={() => setTheme(isDark ? "light" : "dark")}
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border/60 bg-background/60 text-muted-foreground hover:text-foreground hover:bg-accent/70 transition-colors shrink-0",
        className
      )}
    >
      {mounted ? (
        isDark ? (
          <Sun className="h-4 w-4 text-amber-400" />
        ) : (
          <Moon className="h-4 w-4" />
        )
      ) : (
        <Monitor className="h-4 w-4 opacity-60" />
      )}
    </button>
  );
}
