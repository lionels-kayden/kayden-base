"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  CurrencyCode,
  FinanceCategory,
  TransactionWithDetails,
  Wallet,
} from "@/types/database.types";
import {
  autoDetectColumnMapping,
  buildTransactionDuplicateKey,
  CsvColumnMapping,
  parseCsvMatrix,
  parseMappedCsvTransactions,
} from "../utils/import-csv";
import { bulkImportTransactionsAction } from "../actions";
import { isLocalDemoMode } from "@/lib/demo-mode";
import {
  DEMO_STORAGE_KEYS,
  peekStoredItem,
  setStoredItem,
} from "@/lib/offline/local-persistence";
import {
  BASELINE_RATES_TO_VND,
  convertCurrencyWithRates,
  formatCurrency,
} from "@/lib/currency/exchange-rate";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Upload, FileSpreadsheet, CheckCircle2, AlertTriangle, Loader2 } from "lucide-react";
import { format, parseISO, isValid } from "date-fns";
import { toast } from "sonner";

interface BankCsvImportModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  wallets: Wallet[];
  categories: FinanceCategory[];
  existingTransactions: TransactionWithDetails[];
  exchangeRates?: Record<CurrencyCode, number>;
  onImported: () => void;
}

export function BankCsvImportModal({
  open,
  onOpenChange,
  wallets,
  categories,
  existingTransactions,
  exchangeRates = BASELINE_RATES_TO_VND,
  onImported,
}: BankCsvImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedWalletId, setSelectedWalletId] = useState<string>(
    () => wallets.find((w) => w.is_default)?.id || wallets[0]?.id || ""
  );
  const [rawText, setRawText] = useState("");
  const [fileName, setFileName] = useState("");
  const [hasHeader, setHasHeader] = useState(true);
  const [customMapping, setCustomMapping] = useState<CsvColumnMapping | null>(null);
  const [excludedRows, setExcludedRows] = useState<Set<number>>(new Set());
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [isImporting, setIsImporting] = useState(false);

  const effectiveWalletId = useMemo(() => {
    if (wallets.some((w) => w.id === selectedWalletId)) return selectedWalletId;
    return wallets.find((w) => w.is_default)?.id || wallets[0]?.id || "";
  }, [wallets, selectedWalletId]);

  const targetWallet = useMemo(
    () => wallets.find((w) => w.id === effectiveWalletId) || wallets[0],
    [wallets, effectiveWalletId]
  );

  const matrix = useMemo(() => parseCsvMatrix(rawText), [rawText]);
  const headers = useMemo(() => {
    if (matrix.length === 0) return [];
    if (hasHeader) return matrix[0];
    return matrix[0].map((_, idx) => `Cột ${idx + 1}`);
  }, [matrix, hasHeader]);

  const dataRows = useMemo(
    () => (hasHeader ? matrix.slice(1) : matrix),
    [matrix, hasHeader]
  );

  const activeMapping = useMemo<CsvColumnMapping>(() => {
    if (customMapping) return customMapping;
    if (headers.length === 0) {
      return {
        dateCol: -1,
        amountCol: -1,
        debitCol: -1,
        creditCol: -1,
        typeCol: -1,
        merchantCol: -1,
        noteCol: -1,
        currencyCol: -1,
        categoryCol: -1,
      };
    }
    return autoDetectColumnMapping(headers);
  }, [customMapping, headers]);

  const existingDuplicateKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const tx of existingTransactions) {
      if (tx.type === "transfer") continue;
      keys.add(
        buildTransactionDuplicateKey({
          transactionDate: tx.transaction_date,
          type: tx.type,
          amount: tx.amount,
          merchantOrPayee: tx.merchant_or_payee,
        })
      );
    }
    return keys;
  }, [existingTransactions]);

  const parsedRows = useMemo(() => {
    if (dataRows.length === 0) return [];
    return parseMappedCsvTransactions(
      dataRows,
      activeMapping,
      (targetWallet?.currency || "VND") as CurrencyCode,
      existingDuplicateKeys
    );
  }, [dataRows, activeMapping, targetWallet?.currency, existingDuplicateKeys]);

  const selectedRows = useMemo(
    () =>
      parsedRows.filter(
        (r) => !excludedRows.has(r.rowIndex) && !(skipDuplicates && r.isDuplicate)
      ),
    [parsedRows, excludedRows, skipDuplicates]
  );

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setFileName(file.name);
      setRawText(text);
      setCustomMapping(null);
      setExcludedRows(new Set());
    } catch {
      toast.error("Không thể đọc tệp CSV.");
    }
    e.target.value = "";
  };

  const matchCategoryByHint = (hint: string, txType: "income" | "expense"): FinanceCategory | null => {
    if (!hint) return null;
    const normHint = hint.toLowerCase().trim();
    return (
      categories.find(
        (c) => c.type === txType && c.name.toLowerCase().trim() === normHint
      ) ||
      categories.find(
        (c) => c.type === txType && c.name.toLowerCase().includes(normHint)
      ) ||
      null
    );
  };

  const handleImport = async () => {
    if (!targetWallet) {
      toast.error("Vui lòng tạo ít nhất 1 ví trước khi nhập sao kê.");
      return;
    }
    if (selectedRows.length === 0) {
      toast.error("Không có dòng giao dịch hợp lệ nào được chọn.");
      return;
    }
    if (selectedRows.length > 200) {
      toast.error("Mỗi lần chỉ nhập tối đa 200 giao dịch. Vui lòng tách nhỏ tệp CSV.");
      return;
    }

    setIsImporting(true);
    try {
      if (isLocalDemoMode()) {
        const walletCurrency = (targetWallet.currency || "VND") as CurrencyCode;
        let walletDelta = 0;
        const nowIso = new Date().toISOString();
        const newDemoTxs: TransactionWithDetails[] = selectedRows.map((row, idx) => {
          const vndConv = convertCurrencyWithRates(row.amount, row.currency, "VND", exchangeRates);
          const walletConv =
            row.currency === walletCurrency
              ? { convertedAmount: row.amount }
              : convertCurrencyWithRates(row.amount, row.currency, walletCurrency, exchangeRates);

          const effectiveRate =
            walletCurrency === "VND"
              ? 1
              : walletConv.convertedAmount > 0
                ? vndConv.convertedAmount / walletConv.convertedAmount
                : vndConv.rate;

          walletDelta +=
            row.type === "income" ? walletConv.convertedAmount : -walletConv.convertedAmount;

          const matchedCat = matchCategoryByHint(row.categoryHint, row.type);

          return {
            id: `tx-csv-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
            user_id: "demo-user",
            wallet_id: targetWallet.id,
            to_wallet_id: null,
            category_id: matchedCat?.id || null,
            project_id: null,
            type: row.type,
            amount: walletConv.convertedAmount,
            currency: walletCurrency,
            exchange_rate_to_vnd: effectiveRate,
            amount_in_vnd: vndConv.convertedAmount,
            merchant_or_payee: row.merchantOrPayee,
            note: row.note || null,
            transaction_date: row.transactionDate,
            receipt_url: null,
            drive_file_id: null,
            receipt_file_name: null,
            ocr_extracted_data: null,
            created_at: nowIso,
            updated_at: nowIso,
            wallet: {
              id: targetWallet.id,
              name: targetWallet.name,
              currency: targetWallet.currency,
              color: targetWallet.color,
              icon: targetWallet.icon,
              type: targetWallet.type,
            },
            category: matchedCat
              ? {
                  id: matchedCat.id,
                  name: matchedCat.name,
                  color: matchedCat.color,
                  icon: matchedCat.icon,
                  type: matchedCat.type,
                }
              : null,
          };
        });

        const existingTxs = peekStoredItem<TransactionWithDetails[]>(
          DEMO_STORAGE_KEYS.FINANCE_TRANSACTIONS,
          []
        );
        setStoredItem(
          DEMO_STORAGE_KEYS.FINANCE_TRANSACTIONS,
          [...newDemoTxs, ...existingTxs],
          true
        );

        const existingWallets = peekStoredItem<Wallet[]>(
          DEMO_STORAGE_KEYS.FINANCE_WALLETS,
          []
        );
        setStoredItem(
          DEMO_STORAGE_KEYS.FINANCE_WALLETS,
          existingWallets.map((w) =>
            w.id === targetWallet.id
              ? { ...w, balance: Number(w.balance) + walletDelta, updated_at: nowIso }
              : w
          ),
          true
        );

        toast.success(`Đã nhập ${newDemoTxs.length} giao dịch vào ví "${targetWallet.name}"!`);
        onImported();
        onOpenChange(false);
        return;
      }

      const res = await bulkImportTransactionsAction({
        wallet_id: targetWallet.id,
        rows: selectedRows.map((row) => {
          const matchedCat = matchCategoryByHint(row.categoryHint, row.type);
          return {
            type: row.type,
            amount: row.amount,
            currency: row.currency,
            transaction_date: row.transactionDate,
            merchant_or_payee: row.merchantOrPayee,
            note: row.note || null,
            category_id: matchedCat?.id || null,
          };
        }),
      });

      if (res.success) {
        toast.success(
          `Đã nhập ${res.importedCount ?? selectedRows.length} giao dịch vào ví "${targetWallet.name}"!`
        );
        onImported();
        onOpenChange(false);
      } else {
        toast.error(res.error || "Không thể nhập sao kê CSV.");
      }
    } catch {
      toast.error("Lỗi khi nhập sao kê CSV.");
    } finally {
      setIsImporting(false);
    }
  };

  const updateCol = (key: keyof CsvColumnMapping, value: string) => {
    const idx = Number(value);
    setCustomMapping({ ...activeMapping, [key]: Number.isNaN(idx) ? -1 : idx });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-bold">
            <FileSpreadsheet className="h-5 w-5 text-emerald-500" />
            <span>Nhập Sao Kê Ngân Hàng / CSV Hàng Loạt</span>
          </DialogTitle>
          <DialogDescription className="text-xs">
            Tải file `.csv` / `.tsv` từ Vietcombank, Techcombank, ACB hoặc file CSV xuất từ hệ thống. Tự động phát hiện trùng lặp.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Ví nhận giao dịch</Label>
              <Select value={effectiveWalletId} onValueChange={setSelectedWalletId}>
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue placeholder="Chọn ví..." />
                </SelectTrigger>
                <SelectContent>
                  {wallets.map((w) => (
                    <SelectItem key={w.id} value={w.id} className="text-xs">
                      {w.name} ({w.currency})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Tải tệp CSV / TSV (tối đa 200 dòng/lần)</Label>
              <div className="flex items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.tsv,.txt,text/csv"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-9 gap-1.5 text-xs flex-1 justify-start truncate"
                >
                  <Upload className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{fileName || "Chọn tệp sao kê (.csv)..."}</span>
                </Button>
                <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground shrink-0 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hasHeader}
                    onChange={(e) => setHasHeader(e.target.checked)}
                    className="rounded border-border"
                  />
                  <span>Có tiêu đề</span>
                </label>
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-semibold">Hoặc dán nội dung CSV trực tiếp</Label>
            <textarea
              value={rawText}
              onChange={(e) => {
                setRawText(e.target.value);
                setCustomMapping(null);
                setExcludedRows(new Set());
              }}
              rows={3}
              placeholder={'Ngày,Nội dung,Ghi nợ,Ghi có\n15/12/2026,Cà phê Highlands,65000,'}
              className="w-full rounded-lg border bg-background px-3 py-2 text-xs font-mono focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>

          {headers.length > 0 && (
            <div className="rounded-lg border bg-muted/20 p-3 space-y-2.5">
              <p className="text-xs font-semibold text-foreground">Ánh xạ cột CSV (tự động nhận diện)</p>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
                {[
                  { key: "dateCol" as const, label: "Ngày (*)" },
                  { key: "merchantCol" as const, label: "Mô tả / Đối tác" },
                  { key: "amountCol" as const, label: "Số tiền (+/-)" },
                  { key: "debitCol" as const, label: "Ghi nợ (Chi)" },
                  { key: "creditCol" as const, label: "Ghi có (Thu)" },
                ].map((f) => (
                  <div key={f.key} className="space-y-1">
                    <span className="text-[10px] font-medium text-muted-foreground">{f.label}</span>
                    <Select
                      value={String(activeMapping[f.key])}
                      onValueChange={(v) => updateCol(f.key, v)}
                    >
                      <SelectTrigger className="h-8 text-[11px]">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="-1" className="text-xs">— Bỏ qua —</SelectItem>
                        {headers.map((h, i) => (
                          <SelectItem key={`${f.key}-${i}`} value={String(i)} className="text-xs">
                            {h || `Cột ${i + 1}`}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ))}
              </div>
            </div>
          )}

          {parsedRows.length > 0 && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <Badge variant="outline" className="text-xs">
                    Hợp lệ: {parsedRows.length} dòng
                  </Badge>
                  <Badge variant="secondary" className="text-xs">
                    Sẽ nhập: {selectedRows.length} dòng
                  </Badge>
                  {parsedRows.some((r) => r.isDuplicate) && (
                    <Badge variant="outline" className="text-xs text-amber-600 border-amber-500/40 bg-amber-500/10">
                      <AlertTriangle className="h-3 w-3 mr-1" />
                      Trùng: {parsedRows.filter((r) => r.isDuplicate).length}
                    </Badge>
                  )}
                </div>

                <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={skipDuplicates}
                    onChange={(e) => setSkipDuplicates(e.target.checked)}
                    className="rounded border-border"
                  />
                  <span>Tự động bỏ qua dòng trùng lịch sử</span>
                </label>
              </div>

              <div className="max-h-56 overflow-auto rounded-lg border">
                <table className="w-full text-xs">
                  <thead className="bg-muted/50 sticky top-0 text-[11px] text-muted-foreground">
                    <tr>
                      <th className="p-2 text-left w-8">Chọn</th>
                      <th className="p-2 text-left">Ngày</th>
                      <th className="p-2 text-left">Mô tả / Đối tác</th>
                      <th className="p-2 text-left">Loại</th>
                      <th className="p-2 text-right">Số tiền</th>
                      <th className="p-2 text-left">Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {parsedRows.slice(0, 200).map((row) => {
                      const autoSkipped = skipDuplicates && row.isDuplicate;
                      const isChecked = !excludedRows.has(row.rowIndex) && !autoSkipped;
                      const d = parseISO(row.transactionDate);
                      const dateText = isValid(d) ? format(d, "dd/MM/yyyy HH:mm") : row.transactionDate;
                      return (
                        <tr
                          key={row.rowIndex}
                          className={autoSkipped ? "opacity-50 bg-muted/20" : "hover:bg-muted/20"}
                        >
                          <td className="p-2">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              disabled={autoSkipped}
                              onChange={(e) => {
                                setExcludedRows((prev) => {
                                  const next = new Set(prev);
                                  if (e.target.checked) next.delete(row.rowIndex);
                                  else next.add(row.rowIndex);
                                  return next;
                                });
                              }}
                            />
                          </td>
                          <td className="p-2 font-mono text-[11px] whitespace-nowrap">{dateText}</td>
                          <td className="p-2 max-w-[200px] truncate">{row.merchantOrPayee}</td>
                          <td className="p-2">
                            <Badge
                              variant="outline"
                              className={
                                row.type === "income"
                                  ? "text-[10px] text-emerald-600 border-emerald-500/30"
                                  : "text-[10px] text-rose-600 border-rose-500/30"
                              }
                            >
                              {row.type === "income" ? "Thu" : "Chi"}
                            </Badge>
                          </td>
                          <td className="p-2 text-right font-mono font-semibold whitespace-nowrap">
                            {formatCurrency(row.amount, row.currency)}
                          </td>
                          <td className="p-2">
                            {row.isDuplicate ? (
                              <span className="text-[11px] text-amber-600 font-medium">Trùng lịch sử</span>
                            ) : (
                              <span className="text-[11px] text-emerald-600 inline-flex items-center gap-1">
                                <CheckCircle2 className="h-3 w-3" /> Mới
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isImporting}>
            Hủy
          </Button>
          <Button
            onClick={handleImport}
            disabled={isImporting || selectedRows.length === 0 || !targetWallet}
            className="gap-1.5"
          >
            {isImporting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>Nhập {selectedRows.length} giao dịch</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
