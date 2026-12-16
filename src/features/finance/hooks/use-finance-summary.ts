"use client";

import { useMemo } from "react";
import {
  Wallet,
  FinanceCategory,
  TransactionWithDetails,
  ExpenseSplitWithParticipants,
  SubscriptionWithDetails,
  CurrencyCode,
  DebtSettlementSummary,
  CategorySpendingSummary,
} from "@/types/database.types";
import {
  differenceInCalendarDays,
  isSameMonth,
  isValid,
  parseISO,
  startOfDay,
} from "date-fns";

interface UseFinanceSummaryProps {
  wallets: Wallet[];
  transactions: TransactionWithDetails[];
  categories: FinanceCategory[];
  splits: ExpenseSplitWithParticipants[];
  subscriptions: SubscriptionWithDetails[];
  exchangeRates: Record<CurrencyCode, number>;
}

export function useFinanceSummary({
  wallets,
  transactions,
  categories,
  splits,
  subscriptions,
  exchangeRates,
}: UseFinanceSummaryProps) {
  // 1. Multi-Currency Net Worth in VND
  const { totalNetWorthVnd, walletSummaries, currencyDistribution } = useMemo(() => {
    let totalVnd = 0;
    const currDist: Record<CurrencyCode, { native: number; inVnd: number }> = {
      VND: { native: 0, inVnd: 0 },
      USD: { native: 0, inVnd: 0 },
      EUR: { native: 0, inVnd: 0 },
      JPY: { native: 0, inVnd: 0 },
      GBP: { native: 0, inVnd: 0 },
      SGD: { native: 0, inVnd: 0 },
      USDT: { native: 0, inVnd: 0 },
    };

    const summaries = wallets
      .filter((w) => !w.is_archived)
      .map((w) => {
        const rate = Number(exchangeRates[w.currency]) || 1;
        const balanceVal = Number(w.balance) || 0;
        const inVnd = Math.round(balanceVal * rate);
        totalVnd += inVnd;

        if (!currDist[w.currency]) {
          currDist[w.currency] = { native: 0, inVnd: 0 };
        }
        currDist[w.currency].native += balanceVal;
        currDist[w.currency].inVnd += inVnd;

        return {
          ...w,
          balanceInVnd: inVnd,
          rateToVnd: rate,
        };
      });

    return {
      totalNetWorthVnd: totalVnd,
      walletSummaries: summaries,
      currencyDistribution: currDist,
    };
  }, [wallets, exchangeRates]);

  // 2. Current Month Cashflow (Income, Expense, Net Savings)
  const currentMonthMetrics = useMemo(() => {
    const now = new Date();
    let income = 0;
    let expense = 0;

    transactions.forEach((tx) => {
      try {
        const txDate = parseISO(tx.transaction_date);
        if (isValid(txDate) && isSameMonth(txDate, now)) {
          const amountVnd = Number(tx.amount_in_vnd) || 0;
          if (tx.type === "income") {
            income += amountVnd;
          } else if (tx.type === "expense") {
            expense += amountVnd;
          }
        }
      } catch {}
    });

    const netSavings = income - expense;
    const savingsRate = income > 0 ? Math.round((netSavings / income) * 100) : 0;

    return {
      incomeVnd: income,
      expenseVnd: expense,
      netSavingsVnd: netSavings,
      savingsRate,
    };
  }, [transactions]);

  // 3. Category Budgets & Actual Spending This Month (includes uncategorized expenses)
  const categoryBudgets = useMemo(() => {
    const now = new Date();
    const spendingMap: Record<string, number> = {};
    let uncategorizedSpent = 0;
    const knownExpenseIds = new Set(
      categories.filter((c) => c.type === "expense").map((c) => c.id)
    );

    transactions.forEach((tx) => {
      if (tx.type === "expense") {
        try {
          const txDate = parseISO(tx.transaction_date);
          if (isValid(txDate) && isSameMonth(txDate, now)) {
            const amountVnd = Number(tx.amount_in_vnd) || 0;
            if (tx.category_id && knownExpenseIds.has(tx.category_id)) {
              spendingMap[tx.category_id] =
                (spendingMap[tx.category_id] || 0) + amountVnd;
            } else {
              uncategorizedSpent += amountVnd;
            }
          }
        } catch {}
      }
    });

    const expenseCategories = categories.filter((c) => c.type === "expense");

    const summaries: CategorySpendingSummary[] = expenseCategories.map((c) => {
      const spent = spendingMap[c.id] || 0;
      const budget = c.monthly_budget_limit ? Number(c.monthly_budget_limit) || null : null;
      const percent = budget && budget > 0 ? Math.round((spent / budget) * 100) : 0;

      return {
        categoryId: c.id,
        categoryName: c.name,
        color: c.color || "#6b7280",
        icon: c.icon || "tag",
        actualSpentVnd: spent,
        budgetLimitVnd: budget,
        percentUsed: percent,
      };
    });

    if (uncategorizedSpent > 0) {
      summaries.push({
        categoryId: "uncategorized",
        categoryName: "Chưa phân loại",
        color: "#94a3b8",
        icon: "tag",
        actualSpentVnd: uncategorizedSpent,
        budgetLimitVnd: null,
        percentUsed: 0,
      });
    }

    // Sort by highest expenditure
    return summaries.sort((a, b) => b.actualSpentVnd - a.actualSpentVnd);
  }, [categories, transactions]);

  // 4. Debt Matrix (Who Owes Whom from Split Bills)
  const debtMatrix = useMemo(() => {
    const participantMap: Record<string, DebtSettlementSummary> = {};
    let totalPendingReceivables = 0;

    splits.forEach((split) => {
      const rate = Number(exchangeRates[split.currency]) || 1;

      (split.participants || []).forEach((p) => {
        const paidVal = Number(p.paid_amount) || 0;
        const owedVal = Number(p.owed_amount) || 0;
        const remainingVal = Math.max(0, owedVal - paidVal);

        if (!p.is_settled && remainingVal > 0) {
          const remainingInVnd = Math.round(remainingVal * rate);
          const paidInVnd = Math.round(paidVal * rate);
          const nameKey = p.participant_name.trim().toLowerCase();
          totalPendingReceivables += remainingInVnd;

          if (!participantMap[nameKey]) {
            participantMap[nameKey] = {
              participantName: p.participant_name.trim(),
              participantEmail: p.participant_email,
              totalOwedVnd: 0,
              totalPaidVnd: 0,
              netOwedVnd: 0,
              splitCount: 0,
              splits: [],
            };
          }

          participantMap[nameKey].totalOwedVnd += Math.round(owedVal * rate);
          participantMap[nameKey].totalPaidVnd += paidInVnd;
          participantMap[nameKey].netOwedVnd += remainingInVnd;
          participantMap[nameKey].splitCount += 1;
          participantMap[nameKey].splits.push({
            splitId: split.id,
            splitTitle: split.title,
            participantId: p.id,
            owedAmount: remainingVal,
            currency: split.currency,
            owedInVnd: remainingInVnd,
            isSettled: false,
          });
        }
      });
    });

    return {
      totalPendingReceivablesVnd: totalPendingReceivables,
      debtors: Object.values(participantMap).sort((a, b) => b.netOwedVnd - a.netOwedVnd),
    };
  }, [splits, exchangeRates]);

  // 5. Recurring Subscriptions Monthly Burn Rate & 3-Day Upcoming Alerts
  const subscriptionsSummary = useMemo(() => {
    let monthlyBurnVnd = 0;
    const upcomingAlerts: SubscriptionWithDetails[] = [];
    const today = new Date();

    subscriptions.forEach((sub) => {
      if (sub.status === "active") {
        const rate = Number(exchangeRates[sub.currency]) || 1;
        const subInVnd = Math.round((Number(sub.amount) || 0) * rate);

        // Normalize to monthly cost
        switch (sub.billing_cycle) {
          case "weekly":
            monthlyBurnVnd += subInVnd * 4.33;
            break;
          case "quarterly":
            monthlyBurnVnd += Math.round(subInVnd / 3);
            break;
          case "yearly":
            monthlyBurnVnd += Math.round(subInVnd / 12);
            break;
          case "monthly":
          default:
            monthlyBurnVnd += subInVnd;
            break;
        }

        // Check if overdue OR due within remind_days_before (calendar-day accurate)
        try {
          const nextDate = parseISO(sub.next_billing_date);
          if (isValid(nextDate)) {
            const daysUntil = differenceInCalendarDays(nextDate, startOfDay(today));
            if (daysUntil <= (sub.remind_days_before || 3)) {
              upcomingAlerts.push(sub);
            }
          }
        } catch {}
      }
    });

    return {
      monthlyBurnVnd: Math.round(monthlyBurnVnd),
      yearlyBurnVnd: Math.round(monthlyBurnVnd * 12),
      upcomingAlerts,
    };
  }, [subscriptions, exchangeRates]);

  return {
    totalNetWorthVnd,
    walletSummaries,
    currencyDistribution,
    currentMonthMetrics,
    categoryBudgets,
    debtMatrix,
    subscriptionsSummary,
  };
}

