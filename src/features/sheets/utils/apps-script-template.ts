export function buildFamilyAppsScriptCode(secretPlaceholder = "THAY_MA_BI_MAT_CUA_BAN"): string {
  const safeSecret = secretPlaceholder.replace(/["\\\r\n]/g, "") || "THAY_MA_BI_MAT_CUA_BAN";

  return `/**
 * Google Apps Script Bridge cho Kayden Base (/sheets)
 * Dán toàn bộ mã này vào: Tiện ích mở rộng -> Apps Script -> Code.gs
 * Sau đó: Triển khai (Deploy) -> Tạo mục triển khai mới -> Ứng dụng web (Web App)
 * - Thực thi dưới danh nghĩa: Tôi (Me)
 * - Người có quyền truy cập: Bất kỳ ai (Anyone) — đã bảo vệ bằng API_SECRET
 */

const API_SECRET = "${safeSecret}";

const TAB_NAMES = {
  family: "Kho_Family",
  customers: "Khach_Hang",
  history: "Lich_Su_Thu_Tien",
  catalog: "Danh_Muc",
};

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function getDisplayRows(sheetName) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) return [];
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow === 0 || lastCol === 0) return [];
  return sheet.getRange(1, 1, lastRow, lastCol).getDisplayValues();
}

function findLastDataRow(sheet, colIndex) {
  const values = sheet.getRange(1, colIndex, Math.max(1, sheet.getLastRow()), 1).getValues();
  for (let i = values.length - 1; i >= 0; i--) {
    if (String(values[i][0] || "").trim() !== "") {
      return i + 1;
    }
  }
  return 1;
}

function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    if (!body.secret || body.secret !== API_SECRET) {
      return jsonResponse({ ok: false, error: "Unauthorized: Sai API_SECRET" });
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const action = body.action || "read_all";

    if (action === "read_all") {
      return jsonResponse({
        ok: true,
        tabs: {
          Kho_Family: getDisplayRows(TAB_NAMES.family),
          Khach_Hang: getDisplayRows(TAB_NAMES.customers),
          Lich_Su_Thu_Tien: getDisplayRows(TAB_NAMES.history),
          Danh_Muc: getDisplayRows(TAB_NAMES.catalog),
        },
      });
    }

    if (action === "update_status") {
      const sheet = ss.getSheetByName(TAB_NAMES.customers);
      if (!sheet) return jsonResponse({ ok: false, error: "Không tìm thấy tab Khach_Hang" });
      const rowNumber = Number(body.rowNumber);
      if (!rowNumber || rowNumber < 2) {
        return jsonResponse({ ok: false, error: "Số dòng không hợp lệ" });
      }
      if (body.processingStatus !== undefined) {
        sheet.getRange(rowNumber, 15).setValue(String(body.processingStatus)); // Cột O
      }
      if (body.notes !== undefined) {
        sheet.getRange(rowNumber, 18).setValue(String(body.notes)); // Cột R
      }
      return jsonResponse({ ok: true, rowNumber: rowNumber });
    }

    if (action === "renew_customer") {
      const custSheet = ss.getSheetByName(TAB_NAMES.customers);
      const histSheet = ss.getSheetByName(TAB_NAMES.history);
      if (!custSheet) return jsonResponse({ ok: false, error: "Không tìm thấy tab Khach_Hang" });

      const rowNumber = Number(body.rowNumber);
      if (!rowNumber || rowNumber < 2) {
        return jsonResponse({ ok: false, error: "Số dòng không hợp lệ" });
      }

      // Chỉ cập nhật các cột nhập liệu, KHÔNG ghi đè cột công thức (F, G, K, L, M, Q)
      if (body.startOrRenewDate) {
        custSheet.getRange(rowNumber, 9).setValue(String(body.startOrRenewDate)); // Cột I
      }
      if (body.cycleMonths) {
        custSheet.getRange(rowNumber, 10).setValue(Number(body.cycleMonths)); // Cột J
      }
      if (body.priceVnd !== undefined) {
        custSheet.getRange(rowNumber, 14).setValue(Number(body.priceVnd)); // Cột N
      }
      custSheet.getRange(rowNumber, 15).setValue(String(body.processingStatus || "Đã gia hạn")); // Cột O
      if (body.notes !== undefined) {
        custSheet.getRange(rowNumber, 18).setValue(String(body.notes)); // Cột R
      }

      if (histSheet && body.recordPayment !== false) {
        const nextRow = findLastDataRow(histSheet, 1) + 1;
        const payDate = String(body.startOrRenewDate || Utilities.formatDate(new Date(), "Asia/Ho_Chi_Minh", "dd/MM/yyyy"));
        const parts = payDate.split("/");
        const monthYear = parts.length === 3 ? parts[1] + "/" + parts[2] : "";
        const txCode = String(body.txCode || ("GH-" + Date.now().toString().slice(-6)));

        histSheet.getRange(nextRow, 1, 1, 14).setValues([[
          txCode,
          payDate,
          monthYear,
          String(body.customerCode || custSheet.getRange(rowNumber, 1).getDisplayValue()),
          String(body.customerName || custSheet.getRange(rowNumber, 2).getDisplayValue()),
          String(body.groupCode || custSheet.getRange(rowNumber, 5).getDisplayValue()),
          String(body.service || custSheet.getRange(rowNumber, 6).getDisplayValue()),
          String(body.txType || "Gia hạn"),
          Number(body.cycleMonths || 1),
          Number(body.priceVnd || 0),
          String(body.receivingAccount || ""),
          String(body.sourceOrCtv || custSheet.getRange(rowNumber, 8).getDisplayValue()),
          Number(body.ctvCommissionVnd || 0),
          String(body.paymentNotes || "Gia hạn từ Kayden Base"),
        ]]);
      }

      return jsonResponse({ ok: true, rowNumber: rowNumber });
    }

    if (action === "add_customer") {
      const custSheet = ss.getSheetByName(TAB_NAMES.customers);
      if (!custSheet) return jsonResponse({ ok: false, error: "Không tìm thấy tab Khach_Hang" });

      const prevRow = findLastDataRow(custSheet, 1);
      const nextRow = prevRow + 1;

      // Sao chép công thức tự động từ dòng trên nếu có (cột F, G, K, L, M, Q)
      if (prevRow >= 2) {
        [6, 7, 11, 12, 13, 17].forEach(function (col) {
          const formula = custSheet.getRange(prevRow, col).getFormula();
          if (formula) {
            custSheet.getRange(prevRow, col).copyTo(custSheet.getRange(nextRow, col));
          }
        });
      }

      custSheet.getRange(nextRow, 1).setValue(String(body.customerCode || ""));
      custSheet.getRange(nextRow, 2).setValue(String(body.fullName || ""));
      custSheet.getRange(nextRow, 3).setValue(String(body.zaloContact || ""));
      custSheet.getRange(nextRow, 4).setValue(String(body.memberEmail || ""));
      custSheet.getRange(nextRow, 5).setValue(String(body.groupCode || ""));
      custSheet.getRange(nextRow, 8).setValue(String(body.sourceOrCtv || "Trực tiếp (FB/Zalo)"));
      custSheet.getRange(nextRow, 9).setValue(String(body.startOrRenewDate || ""));
      custSheet.getRange(nextRow, 10).setValue(Number(body.cycleMonths || 1));
      custSheet.getRange(nextRow, 14).setValue(Number(body.priceVnd || 0));
      custSheet.getRange(nextRow, 15).setValue(String(body.processingStatus || "Còn hạn"));
      custSheet.getRange(nextRow, 16).setValue(String(body.familyRule12m || "Đủ điều kiện (0 lần/12T)"));
      custSheet.getRange(nextRow, 18).setValue(String(body.notes || ""));

      return jsonResponse({ ok: true, rowNumber: nextRow });
    }

    return jsonResponse({ ok: false, error: "Action không được hỗ trợ: " + action });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}
`;
}
