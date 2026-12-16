import { describe, expect, it } from "vitest";
import { buildIcsCalendar, parseIcsCalendar } from "./ics-utils";

describe("calendar ics-utils (RFC 5545)", () => {
  it("round-trips standard and all-day events accurately with folded lines and escaped characters", () => {
    const ics = buildIcsCalendar([
      {
        id: "ev-1",
        title: "Họp chiến lược, Q1; Review",
        description: "Dòng 1\nDòng 2 với chi tiết dài hơn 75 ký tự để kiểm tra chuẩn gập dòng RFC 5545 iCalendar",
        location: "Phòng A1, Hà Nội",
        start_time: "2026-12-20T09:00:00.000Z",
        end_time: "2026-12-20T10:30:00.000Z",
        is_all_day: false,
      },
      {
        id: "ev-2",
        title: "Nghỉ lễ cuối năm",
        description: "",
        location: null,
        start_time: "2026-12-25T00:00:00.000Z",
        end_time: "2026-12-25T23:59:00.000Z",
        is_all_day: true,
      },
    ]);

    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("DTSTART;VALUE=DATE:");
    expect(ics).toContain("SUMMARY:Họp chiến lược\\, Q1\\; Review");

    const parsed = parseIcsCalendar(ics);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].title).toBe("Họp chiến lược, Q1; Review");
    expect(parsed[0].description).toContain("Dòng 1\nDòng 2");
    expect(parsed[0].location).toBe("Phòng A1, Hà Nội");
    expect(parsed[0].isAllDay).toBe(false);
    expect(new Date(parsed[0].startTime).toISOString()).toBe("2026-12-20T09:00:00.000Z");

    expect(parsed[1].title).toBe("Nghỉ lễ cuối năm");
    expect(parsed[1].isAllDay).toBe(true);
  });

  it("parses TZID timestamps from Apple Calendar / Google Calendar exports", () => {
    const externalIcs = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VEVENT",
      "UID:ext-123",
      "DTSTART;TZID=Asia/Ho_Chi_Minh:20261221T140000",
      "DTEND;TZID=Asia/Ho_Chi_Minh:20261221T153000",
      "SUMMARY:Coffee Catchup",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    const parsed = parseIcsCalendar(externalIcs);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].title).toBe("Coffee Catchup");
    expect(new Date(parsed[0].endTime).getTime() - new Date(parsed[0].startTime).getTime()).toBe(
      90 * 60 * 1000
    );
  });
});
