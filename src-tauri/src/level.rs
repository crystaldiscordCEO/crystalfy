use std::{
    f32::consts::PI,
    sync::{
        atomic::{AtomicU32, Ordering},
        Arc,
    },
};
#[cfg(target_os = "linux")]
use std::{
    io::Read,
    process::{Child, Command, Stdio},
    sync::Mutex,
};

use tauri::ipc::Channel;

const SIZE: usize = 1024;
const HOP: usize = 800;
const RATE: f32 = 48_000.0;
const EDGES: [f32; 13] = [
    40.0, 90.0, 150.0, 250.0, 400.0, 650.0, 1000.0, 1600.0, 2500.0, 4000.0, 6300.0, 9500.0, 15000.0,
];
const QUIET: f32 = 0.000_02;

#[derive(Default)]
pub struct Meter {
    run: Arc<AtomicU32>,
    #[cfg(target_os = "linux")]
    recorder: Arc<Mutex<Option<Child>>>,
}

impl Meter {
    pub fn stop(&self) {
        self.run.fetch_add(1, Ordering::Relaxed);
        #[cfg(target_os = "linux")]
        hush(&self.recorder);
    }
}

fn spectrum(samples: &[f32]) -> Vec<f32> {
    let mut re: Vec<f32> = (0..SIZE)
        .map(|i| samples[i] * (0.5 - 0.5 * (2.0 * PI * i as f32 / SIZE as f32).cos()))
        .collect();
    let mut im = vec![0.0f32; SIZE];
    let bits = SIZE.trailing_zeros();
    for i in 0..SIZE {
        let j = i.reverse_bits() >> (usize::BITS - bits);
        if i < j {
            re.swap(i, j);
        }
    }
    let mut len = 2;
    while len <= SIZE {
        let step = -2.0 * PI / len as f32;
        for start in (0..SIZE).step_by(len) {
            for k in 0..len / 2 {
                let (sin, cos) = (step * k as f32).sin_cos();
                let (a, b) = (start + k, start + k + len / 2);
                let (tr, ti) = (re[b] * cos - im[b] * sin, re[b] * sin + im[b] * cos);
                re[b] = re[a] - tr;
                im[b] = im[a] - ti;
                re[a] += tr;
                im[a] += ti;
            }
        }
        len *= 2;
    }
    (0..SIZE / 2).map(|i| (re[i] * re[i] + im[i] * im[i]).sqrt() * 4.0 / SIZE as f32).collect()
}

fn bands(samples: &[f32]) -> [f32; 12] {
    let bins = spectrum(samples);
    let at = |hz: f32| ((hz * SIZE as f32 / RATE).round() as usize).clamp(1, SIZE / 2 - 1);
    std::array::from_fn(|i| {
        let from = at(EDGES[i]);
        let to = at(EDGES[i + 1]).max(from + 1);
        bins[from..to].iter().copied().fold(0.0, f32::max)
    })
}

struct Gain([f32; 12]);

impl Gain {
    fn new() -> Self {
        Self([QUIET; 12])
    }

    fn apply(&mut self, bands: [f32; 12]) -> Vec<u8> {
        let loudest = bands.iter().copied().fold(QUIET, f32::max);
        bands
            .iter()
            .zip(&mut self.0)
            .map(|(v, top)| {
                *top = v.max(*top * 0.9965).max(loudest * 0.08).max(QUIET);
                ((v / *top).powf(0.8) * 255.0) as u8
            })
            .collect()
    }
}

struct Ear {
    window: Vec<f32>,
    fresh: usize,
    gain: Gain,
}

impl Ear {
    fn new() -> Self {
        Self { window: vec![0.0; SIZE], fresh: 0, gain: Gain::new() }
    }

    fn hear(&mut self, sample: f32) -> Option<Vec<u8>> {
        self.window.push(sample);
        self.fresh += 1;
        if self.fresh < HOP {
            return None;
        }
        self.fresh = 0;
        self.window.drain(..self.window.len() - SIZE);
        Some(self.gain.apply(bands(&self.window)))
    }
}

#[cfg(windows)]
fn listen(run: Arc<AtomicU32>, id: u32, out: Channel<Vec<u8>>, source: u32) -> Result<(), Box<dyn std::error::Error>> {
    use std::collections::VecDeque;
    use wasapi::{initialize_mta, AudioClient, Direction, SampleType, StreamMode, WaveFormat};

    initialize_mta().ok()?;
    let format = WaveFormat::new(32, 32, SampleType::Float, RATE as usize, 2, None);
    let mode = StreamMode::EventsShared { autoconvert: true, buffer_duration_hns: 0 };
    let mut client = AudioClient::new_application_loopback_client(source, true)?;
    client.initialize_client(&format, Direction::Capture, mode, None)?;
    let ready = client.set_get_eventhandle()?;
    let capture = client.get_audiocaptureclient()?;
    client.start_stream()?;

    let mut raw: VecDeque<u8> = VecDeque::new();
    let mut ear = Ear::new();
    while run.load(Ordering::Relaxed) == id {
        if ready.wait_for_event(500).is_err() {
            continue;
        }
        while capture.get_next_packet_size()?.unwrap_or(0) > 0 {
            capture.read_from_device_to_deque(&mut raw)?;
        }
        while raw.len() >= 8 {
            let mut take = || f32::from_le_bytes(std::array::from_fn(|_| raw.pop_front().unwrap_or(0)));
            if let Some(bands) = ear.hear((take() + take()) / 2.0) {
                out.send(bands)?;
            }
        }
    }
    client.stop_stream()?;
    Ok(())
}

#[cfg(windows)]
async fn sound_source(window: &tauri::WebviewWindow) -> u32 {
    let (tell, told) = std::sync::mpsc::channel();
    let asked = window.with_webview(move |view| {
        let mut id = 0;
        let found = unsafe { view.controller().CoreWebView2().and_then(|web| web.BrowserProcessId(&mut id)) };
        let _ = tell.send(found.ok().map(|_| id));
    });
    let heard = match asked {
        Ok(()) => tauri::async_runtime::spawn_blocking(move || told.recv_timeout(std::time::Duration::from_millis(800)))
            .await
            .ok()
            .and_then(Result::ok)
            .flatten(),
        Err(_) => None,
    };
    heard.filter(|id| *id != 0).unwrap_or_else(std::process::id)
}

#[cfg(target_os = "linux")]
fn hush(recorder: &Mutex<Option<Child>>) {
    if let Some(mut child) = recorder.lock().unwrap().take() {
        let _ = child.kill();
        let _ = child.wait();
    }
}

#[cfg(target_os = "linux")]
fn listen(
    run: Arc<AtomicU32>,
    id: u32,
    out: Channel<Vec<u8>>,
    recorder: Arc<Mutex<Option<Child>>>,
) -> Result<(), Box<dyn std::error::Error>> {
    hush(&recorder);
    let mut child = Command::new("parec")
        .args(["--device=@DEFAULT_MONITOR@", "--format=float32le", "--rate=48000", "--channels=1", "--latency-msec=30"])
        .args(["--client-name=Crystalfy", "--stream-name=beat"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()?;
    let mut sound = child.stdout.take().ok_or("нет звука")?;
    *recorder.lock().unwrap() = Some(child);

    let mut ear = Ear::new();
    let mut raw = [0u8; 4];
    let mut sound = std::io::BufReader::with_capacity(4 * HOP, &mut sound);
    while run.load(Ordering::Relaxed) == id {
        if let Err(e) = sound.read_exact(&mut raw) {
            return if run.load(Ordering::Relaxed) == id { Err(e.into()) } else { Ok(()) };
        }
        if let Some(bands) = ear.hear(f32::from_le_bytes(raw)) {
            out.send(bands)?;
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn level_start(window: tauri::WebviewWindow, meter: tauri::State<'_, Meter>, out: Channel<Vec<u8>>) -> Result<(), String> {
    let run = meter.run.clone();
    let id = run.fetch_add(1, Ordering::Relaxed) + 1;
    #[cfg(target_os = "linux")]
    let recorder = meter.recorder.clone();
    #[cfg(target_os = "linux")]
    drop(window);
    #[cfg(windows)]
    let source = sound_source(&window).await;
    let (done, failed) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        #[cfg(windows)]
        let heard = listen(run, id, out, source);
        #[cfg(target_os = "linux")]
        let heard = listen(run, id, out, recorder);
        if let Err(e) = heard {
            let _ = done.send(e.to_string());
        }
    });
    tauri::async_runtime::spawn_blocking(move || failed.recv_timeout(std::time::Duration::from_millis(700)))
        .await
        .map_err(|e| e.to_string())?
        .map_or(Ok(()), Err)
}

#[tauri::command]
pub fn level_stop(meter: tauri::State<'_, Meter>) {
    meter.stop();
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tone(hz: f32, volume: f32) -> Vec<f32> {
        (0..SIZE).map(|i| (2.0 * PI * hz * i as f32 / RATE).sin() * volume).collect()
    }

    #[test]
    fn finds_the_right_band() {
        for (hz, band) in [(60.0, 0), (320.0, 3), (3000.0, 8), (12000.0, 11)] {
            let found = bands(&tone(hz, 0.5));
            let top = (0..12).max_by(|a, b| found[*a].total_cmp(&found[*b])).unwrap();
            assert_eq!(top, band, "{hz}");
        }
    }

    #[test]
    fn the_ear_speaks_once_per_hop() {
        let mut ear = Ear::new();
        let wave = (0..2 * SIZE).map(|i| (2.0 * PI * 60.0 * i as f32 / RATE).sin() * 0.5);
        let said: Vec<Vec<u8>> = wave.filter_map(|s| ear.hear(s)).collect();
        assert_eq!(said.len(), 2 * SIZE / HOP);
        assert!(said.iter().all(|bands| bands.len() == 12));
        assert!(said[1][0] > 240);
    }

    #[test]
    fn quiet_music_moves_as_much_as_loud() {
        let level = |volume| Gain::new().apply(bands(&tone(60.0, volume)))[0];
        assert!(level(0.8) > 240);
        assert!(level(0.02) > 240);
        assert!(level(0.0001) > 240);
        assert_eq!(level(0.0), 0);
        assert!(HOP < SIZE);
    }
}
