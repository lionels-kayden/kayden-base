import { describe, it, expect } from "vitest";
import {
  buildZaloUrl,
  computeDaysRemaining,
  extractSpreadsheetId,
  isValidAppsScriptUrl,
  normalizeZaloPhone,
  parseCsvRows,
  parseDanhMucRows,
  parseKhachHangRows,
  parseKhoFamilyRows,
  parseLichSuThuTienRows,
  parseVietnameseDate,
  parseVndNumber,
  renderZaloReminderMessage,
} from "../utils/sheet-parser";

describe("Google Sheet & Zalo parser utilities", () => {
  it("extracts Spreadsheet ID from URL or raw ID cleanly", () => {
    expect(
      extractSpreadsheetId(
        "https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz_1234567890/edit?usp=sharing"
      )
    ).toBe("1AbCdEfGhIjKlMnOpQrStUvWxYz_1234567890");
    expect(
      extractSpreadsheetId("1AbCdEfGhIjKlMnOpQrStUvWxYz_1234567890")
    ).toBe("1AbCdEfGhIjKlMnOpQrStUvWxYz_1234567890");
    expect(extractSpreadsheetId("https://evil.example.com/sheet")).toBeNull();
  });

  it("validates Apps Script Web App URLs strictly against SSRF", () => {
    expect(
      isValidAppsScriptUrl(
        "https://script.google.com/macros/s/AKfycbx123456789/exec"
      )
    ).toBe(true);
    expect(
      isValidAppsScriptUrl("http://script.google.com/macros/s/AKfycbx/exec")
    ).toBe(false);
    expect(
      isValidAppsScriptUrl("https://evil.example.com/macros/s/AKfycbx/exec")
    ).toBe(false);
    expect(isValidAppsScriptUrl("http://127.0.0.1:3000/api/health")).toBe(false);
  });

  it("parses RFC-4180 CSV with quoted multiline Zalo reminder messages", () => {
    const csv =
      'Mã KH,Tên,Mẫu tin\n"KH-1","Khách A","Dòng 1\n""Nhấn mạnh"" dòng 2"\n';
    const rows = parseCsvRows(csv);
    expect(rows).toHaveLength(2);
    expect(rows[1][0]).toBe("KH-1");
    expect(rows[1][2]).toBe('Dòng 1\n"Nhấn mạnh" dòng 2');
  });

  it("normalizes Vietnamese phones and generates Zalo URLs", () => {
    expect(normalizeZaloPhone("0342.85.1234")).toBe("0342851234");
    expect(normalizeZaloPhone("+84 932 234 755")).toBe("0932234755");
    expect(normalizeZaloPhone("84912345678")).toBe("0912345678");
    expect(normalizeZaloPhone("abc")).toBeNull();

    expect(buildZaloUrl("0932.234.755")).toBe("https://zalo.me/0932234755");
    expect(buildZaloUrl("https://zalo.me/demo-user")).toBe("https://zalo.me/demo-user");
    expect(buildZaloUrl("not-a-phone")).toBeNull();
  });

  it("parses Vietnamese dates, day diffs, and VND numbers", () => {
    expect(parseVndNumber("540.000 ₫")).toBe(540000);
    expect(parseVndNumber("-120.000 đ")).toBe(-120000);

    const parsed = parseVietnameseDate("09/12/2026");
    expect(parsed?.getFullYear()).toBe(2026);
    expect(parsed?.getMonth()).toBe(11);
    expect(parsed?.getDate()).toBe(9);

    const ref = new Date(2026, 11, 16);
    expect(computeDaysRemaining("14/12/2026", ref)).toBe(-2);
    expect(computeDaysRemaining("19/12/2026", ref)).toBe(3);
  });

  it("parses all 4 sheet tabs and skips summary TOTAL rows", () => {
    const family = parseKhoFamilyRows([
      ["BẢNG KHO FAMILY Mã nhóm", "Email Chủ hộ", "Backup", "Dịch vụ", "Vùng", "Thẻ", "Ngày trừ", "Chi phí", "Sức chứa", "Đã dùng", "Slot trống", "Lấp đầy", "Doanh thu", "Lãi", "Trạng thái", "Ghi chú"],
      ["FAM-1", "admin@demo.local", "None", "Google One 5TB", "Việt Nam", "4242", "15", "100.000 ₫", "4", "3", "1", "75%", "150.000 ₫", "50.000 ₫", "Còn slot", ""],
      ["TỔNG CỘNG", "", "", "", "", "", "", "100.000 ₫", "4", "3", "1", "75%", "150.000 ₫", "50.000 ₫", "", ""],
    ]);
    expect(family).toHaveLength(1);
    expect(family[0]).toMatchObject({
      groupCode: "FAM-1",
      capacitySlots: 4,
      usedSlots: 3,
      emptySlots: 1,
      monthlyCostVnd: 100000,
      expectedRevenueVnd: 150000,
    });

    const customers = parseKhachHangRows(
      [
        ["CRM Mã KH", "Tên khách hàng", "Zalo", "Email", "Mã nhóm", "Dịch vụ", "Vùng", "Nguồn", "Ngày bắt đầu", "Chu kỳ", "Hạn đóng tiền", "Còn lại", "Cảnh báo hạn", "Giá thu", "Trạng thái", "Luật 12T", "Mẫu tin", "Ghi chú"],
        ["FAM-1-1", "Khách Demo", "0901.234.567", "k@demo.local", "FAM-1", "Google One 5TB", "VN", "Zalo", "18/11/2026", "1", "18/12/2026", "2", "Sắp hết hạn", "50.000 ₫", "Còn hạn", "Đủ ĐK", "", ""],
      ],
      new Date(2026, 11, 16)
    );
    expect(customers).toHaveLength(1);
    expect(customers[0]).toMatchObject({
      customerCode: "FAM-1-1",
      daysRemaining: 2,
      expiryAlert: "due_soon",
      priceVnd: 50000,
    });

    const rendered = renderZaloReminderMessage(
      customers[0],
      "Chào {ten_khach}, {dich_vu} ({ma_nhom}) hạn {han_dong_tien} ({con_lai}) - {gia_thu} vào {tai_khoan_nhan}",
      "MBBank - Demo",
      true
    );
    expect(rendered).toContain("Khách Demo");
    expect(rendered).toContain("còn 2 ngày");
    expect(rendered).toContain("MBBank - Demo");

    const history = parseLichSuThuTienRows([
      ["LỊCH SỬ Mã GD", "Ngày thu", "Tháng/Năm", "Mã KH", "Tên KH", "Mã nhóm", "Dịch vụ", "Loại", "Số tháng", "Số tiền", "TK nhận", "Nguồn", "Hoa hồng", "Ghi chú"],
      ["GD-01", "16/12/2026", "12/2026", "FAM-1-1", "Khách Demo", "FAM-1", "Google One 5TB", "Gia hạn", "1", "50.000 ₫", "MBBank", "Zalo", "0", "OK"],
    ]);
    expect(history).toHaveLength(1);
    expect(history[0].amountVnd).toBe(50000);

    const catalog = parseDanhMucRows([
      ["DANH MỤC Dịch vụ", "Vùng", "Chu kỳ", "Trạng thái", "Luật", "Nguồn", "Loại", "TK"],
      ["Google AI Pro", "Việt Nam", "1", "Còn hạn", "Đủ điều kiện", "Zalo", "Gia hạn", "MBBank"],
      ["Google One 5TB", "", "3", "Đã gia hạn", "", "", "", ""],
    ]);
    expect(catalog.services).toEqual(["Google AI Pro", "Google One 5TB"]);
    expect(catalog.receivingAccounts).toEqual(["MBBank"]);
  });
});
