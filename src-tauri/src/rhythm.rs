//! Motion cues derived from the existing spectrum. Only the analysis worker
//! owns the history. All intervals use the stream's sample clock, not IPC time.
use serde::Serialize;
use std::collections::VecDeque;

#[derive(Clone, Copy, Default, Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RhythmFrame {
    // Two cycles preserve the direction of the slower, alternating sway.
    phase: f32,
    pub period_ms: f32,
    pub confidence: f32,
    energy: f32,
    accent: f32,
    sustain: f32,
}

#[derive(Default)]
pub struct Tracker {
    previous: [f32; 26],
    last: Option<f32>,
    onset: Option<f32>,
    flux: f32,
    bass: f32,
    intervals: VecDeque<f32>,
    frame: RhythmFrame,
}

impl Tracker {
    fn hit(&mut self, now: f32) {
        let Some(last) = self.onset.replace(now) else {
            return;
        };
        let interval = now - last;
        if interval > 1100. {
            self.intervals.clear();
            self.frame.confidence *= 0.5;
            return;
        }
        if self.intervals.len() == 8 {
            self.intervals.pop_front();
        }
        self.intervals.push_back(interval);
        // Cluster recent intervals, allowing one FFT window of jitter and
        // missing / extra onsets. Prefer the most recent cluster on a tie.
        let mut best = (0., 0.);
        for &candidate in &self.intervals {
            let mut score = 0.;
            let mut total = 0.;
            for (i, &v) in self.intervals.iter().rev().enumerate() {
                let ratio = v / candidate;
                let factor = if ratio > 1.65 {
                    2.
                } else if ratio < 0.66 {
                    0.5
                } else {
                    1.
                };
                let delta = (v / factor - candidate).abs();
                if delta < (candidate * 0.12).max(55.) {
                    let w = (1. - i as f32 * 0.08) * if factor == 1. { 1. } else { 0.42 };
                    score += w;
                    total += v / factor * w;
                }
            }
            if score >= best.0 {
                best = (score, total / score);
            }
        }
        let f = &mut self.frame;
        if f.period_ms == 0. {
            f.period_ms = best.1;
        }
        let delta = (best.1 - f.period_ms).clamp(-95., 95.);
        f.period_ms += 0.76 * delta;
        let support = (best.0 / 4.5).min(1.);
        let error = f.phase - f.phase.round();
        let locked = (interval - best.1).abs() < 82.;
        let matches = self
            .intervals
            .iter()
            .rev()
            .take(5)
            .filter(|&&v| (v - best.1).abs() < (best.1 * 0.13).max(56.))
            .count();
        let target = support
            * if matches < 4 {
                0.34
            } else if locked {
                1.
            } else {
                0.42
            };
        // Reacquire quickly while uncertain, then make small phase corrections.
        f.phase = (f.phase - error * (1. - f.confidence * 0.47)).rem_euclid(2.);
        f.confidence += (target - f.confidence) * 0.52;
    }

    pub fn update(&mut self, ms: f32, bands: &[f32]) -> RhythmFrame {
        let dt = self.last.map_or(0., |last| ms - last);
        if !(0.0..=300.0).contains(&dt) {
            *self = Self::default();
        }
        self.last = Some(ms);
        let dt = dt.clamp(1., 120.);
        let mut flux = 0.;
        let mut energy = 0.;
        let mut bass = 0.;
        for (i, old) in self.previous.iter_mut().enumerate() {
            let v = (bands[2 * i] + bands[2 * i + 1]) * 0.5;
            flux += (v - *old).max(0.) * if i < 7 { 1.75 } else { 1. };
            energy += v * v;
            if i < 7 {
                bass += v / 7.;
            }
            *old = v;
        }
        flux /= 31.;
        let level = (((energy / 26.).sqrt() - 0.09) * 1.65).clamp(0., 1.);
        let f = &mut self.frame;
        if f.period_ms > 0. {
            f.phase = (f.phase + dt / f.period_ms).rem_euclid(2.);
        }
        f.energy +=
            (level - f.energy) * (1. - (-dt / if level > f.energy { 100. } else { 540. }).exp());
        f.accent *= (-dt / 125.).exp();
        let steady = level > 0.22 && flux < 0.024 && f.accent < 0.17;
        f.sustain += (if steady { 1. - f.sustain } else { -f.sustain })
            * (1. - (-dt / if steady { 1550. } else { 135. }).exp());
        let since = self.onset.map_or(f32::INFINITY, |t| ms - t);
        if since > (f.period_ms * 1.45).max(490.) {
            f.confidence *= (-dt / 440.).exp();
            if since > 2200. {
                self.intervals.clear();
            }
        }
        let rise = bass - self.bass;
        self.bass += rise * (1. - (-dt / 170.).exp());
        // A loud, dense background can mask a low-end attack in the average
        // across 52 bands. Compare the bottom 14 bands with their own floor.
        // Ignore subdivisions too short for the interval estimator *before*
        // moving the onset timestamp, or they erase an otherwise stable lock.
        let broadband = flux > (self.flux * 2.3 + 0.025).max(0.055);
        let impact = rise > 0.1 && flux > 0.036;
        let hit = since >= 290. && (impact || (broadband && (rise > 0.05 || flux > 0.12)));
        self.flux += (flux - self.flux) * (1. - (-dt / 510.).exp());
        if hit {
            self.frame.accent = (flux * 4.2).min(1.);
            self.hit(ms);
        }
        self.frame
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn pulses(t: &mut Tracker, start: usize, period: usize) -> RhythmFrame {
        let mut f = RhythmFrame::default();
        for ms in (start..start + 6000).step_by(40) {
            let high = (ms - start) % period < 40;
            f = t.update(ms as f32, &[if high { 0.9 } else { 0.01 }; 52]);
            if ms > start + 4500 && high {
                assert!((f.phase - f.phase.round()).abs() < 0.16, "{f:?}");
            }
        }
        f
    }
    #[test]
    fn pulse_train_locks_and_adapts_to_tempo_changes() {
        let mut t = Tracker::default();
        for (i, p) in [500, 400, 650].into_iter().enumerate() {
            let f = pulses(&mut t, i * 6000, p);
            assert!(
                (f.period_ms - p as f32).abs() < 35. && f.confidence > 0.65,
                "{f:?}"
            );
        }
        for i in 0..90 {
            t.update(18000. + 40. * i as f32, &[0.; 52]);
        }
        assert!(t.frame.confidence < 0.05 && t.frame.energy < 0.01);
    }
    #[test]
    fn short_subdivisions_do_not_restart_the_tempo_history() {
        let mut t = Tracker::default();
        for ms in (0..8000).step_by(25) {
            let level = if ms % 250 == 0 { 0.85 } else { 0.31 };
            t.update(ms as f32, &[level; 52]);
        }
        assert!((t.frame.period_ms - 500.).abs() < 10.);
        assert!(t.frame.confidence > 0.9);
    }

    #[test]
    fn irregular_transients_do_not_sustain_lock() {
        let mut tracker = Tracker::default();
        let mut next = 0;
        let mut timing = [360, 790, 310, 560, 1030, 700, 440, 940]
            .into_iter()
            .cycle();
        for ms in (0..16000).step_by(30) {
            let hit = ms >= next;
            if hit {
                next += timing.next().unwrap();
            }
            let f = tracker.update(ms as f32, &[if hit { 0.8 } else { 0. }; 52]);
            assert!(f.confidence < 0.5, "{f:?}");
        }
    }
    #[test]
    fn steady_sound_noise_and_discontinuities_do_not_force_a_beat() {
        let mut t = Tracker::default();
        let mut n = 1u32;
        for i in 0..150 {
            n = n.wrapping_mul(1664525).wrapping_add(1013904223);
            let f = t.update(i as f32 * 40., &[0.32 + (n >> 24) as f32 / 2500.; 52]);
            assert!(f.confidence < 0.5);
        }
        for i in 150..280 {
            t.update(i as f32 * 40., &[0.5; 52]);
        }
        assert!(t.frame.sustain > 0.9);
        pulses(&mut t, 11200, 500);
        assert_eq!(t.update(20000., &[0.; 52]).confidence, 0.);
    }
}
