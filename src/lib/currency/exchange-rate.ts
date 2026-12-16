import { CurrencyCode } from "@/types/database.types";
export type { CurrencyCode };

export const SUPPORTED_CURRENCIES: readonly CurrencyCode[] = [
  "VND",
  "USD",
  "EUR",
  "JPY",
  "GBP",
  "SGD",
  "USDT",
] as const;

export const DEFAULT_CURRENCY: CurrencyCode = "VND";

const CACHE_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours in milliseconds

// Baseline offline rates (Rate in VND for 1 unit of foreign currency)
export const BASELINE_RATES_TO_VND: Record<CurrencyCode, number> = {
  VND: 1,
  USD: 25450,
  EUR: 27500,
  JPY: 168.5,
  GBP: 32600,
  SGD: 19100,
  USDT: 25480,
};

interface CacheEntry {
  timestamp: number;
  ratesToVND: Record<CurrencyCode, number>;
}

let inMemoryCache: CacheEntry | null = null;

/**
 * Fetches the latest exchange rates relative to VND.
 * Checks 12-hour in-memory cache first, then attempts public open-er endpoint,
 * and falls back safely to hardened baseline rates if offline or rate-limited.
 */
export async function getExchangeRates(): Promise<Record<CurrencyCode, number>> {
  const now = Date.now();

  if (inMemoryCache && now - inMemoryCache.timestamp < CACHE_TTL_MS) {
    return inMemoryCache.ratesToVND;
  }

  try {
    const apiKey = process.env.EXCHANGE_RATE_API_KEY;
    const url = apiKey
      ? `https://v6.exchangerate-api.com/v6/${apiKey}/latest/VND`
      : "https://open.er-api.com/v6/latest/VND";

    const response = await fetch(url, {
      next: { revalidate: 43200 }, // 12 hours Next.js cache
    });

    if (!response.ok) {
      throw new Error(`Failed to fetch exchange rates: HTTP ${response.status}`);
    }

    const data = await response.json();
    const rawRates = (data.conversion_rates ?? data.rates) as Record<string, number> | undefined;

    if (!rawRates || typeof rawRates !== "object") {
      throw new Error("Invalid exchange rate API response structure");
    }

    // In open.er-api.com/v6/latest/VND, rawRates[CURRENCY] is how many foreign units = 1 VND
    // So 1 unit of CURRENCY in VND = 1 / rawRates[CURRENCY]
    const calculatedRatesToVND: Record<CurrencyCode, number> = {
      VND: 1,
      USD: rawRates.USD ? 1 / rawRates.USD : BASELINE_RATES_TO_VND.USD,
      EUR: rawRates.EUR ? 1 / rawRates.EUR : BASELINE_RATES_TO_VND.EUR,
      JPY: rawRates.JPY ? 1 / rawRates.JPY : BASELINE_RATES_TO_VND.JPY,
      GBP: rawRates.GBP ? 1 / rawRates.GBP : BASELINE_RATES_TO_VND.GBP,
      SGD: rawRates.SGD ? 1 / rawRates.SGD : BASELINE_RATES_TO_VND.SGD,
      USDT: rawRates.USD ? (1 / rawRates.USD) * 1.001 : BASELINE_RATES_TO_VND.USDT, // USDT pegged to USD with slight premium
    };

    inMemoryCache = {
      timestamp: now,
      ratesToVND: calculatedRatesToVND,
    };

    return calculatedRatesToVND;
  } catch (error) {
    console.warn(
      "[ExchangeRateService] Network fetch failed, falling back to baseline offline rates:",
      error instanceof Error ? error.message : error
    );

    if (inMemoryCache) {
      return inMemoryCache.ratesToVND;
    }

    return BASELINE_RATES_TO_VND;
  }
}

/**
 * Pure synchronous conversion using an already-fetched rates map (avoids client-side network fetches).
 */
export function convertCurrencyWithRates(
  amount: number,
  from: CurrencyCode,
  to: CurrencyCode = DEFAULT_CURRENCY,
  rates: Record<CurrencyCode, number> = BASELINE_RATES_TO_VND
): { convertedAmount: number; rate: number } {
  if (amount === 0 || from === to) {
    return {
      convertedAmount: amount,
      rate: 1,
    };
  }

  const fromRateToVND = rates[from] ?? BASELINE_RATES_TO_VND[from];
  const toRateToVND = rates[to] ?? BASELINE_RATES_TO_VND[to];

  const amountInVND = amount * fromRateToVND;
  const convertedAmount = to === "VND" ? amountInVND : amountInVND / toRateToVND;
  const directRate = fromRateToVND / toRateToVND;

  return {
    convertedAmount: to === "VND" ? Math.round(convertedAmount) : Number(convertedAmount.toFixed(4)),
    rate: Number(directRate.toFixed(6)),
  };
}

/**
 * Converts an amount from one currency to another (default target: 'VND').
 *
 * @param amount Numeric value to convert
 * @param from Source currency code
 * @param to Destination currency code (defaults to 'VND')
 * @returns Object containing convertedAmount and the exchange rate used
 */
export async function convertCurrency(
  amount: number,
  from: CurrencyCode,
  to: CurrencyCode = DEFAULT_CURRENCY
): Promise<{ convertedAmount: number; rate: number }> {
  if (amount === 0 || from === to) {
    return {
      convertedAmount: amount,
      rate: 1,
    };
  }

  const rates = await getExchangeRates();
  return convertCurrencyWithRates(amount, from, to, rates);
}

/**
 * Formats a currency amount using Vietnamese locale standards.
 *
 * @param amount Numeric value
 * @param currency Currency code (defaults to 'VND')
 * @returns Formatted string (e.g. "50.000 ₫", "120,50 $", "500 USDT")
 */
export function formatCurrency(
  amount: number,
  currency: CurrencyCode = DEFAULT_CURRENCY
): string {
  const safeAmount = Number.isFinite(Number(amount)) ? Number(amount) : 0;

  if (currency === "USDT") {
    const formattedNum = new Intl.NumberFormat("vi-VN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 4,
    }).format(safeAmount);
    return `${formattedNum} USDT`;
  }

  const fractionDigits = currency === "VND" || currency === "JPY" ? 0 : 2;

  try {
    return new Intl.NumberFormat("vi-VN", {
      style: "currency",
      currency: currency,
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    }).format(safeAmount);
  } catch {
    const fallbackNum = new Intl.NumberFormat("vi-VN", {
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    }).format(safeAmount);
    return `${fallbackNum} ${currency}`;
  }
}

