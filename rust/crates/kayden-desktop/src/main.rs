#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod app;
mod audio;
mod i18n;
mod state;
mod storage;
mod sync_client;
mod theme;
mod views;

use std::sync::Arc;

fn load_window_icon() -> Option<Arc<egui::IconData>> {
    let bytes = include_bytes!("../../../../src-tauri/icons/128x128.png");
    let img = image::load_from_memory(bytes).ok()?.into_rgba8();
    let (width, height) = img.dimensions();
    Some(Arc::new(egui::IconData {
        rgba: img.into_raw(),
        width,
        height,
    }))
}

fn main() -> eframe::Result<()> {
    let mut viewport = egui::ViewportBuilder::default()
        .with_title("Kayden Base")
        .with_inner_size([1280.0, 800.0])
        .with_min_inner_size([920.0, 620.0]);

    if let Some(icon) = load_window_icon() {
        viewport = viewport.with_icon(icon);
    }

    let options = eframe::NativeOptions {
        viewport,
        ..Default::default()
    };

    eframe::run_native(
        "Kayden Base",
        options,
        Box::new(|cc| Ok(Box::new(app::KaydenApp::new(cc)))),
    )
}
