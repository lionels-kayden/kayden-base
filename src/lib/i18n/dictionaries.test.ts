import { describe, it, expect } from "vitest";
import { DICTIONARIES } from "./dictionaries";

function collectLeafKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      keys.push(...collectLeafKeys(v as Record<string, unknown>, full));
    } else {
      keys.push(full);
      expect(typeof v, `Expected string at ${full}`).toBe("string");
      expect(String(v).trim().length, `Expected non-empty value at ${full}`).toBeGreaterThan(0);
    }
  }
  return keys.sort();
}

describe("i18n dictionaries", () => {
  it("keeps identical key structure and non-empty strings for vi and en", () => {
    const viKeys = collectLeafKeys(DICTIONARIES.vi as unknown as Record<string, unknown>);
    const enKeys = collectLeafKeys(DICTIONARIES.en as unknown as Record<string, unknown>);
    expect(viKeys).toEqual(enKeys);
  });
});
