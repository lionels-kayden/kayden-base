use crate::app::KaydenApp;
use crate::i18n::{Locale, Strings};
use crate::storage::{hash_pin, is_valid_pin_format, save_prefs};
use crate::theme::{badge, card_frame, section_header, Palette, ThemeMode};
use egui::Ui;

pub fn show(app: &mut KaydenApp, ui: &mut Ui, p: &Palette, s: &Strings) {
    egui::ScrollArea::vertical().show(ui, |ui| {
        section_header(ui, p, s.nav_settings(), s.settings_subtitle());

        // Appearance & Language
        card_frame(p).show(ui, |ui| {
            ui.label(egui::RichText::new(s.appearance_section()).size(15.0).strong());
            ui.add_space(6.0);
            ui.horizontal(|ui| {
                if ui
                    .selectable_label(app.prefs.theme == ThemeMode::Dark, s.theme_dark())
                    .clicked()
                {
                    app.prefs.theme = ThemeMode::Dark;
                    save_prefs(&app.prefs);
                }
                if ui
                    .selectable_label(app.prefs.theme == ThemeMode::Light, s.theme_light())
                    .clicked()
                {
                    app.prefs.theme = ThemeMode::Light;
                    save_prefs(&app.prefs);
                }
                ui.separator();
                if ui
                    .selectable_label(app.prefs.locale == Locale::Vi, Locale::Vi.label())
                    .clicked()
                {
                    app.prefs.locale = Locale::Vi;
                    save_prefs(&app.prefs);
                }
                if ui
                    .selectable_label(app.prefs.locale == Locale::En, Locale::En.label())
                    .clicked()
                {
                    app.prefs.locale = Locale::En;
                    save_prefs(&app.prefs);
                }
            });
            ui.add_space(6.0);
            if ui.button(s.open_web_version()).clicked() {
                let _ = open::that("https://kayden-base.vercel.app");
            }
        });

        ui.add_space(10.0);

        // Cloud Sync & Supabase Auth
        card_frame(p).show(ui, |ui| {
            ui.horizontal(|ui| {
                ui.label(egui::RichText::new(s.cloud_sync_section()).size(15.0).strong());
                if app.sync_worker.busy {
                    badge(ui, s.syncing(), p.warning);
                } else if app.prefs.access_token.is_some() {
                    badge(ui, s.synced_label(), p.success);
                } else {
                    badge(ui, s.local_only(), p.text_muted);
                }
            });
            ui.add_space(6.0);

            ui.horizontal(|ui| {
                ui.label("Supabase URL:");
                if ui
                    .add(egui::TextEdit::singleline(&mut app.prefs.supabase_url).desired_width(340.0))
                    .changed()
                {
                    save_prefs(&app.prefs);
                }
            });
            ui.horizontal(|ui| {
                ui.label("Supabase Anon Key:");
                if ui
                    .add(
                        egui::TextEdit::singleline(&mut app.prefs.supabase_anon_key)
                            .password(true)
                            .desired_width(340.0),
                    )
                    .changed()
                {
                    save_prefs(&app.prefs);
                }
            });
            ui.horizontal(|ui| {
                ui.label("Rust API URL:");
                if ui
                    .add(egui::TextEdit::singleline(&mut app.prefs.rust_api_url).desired_width(340.0))
                    .changed()
                {
                    save_prefs(&app.prefs);
                }
            });

            ui.separator();

            if let Some(email) = app.prefs.user_email.clone() {
                ui.horizontal_wrapped(|ui| {
                    ui.label(egui::RichText::new(format!("Account: {email}")).strong().color(p.success));
                    if ui.button(s.sync_now()).clicked() {
                        app.trigger_two_way_sync();
                    }
                    if ui.button(s.hydrate_cloud()).clicked() {
                        app.trigger_hydrate_cloud();
                    }
                    if ui.button(s.sign_out()).clicked() {
                        app.prefs.user_email = None;
                        app.prefs.access_token = None;
                        app.prefs.refresh_token = None;
                        save_prefs(&app.prefs);
                    }
                });
            } else {
                ui.horizontal_wrapped(|ui| {
                    ui.add(
                        egui::TextEdit::singleline(&mut app.login_email)
                            .hint_text("Email")
                            .desired_width(210.0),
                    );
                    ui.add(
                        egui::TextEdit::singleline(&mut app.login_password)
                            .password(true)
                            .hint_text("Password")
                            .desired_width(180.0),
                    );
                    if ui.button(s.sign_in()).clicked() && !app.login_email.trim().is_empty() {
                        app.trigger_sign_in();
                    }
                });
            }

            if let Some(msg) = &app.sync_message {
                ui.label(egui::RichText::new(msg).size(12.0).color(p.text_muted));
            }
        });

        ui.add_space(10.0);

        // Local SQLite Diagnostics
        card_frame(p).show(ui, |ui| {
            ui.label(egui::RichText::new(s.sqlite_diagnostics()).size(15.0).strong());
            ui.add_space(4.0);
            ui.label(
                egui::RichText::new(format!("DB Path: {}", app.db_path.display()))
                    .monospace()
                    .size(11.5)
                    .color(p.text_muted),
            );
            if let Some(st) = &app.cache.status {
                ui.label(
                    egui::RichText::new(format!(
                        "Device ID: {}  •  Server Seq: {}  •  Pending Outbox: {}  •  Conflicts: {}",
                        st.device_id, st.last_server_seq, st.pending_outbox_count, st.conflict_count
                    ))
                    .size(12.0)
                    .color(p.text_primary),
                );
                let counts: Vec<String> = st
                    .entity_counts
                    .iter()
                    .map(|(k, v)| format!("{k}: {v}"))
                    .collect();
                if !counts.is_empty() {
                    ui.label(
                        egui::RichText::new(counts.join("  •  "))
                            .size(11.5)
                            .color(p.text_muted),
                    );
                }
            }
        });

        ui.add_space(10.0);

        // Security PIN management
        card_frame(p).show(ui, |ui| {
            ui.label(egui::RichText::new(s.security_pin_section()).size(15.0).strong());
            ui.horizontal_wrapped(|ui| {
                ui.add(
                    egui::TextEdit::singleline(&mut app.settings_new_pin)
                        .password(true)
                        .hint_text(s.pin_placeholder())
                        .desired_width(160.0),
                );
                if ui.button(s.save()).clicked() {
                    if is_valid_pin_format(&app.settings_new_pin) {
                        app.prefs.pin_hash = Some(hash_pin(&app.settings_new_pin));
                        save_prefs(&app.prefs);
                        app.settings_new_pin.clear();
                        app.settings_pin_msg = Some("OK".to_string());
                    } else {
                        app.settings_pin_msg = Some(s.pin_invalid_format().to_string());
                    }
                }
                if app.security_unlocked && ui.button(s.lock_now()).clicked() {
                    app.security_unlocked = false;
                }
            });
            if let Some(msg) = &app.settings_pin_msg {
                ui.label(egui::RichText::new(msg).size(12.0).color(p.text_muted));
            }
        });
    });
}
