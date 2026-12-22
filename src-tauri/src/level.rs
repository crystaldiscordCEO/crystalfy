use std::{
    f32::consts::PI,
    sync::{
        atomic::{AtomicU32, Ordering},
        Arc,
    },
};

use tauri::ipc::Channel;

const SIZE: usize = 1024;
#[cfg(any(windows, test))]
const HOP: usize = 800;
const RATE: f32 = 48_000.0;
const EDGES: [f32; 13] = [
    40.0, 90.0, 150.0, 250.0, 400.0, 650.0, 1000.0, 1600.0, 2500.0, 4000.0, 6300.0, 9500.0, 15000.0,
];
const QUIET: f32 = 0.000_02;

#[derive(Default)]
pub struct Meter(Arc<AtomicU32>);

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

#[cfg(windows)]
fn listen(run: Arc<AtomicU32>, id: u32, out: Channel<Vec<u8>>) -> Result<(), Box<dyn std::error::Error>> {
    use std::collections::VecDeque;
    use wasapi::{initialize_mta, AudioClient, Direction, SampleType, StreamMode, WaveFormat};

    initialize_mta().ok()?;
    let format = WaveFormat::new(32, 32, SampleType::Float, RATE as usize, 2, None);
    let mode = StreamMode::EventsShared { autoconvert: true, buffer_duration_hns: 0 };
    let mut client = AudioClient::new_application_loopback_client(std::process::id(), true)?;
    client.initialize_client(&format, Direction::Capture, mode, None)?;
    let ready = client.set_get_eventhandle()?;
    let capture = client.get_audiocaptureclient()?;
    client.start_stream()?;

    let mut raw: VecDeque<u8> = VecDeque::new();
    let mut window = vec![0.0f32; SIZE];
    let mut fresh = 0;
    let mut gain = Gain::new();
    while run.load(Ordering::Relaxed) == id {
        if ready.wait_for_event(500).is_err() {
            continue;
        }
        while capture.get_next_packet_size()?.unwrap_or(0) > 0 {
            capture.read_from_device_to_deque(&mut raw)?;
        }
        while raw.len() >= 8 {
            let mut take = || f32::from_le_bytes(std::array::from_fn(|_| raw.pop_front().unwrap_or(0)));
            let sample = (take() + take()) / 2.0;
            window.push(sample);
            fresh += 1;
        }
        if window.len() > SIZE {
            window.drain(..window.len() - SIZE);
        }
        if fresh >= HOP {
            fresh = 0;
            out.send(gain.apply(bands(&window)))?;
        }
    }
    client.stop_stream()?;
    Ok(())
}

#[cfg(not(windows))]
fn listen(_: Arc<AtomicU32>, _: u32, _: Channel<Vec<u8>>) -> Result<(), Box<dyn std::error::Error>> {
    Err("звук слышно только в Windows".into())
}

#[tauri::command]
pub async fn level_start(meter: tauri::State<'_, Meter>, out: Channel<Vec<u8>>) -> Result<(), String> {
    let run = meter.0.clone();
    let id = run.fetch_add(1, Ordering::Relaxed) + 1;
    let (done, failed) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        if let Err(e) = listen(run, id, out) {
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
    meter.0.fetch_add(1, Ordering::Relaxed);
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
    fn quiet_music_moves_as_much_as_loud() {
        let level = |volume| Gain::new().apply(bands(&tone(60.0, volume)))[0];
        assert!(level(0.8) > 240);
        assert!(level(0.02) > 240);
        assert!(level(0.0001) > 240);
        assert_eq!(level(0.0), 0);
        assert!(HOP < SIZE);
    }
}
