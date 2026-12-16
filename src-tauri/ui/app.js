(function () {
  const STORAGE_KEY = "workspace_desktop_server_url";
  const form = document.getElementById("connectForm");
  const input = document.getElementById("serverUrl");
  const statusBox = document.getElementById("statusBox");
  const connectBtn = document.getElementById("connectBtn");
  const retryBtn = document.getElementById("retryBtn");
  const localBtn = document.getElementById("localBtn");

  function normalizeAndValidateUrl(raw) {
    const trimmed = String(raw || "").trim().replace(/\/+$/, "");
    if (!trimmed) return { ok: false, error: "Vui lòng nhập địa chỉ máy chủ." };
    let parsed;
    try {
      parsed = new URL(trimmed);
    } catch {
      return { ok: false, error: "Địa chỉ URL không đúng định dạng." };
    }
    if (parsed.hostname === "tauri.localhost") {
      return { ok: false, error: "Địa chỉ máy chủ không hợp lệ." };
    }
    const isLocal = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
    if (parsed.protocol === "https:") {
      return { ok: true, origin: parsed.origin };
    }
    if (parsed.protocol === "http:" && isLocal) {
      return { ok: true, origin: parsed.origin };
    }
    return {
      ok: false,
      error: "Chỉ cho phép HTTPS cho domain từ xa hoặc http://localhost / http://127.0.0.1.",
    };
  }

  function setStatus(msg, kind) {
    statusBox.textContent = msg;
    statusBox.className = "status" + (kind ? " " + kind : "");
  }

  async function probeAndLaunch(rawUrl) {
    const check = normalizeAndValidateUrl(rawUrl);
    if (!check.ok) {
      setStatus(check.error, "error");
      return;
    }

    const origin = check.origin;
    connectBtn.disabled = true;
    retryBtn.disabled = true;
    localBtn.disabled = true;
    setStatus("Đang kiểm tra kết nối tới " + origin + "...", "");

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);

    try {
      const resp = await fetch(origin + "/api/health", {
        method: "GET",
        cache: "no-store",
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!resp.ok) {
        throw new Error("HTTP " + resp.status);
      }
      const json = await resp.json();
      if (!json || json.ok !== true) {
        throw new Error("Phản hồi /api/health không hợp lệ");
      }

      if (!window.__TAURI_INTERNALS__ || typeof window.__TAURI_INTERNALS__.invoke !== "function") {
        throw new Error("Không tìm thấy Tauri Runtime IPC bridge.");
      }

      setStatus("Kết nối thành công! Đang mở Workspace OS...", "ok");
      await window.__TAURI_INTERNALS__.invoke("connect_workspace_url", { url: origin });
      localStorage.setItem(STORAGE_KEY, origin);
    } catch (err) {
      clearTimeout(timer);
      setStatus(
        "Không thể kết nối tới " + origin + "/api/health. Hãy kiểm tra mạng hoặc đảm bảo server đang chạy.",
        "error"
      );
      connectBtn.disabled = false;
      retryBtn.disabled = false;
      localBtn.disabled = false;
    }
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    probeAndLaunch(input.value);
  });

  retryBtn.addEventListener("click", function () {
    probeAndLaunch(input.value);
  });

  localBtn.addEventListener("click", function () {
    input.value = "http://localhost:3000";
    probeAndLaunch(input.value);
  });

  const params = new URLSearchParams(window.location.search);
  const isReset = params.get("reset") === "1";
  const bakedUrl = window.__WORKSPACE_DESKTOP__ && window.__WORKSPACE_DESKTOP__.bakedUrl;
  const savedUrl = localStorage.getItem(STORAGE_KEY);
  const initialUrl = savedUrl || bakedUrl || "";

  if (initialUrl) {
    input.value = initialUrl;
  }

  if (!isReset && initialUrl) {
    probeAndLaunch(initialUrl);
  }
})();
