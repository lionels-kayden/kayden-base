"use client";

import React, { useState, useRef, useEffect } from "react";
import NextImage from "next/image";
import {
  Wallet,
  FinanceCategory,
  Project,
  CurrencyCode,
  TransactionWithDetails,
} from "@/types/database.types";
import {
  BASELINE_RATES_TO_VND,
  formatCurrency,
  SUPPORTED_CURRENCIES,
  convertCurrencyWithRates,
} from "@/lib/currency/exchange-rate";
import {
  scanReceiptWithAiAction,
  createTransactionAction,
} from "../actions";
import { uploadWorkspaceFileToDriveAction } from "@/features/integrations/drive-upload-action";
import { AIReceiptResult } from "../schemas";
import { isLocalDemoMode } from "@/lib/demo-mode";
import {
  appendStoredItem,
  updateStoredItem,
  DEMO_STORAGE_KEYS,
} from "@/lib/offline/local-persistence";
import { format, parseISO, isValid } from "date-fns";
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
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sparkles,
  UploadCloud,
  FileText,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Camera,
  ArrowRight,
  Eye,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

interface AiReceiptOcrModalProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  wallets: Wallet[];
  categories: FinanceCategory[];
  projects?: Project[];
  exchangeRates?: Record<CurrencyCode, number>;
  onTransactionCreated: () => void;
}

export function AiReceiptOcrModal({
  isOpen,
  onOpenChange,
  wallets,
  categories,
  projects = [],
  exchangeRates = BASELINE_RATES_TO_VND,
  onTransactionCreated,
}: AiReceiptOcrModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const selectedFileRef = useRef<File | null>(null);

  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [extractedData, setExtractedData] = useState<AIReceiptResult | null>(null);

  // Form fields for saving transaction
  const [selectedWalletId, setSelectedWalletId] = useState<string>(
    wallets.find((w) => w.is_default)?.id || wallets[0]?.id || ""
  );
  const [merchant, setMerchant] = useState("");
  const [amountInput, setAmountInput] = useState<string>("");
  const [currency, setCurrency] = useState<CurrencyCode>("VND");
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [transactionDate, setTransactionDate] = useState<string>(() =>
    format(new Date(), "yyyy-MM-dd")
  );
  const [note, setNote] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  // Keep selected wallet valid when wallets load or change
  useEffect(() => {
    if (wallets.length === 0) {
      if (selectedWalletId) setSelectedWalletId("");
      return;
    }
    if (!selectedWalletId || !wallets.some((w) => w.id === selectedWalletId)) {
      setSelectedWalletId(wallets.find((w) => w.is_default)?.id || wallets[0].id);
    }
  }, [wallets, selectedWalletId]);

  // Compress large receipt images client-side so server action payload stays well under 5MB
  const compressReceiptImage = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Không thể đọc tệp ảnh."));
      reader.onload = () => {
        const rawDataUrl = reader.result as string;
        const img = new Image();
        img.onerror = () => resolve(rawDataUrl);
        img.onload = () => {
          const MAX_DIM = 1400;
          let { width, height } = img;
          if (width > MAX_DIM || height > MAX_DIM) {
            const ratio = Math.min(MAX_DIM / width, MAX_DIM / height);
            width = Math.round(width * ratio);
            height = Math.round(height * ratio);
          }
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            resolve(rawDataUrl);
            return;
          }
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL("image/jpeg", 0.8));
        };
        img.src = rawDataUrl;
      };
      reader.readAsDataURL(file);
    });
  };

  const processReceiptFile = async (file: File) => {
    if (!file.type.startsWith("image/")) {
      toast.error("Vui lòng chọn tệp hình ảnh (PNG, JPG, JPEG, WEBP).");
      return;
    }

    selectedFileRef.current = file;
    setFileName(file.name);
    try {
      const compressedBase64 = await compressReceiptImage(file);
      setImagePreview(compressedBase64);
      await triggerAiScan(compressedBase64);
    } catch {
      toast.error("Không thể đọc tệp hình ảnh.");
    }
  };

  // Handle Image File selection
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await processReceiptFile(file);
  };

  // Trigger AI Scan
  const triggerAiScan = async (base64Image: string) => {
    try {
      setIsScanning(true);
      const res = await scanReceiptWithAiAction({
        imageBase64: base64Image,
      });

      if (res.success && res.data) {
        setExtractedData(res.data);
        setMerchant(res.data.merchant_or_payee);
        setAmountInput(
          res.data.amount !== undefined && res.data.amount !== null
            ? String(res.data.amount)
            : ""
        );
        setCurrency(res.data.currency);
        setNote(res.data.items_summary);
        const parsedDt = parseISO(res.data.transaction_date);
        if (isValid(parsedDt)) {
          setTransactionDate(format(parsedDt, "yyyy-MM-dd"));
        }

        // Find suggested category
        const match = categories.find(
          (c) =>
            c.type === "expense" &&
            c.name.toLowerCase().includes(res.data!.category_suggestion.toLowerCase())
        );
        if (match) {
          setCategoryId(match.id);
        } else {
          const firstExpense = categories.find((c) => c.type === "expense");
          if (firstExpense) setCategoryId(firstExpense.id);
        }

        toast.success(
          res.isFallback
            ? "Đã trích xuất nhanh từ nội dung văn bản (chế độ dự phòng)."
            : "AI đã nhận diện hóa đơn thành công!"
        );
      } else {
        setExtractedData(null);
        toast.warning(
          res.error || "Không thể tự động trích xuất biên lai — vui lòng nhập thủ công."
        );
      }
    } catch {
      setExtractedData(null);
      toast.error("Lỗi khi quét hóa đơn bằng AI.");
    } finally {
      setIsScanning(false);
    }
  };

  // Handle Save Transaction
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    if (!selectedWalletId || !wallets.some((w) => w.id === selectedWalletId)) {
      toast.error("Vui lòng chọn ví thanh toán hợp lệ.");
      return;
    }
    const parsedAmount = Number(amountInput);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      toast.error("Số tiền phải lớn hơn 0.");
      return;
    }

    const parsedTxDate = transactionDate ? new Date(`${transactionDate}T12:00:00`) : new Date();
    const txIso = isValid(parsedTxDate) ? parsedTxDate.toISOString() : new Date().toISOString();

    try {
      setIsSaving(true);

      if (isLocalDemoMode()) {
        const targetWallet = wallets.find((w) => w.id === selectedWalletId);
        if (!targetWallet) {
          toast.error("Ví thanh toán đã chọn không tồn tại.");
          return;
        }
        const targetCategory = categories.find((c) => c.id === categoryId);
        const targetProject = projectId
          ? projects.find((p) => p.id === projectId) || null
          : null;
        const vndConv = convertCurrencyWithRates(parsedAmount, currency, "VND", exchangeRates);
        const walletConv =
          targetWallet.currency !== currency
            ? convertCurrencyWithRates(parsedAmount, currency, targetWallet.currency, exchangeRates)
            : { convertedAmount: parsedAmount };

        const newTx: TransactionWithDetails = {
          id: `tx-ocr-${Date.now()}`,
          user_id: "demo-user",
          wallet_id: selectedWalletId,
          to_wallet_id: null,
          category_id: categoryId,
          project_id: projectId,
          type: "expense",
          amount: parsedAmount,
          currency,
          exchange_rate_to_vnd: vndConv.rate,
          amount_in_vnd: vndConv.convertedAmount,
          merchant_or_payee: merchant.trim() || "Hóa đơn quét AI",
          note: note.trim() || `Biên lai: ${merchant.trim()}`,
          transaction_date: txIso,
          receipt_url: null,
          drive_file_id: null,
          receipt_file_name: fileName || "hoa_don.jpg",
          ocr_extracted_data: extractedData ? (extractedData as any) : null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          wallet: targetWallet,
          category: targetCategory,
          project: targetProject
            ? { id: targetProject.id, name: targetProject.name, color: targetProject.color }
            : null,
        };

        appendStoredItem(DEMO_STORAGE_KEYS.FINANCE_TRANSACTIONS, newTx, true);
        updateStoredItem<Wallet>(DEMO_STORAGE_KEYS.FINANCE_WALLETS, targetWallet.id, {
          balance: (Number(targetWallet.balance) || 0) - walletConv.convertedAmount,
        });
        toast.success(`Đã lưu giao dịch ${formatCurrency(parsedAmount, currency)} thành công!`);
        onTransactionCreated();
        handleClose();
        return;
      }

      let uploadedReceiptUrl: string | null = null;
      let uploadedDriveFileId: string | null = null;

      if (selectedFileRef.current) {
        try {
          const fd = new FormData();
          fd.append("file", selectedFileRef.current);
          fd.append("folderCategory", "finance_receipts");
          const uploadRes = await uploadWorkspaceFileToDriveAction(fd);
          if (uploadRes.success) {
            uploadedReceiptUrl = uploadRes.fileUrl || null;
            uploadedDriveFileId = uploadRes.driveFileId || null;
          }
        } catch {
          // Best-effort Drive upload; never block saving the transaction
        }
      }

      const res = await createTransactionAction({
        wallet_id: selectedWalletId,
        category_id: categoryId,
        project_id: projectId,
        type: "expense",
        amount: parsedAmount,
        currency,
        merchant_or_payee: merchant,
        note: note || `Biên lai: ${merchant}`,
        transaction_date: txIso,
        receipt_url: uploadedReceiptUrl,
        drive_file_id: uploadedDriveFileId,
        receipt_file_name: fileName || "hoa_don.jpg",
        ocr_extracted_data: extractedData ? (extractedData as any) : null,
      });

      if (res.success) {
        toast.success(`Đã lưu giao dịch ${formatCurrency(parsedAmount, currency)} thành công!`);
        onTransactionCreated();
        handleClose();
      } else {
        toast.error(res.error || "Không thể lưu giao dịch.");
      }
    } catch {
      toast.error("Lỗi khi lưu giao dịch.");
    } finally {
      setIsSaving(false);
    }
  };

  const resetExtractedState = () => {
    selectedFileRef.current = null;
    setImagePreview(null);
    setFileName(null);
    setExtractedData(null);
    setMerchant("");
    setAmountInput("");
    setCurrency("VND");
    setCategoryId(null);
    setProjectId(null);
    setNote("");
    setTransactionDate(format(new Date(), "yyyy-MM-dd"));
    setIsDragging(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleClose = () => {
    resetExtractedState();
    setIsScanning(false);
    onOpenChange(false);
  };

  return (
    <Dialog open={isOpen} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-amber-500" />
            <span>Quét Hóa Đơn & Biên Lai Bằng AI</span>
          </DialogTitle>
          <DialogDescription>
            Tải lên ảnh chụp hóa đơn, biên lai thanh toán hoặc màn hình chuyển khoản ngân hàng. AI Vision sẽ tự động bóc tách số tiền và thông tin.
          </DialogDescription>
        </DialogHeader>

        {/* Upload Dropzone */}
        {!imagePreview && (
          <div
            role="button"
            tabIndex={0}
            aria-label="Kéo thả hoặc bấm để chọn ảnh hóa đơn"
            onClick={() => fileInputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsDragging(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsDragging(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsDragging(false);
              const droppedFile = e.dataTransfer.files?.[0];
              if (droppedFile) {
                void processReceiptFile(droppedFile);
              }
            }}
            className={cn(
              "border-2 border-dashed rounded-xl p-8 text-center cursor-pointer hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors bg-muted/20 space-y-3",
              isDragging && "border-primary bg-primary/5"
            )}
          >
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileChange}
              accept="image/*"
              className="hidden"
            />
            <div className="flex justify-center">
              <div className="h-12 w-12 rounded-full bg-primary/10 flex items-center justify-center text-primary">
                <UploadCloud className="h-6 w-6" />
              </div>
            </div>
            <div>
              <p className="text-sm font-semibold text-foreground">
                Kéo thả hoặc bấm để chọn ảnh hóa đơn
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Hỗ trợ PNG, JPG, JPEG, WEBP hoặc ảnh chụp màn hình chuyển khoản
              </p>
            </div>
          </div>
        )}

        {/* Loading State */}
        {isScanning && (
          <div className="py-8 flex flex-col items-center justify-center space-y-3 text-center">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
            <div className="space-y-0.5">
              <p className="text-sm font-semibold text-foreground">
                AI Vision đang đọc biên lai...
              </p>
              <p className="text-xs text-muted-foreground">
                Trích xuất số tiền, người nhận, danh mục và tóm tắt giao dịch
              </p>
            </div>
          </div>
        )}

        {/* Extracted Form Preview */}
        {imagePreview && !isScanning && (
          <form onSubmit={handleSave} className="space-y-4 pt-2">
            {/* Image Preview & Change button */}
            <div className="flex items-center gap-3 p-3 rounded-lg border bg-muted/30">
              <NextImage
                src={imagePreview}
                alt="Receipt Preview"
                width={56}
                height={56}
                unoptimized
                className="h-14 w-14 object-cover rounded-md border"
              />
              <div className="flex-1 min-w-0">
                <p className="text-xs font-semibold text-foreground truncate">
                  {fileName || "receipt_scan.jpg"}
                </p>
                <div className="flex items-center gap-1.5 mt-0.5">
                  {extractedData ? (
                    <>
                      <Badge variant="outline" className="text-[10px] text-emerald-600 border-emerald-500/30 bg-emerald-500/10">
                        <CheckCircle2 className="h-2.5 w-2.5 mr-1" />
                        Đã trích xuất bằng AI
                      </Badge>
                      <span className="text-[10px] text-muted-foreground">
                        Độ tin cậy: {Math.round(extractedData.confidence * 100)}%
                      </span>
                    </>
                  ) : (
                    <Badge variant="outline" className="text-[10px] text-amber-600 border-amber-500/30 bg-amber-500/10">
                      <AlertCircle className="h-2.5 w-2.5 mr-1" />
                      Chế độ nhập thủ công
                    </Badge>
                  )}
                </div>
              </div>

              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={resetExtractedState}
                className="text-xs h-7"
              >
                Đổi ảnh
              </Button>
            </div>

            {/* Editable Fields */}
            <div className="space-y-3 text-sm">
              <div className="space-y-1">
                <Label className="text-xs font-medium">Ví thanh toán *</Label>
                <Select
                  value={selectedWalletId}
                  onValueChange={setSelectedWalletId}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Chọn ví thanh toán" />
                  </SelectTrigger>
                  <SelectContent>
                    {wallets.map((w) => (
                      <SelectItem key={w.id} value={w.id}>
                        {w.name} ({formatCurrency(Number(w.balance), w.currency)})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2 space-y-1">
                  <Label className="text-xs font-medium">Số tiền *</Label>
                  <Input
                    type="number"
                    step="any"
                    min="0.01"
                    placeholder="0"
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-1">
                  <Label className="text-xs font-medium">Đơn vị</Label>
                  <Select
                    value={currency}
                    onValueChange={(val) => setCurrency(val as CurrencyCode)}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Tiền tệ" />
                    </SelectTrigger>
                    <SelectContent>
                      {SUPPORTED_CURRENCIES.map((code) => (
                        <SelectItem key={code} value={code}>
                          {code}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs font-medium">Đơn vị / Cửa hàng *</Label>
                  <Input
                    value={merchant}
                    onChange={(e) => setMerchant(e.target.value)}
                    placeholder="Tên cửa hàng hoặc người nhận..."
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-medium">Ngày hóa đơn</Label>
                  <Input
                    type="date"
                    value={transactionDate}
                    onChange={(e) => setTransactionDate(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs font-medium">Danh mục chi tiêu</Label>
                  <Select
                    value={categoryId || "none"}
                    onValueChange={(val) => setCategoryId(val === "none" ? null : val)}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Chọn danh mục" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Không phân loại</SelectItem>
                      {categories
                        .filter((c) => c.type === "expense")
                        .map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.name}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <Label className="text-xs font-medium">Dự án liên kết (Tùy chọn)</Label>
                  <Select
                    value={projectId || "none"}
                    onValueChange={(val) => setProjectId(val === "none" ? null : val)}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Chọn dự án liên kết" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Không liên kết</SelectItem>
                      {projects.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-medium">Ghi chú / Chi tiết món hàng</Label>
                <Input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Chi tiết món trên hóa đơn..."
                />
              </div>
            </div>

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" size="sm" onClick={handleClose}>
                Hủy
              </Button>
              <Button
                type="submit"
                disabled={isSaving}
                size="sm"
                className="bg-primary text-primary-foreground gap-1.5"
              >
                {isSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Lưu Giao Dịch</span>
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
