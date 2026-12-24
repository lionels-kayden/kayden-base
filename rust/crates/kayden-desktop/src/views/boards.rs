use crate::app::KaydenApp;
use crate::i18n::Strings;
use crate::state::{create_card, create_project, delete_entity, move_card_column};
use crate::theme::{badge, card_frame, section_header, soft_frame, Palette};
use egui::Ui;
use kayden_sync_core::SyncEntityType;

pub fn show(app: &mut KaydenApp, ui: &mut Ui, p: &Palette, s: &Strings) {
    section_header(ui, p, s.nav_boards(), s.boards_subtitle());

    // Project selector & create bar
    card_frame(p).show(ui, |ui| {
        ui.horizontal_wrapped(|ui| {
            let active_name = app
                .cache
                .projects
                .iter()
                .find(|pr| pr.id == app.selected_project_id)
                .map(|pr| pr.name.clone())
                .unwrap_or_else(|| "Default".to_string());

            egui::ComboBox::from_id_salt("board_project_select")
                .selected_text(active_name)
                .show_ui(ui, |ui| {
                    ui.selectable_value(&mut app.selected_project_id, "default".to_string(), "Default");
                    for proj in &app.cache.projects {
                        ui.selectable_value(&mut app.selected_project_id, proj.id.clone(), &proj.name);
                    }
                });

            ui.separator();
            ui.add(
                egui::TextEdit::singleline(&mut app.board_new_project)
                    .hint_text(s.new_project())
                    .desired_width(160.0),
            );
            if ui.button(format!("+ {}", s.new_project())).clicked()
                && !app.board_new_project.trim().is_empty()
            {
                let id = create_project(&mut app.db, &app.board_new_project);
                app.board_new_project.clear();
                app.selected_project_id = id;
                app.refresh_cache();
            }

            ui.separator();
            ui.add(
                egui::TextEdit::singleline(&mut app.board_new_card)
                    .hint_text(s.new_card_placeholder())
                    .desired_width(210.0),
            );
            if ui.button(format!("+ {}", s.add())).clicked()
                && !app.board_new_card.trim().is_empty()
            {
                let last_pos = app
                    .cache
                    .cards
                    .iter()
                    .filter(|c| c.project_id == app.selected_project_id && c.column_id == "todo")
                    .last()
                    .map(|c| c.position.as_str());
                create_card(
                    &mut app.db,
                    &app.selected_project_id,
                    &app.board_new_card,
                    "todo",
                    "medium",
                    last_pos,
                );
                app.board_new_card.clear();
                app.refresh_cache();
            }
        });
    });

    ui.add_space(10.0);

    let cols = [
        ("todo", s.col_todo(), p.text_muted),
        ("in_progress", s.col_in_progress(), p.primary),
        ("review", s.col_review(), p.warning),
        ("done", s.col_done(), p.success),
    ];

    egui::ScrollArea::horizontal().show(ui, |ui| {
        ui.horizontal_top(|ui| {
            for (idx, (col_id, col_label, accent)) in cols.iter().enumerate() {
                let cards_in_col: Vec<_> = app
                    .cache
                    .cards
                    .iter()
                    .filter(|c| {
                        (c.project_id == app.selected_project_id
                            || (app.selected_project_id == "default"
                                && !app.cache.projects.iter().any(|pr| pr.id == c.project_id)))
                            && c.column_id == *col_id
                    })
                    .cloned()
                    .collect();

                ui.allocate_ui(egui::vec2(265.0, ui.available_height().max(420.0)), |ui| {
                    card_frame(p).show(ui, |ui| {
                        ui.horizontal(|ui| {
                            ui.label(
                                egui::RichText::new(*col_label)
                                    .size(14.0)
                                    .strong()
                                    .color(*accent),
                            );
                            badge(ui, &cards_in_col.len().to_string(), *accent);
                        });
                        ui.add_space(6.0);

                        egui::ScrollArea::vertical()
                            .id_salt(format!("kanban_col_{col_id}"))
                            .show(ui, |ui| {
                                for card in cards_in_col {
                                    soft_frame(p).show(ui, |ui| {
                                        ui.label(
                                            egui::RichText::new(&card.title)
                                                .size(13.5)
                                                .color(p.text_primary),
                                        );
                                        ui.add_space(4.0);
                                        ui.horizontal(|ui| {
                                            if idx > 0 && ui.small_button("←").clicked() {
                                                let target_col = cols[idx - 1].0;
                                                let last_pos = app
                                                    .cache
                                                    .cards
                                                    .iter()
                                                    .filter(|c| c.column_id == target_col)
                                                    .last()
                                                    .map(|c| c.position.as_str());
                                                move_card_column(
                                                    &mut app.db,
                                                    &card.id,
                                                    target_col,
                                                    last_pos,
                                                );
                                                app.refresh_cache();
                                            }
                                            if idx + 1 < cols.len() && ui.small_button("→").clicked() {
                                                let target_col = cols[idx + 1].0;
                                                let last_pos = app
                                                    .cache
                                                    .cards
                                                    .iter()
                                                    .filter(|c| c.column_id == target_col)
                                                    .last()
                                                    .map(|c| c.position.as_str());
                                                move_card_column(
                                                    &mut app.db,
                                                    &card.id,
                                                    target_col,
                                                    last_pos,
                                                );
                                                app.refresh_cache();
                                            }
                                            ui.with_layout(
                                                egui::Layout::right_to_left(egui::Align::Center),
                                                |ui| {
                                                    if ui.small_button("×").clicked() {
                                                        delete_entity(
                                                            &mut app.db,
                                                            SyncEntityType::Cards,
                                                            &card.id,
                                                        );
                                                        app.refresh_cache();
                                                    }
                                                },
                                            );
                                        });
                                    });
                                }
                            });
                    });
                });
            }
        });
    });
}
