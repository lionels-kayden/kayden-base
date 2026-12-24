use crate::app::KaydenApp;
use crate::i18n::Strings;
use crate::state::{compute_habit_streak, create_habit, delete_entity, toggle_habit_day};
use crate::theme::{badge, card_frame, section_header, soft_frame, Palette};
use chrono::{Duration, Local};
use egui::Ui;
use kayden_sync_core::SyncEntityType;

pub fn show(app: &mut KaydenApp, ui: &mut Ui, p: &Palette, s: &Strings) {
    section_header(ui, p, s.nav_habits(), s.habits_subtitle());

    card_frame(p).show(ui, |ui| {
        ui.horizontal(|ui| {
            ui.add(
                egui::TextEdit::singleline(&mut app.habit_new_name)
                    .hint_text(s.new_habit_placeholder())
                    .desired_width(280.0),
            );
            if ui.button(format!("+ {}", s.add())).clicked()
                && !app.habit_new_name.trim().is_empty()
            {
                create_habit(&mut app.db, &app.habit_new_name);
                app.habit_new_name.clear();
                app.refresh_cache();
            }
        });
    });

    ui.add_space(8.0);

    let today = Local::now().date_naive();
    let days: Vec<_> = (0..7).rev().map(|offset| today - Duration::days(offset)).collect();

    egui::ScrollArea::vertical().show(ui, |ui| {
        if app.cache.habits.is_empty() {
            card_frame(p).show(ui, |ui| {
                ui.label(egui::RichText::new("—").color(p.text_muted));
            });
            return;
        }

        // Day headers
        ui.horizontal(|ui| {
            ui.add_sized([220.0, 20.0], egui::Label::new(""));
            for d in &days {
                let lbl = d.format("%d/%m").to_string();
                ui.add_sized(
                    [48.0, 20.0],
                    egui::Label::new(egui::RichText::new(lbl).size(11.0).color(p.text_muted)),
                );
            }
        });

        let habits = app.cache.habits.clone();
        for habit in habits {
            let streak = compute_habit_streak(&habit.id, &app.cache.habit_done_keys, today);
            soft_frame(p).show(ui, |ui| {
                ui.horizontal(|ui| {
                    ui.add_sized(
                        [210.0, 24.0],
                        egui::Label::new(
                            egui::RichText::new(&habit.name)
                                .strong()
                                .color(p.text_primary),
                        ),
                    );
                    for d in &days {
                        let d_str = d.format("%Y-%m-%d").to_string();
                        let key = format!("{}|{d_str}", habit.id);
                        let mut done = app.cache.habit_done_keys.contains(&key);
                        ui.add_sized([48.0, 24.0], |ui: &mut Ui| {
                            let resp = ui.checkbox(&mut done, "");
                            if resp.changed() {
                                toggle_habit_day(&mut app.db, &habit.id, &d_str, !done);
                                app.refresh_cache();
                            }
                            resp
                        });
                    }
                    badge(
                        ui,
                        &format!("{}: {streak} {}", s.streak_label(), s.days_unit()),
                        if streak > 0 { p.success } else { p.text_muted },
                    );
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        if ui.small_button(s.delete()).clicked() {
                            delete_entity(&mut app.db, SyncEntityType::Habits, &habit.id);
                            app.refresh_cache();
                        }
                    });
                });
            });
        }
    });
}
