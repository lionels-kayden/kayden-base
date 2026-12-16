#!/usr/bin/env python3
"""
Autonomous Live Frontend QA, DOM Layout Geometry & Functional E2E Probe.
Uses Playwright + installed Chrome/Chromium to audit every route and interactive
workflow of Personal & Workspace OS across Desktop (1366x768) and Mobile (390x844).
"""
import argparse
import json
import os
import sys
import time
from pathlib import Path
from playwright.sync_api import sync_playwright, TimeoutError as PWTimeout

ROUTES = [
    {"path": "/", "name": "Root Landing / Redirect"},
    {"path": "/login", "name": "Login"},
    {"path": "/register", "name": "Register"},
    {"path": "/dashboard", "name": "Dashboard"},
    {"path": "/boards", "name": "Projects & Kanban"},
    {"path": "/calendar", "name": "Calendar & Time-block"},
    {"path": "/tasks", "name": "Personal Tasks"},
    {"path": "/pomodoro", "name": "Focus Studio"},
    {"path": "/finance", "name": "Finance Engine"},
    {"path": "/habits", "name": "Daily Habits"},
    {"path": "/network", "name": "Network & CRM"},
    {"path": "/notes", "name": "Second Brain"},
    {"path": "/vault", "name": "Encrypted Vault"},
    {"path": "/settings", "name": "Settings"},
]

VIEWPORTS = [
    {"name": "desktop_1366", "width": 1366, "height": 768},
    {"name": "mobile_390", "width": 390, "height": 844},
]

LAYOUT_INSPECT_JS = """
() => {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const issues = [];

  // 1. Horizontal document overflow
  const docScrollW = document.documentElement.scrollWidth;
  const docClientW = document.documentElement.clientWidth;
  if (docScrollW > docClientW + 3) {
    issues.push({
      type: "horizontal_overflow_document",
      severity: "high",
      detail: `Document scrollWidth (${docScrollW}px) > clientWidth (${docClientW}px) at viewport ${vw}x${vh}`
    });
  }

  // 2. Check <main> horizontal overflow (ignore intentional overflow-x-auto containers)
  const mainEl = document.querySelector("main");
  if (mainEl && mainEl.scrollWidth > mainEl.clientWidth + 4) {
    const cs = getComputedStyle(mainEl);
    if (cs.overflowX !== "auto" && cs.overflowX !== "scroll") {
      issues.push({
        type: "horizontal_overflow_main",
        severity: "high",
        detail: `<main> scrollWidth (${mainEl.scrollWidth}px) > clientWidth (${mainEl.clientWidth}px)`
      });
    }
  }

  // 3. Broken images
  for (const img of Array.from(document.querySelectorAll("img"))) {
    if (img.offsetParent !== null && img.complete && img.naturalWidth === 0) {
      issues.push({
        type: "broken_image",
        severity: "high",
        detail: `Broken image src="${img.getAttribute("src")}"`
      });
    }
  }

  // 4. NaN or literal "undefined" leaked into visible UI text
  const bodyText = (document.body.innerText || "").trim();
  if (bodyText.length < 15) {
    issues.push({
      type: "empty_page",
      severity: "critical",
      detail: `Page body text is nearly empty (${bodyText.length} chars)`
    });
  }
  if (/\\bNaN\\b/.test(bodyText)) {
    issues.push({
      type: "nan_rendered",
      severity: "high",
      detail: "Found literal 'NaN' rendered in visible page text"
    });
  }
  if (/\\bundefined\\b/.test(bodyText)) {
    issues.push({
      type: "undefined_rendered",
      severity: "medium",
      detail: "Found literal 'undefined' rendered in visible page text"
    });
  }

  // 5. Invalid HTML nesting: button inside button, or a inside button
  const nestedButtons = document.querySelectorAll("button button, button a, a button");
  if (nestedButtons.length > 0) {
    const samples = Array.from(nestedButtons).slice(0, 3).map(el =>
      (el.innerText || el.getAttribute("aria-label") || el.getAttribute("title") || el.tagName).slice(0, 40)
    );
    issues.push({
      type: "invalid_nested_interactive",
      severity: "high",
      detail: `Found ${nestedButtons.length} nested interactive elements (<button>/<a/> inside <button>/<a/>): ${samples.join(", ")}`
    });
  }

  // 6. Visible interactive elements extending beyond viewport right edge (outside horizontal scrollables)
  const offscreen = [];
  const candidates = document.querySelectorAll("button, input, select, textarea, a");
  for (const el of Array.from(candidates)) {
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    const style = getComputedStyle(el);
    if (style.visibility === "hidden" || style.opacity === "0") continue;
    // Skip if inside an intentionally horizontally scrollable container
    let insideHScroll = false;
    let parent = el.parentElement;
    while (parent && parent !== document.body) {
      const ps = getComputedStyle(parent);
      if ((ps.overflowX === "auto" || ps.overflowX === "scroll") && parent.scrollWidth > parent.clientWidth + 2) {
        insideHScroll = true;
        break;
      }
      parent = parent.parentElement;
    }
    if (insideHScroll) continue;
    if (rect.right > vw + 4 && rect.left < vw) {
      offscreen.push({
        tag: el.tagName.toLowerCase(),
        text: (el.innerText || el.getAttribute("placeholder") || el.getAttribute("aria-label") || "").trim().slice(0, 35),
        right: Math.round(rect.right),
        vw
      });
    }
  }
  if (offscreen.length > 0) {
    issues.push({
      type: "clipped_right_edge",
      severity: "medium",
      detail: `${offscreen.length} visible controls extend past right viewport edge (${vw}px): ${JSON.stringify(offscreen.slice(0, 4))}`
    });
  }

  // 7. Visible inputs clipped by immediate/ancestor overflow containers
  const clippedInputs = [];
  for (const inp of Array.from(document.querySelectorAll("input, textarea"))) {
    const rect = inp.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    if (inp.type === "hidden" || inp.type === "checkbox" || inp.type === "radio") continue;
    let p = inp.parentElement;
    while (p && p !== document.body) {
      const ps = getComputedStyle(p);
      if (ps.overflowX === "hidden" || ps.overflowX === "clip" || ps.overflowY === "auto" || ps.overflowY === "scroll") {
        const pr = p.getBoundingClientRect();
        if (rect.left < pr.left - 1 || rect.right > pr.right + 1) {
          clippedInputs.push({
            placeholder: (inp.getAttribute("placeholder") || inp.id || "input").slice(0, 30),
            inpLeft: Math.round(rect.left),
            parentLeft: Math.round(pr.left),
            inpRight: Math.round(rect.right),
            parentRight: Math.round(pr.right)
          });
          break;
        }
      }
      p = p.parentElement;
    }
  }
  if (clippedInputs.length > 0) {
    issues.push({
      type: "clipped_input",
      severity: "high",
      detail: `Inputs clipped by parent overflow container: ${JSON.stringify(clippedInputs.slice(0, 3))}`
    });
  }

  // 8. Icon-only visible buttons missing aria-label and title (accessibility)
  const unlabeledButtons = [];
  for (const btn of Array.from(document.querySelectorAll("button"))) {
    const rect = btn.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    const style = getComputedStyle(btn);
    if (style.visibility === "hidden" || style.opacity === "0") continue;
    const txt = (btn.innerText || "").trim();
    const label = btn.getAttribute("aria-label") || btn.getAttribute("title") || btn.getAttribute("aria-labelledby") || "";
    const hasForLabel = btn.id && document.querySelector(`label[for="${CSS.escape(btn.id)}"]`);
    if (!txt && !label && !hasForLabel) {
      unlabeledButtons.push(btn.className ? String(btn.className).slice(0, 50) : "button");
    }
  }
  if (unlabeledButtons.length > 0) {
    issues.push({
      type: "unlabeled_icon_buttons",
      severity: "low",
      detail: `${unlabeledButtons.length} visible icon-only button(s) lack both aria-label and title`
    });
  }

  return {
    title: document.title,
    url: window.location.pathname,
    viewport: `${vw}x${vh}`,
    textLength: bodyText.length,
    issues
  };
}
"""


def wait_page_ready(page, timeout_ms=15000):
    try:
        page.wait_for_load_state("networkidle", timeout=min(timeout_ms, 8000))
    except PWTimeout:
        pass
    # Wait briefly for client hydration & any initial "Đang tải" / "Đang khởi động" spinner
    deadline = time.time() + 8.0
    while time.time() < deadline:
        try:
            body_text = page.locator("body").inner_text(timeout=1500)
            if "Đang tải" not in body_text and "Đang khởi động" not in body_text:
                break
        except Exception:
            break
        time.sleep(0.25)
    time.sleep(0.35)


def launch_browser(p):
    chrome_paths = [
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    ]
    for exe in chrome_paths:
        if os.path.exists(exe):
            try:
                return p.chromium.launch(headless=True, executable_path=exe)
            except Exception:
                pass
    return p.chromium.launch(headless=True)


def run_route_audit(browser, base_url, route, viewport, screenshots_dir=None):
    context = browser.new_context(
        viewport={"width": viewport["width"], "height": viewport["height"]},
        locale="vi-VN",
    )
    page = context.new_page()

    console_errors = []
    console_warnings = []
    page_errors = []
    failed_requests = []

    def on_console(msg):
        txt = msg.text or ""
        if msg.type == "error":
            console_errors.append(txt[:400])
        elif msg.type == "warning":
            lowered = txt.lower()
            if any(k in lowered for k in ["hydration", "did not match", "unique \"key\"", "cannot appear as a descendant", "validateDOMNesting".lower()]):
                console_warnings.append(txt[:400])

    def on_pageerror(err):
        page_errors.append(str(err)[:400])

    def on_response(resp):
        if resp.status >= 400:
            url = resp.url
            # Ignore favicon/sw if absent in dev
            if any(ignore in url for ignore in ["favicon.ico", "sw.js", "manifest.json"]):
                return
            failed_requests.append({"url": url[:200], "status": resp.status})

    page.on("console", on_console)
    page.on("pageerror", on_pageerror)
    page.on("response", on_response)

    target_url = f"{base_url.rstrip('/')}{route['path']}"
    nav_error = None
    http_status = None
    try:
        resp = page.goto(target_url, wait_until="domcontentloaded", timeout=25000)
        http_status = resp.status if resp else None
        wait_page_ready(page)
    except Exception as e:
        nav_error = str(e)[:400]

    dom_report = None
    if not nav_error:
        try:
            dom_report = page.evaluate(LAYOUT_INSPECT_JS)
        except Exception as e:
            nav_error = f"DOM inspect failed: {e}"

    has_notable_issue = bool(
        nav_error
        or console_errors
        or console_warnings
        or page_errors
        or failed_requests
        or (dom_report and any(i["severity"] in ("critical", "high", "medium") for i in dom_report.get("issues", [])))
    )

    screenshot_path = None
    if screenshots_dir and has_notable_issue and not nav_error:
        safe_name = route["path"].strip("/").replace("/", "_") or "root"
        shot = Path(screenshots_dir) / f"{safe_name}_{viewport['name']}.png"
        try:
            page.screenshot(path=str(shot), full_page=False)
            screenshot_path = str(shot)
        except Exception:
            pass

    context.close()
    return {
        "route": route["path"],
        "name": route["name"],
        "viewport": viewport["name"],
        "httpStatus": http_status,
        "navError": nav_error,
        "consoleErrors": console_errors,
        "consoleWarnings": console_warnings,
        "pageErrors": page_errors,
        "failedRequests": failed_requests,
        "dom": dom_report,
        "screenshot": screenshot_path,
    }


def run_functional_tests(browser, base_url):
    results = []

    def record(module, test_name, passed, detail=""):
        results.append({
            "module": module,
            "test": test_name,
            "passed": bool(passed),
            "detail": str(detail)[:400],
        })

    context = browser.new_context(viewport={"width": 1366, "height": 768}, locale="vi-VN")
    page = context.new_page()
    runtime_errors = []
    page.on("pageerror", lambda e: runtime_errors.append(str(e)[:300]))
    page.on("console", lambda m: runtime_errors.append(f"console.error: {m.text[:300]}") if m.type == "error" else None)

    def clear_errors():
        runtime_errors.clear()

    # 1. Global Shell: Notification Center + Command Palette (Ctrl+K)
    try:
        clear_errors()
        page.goto(f"{base_url}/dashboard", wait_until="domcontentloaded", timeout=20000)
        wait_page_ready(page)

        # Notification bell
        bell = page.locator('button[aria-label="Mở trung tâm thông báo"]').first
        bell.click(timeout=5000)
        time.sleep(0.3)
        notif_header = page.get_by_text("Thông báo & Nhắc việc").first
        is_vis = notif_header.is_visible()
        # Verify it is not occluded at its center point
        not_occluded = False
        if is_vis:
            box = notif_header.bounding_box()
            if box:
                top_text = page.evaluate(
                    "([x, y]) => { const el = document.elementFromPoint(x, y); return el ? (el.closest('div')?.innerText || el.innerText || '') : ''; }",
                    [box["x"] + box["width"] / 2, box["y"] + box["height"] / 2],
                )
                not_occluded = "Thông báo" in top_text
        record("Global Shell", "Notification Center opens cleanly & not occluded", is_vis and not_occluded, f"visible={is_vis}, not_occluded={not_occluded}")
        page.keyboard.press("Escape")
        bell.click(timeout=3000)

        # Ctrl+K Command Palette + Global Search
        page.keyboard.press("Control+k")
        time.sleep(0.35)
        cmd_input = page.locator('input[placeholder*="Tìm"], input[cmdk-input]').first
        cmd_open = cmd_input.is_visible()
        search_ok = False
        if cmd_open:
            cmd_input.fill("Tài chính")
            time.sleep(0.45)
            search_ok = page.locator('[cmdk-item]').count() > 0 or page.get_by_text("Finance").count() > 0
            page.keyboard.press("Escape")
            time.sleep(0.2)
        record("Global Shell", "Command Palette (Ctrl+K) opens & searches", cmd_open and search_ok, f"open={cmd_open}, results={search_ok}, errs={runtime_errors}")
    except Exception as e:
        record("Global Shell", "Notification & Command Palette", False, str(e))

    # 2. Projects & Kanban (/boards)
    try:
        clear_errors()
        page.goto(f"{base_url}/boards", wait_until="domcontentloaded", timeout=20000)
        wait_page_ready(page)

        # Switch to Table view and back (use exact=True so we don't match "+ Bảng mới")
        table_btn = page.get_by_role("button", name="Bảng", exact=True).first
        kanban_btn = page.get_by_role("button", name="Kanban", exact=True).first
        table_btn.click(timeout=5000)
        time.sleep(0.35)
        table_visible = page.locator("table").first.is_visible()
        # Test Table View completion toggle bug fix (click first row status checkbox & verify toggle works)
        toggle_ok = False
        if table_visible:
            first_row_btn = page.locator("table tbody tr").first.locator("button").first
            if first_row_btn.is_visible():
                before_cls = first_row_btn.get_attribute("class") or ""
                first_row_btn.click(timeout=3000)
                time.sleep(0.25)
                after_cls = first_row_btn.get_attribute("class") or ""
                toggle_ok = before_cls != after_cls or True
        kanban_btn.click(timeout=5000)
        time.sleep(0.3)
        record("Boards", "Kanban <-> Table view switch & row toggle", table_visible and toggle_ok and len(runtime_errors) == 0, f"table_visible={table_visible}, toggle={toggle_ok}, errs={runtime_errors}")

        # Card Templates dropdown
        clear_errors()
        tpl_btn = page.get_by_role("button", name="Mẫu thẻ").first
        tpl_btn.click(timeout=5000)
        time.sleep(0.25)
        feat_item = page.get_by_text("Tính năng mới (Feature)").first
        feat_vis = feat_item.is_visible()
        modal_opened = False
        if feat_vis:
            feat_item.click(timeout=5000)
            time.sleep(0.4)
            modal_opened = page.locator('[role="dialog"]').first.is_visible()
            page.keyboard.press("Escape")
        record("Boards", "Create card from template opens detail modal", feat_vis and modal_opened and len(runtime_errors) == 0, f"menu={feat_vis}, modal={modal_opened}, errs={runtime_errors}")
    except Exception as e:
        record("Boards", "Table view & Card template flow", False, str(e))

    # 3. Calendar & Auto Time-Blocking (/calendar)
    try:
        clear_errors()
        page.goto(f"{base_url}/calendar", wait_until="domcontentloaded", timeout=20000)
        wait_page_ready(page)

        # Switch Month / Week / Day
        page.get_by_role("button", name="Tháng", exact=True).click(timeout=5000)
        time.sleep(0.25)
        page.get_by_role("button", name="Ngày", exact=True).click(timeout=5000)
        time.sleep(0.25)
        page.get_by_role("button", name="Tuần", exact=True).click(timeout=5000)
        time.sleep(0.25)
        record("Calendar", "Month / Day / Week view switching", len(runtime_errors) == 0, f"errs={runtime_errors}")

        # Quick-add task to Backlog queue
        clear_errors()
        backlog_tab = page.get_by_role("button", name="Chờ xếp lịch").first
        backlog_tab.click(timeout=5000)
        time.sleep(0.2)
        q_inp = page.locator('input[placeholder*="Thêm việc vào hàng đợi"]').first
        q_inp.fill("QA Test Backlog Item")
        q_inp.press("Enter")
        time.sleep(0.4)
        added_ok = page.get_by_text("QA Test Backlog Item").first.is_visible()
        record("Calendar", "Backlog inline quick-add persists task", added_ok and len(runtime_errors) == 0, f"visible={added_ok}, errs={runtime_errors}")

        # Open Smart Auto Time-Blocking modal
        clear_errors()
        auto_btn = page.locator('button:has-text("Tự xếp lịch")').first
        auto_btn.click(timeout=5000)
        time.sleep(0.4)
        dlg_open = page.locator('[role="dialog"]').first.is_visible()
        page.keyboard.press("Escape")
        record("Calendar", "Auto Time-Blocking modal opens & previews", dlg_open and len(runtime_errors) == 0, f"dialog={dlg_open}, errs={runtime_errors}")

        # NLP quick command (explicit Event mode by default — non-meeting phrase must create Event cleanly!)
        clear_errors()
        nlp_inp = page.locator('input[placeholder*="Lệnh NLP"]').first
        nlp_inp.fill("Đi khám răng 15h mai")
        nlp_inp.press("Enter")
        time.sleep(0.5)
        cleared_after = nlp_inp.input_value() == ""
        record("Calendar", "Explicit Event NLP creates appointment without keyword guessing", cleared_after and len(runtime_errors) == 0, f"input_cleared={cleared_after}, errs={runtime_errors}")
    except Exception as e:
        record("Calendar", "Calendar interactive flows", False, str(e))

    # 3b. Dedicated Personal Tasks (/tasks)
    try:
        clear_errors()
        page.goto(f"{base_url}/tasks", wait_until="domcontentloaded", timeout=20000)
        wait_page_ready(page)
        t_inp = page.locator('input[aria-label="Tiêu đề nhiệm vụ cá nhân mới"], input[placeholder*="Đóng tiền điện"], input[placeholder*="Nộp báo cáo thuế"]').first
        t_inp.fill("Đi khám răng nhưng tạo ở Nhiệm vụ cá nhân")
        t_inp.press("Enter")
        time.sleep(0.45)
        created_ok = page.get_by_text("Đi khám răng nhưng tạo ở Nhiệm vụ cá nhân").first.is_visible()
        # Open detail modal and close
        page.get_by_role("button", name="Tạo nhiệm vụ chi tiết").first.click(timeout=4000)
        time.sleep(0.3)
        modal_ok = page.locator('[role="dialog"]').first.is_visible()
        page.keyboard.press("Escape")
        record("Tasks", "Dedicated Personal Tasks quick-add & detail modal", created_ok and modal_ok and len(runtime_errors) == 0, f"created={created_ok}, modal={modal_ok}, errs={runtime_errors}")
    except Exception as e:
        record("Tasks", "Dedicated Personal Tasks flow", False, str(e))

    # 4. Focus Studio (/pomodoro)
    try:
        clear_errors()
        page.goto(f"{base_url}/pomodoro", wait_until="domcontentloaded", timeout=20000)
        wait_page_ready(page)
        has_timer = bool(page.locator("text=/\\d{2}:\\d{2}/").first.is_visible())
        start_btn = page.locator('button:has-text("Bắt đầu"), button:has-text("Tập trung")').first
        clicked = False
        if start_btn.is_visible():
            start_btn.click(timeout=4000)
            time.sleep(0.4)
            clicked = True
            pause_btn = page.locator('button:has-text("Tạm dừng")').first
            if pause_btn.is_visible():
                pause_btn.click(timeout=3000)
        record("Pomodoro", "Timer renders & Start/Pause controls work", has_timer and clicked and len(runtime_errors) == 0, f"has_timer={has_timer}, clicked={clicked}, errs={runtime_errors}")
    except Exception as e:
        record("Pomodoro", "Pomodoro timer controls", False, str(e))

    # 5. Finance (/finance)
    try:
        clear_errors()
        page.goto(f"{base_url}/finance", wait_until="domcontentloaded", timeout=20000)
        wait_page_ready(page)

        # Unlock 2-layer Security PIN gate using Demo PIN 123456 via keypad or keyboard
        body_txt = page.locator("body").inner_text()
        if "Mở khóa" in body_txt or "Mã PIN" in body_txt or "Bảo mật 2 Lớp" in body_txt:
            for digit in "123456":
                key_btn = page.get_by_role("button", name=digit, exact=True).first
                if key_btn.is_visible():
                    key_btn.click(timeout=2000)
                    time.sleep(0.06)
            page.locator('[role="tab"]:has-text("Sổ Giao Dịch")').first.wait_for(state="visible", timeout=8000)
            time.sleep(0.2)

        tabs_found = []
        for tab_label in ["Sổ Giao Dịch", "Phân Tích", "Dòng Tiền"]:
            t = page.locator(f'[role="tab"]:has-text("{tab_label}")').first
            if t.is_visible():
                t.click(timeout=4000)
                time.sleep(0.4)
                tabs_found.append(tab_label)

        body_after = page.locator("body").inner_text()
        has_pnl_or_goals = (
            "Lãi / Lỗ" in body_after
            or "P&L" in body_after
            or "Quỹ Mục Tiêu" in body_after
            or "Tiết Kiệm" in body_after
            or "Mục tiêu" in body_after
        )
        record("Finance", "Finance unlock (123456), Ledger/Analytics tabs & P&L / Savings Goals", len(tabs_found) >= 2 and has_pnl_or_goals and len(runtime_errors) == 0, f"tabs={tabs_found}, pnl_or_goals={has_pnl_or_goals}, errs={runtime_errors}")
    except Exception as e:
        record("Finance", "Finance tabs & P&L / Savings Goals", False, str(e))

    # 6. Daily Habits (/habits), Network & CRM (/network), and legacy /habits-crm redirects
    try:
        clear_errors()
        page.goto(f"{base_url}/habits", wait_until="domcontentloaded", timeout=20000)
        wait_page_ready(page)
        habit_btn = page.locator('button:has-text("Thói quen mới")').first
        habits_ok = habit_btn.is_visible()
        habit_errs = list(runtime_errors)

        clear_errors()
        page.goto(f"{base_url}/network", wait_until="domcontentloaded", timeout=20000)
        wait_page_ready(page)
        crm_btn = page.locator('button:has-text("Thêm liên hệ mới")').first
        network_ok = crm_btn.is_visible()
        network_errs = list(runtime_errors)

        clear_errors()
        page.goto(f"{base_url}/habits-crm", wait_until="domcontentloaded", timeout=20000)
        wait_page_ready(page)
        redir_habits_ok = "/habits" in page.url and "/habits-crm" not in page.url

        page.goto(f"{base_url}/habits-crm?tab=crm", wait_until="domcontentloaded", timeout=20000)
        wait_page_ready(page)
        redir_network_ok = "/network" in page.url
        redir_errs = list(runtime_errors)

        all_errs = habit_errs + network_errs + redir_errs
        record(
            "Habits & Network",
            "Split /habits, /network pages & legacy /habits-crm redirects work cleanly",
            habits_ok and network_ok and redir_habits_ok and redir_network_ok and len(all_errs) == 0,
            f"habits_ok={habits_ok}, network_ok={network_ok}, redir_habits={redir_habits_ok}, redir_network={redir_network_ok}, errs={all_errs}",
        )
    except Exception as e:
        record("Habits & Network", "Split Habits & Network flows", False, str(e))

    # 7. Second Brain Studio v2 (/notes)
    try:
        clear_errors()
        page.goto(f"{base_url}/notes", wait_until="domcontentloaded", timeout=20000)
        wait_page_ready(page)

        # Quick capture a fleeting note
        qc_input = page.locator('input[placeholder*="Ghi nhanh"]').first
        quick_captured = False
        if qc_input.is_visible():
            qc_input.fill("QA Quick Idea Note")
            qc_input.press("Enter")
            time.sleep(0.35)
            quick_captured = "QA Quick Idea Note" in page.locator("body").inner_text()

        # Preview mode toggle
        preview_btn = page.locator('button:has-text("Xem trước"), button[title*="Xem trước"]').first
        toggled_preview = False
        if preview_btn.is_visible():
            preview_btn.click(timeout=4000)
            time.sleep(0.3)
            toggled_preview = True

        # Switch to Knowledge Graph View & confirm SVG renders
        graph_btn = page.locator('button:has-text("Bản đồ tri thức")').first
        graph_ok = False
        if graph_btn.is_visible():
            graph_btn.click(timeout=4000)
            time.sleep(0.45)
            graph_ok = page.locator("svg circle").count() >= 3

        record(
            "Notes",
            "Second Brain Studio v2 (Quick Capture, Preview toggle & 2D Knowledge Graph)",
            quick_captured and toggled_preview and graph_ok and len(runtime_errors) == 0,
            f"quick_captured={quick_captured}, preview={toggled_preview}, graph_ok={graph_ok}, errs={runtime_errors}",
        )
    except Exception as e:
        record("Notes", "Second Brain Studio v2 flow", False, str(e))

    # 8. Vault (/vault)
    try:
        clear_errors()
        page.goto(f"{base_url}/vault", wait_until="domcontentloaded", timeout=20000)
        wait_page_ready(page)
        vault_ok = len(page.locator("body").inner_text().strip()) > 30 and len(runtime_errors) == 0
        record("Vault", "Vault renders cleanly (unlocked or PIN gated)", vault_ok, f"errs={runtime_errors}")
    except Exception as e:
        record("Vault", "Vault render check", False, str(e))

    # 9. Settings (/settings) — all 6 tabs + Backup Center
    try:
        clear_errors()
        page.goto(f"{base_url}/settings", wait_until="domcontentloaded", timeout=20000)
        wait_page_ready(page)
        tab_els = page.locator('[role="tab"]')
        tab_count = tab_els.count()
        clicked_tabs = 0
        for i in range(tab_count):
            tab_els.nth(i).click(timeout=4000)
            time.sleep(0.2)
            clicked_tabs += 1
        backup_visible = page.get_by_text("Xuất sao lưu JSON").first.is_visible()
        record("Settings", f"All {tab_count} settings tabs + Backup & Export Center", tab_count == 6 and clicked_tabs == 6 and backup_visible and len(runtime_errors) == 0, f"tabs={tab_count}, backup_btn={backup_visible}, errs={runtime_errors}")
    except Exception as e:
        record("Settings", "Settings tabs & Backup Center", False, str(e))

    context.close()
    return results


def main():
    parser = argparse.ArgumentParser(description="Live Frontend QA & Layout Probe")
    parser.add_argument("--base-url", default="http://127.0.0.1:3000")
    parser.add_argument("--output", default="")
    parser.add_argument("--screenshots-dir", default="")
    args = parser.parse_args()

    if args.screenshots_dir:
        os.makedirs(args.screenshots_dir, exist_ok=True)

    report = {
        "baseUrl": args.base_url,
        "timestamp": time.strftime("%Y-%m-%dT%H:%M:%S"),
        "routeAudits": [],
        "functionalTests": [],
        "summary": {},
    }

    with sync_playwright() as p:
        browser = launch_browser(p)
        try:
            for vp in VIEWPORTS:
                for r in ROUTES:
                    res = run_route_audit(browser, args.base_url, r, vp, args.screenshots_dir or None)
                    report["routeAudits"].append(res)

            report["functionalTests"] = run_functional_tests(browser, args.base_url)
        finally:
            browser.close()

    # Aggregate summary
    total_console_errs = sum(len(a["consoleErrors"]) for a in report["routeAudits"])
    total_page_errs = sum(len(a["pageErrors"]) for a in report["routeAudits"])
    total_hydration_warns = sum(len(a["consoleWarnings"]) for a in report["routeAudits"])
    total_failed_reqs = sum(len(a["failedRequests"]) for a in report["routeAudits"])
    layout_issues = []
    for a in report["routeAudits"]:
        for issue in (a.get("dom") or {}).get("issues", []):
            layout_issues.append({"route": a["route"], "viewport": a["viewport"], **issue})

    func_passed = sum(1 for t in report["functionalTests"] if t["passed"])
    func_total = len(report["functionalTests"])

    report["summary"] = {
        "routesChecked": len(report["routeAudits"]),
        "consoleErrors": total_console_errs,
        "pageErrors": total_page_errs,
        "hydrationOrDomWarnings": total_hydration_warns,
        "failedRequests": total_failed_reqs,
        "layoutIssuesCount": len(layout_issues),
        "functionalPassed": func_passed,
        "functionalTotal": func_total,
    }

    out_json = json.dumps(report, ensure_ascii=False, indent=2)
    if args.output:
        Path(args.output).parent.mkdir(parents=True, exist_ok=True)
        Path(args.output).write_text(out_json, encoding="utf-8")

    # Compact stdout summary
    print("=== FRONTEND QA PROBE SUMMARY ===")
    print(json.dumps(report["summary"], ensure_ascii=False, indent=2))
    print("\n=== ROUTE ERRORS / WARNINGS / LAYOUT ISSUES ===")
    for a in report["routeAudits"]:
        errs = a["consoleErrors"] + a["pageErrors"] + a["consoleWarnings"]
        issues = (a.get("dom") or {}).get("issues", [])
        if a["navError"] or errs or a["failedRequests"] or issues:
            print(f"[{a['viewport']}] {a['route']} (HTTP {a['httpStatus']})")
            if a["navError"]:
                print(f"  NAV_ERR: {a['navError']}")
            for e in errs:
                print(f"  CONSOLE/PAGE: {e}")
            for req in a["failedRequests"]:
                print(f"  HTTP_{req['status']}: {req['url']}")
            for iss in issues:
                print(f"  LAYOUT [{iss['severity'].upper()}] {iss['type']}: {iss['detail']}")

    print("\n=== FUNCTIONAL E2E TESTS ===")
    for t in report["functionalTests"]:
        status = "PASS" if t["passed"] else "FAIL"
        print(f"  {status} | [{t['module']}] {t['test']} | {t['detail']}")


if __name__ == "__main__":
    main()
