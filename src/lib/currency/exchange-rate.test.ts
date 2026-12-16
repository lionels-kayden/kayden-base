import { describe, expect, it } from "vitest";
import {
  BASELINE_RATES_TO_VND,
  convertCurrencyWithRates,
  formatCurrency,
} from "./exchange-rate";

describe("convertCurrencyWithRates", () => {
  it("returns exact identity when currencies match or amount is zero", () => {
    expect(convertCurrencyWithRates(150, "USD", "USD")).toEqual({
      convertedAmount: 150,
      rate: 1,
    });
    expect(convertCurrencyWithRates(0, "USD", "VND")).toEqual({
      convertedAmount: 0,
      rate: 1,
    });
  });

  it("converts USD -> VND and cross-currencies using provided rate map", () => {
    const customRates = {
      ...BASELINE_RATES_TO_VND,
      USD: 25000,
      EUR: 27500,
    };

    const usdToVnd = convertCurrencyWithRates(100, "USD", "VND", customRates);
    expect(usdToVnd.convertedAmount).toBe(2_500_000);
    expect(usdToVnd.rate).toBe(25000);

    const usdToEur = convertCurrencyWithRates(110, "USD", "EUR", customRates);
    expect(usdToEur.convertedAmount).toBe(100);
  });
});

describe("formatCurrency", () => {
  it("formats VND and USD cleanly", () => {
    expect(formatCurrency(1500000, "VND")).toMatch(/1[.,]500[.,]000/);
    expect(formatCurrency(42.5, "USD")).toMatch(/42[.,]5/);
  });
});
