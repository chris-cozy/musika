use crate::rhythm::{RhythmFrame, Tracker};
use crate::{
    api::{Result, Session},
    queue::Song,
};
use rodio::{ChannelCount, Decoder, SampleRate, Source};
use rustfft::{num_complex::Complex, Fft, FftPlanner};
use std::{
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc::{self, SyncSender},
        Arc,
    },
    time::Duration,
};
use stream_download::{
    http::HttpStream, storage::temp::TempStorageProvider, Settings, StreamDownload,
};
use tauri::ipc::Channel;

type Reader = StreamDownload<TempStorageProvider>;
pub struct Prepared {
    pub decoder: Decoder<Reader>,
    pub format: String,
    pub start: f64,
}
fn transcode_format(suffix: &str) -> &'static str {
    if suffix.eq_ignore_ascii_case("mp3") {
        "flac"
    } else {
        "mp3"
    }
}
fn stream_url(session: &Session, song: &Song, start: f64, convert: bool) -> reqwest::Url {
    let mut url = session.url("stream");
    let mut params = url.query_pairs_mut();
    params.append_pair("id", &song.id);
    if convert {
        params.append_pair("format", transcode_format(&song.suffix));
        if start > 0. {
            params.append_pair("timeOffset", &(start.floor() as u64).to_string());
        }
    } else {
        params.append_pair("format", "raw");
    }
    drop(params);
    url
}
async fn open(session: &Session, song: &Song, start: f64, convert: bool) -> Result<Prepared> {
    let url = stream_url(session, song, start, convert);
    let stream = HttpStream::new(session.client.clone(), url)
        .await
        .map_err(|_| "Unable to open audio. Check the server and playback permissions.")?;
    let mime = stream
        .header("content-type")
        .unwrap_or("")
        .split(';')
        .next()
        .unwrap_or("")
        .to_owned();
    if mime.starts_with("text/") || mime.contains("json") || mime.contains("xml") {
        return Err(
            "The server refused the stream. Check your account and transcoding settings.".into(),
        );
    }
    let ranges = stream
        .header("accept-ranges")
        .is_some_and(|r| r.eq_ignore_ascii_case("bytes"));
    let hint = if convert {
        transcode_format(&song.suffix)
    } else {
        song.suffix.as_str()
    }
    .to_lowercase();
    let actual = match mime.as_str() {
        "audio/mpeg" => "mp3",
        "audio/flac" | "audio/x-flac" => "flac",
        "audio/wav" | "audio/x-wav" => "wav",
        "audio/ogg" => "ogg",
        "audio/mp4" => "m4a",
        _ => &hint,
    }
    .to_owned();
    let reader = StreamDownload::from_stream(
        stream,
        TempStorageProvider::new(),
        Settings::default()
            .prefetch_bytes(64 * 1024)
            .cancel_on_drop(true),
    )
    .await
    .map_err(|_| "Could not buffer audio.")?;
    tokio::task::spawn_blocking(move || {
        let size = reader.content_length();
        let mut builder = Decoder::builder()
            .with_data(reader)
            .with_hint(&actual)
            .with_gapless(true);
        if let Some(len) = size {
            builder = builder.with_byte_len(len)
        }
        let mut decoder = builder
            .with_seekable(ranges && size.is_some())
            .build()
            .map_err(|_| {
                "Could not decode this format. Check Navidrome transcoding.".to_string()
            })?;
        let offset = if convert { start.floor() } else { start };
        if !convert && offset > 0. {
            if !ranges {
                return Err("This stream cannot seek.".into());
            }
            decoder
                .try_seek(Duration::from_secs_f64(offset))
                .map_err(|_| "Unable to seek within this recording.")?;
        }
        let rate = decoder.sample_rate().get() as f32 / 1000.;
        let format = format!(
            "{} · {rate} kHz{}",
            actual.to_uppercase(),
            if convert { " · converted" } else { "" }
        );
        Ok(Prepared {
            decoder,
            format,
            start: offset,
        })
    })
    .await
    .map_err(|_| "Audio decoder stopped.")?
}
pub async fn prepare(session: &Session, song: &Song, position: f64) -> Result<Prepared> {
    if !matches!(
        song.suffix.to_lowercase().as_str(),
        "opus" | "wma" | "aiff" | "dsf" | "dff" | "ape" | "alac"
    ) {
        match open(session, song, position, false).await {
            Ok(audio) => return Ok(audio),
            Err(e) if e.contains("refused") || e.contains("permissions") => return Err(e),
            _ => (),
        }
    }
    open(session, song, position, true).await
}

// Only copy one channel into a fixed buffer in the audio callback.
// The FFT and IPC work run on a different thread with a bounded mailbox.
const N: usize = 2048;
type Frame = ([f32; N], u32);
#[derive(Clone, serde::Serialize)]
pub struct SpectrumFrame {
    bins: Vec<f32>,
    generation: u64,
    rhythm: Option<RhythmFrame>,
}

#[derive(Default)]
pub struct Listener {
    pub enabled: AtomicBool,
    pub motion: AtomicBool,
    pub channel: std::sync::Mutex<Option<Channel<SpectrumFrame>>>,
}
impl Listener {
    fn send(&self, data: &[f32], generation: u64, rhythm: Option<RhythmFrame>) {
        if self.enabled.load(Ordering::Relaxed) {
            if let Some(c) = self.channel.lock().unwrap().as_ref() {
                let _ = c.send(SpectrumFrame {
                    bins: data.to_vec(),
                    generation,
                    rhythm: rhythm.filter(|_| self.motion.load(Ordering::Relaxed)),
                });
            }
        }
    }
}
#[derive(Clone)]
pub struct Spectrum {
    tx: SyncSender<(u64, f32, Frame)>,
    pub main: Arc<Listener>,
    pub mika: Arc<Listener>,
}
fn bins(fft: &dyn Fft<f32>, frame: Frame, work: &mut [Complex<f32>]) -> Vec<f32> {
    let (data, rate) = frame;
    for (i, (z, v)) in work.iter_mut().zip(data).enumerate() {
        *z = Complex::new(
            v * (0.5 - 0.5 * (std::f32::consts::TAU * i as f32 / N as f32).cos()),
            0.,
        );
    }
    fft.process(work);
    let bin = |i: i32| {
        ((35. * (480f32).powf(i as f32 / 52.) * N as f32 / rate as f32) as usize)
            .clamp(1, N / 2 - 1)
    };
    (0..52)
        .map(|i| {
            let a = bin(i);
            let b = bin(i + 1).max(a + 1);
            let peak = work[a..b].iter().map(|v| v.norm()).fold(0., f32::max);
            ((20. * (peak / N as f32 + 1e-8).log10() + 77.) / 66.).clamp(0., 1.)
        })
        .collect()
}
impl Spectrum {
    pub fn new() -> Self {
        let (tx, rx) = mpsc::sync_channel(1);
        let this = Self {
            tx,
            main: Default::default(),
            mika: Default::default(),
        };
        let (main, mika) = (this.main.clone(), this.mika.clone());
        std::thread::spawn(move || {
            let fft = FftPlanner::new().plan_fft_forward(N);
            let mut data = vec![Complex::default(); N];
            let mut last = std::time::Instant::now();
            let mut tracker = Tracker::default();
            let mut stream = None;
            while let Ok((generation, ms, frame)) = rx.recv() {
                let publish = last.elapsed() >= Duration::from_millis(30);
                let analyze = [&main, &mika]
                    .iter()
                    .any(|l| l.enabled.load(Ordering::Relaxed) && l.motion.load(Ordering::Relaxed));
                if stream.is_some()
                    && (stream != Some(generation)
                        || last.elapsed() > Duration::from_millis(350)
                        || !analyze)
                {
                    tracker = Tracker::default();
                    stream = None;
                }
                if !publish && !analyze {
                    continue;
                }
                let bands = bins(&*fft, frame, &mut data);
                let rhythm = analyze.then(|| {
                    stream = Some(generation);
                    tracker.update(ms, &bands)
                });
                if !publish {
                    continue;
                }
                last = std::time::Instant::now();
                main.send(&bands, generation, rhythm);
                mika.send(&bands[..10], generation, rhythm);
            }
        });
        this
    }
    pub fn tap(&self, decoder: Decoder<Reader>, generation: u64) -> impl Source<Item = f32> + Send {
        Tap {
            decoder,
            viz: self.clone(),
            generation,
            samples: 0,
            data: [0.; N],
            index: 0,
            skip: 0,
        }
    }
}
struct Tap {
    decoder: Decoder<Reader>,
    viz: Spectrum,
    generation: u64,
    samples: u64,
    data: [f32; N],
    index: usize,
    skip: u16,
}
impl Iterator for Tap {
    type Item = f32;
    fn next(&mut self) -> Option<f32> {
        let sample = self.decoder.next()?;
        if self.viz.main.enabled.load(Ordering::Relaxed)
            || self.viz.mika.enabled.load(Ordering::Relaxed)
        {
            if self.skip == 0 {
                self.skip = self.channels().get() - 1;
                self.data[self.index] = sample;
                self.index += 1;
                if self.index == N {
                    self.samples += N as u64;
                    let rate = self.sample_rate().get();
                    let ms = (self.samples as f64 * 1000. / rate as f64) as f32;
                    let _ = self
                        .viz
                        .tx
                        .try_send((self.generation, ms, (self.data, rate)));
                    self.index = 0
                }
            } else {
                self.skip -= 1
            }
        }
        Some(sample)
    }
}
impl Source for Tap {
    fn current_span_len(&self) -> Option<usize> {
        self.decoder.current_span_len()
    }
    fn sample_rate(&self) -> SampleRate {
        self.decoder.sample_rate()
    }
    fn channels(&self) -> ChannelCount {
        self.decoder.channels()
    }
    fn total_duration(&self) -> Option<Duration> {
        self.decoder.total_duration()
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::api::tests::{mock, session};
    #[test]
    fn fft_noise_and_silence() {
        let fft = FftPlanner::new().plan_fft_forward(N);
        let mut work = vec![Complex::default(); N];
        let mut input = [0.; N];
        assert_eq!(bins(&*fft, (input, 44100), &mut work), vec![0.; 52]);
        input[1024] = 1.;
        assert!(bins(&*fft, (input, 44100), &mut work)
            .iter()
            .all(|x| *x > 0.));
    }
    #[test]
    fn finds_low_impacts_over_a_continuous_noise_floor() {
        let fft = FftPlanner::new().plan_fft_forward(N);
        let mut work = vec![Complex::default(); N];
        for rate in [44100, 48000, 96000] {
            let mut tracker = Tracker::default();
            let mut rng = 7u32;
            let mut low = 0.;
            let mut locked = 0;
            let mut frames = 0;
            for offset in (0..rate * 10).step_by(N) {
                // Short low-pass noise bursts over uninterrupted broadband noise.
                let mut samples = [0.; N];
                for (i, sample) in samples.iter_mut().enumerate() {
                    rng = rng.wrapping_mul(1664525).wrapping_add(1013904223);
                    let noise = rng as i32 as f32 / i32::MAX as f32;
                    low += (noise - low) * (700. / rate as f32);
                    let ms = (offset + i as u32) * 1000 / rate;
                    let burst = (1. - (ms % 400) as f32 / 105.).max(0.);
                    *sample = 0.23 * noise + 3.5 * low * burst;
                }
                let ms = (offset + N as u32) as f32 * 1000. / rate as f32;
                let bands = bins(&*fft, (samples, rate), &mut work);
                let frame = tracker.update(ms, &bands);
                if ms > 4500. {
                    frames += 1;
                    if (frame.period_ms - 400.).abs() < 35. && frame.confidence > 0.6 {
                        locked += 1;
                    }
                }
            }
            assert!(
                locked * 10 >= frames * 9,
                "{rate}: locked {locked}/{frames}"
            );
        }
    }

    #[test]
    fn impulse_frames_reach_the_motion_channel_without_changing_spectrum_width() {
        for rate in [44100, 48000, 96000] {
            let fft = FftPlanner::new().plan_fft_forward(N);
            let mut work = vec![Complex::default(); N];
            let mut tracker = Tracker::default();
            let mut last = RhythmFrame::default();
            let mut next = 0.;
            let mut ms = 0.;
            while ms < 7000. {
                let mut samples = [0.; N];
                if ms >= next {
                    samples[N / 2] = 1.;
                    next += 500.;
                }
                let bands = bins(&*fft, (samples, rate), &mut work);
                assert_eq!(bands.len(), 52);
                last = tracker.update(ms, &bands);
                ms += N as f32 * 1000. / rate as f32;
            }
            let payload = serde_json::to_value(SpectrumFrame {
                bins: vec![0.; 10],
                generation: 7,
                rhythm: Some(last),
            })
            .unwrap();
            assert_eq!(payload["bins"].as_array().unwrap().len(), 10);
            assert!(
                payload["rhythm"]["confidence"].as_f64().unwrap() > 0.7,
                "{payload}"
            );
            assert!((payload["rhythm"]["periodMs"].as_f64().unwrap() - 500.).abs() < 25.);
        }
    }

    #[test]
    fn fallback_offset() {
        let s = session("https://test.invalid", true);
        let song = Song {
            suffix: "opus".into(),
            id: "test".into(),
            ..Default::default()
        };
        let u = stream_url(&s, &song, 37.5, true);
        assert!(u.as_str().contains("timeOffset=37"));
        assert!(u.as_str().contains("format=mp3"))
    }
    #[tokio::test]
    async fn decode_and_seek() {
        // One second of PCM silence with a single isolated impulse.
        let mut wav = b"RIFF".to_vec();
        wav.extend(16036u32.to_le_bytes());
        wav.extend(b"WAVEfmt ");
        wav.extend(16u32.to_le_bytes());
        wav.extend([1, 0, 1, 0]);
        wav.extend(8000u32.to_le_bytes());
        wav.extend(16000u32.to_le_bytes());
        wav.extend([2, 0, 16, 0]);
        wav.extend(b"data");
        wav.extend(16000u32.to_le_bytes());
        wav.resize(16044, 0);
        wav[49] = 64;
        let server = mock(wav, "audio/wav");
        let s = session(&server, true);
        let song = Song {
            suffix: "wav".into(),
            id: "1".into(),
            ..Default::default()
        };
        let mut p = open(&s, &song, 0.5, false).await.unwrap();
        assert_eq!(p.decoder.sample_rate().get(), 8000);
        assert_eq!(p.decoder.next(), Some(0.));
        let server = mock(vec![0; 640], "audio/unknown");
        assert!(open(&session(&server, false), &song, 0., false)
            .await
            .is_err());
    }
}
