# Kayden Base — Bộ cài đa nền tảng (Windows `.exe`, Android `.apk`, iOS TestFlight)

## 1. Build 1-click trên GitHub Actions (Windows `.exe` + Android `.apk`)

1. Mở repo trên GitHub → tab **Actions** → chọn workflow **Release Multi-Platform Apps**.
2. Bấm **Run workflow** → giữ mặc định (`build_windows: true`, `build_android: true`, `release_tag: v0.1.0`) → bấm **Run workflow**.
3. Đợi ~8–12 phút build xong, GitHub tự tạo bản Release mới với 2 file cố định:
   - `Kayden-Base-Windows-Setup.exe` *(NSIS tự tạo shortcut **Kayden Base** ngoài Desktop & Start Menu, tích hợp SQLite ngoại tuyến)*
   - `Kayden-Base-Android.apk` *(cài trực tiếp lên điện thoại Android)*
4. Ngay sau khi Release xong, nút **Tải ứng dụng** trên web `https://kayden-base.vercel.app` (Sidebar / Menu Thêm trên mobile / Settings) sẽ tự tải thẳng 2 file mới nhất mà **không cần sửa code hay redeploy Vercel**.

> Mẹo: mỗi lần muốn phát hành bản mới, chỉ cần push tag `v0.1.1`, `v0.2.0`… là GitHub Actions tự build và cập nhật link tải.

## 2. Ký APK Release cho Android (tùy chọn)

Mặc định nếu chưa thêm secret, workflow build APK debug-signed để cài ngay lên máy cá nhân. Nếu muốn ký release chuẩn Google Play, thêm 4 secrets trong **GitHub → Settings → Secrets and variables → Actions**:
- `ANDROID_KEYSTORE_BASE64`
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_ALIAS`
- `ANDROID_KEY_PASSWORD`

## 3. Kích hoạt iOS TestFlight (khi có Apple Developer \$99/năm)

Project iOS (`mobile/ios/`) và pipeline TestFlight trong `.github/workflows/release-apps.yml` đã sẵn sàng. Khi có tài khoản Apple Developer Program:

1. Tạo App ID `com.jevkayden.kaydenbase` trên Apple Developer & tạo app mới trên App Store Connect.
2. Tạo Distribution Certificate (`.p12`), App Store Provisioning Profile (`.mobileprovision`), và App Store Connect API Key (`.p8`).
3. Thêm 7 secrets vào **GitHub → Settings → Secrets and variables → Actions**:
   - `APPLE_TEAM_ID`
   - `APPLE_CERT_P12_BASE64`
   - `APPLE_CERT_PASSWORD`
   - `APPLE_PROVISIONING_PROFILE_BASE64`
   - `APP_STORE_CONNECT_API_KEY_ID`
   - `APP_STORE_CONNECT_ISSUER_ID`
   - `APP_STORE_CONNECT_API_KEY_P8_BASE64`
4. Chạy lại workflow **Release Multi-Platform Apps** với `build_ios_testflight: true` → file `.ipa` tự động đẩy lên **TestFlight**.
5. Lấy link mời TestFlight (`https://testflight.apple.com/join/...`) rồi thêm vào Vercel Environment Variables:
   - `NEXT_PUBLIC_IOS_TESTFLIGHT_URL` (Type: **Config**) → **Redeploy**.
   - Nút iOS trong hộp thoại **Tải ứng dụng** sẽ tự chuyển thành nút **Mở TestFlight để cài đặt**.

*(Khi chưa có Apple Developer, iPhone/iPad vẫn dùng đầy đủ app qua Safari: **Chia sẻ → Thêm vào Màn hình chính**.)*
