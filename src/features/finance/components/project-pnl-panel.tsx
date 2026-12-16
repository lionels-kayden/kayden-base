"use client";

import React, { useMemo } from "react";
import {
  CurrencyCode,
  KanbanCardWithDetails,
  Project,
  TransactionWithDetails,
} from "@/types/database.types";
import {
  BASELINE_RATES_TO_VND,
  formatCurrency,
} from "@/lib/currency/exchange-rate";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { Briefcase, Clock, TrendingDown, TrendingUp } from "lucide-react";
import { cn } from "@/lib/utils";

export interface ProjectPnlRow {
  projectId: string;
  projectName: string;
  color: string;
  budgetVnd: number;
  loggedHours: number;
  laborCostVnd: number;
  recordedIncomeVnd: number;
  recordedExpenseVnd: number;
  totalCostVnd: number;
  netProfitVnd: number;
  budgetRemainingVnd: number | null;
  budgetUsedPercent: number;
}

export function computeProjectPnlRows(params: {
  projects: Project[];
  cards: Pick<KanbanCardWithDetails, "project_id" | "stopwatch_total_seconds">[];
  transactions: Pick<TransactionWithDetails, "project_id" | "type" | "amount_in_vnd">[];
  exchangeRates?: Record<CurrencyCode, number>;
}): ProjectPnlRow[] {
  const { projects, cards, transactions, exchangeRates = BASELINE_RATES_TO_VND } = params;

  return projects.map((project) => {
    const rateToVnd =
      Number(exchangeRates[project.currency]) || BASELINE_RATES_TO_VND[project.currency] || 1;
    const budgetVnd = Math.round((Number(project.total_budget) || 0) * rateToVnd);

    const totalSeconds = cards
      .filter((c) => c.project_id === project.id)
      .reduce((sum, c) => sum + (Number(c.stopwatch_total_seconds) || 0), 0);
    const loggedHours = Math.round((totalSeconds / 3600) * 100) / 100;

    // default_hourly_rate is stored in project's currency (or VND by default)
    const hourlyRateVnd = (Number(project.default_hourly_rate) || 0) * rateToVnd;
    const laborCostVnd = Math.round((totalSeconds / 3600) * hourlyRateVnd);

    let recordedIncomeVnd = 0;
    let recordedExpenseVnd = 0;
    for (const tx of transactions) {
      if (tx.project_id !== project.id) continue;
      const amountVnd = Number(tx.amount_in_vnd) || 0;
      if (tx.type === "income") recordedIncomeVnd += amountVnd;
      if (tx.type === "expense") recordedExpenseVnd += amountVnd;
    }

    const totalCostVnd = recordedExpenseVnd + laborCostVnd;
    // Never fabricate revenue from budget when recordedIncomeVnd === 0
    const netProfitVnd = recordedIncomeVnd - totalCostVnd;
    const budgetRemainingVnd = budgetVnd > 0 ? budgetVnd - totalCostVnd : null;
    const budgetUsedPercent =
      budgetVnd > 0 ? Math.round((totalCostVnd / budgetVnd) * 100) : 0;

    return {
      projectId: project.id,
      projectName: project.name,
      color: project.color || "#3b82f6",
      budgetVnd,
      loggedHours,
      laborCostVnd,
      recordedIncomeVnd,
      recordedExpenseVnd,
      totalCostVnd,
      netProfitVnd,
      budgetRemainingVnd,
      budgetUsedPercent,
    };
  });
}

interface ProjectPnlPanelProps {
  projects: Project[];
  cards: Pick<KanbanCardWithDetails, "project_id" | "stopwatch_total_seconds">[];
  transactions: Pick<TransactionWithDetails, "project_id" | "type" | "amount_in_vnd">[];
  exchangeRates?: Record<CurrencyCode, number>;
}

export function ProjectPnlPanel({
  projects,
  cards,
  transactions,
  exchangeRates = BASELINE_RATES_TO_VND,
}: ProjectPnlPanelProps) {
  const rows = useMemo(
    () => computeProjectPnlRows({ projects, cards, transactions, exchangeRates }),
    [projects, cards, transactions, exchangeRates]
  );

  if (rows.length === 0) {
    return null;
  }

  return (
    <div className="rounded-xl border bg-card/60 p-5 shadow-xs space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-bold flex items-center gap-2">
            <Briefcase className="h-4 w-4 text-primary" />
            <span>Báo cáo Lãi/Lỗ theo Dự án (4gaBoards Project P&amp;L)</span>
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Kết hợp tự động giờ công Stopwatch từ 4gaBoards × đơn giá giờ công với thu/chi gắn dự án.
          </p>
        </div>
        <Badge variant="secondary" className="text-[11px] self-start sm:self-auto">
          {rows.length} dự án đang theo dõi
        </Badge>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {rows.map((row) => {
          const isNeutral = row.recordedIncomeVnd === 0 && row.totalCostVnd === 0;
          const isPositive = row.netProfitVnd > 0;
          const isNegative = row.netProfitVnd < 0;
          return (
            <div
              key={row.projectId}
              className="rounded-xl border bg-background/70 p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="h-3 w-3 rounded-full shrink-0"
                    style={{ backgroundColor: row.color }}
                  />
                  <h4 className="font-semibold text-sm truncate">{row.projectName}</h4>
                </div>
                <Badge
                  variant="outline"
                  className={cn(
                    "text-[11px] font-mono shrink-0 gap-1",
                    isNeutral
                      ? "bg-muted/50 text-muted-foreground border-border"
                      : isPositive
                        ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                        : isNegative
                          ? "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/30"
                          : "bg-muted/50 text-foreground border-border"
                  )}
                >
                  {isNeutral ? null : row.netProfitVnd >= 0 ? (
                    <TrendingUp className="h-3 w-3" />
                  ) : (
                    <TrendingDown className="h-3 w-3" />
                  )}
                  <span>
                    {isNeutral
                      ? "0 ₫ · Chưa phát sinh"
                      : `Lãi/Lỗ thực: ${isPositive ? "+" : ""}${formatCurrency(row.netProfitVnd, "VND")}`}
                  </span>
                </Badge>
              </div>

              <div className="grid grid-cols-2 xl:grid-cols-4 gap-2 text-xs">
                <div className="rounded-lg bg-muted/40 p-2">
                  <span className="text-[10px] text-muted-foreground block">Ngân sách</span>
                  <span className="font-semibold font-mono">
                    {formatCurrency(row.budgetVnd, "VND")}
                  </span>
                </div>
                <div className="rounded-lg bg-muted/40 p-2">
                  <span className="text-[10px] text-muted-foreground block">Thu dự án</span>
                  <span className="font-semibold font-mono text-emerald-600 dark:text-emerald-400">
                    {formatCurrency(row.recordedIncomeVnd, "VND")}
                  </span>
                </div>
                <div className="rounded-lg bg-muted/40 p-2">
                  <span className="text-[10px] text-muted-foreground block">Chi trực tiếp</span>
                  <span className="font-semibold font-mono text-rose-600 dark:text-rose-400">
                    {formatCurrency(row.recordedExpenseVnd, "VND")}
                  </span>
                </div>
                <div className="rounded-lg bg-muted/40 p-2">
                  <span className="text-[10px] text-muted-foreground flex items-center gap-1">
                    <Clock className="h-2.5 w-2.5" />
                    {row.loggedHours}h công
                  </span>
                  <span className="font-semibold font-mono text-amber-600 dark:text-amber-400">
                    {formatCurrency(row.laborCostVnd, "VND")}
                  </span>
                </div>
              </div>

              {row.budgetVnd > 0 && row.budgetRemainingVnd !== null && (
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-muted-foreground">
                    <span>Ngân sách còn lại / đã dùng</span>
                    <div className="flex items-center gap-2 font-mono">
                      <span
                        className={cn(
                          "font-semibold",
                          row.budgetRemainingVnd < 0
                            ? "text-rose-600 dark:text-rose-400"
                            : "text-emerald-600 dark:text-emerald-400"
                        )}
                      >
                        Còn lại: {formatCurrency(row.budgetRemainingVnd, "VND")}
                      </span>
                      <span className="font-bold text-foreground">
                        ({row.budgetUsedPercent}%)
                      </span>
                    </div>
                  </div>
                  <Progress
                    value={Math.min(100, row.budgetUsedPercent)}
                    className="h-1.5"
                    indicatorClassName={
                      row.budgetUsedPercent > 90
                        ? "bg-rose-500"
                        : row.budgetUsedPercent > 70
                          ? "bg-amber-500"
                          : "bg-emerald-500"
                    }
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
