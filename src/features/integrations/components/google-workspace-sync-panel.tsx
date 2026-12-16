"use client";

import * as React from "react";
import { isSafeHttpUrl } from "@/lib/security/validators";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Folder,
  FolderTree,
  FolderGit2,
  Calendar,
  RefreshCw,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  ArrowRightLeft,
  ArrowUpRight,
  ArrowDownLeft,
  ShieldCheck,
  FolderPlus,
} from "lucide-react";
import {
  ensureDriveHierarchyAction,
  getDriveFolderHierarchyAction,
  syncGoogleCalendarAction,
} from "../actions";
import type { DriveFolderTreeItem } from "../google-drive-service";
import { toast } from "sonner";

export function GoogleWorkspaceSyncPanel() {
  const [tree, setTree] = React.useState<DriveFolderTreeItem[]>([]);
  const [isLoadingTree, setIsLoadingTree] = React.useState(false);
  const [isEnsuringHierarchy, setIsEnsuringHierarchy] = React.useState(false);
  const [isSyncingCalendar, setIsSyncingCalendar] = React.useState(false);
  const [syncDirection, setSyncDirection] = React.useState<"push" | "pull" | "both">("both");
  const [lastSyncResult, setLastSyncResult] = React.useState<{
    time: string;
    pushed: number;
    pulled: number;
    isMock: boolean;
  } | null>(null);

  const fetchTree = React.useCallback(async () => {
    setIsLoadingTree(true);
    try {
      const res = await getDriveFolderHierarchyAction();
      if (res.success && res.tree) {
        setTree(res.tree);
      } else if (res.error) {
        toast.error(res.error);
      }
    } catch (err: any) {
      console.warn("Could not fetch drive tree:", err);
      toast.error("Không thể tải cấu trúc thư mục Drive.");
    } finally {
      setIsLoadingTree(false);
    }
  }, []);

  React.useEffect(() => {
    fetchTree();
  }, [fetchTree]);

  const handleEnsureHierarchy = async () => {
    setIsEnsuringHierarchy(true);
    try {
      const res = await ensureDriveHierarchyAction();
      if (res.success) {
        toast.success(res.message || "Đã đồng bộ cấu trúc thư mục Google Drive thành công!");
        await fetchTree();
      } else {
        toast.error(res.error || "Lỗi cấu trúc thư mục Drive");
      }
    } catch (err: any) {
      toast.error("Lỗi: " + err.message);
    } finally {
      setIsEnsuringHierarchy(false);
    }
  };

  const handleSyncCalendar = async () => {
    setIsSyncingCalendar(true);
    try {
      const res = await syncGoogleCalendarAction(syncDirection);
      if (res.pushedCount > 0 || res.pulledCount > 0 || res.success) {
        setLastSyncResult({
          time: new Date().toLocaleTimeString("vi-VN"),
          pushed: res.pushedCount,
          pulled: res.pulledCount,
          isMock: res.isMock,
        });
      }
      if (res.success) {
        toast.success(res.message);
      } else {
        const detail =
          res.errors && res.errors.length > 0 ? ` (${res.errors[0]})` : "";
        toast.error((res.message || "Lỗi đồng bộ lịch") + detail);
      }
    } catch (err: any) {
      toast.error("Lỗi: " + err.message);
    } finally {
      setIsSyncingCalendar(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. Google Drive Hierarchy Engine */}
      <div className="rounded-2xl border border-border/70 bg-card/60 p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-500">
              <FolderTree className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-foreground flex items-center gap-2">
                Cây Thư Mục Google Drive Tự Động
                <Badge variant="outline" className="border-blue-500/30 text-blue-500 text-[10px]">
                  Hierarchy Engine
                </Badge>
              </h3>
              <p className="text-xs text-muted-foreground">
                Tự động tổ chức và phân luồng tệp tin dự án 4gaBoards, hóa đơn Tài chính, Ghi chú và Két sắt
              </p>
            </div>
          </div>

          <Button
            size="sm"
            onClick={handleEnsureHierarchy}
            disabled={isEnsuringHierarchy}
            className="h-9 gap-1.5 rounded-xl shadow-sm text-xs font-medium"
          >
            <FolderPlus className={`w-3.5 h-3.5 ${isEnsuringHierarchy ? "animate-spin" : ""}`} />
            {isEnsuringHierarchy ? "Đang đồng bộ..." : "Khởi tạo / Đồng bộ thư mục"}
          </Button>
        </div>

        {/* Tree Display */}
        <div className="rounded-xl border border-border/60 bg-muted/20 p-4 min-h-[160px]">
          {isLoadingTree ? (
            <div className="py-8 flex items-center justify-center gap-2 text-xs text-muted-foreground">
              <RefreshCw className="w-4 h-4 animate-spin text-blue-500" />
              Đang tải danh sách thư mục Drive...
            </div>
          ) : tree.length > 0 ? (
            <div className="space-y-2">
              {tree.map((rootNode) => (
                <TreeNodeItem key={rootNode.id} node={rootNode} level={0} />
              ))}
            </div>
          ) : (
            <div className="py-8 text-center space-y-2">
              <Folder className="w-8 h-8 text-muted-foreground/50 mx-auto" />
              <p className="text-xs text-muted-foreground">
                Chưa khởi tạo cây thư mục. Nhấn &ldquo;Khởi tạo / Đồng bộ thư mục&rdquo; để tạo cấu trúc chuẩn trên Google Drive.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* 2. Google Calendar 2-Way Sync Controller */}
      <div className="rounded-2xl border border-border/70 bg-card/60 p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-500">
              <Calendar className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-foreground flex items-center gap-2">
                Đồng Bộ Google Calendar 2 Chiều
                <Badge variant="outline" className="border-indigo-500/30 text-indigo-500 text-[10px]">
                  2-Way Push / Pull
                </Badge>
              </h3>
              <p className="text-xs text-muted-foreground">
                Đồng bộ hóa tức thời giữa Master Calendar hệ thống và Google Calendar chính
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center bg-muted/60 p-1 rounded-xl border border-border/60">
              <button
                type="button"
                onClick={() => setSyncDirection("both")}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all ${
                  syncDirection === "both"
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                2 Chiều
              </button>
              <button
                type="button"
                onClick={() => setSyncDirection("push")}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all ${
                  syncDirection === "push"
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Đẩy lên
              </button>
              <button
                type="button"
                onClick={() => setSyncDirection("pull")}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all ${
                  syncDirection === "pull"
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Tải về
              </button>
            </div>

            <Button
              size="sm"
              onClick={handleSyncCalendar}
              disabled={isSyncingCalendar}
              className="h-9 gap-1.5 rounded-xl shadow-sm text-xs font-medium bg-indigo-600 hover:bg-indigo-700 text-white"
            >
              <ArrowRightLeft className={`w-3.5 h-3.5 ${isSyncingCalendar ? "animate-spin" : ""}`} />
              {isSyncingCalendar ? "Đang đồng bộ..." : "Đồng bộ ngay"}
            </Button>
          </div>
        </div>

        {/* Sync Status Info */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="p-3.5 rounded-xl border border-border/60 bg-muted/20">
            <span className="text-xs text-muted-foreground block mb-1">Hướng đồng bộ</span>
            <div className="flex items-center gap-2 font-medium text-xs sm:text-sm">
              {syncDirection === "both" && (
                <>
                  <ArrowRightLeft className="w-4 h-4 text-indigo-500" />
                  Đồng bộ song phương
                </>
              )}
              {syncDirection === "push" && (
                <>
                  <ArrowUpRight className="w-4 h-4 text-emerald-500" />
                  Đẩy lên Google Calendar
                </>
              )}
              {syncDirection === "pull" && (
                <>
                  <ArrowDownLeft className="w-4 h-4 text-blue-500" />
                  Kéo sự kiện về hệ thống
                </>
              )}
            </div>
          </div>

          <div className="p-3.5 rounded-xl border border-border/60 bg-muted/20">
            <span className="text-xs text-muted-foreground block mb-1">Lần đồng bộ gần nhất</span>
            <div className="font-medium text-xs sm:text-sm text-foreground">
              {lastSyncResult ? lastSyncResult.time : "Chưa thực hiện"}
            </div>
          </div>

          <div className="p-3.5 rounded-xl border border-border/60 bg-muted/20">
            <span className="text-xs text-muted-foreground block mb-1">Kết quả lần trước</span>
            <div className="font-medium text-xs sm:text-sm text-foreground flex items-center gap-2">
              {lastSyncResult ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  <span>
                    ↑ {lastSyncResult.pushed} | ↓ {lastSyncResult.pulled}
                  </span>
                  {lastSyncResult.isMock && (
                    <Badge variant="outline" className="text-[9px] px-1 py-0">
                      Mô phỏng
                    </Badge>
                  )}
                </>
              ) : (
                <span className="text-muted-foreground">Sẵn sàng</span>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function TreeNodeItem({ node, level }: { node: DriveFolderTreeItem; level: number }) {
  const getCategoryBadge = (category: string) => {
    switch (category) {
      case "root":
        return <Badge className="bg-primary/20 text-primary text-[10px]">Gốc OS</Badge>;
      case "projects_root":
        return <Badge variant="outline" className="text-purple-500 border-purple-500/30 text-[10px]">4gaBoards</Badge>;
      case "project_folder":
        return <Badge variant="outline" className="text-indigo-500 border-indigo-500/30 text-[10px]">Dự án</Badge>;
      case "finance_receipts":
        return <Badge variant="outline" className="text-emerald-500 border-emerald-500/30 text-[10px]">Hóa đơn</Badge>;
      case "second_brain_notes":
        return <Badge variant="outline" className="text-amber-500 border-amber-500/30 text-[10px]">Ghi chú</Badge>;
      case "encrypted_vault":
        return <Badge variant="outline" className="text-red-500 border-red-500/30 text-[10px]">Két sắt</Badge>;
      default:
        return null;
    }
  };

  return (
    <div className="space-y-1.5" style={{ marginLeft: `${level * 16}px` }}>
      <div className="flex items-center justify-between p-2 rounded-lg bg-background/60 border border-border/40 hover:border-border transition-colors">
        <div className="flex items-center gap-2 min-w-0">
          <Folder className={`w-4 h-4 shrink-0 ${level === 0 ? "text-primary" : "text-muted-foreground"}`} />
          <span className="text-xs font-medium text-foreground truncate">{node.name}</span>
          {getCategoryBadge(node.category)}
        </div>

        {node.webViewLink && isSafeHttpUrl(node.webViewLink) && (
          <a
            href={node.webViewLink}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[11px] text-muted-foreground hover:text-primary flex items-center gap-1 shrink-0 ml-2"
          >
            Mở Drive <ExternalLink className="w-3 h-3" />
          </a>
        )}
      </div>

      {node.children && node.children.length > 0 && (
        <div className="space-y-1.5 border-l border-border/40 pl-2">
          {node.children.map((child) => (
            <TreeNodeItem key={child.id} node={child} level={level + 1} />
          ))}
        </div>
      )}
    </div>
  );
}

