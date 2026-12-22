use std::sync::Mutex;

use serde::Deserialize;
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, Url, WebviewUrl, WebviewWindowBuilder};

pub const LABEL: &str = "site";
const PICKER: &str = include_str!("picker.js");
const HOMES: [&str; 3] = ["soundcloud.com", "www.youtube.com", "open.spotify.com"];
const ROOTS: [&str; 6] = [
    "soundcloud.com",
    "youtube.com",
    "spotify.com",
    "accounts.google.com",
    "appleid.apple.com",
    "www.facebook.com",
];

#[derive(Deserialize, Clone, Copy)]
pub struct Area {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

#[derive(Default)]
pub struct Dock(Mutex<Option<Area>>);

fn placed(area: Area, origin: PhysicalPosition<i32>, scale: f64) -> (PhysicalPosition<i32>, PhysicalSize<u32>) {
    let px = |v: f64| (v * scale).round();
    (
        PhysicalPosition::new(origin.x + px(area.x) as i32, origin.y + px(area.y) as i32),
        PhysicalSize::new(px(area.width).max(1.0) as u32, px(area.height).max(1.0) as u32),
    )
}

pub fn follow(app: &AppHandle) {
    let Some(area) = *app.state::<Dock>().0.lock().unwrap() else { return };
    let (Some(main), Some(win)) = (app.get_webview_window("main"), app.get_webview_window(LABEL)) else { return };
    if let (Ok(origin), Ok(scale)) = (main.inner_position(), main.scale_factor()) {
        let (at, size) = placed(area, origin, scale);
        let _ = win.set_size(size);
        let _ = win.set_position(at);
    }
}

fn is_allowed(url: &Url) -> bool {
    let host = url.host_str().unwrap_or_default();
    url.scheme() == "about"
        || url.scheme() == "https"
            && ROOTS.iter().any(|root| host.strip_suffix(root).is_some_and(|sub| sub.is_empty() || sub.ends_with('.')))
}

fn is_home(url: &Url) -> bool {
    url.scheme() == "https" && url.host_str().is_some_and(|host| HOMES.contains(&host))
}

#[tauri::command]
pub async fn site_open(app: AppHandle, url: String, title: String, area: Area) -> Result<(), String> {
    let url = Url::parse(&url).map_err(|e| e.to_string())?;
    if !is_home(&url) {
        return Err("эту страницу внутри плеера открыть нельзя".into());
    }
    if let Some(win) = app.get_webview_window(LABEL) {
        return win.navigate(url).map_err(|e| e.to_string());
    }
    *app.state::<Dock>().0.lock().unwrap() = Some(area);
    let main = app.get_webview_window("main").ok_or("нет главного окна")?;
    let mut builder = WebviewWindowBuilder::new(&app, LABEL, WebviewUrl::External(url))
        .title(title)
        .inner_size(area.width, area.height)
        .decorations(false)
        .resizable(false)
        .shadow(false)
        .skip_taskbar(true)
        .focused(false)
        .visible(false)
        .initialization_script(PICKER)
        .on_navigation(is_allowed)
        .parent(&main)
        .map_err(|e| e.to_string())?;
    let args = app.config().app.windows.first().and_then(|w| w.additional_browser_args.as_deref());
    if let Some(args) = args {
        builder = builder.additional_browser_args(args);
    }
    let win = builder.build().map_err(|e| e.to_string())?;
    follow(&app);
    win.show().map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn site_place(app: AppHandle, area: Option<Area>) {
    let Some(win) = app.get_webview_window(LABEL) else { return };
    if area.is_none() {
        let _ = win.hide();
        return;
    }
    *app.state::<Dock>().0.lock().unwrap() = area;
    follow(&app);
    let _ = win.show();
}

#[tauri::command]
pub async fn site_url(app: AppHandle) -> Option<String> {
    app.get_webview_window(LABEL)?.url().ok().map(String::from)
}

#[tauri::command]
pub async fn site_close(app: AppHandle) {
    if let Some(win) = app.get_webview_window(LABEL) {
        let _ = win.destroy();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn docks_over_the_results() {
        let area = Area { x: 100.0, y: 50.0, width: 400.0, height: 300.0 };
        let (at, size) = placed(area, PhysicalPosition::new(-20, 10), 1.5);
        assert_eq!((at.x, at.y), (130, 85));
        assert_eq!((size.width, size.height), (600, 450));
    }

    #[test]
    fn keeps_navigation_on_music_sites() {
        let ok = |s: &str| is_allowed(&Url::parse(s).unwrap());
        assert!(ok("https://soundcloud.com/search?q=1"));
        assert!(ok("https://secure.soundcloud.com/signin"));
        assert!(ok("https://consent.youtube.com/m"));
        assert!(ok("https://accounts.spotify.com/login"));
        assert!(!ok("http://soundcloud.com/"));
        assert!(!ok("https://evilsoundcloud.com/"));
        assert!(!ok("https://soundcloud.com.evil.com/"));
        assert!(!ok("file:///C:/Windows"));
    }

    #[test]
    fn opens_only_known_homes() {
        let ok = |s: &str| is_home(&Url::parse(s).unwrap());
        assert!(ok("https://open.spotify.com/search/a/tracks"));
        assert!(ok("https://www.youtube.com/results?search_query=a"));
        assert!(!ok("https://accounts.google.com/"));
    }
}
