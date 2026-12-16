# Hướng dẫn Triển khai Miễn phí (HTTPS PWA Mobile + App Windows `.exe`)

Tài liệu này hướng dẫn từng bước để vận hành **Personal & Workspace OS** theo mô hình hybrid miễn phí cho cá nhân hoặc nhóm nhỏ:
1. **Supabase + Vercel (Free Tier)** → chạy Web & **cài App PWA trên Android / iPhone** (lách luật App Store / CH Play, không tốn \$99/\$25).
2. **Tauri v2 Windows Wrapper** → đóng gói file cài **`Workspace OS_0.1.0_x64-setup.exe`** nhỏ gọn cho Windows (có System Tray & phím tắt toàn cục `Ctrl+Shift+Space`).

---

## Phần 1: Thiết lập Supabase (Database, Auth & Realtime Free Tier)

1. Tạo project miễn phí tại [supabase.com](https://supabase.com) (chọn region gần Việt Nam như `ap-southeast-1` Singapore).
2. Mở **SQL Editor** và chạy lần lượt toàn bộ **11 file migration** theo đúng thứ tự trong thư mục `supabase/migrations/`:
   - `0000_init_core_extensions.sql`
   - `0001_auth_security_and_settings.sql`
   - `0002_4gaboards_schema_and_rls.sql`
   - `0003_calendar_tasks_and_timeblocking.sql`
   - `0004_pomodoro_deep_work_studio.sql`
   - `0005_finance_wallets_splits_and_subscriptions.sql`
   - `0006_habits_crm_and_encrypted_vault.sql`
   - `0007_second_brain_notes_and_pgvector_rag.sql`
   - `0008_integrations_drive_briefings_and_automations.sql`
   - `0009_savings_goals_and_enhancements.sql`
   - `0010_security_hardening_multitenant.sql` *(quan trọng — khóa chặt RLS đa người dùng, chống brute-force PIN, Passkey & Vault).*
3. Lấy 3 thông số tại **Project Settings → API**:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
4. Vào **Authentication → URL Configuration**:
   - `Site URL`: `https://<domain-vercel-cua-ban>`
   - `Redirect URLs`: thêm `https://<domain-vercel-cua-ban>/api/auth/callback`, `https://<domain-vercel-cua-ban>/reset-password` (và `http://localhost:3000/api/auth/callback` nếu test local).

---

## Phần 2: Deploy lên Vercel Free Tier (Có sẵn HTTPS cho Mobile PWA)

1. Đẩy source code lên GitHub (nhờ `.gitignore`, `.env.local`, `src-tauri/target` và `public/sw.js` sinh tự động sẽ không làm bẩn repo).
2. Vào [vercel.com](https://vercel.com) → **Add New Project** → chọn repo.
3. Tạo các khóa bảo mật ngẫu nhiên (chạy trên máy):
   ```powershell
   node -e "console.log('ENCRYPTION_MASTER_KEY=' + require('crypto').randomBytes(32).toString('hex'))"
   node -e "console.log('CRON_SECRET=' + require('crypto').randomBytes(32).toString('hex'))"
   node -e "console.log('TELEGRAM_WEBHOOK_SECRET=' + require('crypto').randomBytes(24).toString('hex'))"
   ```
4. Khai báo **Environment Variables** trên Vercel theo mẫu [.env.example](../.env.example):
   > [!IMPORTANT]
   > **KHÔNG copy biến `NODE_ENV="development"` lên Vercel** (Vercel tự động đặt `NODE_ENV=production` — nếu ghi đè thành `development` sẽ tắt HSTS, Service Worker PWA và kiểm tra demo production).
   - Bắt buộc: `NEXT_PUBLIC_APP_URL` (`https://ten-app.vercel.app`), `NEXT_PUBLIC_LOCAL_DEMO_MODE=false`, 3 biến Supabase, `ENCRYPTION_MASTER_KEY`, `CRON_SECRET`.
   - Kiểm soát đăng nhập/đăng ký: `NEXT_PUBLIC_ENABLE_GOOGLE_OAUTH` (`"false"` để ẩn nút Google nếu chưa cấu hình Google Cloud OAuth, `"true"` để bật), `NEXT_PUBLIC_ALLOW_SIGNUP` (`"false"` để ẩn tab Đăng ký & khóa `/register` khi chỉ dùng cá nhân 1 mình).
   - Tùy chọn: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `GOOGLE_GENERATIVE_AI_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `RESEND_API_KEY`, `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `EXCHANGE_RATE_API_KEY`.
5. Bấm **Deploy**. File `vercel.json` đã cấu hình sẵn Cron buổi sáng (`/api/cron?type=morning_briefing`) tương thích Hobby Free Tier (Vercel Hobby cho phép tối đa 2 cron, có thể thêm 1 cron `weekly_review` nếu cần) và header chống cache cũ cho `/sw.js`.
6. Kiểm tra sức khỏe server sau khi deploy:
   Mở `https://<ten-app>.vercel.app/api/health` — kết quả chuẩn:
   ```json
   {
     "ok": true,
     "service": "personal-workspace-os",
     "version": "0.1.0",
     "mode": "production",
     "timestamp": "..."
   }
   ```

---

## Phần 3: Cài App trên Điện thoại (PWA qua HTTPS)

- **Android (Chrome / Edge)**: mở `https://<ten-app>.vercel.app` → bấm **Cài App** trong thanh địa chỉ hoặc menu `Thêm` bên dưới app.
- **iPhone / iPad (Safari)**: mở `https://<ten-app>.vercel.app` bằng **Safari** → nút **Chia sẻ (Share)** → **Thêm vào Màn hình chính (Add to Home Screen)**.
- Mỗi thành viên tự đăng nhập tài khoản riêng, dữ liệu tách biệt hoàn toàn qua Supabase RLS & AES-256-GCM AAD.

---

## Phần 4: Đóng gói File cài Windows `.exe` (Tauri v2)

### Bước 1: Kiểm tra môi trường trên máy Windows
```powershell
npm run desktop:check
```

### Bước 2: Cài công cụ build (nếu máy chưa có Rust & MSVC C++ Build Tools)
Mở PowerShell (hoặc Terminal) và chạy:
```powershell
winget install Rustlang.Rustup
winget install Microsoft.VisualStudio.2022.BuildTools --override "--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
```
Đóng mở lại terminal, rồi cài Tauri CLI v2:
```powershell
cargo install tauri-cli --version "^2"
```

### Bước 3: Xuất file cài `.exe`
- **Cách 1 (Khuyên dùng — người dùng nhập URL server khi mở lần đầu hoặc lưu cho cả nhóm):**
  ```powershell
  npm run desktop:build
  ```
- **Cách 2 (Gắn cứng sẵn link Vercel cho đội nhóm tải `.exe` về chạy thẳng):**
  ```powershell
  powershell -ExecutionPolicy Bypass -File scripts/build-windows-exe.ps1 -AppUrl "https://ten-app.vercel.app"
  ```

File cài đặt Windows sẽ xuất hiện tại:
- `src-tauri/target/release/bundle/nsis/Workspace OS_0.1.0_x64-setup.exe`

> **Lưu ý vận hành trên App Windows `.exe`:**
> - **Close-to-Tray**: Bấm nút `X` thu app xuống khay hệ thống (Tray) để Pomodoro vẫn chạy nền.
> - **Phím tắt toàn cục `Ctrl+Shift+Space`**: Bật cửa sổ và mở ngay hộp thoại **Quick Capture** bất kể bạn đang ở app nào.
> - **Đổi Server từ Tray**: Chuột phải icon ở khay hệ thống → **Đổi địa chỉ Server...** để trỏ sang môi trường mới.
> - **Đăng nhập & Passkey trên `.exe` / Local**: Khuyến nghị dùng **Email/Mật khẩu** (hoạt động 100% trong WebView2, vì Google OAuth đôi khi chặn WebView nhúng trên một số chính sách bảo mật của Google). Nếu test cục bộ với Passkey/WebAuthn, hãy dùng `http://localhost:3000` (không dùng `127.0.0.1`).
