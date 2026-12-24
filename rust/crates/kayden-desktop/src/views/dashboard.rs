use crate::app::KaydenApp;
use crate::i18n::Strings;
use crate::state::{create_task, set_task_status, NavTab};
use crate::theme::{badge, card_frame, section_header, soft_frame, stat_card, Palette};
use chrono::Local;
use egui::Ui;

pub fn show(app: &mut KaydenApp, ui: &mut Ui, p: &Palette, s: &Strings) {
    let today_str = Local::now().format("%Y-%m-%d").to_string();

    egui::ScrollArea::vertical().show(ui, |ui| {
        section_header(ui, p, s.nav_dashboard(), s.dashboard_subtitle());

        let open_tasks = app.cache.tasks.iter().filter(|t| t.status != "done").count();
        let done_tasks = app.cache.tasks.iter().filter(|t| t.status == "done").count();
        let focus_mins = app.pomodoro.today_focus_secs / 60;
        let habits_total = app.cache.habits.len();
        let habits_done = app
            .cache
            .habits
            .iter()
            .filter(|h| {
                app.cache
                    .habit_done_keys
                    .contains(&format!("{}|{today_str}", h.id))
            })
            .count();

        ui.horizontal_wrapped(|ui| {
            stat_card(ui, p, s.kpi_open_tasks(), &open_tasks.to_string(), p.primary);
            stat_card(ui, p, s.kpi_done_tasks(), &done_tasks.to_string(), p.success);
            stat_card(
                ui,
                p,
                s.kpi_focus_today(),
                &format!("{focus_mins}m"),
                p.accent_purple,
            );
            stat_card(
                ui,
                p,
                s.kpi_habits_today(),
                &format!("{habits_done}/{habits_total}"),
                p.warning,
            );
            stat_card(
                ui,
                p,
                s.kpi_kanban_cards(),
                &app.cache.cards.len().to_string(),
                p.text_primary,
            );
        });

        ui.add_space(10.0);

        // Quick task capture bar
        card_frame(p).show(ui, |ui| {
            ui.horizontal(|ui| {
                let edit = egui::TextEdit::singleline(&mut app.quick_dash_task)
                    .hint_text(s.quick_task_placeholder())
                    .desired_width((ui.available_width() - 96.0).max(160.0));
                let resp = ui.add(edit);
                let enter = resp.lost_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter));
                if (ui.button(format!("+ {}", s.add())).clicked() || enter)
                    && !app.quick_dash_task.trim().is_empty()
                {
                    let title = app.quick_dash_task.clone();
                    create_task(&mut app.db, &title, "medium", &today_str);
                    app.quick_dash_task.clear();
                    app.refresh_cache();
                }
            });
        });

        ui.add_space(10.0);

        ui.columns(2, |cols| {
            // Left: Priority tasks
            card_frame(p).show(&mut cols[0], |ui| {
                ui.horizontal(|ui| {
                    ui.label(
                        egui::RichText::new(s.today_tasks())
                            .size(15.0)
                            .strong()
                            .color(p.text_primary),
                    );
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        if ui.small_button(s.nav_tasks()).clicked() {
                            app.switch_tab(NavTab::Tasks);
                        }
                    });
                });
                ui.add_space(6.0);

                let pending: Vec<_> = app
                    .cache
                    .tasks
                    .iter()
                    .filter(|t| t.status != "done")
                    .take(8)
                    .cloned()
                    .collect();

                if pending.is_empty() {
                    ui.label(egui::RichText::new(s.no_tasks_yet()).color(p.text_muted));
                } else {
                    for task in pending {
                        soft_frame(p).show(ui, |ui| {
                            ui.horizontal(|ui| {
                                let mut checked = false;
                                if ui.checkbox(&mut checked, "").changed() && checked {
                                    set_task_status(&mut app.db, &task.id, "done");
                                    app.refresh_cache();
                                }
                                ui.label(egui::RichText::new(&task.title).color(p.text_primary));
                                ui.with_layout(
                                    egui::Layout::right_to_left(egui::Align::Center),
                                    |ui| {
                                        let color = match task.priority.as_str() {
                                            "urgent" => p.danger,
                                            "high" => p.warning,
                                            "low" => p.text_muted,
                                            _ => p.primary,
                                        };
                                        badge(ui, &task.priority.to_uppercase(), color);
                                    },
                                );
                            });
                        });
                    }
                }
            });

            // Right: Upcoming events + mini Focus card
            cols[1].vertical(|ui| {
                card_frame(p).show(ui, |ui| {
                    ui.horizontal(|ui| {
                        ui.label(
                            egui::RichText::new(s.upcoming_events())
                                .size(15.0)
                                .strong()
                                .color(p.text_primary),
                        );
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            if ui.small_button(s.nav_calendar()).clicked() {
                                app.switch_tab(NavTab::Calendar);
                            }
                        });
                    });
                    ui.add_space(6.0);

                    let events: Vec<_> = app
                        .cache
                        .events
                        .iter()
                        .filter(|e| e.date >= today_str)
                        .take(5)
                        .cloned()
                        .collect();

                    if events.is_empty() {
                        ui.label(egui::RichText::new(s.no_events_yet()).color(p.text_muted));
                    } else {
                        for ev in events {
                            soft_frame(p).show(ui, |ui| {
                                ui.horizontal(|ui| {
                                    badge(ui, &ev.date, p.primary);
                                    ui.label(
                                        egui::RichText::new(format!(
                                            "{} — {}",
                                            ev.start_hm, ev.title
                                        ))
                                        .color(p.text_primary),
                                    );
                                });
                            });
                        }
                    }
                });

                ui.add_space(10.0);

                card_frame(p).show(ui, |ui| {
                    ui.horizontal(|ui| {
                        ui.label(
                            egui::RichText::new(s.nav_pomodoro())
                                .size(15.0)
                                .strong()
                                .color(p.text_primary),
                        );
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            if ui.small_button("→").clicked() {
                                app.switch_tab(NavTab::Pomodoro);
                            }
                        });
                    });
                    ui.add_space(4.0);
                    ui.horizontal(|ui| {
                        ui.label(
                            egui::RichText::new(app.pomodoro.formatted_clock())
                                .size(30.0)
                                .strong()
                                .color(p.accent_purple),
                        );
                        ui.add_space(12.0);
                        let lbl = if app.pomodoro.running {
                            s.pause()
                        } else {
                            s.start()
                        };
                        if ui.button(lbl).clicked() {
                            app.pomodoro.running = !app.pomodoro.running;
                        }
                        if ui.button(s.reset()).clicked() {
                            app.pomodoro.reset();
                        }
                    });
                });
            });
        });
    });
}
