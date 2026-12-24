use crate::app::KaydenApp;
use crate::i18n::Strings;
use crate::state::{append_transaction, create_wallet, delete_entity, format_vnd};
use crate::storage::{hash_pin, is_valid_pin_format, save_prefs, verify_pin};
use crate::theme::{badge, card_frame, section_header, soft_frame, stat_card, Palette};
use egui::Ui;
use kayden_sync_core::SyncEntityType;

pub fn show_pin_gate(app: &mut KaydenApp, ui: &mut Ui, p: &Palette, s: &Strings) {
    ui.vertical_centered(|ui| {
        ui.add_space(60.0);
        card_frame(p).show(ui, |ui| {
            ui.set_max_width(360.0);
            if app.prefs.pin_hash.is_none() {
                ui.label(
                    egui::RichText::new(s.pin_setup_title())
                        .size(16.0)
                        .strong()
                        .color(p.text_primary),
                );
                ui.add_space(8.0);
                ui.add(
                    egui::TextEdit::singleline(&mut app.pin_input)
                        .password(true)
                        .hint_text(s.pin_placeholder())
                        .desired_width(260.0),
                );
                ui.add(
                    egui::TextEdit::singleline(&mut app.pin_confirm)
                        .password(true)
                        .hint_text(s.pin_confirm_placeholder())
                        .desired_width(260.0),
                );
                if let Some(err) = &app.pin_error {
                    ui.label(egui::RichText::new(err).size(12.0).color(p.danger));
                }
                if ui.button(s.pin_setup_btn()).clicked() {
                    if !is_valid_pin_format(&app.pin_input) {
                        app.pin_error = Some(s.pin_invalid_format().to_string());
                    } else if app.pin_input != app.pin_confirm {
                        app.pin_error = Some(s.pin_mismatch().to_string());
                    } else {
                        app.prefs.pin_hash = Some(hash_pin(&app.pin_input));
                        save_prefs(&app.prefs);
                        app.security_unlocked = true;
                        app.pin_input.clear();
                        app.pin_confirm.clear();
                        app.pin_error = None;
                    }
                }
            } else {
                ui.label(
                    egui::RichText::new(s.pin_unlock_title())
                        .size(16.0)
                        .strong()
                        .color(p.text_primary),
                );
                ui.add_space(8.0);
                let resp = ui.add(
                    egui::TextEdit::singleline(&mut app.pin_input)
                        .password(true)
                        .hint_text(s.pin_placeholder())
                        .desired_width(240.0),
                );
                let enter = resp.lost_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter));
                if let Some(err) = &app.pin_error {
                    ui.label(egui::RichText::new(err).size(12.0).color(p.danger));
                }
                if ui.button(s.unlock()).clicked() || enter {
                    let ok = app
                        .prefs
                        .pin_hash
                        .as_deref()
                        .is_some_and(|h| verify_pin(&app.pin_input, h));
                    if ok {
                        app.security_unlocked = true;
                        app.pin_input.clear();
                        app.pin_error = None;
                    } else {
                        app.pin_error = Some(s.pin_wrong().to_string());
                    }
                }
            }
        });
    });
}

pub fn show(app: &mut KaydenApp, ui: &mut Ui, p: &Palette, s: &Strings) {
    ui.horizontal(|ui| {
        section_header(ui, p, s.nav_finance(), s.finance_subtitle());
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

    let total_income: i64 = app
        .cache
        .transactions
        .iter()
        .filter(|t| t.tx_type == "income")
        .map(|t| t.amount)
        .sum();
    let total_expense: i64 = app
        .cache
        .transactions
        .iter()
        .filter(|t| t.tx_type != "income")
        .map(|t| t.amount)
        .sum();
    let balance = total_income - total_expense;

    ui.horizontal_wrapped(|ui| {
        stat_card(ui, p, s.total_balance(), &format_vnd(balance), p.primary);
        stat_card(ui, p, s.total_income(), &format_vnd(total_income), p.success);
        stat_card(ui, p, s.total_expense(), &format_vnd(total_expense), p.danger);
    });

    ui.add_space(10.0);

    // Wallets + new transaction bar
    ui.columns(2, |cols| {
        card_frame(p).show(&mut cols[0], |ui| {
            ui.label(
                egui::RichText::new(s.wallets_title())
                    .size(15.0)
                    .strong()
                    .color(p.text_primary),
            );
            ui.horizontal(|ui| {
                ui.add(
                    egui::TextEdit::singleline(&mut app.fin_new_wallet)
                        .hint_text(s.new_wallet_placeholder())
                        .desired_width(180.0),
                );
                if ui.button(format!("+ {}", s.add())).clicked()
                    && !app.fin_new_wallet.trim().is_empty()
                {
                    let id = create_wallet(&mut app.db, &app.fin_new_wallet);
                    app.fin_selected_wallet = id;
                    app.fin_new_wallet.clear();
                    app.refresh_cache();
                }
            });
            ui.add_space(4.0);
            for w in &app.cache.wallets {
                let w_bal: i64 = app
                    .cache
                    .transactions
                    .iter()
                    .filter(|t| t.wallet_id == w.id)
                    .map(|t| if t.tx_type == "income" { t.amount } else { -t.amount })
                    .sum();
                soft_frame(p).show(ui, |ui| {
                    ui.horizontal(|ui| {
                        ui.label(egui::RichText::new(&w.name).strong());
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            ui.label(format_vnd(w_bal));
                        });
                    });
                });
            }
        });

        card_frame(p).show(&mut cols[1], |ui| {
            ui.label(
                egui::RichText::new(s.transactions_title())
                    .size(15.0)
                    .strong()
                    .color(p.text_primary),
            );
            ui.horizontal_wrapped(|ui| {
                ui.selectable_value(&mut app.fin_tx_type, "expense".to_string(), s.expense());
                ui.selectable_value(&mut app.fin_tx_type, "income".to_string(), s.income());
                egui::ComboBox::from_id_salt("fin_wallet_sel")
                    .selected_text(
                        app.cache
                            .wallets
                            .iter()
                            .find(|w| w.id == app.fin_selected_wallet)
                            .map(|w| w.name.clone())
                            .unwrap_or_else(|| "Default".to_string()),
                    )
                    .show_ui(ui, |ui| {
                        ui.selectable_value(&mut app.fin_selected_wallet, "default".into(), "Default");
                        for w in &app.cache.wallets {
                            ui.selectable_value(&mut app.fin_selected_wallet, w.id.clone(), &w.name);
                        }
                    });
            });
            ui.horizontal_wrapped(|ui| {
                ui.add(
                    egui::TextEdit::singleline(&mut app.fin_amount)
                        .hint_text(s.amount_vnd())
                        .desired_width(120.0),
                );
                ui.add(
                    egui::TextEdit::singleline(&mut app.fin_category)
                        .hint_text(s.category_label())
                        .desired_width(110.0),
                );
                ui.add(
                    egui::TextEdit::singleline(&mut app.fin_desc)
                        .hint_text(s.note_label())
                        .desired_width(150.0),
                );
                if ui.button(format!("+ {}", s.add())).clicked() {
                    let clean: String = app.fin_amount.chars().filter(|c| c.is_ascii_digit()).collect();
                    if let Ok(amount) = clean.parse::<i64>() {
                        if amount > 0 {
                            append_transaction(
                                &mut app.db,
                                &app.fin_selected_wallet,
                                &app.fin_tx_type,
                                amount,
                                &app.fin_category,
                                &app.fin_desc,
                            );
                            app.fin_amount.clear();
                            app.fin_desc.clear();
                            app.refresh_cache();
                        }
                    }
                }
            });
        });
    });

    ui.add_space(10.0);

    egui::ScrollArea::vertical().show(ui, |ui| {
        let txs = app.cache.transactions.clone();
        for tx in txs {
            soft_frame(p).show(ui, |ui| {
                ui.horizontal(|ui| {
                    badge(
                        ui,
                        if tx.tx_type == "income" { s.income() } else { s.expense() },
                        if tx.tx_type == "income" { p.success } else { p.danger },
                    );
                    ui.label(egui::RichText::new(&tx.category).strong());
                    ui.label(egui::RichText::new(&tx.description).color(p.text_muted));
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        if ui.small_button(s.delete()).clicked() {
                            delete_entity(&mut app.db, SyncEntityType::Transactions, &tx.id);
                            app.refresh_cache();
                        }
                        let sign = if tx.tx_type == "income" { "+" } else { "-" };
                        ui.label(
                            egui::RichText::new(format!("{sign}{}", format_vnd(tx.amount)))
                                .strong()
                                .color(if tx.tx_type == "income" { p.success } else { p.danger }),
                        );
                        ui.label(egui::RichText::new(&tx.date).size(11.5).color(p.text_muted));
                    });
                });
            });
        }
    });
}
