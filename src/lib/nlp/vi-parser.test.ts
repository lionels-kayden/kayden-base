import { describe, expect, it } from "vitest";
import { parseVietnameseMoney, parseVietnameseNaturalInput } from "./vi-parser";

describe("parseVietnameseMoney", () => {
  it("parses colloquial Vietnamese money tiers accurately", () => {
    expect(parseVietnameseMoney("cà phê 45k")?.amount).toBe(45_000);
    expect(parseVietnameseMoney("2tr5 tiền nhà")?.amount).toBe(2_500_000);
    expect(parseVietnameseMoney("1 củ rưỡi")?.amount).toBe(1_500_000);
    expect(parseVietnameseMoney("1.5 tỷ")?.amount).toBe(1_500_000_000);
  });

  it("never misreads weights, distances, bottle counts, shifts, or room numbers as money", () => {
    expect(parseVietnameseMoney("20g trà sữa")).toBeNull();
    expect(parseVietnameseMoney("chạy bộ 6h 5 km")).toBeNull();
    expect(parseVietnameseMoney("mua 2 chai nước")).toBeNull();
    expect(parseVietnameseMoney("họp phòng 3002")).toBeNull();
    expect(parseVietnameseMoney("trực 2 ca chiều")).toBeNull();
  });
});

describe("parseVietnameseNaturalInput", () => {
  const ref = new Date(2026, 11, 15, 9, 0, 0, 0); // 2026-12-15 09:00

  it("preserves Vietnamese compound words containing time keywords", () => {
    const res1 = parseVietnameseNaturalInput("Tối ưu SQL ngày mai 10h", ref);
    expect(res1.cleanedDescription).toBe("Tối ưu SQL");
    expect(res1.date?.getDate()).toBe(16);
    expect(res1.date?.getHours()).toBe(10);

    const res2 = parseVietnameseNaturalInput("Sáng tạo nội dung 14h30", ref);
    expect(res2.cleanedDescription).toBe("Sáng tạo nội dung");
    expect(res2.date?.getHours()).toBe(14);
    expect(res2.date?.getMinutes()).toBe(30);
  });

  it("handles night hours (1..4h đêm) and evening hours cleanly", () => {
    const night = parseVietnameseNaturalInput("Deploy server 2h đêm mai", ref);
    expect(night.date?.getHours()).toBe(2);

    const evening = parseVietnameseNaturalInput("Họp team 9h tối mai", ref);
    expect(evening.date?.getHours()).toBe(21);
  });

  it("respects stripMoney: false in Calendar mode", () => {
    const res = parseVietnameseNaturalInput("Đóng 500k tiền mạng 15h ngày mai", ref, {
      stripMoney: false,
    });
    expect(res.cleanedDescription).toContain("500k");
    expect(res.date?.getHours()).toBe(15);
  });
});
