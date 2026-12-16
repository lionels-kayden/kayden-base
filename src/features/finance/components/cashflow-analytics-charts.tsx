"use client";

import React from "react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Legend,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import {
  TransactionWithDetails,
  CategorySpendingSummary,
  FinanceCategory,
} from "@/types/database.types";
import {
  createFinanceCategoryAction,
  updateFinanceCategoryAction,
  deleteFinanceCategoryAction,
} from "../actions";
import { isLocalDemoMode } from "@/lib/demo-mode";
import {
  appendStoredItem,
  updateStoredItem,
  deleteStoredItem,
  DEMO_STORAGE_KEYS,
} from "@/lib/offline/local-persistence";
import { formatCurrency } from "@/lib/currency/exchange-rate";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  TrendingUp,
  TrendingDown,
  PieChart as PieIcon,
  AlertTriangle,
  CheckCircle2,
  DollarSign,
  PiggyBank,
  Plus,
  Pencil,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { subMonths, format, parseISO, isSameMonth } from "date-fns";
import { vi } from "date-fns/locale";
import { cn } from "@/lib/utils";

interface CashflowAnalyticsChartsProps {
  transactions: TransactionWithDetails[];
  categoryBudgets: CategorySpendingSummary[];
  categories?: FinanceCategory[];
  incomeThisMonthVnd: number;
  expenseThisMonthVnd: number;
  netSavingsThisMonthVnd: number;
  savingsRate: number;
  onRefresh?: () => void;
}

const CATEGORY_COLORS = ["#f97316", "#06b6d4", "#8b5cf6", "#3b82f6", "#10b981", "#ec4899", "#f59e0b"];

export function CashflowAnalyticsCharts({
  transactions,
  categoryBudgets,
  categories = [],
  incomeThisMonthVnd,
  expenseThisMonthVnd,
  netSavingsThisMonthVnd,
  savingsRate,
  onRefresh,
}: CashflowAnalyticsChartsProps) {
  const [catDialogOpen, setCatDialogOpen] = React.useState(false);
  const [editingCategory, setEditingCategory] = React.useState<FinanceCategory | null>(null);
  const [catName, setCatName] = React.useState("");
  const [catType, setCatType] = React.useState<"expense" | "income">("expense");
  const [catColor, setCatColor] = React.useState("#3b82f6");
  const [catBudgetInput, setCatBudgetInput] = React.useState("");
  const [savingCat, setSavingCat] = React.useState(false);

  const openCreateCategory = () => {
    setEditingCategory(null);
    setCatName("");
    setCatType("expense");
    setCatColor("#3b82f6");
    setCatBudgetInput("");
    setCatDialogOpen(true);
  };

  const openEditCategory = (cat: FinanceCategory) => {
    setEditingCategory(cat);
    setCatName(cat.name);
    setCatType(cat.type);
    setCatColor(cat.color || "#3b82f6");
    setCatBudgetInput(cat.monthly_budget_limit ? String(cat.monthly_budget_limit) : "");
    setCatDialogOpen(true);
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingCat) return;
    if (!catName.trim()) {
      toast.error("Vui lòng nhập tên danh mục.");
      return;
    }
    const parsedBudget =
      catBudgetInput.trim() === "" ? null : Number(catBudgetInput);
    if (parsedBudget !== null && (!Number.isFinite(parsedBudget) || parsedBudget < 0)) {
      toast.error("Hạn mức ngân sách không hợp lệ.");
      return;
    }

    if (isLocalDemoMode()) {
      if (editingCategory) {
        updateStoredItem<FinanceCategory>(
          DEMO_STORAGE_KEYS.FINANCE_CATEGORIES,
          editingCategory.id,
          {
            ...(!editingCategory.is_system ? { name: catName.trim(), color: catColor } : {}),
            monthly_budget_limit: parsedBudget,
          }
        );
        toast.success(`Đã cập nhật danh mục "${catName.trim()}"!`);
      } else {
        const newCat: FinanceCategory = {
          id: `cat-${Date.now()}`,
          user_id: "demo-user",
          name: catName.trim(),
          type: catType,
          icon: "tag",
          color: catColor,
          monthly_budget_limit: catBudgetInput.trim() === "" || catType === "income" ? null : parsedBudget,
          is_system: false,
          created_at: new Date().toISOString(),
        };
        appendStoredItem(DEMO_STORAGE_KEYS.FINANCE_CATEGORIES, newCat, false);
        toast.success(`Đã tạo danh mục "${newCat.name}"!`);
      }
      setCatDialogOpen(false);
      onRefresh?.();
      return;
    }

    try {
      setSavingCat(true);
      if (editingCategory) {
        const res = await updateFinanceCategoryAction(editingCategory.id, {
          ...(!editingCategory.is_system ? { name: catName.trim(), color: catColor } : {}),
          monthly_budget_limit: catType === "income" ? null : parsedBudget,
        });
        if (res.success) {
          toast.success(`Đã cập nhật danh mục "${catName.trim()}"!`);
          setCatDialogOpen(false);
          onRefresh?.();
        } else {
          toast.error(res.error || "Không thể cập nhật danh mục.");
        }
      } else {
        const res = await createFinanceCategoryAction({
          name: catName.trim(),
          type: catType,
          color: catColor,
          monthly_budget_limit: catType === "income" ? null : parsedBudget,
        });
        if (res.success) {
          toast.success(`Đã tạo danh mục "${catName.trim()}"!`);
          setCatDialogOpen(false);
          onRefresh?.();
        } else {
          toast.error(res.error || "Không thể tạo danh mục.");
        }
      }
    } catch {
      toast.error("Lỗi khi lưu danh mục.");
    } finally {
      setSavingCat(false);
    }
  };

  const handleDeleteCategory = async (cat: FinanceCategory) => {
    if (cat.is_system) {
      toast.error("Không thể xóa danh mục mặc định của hệ thống.");
      return;
    }
    if (!confirm(`Xóa danh mục "${cat.name}"? Các giao dịch cũ vẫn được giữ lại.`)) return;

    if (isLocalDemoMode()) {
      deleteStoredItem(DEMO_STORAGE_KEYS.FINANCE_CATEGORIES, cat.id);
      toast.success(`Đã xóa danh mục "${cat.name}".`);
      onRefresh?.();
      return;
    }

    try {
      const res = await deleteFinanceCategoryAction(cat.id);
      if (res.success) {
        toast.success(`Đã xóa danh mục "${cat.name}".`);
        onRefresh?.();
      } else {
        toast.error(res.error || "Không thể xóa danh mục.");
      }
    } catch {
      toast.error("Lỗi kết nối khi xóa danh mục.");
    }
  };
  // 1. Calculate 6-Month Cashflow Data
  const monthlyCashflowData = React.useMemo(() => {
    const months = Array.from({ length: 6 }, (_, i) => {
      const d = subMonths(new Date(), 5 - i);
      return {
        date: d,
        monthLabel: `Thg ${format(d, "M", { locale: vi })}`,
        fullLabel: format(d, "MM/yyyy"),
        income: 0,
        expense: 0,
        savings: 0,
      };
    });

    transactions.forEach((tx) => {
      try {
        const txDate = parseISO(tx.transaction_date);
        const match = months.find((m) => isSameMonth(txDate, m.date));
        if (match) {
          const amountVnd = Number(tx.amount_in_vnd) || 0;
          if (tx.type === "income") {
            match.income += amountVnd;
          } else if (tx.type === "expense") {
            match.expense += amountVnd;
          }
        }
      } catch {}
    });

    return months.map((m) => ({
      name: m.monthLabel,
      fullLabel: m.fullLabel,
      "Thu nhập": m.income,
      "Chi tiêu": m.expense,
      "Tiết kiệm": Math.max(0, m.income - m.expense),
    }));
  }, [transactions]);

  // 2. Category PieChart data (top 6 categories + others)
  const pieData = React.useMemo(() => {
    const valid = categoryBudgets.filter((c) => c.actualSpentVnd > 0);
    if (valid.length === 0) return [];

    const top5 = valid.slice(0, 5);
    const others = valid.slice(5);

    const result = top5.map((c) => ({
      name: c.categoryName,
      value: c.actualSpentVnd,
      color: c.color,
    }));

    if (others.length > 0) {
      const otherTotal = others.reduce((sum, item) => sum + item.actualSpentVnd, 0);
      result.push({
        name: "Khác",
        value: otherTotal,
        color: "#9ca3af",
      });
    }

    return result;
  }, [categoryBudgets]);

  return (
    <div className="space-y-6">
      {/* 4 Summary Top Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Income Card */}
        <div className="rounded-xl border bg-card/60 p-4 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground uppercase">
            <span>Thu nhập tháng này</span>
            <TrendingUp className="h-4 w-4 text-emerald-500" />
          </div>
          <div className="text-2xl font-bold tracking-tight text-emerald-600">
            {formatCurrency(incomeThisMonthVnd, "VND")}
          </div>
          <p className="text-[11px] text-muted-foreground">
            Từ lương, thưởng và dự án
          </p>
        </div>

        {/* Expense Card */}
        <div className="rounded-xl border bg-card/60 p-4 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground uppercase">
            <span>Tổng chi tiêu tháng này</span>
            <TrendingDown className="h-4 w-4 text-rose-500" />
          </div>
          <div className="text-2xl font-bold tracking-tight text-rose-600">
            {formatCurrency(expenseThisMonthVnd, "VND")}
          </div>
          <p className="text-[11px] text-muted-foreground">
            Chi phí sinh hoạt & dịch vụ
          </p>
        </div>

        {/* Net Savings Card */}
        <div className="rounded-xl border bg-card/60 p-4 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground uppercase">
            <span>Dòng tiền thặng dư</span>
            <PiggyBank className="h-4 w-4 text-primary" />
          </div>
          <div className={cn("text-2xl font-bold tracking-tight", netSavingsThisMonthVnd >= 0 ? "text-primary" : "text-rose-500")}>
            {formatCurrency(netSavingsThisMonthVnd, "VND")}
          </div>
          <p className="text-[11px] text-muted-foreground">
            {netSavingsThisMonthVnd >= 0 ? "Tích lũy dương" : "Thâm hụt chi tiêu"}
          </p>
        </div>

        {/* Savings Rate Card */}
        <div className="rounded-xl border bg-card/60 p-4 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground uppercase">
            <span>Tỷ lệ tiết kiệm</span>
            <CheckCircle2 className="h-4 w-4 text-amber-500" />
          </div>
          <div className="text-2xl font-bold tracking-tight text-foreground">
            {savingsRate}%
          </div>
          <p className="text-[11px] text-muted-foreground">
            Mục tiêu khuyến nghị: &gt;20% thu nhập
          </p>
        </div>
      </div>

      {/* 2 Main Charts: 6-Month Cashflow & Category Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: 6-Month Thu/Chi BarChart (7 cols) */}
        <div className="lg:col-span-7 min-w-0 rounded-xl border bg-card/60 p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-foreground">
                Biểu đồ Dòng tiền 6 Tháng Gần Nhất
              </h3>
              <p className="text-xs text-muted-foreground">
                So sánh tổng thu nhập và chi phí thực tế theo từng tháng
              </p>
            </div>
          </div>

          <div className="h-72 w-full min-w-0">
            <ResponsiveContainer width="100%" height={280} minWidth={0}>
              <BarChart data={monthlyCashflowData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                <XAxis dataKey="name" stroke="#888888" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis
                  stroke="#888888"
                  fontSize={10}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(val: number) => {
                    const num = Number(val) || 0;
                    if (num === 0) return "0";
                    if (Math.abs(num) >= 1_000_000) {
                      const millions = num / 1_000_000;
                      return `${Number.isInteger(millions) ? millions : millions.toFixed(1)}Tr`;
                    }
                    if (Math.abs(num) >= 1_000) {
                      return `${Math.round(num / 1_000)}k`;
                    }
                    return String(Math.round(num));
                  }}
                />
                <Tooltip
                  formatter={(val: any) => formatCurrency(Number(val) || 0, "VND")}
                  contentStyle={{
                    backgroundColor: "rgba(23, 23, 23, 0.95)",
                    borderColor: "#333",
                    borderRadius: "8px",
                    color: "#f8fafc",
                    fontSize: "12px",
                  }}
                  itemStyle={{ color: "#f8fafc" }}
                  labelStyle={{ color: "#e2e8f0" }}
                />
                <Legend wrapperStyle={{ fontSize: "11px", paddingTop: "8px" }} />
                <Bar dataKey="Thu nhập" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={32} />
                <Bar dataKey="Chi tiêu" fill="#ef4444" radius={[4, 4, 0, 0]} maxBarSize={32} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Right: Category Distribution Donut Chart (5 cols) */}
        <div className="lg:col-span-5 min-w-0 rounded-xl border bg-card/60 p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-foreground flex items-center gap-1.5">
                <PieIcon className="h-4 w-4 text-primary" />
                Cơ cấu Chi tiêu Tháng này
              </h3>
              <p className="text-xs text-muted-foreground">
                Phân bổ chi phí theo các danh mục chính
              </p>
            </div>
          </div>

          {pieData.length > 0 ? (
            <div className="h-72 w-full min-w-0">
              <ResponsiveContainer width="100%" height={280} minWidth={0}>
                <PieChart>
                  <Pie
                    data={pieData}
                    cx="50%"
                    cy="44%"
                    innerRadius={48}
                    outerRadius={74}
                    paddingAngle={3}
                    dataKey="value"
                  >
                    {pieData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(val: any) => formatCurrency(Number(val) || 0, "VND")}
                    contentStyle={{
                      backgroundColor: "rgba(23, 23, 23, 0.95)",
                      borderColor: "#333",
                      borderRadius: "8px",
                      color: "#f8fafc",
                      fontSize: "12px",
                    }}
                    itemStyle={{ color: "#f8fafc" }}
                    labelStyle={{ color: "#e2e8f0" }}
                  />
                  <Legend
                    layout="horizontal"
                    verticalAlign="bottom"
                    align="center"
                    wrapperStyle={{ fontSize: "11px" }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-72 flex flex-col items-center justify-center text-center p-6 text-muted-foreground">
              <PieIcon className="h-8 w-8 mb-2 opacity-30" />
              <p className="text-xs">Chưa có giao dịch chi tiêu trong tháng này.</p>
            </div>
          )}
        </div>
      </div>

      {/* Monthly Budget Progress Bars per Category */}
      <div className="rounded-xl border bg-card/60 p-5 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-foreground">
              Hạn mức Ngân sách Theo Danh mục (Tháng {format(new Date(), "MM/yyyy")})
            </h3>
            <p className="text-xs text-muted-foreground">
              Theo dõi tỷ lệ chi tiêu thực tế so với giới hạn ngân sách hàng tháng
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={openCreateCategory}
            className="h-8 text-xs gap-1.5 self-start sm:self-auto"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Thêm danh mục / Ngân sách</span>
          </Button>
        </div>

        {categoryBudgets.length === 0 ? (
          <div className="rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">
            Chưa có danh mục chi tiêu nào để theo dõi hạn mức ngân sách trong tháng này.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {categoryBudgets.map((cat) => {
              const hasBudget = cat.budgetLimitVnd !== null && cat.budgetLimitVnd > 0;
              const isOverBudget = cat.percentUsed > 100;
              const isNearBudget = cat.percentUsed >= 80 && cat.percentUsed <= 100;
              const fullCategory = categories.find((c) => c.id === cat.categoryId);

              return (
                <div key={cat.categoryId} className="p-3.5 rounded-lg border bg-background/50 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: cat.color }}
                      />
                      <span className="font-semibold text-foreground truncate">{cat.categoryName}</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold text-foreground">
                        {formatCurrency(cat.actualSpentVnd, "VND")}
                      </span>
                      {hasBudget && (
                        <span className="text-muted-foreground">
                          / {formatCurrency(cat.budgetLimitVnd!, "VND")}
                        </span>
                      )}

                      {isOverBudget && (
                        <Badge variant="destructive" className="text-[10px] py-0 gap-1 h-5">
                          <AlertTriangle className="h-3 w-3" />
                          Vượt {cat.percentUsed}%
                        </Badge>
                      )}
                      {isNearBudget && (
                        <Badge variant="outline" className="text-[10px] py-0 border-amber-500/40 text-amber-600 bg-amber-500/10 h-5">
                          Cảnh báo {cat.percentUsed}%
                        </Badge>
                      )}
                      {fullCategory && (
                        <>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6 text-muted-foreground hover:text-primary"
                            onClick={() => openEditCategory(fullCategory)}
                            title="Sửa danh mục & hạn mức ngân sách"
                            aria-label={`Sửa ngân sách ${cat.categoryName}`}
                          >
                            <Pencil className="h-3 w-3" />
                          </Button>
                          {!fullCategory.is_system && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-6 w-6 text-muted-foreground hover:text-rose-500"
                              onClick={() => handleDeleteCategory(fullCategory)}
                              title="Xóa danh mục tùy chỉnh"
                              aria-label={`Xóa danh mục ${cat.categoryName}`}
                            >
                              <Trash2 className="h-3 w-3" />
                            </Button>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  {hasBudget ? (
                    <Progress
                      value={Math.min(100, cat.percentUsed)}
                      className={cn(
                        "h-2",
                        isOverBudget && "[&>div]:bg-rose-500",
                        isNearBudget && "[&>div]:bg-amber-500"
                      )}
                    />
                  ) : (
                    <p className="text-[11px] text-muted-foreground italic">
                      Chưa thiết lập hạn mức ngân sách tháng
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Category & Budget Create/Edit Dialog */}
      <Dialog open={catDialogOpen} onOpenChange={setCatDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleSaveCategory} className="space-y-4">
            <DialogHeader>
              <DialogTitle>
                {editingCategory ? "Cập nhật Danh mục & Ngân sách" : "Thêm Danh mục Tài chính"}
              </DialogTitle>
              <DialogDescription>
                {editingCategory?.is_system
                  ? "Bạn có thể điều chỉnh hạn mức chi tiêu hàng tháng cho danh mục mặc định này."
                  : "Thiết lập danh mục thu chi riêng và hạn mức chi tiêu hàng tháng (VND)."}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3 text-sm">
              <div className="space-y-1">
                <Label className="text-xs">Tên danh mục *</Label>
                <Input
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  disabled={Boolean(editingCategory?.is_system)}
                  placeholder="Ví dụ: Học tập & Sách, Gym & Sức khỏe..."
                  required
                />
              </div>

              {!editingCategory && (
                <div className="space-y-1">
                  <Label className="text-xs">Loại danh mục</Label>
                  <Select value={catType} onValueChange={(v) => setCatType(v as "expense" | "income")}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="expense">Khoản chi</SelectItem>
                      <SelectItem value="income">Khoản thu</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}

              {catType === "expense" && (
                <div className="space-y-1">
                  <Label className="text-xs">Hạn mức ngân sách hàng tháng (VND)</Label>
                  <Input
                    type="number"
                    min="0"
                    step="50000"
                    placeholder="Bỏ trống nếu không giới hạn"
                    value={catBudgetInput}
                    onChange={(e) => setCatBudgetInput(e.target.value)}
                  />
                </div>
              )}

              {!editingCategory?.is_system && (
                <div className="space-y-1">
                  <Label className="text-xs">Màu sắc</Label>
                  <div className="flex items-center gap-2 pt-1">
                    {CATEGORY_COLORS.map((c) => (
                      <button
                        type="button"
                        key={c}
                        onClick={() => setCatColor(c)}
                        className={cn(
                          "h-6 w-6 rounded-full border-2 transition-transform",
                          catColor === c ? "scale-110 border-foreground" : "border-transparent"
                        )}
                        style={{ backgroundColor: c }}
                        aria-label={`Chọn màu ${c}`}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" size="sm" onClick={() => setCatDialogOpen(false)}>
                Hủy
              </Button>
              <Button type="submit" size="sm" disabled={savingCat}>
                {savingCat ? "Đang lưu..." : editingCategory ? "Lưu thay đổi" : "Tạo danh mục"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

