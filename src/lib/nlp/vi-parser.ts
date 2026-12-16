import { addDays, nextDay, setHours, setMinutes, startOfDay, startOfWeek, Day } from "date-fns";
import { formatCurrency } from "@/lib/currency/exchange-rate";

export interface ParsedMoneyResult {
  amount: number;
  rawMatch: string;
  confidence: number;
  formatted: string;
}

export interface ParsedNaturalInput {
  originalText: string;
  money: ParsedMoneyResult | null;
  date: Date | null;
  categorySuggestion?: string;
  cleanedDescription: string;
}

/**
 * Normalizes Vietnamese strings: lowercases and normalizes spaces.
 */
function normalizeVi(str: string): string {
  return str
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function parseLocaleNumber(raw: string): number {
  // Handle thousands separators like "1.500" or "1,500" vs decimals like "1.5" or "2,5"
  if (/^\d{1,3}(?:\.\d{3})+$/.test(raw) || /^\d{1,3}(?:,\d{3})+$/.test(raw)) {
    return parseInt(raw.replace(/[.,]/g, ""), 10);
  }
  return parseFloat(raw.replace(",", "."));
}

function maskNonTemporalPeriodTerms(normalized: string): string {
  return normalized
    .replace(
      /(?<=^|\s|[.,;(:\-])(?:ăn|cơm|bữa|ca)\s+(?:sáng|trưa|chiều|tối|đêm)(?=\s|$|[.,;!?)-])/gi,
      " "
    )
    .replace(
      /(?<=^|\s|[.,;(:\-])tối\s+(?:ưu|đa|thiểu|mật|giản|kỵ|thượng|hậu)(?=\s|$|[.,;!?)-])/gi,
      " "
    )
    .replace(
      /(?<=^|\s|[.,;(:\-])sáng\s+(?:tạo|kiến|suốt|lập|tỏ|tác|chế|giá|ngời|rực|choang|láng)(?=\s|$|[.,;!?)-])/gi,
      " "
    )
    .replace(
      /(?<=^|\s|[.,;(:\-])chiều\s+(?:cao|dài|rộng|sâu|hướng|chuộng|ngang|dọc|lòng)(?=\s|$|[.,;!?)-])/gi,
      " "
    );
}

/**
 * Parses Vietnamese colloquial and slang money expressions into integer VND.
 * Strictly respects Unicode word boundaries so ordinary words ("3 mai", "20 trang", "5 km", "2 kg", "2 tỉnh")
 * are never misread as currency amounts.
 */
export function parseVietnameseMoney(text: string): ParsedMoneyResult | null {
  if (!text || typeof text !== "string") return null;

  const normalized = normalizeVi(text);

  // 1. Billion tier ("tỷ", "tỉ", "tỏi")
  // e.g. "1.5 tỷ", "1 tỏi rưỡi", "2 tỷ 5", "2 tỷ 500", "3 tỏi"
  const billionMatch = normalized.match(
    /(?<=^|\s|[.,;(:\-])(\d+(?:[.,]\d+)?)\s*(?:tỷ|tỉ|tỏi)(?:(?:\s*(rưỡi|lưỡi))|(?:\s+(\d{1,3})(?![/:h]|giờ|\d)))?(?=\s|$|[.,;!?)\-₫đ])/i
  );
  if (billionMatch) {
    let base = parseLocaleNumber(billionMatch[1]);
    const hasRuoi = Boolean(billionMatch[2]);
    const subPart = billionMatch[3];

    if (hasRuoi) {
      base += 0.5;
    } else if (subPart) {
      base += parseInt(subPart, 10) / Math.pow(10, subPart.length);
    }

    const amount = Math.round(base * 1_000_000_000);
    return {
      amount,
      rawMatch: billionMatch[0].trim(),
      confidence: 0.95,
      formatted: formatCurrency(amount, "VND"),
    };
  }

  // 2. Million tier ("củ", "triệu", "tr", "m", "chai")
  // e.g. "2 củ rưỡi", "2tr5", "2tr05", "2tr050", "2.5 củ", "1 chai", "500tr", "2 triệu 500000"
  const millionRegex =
    /(?<=^|\s|[.,;(:\-])(\d+(?:[.,]\d+)?)\s*(củ|triệu|tr|chai|m)(?:(?:\s*(rưỡi|lưỡi))|(?:\s*(\d{1,6})(?![/:h]|giờ|\d)))?(?=\s|$|[.,;!?)\-₫đ])/gi;
  for (const mMatch of normalized.matchAll(millionRegex)) {
    const unit = mMatch[2].toLowerCase();
    const matchIndex = mMatch.index ?? 0;
    const before = normalized.slice(0, matchIndex);
    const after = normalized.slice(matchIndex + mMatch[0].length);

    if (
      unit === "m" &&
      (/(?:chạy|bơi|đi\s+bộ|cách|dài|rộng|cao|sâu|cao\s+độ|bước)\s+$/i.test(before) ||
        /^(?:\s*(?:vải|dây|đất|cáp|ống|nước)(?=\s|$|[.,;!?)-])|[23²³])/i.test(after))
    ) {
      continue;
    }
    if (
      unit === "chai" &&
      /^\s*(?:nước|bia|rượu|sữa|trà|dầu|mắm|tương|coca|pepsi|sting|thuốc|lọ|sữa\s+tắm|dầu\s+gội)(?=\s|$|[.,;!?)-])/i.test(
        after
      )
    ) {
      continue;
    }

    let base = parseLocaleNumber(mMatch[1]);
    const hasRuoi = Boolean(mMatch[3]);
    const subPart = mMatch[4];

    if (hasRuoi) {
      base += 0.5;
    } else if (subPart) {
      const subNum = parseInt(subPart, 10);
      if (subPart.length <= 3) {
        // Scale by digit count: "2tr5" -> +0.5, "2tr05" -> +0.05, "2tr050" -> +0.050
        base += subNum / Math.pow(10, subPart.length);
      } else {
        // 4..6 digits e.g. "2 triệu 500000" -> raw VND fractional part
        base += subNum / 1_000_000;
      }
    }

    const amount = Math.round(base * 1_000_000);
    return {
      amount,
      rawMatch: mMatch[0].trim(),
      confidence: 0.95,
      formatted: formatCurrency(amount, "VND"),
    };
  }

  // 3. Hundred-thousand slang ("lít", "xị", "lốp", "trăm")
  const hundredKRegex =
    /(?<=^|\s|[.,;(:\-])(\d+(?:[.,]\d+)?)\s*(lít|lit|lốp|xị|xi|trăm)(?:(?:\s*(rưỡi|lưỡi))|(?:\s+(5)(?![/:h]|giờ|\d)))?(?=\s|$|[.,;!?)\-₫đ])/gi;
  for (const hMatch of normalized.matchAll(hundredKRegex)) {
    const unit = hMatch[2].toLowerCase();
    const matchIndex = hMatch.index ?? 0;
    const after = normalized.slice(matchIndex + hMatch[0].length);
    if (
      (unit === "lít" || unit === "lit") &&
      /^\s*(?:nước|xăng|dầu|sữa|bia|rượu|trà|cà\s*phê|mật\s*ong|máu|khí)(?=\s|$|[.,;!?)-])/i.test(
        after
      )
    ) {
      continue;
    }

    let base = parseLocaleNumber(hMatch[1]);
    const hasRuoi = Boolean(hMatch[3]);
    const has5 = Boolean(hMatch[4]);

    if (hasRuoi || has5) {
      base += 0.5;
    }

    const amount = Math.round(base * 100_000);
    return {
      amount,
      rawMatch: hMatch[0].trim(),
      confidence: 0.9,
      formatted: formatCurrency(amount, "VND"),
    };
  }

  // 4. Ten-thousand tier ("chục", "vạn")
  const tenKMatch = normalized.match(
    /(?<=^|\s|[.,;(:\-])(\d+(?:[.,]\d+)?)\s*(?:chục|chuc|vạn|van)(?=\s|$|[.,;!?)\-₫đ])/i
  );
  if (tenKMatch) {
    const base = parseLocaleNumber(tenKMatch[1]);
    const amount = Math.round(base * 10_000);
    return {
      amount,
      rawMatch: tenKMatch[0].trim(),
      confidence: 0.9,
      formatted: formatCurrency(amount, "VND"),
    };
  }

  // 5. Thousand tier ("k", "nghìn", "ngàn", "cành", "ca", "lá")
  // e.g. "50k", "1.500k", "50 cành", "25 nghìn", "150 ngàn", "45ca"
  const thousandRegex =
    /(?<=^|\s|[.,;(:\-])(\d+(?:[.,]\d+)?)\s*(k|nghìn|nghin|ngàn|ngan|cành|canh|ca|lá|la)(?:\s*(rưỡi|lưỡi))?(?=\s|$|[.,;!?)\-₫đ])/gi;
  for (const tMatch of normalized.matchAll(thousandRegex)) {
    const unit = tMatch[2].toLowerCase();
    const matchIndex = tMatch.index ?? 0;
    const before = normalized.slice(0, matchIndex);
    const after = normalized.slice(matchIndex + tMatch[0].length);
    if (
      unit === "ca" &&
      (/(?:làm|trực|học|dạy|khám|mổ|phẫu\s+thuật|chia|đổi|giao|nhận|theo)\s+$/i.test(before) ||
        /^\s*(?:làm|trực|học|sáng|chiều|tối|đêm|khuya|bệnh|mổ|nhiễm|hát|kíp|gãy)(?=\s|$|[.,;!?)-])/i.test(
          after
        ))
    ) {
      continue;
    }

    let base = parseLocaleNumber(tMatch[1]);
    const hasRuoi = Boolean(tMatch[3]);

    if (hasRuoi) {
      base += 0.5;
    }

    const amount = Math.round(base * 1_000);
    return {
      amount,
      rawMatch: tMatch[0].trim(),
      confidence: 0.95,
      formatted: formatCurrency(amount, "VND"),
    };
  }

  // 6. Explicit formatted or plain numbers (e.g. "150.000đ", "50.000₫", "2,500,000 vnd", "75000")
  // Reject bare 4-digit year numbers (1900-2100) and identifier numbers ("phòng 3002", "mã 1234") unless explicit currency symbol
  const standardNumericRegex =
    /(?<=^|\s|[.,;(:\-])(\d{1,3}(?:[.,]\d{3})+|\d{4,})(?:\s*(đ|₫|vnd|đồng))?(?=\s|$|[.,;!?)\-])/gi;
  for (const numMatch of normalized.matchAll(standardNumericRegex)) {
    const rawNum = numMatch[1];
    const cleanedDigits = rawNum.replace(/[.,]/g, "");
    const currencySuffix = numMatch[2];
    const amount = parseInt(cleanedDigits, 10);
    const matchIndex = numMatch.index ?? 0;
    const before = normalized.slice(0, matchIndex);

    const isPlainBare4Digits = !currencySuffix && !/[.,]/.test(rawNum) && rawNum.length === 4;
    const looksLikeYear = isPlainBare4Digits && amount >= 1900 && amount <= 2100;
    const looksLikeIdentifier =
      isPlainBare4Digits &&
      /(?:phòng|p\.?|lầu|tầng|nhà|số|mã|id|căn|lô|tòa|bàn|ghế|xe|chuyến|cổng|gate|room|no\.?|#|đơn|otp|pin|port|năm|code|tel|sđt)\s+$/i.test(
        before
      );

    if (!isNaN(amount) && amount > 0 && !looksLikeYear && !looksLikeIdentifier) {
      return {
        amount,
        rawMatch: numMatch[0].trim(),
        confidence: 0.85,
        formatted: formatCurrency(amount, "VND"),
      };
    }
  }

  return null;
}

/**
 * Detects time-of-day period ("sáng" | "trưa" | "chiều" | "tối" | "đêm")
 * while ignoring meal/shift nouns ("ăn trưa", "ca chiều") and non-temporal compounds ("tối ưu", "sáng tạo", "chiều dài").
 * Picks the first valid time-of-day period token in left-to-right order.
 */
function detectTimePeriod(normalized: string): "sáng" | "trưa" | "chiều" | "tối" | "đêm" | null {
  const masked = maskNonTemporalPeriodTerms(normalized);
  const match = masked.match(
    /(?<=^|\s|[.,;(-])(sáng|trưa|chiều|tối|đêm|khuya)(?=\s|$|[.,;!?)-])/i
  );
  if (!match) return null;
  const token = match[1].toLowerCase();
  return token === "khuya" ? "đêm" : (token as "sáng" | "trưa" | "chiều" | "tối" | "đêm");
}

function applyVietnamesePeriodToHour(
  rawHour: number,
  period: "sáng" | "trưa" | "chiều" | "tối" | "đêm" | null
): number {
  if (!period) return rawHour;
  if (period === "chiều" || period === "tối") {
    if (rawHour >= 1 && rawHour <= 11) return rawHour + 12;
    if (period === "tối" && rawHour === 12) return 0;
    return rawHour;
  }
  if (period === "đêm") {
    if (rawHour === 12) return 0;
    if (rawHour >= 7 && rawHour <= 11) return rawHour + 12;
    // 1h..4h đêm means 01:00..04:00 AM, never 13:00..16:00
    return rawHour;
  }
  if (period === "trưa") {
    if (rawHour >= 1 && rawHour <= 4) return rawHour + 12;
    return rawHour;
  }
  if (period === "sáng" && rawHour === 12) {
    return 0;
  }
  return rawHour;
}

interface ExtractedTime {
  hour: number;
  minute: number;
  rawMatch: string;
  period: "sáng" | "trưa" | "chiều" | "tối" | "đêm" | null;
}

/**
 * Extracts explicit clock time such as "3h", "3h30", "3 giờ 15 chiều", "8h sáng", "15:00", "3:30 chiều".
 * Avoids misclassifying mobile network terms ("4G"/"5G"), weights ("20g trà"), or distances ("6h 5 km").
 */
function extractExplicitTime(rawText: string, normalized: string): ExtractedTime | null {
  const globalPeriod = detectTimePeriod(normalized);

  // Mask "3G", "4G", "5G" (uppercase G or preceded by sim/mạng/gói/data) before matching "g"
  const safeNormalized = maskNonTemporalPeriodTerms(
    rawText
      .trim()
      .replace(/\s+/g, " ")
      .replace(/(?<=^|\s)(?:[2345]G)(?=\s|$|[.,;!?)-])/g, " ")
      .toLowerCase()
      .replace(/(?<=sim|mạng|data|gói)\s+[2345]g(?=\s|$|[.,;!?)-])/gi, " ")
  );

  // 1a. Standard "h" / "giờ" expressions ("3h", "3h30", "3h30p", "3 giờ 15 phút chiều", "3h rưỡi")
  // Bare space-separated numbers after h/giờ are only minutes if NOT followed by quantity/measurement units ("6h 5 km").
  const hMatch = safeNormalized.match(
    /(?<=^|\s|[.,;(-])(?:(?:vào\s+lúc|lúc|vào|khoảng|tầm)\s+)?(\d{1,2})\s*(?:h|giờ)(?:(?:(\d{1,2})(?:\s*(?:p|phút|ph))?)|(?:\s+(\d{1,2})\s*(?:p|phút|ph))|(?:\s+(\d{1,2})(?!\s*(?:km|m|cm|mm|kg|g|gr|gram|lít|lit|ml|ly|cốc|chai|cái|chiếc|con|quả|trái|trang|phần|người|bạn|vé|suất|bài|câu|lần|vòng|bộ|tờ|cuốn|quyển|k|tr|triệu|củ|tỷ|tỉ|đ|₫|vnd|năm|tháng|ngày|tuần)(?=\s|$|[.,;!?)-])))|(?:\s*(rưỡi|lưỡi)))?(?:\s*(?:buổi\s+)?(sáng|trưa|chiều|tối|đêm))?(?=\s|$|[.,;!?)-])/i
  );

  if (hMatch) {
    const rawHour = parseInt(hMatch[1], 10);
    const minStr = hMatch[2] || hMatch[3] || hMatch[4];
    const rawMinute = hMatch[5] ? 30 : minStr ? parseInt(minStr, 10) : 0;
    const inlinePeriod = (hMatch[6]?.toLowerCase() as ExtractedTime["period"]) || null;
    const period = inlinePeriod || globalPeriod;

    if (rawHour >= 0 && rawHour <= 23 && rawMinute >= 0 && rawMinute <= 59) {
      return {
        hour: applyVietnamesePeriodToHour(rawHour, period),
        minute: rawMinute,
        rawMatch: hMatch[0].trim(),
        period,
      };
    }
  }

  // 1b. Colloquial lowercase "g" time ONLY with strong time disambiguators (prevents "20g trà" -> 20:00)
  const gMatch = safeNormalized.match(
    /(?<=^|\s|[.,;(-])(?:(?:vào\s+lúc|lúc|vào|khoảng|tầm)\s+(\d{1,2})g(?:\s*(?:(\d{1,2})\s*(?:p|phút|ph)?|(rưỡi|lưỡi)))?(?:\s*(?:buổi\s+)?(sáng|trưa|chiều|tối|đêm))?|(\d{1,2})g(?:(\d{2})\s*(?:p|phút|ph)?(?:\s*(?:buổi\s+)?(sáng|trưa|chiều|tối|đêm))?|(rưỡi|lưỡi)(?:\s*(?:buổi\s+)?(sáng|trưa|chiều|tối|đêm))?|\s*(?:buổi\s+)?(sáng|trưa|chiều|tối|đêm)))(?=\s|$|[.,;!?)-])/i
  );

  if (gMatch) {
    const rawHour = parseInt(gMatch[1] || gMatch[5], 10);
    const minStr = gMatch[2] || gMatch[6];
    const hasRuoi = Boolean(gMatch[3] || gMatch[8]);
    const rawMinute = hasRuoi ? 30 : minStr ? parseInt(minStr, 10) : 0;
    const inlinePeriod =
      ((gMatch[4] || gMatch[7] || gMatch[9] || gMatch[10])?.toLowerCase() as ExtractedTime["period"]) ||
      null;
    const period = inlinePeriod || globalPeriod;

    if (rawHour >= 0 && rawHour <= 23 && rawMinute >= 0 && rawMinute <= 59) {
      return {
        hour: applyVietnamesePeriodToHour(rawHour, period),
        minute: rawMinute,
        rawMatch: gMatch[0].trim(),
        period,
      };
    }
  }

  // 2. "15:00", "3:30 chiều", "lúc 09:15"
  const colonMatch = safeNormalized.match(
    /(?<=^|\s|[.,;(-])(?:(?:vào\s+lúc|lúc|vào|khoảng|tầm)\s+)?(\d{1,2}):(\d{2})(?:\s*(?:buổi\s+)?(sáng|trưa|chiều|tối|đêm))?(?=\s|$|[.,;!?)-])/i
  );

  if (colonMatch) {
    const rawHour = parseInt(colonMatch[1], 10);
    const rawMinute = parseInt(colonMatch[2], 10);
    const inlinePeriod = (colonMatch[3]?.toLowerCase() as ExtractedTime["period"]) || null;
    const period = inlinePeriod || globalPeriod;

    if (rawHour >= 0 && rawHour <= 23 && rawMinute >= 0 && rawMinute <= 59) {
      return {
        hour: applyVietnamesePeriodToHour(rawHour, period),
        minute: rawMinute,
        rawMatch: colonMatch[0].trim(),
        period,
      };
    }
  }

  return null;
}

interface ParsedDateMeta {
  date: Date | null;
  matchedTimeRaw?: string;
  matchedExplicitDateRaw?: string;
}

function parseVietnameseDateWithMeta(
  text: string,
  referenceDate: Date = new Date()
): ParsedDateMeta {
  if (!text || typeof text !== "string") return { date: null };

  const normalized = normalizeVi(text);
  const now = referenceDate;
  const today = startOfDay(now);

  // 1. Extract explicit clock time FIRST; only fall back to period defaults when no explicit time is present
  const explicitTime = extractExplicitTime(text, normalized);
  const period = explicitTime?.period ?? detectTimePeriod(normalized);
  const matchedTimeRaw = explicitTime?.rawMatch;

  let hour = 9; // Default 09:00
  let minute = 0;

  if (explicitTime) {
    hour = explicitTime.hour;
    minute = explicitTime.minute;
  } else if (period === "sáng") {
    hour = 8;
  } else if (period === "trưa") {
    hour = 12;
  } else if (period === "chiều") {
    hour = 14;
  } else if (period === "tối") {
    hour = 20;
  } else if (period === "đêm") {
    hour = 22;
  }

  // 2. Relative day terms (Unicode-safe boundaries; require compound "hôm qua"/"tối qua" instead of bare "qua")
  if (/(?<=^|\s|[.,;(-])(ngày kia|ngày mốt|mốt)(?=\s|$|[.,;!?)-])/i.test(normalized)) {
    return { date: setMinutes(setHours(addDays(today, 2), hour), minute), matchedTimeRaw };
  }

  if (/(?<=^|\s|[.,;(-])(ngày mai|mai)(?=\s|$|[.,;!?)-])/i.test(normalized)) {
    return { date: setMinutes(setHours(addDays(today, 1), hour), minute), matchedTimeRaw };
  }

  if (
    /(?<=^|\s|[.,;(-])(?:hôm\s+qua|(?:sáng|trưa|chiều|tối|đêm)\s+qua)(?=\s|$|[.,;!?)-])/i.test(
      normalized
    )
  ) {
    return { date: setMinutes(setHours(addDays(today, -1), hour), minute), matchedTimeRaw };
  }

  if (/(?<=^|\s|[.,;(-])(hôm nay|nay)(?=\s|$|[.,;!?)-])/i.test(normalized)) {
    return { date: setMinutes(setHours(today, hour), minute), matchedTimeRaw };
  }

  if (/(?<=^|\s|[.,;(-])(cuối tuần)(?=\s|$|[.,;!?)-])/i.test(normalized)) {
    const isNextCalendarWeek = /(?<=^|\s)(tuần sau|tuần tới)(?=\s|$|[.,;!?-])/i.test(normalized);
    let targetSaturday: Date;
    if (isNextCalendarWeek) {
      const nextWeekMonday = addDays(startOfWeek(today, { weekStartsOn: 1 }), 7);
      targetSaturday = addDays(nextWeekMonday, 5);
    } else if (today.getDay() === 6) {
      targetSaturday = today;
    } else {
      targetSaturday = nextDay(today, 6);
    }
    return { date: setMinutes(setHours(targetSaturday, hour), minute), matchedTimeRaw };
  }

  // 3. Day-of-week terms
  const weekdayMap: Array<[RegExp, Day]> = [
    [/(?<=^|\s|[.,;(-])(thứ\s*2|thứ\s+hai|t2)(?=\s|$|[.,;!?)-])/i, 1],
    [/(?<=^|\s|[.,;(-])(thứ\s*3|thứ\s+ba|t3)(?=\s|$|[.,;!?)-])/i, 2],
    [/(?<=^|\s|[.,;(-])(thứ\s*4|thứ\s+tư|t4)(?=\s|$|[.,;!?)-])/i, 3],
    [/(?<=^|\s|[.,;(-])(thứ\s*5|thứ\s+năm|t5)(?=\s|$|[.,;!?)-])/i, 4],
    [/(?<=^|\s|[.,;(-])(thứ\s*6|thứ\s+sáu|t6)(?=\s|$|[.,;!?)-])/i, 5],
    [/(?<=^|\s|[.,;(-])(thứ\s*7|thứ\s+bảy|t7)(?=\s|$|[.,;!?)-])/i, 6],
    [/(?<=^|\s|[.,;(-])(chủ\s+nhật|cn)(?=\s|$|[.,;!?)-])/i, 0],
  ];

  for (const [regex, targetDay] of weekdayMap) {
    if (regex.test(normalized)) {
      const isNextCalendarWeek = /(?<=^|\s)(tuần sau|tuần tới)(?=\s|$|[.,;!?-])/i.test(normalized);
      const isThisCalendarWeek = /(?<=^|\s)(tuần này)(?=\s|$|[.,;!?-])/i.test(normalized);
      let calculatedDate: Date;

      if (isNextCalendarWeek) {
        // Compute target weekday in next ISO week (Monday-based)
        const nextWeekMonday = addDays(startOfWeek(today, { weekStartsOn: 1 }), 7);
        const offsetFromMonday = targetDay === 0 ? 6 : targetDay - 1;
        calculatedDate = addDays(nextWeekMonday, offsetFromMonday);
      } else if (today.getDay() === targetDay) {
        calculatedDate = today;
      } else if (isThisCalendarWeek) {
        const thisWeekMonday = startOfWeek(today, { weekStartsOn: 1 });
        const offsetFromMonday = targetDay === 0 ? 6 : targetDay - 1;
        calculatedDate = addDays(thisWeekMonday, offsetFromMonday);
      } else {
        calculatedDate = nextDay(today, targetDay);
      }

      return { date: setMinutes(setHours(calculatedDate, hour), minute), matchedTimeRaw };
    }
  }

  // 4. DD/MM or DD-MM format with strict calendar validity check (prevents "50/50" or "31/02" overflow)
  const dateRegex =
    /(?<=^|\s|[.,;(-])(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?(?=\s|$|[.,;!?)-])/g;
  for (const dateMatch of normalized.matchAll(dateRegex)) {
    const day = parseInt(dateMatch[1], 10);
    const month = parseInt(dateMatch[2], 10) - 1; // 0-indexed
    const hasExplicitYear = Boolean(dateMatch[3]);
    let year = dateMatch[3]
      ? parseInt(dateMatch[3].length === 2 ? `20${dateMatch[3]}` : dateMatch[3], 10)
      : now.getFullYear();

    if (month >= 0 && month <= 11 && day >= 1 && day <= 31) {
      let result = new Date(year, month, day, hour, minute);
      if (
        !isNaN(result.getTime()) &&
        result.getFullYear() === year &&
        result.getMonth() === month &&
        result.getDate() === day
      ) {
        // Year rollover when DD/MM without explicit year is >30 days in the past (e.g. "05/01" in December)
        if (!hasExplicitYear && today.getTime() - startOfDay(result).getTime() > 30 * 86_400_000) {
          year += 1;
          const rolled = new Date(year, month, day, hour, minute);
          if (
            !isNaN(rolled.getTime()) &&
            rolled.getFullYear() === year &&
            rolled.getMonth() === month &&
            rolled.getDate() === day
          ) {
            result = rolled;
          }
        }
        return {
          date: result,
          matchedTimeRaw,
          matchedExplicitDateRaw: dateMatch[0].trim(),
        };
      }
    }
  }

  // 5. If an explicit time (e.g. "3h chiều", "15:00") was given without a date word, default to today at that time
  if (explicitTime) {
    return { date: setMinutes(setHours(today, hour), minute), matchedTimeRaw };
  }

  return { date: null };
}

/**
 * Parses colloquial Vietnamese temporal expressions into JavaScript Date objects.
 */
export function parseVietnameseDate(text: string, referenceDate: Date = new Date()): Date | null {
  return parseVietnameseDateWithMeta(text, referenceDate).date;
}

const NON_TEMPORAL_PERIOD_GUARD =
  "(?:sáng(?!\\s+(?:tạo|kiến|suốt|lập|tỏ|tác|chế|giá|ngời|rực|choang|láng)(?=\\s|$|[.,;!?)-]))|trưa|chiều(?!\\s+(?:cao|dài|rộng|sâu|hướng|chuộng|ngang|dọc|lòng)(?=\\s|$|[.,;!?)-]))|tối(?!\\s+(?:ưu|đa|thiểu|mật|giản|kỵ|thượng|hậu)(?=\\s|$|[.,;!?)-]))|đêm)";

/**
 * Parses a combined Vietnamese natural language input string into structured components.
 */
export function parseVietnameseNaturalInput(
  input: string,
  referenceDate: Date = new Date(),
  options: { stripMoney?: boolean } = {}
): ParsedNaturalInput {
  const money = parseVietnameseMoney(input);
  const { date, matchedTimeRaw, matchedExplicitDateRaw } = parseVietnameseDateWithMeta(
    input,
    referenceDate
  );

  let cleaned = input;

  if (money && options.stripMoney !== false) {
    // Strip money match case-insensitively and tolerating original spacing
    const moneyPattern = escapeRegExp(money.rawMatch).replace(/\s+/g, "\\s+");
    cleaned = cleaned.replace(new RegExp(moneyPattern, "i"), " ");
  }

  // 1. Strip exact matched explicit clock time token (prevents stripping "20g" or "5 km")
  if (matchedTimeRaw) {
    const timePattern = escapeRegExp(matchedTimeRaw).replace(/\s+/g, "\\s+");
    cleaned = cleaned.replace(
      new RegExp(`(?<=^|\\s|[.,;(-])${timePattern}(?=\\s|$|[.,;!?)-])`, "i"),
      " "
    );
  }

  // 2. Strip compound period + relative day expressions (preserve meal nouns & compounds like "Tối ưu", "Sáng tạo", "Chiều dài")
  cleaned = cleaned
    .replace(
      new RegExp(
        `(?<!(?:ăn|cơm|bữa|ca)\\s+)(?<=^|\\s|[.,;(-])(?:(?:vào|lúc|trong|hạn|deadline)\\s+)?(?:buổi\\s+)?${NON_TEMPORAL_PERIOD_GUARD}\\s+(?:hôm\\s+nay|ngày\\s+mai|hôm\\s+qua|ngày\\s+kia|ngày\\s+mốt|nay|mai|qua|mốt|cuối\\s+tuần)(?=\\s|$|[.,;!?)-])`,
        "gi"
      ),
      " "
    )
    .replace(
      new RegExp(
        `(?<=^|\\s|[.,;(-])(?:(?:vào|lúc|trong|hạn|deadline)\\s+)?(?:hôm\\s+nay|ngày\\s+mai|hôm\\s+qua|ngày\\s+kia|ngày\\s+mốt|nay|mai|mốt|cuối\\s+tuần)(?:\\s+(?:buổi\\s+)?${NON_TEMPORAL_PERIOD_GUARD})?(?=\\s|$|[.,;!?)-])`,
        "gi"
      ),
      " "
    );

  // 3. Strip weekday + week offset expressions
  cleaned = cleaned
    .replace(
      new RegExp(
        `(?<!(?:ăn|cơm|bữa|ca)\\s+)(?<=^|\\s|[.,;(-])(?:(?:vào|lúc|trong|hạn|deadline)\\s+)?(?:(?:buổi\\s+)?${NON_TEMPORAL_PERIOD_GUARD}\\s+)?(?:thứ\\s*[2-7]|thứ\\s+(?:hai|ba|tư|năm|sáu|bảy)|chủ\\s+nhật|cn|t[2-7])(?:\\s+(?:tuần\\s+này|tuần\\s+sau|tuần\\s+tới|tới|này))?(?:\\s+(?:buổi\\s+)?${NON_TEMPORAL_PERIOD_GUARD})?(?=\\s|$|[.,;!?)-])`,
        "gi"
      ),
      " "
    )
    .replace(
      /(?<=^|\s|[.,;(-])(?:(?:vào|lúc|trong)\s+)?(?:tuần\s+này|tuần\s+sau|tuần\s+tới)(?=\s|$|[.,;!?)-])/gi,
      " "
    );

  // 4. Strip ONLY the exact matched explicit DD/MM(/YYYY) date token (never strips "50/50")
  if (date && matchedExplicitDateRaw) {
    const datePattern = escapeRegExp(matchedExplicitDateRaw);
    cleaned = cleaned.replace(
      new RegExp(`(?<=^|\\s|[.,;(-])(?:(?:vào|ngày|hạn)\\s+)?${datePattern}(?=\\s|$|[.,;!?)-])`, "gi"),
      " "
    );
  }

  // 5. Strip standalone period expressions not preceded by meal/shift words and not compound nouns
  cleaned = cleaned.replace(
    new RegExp(
      `(?<!(?:ăn|cơm|bữa|ca)\\s+)(?<=^|\\s|[.,;(-])(?:(?:vào|lúc|trong)\\s+)?(?:buổi\\s+)?${NON_TEMPORAL_PERIOD_GUARD}(?=\\s|$|[.,;!?)-])`,
      "gi"
    ),
    " "
  );

  // 6. Collapse whitespace, strip dangling prepositions at edges, and capitalize first letter
  cleaned = cleaned
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[\s,.;:\-–—]+|[\s,.;:\-–—]+$/g, "")
    .replace(/^(?:vào\s+lúc|lúc|vào)\s+/i, "")
    .replace(/\s+(?:vào\s+lúc|lúc|vào)$/i, "")
    .replace(/^[\s,.;:\-–—]+|[\s,.;:\-–—]+$/g, "")
    .trim();

  if (cleaned.length > 0) {
    cleaned = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  }

  // Category heuristic aligned with system finance categories
  let categorySuggestion: string | undefined;
  const lowerDesc = cleaned.toLowerCase();

  if (/lương|thưởng|thu nhập|bonus|nhận tiền|freelance/i.test(lowerDesc)) {
    categorySuggestion = "Tiền lương chính";
  } else if (/ăn|uống|cơm|phở|bún|cafe|cà phê|trà|lunch|dinner|snack|lẩu/i.test(lowerDesc)) {
    categorySuggestion = "Ăn uống & Cà phê";
  } else if (/xăng|xe|grab|be|taxi|gửi xe|bảo dưỡng/i.test(lowerDesc)) {
    categorySuggestion = "Di chuyển & Xăng xe";
  } else if (/mua|sắm|áo|quần|giày|shopee|lazada|tiki/i.test(lowerDesc)) {
    categorySuggestion = "Mua sắm & Thời trang";
  } else if (/điện|nước|mạng|wifi|nhà|thuê phòng|tiền phòng/i.test(lowerDesc)) {
    categorySuggestion = "Nhà cửa & Tiện ích";
  }

  return {
    originalText: input,
    money,
    date,
    categorySuggestion,
    cleanedDescription: cleaned.length > 0 ? cleaned : input,
  };
}
