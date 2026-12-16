"use client";

import { useState, useMemo, useEffect, useRef } from "react";
import {
  VaultItem,
  VaultCategory,
  DecryptedVaultSecret,
  Project,
} from "@/types/database.types";
import { SaveVaultItemInput } from "../schemas";
import { VaultItemModal } from "./vault-item-modal";
import { PasswordGenerator } from "./password-generator";
import {
  VaultEncryptedBackupModal,
  VaultEncryptedRestoreModal,
  VaultCsvImportModal,
} from "./vault-transfer-modals";
import {
  DriveDeleteConfirmModal,
  AttachedDriveFile,
  DriveDeleteConfirmationResult,
} from "@/components/shared/drive-delete-modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Key,
  CreditCard,
  FileText,
  Coins,
  Terminal,
  Lock,
  Eye,
  EyeOff,
  Copy,
  Check,
  Search,
  Plus,
  Star,
  ExternalLink,
  ShieldCheck,
  FolderGit2,
  Trash2,
  Pencil,
  MoreVertical,
  Clock,
  AlertTriangle,
  Sparkles,
  Cloud,
  Download,
  Upload,
  Shield,
} from "lucide-react";
import { toast } from "sonner";
import { format, isValid, parseISO } from "date-fns";
import { vi } from "date-fns/locale";

function getSafeExternalUrl(rawUrl?: string | null, allowImplicitHttps = false): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  // Block explicit dangerous schemes (e.g., javascript:, data:, vbscript:)
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) && !/^https?:\/\//i.test(trimmed)) {
    return null;
  }
  const candidate =
    /^https?:\/\//i.test(trimmed)
      ? trimmed
      : allowImplicitHttps
      ? `https://${trimmed}`
      : null;
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function formatSafeDate(isoStr?: string | null): string {
  if (!isoStr) return "—";
  const parsed = parseISO(isoStr);
  return isValid(parsed) ? format(parsed, "dd/MM/yyyy") : "—";
}

interface VaultDashboardProps {
  items: VaultItem[];
  projects?: Pick<Project, "id" | "name" | "color">[];
  onSaveItem: (data: SaveVaultItemInput, itemId?: string) => Promise<boolean | void>;
  onDeleteItem: (itemId: string, deleteFromDrive: boolean) => Promise<void>;
  onRevealSecret: (itemId: string) => Promise<DecryptedVaultSecret | null>;
}

const CATEGORY_CONFIG: Record<
  VaultCategory,
  { label: string; icon: any; color: string; badgeColor: string }
> = {
  login: {
    label: "Tài khoản & Mật khẩu",
    icon: Key,
    color: "#3b82f6",
    badgeColor: "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20",
  },
  bank_card: {
    label: "Thẻ ngân hàng & Tín dụng",
    icon: CreditCard,
    color: "#10b981",
    badgeColor: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
  },
  identity_doc: {
    label: "Căn cước & Hộ chiếu (CCCD)",
    icon: FileText,
    color: "#f59e0b",
    badgeColor: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20",
  },
  crypto_seed: {
    label: "Ví Crypto & Seed Phrase",
    icon: Coins,
    color: "#8b5cf6",
    badgeColor: "bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20",
  },
  api_ssh_key: {
    label: "Khóa API & SSH Keys",
    icon: Terminal,
    color: "#ec4899",
    badgeColor: "bg-pink-500/10 text-pink-600 dark:text-pink-400 border-pink-500/20",
  },
  secure_note: {
    label: "Ghi chú mật (Second Brain)",
    icon: Lock,
    color: "#6366f1",
    badgeColor: "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/20",
  },
  contract_pdf: {
    label: "Hợp đồng & Drive File",
    icon: Cloud,
    color: "#14b8a6",
    badgeColor: "bg-teal-500/10 text-teal-600 dark:text-teal-400 border-teal-500/20",
  },
};

export function VaultDashboard({
  items,
  projects = [],
  onSaveItem,
  onDeleteItem,
  onRevealSecret,
}: VaultDashboardProps) {
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [filterFavorite, setFilterFavorite] = useState(false);

  // Modal states
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<VaultItem | null>(null);
  const [generatorOpen, setGeneratorOpen] = useState(false);
  const [backupModalOpen, setBackupModalOpen] = useState(false);
  const [restoreModalOpen, setRestoreModalOpen] = useState(false);
  const [csvImportOpen, setCsvImportOpen] = useState(false);

  // Drive Safe Delete Modal states
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [itemToDelete, setItemToDelete] = useState<VaultItem | null>(null);

  // Revealed Secret Modal State
  const [revealModalOpen, setRevealModalOpen] = useState(false);
  const [revealedSecret, setRevealedSecret] = useState<DecryptedVaultSecret | null>(null);
  const [revealedItem, setRevealedItem] = useState<VaultItem | null>(null);
  const [revealCountdown, setRevealCountdown] = useState<number>(30);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // 30-second auto-hide countdown timer for shoulder-surfing protection
  useEffect(() => {
    if (!revealModalOpen) return;
    const timer = setInterval(() => {
      setRevealCountdown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [revealModalOpen]);

  // Trigger auto-hide outside the interval state updater
  useEffect(() => {
    if (revealModalOpen && revealCountdown <= 0) {
      setRevealModalOpen(false);
      setRevealedSecret(null);
      setRevealedItem(null);
      setRevealCountdown(30);
      toast.info("Đã tự động ẩn bí mật sau 30 giây để bảo vệ an toàn.");
    }
  }, [revealModalOpen, revealCountdown]);

  // Filtered items
  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (searchTerm.trim()) {
        const term = searchTerm.toLowerCase();
        const matchesTitle = item.title.toLowerCase().includes(term);
        const matchesUser = (item.username_or_identifier || "")
          .toLowerCase()
          .includes(term);
        const matchesUrl = (item.website_url || "").toLowerCase().includes(term);
        if (!matchesTitle && !matchesUser && !matchesUrl) return false;
      }

      if (selectedCategory === "keys_group") {
        if (item.category !== "api_ssh_key" && item.category !== "crypto_seed") {
          return false;
        }
      } else if (selectedCategory !== "all" && item.category !== selectedCategory) {
        return false;
      }

      if (filterFavorite && !item.is_favorite) {
        return false;
      }

      return true;
    });
  }, [items, searchTerm, selectedCategory, filterFavorite]);

  // Metrics
  const metrics = useMemo(() => {
    const total = items.length;
    const logins = items.filter((i) => i.category === "login").length;
    const cards = items.filter((i) => i.category === "bank_card").length;
    const keys = items.filter(
      (i) => i.category === "api_ssh_key" || i.category === "crypto_seed"
    ).length;

    return { total, logins, cards, keys };
  }, [items]);

  const handleOpenAdd = () => {
    setEditingItem(null);
    setModalOpen(true);
  };

  const handleOpenEdit = (item: VaultItem) => {
    setEditingItem(item);
    setModalOpen(true);
  };

  const handleReveal = async (item: VaultItem) => {
    const secret = await onRevealSecret(item.id);
    if (secret) {
      setRevealedItem(item);
      setRevealedSecret(secret);
      setRevealCountdown(30);
      setRevealModalOpen(true);
    }
  };

  const clipboardClearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (clipboardClearTimerRef.current) {
        clearTimeout(clipboardClearTimerRef.current);
      }
    };
  }, []);

  const handleCopySecret = async (text: string, labelKey: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(labelKey);
      toast.success("Đã sao chép! Clipboard sẽ tự động xóa sau 30 giây.");
      setTimeout(() => setCopiedKey(null), 3000);

      if (clipboardClearTimerRef.current) {
        clearTimeout(clipboardClearTimerRef.current);
      }
      clipboardClearTimerRef.current = setTimeout(async () => {
        try {
          const current = await navigator.clipboard.readText();
          if (current === text) {
            await navigator.clipboard.writeText("");
          }
        } catch {
          // Browsers may block clipboard.readText() when unfocused; try direct clear if focused
          if (typeof document !== "undefined" && document.hasFocus()) {
            await navigator.clipboard.writeText("").catch(() => {});
          }
        }
      }, 30_000);
    } catch {
      toast.error("Không thể sao chép vào Clipboard.");
    }
  };

  const handleDeleteClick = (item: VaultItem) => {
    if (item.drive_file_id) {
      // Has attached Google Drive file -> open DriveDeleteConfirmModal
      setItemToDelete(item);
      setDeleteModalOpen(true);
    } else {
      // Normal direct delete
      if (confirm(`Bạn có chắc chắn muốn xóa mục "${item.title}" khỏi Két sắt?`)) {
        onDeleteItem(item.id, false);
      }
    }
  };

  const handleDriveDeleteConfirm = async (result: DriveDeleteConfirmationResult) => {
    if (!itemToDelete) return;
    await onDeleteItem(itemToDelete.id, result.deleteFromDrive);
    setItemToDelete(null);
    setDeleteModalOpen(false);
  };

  return (
    <div className="space-y-6">
      {/* Overview Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
        <div
          onClick={() => {
            setSelectedCategory("all");
            setFilterFavorite(false);
          }}
          className={`p-4 rounded-xl border bg-card/60 backdrop-blur-sm cursor-pointer transition-all hover:border-primary/50 shadow-sm ${
            selectedCategory === "all" && !filterFavorite
              ? "ring-2 ring-primary/30 border-primary"
              : ""
          }`}
        >
          <div className="flex items-center space-x-2 text-primary font-semibold text-xs">
            <Lock className="h-4 w-4" />
            <span>Tổng mục bí mật</span>
          </div>
          <p className="text-2xl font-bold mt-1.5">{metrics.total}</p>
          <p className="text-xs text-muted-foreground">Mã hóa AES-256-GCM</p>
        </div>

        <div
          onClick={() => {
            setSelectedCategory("login");
            setFilterFavorite(false);
          }}
          className={`p-4 rounded-xl border bg-card/60 backdrop-blur-sm cursor-pointer transition-all hover:border-blue-500/50 shadow-sm ${
            selectedCategory === "login"
              ? "ring-2 ring-blue-500/30 border-blue-500 bg-blue-500/5"
              : ""
          }`}
        >
          <div className="flex items-center space-x-2 text-blue-500 font-semibold text-xs">
            <Key className="h-4 w-4" />
            <span>Tài khoản & Pass</span>
          </div>
          <p className="text-2xl font-bold mt-1.5 text-blue-500">{metrics.logins}</p>
          <p className="text-xs text-muted-foreground">AuthTag 128-bit xác thực</p>
        </div>

        <div
          onClick={() => {
            setSelectedCategory("bank_card");
            setFilterFavorite(false);
          }}
          className={`p-4 rounded-xl border bg-card/60 backdrop-blur-sm cursor-pointer transition-all hover:border-emerald-500/50 shadow-sm ${
            selectedCategory === "bank_card"
              ? "ring-2 ring-emerald-500/30 border-emerald-500 bg-emerald-500/5"
              : ""
          }`}
        >
          <div className="flex items-center space-x-2 text-emerald-500 font-semibold text-xs">
            <CreditCard className="h-4 w-4" />
            <span>Thẻ thanh toán</span>
          </div>
          <p className="text-2xl font-bold mt-1.5 text-emerald-500">{metrics.cards}</p>
          <p className="text-xs text-muted-foreground">Số thẻ, CVV & Mã PIN</p>
        </div>

        <div
          onClick={() => {
            setSelectedCategory("keys_group");
            setFilterFavorite(false);
          }}
          className={`p-4 rounded-xl border bg-card/60 backdrop-blur-sm cursor-pointer transition-all hover:border-pink-500/50 shadow-sm ${
            selectedCategory === "keys_group"
              ? "ring-2 ring-pink-500/30 border-pink-500 bg-pink-500/5"
              : ""
          }`}
        >
          <div className="flex items-center space-x-2 text-pink-500 font-semibold text-xs">
            <Terminal className="h-4 w-4" />
            <span>Khóa API & Crypto</span>
          </div>
          <p className="text-2xl font-bold mt-1.5 text-pink-500">{metrics.keys}</p>
          <p className="text-xs text-muted-foreground">Khóa lập trình & ví cá nhân</p>
        </div>
      </div>

      {/* Filter and Action Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-1 max-w-md">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Tìm mục bảo mật theo tên, tài khoản, URL..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-9 h-9 text-xs"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="gap-1.5 h-9 text-xs">
                <Shield className="h-3.5 w-3.5 text-emerald-500" />
                <span>Sao lưu / Nhập</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuItem
                onClick={() => setBackupModalOpen(true)}
                className="text-xs gap-2 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 text-emerald-500" />
                <span>Sao lưu mã hóa (.vault.enc.json)</span>
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => setRestoreModalOpen(true)}
                className="text-xs gap-2 cursor-pointer"
              >
                <Shield className="h-3.5 w-3.5 text-primary" />
                <span>Khôi phục bản sao lưu E2E</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => setCsvImportOpen(true)}
                className="text-xs gap-2 cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5 text-blue-500" />
                <span>Nhập CSV (Chrome / Bitwarden)</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <Button
            variant="outline"
            size="sm"
            onClick={() => setGeneratorOpen(true)}
            className="space-x-1.5 h-9 text-xs"
          >
            <Sparkles className="h-3.5 w-3.5 text-primary" />
            <span>Bộ tạo mật khẩu</span>
          </Button>

          <Button
            size="sm"
            onClick={handleOpenAdd}
            className="space-x-1.5 h-9 text-xs justify-center"
          >
            <Plus className="h-4 w-4" />
            <span>Thêm mục bảo mật</span>
          </Button>
        </div>
      </div>

      {/* Category Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-sm scrollbar-none">
        <Button
          variant={selectedCategory === "all" && !filterFavorite ? "default" : "outline"}
          size="sm"
          className="rounded-full text-xs h-7 px-3"
          onClick={() => {
            setSelectedCategory("all");
            setFilterFavorite(false);
          }}
        >
          Tất cả ({items.length})
        </Button>
        <Button
          variant={filterFavorite ? "default" : "outline"}
          size="sm"
          className="rounded-full text-xs h-7 px-3 space-x-1"
          onClick={() => setFilterFavorite(!filterFavorite)}
        >
          <Star className="h-3 w-3 fill-amber-500 text-amber-500" />
          <span>Yêu thích</span>
        </Button>
        {(Object.keys(CATEGORY_CONFIG) as VaultCategory[]).map((cat) => {
          const count = items.filter((i) => i.category === cat).length;
          const cfg = CATEGORY_CONFIG[cat];
          const Icon = cfg.icon;
          return (
            <Button
              key={cat}
              variant={selectedCategory === cat ? "default" : "outline"}
              size="sm"
              className="rounded-full text-xs h-7 px-3 whitespace-nowrap space-x-1"
              onClick={() => {
                setSelectedCategory(cat);
                setFilterFavorite(false);
              }}
            >
              <Icon className="h-3 w-3" />
              <span>
                {cfg.label} ({count})
              </span>
            </Button>
          );
        })}
      </div>

      {/* Items Grid */}
      {filteredItems.length === 0 ? (
        <div className="rounded-xl border border-dashed p-12 text-center space-y-3 bg-card/40">
          <ShieldCheck className="mx-auto h-10 w-10 text-muted-foreground/40" />
          <h3 className="font-semibold text-lg">Két sắt đang trống</h3>
          <p className="text-sm text-muted-foreground max-w-sm mx-auto">
            Không có mục bí mật nào phù hợp. Hãy lưu trữ an toàn mật khẩu, thẻ ngân hàng và khóa API của bạn.
          </p>
          <Button variant="outline" size="sm" onClick={handleOpenAdd}>
            Thêm mục đầu tiên
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredItems.map((item) => {
            const cfg = CATEGORY_CONFIG[item.category] || CATEGORY_CONFIG.login;
            const Icon = cfg.icon;

            return (
              <div
                key={item.id}
                className="rounded-xl border bg-card/60 backdrop-blur-sm p-4 shadow-sm hover:shadow-md transition-all flex flex-col justify-between space-y-3 group"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center space-x-3 min-w-0 flex-1">
                      <div
                        className="h-10 w-10 rounded-xl text-white font-bold flex items-center justify-center shrink-0 shadow-sm"
                        style={{ backgroundColor: cfg.color }}
                      >
                        <Icon className="h-5 w-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center space-x-1.5">
                          <h4 className="font-bold text-foreground truncate">
                            {item.title}
                          </h4>
                          {item.is_favorite && (
                            <Star className="h-3.5 w-3.5 text-amber-500 fill-amber-500 shrink-0" />
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground truncate">
                          {item.username_or_identifier || cfg.label}
                        </p>
                      </div>
                    </div>

                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Tùy chọn mục bảo mật"
                          className="h-8 w-8 shrink-0 text-muted-foreground opacity-60 group-hover:opacity-100"
                        >
                          <MoreVertical className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => handleReveal(item)}>
                          <Eye className="mr-2 h-4 w-4" />
                          <span>Xem bí mật</span>
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => handleOpenEdit(item)}>
                          <Pencil className="mr-2 h-4 w-4" />
                          <span>Chỉnh sửa</span>
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive"
                          onClick={() => handleDeleteClick(item)}
                        >
                          <Trash2 className="mr-2 h-4 w-4" />
                          <span>Xóa khỏi két</span>
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>

                  {/* Badges */}
                  <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
                    <Badge variant="outline" className={`text-[10px] px-2 py-0 h-4 font-medium ${cfg.badgeColor}`}>
                      {cfg.label}
                    </Badge>
                    {item.drive_file_id && (
                      <Badge className="bg-teal-500/10 text-teal-600 dark:text-teal-400 border-teal-500/20 text-[10px] px-1.5 py-0 h-4 flex items-center space-x-1">
                        <Cloud className="h-2.5 w-2.5" />
                        <span>Google Drive</span>
                      </Badge>
                    )}
                  </div>

                  {/* Masked Preview */}
                  <div className="mt-3 rounded-lg border bg-muted/40 p-2 font-mono text-xs flex items-center justify-between">
                    <span className="text-muted-foreground truncate select-none">
                      {item.masked_preview}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleReveal(item)}
                      title="Giải mã & Xem bí mật"
                      className="text-xs text-primary hover:text-primary/80 font-sans font-medium flex items-center space-x-1 shrink-0 ml-2"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>Xem</span>
                    </button>
                  </div>

                  {/* Website link */}
                  {(() => {
                    const safeWebsiteUrl = getSafeExternalUrl(item.website_url, true);
                    if (!safeWebsiteUrl) return null;
                    return (
                      <div className="mt-2 text-xs truncate">
                        <a
                          href={safeWebsiteUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-muted-foreground hover:text-primary inline-flex items-center space-x-1"
                        >
                          <ExternalLink className="h-3 w-3" />
                          <span className="truncate">{item.website_url!.replace(/^https?:\/\//, "")}</span>
                        </a>
                      </div>
                    );
                  })()}
                </div>

                {/* Footer metadata */}
                <div className="pt-2 border-t flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>
                    {item.last_accessed_at ? (
                      <>Đã truy cập {formatSafeDate(item.last_accessed_at)}</>
                    ) : (
                      <>Tạo {formatSafeDate(item.created_at)}</>
                    )}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 px-2 text-xs space-x-1"
                    onClick={() => handleReveal(item)}
                  >
                    <Lock className="h-3 w-3 text-primary" />
                    <span>Mở khóa</span>
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* REVEAL SECRET MODAL (With 30s auto-hide countdown) */}
      <Dialog
        open={revealModalOpen}
        onOpenChange={(open) => {
          setRevealModalOpen(open);
          if (!open) {
            setRevealedSecret(null);
            setRevealedItem(null);
            setRevealCountdown(30);
          }
        }}
      >
        <DialogContent className="sm:max-w-[500px]">
          <DialogHeader>
            <div className="flex items-center justify-between gap-2 pr-8">
              <DialogTitle className="flex items-center space-x-2 min-w-0">
                <ShieldCheck className="h-5 w-5 text-emerald-500 shrink-0" />
                <span className="truncate">{revealedItem?.title}</span>
              </DialogTitle>
              <span className="text-xs font-bold text-amber-500 flex items-center space-x-1 bg-amber-500/10 px-2 py-0.5 rounded-full border border-amber-500/20 shrink-0 whitespace-nowrap">
                <Clock className="h-3 w-3" />
                <span>Ẩn sau {revealCountdown}s</span>
              </span>
            </div>
            <DialogDescription>
              Dữ liệu đã được giải mã trong RAM an toàn. Khuyến cáo không để màn hình lộ diện nơi công cộng.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2">
            {/* Username */}
            {revealedItem?.username_or_identifier && (
              <div className="rounded-lg border p-2.5 bg-muted/30 flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <span className="text-[10px] text-muted-foreground uppercase font-semibold block">
                    Tên người dùng / Email
                  </span>
                  <span className="text-sm font-medium break-all block">
                    {revealedItem.username_or_identifier}
                  </span>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Sao chép tên người dùng"
                  className="h-7 w-7 shrink-0"
                  onClick={() =>
                    handleCopySecret(
                      revealedItem.username_or_identifier!,
                      "username"
                    )
                  }
                >
                  {copiedKey === "username" ? (
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </Button>
              </div>
            )}

            {/* Password */}
            {revealedSecret?.password && (
              <div className="rounded-lg border p-2.5 bg-muted/30 flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <span className="text-[10px] text-muted-foreground uppercase font-semibold block">
                    Mật khẩu bí mật
                  </span>
                  <span className="text-sm font-mono font-bold tracking-wider text-emerald-600 dark:text-emerald-400 break-all block">
                    {revealedSecret.password}
                  </span>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Sao chép mật khẩu"
                  className="h-7 w-7 shrink-0"
                  onClick={() =>
                    handleCopySecret(revealedSecret.password!, "password")
                  }
                >
                  {copiedKey === "password" ? (
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </Button>
              </div>
            )}

            {/* Card Number */}
            {revealedSecret?.cardNumber && (
              <div className="rounded-lg border p-2.5 bg-muted/30 flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <span className="text-[10px] text-muted-foreground uppercase font-semibold block">
                    Số thẻ thanh toán
                  </span>
                  <span className="text-sm font-mono font-bold break-all block">
                    {revealedSecret.cardNumber}
                  </span>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Sao chép số thẻ"
                  className="h-7 w-7 shrink-0"
                  onClick={() =>
                    handleCopySecret(revealedSecret.cardNumber!, "cardNumber")
                  }
                >
                  {copiedKey === "cardNumber" ? (
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </Button>
              </div>
            )}

            {/* Card Expiry & CVV */}
            {(revealedSecret?.cardExpiry || revealedSecret?.cvv) && (
              <div className="grid grid-cols-2 gap-2">
                {revealedSecret.cardExpiry && (
                  <div className="rounded-lg border p-2 bg-muted/30 flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <span className="text-[10px] text-muted-foreground uppercase font-semibold block">
                        Hạn thẻ
                      </span>
                      <span className="text-sm font-mono font-bold break-all block">
                        {revealedSecret.cardExpiry}
                      </span>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Sao chép hạn thẻ"
                      className="h-7 w-7 shrink-0"
                      onClick={() => handleCopySecret(revealedSecret.cardExpiry!, "cardExpiry")}
                    >
                      {copiedKey === "cardExpiry" ? (
                        <Check className="h-3.5 w-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </Button>
                  </div>
                )}
                {revealedSecret.cvv && (
                  <div className="rounded-lg border p-2 bg-muted/30 flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <span className="text-[10px] text-muted-foreground uppercase font-semibold block">
                        Mã CVV
                      </span>
                      <span className="text-sm font-mono font-bold text-rose-500 break-all block">
                        {revealedSecret.cvv}
                      </span>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Sao chép mã CVV"
                      className="h-7 w-7 shrink-0"
                      onClick={() => handleCopySecret(revealedSecret.cvv!, "cvv")}
                    >
                      {copiedKey === "cvv" ? (
                        <Check className="h-3.5 w-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </Button>
                  </div>
                )}
              </div>
            )}

            {/* PIN */}
            {revealedSecret?.pin && (
              <div className="rounded-lg border p-2.5 bg-muted/30 flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <span className="text-[10px] text-muted-foreground uppercase font-semibold block">
                    Mã PIN bảo mật
                  </span>
                  <span className="text-sm font-mono font-bold text-amber-500 break-all block">
                    {revealedSecret.pin}
                  </span>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Sao chép mã PIN"
                  className="h-7 w-7 shrink-0"
                  onClick={() => handleCopySecret(revealedSecret.pin!, "pin")}
                >
                  {copiedKey === "pin" ? (
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </Button>
              </div>
            )}

            {/* Identity Number */}
            {revealedSecret?.idNumber && (
              <div className="rounded-lg border p-2.5 bg-muted/30 flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <span className="text-[10px] text-muted-foreground uppercase font-semibold block">
                    Số CCCD / Hộ chiếu
                  </span>
                  <span className="text-sm font-mono font-bold break-all block">
                    {revealedSecret.idNumber}
                  </span>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Sao chép số CCCD"
                  className="h-7 w-7 shrink-0"
                  onClick={() =>
                    handleCopySecret(revealedSecret.idNumber!, "idNumber")
                  }
                >
                  {copiedKey === "idNumber" ? (
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </Button>
              </div>
            )}

            {/* Seed Phrase */}
            {revealedSecret?.seedPhrase && (
              <div className="rounded-lg border p-2.5 bg-muted/30 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] text-muted-foreground uppercase font-semibold block">
                    Cụm từ khôi phục ví (Seed Phrase)
                  </span>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Sao chép cụm từ khôi phục"
                    className="h-7 w-7 shrink-0"
                    onClick={() =>
                      handleCopySecret(revealedSecret.seedPhrase!, "seed")
                    }
                  >
                    {copiedKey === "seed" ? (
                      <Check className="h-3.5 w-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </Button>
                </div>
                <p className="font-mono text-xs p-2 rounded bg-background border leading-relaxed break-words select-all">
                  {revealedSecret.seedPhrase}
                </p>
              </div>
            )}

            {/* Private Key */}
            {revealedSecret?.privateKey && (
              <div className="rounded-lg border p-2.5 bg-muted/30 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] text-muted-foreground uppercase font-semibold block">
                    Private Key / SSH Key
                  </span>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Sao chép khóa riêng tư"
                    className="h-7 w-7 shrink-0"
                    onClick={() =>
                      handleCopySecret(revealedSecret.privateKey!, "privkey")
                    }
                  >
                    {copiedKey === "privkey" ? (
                      <Check className="h-3.5 w-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </Button>
                </div>
                <p className="font-mono text-xs p-2 rounded bg-background border leading-relaxed break-all select-all">
                  {revealedSecret.privateKey}
                </p>
              </div>
            )}

            {/* Secret Note */}
            {revealedSecret?.secretNote && (
              <div className="rounded-lg border p-2.5 bg-muted/30 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] text-muted-foreground uppercase font-semibold block">
                    Nội dung ghi chú mật
                  </span>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Sao chép ghi chú mật"
                    className="h-7 w-7 shrink-0"
                    onClick={() => handleCopySecret(revealedSecret.secretNote!, "secretNote")}
                  >
                    {copiedKey === "secretNote" ? (
                      <Check className="h-3.5 w-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </Button>
                </div>
                <p className="text-xs whitespace-pre-wrap break-words leading-relaxed">
                  {revealedSecret.secretNote}
                </p>
              </div>
            )}

            {/* Custom Fields */}
            {revealedSecret?.customFields &&
              Object.keys(revealedSecret.customFields).length > 0 && (
                <div className="space-y-2">
                  {Object.entries(revealedSecret.customFields).map(([fieldKey, fieldVal]) => (
                    <div
                      key={fieldKey}
                      className="rounded-lg border p-2.5 bg-muted/30 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0 flex-1">
                        <span className="text-[10px] text-muted-foreground uppercase font-semibold block">
                          {fieldKey}
                        </span>
                        <span className="text-sm font-mono font-bold break-all block">
                          {fieldVal}
                        </span>
                      </div>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Sao chép ${fieldKey}`}
                        className="h-7 w-7 shrink-0"
                        onClick={() => handleCopySecret(fieldVal, `custom-${fieldKey}`)}
                      >
                        {copiedKey === `custom-${fieldKey}` ? (
                          <Check className="h-3.5 w-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </Button>
                    </div>
                  ))}
                </div>
              )}

            {/* Drive Link */}
            {(() => {
              const safeDriveUrl = getSafeExternalUrl(revealedItem?.file_url);
              if (!safeDriveUrl) return null;
              return (
                <div className="rounded-lg border p-2.5 bg-teal-500/10 border-teal-500/20 flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <span className="text-[10px] text-teal-600 dark:text-teal-400 uppercase font-semibold block">
                      Tệp đính kèm Google Drive
                    </span>
                    <span className="text-xs font-medium truncate block">
                      {revealedItem?.file_name || "Tài liệu bảo mật"}
                    </span>
                  </div>
                  <a
                    href={safeDriveUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-semibold text-teal-600 hover:underline flex items-center space-x-1 shrink-0"
                  >
                    <span>Mở Drive</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              );
            })()}
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setRevealModalOpen(false);
                setRevealedSecret(null);
                setRevealedItem(null);
              }}
            >
              Đóng & Khóa lại ngay
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Standalone Password Generator Modal */}
      <Dialog open={generatorOpen} onOpenChange={setGeneratorOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>Bộ tạo mật khẩu ngẫu nhiên Entropy cao</DialogTitle>
            <DialogDescription>
              Tạo mật khẩu an toàn theo tiêu chuẩn mật mã học để sử dụng cho mọi dịch vụ.
            </DialogDescription>
          </DialogHeader>
          <PasswordGenerator />
        </DialogContent>
      </Dialog>

      {/* Add / Edit Vault Item Modal */}
      <VaultItemModal
        open={modalOpen}
        onOpenChange={setModalOpen}
        itemToEdit={editingItem}
        projects={projects}
        onSave={onSaveItem}
      />

      {/* Vault E2E Backup / Restore & Password Manager CSV Import Modals */}
      <VaultEncryptedBackupModal
        open={backupModalOpen}
        onOpenChange={setBackupModalOpen}
        items={items}
        onRevealSecret={onRevealSecret}
      />

      <VaultEncryptedRestoreModal
        open={restoreModalOpen}
        onOpenChange={setRestoreModalOpen}
        existingItems={items}
        onSaveItem={onSaveItem}
      />

      <VaultCsvImportModal
        open={csvImportOpen}
        onOpenChange={setCsvImportOpen}
        existingItems={items}
        onSaveItem={onSaveItem}
      />

      {/* Google Drive Safe Delete Confirmation Modal */}
      {itemToDelete && (
        <DriveDeleteConfirmModal
          isOpen={deleteModalOpen}
          onOpenChange={setDeleteModalOpen}
          entityTypeLabel="Mục két sắt bảo mật"
          entityTitle={itemToDelete.title}
          attachedFiles={[
            {
              id: itemToDelete.drive_file_id || "",
              name: itemToDelete.file_name || "Tài liệu đính kèm",
              webViewLink: itemToDelete.file_url || undefined,
            },
          ]}
          onConfirm={handleDriveDeleteConfirm}
          onCancel={() => {
            setItemToDelete(null);
            setDeleteModalOpen(false);
          }}
        />
      )}
    </div>
  );
}

