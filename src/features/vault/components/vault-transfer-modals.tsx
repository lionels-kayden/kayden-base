"use client";

import React, { useMemo, useRef, useState } from "react";
import { DecryptedVaultSecret, VaultItem } from "@/types/database.types";
import { SaveVaultItemInput } from "../schemas";
import {
  buildVaultDuplicateKey,
  decryptVaultBackupE2E,
  encryptVaultBackupE2E,
  mapPlainBackupEntryToSaveInput,
  parsePasswordManagerCsv,
  VaultBackupPlainEntry,
} from "../utils/vault-crypto-backup";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Download, Loader2, Shield, Upload, AlertTriangle } from "lucide-react";
import { toast } from "sonner";

interface VaultBackupModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: VaultItem[];
  onRevealSecret: (itemId: string) => Promise<DecryptedVaultSecret | null>;
}

export function VaultEncryptedBackupModal({
  open,
  onOpenChange,
  items,
  onRevealSecret,
}: VaultBackupModalProps) {
  const [passphrase, setPassphrase] = useState("");
  const [confirmPass, setConfirmPass] = useState("");
  const [isExporting, setIsExporting] = useState(false);

  const handleExport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (passphrase.length < 8) {
      toast.error("Mật khẩu sao lưu phải có ít nhất 8 ký tự.");
      return;
    }
    if (passphrase !== confirmPass) {
      toast.error("Mật khẩu xác nhận không khớp.");
      return;
    }
    if (items.length === 0) {
      toast.info("Vault đang trống, chưa có dữ liệu để sao lưu.");
      return;
    }

    setIsExporting(true);
    try {
      const entries: VaultBackupPlainEntry[] = [];
      for (const item of items) {
        const secret = (await onRevealSecret(item.id)) || {};
        entries.push({
          title: item.title,
          category: item.category,
          username_or_identifier: item.username_or_identifier,
          website_url: item.website_url,
          is_favorite: item.is_favorite,
          secret,
        });
      }

      const envelope = await encryptVaultBackupE2E(entries, passphrase);
      const blob = new Blob([JSON.stringify(envelope, null, 2)], {
        type: "application/json;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `vault-e2e-backup-${new Date().toISOString().slice(0, 10)}.vault.enc.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);

      toast.success(`Đã mã hóa E2E và xuất ${entries.length} mục Vault!`);
      setPassphrase("");
      setConfirmPass("");
      onOpenChange(false);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Lỗi mã hóa sao lưu Vault.");
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base font-bold flex items-center gap-2">
            <Shield className="h-4 w-4 text-emerald-500" />
            <span>Sao Lưu Vault Mã Hóa End-to-End</span>
          </DialogTitle>
          <DialogDescription className="text-xs">
            Toàn bộ {items.length} mục bí mật sẽ được mã hóa bằng PBKDF2-SHA256 (250.000 vòng) + AES-256-GCM ngay trên trình duyệt. Hãy lưu giữ kỹ mật khẩu này.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleExport} className="space-y-3 py-1">
          <div className="space-y-1">
            <Label className="text-xs font-semibold">Mật khẩu mã hóa bản sao lưu (tối thiểu 8 ký tự)</Label>
            <Input
              type="password"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              placeholder="Nhập mật khẩu chủ..."
              required
              minLength={8}
              className="h-9 text-xs"
            />
          </div>

          <div className="space-y-1">
            <Label className="text-xs font-semibold">Nhập lại mật khẩu</Label>
            <Input
              type="password"
              value={confirmPass}
              onChange={(e) => setConfirmPass(e.target.value)}
              placeholder="Xác nhận mật khẩu..."
              required
              minLength={8}
              className="h-9 text-xs"
            />
          </div>

          <DialogFooter className="pt-2 gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Hủy
            </Button>
            <Button type="submit" disabled={isExporting} className="gap-1.5">
              {isExporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
              <span>Xuất tệp .vault.enc.json</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface VaultRestoreModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existingItems: VaultItem[];
  onSaveItem: (data: SaveVaultItemInput, itemId?: string) => Promise<boolean | void>;
}

export function VaultEncryptedRestoreModal({
  open,
  onOpenChange,
  existingItems,
  onSaveItem,
}: VaultRestoreModalProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [rawJson, setRawJson] = useState("");
  const [fileName, setFileName] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [isRestoring, setIsRestoring] = useState(false);

  const handleRestore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rawJson.trim()) {
      toast.error("Vui lòng chọn tệp sao lưu .vault.enc.json.");
      return;
    }

    setIsRestoring(true);
    try {
      const entries = await decryptVaultBackupE2E(rawJson, passphrase);
      const existingKeys = new Set(existingItems.map((it) => buildVaultDuplicateKey(it)));

      let imported = 0;
      let skipped = 0;
      for (const entry of entries) {
        const key = buildVaultDuplicateKey(entry);
        if (existingKeys.has(key)) {
          skipped++;
          continue;
        }
        existingKeys.add(key);
        const input = mapPlainBackupEntryToSaveInput(entry);
        const res = await onSaveItem(input);
        if (res !== false) imported++;
      }

      toast.success(
        skipped > 0
          ? `Đã khôi phục ${imported} mục Vault (bỏ qua ${skipped} mục trùng lặp).`
          : `Đã khôi phục ${imported} mục Vault thành công!`
      );
      setRawJson("");
      setFileName("");
      setPassphrase("");
      onOpenChange(false);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Không thể giải mã tệp sao lưu.");
    } finally {
      setIsRestoring(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base font-bold flex items-center gap-2">
            <Shield className="h-4 w-4 text-primary" />
            <span>Khôi Phục Vault Từ Bản Sao Lưu Mã Hóa</span>
          </DialogTitle>
          <DialogDescription className="text-xs">
            Giải mã tệp `.vault.enc.json` ngay trên thiết bị và tự động bỏ qua các mục đã tồn tại.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleRestore} className="space-y-3 py-1">
          <div className="space-y-1">
            <Label className="text-xs font-semibold">Tệp sao lưu (.vault.enc.json)</Label>
            <input
              ref={fileRef}
              type="file"
              accept=".json"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                setFileName(file.name);
                setRawJson(await file.text());
                e.currentTarget.value = "";
              }}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => fileRef.current?.click()}
              className="w-full justify-start gap-1.5 text-xs h-9"
            >
              <Upload className="h-3.5 w-3.5" />
              <span className="truncate">{fileName || "Chọn tệp .vault.enc.json..."}</span>
            </Button>
          </div>

          <div className="space-y-1">
            <Label className="text-xs font-semibold">Mật khẩu giải mã</Label>
            <Input
              type="password"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              placeholder="Nhập mật khẩu lúc sao lưu..."
              required
              className="h-9 text-xs"
            />
          </div>

          <DialogFooter className="pt-2 gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Hủy
            </Button>
            <Button type="submit" disabled={isRestoring || !rawJson} className="gap-1.5">
              {isRestoring && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Giải mã &amp; Khôi phục</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface VaultCsvImportModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existingItems: VaultItem[];
  onSaveItem: (data: SaveVaultItemInput, itemId?: string) => Promise<boolean | void>;
}

export function VaultCsvImportModal({
  open,
  onOpenChange,
  existingItems,
  onSaveItem,
}: VaultCsvImportModalProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [rawCsv, setRawCsv] = useState("");
  const [fileName, setFileName] = useState("");
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [isImporting, setIsImporting] = useState(false);

  const parsedItems = useMemo(
    () => parsePasswordManagerCsv(rawCsv, existingItems),
    [rawCsv, existingItems]
  );

  const itemsToImport = useMemo(
    () => parsedItems.filter((item) => !(skipDuplicates && item.isDuplicate)),
    [parsedItems, skipDuplicates]
  );

  const handleImport = async () => {
    if (itemsToImport.length === 0) {
      toast.info("Không có mục mới nào để nhập.");
      return;
    }

    setIsImporting(true);
    try {
      let ok = 0;
      for (const entry of itemsToImport.slice(0, 150)) {
        const res = await onSaveItem(entry.input);
        if (res !== false) ok++;
      }
      toast.success(`Đã nhập ${ok} mục mật khẩu vào Vault!`);
      setRawCsv("");
      setFileName("");
      onOpenChange(false);
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-base font-bold flex items-center gap-2">
            <Upload className="h-4 w-4 text-primary" />
            <span>Nhập Mật Khẩu Từ Chrome / Edge / Bitwarden (CSV)</span>
          </DialogTitle>
          <DialogDescription className="text-xs">
            Tải tệp `.csv` xuất từ trình quản lý mật khẩu để mã hóa AES-256-GCM và đưa vào Vault (tối đa 150 mục/lần).
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              setFileName(file.name);
              setRawCsv(await file.text());
              e.currentTarget.value = "";
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => fileRef.current?.click()}
            className="w-full justify-start gap-1.5 text-xs h-9"
          >
            <Upload className="h-3.5 w-3.5" />
            <span className="truncate">{fileName || "Chọn tệp CSV (Chrome / Bitwarden)..."}</span>
          </Button>

          {parsedItems.length > 0 && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <Badge variant="outline" className="text-xs">
                    Định dạng: {parsedItems[0].sourceFormat.toUpperCase()}
                  </Badge>
                  <Badge variant="secondary" className="text-xs">
                    Sẽ nhập: {itemsToImport.length} / {parsedItems.length}
                  </Badge>
                </div>
                <label className="inline-flex items-center gap-1.5 cursor-pointer text-xs">
                  <input
                    type="checkbox"
                    checked={skipDuplicates}
                    onChange={(e) => setSkipDuplicates(e.target.checked)}
                  />
                  <span>Bỏ qua mục trùng</span>
                </label>
              </div>

              <div className="max-h-52 overflow-auto rounded-lg border divide-y text-xs">
                {parsedItems.slice(0, 150).map((it, i) => (
                  <div
                    key={`${it.duplicateKey}-${i}`}
                    className={`px-3 py-2 flex items-center justify-between gap-2 ${
                      skipDuplicates && it.isDuplicate ? "opacity-50" : ""
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="font-semibold truncate">{it.input.title}</p>
                      <p className="text-[11px] text-muted-foreground truncate">
                        {it.input.username_or_identifier || it.input.website_url || "Không có username"}
                      </p>
                    </div>
                    {it.isDuplicate ? (
                      <Badge variant="outline" className="text-[10px] text-amber-600 border-amber-500/40 shrink-0">
                        <AlertTriangle className="h-2.5 w-2.5 mr-1" />
                        Trùng
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-[10px] text-emerald-600 border-emerald-500/40 shrink-0">
                        Mới
                      </Badge>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Hủy
          </Button>
          <Button
            type="button"
            onClick={handleImport}
            disabled={isImporting || itemsToImport.length === 0}
            className="gap-1.5"
          >
            {isImporting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>Nhập {itemsToImport.length} mục</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
