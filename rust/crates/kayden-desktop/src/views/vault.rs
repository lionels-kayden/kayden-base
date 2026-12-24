use crate::app::KaydenApp;
use crate::i18n::Strings;
use crate::state::{create_vault_item, delete_entity};
use crate::theme::{card_frame, section_header, soft_frame, Palette};
use crate::views::finance::show_pin_gate;
use egui::Ui;
use kayden_sync_core::SyncEntityType;

pub fn show(app: &mut KaydenApp, ui: &mut Ui, p: &Palette, s: &Strings) {
    ui.horizontal(|ui| {
        section_header(ui, p, s.nav_vault(), s.vault_subtitle());
        if app.security_unlocked {
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if ui.button(s.lock_now()).clicked() {
                    app.security_unlocked = false;
                }
            });
        }
    });

    if !app.security_unlocked {
        show_pin_gate(app, ui, p, s);
        return;
    }

    card_frame(p).show(ui, |ui| {
        ui.horizontal_wrapped(|ui| {
            ui.add(
                egui::TextEdit::singleline(&mut app.vault_new_title)
                    .hint_text(s.vault_title_label())
                    .desired_width(160.0),
            );
            ui.add(
                egui::TextEdit::singleline(&mut app.vault_new_user)
                    .hint_text(s.vault_user_label())
                    .desired_width(170.0),
            );
            ui.add(
                egui::TextEdit::singleline(&mut app.vault_new_secret)
                    .password(true)
                    .hint_text(s.vault_secret_label())
                    .desired_width(170.0),
            );
            if ui.button(format!("+ {}", s.add())).clicked()
                && !app.vault_new_title.trim().is_empty()
            {
                create_vault_item(
                    &mut app.db,
                    &app.vault_new_title,
                    &app.vault_new_user,
                    &app.vault_new_secret,
                    "",
                );
                app.vault_new_title.clear();
                app.vault_new_user.clear();
                app.vault_new_secret.clear();
                app.refresh_cache();
            }
        });
    });

    ui.add_space(6.0);
    ui.add(
        egui::TextEdit::singleline(&mut app.vault_search)
            .hint_text(s.search())
            .desired_width(240.0),
    );
    ui.add_space(6.0);

    let q = app.vault_search.trim().to_lowercase();
    let items: Vec<_> = app
        .cache
        .vault_items
        .iter()
        .filter(|v| {
            q.is_empty()
                || v.title.to_lowercase().contains(&q)
                || v.username.to_lowercase().contains(&q)
        })
        .cloned()
        .collect();

    egui::ScrollArea::vertical().show(ui, |ui| {
        for item in items {
            let revealed = app.vault_revealed_ids.contains(&item.id);
            let copied = app.vault_copied_id.as_deref() == Some(item.id.as_str());
            soft_frame(p).show(ui, |ui| {
                ui.horizontal(|ui| {
                    ui.vertical(|ui| {
                        ui.label(egui::RichText::new(&item.title).strong().color(p.text_primary));
                        if !item.username.is_empty() {
                            ui.label(egui::RichText::new(&item.username).size(12.0).color(p.text_muted));
                        }
                        let shown = if revealed {
                            item.secret.clone()
                        } else {
                            "••••••••••••".to_string()
                        };
                        ui.label(egui::RichText::new(shown).monospace().size(12.5).color(p.text_primary));
                    });
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        if ui.small_button(s.delete()).clicked() {
                            delete_entity(&mut app.db, SyncEntityType::VaultItems, &item.id);
                            app.refresh_cache();
                        }
                        if ui
                            .small_button(if copied { s.copied() } else { s.copy() })
                            .clicked()
                        {
                            ui.ctx().copy_text(item.secret.clone());
                            app.vault_copied_id = Some(item.id.clone());
                        }
                        if ui
                            .small_button(if revealed { s.hide() } else { s.show() })
                            .clicked()
                        {
                            if revealed {
                                app.vault_revealed_ids.remove(&item.id);
                            } else {
                                app.vault_revealed_ids.insert(item.id.clone());
                            }
                        }
                    });
                });
            });
        }
    });
}
