use serde::{Deserialize, Serialize};
use std::fs::File;
use std::io::BufReader;
use std::path::Path;
use std::time::Duration;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum AmbientSoundKind {
    #[default]
    Off,
    Rain,
    BrownNoise,
    GammaFocus,
    SoftWind,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SavedTrack {
    pub id: String,
    pub name: String,
    pub path: String,
}

struct ProceduralSource {
    kind: AmbientSoundKind,
    sample_rate: u32,
    sample_idx: u64,
    rng_state: u64,
    brown_acc: f32,
    lp_acc: f32,
}

impl ProceduralSource {
    fn new(kind: AmbientSoundKind) -> Self {
        Self {
            kind,
            sample_rate: 44_100,
            sample_idx: 0,
            rng_state: 0x9E37_79B9_7F4A_7C15,
            brown_acc: 0.0,
            lp_acc: 0.0,
        }
    }

    fn next_white(&mut self) -> f32 {
        // Fast deterministic xorshift64* PRNG
        let mut x = self.rng_state;
        x ^= x >> 12;
        x ^= x << 25;
        x ^= x >> 27;
        self.rng_state = x;
        let v = x.wrapping_mul(0x2545_F491_4F6C_DD1D);
        ((v >> 40) as f32 / ((1u32 << 24) as f32)) * 2.0 - 1.0
    }
}

impl Iterator for ProceduralSource {
    type Item = f32;

    fn next(&mut self) -> Option<Self::Item> {
        let t = self.sample_idx as f32 / self.sample_rate as f32;
        self.sample_idx = self.sample_idx.wrapping_add(1);

        let sample = match self.kind {
            AmbientSoundKind::Off => 0.0,
            AmbientSoundKind::BrownNoise => {
                let w = self.next_white();
                self.brown_acc = (self.brown_acc + 0.02 * w).clamp(-1.0, 1.0);
                self.brown_acc * 0.45
            }
            AmbientSoundKind::Rain => {
                let w = self.next_white();
                self.lp_acc = self.lp_acc * 0.90 + w * 0.10;
                let shimmer = 0.85 + 0.15 * (t * 0.37 * std::f32::consts::TAU).sin();
                (self.lp_acc * 0.55 + w * 0.06) * shimmer
            }
            AmbientSoundKind::GammaFocus => {
                let left = (t * 200.0 * std::f32::consts::TAU).sin();
                let right = (t * 240.0 * std::f32::consts::TAU).sin();
                let bed = (t * 100.0 * std::f32::consts::TAU).sin() * 0.15;
                (left + right) * 0.09 + bed * 0.08
            }
            AmbientSoundKind::SoftWind => {
                let w = self.next_white();
                self.brown_acc = (self.brown_acc + 0.012 * w).clamp(-1.0, 1.0);
                self.lp_acc = self.lp_acc * 0.965 + self.brown_acc * 0.035;
                let gust = 0.55 + 0.45 * (t * 0.14 * std::f32::consts::TAU).sin();
                self.lp_acc * 0.85 * gust
            }
        };

        Some(sample.clamp(-0.95, 0.95))
    }
}

impl rodio::Source for ProceduralSource {
    fn current_frame_len(&self) -> Option<usize> {
        None
    }
    fn channels(&self) -> u16 {
        1
    }
    fn sample_rate(&self) -> u32 {
        self.sample_rate
    }
    fn total_duration(&self) -> Option<Duration> {
        None
    }
}

pub struct NativeAudioEngine {
    _stream: Option<rodio::OutputStream>,
    handle: Option<rodio::OutputStreamHandle>,
    ambient_sink: Option<rodio::Sink>,
    track_sink: Option<rodio::Sink>,
    pub available: bool,
    pub active_ambient: AmbientSoundKind,
    pub current_track_idx: Option<usize>,
    pub track_paused: bool,
    pub volume: f32,
    pub muted: bool,
    pub shuffle: bool,
    pub repeat_one: bool,
    pub last_error: Option<String>,
    shuffle_seed: u64,
}

impl NativeAudioEngine {
    pub fn new() -> Self {
        match rodio::OutputStream::try_default() {
            Ok((stream, handle)) => Self {
                _stream: Some(stream),
                handle: Some(handle),
                ambient_sink: None,
                track_sink: None,
                available: true,
                active_ambient: AmbientSoundKind::Off,
                current_track_idx: None,
                track_paused: false,
                volume: 0.45,
                muted: false,
                shuffle: false,
                repeat_one: false,
                last_error: None,
                shuffle_seed: 0x1234_5678_9ABC_DEF0,
            },
            Err(err) => Self {
                _stream: None,
                handle: None,
                ambient_sink: None,
                track_sink: None,
                available: false,
                active_ambient: AmbientSoundKind::Off,
                current_track_idx: None,
                track_paused: false,
                volume: 0.45,
                muted: false,
                shuffle: false,
                repeat_one: false,
                last_error: Some(err.to_string()),
                shuffle_seed: 0x1234_5678_9ABC_DEF0,
            },
        }
    }

    fn effective_volume(&self) -> f32 {
        if self.muted { 0.0 } else { self.volume.clamp(0.0, 1.0) }
    }

    pub fn set_volume(&mut self, volume: f32) {
        self.volume = volume.clamp(0.0, 1.0);
        let eff = self.effective_volume();
        if let Some(sink) = &self.ambient_sink {
            sink.set_volume(eff * 0.55);
        }
        if let Some(sink) = &self.track_sink {
            sink.set_volume(eff);
        }
    }

    pub fn toggle_mute(&mut self) {
        self.muted = !self.muted;
        self.set_volume(self.volume);
    }

    pub fn set_ambient(&mut self, kind: AmbientSoundKind) {
        self.active_ambient = kind;
        if let Some(old) = self.ambient_sink.take() {
            old.stop();
        }
        if matches!(kind, AmbientSoundKind::Off) {
            return;
        }
        let Some(handle) = &self.handle else {
            return;
        };
        if let Ok(sink) = rodio::Sink::try_new(handle) {
            sink.set_volume(self.effective_volume() * 0.55);
            sink.append(ProceduralSource::new(kind));
            self.ambient_sink = Some(sink);
        }
    }

    pub fn pause_all(&mut self) {
        if let Some(sink) = &self.ambient_sink {
            sink.pause();
        }
        if let Some(sink) = &self.track_sink {
            sink.pause();
            self.track_paused = true;
        }
    }

    #[allow(dead_code)]
    pub fn resume_all(&mut self) {
        if let Some(sink) = &self.ambient_sink {
            sink.play();
        }
        if let Some(sink) = &self.track_sink {
            sink.play();
            self.track_paused = false;
        }
    }

    pub fn play_track(&mut self, tracks: &[SavedTrack], index: usize) -> bool {
        let Some(track) = tracks.get(index) else {
            return false;
        };
        let Some(handle) = &self.handle else {
            self.last_error = Some("No audio output device".to_string());
            return false;
        };

        let path = Path::new(&track.path);
        let file = match File::open(path) {
            Ok(f) => f,
            Err(err) => {
                self.last_error = Some(format!("Cannot open {}: {err}", track.name));
                return false;
            }
        };
        let decoder = match rodio::Decoder::new(BufReader::new(file)) {
            Ok(d) => d,
            Err(err) => {
                self.last_error = Some(format!("Decode error {}: {err}", track.name));
                return false;
            }
        };

        if let Some(old) = self.track_sink.take() {
            old.stop();
        }

        match rodio::Sink::try_new(handle) {
            Ok(sink) => {
                sink.set_volume(self.effective_volume());
                sink.append(decoder);
                self.track_sink = Some(sink);
                self.current_track_idx = Some(index);
                self.track_paused = false;
                self.last_error = None;
                true
            }
            Err(err) => {
                self.last_error = Some(err.to_string());
                false
            }
        }
    }

    pub fn toggle_track_pause(&mut self) {
        if let Some(sink) = &self.track_sink {
            if self.track_paused {
                sink.play();
                self.track_paused = false;
            } else {
                sink.pause();
                self.track_paused = true;
            }
        }
    }

    pub fn stop_track(&mut self) {
        if let Some(old) = self.track_sink.take() {
            old.stop();
        }
        self.current_track_idx = None;
        self.track_paused = false;
    }

    pub fn is_track_playing(&self) -> bool {
        self.track_sink
            .as_ref()
            .is_some_and(|s| !s.empty() && !self.track_paused)
    }

    pub fn is_anything_playing(&self) -> bool {
        self.is_track_playing() || !matches!(self.active_ambient, AmbientSoundKind::Off)
    }

    fn next_random_index(&mut self, len: usize, current: usize) -> usize {
        if len <= 1 {
            return 0;
        }
        let mut x = self.shuffle_seed ^ (current as u64 + 1);
        x ^= x >> 12;
        x ^= x << 25;
        x ^= x >> 27;
        self.shuffle_seed = x;
        let mut next = (x as usize) % len;
        if next == current {
            next = (next + 1) % len;
        }
        next
    }

    pub fn play_next(&mut self, tracks: &[SavedTrack]) {
        if tracks.is_empty() {
            return;
        }
        let current = self.current_track_idx.unwrap_or(0);
        let next = if self.shuffle && tracks.len() > 1 {
            self.next_random_index(tracks.len(), current)
        } else {
            (current + 1) % tracks.len()
        };
        let _ = self.play_track(tracks, next);
    }

    pub fn play_prev(&mut self, tracks: &[SavedTrack]) {
        if tracks.is_empty() {
            return;
        }
        let current = self.current_track_idx.unwrap_or(0);
        let prev = if current == 0 {
            tracks.len() - 1
        } else {
            current - 1
        };
        let _ = self.play_track(tracks, prev);
    }

    /// Poll for track completion to trigger Auto-Next or Repeat-1.
    pub fn tick(&mut self, tracks: &[SavedTrack]) {
        if self.track_paused || tracks.is_empty() {
            return;
        }
        let Some(current) = self.current_track_idx else {
            return;
        };
        let ended = self.track_sink.as_ref().is_some_and(|s| s.empty());
        if ended {
            if self.repeat_one {
                let _ = self.play_track(tracks, current);
            } else {
                self.play_next(tracks);
            }
        }
    }
}
