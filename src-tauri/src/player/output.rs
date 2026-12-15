//! The decoder and Player live for the track. The system output can change underneath them.
use rodio::{
    cpal::{self, traits::HostTrait, Device},
    mixer::Mixer,
    queue::SourcesQueueOutput,
    ChannelCount, DeviceSinkBuilder, MixerDeviceSink, Player, SampleRate, Source,
};
use std::{
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::{Duration, Instant},
};

const CHECK_INTERVAL: Duration = Duration::from_millis(500);
const RECONNECT_WINDOW: Duration = Duration::from_secs(8);

struct Endpoint {
    device: Device,
    sink: MixerDeviceSink,
    failed: Arc<AtomicBool>,
}

impl Endpoint {
    fn open(device: Device) -> Option<Self> {
        let failed = Arc::new(AtomicBool::new(false));
        let flag = failed.clone();
        // Try other formats on this device only. Falling back to an unrelated
        // speaker when the requested device isn't ready could expose private audio.
        let mut sink = DeviceSinkBuilder::from_device(device.clone())
            .ok()?
            .with_error_callback(move |_| flag.store(true, Ordering::Release))
            .open_sink_or_fallback()
            .ok()?;
        sink.log_on_drop(false);
        Some(Self {
            device,
            sink,
            failed,
        })
    }

    fn failed(&self) -> bool {
        self.failed.load(Ordering::Acquire)
    }
}

// Compare endpoint identity, since several outputs can have the same name.
// WASAPI's equality implementation also frees both temporary endpoint IDs.
#[cfg(target_os = "windows")]
fn same_device(a: &Device, b: &Device) -> bool {
    use cpal::platform::DeviceInner::Wasapi;
    matches!((a.as_inner(), b.as_inner()), (Wasapi(a), Wasapi(b)) if a == b)
}

#[cfg(not(target_os = "windows"))]
fn same_device(a: &Device, b: &Device) -> bool {
    use cpal::traits::DeviceTrait;
    matches!((a.id(), b.id()), (Ok(a), Ok(b)) if a == b)
}

// The mixer owns the source while rendering. Return it on teardown so even
// a non-seekable stream can continue without another Navidrome request.
// No locks, allocations or channel operations in the per-sample path.
type Parked = Arc<Mutex<Option<SourcesQueueOutput>>>;
struct RoutedSource {
    source: Option<SourcesQueueOutput>,
    parked: Parked,
}
impl Drop for RoutedSource {
    fn drop(&mut self) {
        *self.parked.lock().unwrap() = self.source.take();
    }
}
impl Iterator for RoutedSource {
    type Item = f32;
    fn next(&mut self) -> Option<f32> {
        self.source.as_mut()?.next()
    }
}
impl Source for RoutedSource {
    fn current_span_len(&self) -> Option<usize> {
        self.source.as_ref()?.current_span_len()
    }
    fn channels(&self) -> ChannelCount {
        self.source.as_ref().unwrap().channels()
    }
    fn sample_rate(&self) -> SampleRate {
        self.source.as_ref().unwrap().sample_rate()
    }
    fn total_duration(&self) -> Option<Duration> {
        self.source.as_ref()?.total_duration()
    }
}

pub(super) struct Track {
    pub player: Player,
    parked: Parked,
}

impl Track {
    pub fn new() -> Self {
        let (player, source) = Player::new();
        Self {
            player,
            parked: Arc::new(Mutex::new(Some(source))),
        }
    }
    fn attach(&self, mixer: &Mixer) {
        let parked = self.parked.lock().unwrap().take();
        if let Some(source) = parked {
            mixer.add(RoutedSource {
                source: Some(source),
                parked: self.parked.clone(),
            });
        }
    }
}

#[derive(Default)]
pub(super) struct Output {
    current: Option<Endpoint>,
    checked: Option<Instant>,
    missing: Option<Instant>,
}

#[derive(PartialEq, Debug)]
pub(super) enum Status {
    Ready,
    Waiting,
    Unavailable,
}

impl Output {
    pub fn pause(&mut self) {
        self.checked = None;
        self.missing = None;
    }

    // Called on the worker while playing and immediately before each start/resume.
    pub fn follow(&mut self, track: &Track) -> Status {
        self.check(track, Instant::now(), || {
            cpal::default_host().default_output_device()
        })
    }

    fn check(
        &mut self,
        track: &Track,
        now: Instant,
        default_device: impl FnOnce() -> Option<Device>,
    ) -> Status {
        let failed = self.current.as_ref().is_some_and(Endpoint::failed);
        if !failed
            && self
                .checked
                .is_some_and(|t| now.duration_since(t) < CHECK_INTERVAL)
        {
            return self.status(now);
        }
        self.checked = Some(now);
        let default = default_device();
        let matches = self
            .current
            .as_ref()
            .zip(default.as_ref())
            .is_some_and(|(active, target)| same_device(&active.device, target));
        if failed || !matches {
            // Drop the old stream first. Its mixer hands the source back to the track.
            self.current = None;
            self.current = default.and_then(Endpoint::open);
        }
        if let Some(active) = &self.current {
            track.attach(active.sink.mixer());
            self.missing = None;
        } else {
            self.missing.get_or_insert(now);
        }
        self.status(now)
    }

    fn status(&self, now: Instant) -> Status {
        match self.missing {
            None => Status::Ready,
            Some(start) if now.duration_since(start) < RECONNECT_WINDOW => Status::Waiting,
            Some(_) => Status::Unavailable,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use rodio::{buffer::SamplesBuffer, mixer::mixer};

    fn silent_track() -> Track {
        let track = Track::new();
        track.player.set_volume(0.35);
        track.player.append(SamplesBuffer::new(
            ChannelCount::new(2).unwrap(),
            SampleRate::new(48000).unwrap(),
            vec![0.0; 48000 * 2 * 12],
        ));
        track
    }

    #[test]
    fn move_one_source_between_mixers_without_replaying_or_unpausing() {
        let track = silent_track();
        let (first, mut out) = mixer(
            ChannelCount::new(2).unwrap(),
            SampleRate::new(48000).unwrap(),
        );
        track.attach(&first);
        // A second check must not attach another copy.
        track.attach(&first);
        assert_eq!(out.by_ref().take(48000).count(), 48000);
        let position = track.player.get_pos();
        assert!(position > Duration::from_millis(450));
        track.player.pause();
        drop(out);
        assert!(track.parked.lock().unwrap().is_some());

        let (second, mut out) = mixer(
            ChannelCount::new(1).unwrap(),
            SampleRate::new(44100).unwrap(),
        );
        track.attach(&second);
        assert_eq!(out.by_ref().take(4410).count(), 4410);
        assert!(track.player.is_paused());
        assert!(track.player.get_pos().abs_diff(position) < Duration::from_millis(12));
        assert_eq!(track.player.volume(), 0.35);
        track.player.play();
        assert_eq!(out.by_ref().take(11025).count(), 11025);
        assert!(track.player.get_pos() > position + Duration::from_millis(220));
        assert!(!track.player.empty());
    }

    #[test]
    fn no_device_retries_then_waits_for_the_user() {
        let track = silent_track();
        let mut output = Output::default();
        let start = Instant::now();
        assert_eq!(output.check(&track, start, || None), Status::Waiting);
        assert_eq!(
            output.check(&track, start + Duration::from_millis(100), || panic!(
                "polled too often"
            )),
            Status::Waiting
        );
        let later = start + RECONNECT_WINDOW;
        assert_eq!(output.check(&track, later, || None), Status::Unavailable);
        assert_eq!(track.player.get_pos(), Duration::ZERO);
        assert!(track.parked.lock().unwrap().is_some());
        output.pause();
        assert_eq!(output.check(&track, later, || None), Status::Waiting);
    }

    #[test]
    #[ignore = "requires two working audio outputs, renders silence only"]
    fn switch_native_outputs() {
        // Supply changing defaults just to this worker. Never change OS settings.
        let host = cpal::default_host();
        let first = host.default_output_device().unwrap();
        let second = host
            .output_devices()
            .unwrap()
            .find(|d| !same_device(&first, d) && Endpoint::open(d.clone()).is_some())
            .expect("connect a second output");
        let mut output = Output::default();
        let track = silent_track();
        let mut now = Instant::now();
        let mut advance = |out: &mut Output, target: Option<&Device>| {
            now += CHECK_INTERVAL;
            out.check(&track, now, || target.cloned())
        };
        let progress = |from: Duration| {
            let deadline = Instant::now() + Duration::from_secs(3);
            while track.player.get_pos() < from + Duration::from_millis(150) {
                assert!(Instant::now() < deadline, "playback stalled");
                std::thread::sleep(Duration::from_millis(20));
            }
            track.player.get_pos()
        };
        assert_eq!(advance(&mut output, Some(&first)), Status::Ready);
        let start = progress(Duration::ZERO);
        let flag = output.current.as_ref().unwrap().failed.clone();
        assert_eq!(
            advance(&mut output, host.default_output_device().as_ref()),
            Status::Ready
        );
        assert!(Arc::ptr_eq(&flag, &output.current.as_ref().unwrap().failed));

        assert_eq!(advance(&mut output, Some(&second)), Status::Ready);
        assert!(same_device(
            &second,
            &output.current.as_ref().unwrap().device
        ));
        let next = progress(start);
        flag.store(true, Ordering::Release);
        assert!(!output.current.as_ref().unwrap().failed());

        assert_eq!(advance(&mut output, None), Status::Waiting);
        let stopped = track.player.get_pos();
        assert!(stopped >= next);
        std::thread::sleep(Duration::from_millis(200));
        assert_eq!(track.player.get_pos(), stopped);
        assert_eq!(advance(&mut output, Some(&first)), Status::Ready);
        let resumed = progress(stopped);
        let flag = output.current.as_ref().unwrap().failed.clone();
        flag.store(true, Ordering::Release);
        assert_eq!(advance(&mut output, Some(&first)), Status::Ready);
        assert!(!Arc::ptr_eq(
            &flag,
            &output.current.as_ref().unwrap().failed
        ));
        progress(resumed);
        assert_eq!(track.player.volume(), 0.35);
    }
}
