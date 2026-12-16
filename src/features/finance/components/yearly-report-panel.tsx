"use client";

import React, { useMemo, useState } from "react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import { TransactionWithDetails } from "@/types/database.types";
import { formatCurrency } from "@/lib/currency/exchange-rate";
import { downloadTransactionsCsv } from "../utils/export-csv";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  CalendarRange,
  Download,
  Loader2,
  TrendingDown,
  TrendingUp,
  PiggyBank,
  Award,
} from "lucide-react";
import { isValid, parseISO } from "date-fns";

interface YearlyReportPanelProps {
  selectedYear: number;
  onYearChange: (year: number) => void;
  transactions: TransactionWithDetails[];
  previousYearTransactions?: TransactionWithDetails[];
  isLoading?: boolean;
}

export function YearlyReportPanel({
  selectedYear,
  onYearChange,
  transactions,
  previousYearTransactions = [],
  isLoading = false,
}: YearlyReportPanelProps) {
  const [granularity, setGranularity] = useState<"month" | "quarter">("month");

  const yearOptions = useMemo(() => {
    const current = new Date().getFullYear();
    return [current + 1, current, current - 1, current - 2, current - 3];
  }, []);

  const yearTxs = useMemo(
    () =>
      transactions.filter((tx) => {
        const d = parseISO(tx.transaction_date);
        return isValid(d) && d.getFullYear() === selectedYear;
      }),
    [transactions, selectedYear]
  );

  const prevYearTxs = useMemo(
    () =>
      previousYearTransactions.filter((tx) => {
        const d = parseISO(tx.transaction_date);
        return isValid(d) && d.getFullYear() === selectedYear - 1;
      }),
    [previousYearTransactions, selectedYear]
  );

  const totals = useMemo(() => {
    let income = 0;
    let expense = 0;
    for (const tx of yearTxs) {
      const amt = Number(tx.amount_in_vnd) || 0;
      if (tx.type === "income") income += amt;
      else if (tx.type === "expense") expense += amt;
    }

    let prevIncome = 0;
    let prevExpense = 0;
    for (const tx of prevYearTxs) {
      const amt = Number(tx.amount_in_vnd) || 0;
      if (tx.type === "income") prevIncome += amt;
      else if (tx.type === "expense") prevExpense += amt;
    }

    const net = income - expense;
    const prevNet = prevIncome - prevExpense;
    const savingsRate = income > 0 ? Math.round((net / income) * 100) : 0;

    return {
      income,
      expense,
      net,
      savingsRate,
      incomeDeltaPct:
        prevIncome > 0 ? Math.round(((income - prevIncome) / prevIncome) * 100) : null,
      expenseDeltaPct:
        prevExpense > 0 ? Math.round(((expense - prevExpense) / prevExpense) * 100) : null,
      netDeltaVnd: prevYearTxs.length > 0 ? net - prevNet : null,
    };
  }, [yearTxs, prevYearTxs]);

  const chartData = useMemo(() => {
    if (granularity === "quarter") {
      const buckets = [1, 2, 3, 4].map((q) => ({
        label: `Quý ${q}`,
        income: 0,
        expense: 0,
        net: 0,
      }));
      for (const tx of yearTxs) {
        const d = parseISO(tx.transaction_date);
        if (!isValid(d)) continue;
        const qIdx = Math.floor(d.getMonth() / 3);
        const amt = Number(tx.amount_in_vnd) || 0;
        if (tx.type === "income") buckets[qIdx].income += amt;
        else if (tx.type === "expense") buckets[qIdx].expense += amt;
      }
      return buckets.map((b) => ({ ...b, net: b.income - b.expense }));
    }

    const buckets = Array.from({ length: 12 }, (_, idx) => ({
      label: `T${idx + 1}`,
      income: 0,
      expense: 0,
      net: 0,
    }));
    for (const tx of yearTxs) {
      const d = parseISO(tx.transaction_date);
      if (!isValid(d)) continue;
      const mIdx = d.getMonth();
      const amt = Number(tx.amount_in_vnd) || 0;
      if (tx.type === "income") buckets[mIdx].income += amt;
      else if (tx.type === "expense") buckets[mIdx].expense += amt;
    }
    return buckets.map((b) => ({ ...b, net: b.income - b.expense }));
  }, [yearTxs, granularity]);

  const topExpenseCategories = useMemo(() => {
    const map = new Map<string, { name: string; color: string; totalVnd: number; count: number }>();
    for (const tx of yearTxs) {
      if (tx.type !== "expense") continue;
      const key = tx.category_id || "uncategorized";
      const existing = map.get(key) || {
        name: tx.category?.name || "Chưa phân loại",
        color: tx.category?.color || "#64748b",
        totalVnd: 0,
        count: 0,
      };
      existing.totalVnd += Number(tx.amount_in_vnd) || 0;
      existing.count += 1;
      map.set(key, existing);
    }
    return Array.from(map.values())
      .sort((a, b) => b.totalVnd - a.totalVnd)
      .slice(0, 5);
  }, [yearTxs]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border bg-card/60 p-4">
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-lg bg-indigo-500/10 text-indigo-500 flex items-center justify-center border border-indigo-500/20">
            <CalendarRange className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold">Báo Cáo Tổng Kết Năm &amp; Quý ({selectedYear})</h3>
            <p className="text-xs text-muted-foreground">
              Tổng hợp toàn bộ {yearTxs.length} giao dịch quy đổi VND trong năm {selectedYear}.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Select value={String(selectedYear)} onValueChange={(v) => onYearChange(Number(v))}>
            <SelectTrigger className="w-28 h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {yearOptions.map((yr) => (
                <SelectItem key={yr} value={String(yr)} className="text-xs">
                  Năm {yr}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div className="inline-flex rounded-lg border bg-background p-0.5">
            <button
              type="button"
              onClick={() => setGranularity("month")}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                granularity === "month"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              12 Tháng
            </button>
            <button
              type="button"
              onClick={() => setGranularity("quarter")}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                granularity === "quarter"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              4 Quý
            </button>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              downloadTransactionsCsv(yearTxs, `bao-cao-tai-chinh-${selectedYear}.csv`)
            }
            disabled={yearTxs.length === 0}
            className="h-8 gap-1.5 text-xs"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Xuất CSV năm</span>
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="rounded-xl border bg-card/40 p-10 flex items-center justify-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin text-primary" />
          <span>Đang tải toàn bộ giao dịch năm {selectedYear}...</span>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border bg-card p-4 space-y-1">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Tổng Thu Năm {selectedYear}</span>
                <TrendingUp className="h-4 w-4 text-emerald-500" />
              </div>
              <p className="text-lg font-bold font-mono text-emerald-600 dark:text-emerald-400">
                {formatCurrency(totals.income, "VND")}
              </p>
              {totals.incomeDeltaPct !== null && (
                <p className="text-[11px] text-muted-foreground">
                  So với {selectedYear - 1}: {totals.incomeDeltaPct >= 0 ? "+" : ""}
                  {totals.incomeDeltaPct}%
                </p>
              )}
            </div>

            <div className="rounded-xl border bg-card p-4 space-y-1">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Tổng Chi Năm {selectedYear}</span>
                <TrendingDown className="h-4 w-4 text-rose-500" />
              </div>
              <p className="text-lg font-bold font-mono text-rose-600 dark:text-rose-400">
                {formatCurrency(totals.expense, "VND")}
              </p>
              {totals.expenseDeltaPct !== null && (
                <p className="text-[11px] text-muted-foreground">
                  So với {selectedYear - 1}: {totals.expenseDeltaPct >= 0 ? "+" : ""}
                  {totals.expenseDeltaPct}%
                </p>
              )}
            </div>

            <div className="rounded-xl border bg-card p-4 space-y-1">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Tích Lũy Ròng</span>
                <PiggyBank className="h-4 w-4 text-blue-500" />
              </div>
              <p
                className={`text-lg font-bold font-mono ${
                  totals.net >= 0
                    ? "text-blue-600 dark:text-blue-400"
                    : "text-rose-600 dark:text-rose-400"
                }`}
              >
                {formatCurrency(totals.net, "VND")}
              </p>
              {totals.netDeltaVnd !== null && (
                <p className="text-[11px] text-muted-foreground">
                  Chênh lệch: {totals.netDeltaVnd >= 0 ? "+" : ""}
                  {formatCurrency(totals.netDeltaVnd, "VND")}
                </p>
              )}
            </div>

            <div className="rounded-xl border bg-card p-4 space-y-1">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Tỷ Lệ Tiết Kiệm Năm</span>
                <Award className="h-4 w-4 text-amber-500" />
              </div>
              <p className="text-lg font-bold font-mono">{totals.savingsRate}%</p>
              <p className="text-[11px] text-muted-foreground">
                Số giao dịch: {yearTxs.length}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 rounded-xl border bg-card p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Biểu đồ Thu / Chi / Tích Lũy theo {granularity === "month" ? "Tháng" : "Quý"}
                </h4>
              </div>
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis
                      tick={{ fontSize: 11 }}
                      tickFormatter={(v) =>
                        Math.abs(v) >= 1_000_000
                          ? `${(v / 1_000_000).toFixed(0)}M`
                          : Math.abs(v) >= 1_000
                            ? `${(v / 1_000).toFixed(0)}k`
                            : String(v)
                      }
                    />
                    <Tooltip
                      formatter={(val: number) => formatCurrency(Number(val) || 0, "VND")}
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="income" name="Thu nhập" fill="#10b981" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="expense" name="Chi tiêu" fill="#f43f5e" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="net" name="Ròng" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-xl border bg-card p-4 space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Top 5 Danh Mục Chi Lớn Nhất
              </h4>
              {topExpenseCategories.length === 0 ? (
                <p className="text-xs text-muted-foreground py-8 text-center">
                  Chưa có khoản chi tiêu nào trong năm {selectedYear}.
                </p>
              ) : (
                <div className="space-y-3">
                  {topExpenseCategories.map((cat) => {
                    const pct =
                      totals.expense > 0 ? Math.round((cat.totalVnd / totals.expense) * 100) : 0;
                    return (
                      <div key={cat.name} className="space-y-1">
                        <div className="flex items-center justify-between text-xs gap-2">
                          <span className="font-medium truncate flex items-center gap-1.5">
                            <span
                              className="h-2.5 w-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: cat.color }}
                            />
                            {cat.name}
                          </span>
                          <Badge variant="outline" className="text-[10px] font-mono shrink-0">
                            {pct}% ({cat.count})
                          </Badge>
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-muted-foreground font-mono">
                          <div className="flex-1 h-1.5 rounded-full bg-muted overflow-hidden mr-2">
                            <div
                              className="h-full rounded-full"
                              style={{ width: `${Math.min(100, pct)}%`, backgroundColor: cat.color }}
                            />
                          </div>
                          <span>{formatCurrency(cat.totalVnd, "VND")}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
