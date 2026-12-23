"use client";

import * as React from "react";
import {
  Download,
  Monitor,
  Smartphone,
  Apple,
  ExternalLink,
  CheckCircle2,
  Share,
  Sparkles,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  detectDevicePlatform,
  getAppDownloadConfig,
  type DevicePlatform,
} from "@/lib/app-downloads";
import { usePwaInstall } from "@/hooks/use-pwa-install";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

interface AppDownloadDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function AppDownloadDialog({ open, onOpenChange }: AppDownloadDialogProps) {
  const [platform, setPlatform] = React.useState<DevicePlatform>("other");
  const { canInstall, isInstalled, promptInstall } = usePwaInstall();
  const config = React.useMemo(() => getAppDownloadConfig(), []);

  React.useEffect(() => {
    if (open) {
      setPlatform(detectDevicePlatform());
    }
  }, [open]);

  const handlePwaInstall = async () => {
    const ok = await promptInstall();
    if (ok) {
      toast.success("Đã bắt đầu cài đặt Kayden Base lên thiết bị!");
      onOpenChange(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[540px] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Download className="h-5 w-5 text-primary" />
            <span>Tải ứng dụng Kayden Base</span>
          </DialogTitle>
          <DialogDescription>
            Cài đặt trực tiếp trên từng thiết bị để mở nhanh từ màn hình chính, có bộ nhớ ngoại tuyến và trải nghiệm mượt hơn.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-1">
          {/* 1. Windows PC (.exe) */}
          <div
            className={cn(
              "rounded-xl border p-3.5 transition-colors space-y-2.5",
              platform === "windows"
                ? "border-primary/50 bg-primary/5 ring-1 ring-primary/20"
                : "border-border bg-card/60"
            )}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-9 w-9 rounded-lg bg-blue-500/15 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                  <Monitor className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <h4 className="text-sm font-semibold text-foreground">
                      Windows PC (.exe)
                    </h4>
                    {platform === "windows" && (
                      <Badge variant="default" className="text-[10px] px-1.5 py-0 h-4">
                        Thiết bị của bạn
                      </Badge>
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Bộ cài NSIS tự tạo shortcut <strong>Kayden Base</strong> ngoài màn hình Desktop & Start Menu, tích hợp SQLite ngoại tuyến.
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button asChild size="sm" className="h-8 text-xs gap-1.5">
                <a
                  href={config.windowsExeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Tải bộ cài .exe (Windows)</span>
                </a>
              </Button>
              {platform === "windows" && canInstall && !isInstalled && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handlePwaInstall}
                  className="h-8 text-xs gap-1.5"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Cài nhanh PWA</span>
                </Button>
              )}
            </div>
          </div>

          {/* 2. Android (.apk) */}
          <div
            className={cn(
              "rounded-xl border p-3.5 transition-colors space-y-2.5",
              platform === "android"
                ? "border-emerald-500/50 bg-emerald-500/5 ring-1 ring-emerald-500/20"
                : "border-border bg-card/60"
            )}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-9 w-9 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <Smartphone className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <h4 className="text-sm font-semibold text-foreground">
                      Android (.apk)
                    </h4>
                    {platform === "android" && (
                      <Badge className="text-[10px] px-1.5 py-0 h-4 bg-emerald-600 hover:bg-emerald-600 text-white">
                        Thiết bị của bạn
                      </Badge>
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Tải file <code>Kayden-Base-Android.apk</code> → mở tệp → cho phép &quot;Cài ứng dụng không rõ nguồn gốc&quot; → Cài đặt.
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                asChild
                size="sm"
                variant={platform === "android" ? "default" : "outline"}
                className="h-8 text-xs gap-1.5"
              >
                <a
                  href={config.androidApkUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Tải file .apk (Android)</span>
                </a>
              </Button>
              {platform === "android" && canInstall && !isInstalled && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handlePwaInstall}
                  className="h-8 text-xs gap-1.5"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Cài nhanh PWA</span>
                </Button>
              )}
            </div>
          </div>

          {/* 3. iOS (TestFlight + Safari PWA fallback) */}
          <div
            className={cn(
              "rounded-xl border p-3.5 transition-colors space-y-2.5",
              platform === "ios"
                ? "border-indigo-500/50 bg-indigo-500/5 ring-1 ring-indigo-500/20"
                : "border-border bg-card/60"
            )}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-9 w-9 rounded-lg bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                  <Apple className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <h4 className="text-sm font-semibold text-foreground">
                      iOS (TestFlight)
                    </h4>
                    {platform === "ios" && (
                      <Badge className="text-[10px] px-1.5 py-0 h-4 bg-indigo-600 hover:bg-indigo-600 text-white">
                        Thiết bị của bạn
                      </Badge>
                    )}
                  </div>
                  {config.iosTestFlightUrl ? (
                    <p className="text-[11px] text-muted-foreground">
                      Cài trực tiếp qua ứng dụng <strong>TestFlight</strong> của Apple để nhận bản cập nhật tự động.
                    </p>
                  ) : (
                    <p className="text-[11px] text-muted-foreground">
                      Pipeline TestFlight đã sẵn sàng (cần tài khoản Apple Developer để xuất link). Tạm thời bạn có thể cài ngay miễn phí qua Safari:
                    </p>
                  )}
                </div>
              </div>
            </div>

            {config.iosTestFlightUrl ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button asChild size="sm" className="h-8 text-xs gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white">
                  <a
                    href={config.iosTestFlightUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Mở TestFlight để cài đặt</span>
                  </a>
                </Button>
              </div>
            ) : (
              <div className="rounded-lg border border-border/70 bg-background/70 px-3 py-2 text-[11px] text-muted-foreground space-y-1">
                <div className="flex items-center gap-1.5 font-medium text-foreground">
                  <Share className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                  <span>Cài miễn phí ngay trên iPhone/iPad (Safari):</span>
                </div>
                <p>
                  1. Mở web bằng <strong>Safari</strong> → chạm nút <strong>Chia sẻ (Share)</strong>.
                </p>
                <p>
                  2. Chọn <strong>Thêm vào Màn hình chính</strong> → <strong>Thêm</strong>.
                </p>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-2 border-t text-[11px] text-muted-foreground">
          <span className="flex items-center gap-1">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
            <span>Tự động build qua GitHub Releases</span>
          </span>
          <a
            href={config.releasesPageUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-primary hover:underline shrink-0"
          >
            <span>Tất cả phiên bản</span>
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </DialogContent>
    </Dialog>
  );
}
