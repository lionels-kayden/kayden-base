# Kayden Base — Rust Local-First Workspace

Cargo workspace cho kiến trúc **Local-First + Fast Bootstrap** của **Kayden Base** (`by Jev Kayden`).

## Cấu trúc Crates

- `crates/kayden-sync-core`: Engine đồng bộ thuần Rust (dùng chung cho Web API & Desktop Tauri):
  - **HLC** (`{physical_ms:013}-{logical:04}-{node_id}`, giới hạn trôi đồng hồ 5 phút)
  - **Field-Level LWW** + ưu tiên Tombstone khi xóa
  - **Fractional Indexing** (base-62) cho kéo-thả Kanban
  - **Version Check + Conflict Copy** cho Notes
  - Helper cộng sổ **Append-only Ledger** cho Finance
- `crates/kayden-sqlite`: Lưu trữ cục bộ SQLite (WAL mode) cho app Tauri Desktop (`sync_meta`, `local_entities`, `local_field_clocks`, `sync_outbox`, `local_conflicts`).
- `crates/kayden-api`: Backend **Axum 0.8 + SQLx 0.8** xác thực JWT Supabase cục bộ (HS256), cung cấp:
  - `GET /health`
  - `GET /api/v1/bootstrap/dashboard`
  - `GET /api/v1/bootstrap/tasks`
  - `GET /api/v1/bootstrap/boards?project_id=...&board_id=...`
  - `GET /api/v1/bootstrap/calendar?start=...&end=...`
  - `POST /api/v1/sync/push`
  - `GET /api/v1/sync/pull?since_seq=...`

> **Lưu ý bảo mật:** `GET /api/v1/bootstrap/dashboard` luôn trả `isFinanceLocked: true` và `todaySpendVnd: 0` vì cookie khóa PIN 2 lớp thuộc riêng Next.js.

## Kiểm thử cục bộ (Windows GNU toolchain)

```powershell
cargo +stable-x86_64-pc-windows-gnu test --manifest-path rust/Cargo.toml --offline
cargo +stable-x86_64-pc-windows-gnu check --manifest-path src-tauri/Cargo.toml --offline
```

## 3 bước triển khai Cloud (Render Free Singapore)

1. **Chạy Migration trên Supabase SQL Editor:**
   Copy và chạy nội dung file `supabase/migrations/0011_local_first_sync_protocol.sql`.
2. **Deploy Blueprint lên Render & chống ngủ đông:**
   - Vào Render → **New + → Blueprint** → chọn repo `kayden-base` (tự nhận `render.yaml`, `region: singapore`, `plan: free`).
   - Điền 2 biến môi trường bí mật:
     - `DATABASE_URL` (chuỗi Postgres từ Supabase → *Connect* → *Transaction/Session Pooler*)
     - `SUPABASE_JWT_SECRET` (Supabase → *Project Settings → API → JWT Secret*)
   - Đặt cron miễn phí (cron-job.org / UptimeRobot) ping `GET https://<ten-app>.onrender.com/health` mỗi **10 phút** để server không bị sleep.
3. **Bật định tuyến Rust API trên Vercel:**
   - Thêm biến `NEXT_PUBLIC_RUST_API_URL=https://<ten-app>.onrender.com` trên Vercel → **Redeploy**.
   - Nếu biến để trống hoặc server Rust đang khởi động/lỗi, frontend sẽ tự fallback mượt sang Next.js Server Action sau 4.5 giây.
