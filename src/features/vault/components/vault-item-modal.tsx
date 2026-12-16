"use client";

import { useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { PasswordGenerator } from "./password-generator";
import { SaveVaultItemInput, type VaultSecretFieldKey } from "../schemas";
import { VaultItem, VaultCategory, Project } from "@/types/database.types";
import {
  Key,
  CreditCard,
  FileText,
  Coins,
  Terminal,
  Lock,
  Eye,
  EyeOff,
  Sparkles,
  Star,
  Loader2,
  FolderGit2,
  Upload,
  Plus,
  Trash2,
} from "lucide-react";
import { uploadWorkspaceFileToDriveAction } from "@/features/integrations/drive-upload-action";
import { toast } from "sonner";

interface VaultItemModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  itemToEdit?: VaultItem | null;
  projects?: Pick<Project, "id" | "name" | "color">[];
  onSave: (data: SaveVaultItemInput, itemId?: string) => Promise<boolean | void>;
}

export function VaultItemModal({
  open,
  onOpenChange,
  itemToEdit,
  projects = [],
  onSave,
}: VaultItemModalProps) {
  const [loading, setLoading] = useState(false);
  const [isUploadingDoc, setIsUploadingDoc] = useState(false);
  const [showPassGen, setShowPassGen] = useState(false);
  const [showPasswordText, setShowPasswordText] = useState(false);

  // Form states
  const [title, setTitle] = useState(itemToEdit?.title || "");
  const [category, setCategory] = useState<VaultCategory>(
    itemToEdit?.category || "login"
  );
  const [usernameOrId, setUsernameOrId] = useState(
    itemToEdit?.username_or_identifier || ""
  );
  const [websiteUrl, setWebsiteUrl] = useState(itemToEdit?.website_url || "");

  // Secret states
  const [secretPassword, setSecretPassword] = useState("");
  const [secretPin, setSecretPin] = useState("");
  const [secretCvv, setSecretCvv] = useState("");
  const [secretCardNumber, setSecretCardNumber] = useState("");
  const [secretCardExpiry, setSecretCardExpiry] = useState("");
  const [secretIdNumber, setSecretIdNumber] = useState("");
  const [secretSeedPhrase, setSecretSeedPhrase] = useState("");
  const [secretPrivateKey, setSecretPrivateKey] = useState("");
  const [secretNote, setSecretNote] = useState("");
  const [customFields, setCustomFields] = useState<Array<{ key: string; value: string }>>([]);
  const [clearedFields, setClearedFields] = useState<Set<VaultSecretFieldKey>>(new Set());

  const toggleClearField = (field: VaultSecretFieldKey, clearInput: () => void) => {
    setClearedFields((prev) => {
      const next = new Set(prev);
      if (next.has(field)) {
        next.delete(field);
      } else {
        next.add(field);
        clearInput();
      }
      return next;
    });
  };

  const unmarkClearedField = (field: VaultSecretFieldKey) => {
    setClearedFields((prev) => {
      if (!prev.has(field)) return prev;
      const next = new Set(prev);
      next.delete(field);
      return next;
    });
  };

  const renderClearToggle = (field: VaultSecretFieldKey, clearInput: () => void) => {
    if (!itemToEdit) return null;
    const isMarked = clearedFields.has(field);
    return (
      <button
        type="button"
        onClick={() => toggleClearField(field, clearInput)}
        className={`text-[11px] font-medium transition-colors ${
          isMarked
            ? "text-rose-600 dark:text-rose-400 underline"
            : "text-muted-foreground hover:text-rose-600"
        }`}
      >
        {isMarked ? "Đã đánh dấu xóa (Hoàn tác)" : "Xóa giá trị cũ"}
      </button>
    );
  };

  // Drive & other fields
  const [driveFileId, setDriveFileId] = useState(itemToEdit?.drive_file_id || "");
  const [fileName, setFileName] = useState(itemToEdit?.file_name || "");
  const [fileUrl, setFileUrl] = useState(itemToEdit?.file_url || "");
  const [isFavorite, setIsFavorite] = useState(itemToEdit?.is_favorite || false);
  const [projectId, setProjectId] = useState(itemToEdit?.project_id || "");

  // Sync form fields whenever modal opens or itemToEdit changes (Radix does not fire onOpenChange on programmatic open)
  useEffect(() => {
    if (!open) return;
    if (itemToEdit) {
      setTitle(itemToEdit.title);
      setCategory(itemToEdit.category);
      setUsernameOrId(itemToEdit.username_or_identifier || "");
      setWebsiteUrl(itemToEdit.website_url || "");
      setDriveFileId(itemToEdit.drive_file_id || "");
      setFileName(itemToEdit.file_name || "");
      setFileUrl(itemToEdit.file_url || "");
      setIsFavorite(itemToEdit.is_favorite || false);
      setProjectId(itemToEdit.project_id || "");
      // Sensitive fields are preserved server-side if left blank when editing
      setSecretPassword("");
      setSecretPin("");
      setSecretCvv("");
      setSecretCardNumber("");
      setSecretCardExpiry("");
      setSecretIdNumber("");
      setSecretSeedPhrase("");
      setSecretPrivateKey("");
      setSecretNote("");
    } else {
      setTitle("");
      setCategory("login");
      setUsernameOrId("");
      setWebsiteUrl("");
      setSecretPassword("");
      setSecretPin("");
      setSecretCvv("");
      setSecretCardNumber("");
      setSecretCardExpiry("");
      setSecretIdNumber("");
      setSecretSeedPhrase("");
      setSecretPrivateKey("");
      setSecretNote("");
      setDriveFileId("");
      setFileName("");
      setFileUrl("");
      setIsFavorite(false);
      setProjectId("");
    }
    setCustomFields([]);
    setClearedFields(new Set());
    setShowPassGen(false);
    setShowPasswordText(false);
  }, [open, itemToEdit]);

  const handleOpenChange = (newOpen: boolean) => {
    onOpenChange(newOpen);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    const trimmedUrl = websiteUrl.trim();
    const normalizedWebsiteUrl =
      trimmedUrl && !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmedUrl)
        ? `https://${trimmedUrl}`
        : trimmedUrl;

    const customFieldsRecord: Record<string, string> = {};
    for (const entry of customFields) {
      const k = entry.key.trim();
      const v = entry.value.trim();
      if (k && v) {
        customFieldsRecord[k] = v;
      }
    }

    setLoading(true);
    try {
      const ok = await onSave(
        {
          title: title.trim(),
          category,
          username_or_identifier: usernameOrId.trim() || null,
          website_url: normalizedWebsiteUrl || null,
          secret_password: secretPassword || null,
          secret_pin: secretPin || null,
          secret_cvv: secretCvv || null,
          secret_card_number: secretCardNumber || null,
          secret_card_expiry: secretCardExpiry || null,
          secret_id_number: secretIdNumber || null,
          secret_seed_phrase: secretSeedPhrase || null,
          secret_private_key: secretPrivateKey || null,
          secret_note: secretNote || null,
          custom_fields:
            Object.keys(customFieldsRecord).length > 0 ? customFieldsRecord : undefined,
          clear_secret_fields: clearedFields.size > 0 ? Array.from(clearedFields) : undefined,
          drive_file_id: driveFileId || null,
          file_name: fileName || null,
          file_url: fileUrl || null,
          is_favorite: isFavorite,
          project_id: projectId || null,
        },
        itemToEdit?.id
      );
      if (ok !== false) {
        onOpenChange(false);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[620px] max-h-[90vh] overflow-y-auto">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>
              {itemToEdit ? "Chỉnh sửa mục bảo mật" : "Thêm mục bảo mật mới"}
            </DialogTitle>
            <DialogDescription>
              Dữ liệu bí mật sẽ được mã hóa chuẩn quân đội AES-256-GCM trước khi lưu trữ.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 py-4">
            {/* Title & Category */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="vault-title">
                  Tiêu đề định danh <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="vault-title"
                  placeholder="VD: Google Workspace, Thẻ Techcombank..."
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label>Phân loại mục</Label>
                <Select
                  value={category}
                  onValueChange={(val) => setCategory(val as VaultCategory)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="login">Tài khoản & Mật khẩu</SelectItem>
                    <SelectItem value="bank_card">Thẻ ngân hàng & Tín dụng</SelectItem>
                    <SelectItem value="identity_doc">Căn cước & Hộ chiếu (CCCD)</SelectItem>
                    <SelectItem value="crypto_seed">Ví Crypto (12/24 Seed Phrase)</SelectItem>
                    <SelectItem value="api_ssh_key">Khóa API & SSH Server Key</SelectItem>
                    <SelectItem value="secure_note">Ghi chú mật (Second Brain)</SelectItem>
                    <SelectItem value="contract_pdf">Hợp đồng & Drive File bí mật</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* DYNAMIC FIELDS ACCORDING TO CATEGORY */}

            {/* 1. LOGIN */}
            {category === "login" && (
              <div className="space-y-3 rounded-xl border bg-muted/20 p-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="vault-username">Tên đăng nhập / Email</Label>
                    <Input
                      id="vault-username"
                      placeholder="admin@example.com"
                      value={usernameOrId}
                      onChange={(e) => setUsernameOrId(e.target.value)}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="vault-url">Website / Ứng dụng</Label>
                    <Input
                      id="vault-url"
                      placeholder="https://app.example.com"
                      value={websiteUrl}
                      onChange={(e) => setWebsiteUrl(e.target.value)}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <Label htmlFor="vault-password">
                      Mật khẩu bí mật {itemToEdit && "(Để trống nếu không đổi)"}
                    </Label>
                    <div className="flex items-center gap-3">
                      {renderClearToggle("password", () => setSecretPassword(""))}
                      <button
                        type="button"
                        onClick={() => setShowPassGen(!showPassGen)}
                        className="text-xs text-primary font-medium hover:underline flex items-center space-x-1"
                      >
                        <Sparkles className="h-3 w-3" />
                        <span>{showPassGen ? "Ẩn bộ tạo" : "Tạo mật khẩu mạnh"}</span>
                      </button>
                    </div>
                  </div>
                  <div className="relative">
                    <Input
                      id="vault-password"
                      type={showPasswordText ? "text" : "password"}
                      disabled={clearedFields.has("password")}
                      placeholder={
                        clearedFields.has("password")
                          ? "Sẽ xóa mật khẩu cũ khi lưu"
                          : itemToEdit
                            ? "•••••••••••• (Không đổi)"
                            : "Nhập mật khẩu bí mật..."
                      }
                      value={secretPassword}
                      onChange={(e) => {
                        unmarkClearedField("password");
                        setSecretPassword(e.target.value);
                      }}
                      className="pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPasswordText(!showPasswordText)}
                      aria-label="Hiện/ẩn mật khẩu"
                      title="Hiện/ẩn mật khẩu"
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    >
                      {showPasswordText ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                {showPassGen && (
                  <PasswordGenerator
                    onSelectPassword={(pwd) => {
                      unmarkClearedField("password");
                      setSecretPassword(pwd);
                      setShowPasswordText(true);
                      setShowPassGen(false);
                    }}
                  />
                )}
              </div>
            )}

            {/* 2. BANK CARD */}
            {category === "bank_card" && (
              <div className="space-y-3 rounded-xl border bg-muted/20 p-3.5">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="vault-card-num">
                      Số thẻ (16 hoặc 19 chữ số) {itemToEdit && "(Để trống nếu không đổi)"}
                    </Label>
                    {renderClearToggle("cardNumber", () => setSecretCardNumber(""))}
                  </div>
                  <Input
                    id="vault-card-num"
                    disabled={clearedFields.has("cardNumber")}
                    placeholder={
                      clearedFields.has("cardNumber")
                        ? "Sẽ xóa số thẻ cũ khi lưu"
                        : itemToEdit
                          ? "•••• •••• •••• •••• (Không đổi)"
                          : "4111 2222 3333 4444"
                    }
                    value={secretCardNumber}
                    onChange={(e) => {
                      unmarkClearedField("cardNumber");
                      setSecretCardNumber(e.target.value);
                    }}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="vault-card-holder">Tên in trên thẻ</Label>
                    <Input
                      id="vault-card-holder"
                      placeholder="NGUYEN VAN A"
                      value={usernameOrId}
                      onChange={(e) => setUsernameOrId(e.target.value)}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-1">
                      <Label htmlFor="vault-card-exp">
                        Hạn thẻ (MM/YY)
                      </Label>
                      {renderClearToggle("cardExpiry", () => setSecretCardExpiry(""))}
                    </div>
                    <Input
                      id="vault-card-exp"
                      disabled={clearedFields.has("cardExpiry")}
                      placeholder={clearedFields.has("cardExpiry") ? "Sẽ xóa khi lưu" : "12/28"}
                      value={secretCardExpiry}
                      onChange={(e) => {
                        unmarkClearedField("cardExpiry");
                        setSecretCardExpiry(e.target.value);
                      }}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-1">
                      <Label htmlFor="vault-card-cvv">
                        Mã CVV / CVC
                      </Label>
                      {renderClearToggle("cvv", () => setSecretCvv(""))}
                    </div>
                    <Input
                      id="vault-card-cvv"
                      type="password"
                      disabled={clearedFields.has("cvv")}
                      placeholder={
                        clearedFields.has("cvv")
                          ? "Sẽ xóa khi lưu"
                          : itemToEdit
                            ? "••• (Không đổi)"
                            : "888"
                      }
                      maxLength={4}
                      value={secretCvv}
                      onChange={(e) => {
                        unmarkClearedField("cvv");
                        setSecretCvv(e.target.value);
                      }}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="vault-card-pin">
                      Mã PIN ATM / Smart OTP {itemToEdit && "(Để trống nếu không đổi)"}
                    </Label>
                    {renderClearToggle("pin", () => setSecretPin(""))}
                  </div>
                  <Input
                    id="vault-card-pin"
                    type="password"
                    disabled={clearedFields.has("pin")}
                    placeholder={
                      clearedFields.has("pin")
                        ? "Sẽ xóa mã PIN cũ khi lưu"
                        : itemToEdit
                          ? "•••••• (Không đổi)"
                          : "6 chữ số PIN bí mật"
                    }
                    value={secretPin}
                    onChange={(e) => {
                      unmarkClearedField("pin");
                      setSecretPin(e.target.value);
                    }}
                  />
                </div>
              </div>
            )}

            {/* 3. IDENTITY DOC */}
            {category === "identity_doc" && (
              <div className="space-y-3 rounded-xl border bg-muted/20 p-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor="vault-id-num">
                        Số CCCD / Hộ chiếu {itemToEdit && "(Để trống nếu không đổi)"}
                      </Label>
                      {renderClearToggle("idNumber", () => setSecretIdNumber(""))}
                    </div>
                    <Input
                      id="vault-id-num"
                      disabled={clearedFields.has("idNumber")}
                      placeholder={
                        clearedFields.has("idNumber")
                          ? "Sẽ xóa số CCCD cũ khi lưu"
                          : itemToEdit
                            ? "•••••••• (Không đổi)"
                            : "001099******"
                      }
                      value={secretIdNumber}
                      onChange={(e) => {
                        unmarkClearedField("idNumber");
                        setSecretIdNumber(e.target.value);
                      }}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="vault-id-name">Họ và tên chủ sở hữu</Label>
                    <Input
                      id="vault-id-name"
                      placeholder="Nguyễn Văn A"
                      value={usernameOrId}
                      onChange={(e) => setUsernameOrId(e.target.value)}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="vault-id-notes">
                      Ngày cấp, Nơi cấp &amp; Chi tiết {itemToEdit && "(Để trống nếu không đổi)"}
                    </Label>
                    {renderClearToggle("secretNote", () => setSecretNote(""))}
                  </div>
                  <Textarea
                    id="vault-id-notes"
                    disabled={clearedFields.has("secretNote")}
                    placeholder={
                      clearedFields.has("secretNote")
                        ? "Sẽ xóa ghi chú cũ khi lưu"
                        : "VD: Cấp ngày 15/05/2023 tại Cục CS QLHC về TTXH..."
                    }
                    rows={2}
                    value={secretNote}
                    onChange={(e) => {
                      unmarkClearedField("secretNote");
                      setSecretNote(e.target.value);
                    }}
                  />
                </div>
              </div>
            )}

            {/* 4. CRYPTO SEED */}
            {category === "crypto_seed" && (
              <div className="space-y-3 rounded-xl border bg-muted/20 p-3.5">
                <div className="space-y-1.5">
                  <Label htmlFor="vault-crypto-name">Ví / Mạng Blockchain</Label>
                  <Input
                    id="vault-crypto-name"
                    placeholder="VD: MetaMask Chính, Phantom Solana, Ledger Trezor..."
                    value={usernameOrId}
                    onChange={(e) => setUsernameOrId(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="vault-seed-phrase">
                      Cụm từ khôi phục bí mật (12 hoặc 24 Seed Words) {itemToEdit && "(Để trống nếu không đổi)"}
                    </Label>
                    {renderClearToggle("seedPhrase", () => setSecretSeedPhrase(""))}
                  </div>
                  <Textarea
                    id="vault-seed-phrase"
                    disabled={clearedFields.has("seedPhrase")}
                    placeholder={
                      clearedFields.has("seedPhrase")
                        ? "Sẽ xóa cụm từ khôi phục cũ khi lưu"
                        : "apple banana cherry dog elephant fish grape house ice jacket kite lion..."
                    }
                    rows={3}
                    className="font-mono text-xs"
                    value={secretSeedPhrase}
                    onChange={(e) => {
                      unmarkClearedField("seedPhrase");
                      setSecretSeedPhrase(e.target.value);
                    }}
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="vault-priv-key">
                      Khóa riêng tư (Private Key - tùy chọn) {itemToEdit && "(Để trống nếu không đổi)"}
                    </Label>
                    {renderClearToggle("privateKey", () => setSecretPrivateKey(""))}
                  </div>
                  <Input
                    id="vault-priv-key"
                    type="password"
                    disabled={clearedFields.has("privateKey")}
                    placeholder={
                      clearedFields.has("privateKey")
                        ? "Sẽ xóa khóa riêng tư cũ khi lưu"
                        : itemToEdit
                          ? "•••••••• (Không đổi)"
                          : "0x..."
                    }
                    className="font-mono text-xs"
                    value={secretPrivateKey}
                    onChange={(e) => {
                      unmarkClearedField("privateKey");
                      setSecretPrivateKey(e.target.value);
                    }}
                  />
                </div>
              </div>
            )}

            {/* 5. API / SSH KEY */}
            {category === "api_ssh_key" && (
              <div className="space-y-3 rounded-xl border bg-muted/20 p-3.5">
                <div className="space-y-1.5">
                  <Label htmlFor="vault-api-service">Nền tảng / Máy chủ (Identifier)</Label>
                  <Input
                    id="vault-api-service"
                    placeholder="VD: OpenAI Production, AWS IAM Key, Server Ubuntu 192.168.1.10..."
                    value={usernameOrId}
                    onChange={(e) => setUsernameOrId(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="vault-api-key">
                      Khóa bí mật (API Secret Key / Token) {itemToEdit && "(Để trống nếu không đổi)"}
                    </Label>
                    {renderClearToggle("password", () => setSecretPassword(""))}
                  </div>
                  <Input
                    id="vault-api-key"
                    type="password"
                    disabled={clearedFields.has("password")}
                    placeholder={
                      clearedFields.has("password")
                        ? "Sẽ xóa API Key cũ khi lưu"
                        : itemToEdit
                          ? "•••••••• (Không đổi)"
                          : "sk-proj-..."
                    }
                    className="font-mono text-xs"
                    value={secretPassword}
                    onChange={(e) => {
                      unmarkClearedField("password");
                      setSecretPassword(e.target.value);
                    }}
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="vault-ssh-key">
                      Khóa SSH Private Key (id_rsa / id_ed25519) {itemToEdit && "(Để trống nếu không đổi)"}
                    </Label>
                    {renderClearToggle("privateKey", () => setSecretPrivateKey(""))}
                  </div>
                  <Textarea
                    id="vault-ssh-key"
                    disabled={clearedFields.has("privateKey")}
                    placeholder={
                      clearedFields.has("privateKey")
                        ? "Sẽ xóa SSH Private Key cũ khi lưu"
                        : "-----BEGIN OPENSSH PRIVATE KEY-----..."
                    }
                    rows={3}
                    className="font-mono text-xs"
                    value={secretPrivateKey}
                    onChange={(e) => {
                      unmarkClearedField("privateKey");
                      setSecretPrivateKey(e.target.value);
                    }}
                  />
                </div>
              </div>
            )}

            {/* 6. SECURE NOTE */}
            {category === "secure_note" && (
              <div className="space-y-3 rounded-xl border bg-muted/20 p-3.5">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="vault-note-text">
                      Nội dung ghi chú mật (Second Brain Encrypted) {itemToEdit && "(Để trống nếu không đổi)"}
                    </Label>
                    {renderClearToggle("secretNote", () => setSecretNote(""))}
                  </div>
                  <Textarea
                    id="vault-note-text"
                    disabled={clearedFields.has("secretNote")}
                    placeholder={
                      clearedFields.has("secretNote")
                        ? "Sẽ xóa nội dung ghi chú cũ khi lưu"
                        : "Ghi chú kế hoạch, ý tưởng tuyệt mật, thông tin gia đình bảo mật..."
                    }
                    rows={5}
                    value={secretNote}
                    onChange={(e) => {
                      unmarkClearedField("secretNote");
                      setSecretNote(e.target.value);
                    }}
                  />
                </div>
              </div>
            )}

            {/* 7. CONTRACT & DRIVE DOC */}
            {category === "contract_pdf" && (
              <div className="space-y-3 rounded-xl border bg-muted/20 p-3.5">
                <label className="flex items-center justify-between gap-2 rounded-lg border-2 border-dashed border-primary/30 bg-background/70 px-3 py-2.5 cursor-pointer hover:border-primary/60 transition-colors text-xs">
                  <span className="flex items-center gap-2 text-muted-foreground">
                    {isUploadingDoc ? (
                      <Loader2 className="h-4 w-4 animate-spin text-primary shrink-0" />
                    ) : (
                      <Upload className="h-4 w-4 text-primary shrink-0" />
                    )}
                    <span>
                      {isUploadingDoc
                        ? "Đang tải tài liệu lên Google Drive (04_Encrypted_Vault)..."
                        : "Chọn tệp PDF/Ảnh hợp đồng (≤ 5MB) để tải thẳng lên Google Drive"}
                    </span>
                  </span>
                  <input
                    type="file"
                    className="hidden"
                    disabled={isUploadingDoc}
                    accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      if (file.size > 5 * 1024 * 1024) {
                        toast.error("Tệp vượt quá giới hạn tối đa 5MB.");
                        return;
                      }
                      setIsUploadingDoc(true);
                      try {
                        const fd = new FormData();
                        fd.append("file", file);
                        fd.append("folderCategory", "encrypted_vault");
                        const res = await uploadWorkspaceFileToDriveAction(fd);
                        if (res.success && res.fileUrl && res.fileName) {
                          setFileName(res.fileName);
                          setDriveFileId(res.driveFileId || "");
                          setFileUrl(res.fileUrl);
                          if (!title.trim()) setTitle(res.fileName.replace(/\.[^.]+$/, ""));
                          toast.success(
                            res.isMock
                              ? `Đã gắn tệp "${res.fileName}" (Drive mô phỏng)!`
                              : `Đã tải "${res.fileName}" lên 04_Encrypted_Vault trên Google Drive!`
                          );
                        } else {
                          toast.error(res.error || "Không thể tải tệp lên Google Drive.");
                        }
                      } catch {
                        toast.error("Lỗi khi tải tệp lên Google Drive.");
                      } finally {
                        setIsUploadingDoc(false);
                        e.target.value = "";
                      }
                    }}
                  />
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="vault-filename">Tên tệp tài liệu</Label>
                    <Input
                      id="vault-filename"
                      placeholder="Hop_dong_co_dong_2026.pdf"
                      value={fileName}
                      onChange={(e) => setFileName(e.target.value)}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="vault-driveid">Google Drive File ID</Label>
                    <Input
                      id="vault-driveid"
                      placeholder="1a2B3c4D5e6F..."
                      value={driveFileId}
                      onChange={(e) => setDriveFileId(e.target.value)}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="vault-fileurl">Đường dẫn Google Drive URL</Label>
                  <Input
                    id="vault-fileurl"
                    placeholder="https://drive.google.com/file/d/..."
                    value={fileUrl}
                    onChange={(e) => setFileUrl(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="vault-contract-note">
                      Điều khoản nhạy cảm cần lưu ý {itemToEdit && "(Để trống nếu không đổi)"}
                    </Label>
                    {renderClearToggle("secretNote", () => setSecretNote(""))}
                  </div>
                  <Textarea
                    id="vault-contract-note"
                    disabled={clearedFields.has("secretNote")}
                    placeholder={
                      clearedFields.has("secretNote")
                        ? "Sẽ xóa ghi chú cũ khi lưu"
                        : "Tóm tắt điều khoản bảo mật, người giữ bản gốc..."
                    }
                    rows={2}
                    value={secretNote}
                    onChange={(e) => {
                      unmarkClearedField("secretNote");
                      setSecretNote(e.target.value);
                    }}
                  />
                </div>
              </div>
            )}

            {/* Dynamic Custom Fields Editor */}
            <div className="space-y-2.5 rounded-xl border bg-muted/15 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <Label className="text-xs font-semibold">
                    Trường tùy chỉnh (Custom Fields - Mã hóa AES-256)
                  </Label>
                  <p className="text-[11px] text-muted-foreground">
                    Thêm các khóa phụ như Mã 2FA, Câu hỏi bảo mật, Số CIF, Recovery Code...
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {renderClearToggle("custom_fields", () => setCustomFields([]))}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs gap-1"
                    disabled={clearedFields.has("custom_fields")}
                    onClick={() =>
                      setCustomFields((prev) => [...prev, { key: "", value: "" }])
                    }
                  >
                    <Plus className="h-3 w-3" />
                    <span>Thêm trường</span>
                  </Button>
                </div>
              </div>

              {customFields.length > 0 && (
                <div className="space-y-2 pt-1">
                  {customFields.map((pair, idx) => (
                    <div key={idx} className="grid grid-cols-[1fr_1fr_auto] gap-2 items-center">
                      <Input
                        placeholder="Tên trường (VD: Mã 2FA)"
                        value={pair.key}
                        onChange={(e) => {
                          unmarkClearedField("custom_fields");
                          setCustomFields((prev) =>
                            prev.map((p, i) => (i === idx ? { ...p, key: e.target.value } : p))
                          );
                        }}
                        className="h-8 text-xs"
                      />
                      <Input
                        placeholder="Giá trị bí mật..."
                        value={pair.value}
                        onChange={(e) => {
                          unmarkClearedField("custom_fields");
                          setCustomFields((prev) =>
                            prev.map((p, i) => (i === idx ? { ...p, value: e.target.value } : p))
                          );
                        }}
                        className="h-8 text-xs font-mono"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-muted-foreground hover:text-destructive"
                        onClick={() =>
                          setCustomFields((prev) => prev.filter((_, i) => i !== idx))
                        }
                        title="Xóa trường này"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Link 4gaBoards Project */}
            {projects.length > 0 && (
              <div className="space-y-1.5">
                <Label>Dự án 4gaBoards liên quan</Label>
                <Select
                  value={projectId || "none"}
                  onValueChange={(val) => setProjectId(val === "none" ? "" : val)}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Không liên kết dự án" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">-- Không liên kết dự án --</SelectItem>
                    {projects.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {/* Favorite switch */}
            <div className="flex items-center justify-between rounded-lg border p-3 bg-card/40">
              <div className="space-y-0.5">
                <Label className="flex items-center space-x-2">
                  <Star className="h-4 w-4 text-amber-500 fill-amber-500" />
                  <span>Đánh dấu mục yêu thích (Ghim lên đầu)</span>
                </Label>
                <p className="text-xs text-muted-foreground">
                  Ghim mục bảo mật này lên đầu danh sách để thao tác nhanh.
                </p>
              </div>
              <Switch checked={isFavorite} onCheckedChange={setIsFavorite} />
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={loading}
            >
              Hủy
            </Button>
            <Button type="submit" disabled={loading || !title.trim()}>
              {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {itemToEdit ? "Cập nhật mục" : "Lưu bảo mật"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

