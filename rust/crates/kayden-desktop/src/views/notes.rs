use crate::app::KaydenApp;
use crate::i18n::Strings;
use crate::state::{delete_entity, save_note};
use crate::theme::{badge, card_frame, section_header, soft_frame, Palette};
use egui::Ui;
use kayden_sync_core::SyncEntityType;

pub fn show(app: &mut KaydenApp, ui: &mut Ui, p: &Palette, s: &Strings) {
    section_header(ui, p, s.nav_notes(), s.notes_subtitle());

    // Inline conflict resolution banner
    let note_conflicts: Vec<_> = app
        .cache
        .conflicts
        .iter()
        .filter(|c| c.entity_type == "notes")
        .cloned()
        .collect();
    if !note_conflicts.is_empty() {
        soft_frame(p).show(ui, |ui| {
            ui.label(
                egui::RichText::new(format!("{} {}", s.conflict_banner(), note_conflicts.len()))
                    .strong()
                    .color(p.warning),
            );
            for cf in note_conflicts {
                ui.horizontal(|ui| {
                    ui.label(&cf.copy_title);
                    if ui.small_button(s.keep_local()).clicked() {
                        let _ = app.db.resolve_conflict(&cf.id, "keep_local");
                        app.refresh_cache();
                    }
                    if ui.small_button(s.keep_server()).clicked() {
                        let _ = app.db.resolve_conflict(&cf.id, "keep_server");
                        app.refresh_cache();
                    }
                });
            }
        });
        ui.add_space(6.0);
    }

    ui.columns(2, |cols| {
        // Left: Note list
        card_frame(p).show(&mut cols[0], |ui| {
            ui.horizontal(|ui| {
                ui.add(
                    egui::TextEdit::singleline(&mut app.note_search)
                        .hint_text(s.search())
                        .desired_width((ui.available_width() - 125.0).max(100.0)),
                );
                if ui.button(s.new_note()).clicked() {
                    let id = save_note(&mut app.db, None, "Untitled", "", false, None);
                    app.refresh_cache();
                    app.select_note(&id);
                }
            });

            ui.add_space(6.0);
            let q = app.note_search.trim().to_lowercase();
            let list: Vec<_> = app
                .cache
                .notes
                .iter()
                .filter(|n| {
                    q.is_empty()
                        || n.title.to_lowercase().contains(&q)
                        || n.content.to_lowercase().contains(&q)
                })
                .cloned()
                .collect();

            egui::ScrollArea::vertical()
                .id_salt("notes_sidebar_list")
                .show(ui, |ui| {
                    for note in list {
                        let is_selected = app.selected_note_id.as_deref() == Some(note.id.as_str());
                        let bg = if is_selected { p.primary_soft } else { p.bg_elevated };
                        let stroke = egui::Stroke::new(
                            1.0_f32,
                            if is_selected { p.primary } else { p.border },
                        );
                        let resp = egui::Frame::new()
                            .fill(bg)
                            .stroke(stroke)
                            .corner_radius(egui::CornerRadius::same(8))
                            .inner_margin(egui::Margin::same(10))
                            .show(ui, |ui| {
                                ui.set_min_width(ui.available_width());
                                ui.horizontal(|ui| {
                                    if note.is_pinned {
                                        badge(ui, "PIN", p.warning);
                                    }
                                    ui.label(
                                        egui::RichText::new(&note.title)
                                            .strong()
                                            .color(p.text_primary),
                                    );
                                });
                                let snippet: String = note.content.chars().take(70).collect();
                                if !snippet.is_empty() {
                                    ui.label(
                                        egui::RichText::new(snippet.replace('\n', " "))
                                            .size(11.5)
                                            .color(p.text_muted),
                                    );
                                }
                            })
                            .response;
                        if ui
                            .interact(resp.rect, ui.id().with(&note.id), egui::Sense::click())
                            .clicked()
                        {
                            app.select_note(&note.id);
                        }
                    }
                });
        });

        // Right: Note editor
        card_frame(p).show(&mut cols[1], |ui| {
            let Some(note_id) = app.selected_note_id.clone() else {
                ui.label(egui::RichText::new(s.select_or_create_note()).color(p.text_muted));
                return;
            };

            ui.horizontal(|ui| {
                ui.add(
                    egui::TextEdit::singleline(&mut app.note_edit_title)
                        .font(egui::FontId::proportional(18.0))
                        .desired_width((ui.available_width() - 210.0).max(120.0)),
                );
                let pin_lbl = if app.note_edit_pinned { s.unpin() } else { s.pin() };
                if ui.button(pin_lbl).clicked() {
                    app.note_edit_pinned = !app.note_edit_pinned;
                }
                if ui.button(s.save()).clicked() {
                    save_note(
                        &mut app.db,
                        Some(&note_id),
                        &app.note_edit_title,
                        &app.note_edit_content,
                        app.note_edit_pinned,
                        Some(app.note_edit_version),
                    );
                    app.refresh_cache();
                    app.select_note(&note_id);
                }
                if ui.button(s.delete()).clicked() {
                    delete_entity(&mut app.db, SyncEntityType::Notes, &note_id);
                    app.selected_note_id = None;
                    app.refresh_cache();
                }
            });

            ui.add_space(6.0);
            let words = app.note_edit_content.split_whitespace().count();
            let chars = app.note_edit_content.chars().count();
            ui.label(
                egui::RichText::new(format!(
                    "v{} • {} words • {} chars",
                    app.note_edit_version, words, chars
                ))
                .size(11.5)
                .color(p.text_muted),
            );

            ui.add_space(6.0);
            egui::ScrollArea::vertical()
                .id_salt("note_editor_scroll")
                .show(ui, |ui| {
                    ui.add(
                        egui::TextEdit::multiline(&mut app.note_edit_content)
                            .desired_width(ui.available_width())
                            .desired_rows(22),
                    );
                });
        });
    });
}
