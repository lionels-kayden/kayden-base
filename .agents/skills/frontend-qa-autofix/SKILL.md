---
name: frontend-qa-autofix
description: Autonomous Multi-Agent Frontend QA Reviewer, Live E2E/Layout Tester, and Auto-Fixer for Personal & Workspace OS. Use when the user asks to review the frontend, test all UI features, find frontend/layout/responsive/console/interaction bugs, and automatically fix them.
---

# Autonomous Frontend QA & Auto-Fix Agent

This project-level skill defines a 3-stage autonomous agent pipeline to inspect, live-test, and auto-fix all frontend issues across the 12 routes of **Personal & Workspace OS**.

## Agent Architecture

1. **Stage 1 — Parallel Specialist Frontend Code Auditors (`frontend-qa-reviewer`)**
   Fan out parallel read-only reviewer agents across 5 module clusters:
   - **Cluster A (Global Shell, UI Primitives & Auth)**: `src/components/layout/*`, `src/components/ui/*`, `src/app/(auth)/*`, `src/app/page.tsx`
   - **Cluster B (Dashboard & 4gaBoards)**: `src/app/(workspace)/dashboard/*`, `src/app/(workspace)/boards/*`, `src/features/boards/*`
   - **Cluster C (Calendar & Pomodoro Focus Studio)**: `src/app/(workspace)/calendar/*`, `src/features/calendar/*`, `src/app/(workspace)/pomodoro/*`, `src/features/pomodoro/*`
   - **Cluster D (Finance Engine)**: `src/app/(workspace)/finance/*`, `src/features/finance/*`
   - **Cluster E (Habits, CRM, Second Brain Notes, Vault & Settings)**: `src/app/(workspace)/habits-crm/*`, `src/app/(workspace)/notes/*`, `src/app/(workspace)/vault/*`, `src/app/(workspace)/settings/*`, `src/features/{habits,crm,notes,vault}/*`

   Every reviewer checks strictly for real, reproducible frontend bugs:
   - Layout/overflow clipping (inputs/focus rings cut off, cramped toolbars, double scrollbars, hardcoded `100vh` mismatches, mobile `390px` horizontal overflow)
   - Z-index stacking bugs (popovers, dropdowns, modals, floating voice button overlapping)
   - React hydration mismatches (`Date.now()`, `new Date()`, `localStorage` read during SSR/initial render)
   - Broken/dead click handlers, missing null guards, stale state closures, or non-working Demo Mode / Blank Slate interactions
   - Dark mode contrast & accessibility issues (missing `aria-label` on icon-only buttons, broken keyboard focus)

2. **Stage 2 — Live Headless Browser E2E & Layout Geometry Probe (`scripts/frontend-qa-probe.py`)**
   Runs real headless Chrome via Playwright against the live Next.js server across **1366×768 (Desktop Laptop)** and **390×844 (Mobile)** viewports:
   - Visits all 12 routes and captures every `console.error`, uncaught `pageerror`, React hydration warning, failed network request (`>=400`), and broken image.
   - Runs DOM geometry checks (`scrollWidth > clientWidth`, clipped focused inputs, off-screen buttons, z-index occlusion via `document.elementsFromPoint`, missing accessible names).
   - Executes end-to-end interactive flows (Command Palette `Ctrl+K`, Notification Center, Kanban ↔ Table + Card Template, Calendar Month/Week/Day + Backlog quick-add + Auto Time-Block + NLP, Pomodoro timer controls, Finance unlock & tabs & P&L/Savings Goals, Habits check-in & CRM dossier, Notes editor + Wiki-link preview, Vault modal, Settings 6 tabs).

   Run command (start local server and probe in the same command when sandboxed, or against a live `http://127.0.0.1:3000`):
   ```bash
   python scripts/frontend-qa-probe.py --base-url http://127.0.0.1:3000 --output qa-report.json
   ```

3. **Stage 3 — Triage, Auto-Fix & Re-Verification**
   - Deduplicate and prioritize findings (`Critical` → `High` → `Medium` → `Low`).
   - Apply clean, minimal fixes preserving both **Local Demo Mode** and **Supabase Production Mode**.
   - Re-run `npx tsc --noEmit`, `python scripts/frontend-qa-probe.py`, and `npm run build` until 0 Critical/High frontend issues remain.

## Multi-Agent Dynamic Workflow

You can also execute the parallel code-audit orchestration script at `.agents/workflows/frontend_qa_workflow.py` using `run_workflow`.
