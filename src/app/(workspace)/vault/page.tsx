"use client";

import { useState, useEffect, useMemo } from "react";
import { SecurityLockGuard, useAuthUser } from "@/features/auth";
import {
  getWorkspaceCache,
  setWorkspaceCache,
} from "@/lib/cache/workspace-cache";
import {
  useLocalPersistentState,
  DEMO_STORAGE_KEYS,
  peekStoredItem,
} from "@/lib/offline/local-persistence";
import { isLocalDemoMode } from "@/lib/demo-mode";
import { getProjectsAction } from "@/features/boards/actions";
import {
  VaultDashboard,
  getVaultItemsAction,
  saveVaultItemAction,
  deleteVaultItemAction,
  revealVaultSecretAction,
  SaveVaultItemInput,
  mergeVaultSecretsForSave,
} from "@/features/vault";
import { VaultItem, DecryptedVaultSecret, Project } from "@/types/database.types";
import { ShieldCheck, Lock, Key, ShieldAlert } from "lucide-react";
import { toast } from "sonner";

function generateDemoVaultItems(): VaultItem[] {
  return [];
}

const DEMO_SECRETS_MAP: Record<string, DecryptedVaultSecret> = {};

function computeDemoMaskedPreview(
  data: SaveVaultItemInput,
  mergedSecret: DecryptedVaultSecret,
  fallbackPreview?: string
): string {
  if (mergedSecret.cardNumber) {
    const clean = mergedSecret.cardNumber.replace(/\s+/g, "");
    return `•••• •••• •••• ${clean.slice(-4) || "••••"}`;
  }
  if (mergedSecret.idNumber) {
    return `CCCD ••••${mergedSecret.idNumber.slice(-4)}`;
  }
  if (mergedSecret.password) {
    return "•••••••••••• (Đã mã hóa AES-256)";
  }
  if (mergedSecret.privateKey) {
    return `••••${mergedSecret.privateKey.slice(-4)}`;
  }
  if (mergedSecret.seedPhrase) {
    return "12/24 Cụm từ khôi phục bí mật (Đã mã hóa AES-256)";
  }
  if (mergedSecret.secretNote) {
    return "Ghi chú riêng tư (Mã hóa AES-256-GCM)";
  }
  if (data.username_or_identifier) return data.username_or_identifier;
  if (data.file_name) return data.file_name;
  return "••••••••••••";
}

function VaultContent() {
  const isDemo = isLocalDemoMode();
  const { user } = useAuthUser();

  const cachedVault = useMemo(
    () =>
      !isDemo
        ? getWorkspaceCache<{
            items: VaultItem[];
            projects: Pick<Project, "id" | "name" | "color">[];
          }>(user?.id, "vault")
        : undefined,
    [isDemo, user?.id]
  );

  const [demoItems, setDemoItems] = useLocalPersistentState<VaultItem[]>(
    DEMO_STORAGE_KEYS.VAULT_ITEMS,
    () => (isDemo ? generateDemoVaultItems() : [])
  );
  const [prodItems, setProdItems] = useState<VaultItem[]>(() => cachedVault?.items ?? []);
  const items = isDemo ? demoItems : prodItems;
  const setItems = isDemo ? setDemoItems : setProdItems;

  const [demoSecrets, setDemoSecrets] = useLocalPersistentState<
    Record<string, DecryptedVaultSecret>
  >(DEMO_STORAGE_KEYS.VAULT_SECRETS, () => ({ ...DEMO_SECRETS_MAP }));
  const [projects, setProjects] = useState<Pick<Project, "id" | "name" | "color">[]>(
    () => cachedVault?.projects ?? []
  );

  useEffect(() => {
    if (isDemo) {
      const demoProjects = peekStoredItem<Project[]>(DEMO_STORAGE_KEYS.BOARDS_PROJECTS, []);
      setProjects(demoProjects.map((p) => ({ id: p.id, name: p.name, color: p.color })));
      return;
    }

    async function loadVault() {
      try {
        const [res, projRes] = await Promise.all([
          getVaultItemsAction(),
          getProjectsAction(),
        ]);
        const nextItems = res.success ? res.items || [] : [];
        const nextProjects =
          projRes.success && projRes.projects
            ? projRes.projects.map((p) => ({ id: p.id, name: p.name, color: p.color }))
            : [];
        if (res.success) {
          setProdItems(nextItems);
        } else if (res.error) {
          toast.error(res.error);
        }
        if (projRes.success && projRes.projects) {
          setProjects(nextProjects);
        }
        if (res.success) {
          setWorkspaceCache(user?.id, "vault", {
            items: nextItems,
            projects: nextProjects,
          });
        }
      } catch {
        toast.error("Không thể tải dữ liệu Két sắt bảo mật.");
      }
    }

    loadVault();
  }, [isDemo, user?.id]);

  const handleSaveItem = async (
    data: SaveVaultItemInput,
    itemId?: string
  ): Promise<boolean> => {
    if (isDemo) {
      const targetId = itemId || `vault-${Date.now()}`;
      const existingItem = itemId ? items.find((i) => i.id === itemId) : undefined;
      const existingSecret = demoSecrets[targetId] || {};
      const mergedSecret = mergeVaultSecretsForSave(
        data.category,
        existingSecret,
        data,
        data.clear_secret_fields
      );

      setDemoSecrets((prev) => ({ ...prev, [targetId]: mergedSecret }));

      const nextItem: VaultItem = {
        id: targetId,
        user_id: "demo-user",
        project_id: data.project_id || null,
        title: data.title,
        category: data.category,
        username_or_identifier: data.username_or_identifier || null,
        website_url: data.website_url || null,
        encrypted_payload: existingItem?.encrypted_payload || "LOCAL_AES_ENCRYPTED",
        masked_preview: computeDemoMaskedPreview(data, mergedSecret, existingItem?.masked_preview),
        drive_file_id: data.drive_file_id || null,
        file_url: data.file_url || null,
        file_name: data.file_name || null,
        is_favorite: data.is_favorite,
        last_accessed_at: existingItem?.last_accessed_at || null,
        created_at: existingItem?.created_at || new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      if (itemId) {
        setItems((prev) => prev.map((i) => (i.id === itemId ? nextItem : i)));
        toast.success("Đã cập nhật mục bảo mật thành công!");
      } else {
        setItems((prev) => [nextItem, ...prev]);
        toast.success("Đã mã hóa và lưu mục bảo mật mới!");
      }
      return true;
    }

    try {
      const res = await saveVaultItemAction(data, itemId);
      if (res.success && res.item) {
        if (itemId) {
          setItems((prev) => prev.map((i) => (i.id === itemId ? res.item! : i)));
          toast.success("Đã cập nhật mục bảo mật thành công!");
        } else {
          setItems((prev) => [res.item!, ...prev]);
          toast.success("Đã mã hóa và lưu mục bảo mật mới!");
        }
        return true;
      } else {
        toast.error(res.error || "Không thể lưu mục bảo mật.");
        return false;
      }
    } catch {
      toast.error("Lỗi khi xử lý lưu mục bảo mật.");
      return false;
    }
  };

  const handleDeleteItem = async (itemId: string, deleteFromDrive: boolean) => {
    if (isDemo) {
      setItems((prev) => prev.filter((i) => i.id !== itemId));
      setDemoSecrets((prev) => {
        const next = { ...prev };
        delete next[itemId];
        return next;
      });
      toast.success(
        deleteFromDrive
          ? "Đã xóa mục bảo mật và tệp đính kèm trên Google Drive!"
          : "Đã xóa mục bảo mật khỏi két sắt!"
      );
      return;
    }

    try {
      const res = await deleteVaultItemAction(itemId, deleteFromDrive);
      if (res.success) {
        setItems((prev) => prev.filter((i) => i.id !== itemId));
        toast.success(
          deleteFromDrive
            ? "Đã xóa mục bảo mật và tệp đính kèm trên Google Drive!"
            : "Đã xóa mục bảo mật khỏi két sắt!"
        );
      } else {
        toast.error(res.error || "Không thể xóa mục bảo mật.");
      }
    } catch {
      toast.error("Lỗi kết nối khi xóa mục bảo mật.");
    }
  };

  const handleRevealSecret = async (
    itemId: string
  ): Promise<DecryptedVaultSecret | null> => {
    if (isDemo) {
      const found = demoSecrets[itemId];
      if (found) {
        setItems((prev) =>
          prev.map((i) =>
            i.id === itemId ? { ...i, last_accessed_at: new Date().toISOString() } : i
          )
        );
        return found;
      }
      toast.error("Không tìm thấy dữ liệu bí mật cho mục demo này.");
      return null;
    }

    try {
      const res = await revealVaultSecretAction(itemId);
      if (res.success && res.secret) {
        setItems((prev) =>
          prev.map((i) =>
            i.id === itemId ? { ...i, last_accessed_at: new Date().toISOString() } : i
          )
        );
        return res.secret;
      }
      toast.error(res.error || "Không thể giải mã mục bảo mật.");
      return null;
    } catch {
      toast.error("Lỗi kết nối khi giải mã mục bảo mật.");
      return null;
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto animate-in fade-in-50 duration-200">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
              Encrypted Vault
            </h1>
            <span className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              <span>AES-256-GCM 128-bit</span>
            </span>
          </div>
          <p className="text-muted-foreground mt-1 text-sm">
            Lưu trữ an toàn mật khẩu, thẻ ngân hàng, tài liệu cá nhân và khóa API. Dữ liệu chỉ giải mã trong RAM khi đã mở khóa PIN/WebAuthn.
          </p>
        </div>
      </div>

      {/* Security Banner */}
      <div className="rounded-xl border bg-gradient-to-r from-primary/10 via-primary/5 to-transparent p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center space-x-3">
          <div className="h-9 w-9 rounded-lg bg-primary/20 text-primary flex items-center justify-center shrink-0">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-primary">
              Cơ chế bảo vệ 2 tầng chủ động
            </h4>
            <p className="text-xs text-muted-foreground">
              Tự động ẩn mật khẩu sau 30 giây khi bấm xem và cảnh báo dọn dẹp clipboard sau khi sao chép.
            </p>
          </div>
        </div>

        <div className="text-xs text-muted-foreground bg-background/60 px-3 py-1.5 rounded-lg border font-mono">
          Khóa Master: 256-bit Hex Key
        </div>
      </div>

      {/* Vault Dashboard Component */}
      <VaultDashboard
        items={items}
        projects={projects}
        onSaveItem={handleSaveItem}
        onDeleteItem={handleDeleteItem}
        onRevealSecret={handleRevealSecret}
      />
    </div>
  );
}

export default function VaultPage() {
  return (
    <SecurityLockGuard moduleName="Két sắt bảo mật" moduleKey="vault">
      <VaultContent />
    </SecurityLockGuard>
  );
}
