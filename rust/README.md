# Kayden Base — Rust Local-First Workspace

Cargo workspace cho kiến trúc **Local-First + Fast Bootstrap** của **Kayden Base** (`by Jev Kayden`).

## Cấu trúc Crates

- `crates/kayden-sync-core`: Engine đồng bộ thuần Rust (dùng chung cho Web API & Desktop Tauri):
  - **13 loại thực thể (`SyncEntityType`):** `projects`, `boards`, `lists`, `cards`, `tasks`, `calendar_events`, `notes`, `notebooks`, `habits`, `habit_logs`, `wallets`, `transactions`, `vault_items`
  - **HLC** (`{physical_ms:013}-{logical:04}-{node_id}`, giới hạn trôi đồng hồ 5 phút)
  - **Field-Level LWW** + ưu tiên Tombstone khi xóa
  - **Fractional Indexing** (base-62) cho kéo-thả Kanban
  - **Version Check + Conflict Copy** cho `notes` & `vault_items` (Vault chỉ lưu ciphertext mờ, không bao giờ giải mã ở backend)
  - **Append-only Ledger** cho `transactions` (từ chối sửa trực tiếp `amount`, `wallet_id`, `type` sau khi ghi sổ)
- `crates/kayden-sqlite`: Lưu trữ cục bộ SQLite (WAL mode) cho app Tauri Desktop (`sync_meta`, `local_entities`, `local_field_clocks`, `sync_outbox`, `local_conflicts`) kèm API quản lý & giải quyết xung đột (`keep_server`, `keep_local`, `keep_both`).
- `crates/kayden-api`: Backend **Axum 0.8 + SQLx 0.8** xác thực JWT Supabase cục bộ (HS256), cung cấp:
  - `GET /health`
  - `GET /api/v1/bootstrap/dashboard`
  - `GET /api/v1/bootstrap/tasks`
  - `GET /api/v1/bootstrap/boards?project_id=...&board_id=...`
  - `GET /api/v1/bootstrap/calendar?start=...&end=...`
  - `GET /api/v1/bootstrap/notes` *(tự loại bỏ vector `embedding` nặng khỏi payload)*
  - `GET /api/v1/bootstrap/habits?include_archived=true`
  - `GET /api/v1/bootstrap/pomodoro`
  - `POST /api/v1/sync/push` *(idempotent, HLC LWW, guard append-only cho `transactions`, conflict-copy cho `notes` & `vault_items`)*
  - `GET /api/v1/sync/pull?since_seq=...`

> **Lưu ý bảo mật:**
> - `GET /api/v1/bootstrap/dashboard` luôn trả `isFinanceLocked: true` và `todaySpendVnd: 0` vì cookie khóa PIN 2 lớp thuộc riêng Next.js.
> - `/finance` và `/vault` tiếp tục dùng Next.js Server Actions để giữ nguyên khóa PIN 2 lớp và **không** cache dữ liệu nhạy cảm xuống `localStorage`.

## Đồng bộ nền 2 chiều trên Tauri Desktop

File `src/lib/rust-api/local-first-sync.ts` tự chạy chu kỳ **Push → Pull** mỗi 30 giây (và khi có mạng lại / focus tab / bấm *Đồng bộ ngay*) giữa `kayden-sqlite` và `kayden-api` qua các Tauri IPC commands (`local_pending_outbox`, `local_ack_pushed_mutations`, `local_apply_pull_deltas`, `local_list_conflicts`, `local_record_conflict`, `local_resolve_conflict`). Engine chỉ kích hoạt khi:
- Không ở chế độ Demo (`NEXT_PUBLIC_LOCAL_DEMO_MODE !== "true"`)
- Đang chạy trong app Tauri Desktop
- Đã cấu hình `NEXT_PUBLIC_RUST_API_URL`

## Kiểm thử cục bộ (Windows GNU toolchain)

```powershell
cargo +stable-x86_64-pc-windows-gnu test --manifest-path rust/Cargo.toml --offline
cargo +stable-x86_64-pc-windows-gnu check --manifest-path src-tauri/Cargo.toml --offline
```

## Migrations Supabase

1. `supabase/migrations/0011_local_first_sync_protocol.sql` *(đã chạy trên `ctyssrkgoqwpblaibjcg`)*
2. `supabase/migrations/0012_sync_protocol_phase3_modules.sql` *(bổ sung cột đồng bộ cho `notebooks`, `habits`, `habit_logs`, `wallets`, `transactions`, `vault_items` — có thể chạy trước hoặc sau deploy)*

## Deploy Render Free Singapore & Vercel

1. Vào Render → **New + → Blueprint** → chọn repo `kayden-base` (tự nhận `render.yaml`, `region: singapore`, `plan: free`).
2. Điền 2 biến môi trường bí mật:
   - `DATABASE_URL` (chuỗi Postgres từ Supabase → *Connect* → *Session/Transaction Pooler*)
   - `SUPABASE_JWT_SECRET` (Supabase → *Project Settings → API → JWT Secret*)
3. Đặt cron miễn phí (cron-job.org / UptimeRobot) ping `GET https://<ten-app>.onrender.com/health` mỗi **10 phút** để tránh sleep.
4. Trên Vercel thêm `NEXT_PUBLIC_RUST_API_URL=https://<ten-app>.onrender.com` rồi **Redeploy**. Nếu bỏ trống hoặc server Rust đang khởi động/lỗi, frontend tự fallback mượt sang Next.js Server Action sau 4.5 giây.
