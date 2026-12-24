use egui::{
    Color32, Context, CornerRadius, FontData, FontDefinitions, FontFamily, Frame, Margin, Stroke,
    Visuals,
};
use serde::{Deserialize, Serialize};
use std::sync::Arc;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum ThemeMode {
    #[default]
    Dark,
    Light,
}

impl ThemeMode {
    pub fn toggle(self) -> Self {
        match self {
            Self::Dark => Self::Light,
            Self::Light => Self::Dark,
        }
    }
}

#[derive(Debug, Clone, Copy)]
pub struct Palette {
    pub bg_canvas: Color32,
    pub bg_sidebar: Color32,
    pub bg_card: Color32,
    pub bg_elevated: Color32,
    pub border: Color32,
    pub text_primary: Color32,
    pub text_muted: Color32,
    pub primary: Color32,
    pub primary_soft: Color32,
    pub success: Color32,
    pub warning: Color32,
    pub danger: Color32,
    pub accent_purple: Color32,
    pub is_dark: bool,
}

impl Palette {
    pub fn for_mode(mode: ThemeMode) -> Self {
        match mode {
            ThemeMode::Dark => Self {
                bg_canvas: Color32::from_rgb(11, 17, 32),      // #0B1120
                bg_sidebar: Color32::from_rgb(15, 23, 42),     // #0F172A
                bg_card: Color32::from_rgb(20, 29, 49),        // #141D31
                bg_elevated: Color32::from_rgb(30, 41, 59),    // #1E293B
                border: Color32::from_rgb(41, 55, 78),         // #29374E
                text_primary: Color32::from_rgb(241, 245, 249),// #F1F5F9
                text_muted: Color32::from_rgb(148, 163, 184),  // #94A3B8
                primary: Color32::from_rgb(37, 99, 235),       // #2563EB
                primary_soft: Color32::from_rgba_unmultiplied(37, 99, 235, 42),
                success: Color32::from_rgb(16, 185, 129),      // #10B981
                warning: Color32::from_rgb(245, 158, 11),      // #F59E0B
                danger: Color32::from_rgb(239, 68, 68),        // #EF4444
                accent_purple: Color32::from_rgb(139, 92, 246),// #8B5CF6
                is_dark: true,
            },
            ThemeMode::Light => Self {
                bg_canvas: Color32::from_rgb(248, 250, 252),   // #F8FAFC
                bg_sidebar: Color32::from_rgb(255, 255, 255),  // #FFFFFF
                bg_card: Color32::from_rgb(255, 255, 255),     // #FFFFFF
                bg_elevated: Color32::from_rgb(241, 245, 249), // #F1F5F9
                border: Color32::from_rgb(226, 232, 240),      // #E2E8F0
                text_primary: Color32::from_rgb(15, 23, 42),   // #0F172A
                text_muted: Color32::from_rgb(100, 116, 139),  // #64748B
                primary: Color32::from_rgb(37, 99, 235),       // #2563EB
                primary_soft: Color32::from_rgba_unmultiplied(37, 99, 235, 28),
                success: Color32::from_rgb(5, 150, 105),       // #059669
                warning: Color32::from_rgb(217, 119, 6),       // #D97706
                danger: Color32::from_rgb(220, 38, 38),        // #DC2626
                accent_purple: Color32::from_rgb(124, 58, 237),// #7C3AED
                is_dark: false,
            },
        }
    }
}

pub fn setup_vietnamese_fonts(ctx: &Context) {
    let mut fonts = FontDefinitions::default();
    let candidates = [
        r"C:\Windows\Fonts\segoeui.ttf",
        r"C:\Windows\Fonts\arial.ttf",
        r"C:\Windows\Fonts\tahoma.ttf",
    ];

    for path in candidates {
        if let Ok(bytes) = std::fs::read(path) {
            fonts.font_data.insert(
                "win_ui".to_owned(),
                Arc::new(FontData::from_owned(bytes)),
            );
            fonts
                .families
                .entry(FontFamily::Proportional)
                .or_default()
                .insert(0, "win_ui".to_owned());
            fonts
                .families
                .entry(FontFamily::Monospace)
                .or_default()
                .push("win_ui".to_owned());
            break;
        }
    }

    ctx.set_fonts(fonts);
}

pub fn apply_theme(ctx: &Context, mode: ThemeMode) -> Palette {
    let p = Palette::for_mode(mode);
    let mut visuals = if p.is_dark {
        Visuals::dark()
    } else {
        Visuals::light()
    };

    visuals.panel_fill = p.bg_canvas;
    visuals.window_fill = p.bg_card;
    visuals.extreme_bg_color = p.bg_elevated;
    visuals.faint_bg_color = p.bg_elevated;
    visuals.override_text_color = Some(p.text_primary);

    visuals.window_corner_radius = CornerRadius::same(12);
    visuals.menu_corner_radius = CornerRadius::same(8);
    visuals.window_stroke = Stroke::new(1.0_f32, p.border);

    visuals.widgets.noninteractive.bg_fill = p.bg_card;
    visuals.widgets.noninteractive.bg_stroke = Stroke::new(1.0_f32, p.border);
    visuals.widgets.noninteractive.fg_stroke = Stroke::new(1.0_f32, p.text_primary);
    visuals.widgets.noninteractive.corner_radius = CornerRadius::same(8);

    visuals.widgets.inactive.bg_fill = p.bg_elevated;
    visuals.widgets.inactive.weak_bg_fill = p.bg_elevated;
    visuals.widgets.inactive.bg_stroke = Stroke::new(1.0_f32, p.border);
    visuals.widgets.inactive.fg_stroke = Stroke::new(1.0_f32, p.text_primary);
    visuals.widgets.inactive.corner_radius = CornerRadius::same(8);

    visuals.widgets.hovered.bg_fill = p.primary_soft;
    visuals.widgets.hovered.weak_bg_fill = p.primary_soft;
    visuals.widgets.hovered.bg_stroke = Stroke::new(1.0_f32, p.primary);
    visuals.widgets.hovered.fg_stroke = Stroke::new(1.0_f32, p.text_primary);
    visuals.widgets.hovered.corner_radius = CornerRadius::same(8);

    visuals.widgets.active.bg_fill = p.primary;
    visuals.widgets.active.weak_bg_fill = p.primary;
    visuals.widgets.active.bg_stroke = Stroke::new(1.0_f32, p.primary);
    visuals.widgets.active.fg_stroke = Stroke::new(1.5_f32, Color32::WHITE);
    visuals.widgets.active.corner_radius = CornerRadius::same(8);

    visuals.selection.bg_fill = p.primary_soft;
    visuals.selection.stroke = Stroke::new(1.0_f32, p.primary);

    ctx.set_visuals(visuals);

    let mut style = (*ctx.style()).clone();
    style.spacing.item_spacing = egui::vec2(8.0, 8.0);
    style.spacing.button_padding = egui::vec2(10.0, 6.0);
    style.spacing.window_margin = Margin::same(14);
    ctx.set_style(style);

    p
}

pub fn card_frame(p: &Palette) -> Frame {
    Frame::new()
        .fill(p.bg_card)
        .stroke(Stroke::new(1.0_f32, p.border))
        .corner_radius(CornerRadius::same(12))
        .inner_margin(Margin::same(14))
}

pub fn soft_frame(p: &Palette) -> Frame {
    Frame::new()
        .fill(p.bg_elevated)
        .stroke(Stroke::new(1.0_f32, p.border))
        .corner_radius(CornerRadius::same(10))
        .inner_margin(Margin::same(10))
}

pub fn badge(ui: &mut egui::Ui, text: &str, color: Color32) {
    let bg = Color32::from_rgba_unmultiplied(color.r(), color.g(), color.b(), 34);
    Frame::new()
        .fill(bg)
        .stroke(Stroke::new(1.0_f32, Color32::from_rgba_unmultiplied(color.r(), color.g(), color.b(), 90)))
        .corner_radius(CornerRadius::same(6))
        .inner_margin(Margin::symmetric(7, 2))
        .show(ui, |ui| {
            ui.label(egui::RichText::new(text).size(11.0).strong().color(color));
        });
}

pub fn section_header(ui: &mut egui::Ui, p: &Palette, title: &str, subtitle: &str) {
    ui.vertical(|ui| {
        ui.label(
            egui::RichText::new(title)
                .size(22.0)
                .strong()
                .color(p.text_primary),
        );
        if !subtitle.is_empty() {
            ui.label(
                egui::RichText::new(subtitle)
                    .size(12.5)
                    .color(p.text_muted),
            );
        }
    });
    ui.add_space(6.0);
}

pub fn stat_card(ui: &mut egui::Ui, p: &Palette, label: &str, value: &str, accent: Color32) {
    card_frame(p).show(ui, |ui| {
        ui.set_min_width(140.0);
        ui.label(egui::RichText::new(label).size(12.0).color(p.text_muted));
        ui.add_space(4.0);
        ui.label(egui::RichText::new(value).size(22.0).strong().color(accent));
    });
}
