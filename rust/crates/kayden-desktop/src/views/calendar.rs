use crate::app::KaydenApp;
use crate::i18n::Strings;
use crate::state::{create_event, days_in_month, delete_entity, first_weekday_monday0};
use crate::theme::{badge, card_frame, section_header, soft_frame, Palette};
use chrono::{Datelike, Local};
use egui::{CornerRadius, Stroke, Ui};
use kayden_sync_core::SyncEntityType;

pub fn show(app: &mut KaydenApp, ui: &mut Ui, p: &Palette, s: &Strings) {
    section_header(ui, p, s.nav_calendar(), s.calendar_subtitle());

    let today = Local::now().date_naive();
    let today_str = today.format("%Y-%m-%d").to_string();

    ui.columns(2, |cols| {
        // Left: Month grid
        card_frame(p).show(&mut cols[0], |ui| {
            ui.horizontal(|ui| {
                if ui.button("‹").clicked() {
                    if app.cal_month == 1 {
                        app.cal_month = 12;
                        app.cal_year -= 1;
                    } else {
                        app.cal_month -= 1;
                    }
                }
                ui.label(
                    egui::RichText::new(format!("{:02} / {}", app.cal_month, app.cal_year))
                        .size(16.0)
                        .strong()
                        .color(p.text_primary),
                );
                if ui.button("›").clicked() {
                    if app.cal_month == 12 {
                        app.cal_month = 1;
                        app.cal_year += 1;
                    } else {
                        app.cal_month += 1;
                    }
                }
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    if ui.button(s.today_btn()).clicked() {
                        app.cal_year = today.year();
                        app.cal_month = today.month();
                        app.cal_selected_date = today_str.clone();
                    }
                });
            });

            ui.add_space(6.0);

            let weekdays = if s.is_en {
                ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
            } else {
                ["T2", "T3", "T4", "T5", "T6", "T7", "CN"]
            };

            let cell_w = ((ui.available_width() - 24.0) / 7.0).max(36.0);
            ui.horizontal(|ui| {
                for wd in weekdays {
                    ui.allocate_ui(egui::vec2(cell_w, 22.0), |ui| {
                        ui.centered_and_justified(|ui| {
                            ui.label(egui::RichText::new(wd).size(11.5).strong().color(p.text_muted));
                        });
                    });
                }
            });

            let first_offset = first_weekday_monday0(app.cal_year, app.cal_month) as usize;
            let total_days = days_in_month(app.cal_year, app.cal_month) as usize;
            let total_cells = ((first_offset + total_days + 6) / 7) * 7;

            for week in 0..(total_cells / 7) {
                ui.horizontal(|ui| {
                    for dow in 0..7 {
                        let cell_idx = week * 7 + dow;
                        if cell_idx < first_offset || cell_idx >= first_offset + total_days {
                            ui.allocate_space(egui::vec2(cell_w, 46.0));
                        } else {
                            let day = (cell_idx - first_offset + 1) as u32;
                            let d_str = format!("{:04}-{:02}-{:02}", app.cal_year, app.cal_month, day);
                            let count = app.cache.events.iter().filter(|e| e.date == d_str).count();
                            let is_today = d_str == today_str;
                            let is_selected = d_str == app.cal_selected_date;

                            let fill = if is_selected {
                                p.primary_soft
                            } else {
                                p.bg_elevated
                            };
                            let stroke = if is_selected || is_today {
                                Stroke::new(1.5_f32, p.primary)
                            } else {
                                Stroke::new(1.0_f32, p.border)
                            };

                            let resp = egui::Frame::new()
                                .fill(fill)
                                .stroke(stroke)
                                .corner_radius(CornerRadius::same(8))
                                .show(ui, |ui| {
                                    ui.set_min_size(egui::vec2(cell_w - 4.0, 42.0));
                                    ui.vertical_centered(|ui| {
                                        ui.label(
                                            egui::RichText::new(day.to_string())
                                                .strong()
                                                .color(if is_today { p.primary } else { p.text_primary }),
                                        );
                                        if count > 0 {
                                            ui.label(
                                                egui::RichText::new(format!("• {count}"))
                                                    .size(10.0)
                                                    .color(p.success),
                                            );
                                        }
                                    });
                                })
                                .response;

                            if ui.interact(resp.rect, ui.id().with(&d_str), egui::Sense::click()).clicked() {
                                app.cal_selected_date = d_str;
                            }
                        }
                    }
                });
            }
        });

        // Right: Selected day events & create form
        card_frame(p).show(&mut cols[1], |ui| {
            ui.label(
                egui::RichText::new(format!("{} {}", s.events_on_day(), app.cal_selected_date))
                    .size(15.0)
                    .strong()
                    .color(p.text_primary),
            );
            ui.add_space(6.0);

            ui.add(
                egui::TextEdit::singleline(&mut app.cal_new_title)
                    .hint_text(s.event_title())
                    .desired_width(ui.available_width()),
            );
            ui.horizontal(|ui| {
                ui.add(egui::TextEdit::singleline(&mut app.cal_new_start).desired_width(64.0));
                ui.label("→");
                ui.add(egui::TextEdit::singleline(&mut app.cal_new_end).desired_width(64.0));
                if ui.button(format!("+ {}", s.add())).clicked()
                    && !app.cal_new_title.trim().is_empty()
                {
                    create_event(
                        &mut app.db,
                        &app.cal_new_title,
                        &app.cal_selected_date,
                        &app.cal_new_start,
                        &app.cal_new_end,
                        &app.cal_new_desc,
                    );
                    app.cal_new_title.clear();
                    app.cal_new_desc.clear();
                    app.refresh_cache();
                }
            });
            ui.add(
                egui::TextEdit::singleline(&mut app.cal_new_desc)
                    .hint_text(s.event_note())
                    .desired_width(ui.available_width()),
            );

            ui.separator();

            let day_events: Vec<_> = app
                .cache
                .events
                .iter()
                .filter(|e| e.date == app.cal_selected_date)
                .cloned()
                .collect();

            if day_events.is_empty() {
                ui.label(egui::RichText::new(s.no_events_yet()).color(p.text_muted));
            } else {
                for ev in day_events {
                    soft_frame(p).show(ui, |ui| {
                        ui.horizontal(|ui| {
                            badge(ui, &format!("{}-{}", ev.start_hm, ev.end_hm), p.primary);
                            ui.label(egui::RichText::new(&ev.title).strong().color(p.text_primary));
                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                if ui.small_button(s.delete()).clicked() {
                                    delete_entity(&mut app.db, SyncEntityType::CalendarEvents, &ev.id);
                                    app.refresh_cache();
                                }
                            });
                        });
                        if !ev.description.is_empty() {
                            ui.label(egui::RichText::new(&ev.description).size(12.0).color(p.text_muted));
                        }
                    });
                }
            }
        });
    });
}
