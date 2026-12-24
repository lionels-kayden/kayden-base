use crate::app::KaydenApp;
use crate::audio::{AmbientSoundKind, SavedTrack};
use crate::i18n::Strings;
use crate::state::{FocusSubtask, PomodoroMode};
use crate::storage::save_prefs;
use crate::theme::{card_frame, section_header, soft_frame, Palette};
use egui::{Color32, Pos2, Stroke, Ui};
use uuid::Uuid;

pub fn show(app: &mut KaydenApp, ui: &mut Ui, p: &Palette, s: &Strings) {
    egui::ScrollArea::vertical().show(ui, |ui| {
        section_header(ui, p, s.nav_pomodoro(), s.pomodoro_subtitle());

        ui.columns(2, |cols| {
            // Left: Timer ring & session controls
            card_frame(p).show(&mut cols[0], |ui| {
                ui.horizontal_wrapped(|ui| {
                    let modes = [
                        (PomodoroMode::Pomodoro, s.mode_pomodoro()),
                        (PomodoroMode::DeepWork, s.mode_deep_work()),
                        (PomodoroMode::ShortBreak, s.mode_short_break()),
                        (PomodoroMode::LongBreak, s.mode_long_break()),
                        (PomodoroMode::Flow, s.mode_flow()),
                    ];
                    for (mode, label) in modes {
                        let active = app.pomodoro.mode == mode;
                        if ui.selectable_label(active, label).clicked() {
                            app.pomodoro.switch_mode(
                                mode,
                                app.prefs.pomodoro_focus_mins,
                                app.prefs.pomodoro_short_mins,
                                app.prefs.pomodoro_long_mins,
                            );
                        }
                    }
                });

                ui.add_space(14.0);

                // Vector circular progress ring
                let size = 210.0;
                let (rect, _) = ui.allocate_exact_size(egui::vec2(ui.available_width().max(size), size), egui::Sense::hover());
                let center = rect.center();
                let radius = 88.0;
                let painter = ui.painter();

                painter.circle_stroke(center, radius, Stroke::new(10.0_f32, p.bg_elevated));

                let progress = app.pomodoro.progress();
                if progress > 0.001 {
                    let segs = 72;
                    let max_i = ((segs as f32) * progress).ceil() as usize;
                    let color = if app.pomodoro.mode.is_break() {
                        p.success
                    } else {
                        p.primary
                    };
                    let start_angle = -std::f32::consts::FRAC_PI_2;
                    let pts: Vec<Pos2> = (0..=max_i)
                        .map(|i| {
                            let frac = (i as f32 / segs as f32).min(progress);
                            let ang = start_angle + frac * std::f32::consts::TAU;
                            Pos2::new(center.x + radius * ang.cos(), center.y + radius * ang.sin())
                        })
                        .collect();
                    if pts.len() >= 2 {
                        painter.add(egui::Shape::line(pts, Stroke::new(10.0_f32, color)));
                    }
                }

                painter.text(
                    center,
                    egui::Align2::CENTER_CENTER,
                    app.pomodoro.formatted_clock(),
                    egui::FontId::proportional(42.0),
                    p.text_primary,
                );
                painter.text(
                    Pos2::new(center.x, center.y + 34.0),
                    egui::Align2::CENTER_CENTER,
                    format!("#{}", app.pomodoro.session_count),
                    egui::FontId::proportional(13.0),
                    p.text_muted,
                );

                ui.add_space(10.0);
                ui.horizontal(|ui| {
                    ui.add_space(((ui.available_width() - 180.0) * 0.5).max(0.0));
                    let primary_label = if app.pomodoro.running {
                        s.pause()
                    } else if app.pomodoro.elapsed_secs > 0.1 {
                        s.resume()
                    } else {
                        s.start()
                    };
                    if ui
                        .add(
                            egui::Button::new(
                                egui::RichText::new(primary_label)
                                    .color(Color32::WHITE)
                                    .strong(),
                            )
                            .fill(p.primary)
                            .min_size(egui::vec2(96.0, 34.0)),
                        )
                        .clicked()
                    {
                        app.pomodoro.running = !app.pomodoro.running;
                    }
                    if ui
                        .add(egui::Button::new(s.reset()).min_size(egui::vec2(72.0, 34.0)))
                        .clicked()
                    {
                        app.pomodoro.reset();
                    }
                });

                ui.add_space(12.0);
                ui.add(
                    egui::TextEdit::singleline(&mut app.pomodoro.intention)
                        .hint_text(s.intention_placeholder())
                        .desired_width(ui.available_width()),
                );

                ui.add_space(6.0);
                ui.horizontal(|ui| {
                    ui.add(
                        egui::TextEdit::singleline(&mut app.pomodoro.new_subtask)
                            .hint_text(s.subtask_placeholder())
                            .desired_width((ui.available_width() - 70.0).max(120.0)),
                    );
                    if ui.button(format!("+ {}", s.add())).clicked()
                        && !app.pomodoro.new_subtask.trim().is_empty()
                    {
                        app.pomodoro.subtasks.push(FocusSubtask {
                            title: app.pomodoro.new_subtask.trim().to_string(),
                            done: false,
                        });
                        app.pomodoro.new_subtask.clear();
                    }
                });

                let mut remove_idx = None;
                for (i, st) in app.pomodoro.subtasks.iter_mut().enumerate() {
                    ui.horizontal(|ui| {
                        ui.checkbox(&mut st.done, &st.title);
                        if ui.small_button("×").clicked() {
                            remove_idx = Some(i);
                        }
                    });
                }
                if let Some(i) = remove_idx {
                    app.pomodoro.subtasks.remove(i);
                }
            });

            // Right: Native Rust Audio Engine (rodio)
            card_frame(p).show(&mut cols[1], |ui| {
                ui.label(
                    egui::RichText::new(s.audio_panel_title())
                        .size(16.0)
                        .strong()
                        .color(p.text_primary),
                );

                if !app.audio.available {
                    ui.label(egui::RichText::new(s.audio_unavailable()).color(p.warning));
                }

                ui.add_space(6.0);
                ui.horizontal_wrapped(|ui| {
                    let presets = [
                        (AmbientSoundKind::Off, s.ambient_off()),
                        (AmbientSoundKind::Rain, s.ambient_rain()),
                        (AmbientSoundKind::BrownNoise, s.ambient_brown()),
                        (AmbientSoundKind::GammaFocus, s.ambient_gamma()),
                        (AmbientSoundKind::SoftWind, s.ambient_wind()),
                    ];
                    for (kind, label) in presets {
                        let active = app.audio.active_ambient == kind;
                        if ui.selectable_label(active, label).clicked() {
                            app.audio.set_ambient(kind);
                        }
                    }
                });

                ui.add_space(8.0);
                ui.horizontal(|ui| {
                    let mut vol = app.audio.volume;
                    if ui.add(egui::Slider::new(&mut vol, 0.0..=1.0).text("Vol")).changed() {
                        app.audio.set_volume(vol);
                    }
                    let mute_label = if app.audio.muted { "🔇" } else { "🔊" };
                    if ui.button(mute_label).clicked() {
                        app.audio.toggle_mute();
                    }
                });

                if ui
                    .checkbox(&mut app.prefs.auto_pause_audio_on_break, s.auto_pause_break())
                    .changed()
                {
                    save_prefs(&app.prefs);
                }

                ui.separator();

                // Local music controls
                ui.horizontal_wrapped(|ui| {
                    if ui.button("⏮").clicked() {
                        app.audio.play_prev(&app.prefs.local_audio_tracks);
                    }
                    let pp = if app.audio.is_track_playing() { "⏸" } else { "▶" };
                    if ui.button(pp).clicked() {
                        if app.audio.current_track_idx.is_none() && !app.prefs.local_audio_tracks.is_empty() {
                            app.audio.play_track(&app.prefs.local_audio_tracks, 0);
                        } else {
                            app.audio.toggle_track_pause();
                        }
                    }
                    if ui.button("⏭").clicked() {
                        app.audio.play_next(&app.prefs.local_audio_tracks);
                    }
                    if ui.button("⏹").clicked() {
                        app.audio.stop_track();
                    }
                    if ui.selectable_label(app.audio.shuffle, s.shuffle()).clicked() {
                        app.audio.shuffle = !app.audio.shuffle;
                    }
                    if ui.selectable_label(app.audio.repeat_one, s.repeat_one()).clicked() {
                        app.audio.repeat_one = !app.audio.repeat_one;
                    }
                });

                ui.add_space(6.0);
                if ui.button(s.add_music_files()).clicked() {
                    if let Some(files) = rfd::FileDialog::new()
                        .add_filter("Audio", &["mp3", "wav", "flac", "ogg", "m4a", "aac"])
                        .pick_files()
                    {
                        for path in files {
                            let name = path
                                .file_stem()
                                .map(|n| n.to_string_lossy().to_string())
                                .unwrap_or_else(|| "Track".to_string());
                            let path_str = path.to_string_lossy().to_string();
                            if !app.prefs.local_audio_tracks.iter().any(|t| t.path == path_str) {
                                app.prefs.local_audio_tracks.push(SavedTrack {
                                    id: Uuid::now_v7().to_string(),
                                    name,
                                    path: path_str,
                                });
                            }
                        }
                        save_prefs(&app.prefs);
                    }
                }

                if let Some(err) = &app.audio.last_error {
                    ui.label(egui::RichText::new(err).size(11.5).color(p.danger));
                }

                ui.add_space(6.0);
                if app.prefs.local_audio_tracks.is_empty() {
                    ui.label(egui::RichText::new(s.no_tracks_yet()).size(12.0).color(p.text_muted));
                } else {
                    let tracks_clone = app.prefs.local_audio_tracks.clone();
                    let mut remove_idx = None;
                    for (idx, tr) in tracks_clone.iter().enumerate() {
                        let is_current = app.audio.current_track_idx == Some(idx);
                        soft_frame(p).show(ui, |ui| {
                            ui.horizontal(|ui| {
                                let label = if is_current {
                                    format!("▶ {}", tr.name)
                                } else {
                                    tr.name.clone()
                                };
                                if ui
                                    .selectable_label(is_current, label)
                                    .clicked()
                                {
                                    app.audio.play_track(&app.prefs.local_audio_tracks, idx);
                                }
                                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                    if ui.small_button("×").clicked() {
                                        remove_idx = Some(idx);
                                    }
                                });
                            });
                        });
                    }
                    if let Some(i) = remove_idx {
                        if app.audio.current_track_idx == Some(i) {
                            app.audio.stop_track();
                        }
                        app.prefs.local_audio_tracks.remove(i);
                        save_prefs(&app.prefs);
                    }
                }
            });
        });
    });
}
