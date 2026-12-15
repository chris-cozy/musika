//! A session clock shared by the two views. Deadlines are recorded once, so
//! hiding both views needs neither a timer nor a background animation loop.
use serde::{Deserialize, Serialize};
use std::time::Instant;

#[derive(Clone, Copy, Deserialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum MikaInteraction {
    Touch,
    Click,
    PatLeft,
    PatRight,
    Drag,
    Drop,
}

#[derive(Clone, Copy, Serialize, PartialEq, Debug)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    Click,
    Pat,
    Drag,
    Favorite,
    Track,
    Resume,
}
impl Kind {
    fn priority(self) -> u8 {
        match self {
            Self::Drag => 3,
            Self::Click | Self::Pat => 2,
            _ => 1,
        }
    }
}
#[derive(Clone, Copy, Serialize)]
pub struct Reaction {
    id: u32,
    kind: Kind,
    at: u64,
    until: u64,
    variant: u8,
    level: u8,
    x: f32,
    y: f32,
}

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Headset {
    from: f32,
    at: u64,
    remove_at: Option<u64>,
    neck: bool,
    stow_at: Option<u64>,
}
impl Headset {
    // 1 = ears, 0 = original pickup position or collar. On the collar route
    // only, -1 is put away. No background timer is needed to finish either leg.
    fn phase(self, t: u64) -> f32 {
        let end = self.remove_at.unwrap_or(t).min(t);
        let top = (self.from + end.saturating_sub(self.at) as f32 / 1400.).min(1.);
        let pos = top - (t - end) as f32 / 1400.;
        if self.neck {
            if top < 0. {
                return pos.max(-1.);
            }
            if let Some(stow) = self.stow_at.filter(|&s| t >= s) {
                return pos.max(0.) - ((t - stow) as f32 / 1400.).min(1.);
            }
        }
        pos.max(0.)
    }

    fn stow(&mut self, t: u64) {
        let pos = self.phase(t);
        if pos < 0. {
            return;
        }
        self.remove_at = Some(self.remove_at.unwrap_or(t).min(t));
        if self.neck && pos >= 0.68 {
            self.neck = false;
        }
        self.stow_at = self.neck.then_some(t + (pos * 1400.).ceil() as u64);
    }
}

#[derive(Clone, Copy, Serialize, Default)]
pub struct Mood {
    at: u64,
    contentment: f32,
    annoyance: f32,
    curiosity: f32,
}
impl Mood {
    fn decay(&mut self, t: u64) {
        let dt = t.saturating_sub(self.at) as f32;
        self.contentment *= (-dt / 24000.).exp();
        self.annoyance = (self.annoyance - dt / 15000.).max(0.);
        self.curiosity *= (-dt / 8000.).exp();
        self.at = t;
    }
}

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MikaState {
    pub now: u64,
    pub revision: u64,
    pub generation: u64,
    seed: u32,
    pub quiet_since: Option<u64>,
    listening_since: Option<u64>,
    wake_at: Option<u64>,
    short_nap: bool,
    naps: u32,
    reaction: Option<Reaction>,
    mood: Mood,
    headset: Headset,
}
impl MikaState {
    pub fn quiet_ms(&self) -> u64 {
        self.quiet_since.map_or(0, |s| self.now.saturating_sub(s))
    }
}

pub struct Mind {
    origin: Instant,
    state: MikaState,
    sleep: u64,
    delay: u64,
    rest_on_neck: bool,
    paused_at: Option<u64>,
    contextual: bool,
    drag_reactions: bool,
    last_track: Option<String>,
    last_pat: Option<u64>,
    clicks: Vec<u64>,
    next_id: u32,
    drag: Option<(u64, i32, i32)>,
}
impl Default for Mind {
    fn default() -> Self {
        Self {
            origin: Instant::now(),
            state: MikaState {
                seed: rand::random(),
                now: 0,
                revision: 0,
                generation: 0,
                quiet_since: Some(0),
                listening_since: None,
                wake_at: None,
                short_nap: false,
                naps: 0,
                reaction: None,
                mood: Mood::default(),
                headset: Headset {
                    at: 0,
                    from: 0.,
                    remove_at: Some(0),
                    neck: false,
                    stow_at: None,
                },
            },
            sleep: 300000,
            delay: 8000,
            rest_on_neck: true,
            contextual: true,
            drag_reactions: true,
            paused_at: None,
            last_track: None,
            last_pat: None,
            clicks: vec![],
            next_id: 0,
            drag: None,
        }
    }
}
impl Mind {
    pub fn now(&self) -> u64 {
        self.origin.elapsed().as_millis() as u64
    }
    pub fn snapshot(&mut self) -> MikaState {
        self.state.revision += 1;
        self.state.now = self.now();
        self.state
    }
    pub fn reset(&mut self) {
        let revision = self.state.revision;
        *self = Self {
            origin: self.origin,
            delay: self.delay,
            rest_on_neck: self.rest_on_neck,
            sleep: self.sleep,
            contextual: self.contextual,
            drag_reactions: self.drag_reactions,
            ..Self::default()
        };
        self.state.revision = revision;
        self.state.quiet_since = Some(self.now());
    }
    pub fn configure(&mut self, opts: &super::Options) {
        let now = self.now();
        self.sleep = u64::from(opts.sleep_minutes) * 60000;
        self.delay = u64::from(opts.headphone_delay.min(30)) * 1000;
        self.rest_on_neck = opts.headphone_rest == "neck";
        self.contextual = opts.contextual;
        self.drag_reactions = opts.drag_reactions;
        if let Some(t) = self.paused_at {
            let h = &mut self.state.headset;
            if h.remove_at.is_some_and(|end| end > now) {
                h.remove_at = Some((t + self.delay).max(now));
                h.neck = self.rest_on_neck;
            } else if h.neck && !self.rest_on_neck && h.stow_at.is_none_or(|x| x > now) {
                h.stow(now);
            }
            self.bedtime(now);
        }
        if !opts.companion {
            self.drag = None;
        }
    }
    fn bedtime(&mut self, now: u64) {
        let Some(since) = self.state.quiet_since else {
            return;
        };
        let h = &mut self.state.headset;
        if !h.neck || h.stow_at.is_some_and(|t| now >= t) || !self.rest_on_neck {
            return;
        }
        h.stow_at = (self.sleep > 0).then_some(since + self.sleep.saturating_sub(1400));
    }
    fn asleep(&self, t: u64) -> Option<u64> {
        let deadline = self.state.quiet_since? + self.sleep;
        (self.sleep > 0 && t >= deadline).then(|| t - deadline)
    }
    fn waking(&self, t: u64) -> bool {
        self.state.wake_at.is_some_and(|w| t < w + 4400)
    }
    fn wake(&mut self, t: u64) {
        if let Some(age) = self.asleep(t) {
            self.state.wake_at = Some(t);
            self.state.short_nap = age < 20000;
            self.state.naps = self.state.naps.wrapping_add(1);
            self.state.reaction = None;
            self.clicks.clear();
        }
    }
    fn react(&mut self, kind: Kind, t: u64, duration: u64, level: u8, x: f32, y: f32) {
        if self.waking(t) || self.asleep(t).is_some() || (kind.priority() == 1 && !self.contextual)
        {
            return;
        }
        let s = &mut self.state;
        if s.reaction
            .is_some_and(|r| r.until > t && r.kind.priority() > kind.priority())
        {
            return;
        }
        self.next_id = self.next_id.wrapping_add(1);
        let mut variant = rand::random_range(0..4);
        if let Some(old) = s.reaction.filter(|r| r.kind == kind) {
            if kind == Kind::Drag && t < old.until {
                variant = old.variant;
            } else if variant == old.variant {
                variant = (variant + 1) % 4;
            }
        }
        s.reaction = Some(Reaction {
            id: self.next_id,
            kind,
            at: t,
            until: t + duration,
            variant,
            level,
            x,
            y,
        });
    }

    pub fn playback(
        &mut self,
        t: u64,
        playing: bool,
        loading: bool,
        track: Option<&str>,
        generation: u64,
    ) {
        self.state.generation = generation;
        if playing && loading {
            return;
        }
        if !playing {
            self.state.quiet_since.get_or_insert(t);
            if self.state.listening_since.take().is_some() {
                let h = &mut self.state.headset;
                self.paused_at = Some(t);
                // Only seated headphones get a grace period. Never finish a
                // half-raised pickup in response to pause.
                let seated = h.phase(t) >= 0.68 && track.is_some();
                if seated {
                    h.neck = self.rest_on_neck;
                }
                h.remove_at = Some(if seated { t + self.delay } else { t });
                self.bedtime(t);
                if !self.rest_on_neck && self.state.headset.neck {
                    self.state.headset.stow(t);
                }
            }
            if track.is_none() {
                self.last_track = None;
                self.paused_at = None;
                self.state.headset.stow(t);
            }
            return;
        }
        let resume = self.state.quiet_since.is_some();
        self.wake(t);
        self.state.quiet_since = None;
        if resume {
            self.state.listening_since = Some(t);
            self.paused_at = None;
            let at = self.state.wake_at.map_or(t, |w| t.max(w + 3420));
            let from = self.state.headset.phase(t);
            let neck = self.state.headset.neck && from > -1.;
            self.state.headset = Headset {
                at,
                from: if neck { from } else { from.max(0.) },
                remove_at: None,
                neck,
                stow_at: None,
            };
        }
        if self.last_track.as_deref() != track {
            if self.last_track.is_some() && self.contextual {
                self.state.mood.decay(t);
                self.state.mood.curiosity = 0.85;
                self.react(Kind::Track, t, 1250, 0, 0., 0.);
            }
            self.last_track = track.map(str::to_owned);
        } else if resume {
            self.react(Kind::Resume, t, 1400, 0, 0., 0.);
        }
    }
    pub fn favorite(&mut self, t: u64) {
        if !self.contextual || self.asleep(t).is_some() {
            return;
        }
        self.state.mood.decay(t);
        self.state.mood.contentment = (self.state.mood.contentment + 0.6).min(1.);
        self.react(Kind::Favorite, t, 1750, 0, 0., 0.);
    }
    pub fn interact(&mut self, t: u64, action: MikaInteraction) {
        use MikaInteraction::*;
        if action == Drop {
            self.drag = None;
            return;
        }
        if matches!(action, PatLeft | PatRight) {
            if self.asleep(t).is_some()
                || self.waking(t)
                || self.last_pat.is_some_and(|last| t < last + 2600)
            {
                return;
            }
            self.last_pat = Some(t);
        }
        self.wake(t);
        if self.state.quiet_since.is_some() {
            self.state.quiet_since = Some(t);
            self.bedtime(t);
        }
        if self.waking(t) {
            return;
        }
        self.state.mood.decay(t);
        let m = &mut self.state.mood;
        match action {
            Click => {
                self.clicks.retain(|&at| t - at <= 4000);
                if self.clicks.len() == 4 {
                    self.clicks.remove(0);
                }
                self.clicks.push(t);
                let count = self.clicks.len() as u8;
                let level = count.max(if m.annoyance > 0.55 { 2 } else { 1 });
                m.annoyance = (m.annoyance + 0.34).min(1.);
                m.contentment *= 0.65;
                m.curiosity = 0.65;
                self.react(
                    Kind::Click,
                    t,
                    rand::random_range(2000..=4000),
                    level,
                    0.,
                    0.,
                );
            }
            PatLeft | PatRight => {
                self.clicks.clear();
                m.annoyance *= 0.14;
                m.contentment = (m.contentment + 0.65).min(1.);
                self.react(
                    Kind::Pat,
                    t,
                    2350,
                    0,
                    if action == PatLeft { -1. } else { 1. },
                    0.,
                );
            }
            Drag if self.drag_reactions => self.react(Kind::Drag, t, 940, 0, 0., 0.),
            _ => {}
        }
    }
    pub fn begin_drag(&mut self, t: u64, x: i32, y: i32) {
        self.drag = Some((t, x, y));
        self.interact(t, MikaInteraction::Drag);
    }
    // Only accept movement after a deliberate drag. Some native window
    // managers consume pointer-up, so motion also expires on inactivity.
    pub fn moved(&mut self, t: u64, x: i32, y: i32, scale: f64) -> bool {
        let Some((last, a, b)) = self.drag else {
            return false;
        };
        let dt = t.saturating_sub(last);
        if dt > 1400 {
            self.drag = None;
            return false;
        }
        if dt < 32 || !self.drag_reactions {
            return false;
        }
        self.drag = Some((t, x, y));
        let v = |d: i32| (d as f32 / (scale as f32 * dt as f32 * 1.3)).clamp(-1., 1.);
        let dx = v(x - a);
        let dy = v(y - b);
        let fast = dx.hypot(dy) > 0.62;
        self.react(Kind::Drag, t, 940, if fast { 2 } else { 1 }, dx, dy);
        true
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn collar_reverses_and_stows_before_sleep_without_timer_events() {
        let mut m = Mind {
            sleep: 60000,
            ..Default::default()
        };
        m.playback(0, true, false, Some("a"), 1);
        m.playback(2000, false, false, Some("a"), 1);
        let h = m.state.headset;
        assert!(h.neck);
        assert_eq!(h.phase(10000), 1.);
        assert_eq!(h.phase(10700), 0.5);
        assert_eq!(h.phase(17000), 0.);
        assert_eq!(h.phase(61300), -0.5);
        assert_eq!(h.phase(62000), -1.);
        m.playback(10700, true, false, Some("a"), 1);
        assert_eq!(m.state.headset.phase(10700), 0.5);
        assert_eq!(m.state.headset.phase(11400), 1.);
        m.playback(12000, false, false, Some("a"), 1);
        m.interact(20000, MikaInteraction::Touch);
        assert_eq!(m.state.headset.stow_at, Some(78600));
        m.playback(79300, true, false, Some("a"), 1);
        assert_eq!(m.state.headset.phase(79300), -0.5);
        assert_eq!(m.state.headset.phase(80000), 0.);
        assert_eq!(m.state.headset.phase(81400), 1.);
    }
    #[test]
    fn stowed_headsets_stay_away_until_an_actual_start() {
        for rest_on_neck in [false, true] {
            let mut m = Mind {
                rest_on_neck,
                sleep: 0,
                ..Default::default()
            };
            m.playback(0, false, false, Some("a"), 1);
            assert!(!m.state.headset.neck);
            m.playback(100, true, false, Some("a"), 1);
            m.playback(400, false, false, Some("a"), 1);
            assert!(!m.state.headset.neck);
            m.playback(1500, true, false, Some("a"), 1);
            m.playback(3200, false, false, Some("a"), 1);
            let h = m.state.headset;
            assert_eq!(h.neck, rest_on_neck);
            assert_eq!(h.remove_at, Some(11200));
            assert_eq!(h.phase(500000), 0.);
            m.playback(500000, false, false, None, 1);
            assert_eq!(
                m.state.headset.phase(501400),
                if rest_on_neck { -1. } else { 0. }
            );
            m.reset();
            assert!(!m.state.headset.neck);
            assert_eq!(m.rest_on_neck, rest_on_neck);
        }
    }
    #[test]
    fn quiet_time_and_headset_survive_buffering_and_touches() {
        let mut m = Mind::default();
        let mut play = |t, pending| m.playback(t, true, pending, Some("a"), 1);
        play(10, false);
        play(1800, true);
        play(2500, false);
        assert_eq!(m.state.listening_since, Some(10));
        assert_eq!(m.state.headset.phase(2500), 1.);
        m.playback(2600, false, false, Some("a"), 1);
        m.interact(4600, MikaInteraction::Touch);
        assert_eq!(m.state.quiet_since, Some(4600));
        assert_eq!(m.state.headset.phase(10600), 1.);
        assert_eq!(m.state.headset.phase(12000), 0.);
        m.playback(20000, true, false, Some("a"), 1);
        m.playback(20500, false, false, Some("a"), 1);
        assert!(m.state.headset.phase(20500) > 0.);
        assert_eq!(m.state.headset.phase(21100), 0.);
    }
    #[test]
    fn delay_choices_and_skip_events_follow_actual_playback() {
        for delay in [0, 5000, 8000, 15000, 30000] {
            let mut m = Mind {
                delay,
                ..Default::default()
            };
            m.playback(0, true, false, Some("song"), 1);
            m.playback(3000, false, false, Some("song"), 1);
            assert_eq!(m.state.headset.remove_at, Some(3000 + delay));
            m.playback(3150, true, false, Some("song"), 1);
            assert_eq!(m.state.reaction.unwrap().kind, Kind::Resume);
            m.playback(3500, true, true, Some("skipped"), 2);
            m.playback(3600, true, true, Some("next"), 3);
            assert_eq!(m.state.reaction.unwrap().kind, Kind::Resume);
            m.playback(3900, true, false, Some("next"), 3);
            assert_eq!(m.state.reaction.unwrap().kind, Kind::Track);
            assert_eq!(m.state.headset.phase(3900), 1.);
            let id = m.state.reaction.unwrap().id;
            m.playback(4100, true, true, Some("next"), 4);
            m.playback(4300, true, false, Some("next"), 4);
            assert_eq!(m.state.reaction.unwrap().id, id);
        }
    }
    #[test]
    fn repeated_clicks_pats_and_decay() {
        let mut m = Mind::default();
        for i in 1..=4 {
            m.interact(i * 200, MikaInteraction::Click);
            assert_eq!(m.state.reaction.unwrap().level, i as u8);
        }
        let mut mood = m.state.mood;
        mood.decay(16100);
        assert_eq!(mood.annoyance, 0.);
        m.interact(1000, MikaInteraction::PatLeft);
        assert!(m.state.mood.annoyance < 0.2 && m.state.mood.contentment > 0.5);
        let pat = m.state.reaction.unwrap();
        m.interact(1100, MikaInteraction::PatRight);
        m.favorite(1500);
        assert_eq!(m.state.reaction.unwrap().id, pat.id);
        m.reset();
        assert!(m.state.reaction.is_none() && m.state.mood.contentment == 0.);
    }
    #[test]
    fn sleeping_ignores_pats_and_pending_streams() {
        let mut m = Mind::default();
        m.interact(302000, MikaInteraction::PatRight);
        m.playback(303000, true, true, Some("a"), 1);
        assert_eq!(m.state.quiet_since, Some(0));
        m.playback(305000, true, false, Some("a"), 1);
        assert_eq!(m.state.wake_at, Some(305000));
        assert!(m.state.short_nap);
        assert_eq!(m.state.headset.phase(308420), 0.);
        m.playback(320000, false, false, Some("a"), 1);
        m.interact(700000, MikaInteraction::Click);
        assert_eq!(m.state.wake_at, Some(700000));
        assert!(!m.state.short_nap);
    }
    #[test]
    fn movement_is_bounded_and_only_during_drag() {
        let mut m = Mind::default();
        assert!(!m.moved(15, 20, 30, 1.));
        m.begin_drag(50, -200, 30);
        assert!(m.moved(96, 380, 29, 2.));
        let r = m.state.reaction.unwrap();
        assert_eq!(r.kind, Kind::Drag);
        assert_eq!(r.x, 1.);
        assert!(r.y < 0. && r.y > -0.1);
        m.interact(97, MikaInteraction::Drop);
        assert!(!m.moved(140, 30, 0, 1.));
        m.begin_drag(200, 0, 0);
        assert!(!m.moved(1900, 100, 0, 1.));
    }
}
