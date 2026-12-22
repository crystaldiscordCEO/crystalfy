use std::{
    sync::atomic::{AtomicU8, Ordering},
    sync::Arc,
    sync::mpsc::{self, Receiver, RecvTimeoutError, Sender},
    thread,
    time::Duration,
};

use discord_rich_presence::{
    activity::{Activity, ActivityType, Assets, Button, StatusDisplayType, Timestamps},
    DiscordIpc, DiscordIpcClient,
};
use serde::Deserialize;

#[derive(Deserialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Presence {
    pub app_id: String,
    pub title: String,
    pub artist: String,
    pub line: Option<String>,
    pub source: String,
    pub source_art: Option<String>,
    pub paused: bool,
    pub art: Option<String>,
    pub link: Option<String>,
    pub start_ms: Option<i64>,
    pub end_ms: Option<i64>,
}

pub struct Discord {
    queue: Sender<Option<Presence>>,
    link: Arc<AtomicU8>,
}

const IDLE: u8 = 0;
const ONLINE: u8 = 1;
const OFFLINE: u8 = 2;
const LOGO: &str = "https://raw.githubusercontent.com/crystaldiscordCEO/crystalfy/main/discord-assets/crystalfy.png";

impl Discord {
    pub fn spawn() -> Self {
        let (tx, rx) = mpsc::channel();
        let link = Arc::new(AtomicU8::new(IDLE));
        let shared = link.clone();
        thread::spawn(move || worker(rx, shared));
        Discord { queue: tx, link }
    }

    pub fn send(&self, presence: Option<Presence>) {
        let _ = self.queue.send(presence);
    }

    pub fn state(&self) -> &'static str {
        match self.link.load(Ordering::Relaxed) {
            ONLINE => "online",
            OFFLINE => "offline",
            _ => "idle",
        }
    }
}

fn fit(text: &str) -> String {
    let mut s: String = text.chars().take(120).collect();
    while s.chars().count() < 2 {
        s.push(' ');
    }
    s
}

fn is_web(url: &Option<String>) -> Option<&str> {
    url.as_deref().filter(|u| u.starts_with("https://") && u.len() <= 256)
}

fn captions(p: &Presence) -> (String, String) {
    let from = if p.paused { "пауза".to_string() } else { format!("через {}", p.source) };
    match p.line.as_deref().map(str::trim).filter(|l| !l.is_empty()) {
        Some(line) => (fit(&format!("♪ {line}")), fit(&format!("{} · {from}", p.artist))),
        None => (fit(&p.artist), fit(&from)),
    }
}

fn apply(client: &mut DiscordIpcClient, p: &Presence) -> bool {
    let details = fit(&p.title);
    let (state, large_text) = captions(p);
    let small_text = fit(&p.source);
    let mut assets = Assets::new()
        .large_image(is_web(&p.art).unwrap_or(LOGO))
        .large_text(&large_text);
    if let Some(icon) = is_web(&p.source_art) {
        assets = assets.small_image(icon).small_text(&small_text);
    }
    if let Some(link) = is_web(&p.link) {
        assets = assets.large_url(link);
    }
    let mut activity = Activity::new()
        .name("Crystalfy")
        .activity_type(ActivityType::Listening)
        .status_display_type(StatusDisplayType::Details)
        .details(&details)
        .state(&state)
        .assets(assets);
    if let (Some(start), Some(end)) = (p.start_ms, p.end_ms) {
        activity = activity.timestamps(Timestamps::new().start(start).end(end));
    }
    if let Some(link) = is_web(&p.link) {
        activity = activity.buttons(vec![Button::new(format!("Открыть в {}", p.source), link)]);
    }
    client.set_activity(activity).is_ok()
}

fn worker(rx: Receiver<Option<Presence>>, link: Arc<AtomicU8>) {
    let mut client: Option<(String, DiscordIpcClient)> = None;
    let mut wanted: Option<Presence> = None;
    let mut synced = true;
    loop {
        match rx.recv_timeout(Duration::from_secs(if synced { 3600 } else { 15 })) {
            Ok(next) => wanted = next,
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => break,
        }
        while let Ok(next) = rx.try_recv() {
            wanted = next;
        }
        synced = match &wanted {
            None => {
                if let Some((_, c)) = client.as_mut() {
                    let _ = c.clear_activity();
                }
                link.store(IDLE, Ordering::Relaxed);
                true
            }
            Some(p) => {
                if client.as_ref().map(|(id, _)| id != &p.app_id).unwrap_or(true) {
                    if let Some((_, mut old)) = client.take() {
                        let _ = old.close();
                    }
                    let mut fresh = DiscordIpcClient::new(&p.app_id);
                    if fresh.connect().is_ok() {
                        client = Some((p.app_id.clone(), fresh));
                    }
                }
                let ok = client.as_mut().map(|(_, c)| apply(c, p)).unwrap_or(false);
                if !ok {
                    if let Some((_, mut c)) = client.take() {
                        let _ = c.close();
                    }
                }
                link.store(if ok { ONLINE } else { OFFLINE }, Ordering::Relaxed);
                ok
            }
        };
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample(line: Option<&str>, paused: bool) -> Presence {
        Presence {
            app_id: "1".into(),
            title: "Трек".into(),
            artist: "Артист".into(),
            line: line.map(Into::into),
            source: "SoundCloud".into(),
            source_art: None,
            paused,
            art: None,
            link: None,
            start_ms: None,
            end_ms: None,
        }
    }

    #[test]
    fn shows_line_artist_and_source() {
        assert_eq!(captions(&sample(Some("строка"), false)), ("♪ строка".into(), "Артист · через SoundCloud".into()));
        assert_eq!(captions(&sample(Some("  "), false)), ("Артист".into(), "через SoundCloud".into()));
        assert_eq!(captions(&sample(None, true)), ("Артист".into(), "пауза".into()));
    }

    #[test]
    fn keeps_text_within_limits() {
        assert_eq!(fit("я").chars().count(), 2);
        assert_eq!(fit(&"я".repeat(300)).chars().count(), 120);
    }
}
