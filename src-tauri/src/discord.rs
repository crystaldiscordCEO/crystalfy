use std::{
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
    pub source: String,
    pub source_key: String,
    pub art: Option<String>,
    pub link: Option<String>,
    pub start_ms: Option<i64>,
    pub end_ms: Option<i64>,
}

pub struct Discord(Sender<Option<Presence>>);

impl Discord {
    pub fn spawn() -> Self {
        let (tx, rx) = mpsc::channel();
        thread::spawn(move || worker(rx));
        Discord(tx)
    }

    pub fn send(&self, presence: Option<Presence>) {
        let _ = self.0.send(presence);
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

fn apply(client: &mut DiscordIpcClient, p: &Presence) -> bool {
    let details = fit(&p.title);
    let state = fit(&format!("{} · {}", p.artist, p.source));
    let large_text = fit(&format!("Crystalfy · {}", p.source));
    let small_text = fit(&p.source);
    let mut assets = Assets::new()
        .large_image(is_web(&p.art).unwrap_or("crystalfy"))
        .large_text(&large_text)
        .small_image(&p.source_key)
        .small_text(&small_text);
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

fn worker(rx: Receiver<Option<Presence>>) {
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
                ok
            }
        };
    }
}
