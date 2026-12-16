"""
Dynamic Multi-Agent Frontend QA & Review Workflow for Personal & Workspace OS.
Run via Antigravity `run_workflow(ScriptPath=...)`.
"""
import json

CLUSTERS = [
    {
        "id": "shell_ui_auth",
        "title": "Global Shell, UI Primitives & Auth",
        "paths": [
            "src/app/layout.tsx",
            "src/app/page.tsx",
            "src/app/(workspace)/layout.tsx",
            "src/app/(auth)/login/page.tsx",
            "src/app/(auth)/register/page.tsx",
            "src/components/layout/",
            "src/components/ui/",
        ],
    },
    {
        "id": "dashboard_boards",
        "title": "Dashboard & 4gaBoards Kanban/Table",
        "paths": [
            "src/app/(workspace)/dashboard/page.tsx",
            "src/app/(workspace)/boards/page.tsx",
            "src/features/boards/components/",
        ],
    },
    {
        "id": "calendar_pomodoro",
        "title": "Calendar, Time-Blocking & Pomodoro",
        "paths": [
            "src/app/(workspace)/calendar/page.tsx",
            "src/features/calendar/components/",
            "src/app/(workspace)/pomodoro/page.tsx",
            "src/features/pomodoro/components/",
        ],
    },
    {
        "id": "finance",
        "title": "Finance Engine, P&L & Savings Goals",
        "paths": [
            "src/app/(workspace)/finance/page.tsx",
            "src/features/finance/components/",
        ],
    },
    {
        "id": "habits_crm_notes_vault_settings",
        "title": "Habits, CRM, Notes, Vault & Settings",
        "paths": [
            "src/app/(workspace)/habits-crm/page.tsx",
            "src/app/(workspace)/notes/page.tsx",
            "src/app/(workspace)/vault/page.tsx",
            "src/app/(workspace)/settings/page.tsx",
            "src/features/habits/components/",
            "src/features/crm/components/",
            "src/features/notes/components/",
            "src/features/vault/components/",
        ],
    },
]

BUG_SCHEMA = {
    "type": "object",
    "properties": {
        "cluster": {"type": "string"},
        "bugs": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "severity": {"type": "string", "enum": ["critical", "high", "medium", "low"]},
                    "category": {"type": "string"},
                    "file": {"type": "string"},
                    "line": {"type": "integer"},
                    "summary": {"type": "string"},
                    "root_cause": {"type": "string"},
                    "recommended_fix": {"type": "string"},
                },
                "required": ["severity", "category", "file", "summary", "root_cause", "recommended_fix"],
            },
        },
    },
    "required": ["cluster", "bugs"],
}

phase("Parallel Frontend Code & UX Audit")
log(f"Starting parallel frontend audit across {len(CLUSTERS)} module clusters...")


def build_prompt(c):
    paths_str = "\n".join(f"- {p}" for p in c["paths"])
    return f"""You are a Senior Frontend QA & UX Reviewer auditing the '{c["title"]}' cluster in e:\\2. web_app ca nhan.
Inspect ONLY these paths thoroughly using your file-reading tools:
{paths_str}

Focus ONLY on REAL, CONCRETE, REPRODUCIBLE frontend bugs (do NOT invent nitpicks or style preferences):
1. React hydration mismatches (reading localStorage, window, new Date(), Math.random() directly during SSR/initial render before mount).
2. Broken UI interactions: dead buttons, missing handlers, wrong prop wiring, modal/dialog trap or non-closing state, state updates not syncing in Local Demo Mode or Blank Slate Mode.
3. CSS / Tailwind layout bugs: horizontal overflow on mobile (390px) or laptop (1366px), clipped inputs/popovers/dropdowns inside overflow-hidden containers, z-index occlusion, hardcoded viewport heights breaking scrollbars, overlapping elements, missing dark-mode text contrast.
4. Runtime safety: unguarded undefined/null property access, NaN rendering in charts/KPIs/percentages, broken deep links or invalid HTML nesting (e.g. <button> inside <button>, <div> inside <p>).
5. Accessibility criticals: icon-only buttons missing aria-label/title, broken keyboard escape/submit.

Verify each file directly before reporting a bug. Return ONLY verified bugs with exact file path, line number, root cause, and concrete fix via the finish tool."""


results = await parallel(
    CLUSTERS,
    lambda c: agent(
        build_prompt(c),
        schema=BUG_SCHEMA,
        role=f"Frontend Auditor: {c['title']}",
        type_name="research",
    ),
)

all_bugs = []
for r in results:
    cluster_name = r.get("cluster", "unknown")
    bugs = r.get("bugs", [])
    log(f"[{cluster_name}] found {len(bugs)} verified frontend bug(s)")
    for b in bugs:
        b["cluster"] = cluster_name
        all_bugs.append(b)

phase("Summary")
log(f"Total verified static frontend bugs across all clusters: {len(all_bugs)}")
print(json.dumps({"total": len(all_bugs), "bugs": all_bugs}, ensure_ascii=False, indent=2))
