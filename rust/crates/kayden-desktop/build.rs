fn main() {
    #[cfg(target_os = "windows")]
    {
        let mut res = winresource::WindowsResource::new();
        res.set("ProductName", "Kayden Base");
        res.set(
            "FileDescription",
            "Kayden Base — Pure Rust Native Desktop Workspace",
        );
        res.set("CompanyName", "Jev Kayden");
        res.set("LegalCopyright", "Copyright © 2026 Jev Kayden");

        let icon_path = std::path::Path::new("../../../src-tauri/icons/icon.ico");
        if icon_path.exists() {
            res.set_icon(icon_path.to_str().unwrap_or("../../../src-tauri/icons/icon.ico"));
        }

        if let Err(err) = res.compile() {
            println!("cargo:warning=winresource skipped: {err}");
        }
    }
}
