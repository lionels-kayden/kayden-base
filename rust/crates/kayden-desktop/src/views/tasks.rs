use crate::app::KaydenApp;
use crate::i18n::Strings;
use crate::state::{create_task, delete_entity, set_task_status};
use crate::theme::{badge, card_frame, section_header, soft_frame, Palette};
use egui::Ui;
use kayden_sync_core::SyncEntityType;

pub fn show(app: &mut KaydenApp, ui: &mut Ui, p: &Palette, s: &Strings) {
    section_header(ui, p, s.nav_tasks(), s.tasks_subtitle());

    // Add task form
    card_frame(p).show(ui, |ui| {
        ui.horizontal_wrapped(|ui| {
            ui.add(
                egui::TextEdit::singleline(&mut app.task_new_title)
                    .hint_text(s.task_title_placeholder())
                    .desired_width(280.0),
            );
            egui::ComboBox::from_id_salt("task_prio")
                .selected_text(match app.task_new_priority.as_str() {
                    "urgent" => s.priority_urgent(),
                    "high" => s.priority_high(),
                    "low" => s.priority_low(),
                    _ => s.priority_medium(),
                })
                .show_ui(ui, |ui| {
                    ui.selectable_value(&mut app.task_new_priority, "urgent".into(), s.priority_urgent());
                    ui.selectable_value(&mut app.task_new_priority, "high".into(), s.priority_high());
                    ui.selectable_value(&mut app.task_new_priority, "medium".into(), s.priority_medium());
                    ui.selectable_value(&mut app.task_new_priority, "low".into(), s.priority_low());
                });
            ui.add(
                egui::TextEdit::singleline(&mut app.task_new_due)
                    .hint_text(s.due_date())
                    .desired_width(120.0),
            );
            if ui.button(format!("+ {}", s.add())).clicked()
                && !app.task_new_title.trim().is_empty()
            {
                create_task(
                    &mut app.db,
                    &app.task_new_title,
                    &app.task_new_priority,
                    &app.task_new_due,
                );
                app.task_new_title.clear();
                app.refresh_cache();
            }
        });
    });

    ui.add_space(6.0);

    // Filters
    ui.horizontal_wrapped(|ui| {
        ui.add(
            egui::TextEdit::singleline(&mut app.task_search)
                .hint_text(s.search())
                .desired_width(220.0),
        );
        for (key, label) in [
            ("all", s.all()),
            ("todo", s.status_todo()),
            ("in_progress", s.status_in_progress()),
            ("done", s.status_done()),
        ] {
            let selected = app.task_filter == key;
            if ui.selectable_label(selected, label).clicked() {
                app.task_filter = key.to_string();
            }
        }
    });

    ui.add_space(6.0);

    let search = app.task_search.trim().to_lowercase();
    let filter = app.task_filter.clone();
    let rows: Vec<_> = app
        .cache
        .tasks
        .iter()
        .filter(|t| {
            let match_status = filter == "all" || t.status == filter;
            let match_search = search.is_empty() || t.title.to_lowercase().contains(&search);
            match_status && match_search
        })
        .cloned()
        .collect();

    egui::ScrollArea::vertical().show(ui, |ui| {
        if rows.is_empty() {
            card_frame(p).show(ui, |ui| {
                ui.label(egui::RichText::new(s.no_tasks_yet()).color(p.text_muted));
            });
            return;
        }
        for task in rows {
            soft_frame(p).show(ui, |ui| {
                ui.horizontal(|ui| {
                    let mut is_done = task.status == "done";
                    if ui.checkbox(&mut is_done, "").changed() {
                        set_task_status(&mut app.db, &task.id, if is_done { "done" } else { "todo" });
                        app.refresh_cache();
                    }

                    let mut text = egui::RichText::new(&task.title).size(14.0);
                    if is_done {
                        text = text.strikethrough().color(p.text_muted);
                    } else {
                        text = text.color(p.text_primary);
                    }
                    ui.label(text);

                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        if ui.small_button(s.delete()).clicked() {
                            delete_entity(&mut app.db, SyncEntityType::Tasks, &task.id);
                            app.refresh_cache();
                        }
                        let mut next_status = task.status.clone();
                        egui::ComboBox::from_id_salt(format!("ts_{}", task.id))
                            .width(96.0)
                            .selected_text(match task.status.as_str() {
                                "in_progress" => s.status_in_progress(),
                                "done" => s.status_done(),
                                _ => s.status_todo(),
                            })
                            .show_ui(ui, |ui| {
                                ui.selectable_value(&mut next_status, "todo".into(), s.status_todo());
                                ui.selectable_value(
                                    &mut next_status,
                                    "in_progress".into(),
                                    s.status_in_progress(),
                                );
                                ui.selectable_value(&mut next_status, "done".into(), s.status_done());
                            });
                        if next_status != task.status {
                            set_task_status(&mut app.db, &task.id, &next_status);
                            app.refresh_cache();
                        }
                        let color = match task.priority.as_str() {
                            "urgent" => p.danger,
                            "high" => p.warning,
                            "low" => p.text_muted,
                            _ => p.primary,
                        };
                        badge(ui, &task.priority.to_uppercase(), color);
                        if !task.due_date.is_empty() {
                            ui.label(egui::RichText::new(&task.due_date).size(11.5).color(p.text_muted));
                        }
                    });
                });
            });
        }
    });
}
