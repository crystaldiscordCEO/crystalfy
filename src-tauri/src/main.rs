#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod discord;
mod files;
mod friends;
mod icon;
mod island;
mod level;
#[cfg(target_os = "linux")]
mod linux;
mod update;

use std::{
    collections::HashMap,
    sync::atomic::{AtomicBool, Ordering},
    time::Duration,
};

use reqwest::header::{CONTENT_TYPE, RETRY_AFTER};
use serde::{Deserialize, Serialize};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    plugin::{self, TauriPlugin},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, RunEvent, Runtime, WindowEvent, Wry,
};

struct CloseToTray(AtomicBool);

const ALLOWED_HOSTS: [&str; 10] = [
    "api.soundcloud.com",
    "secure.soundcloud.com",
    "soundcloud.com",
    "on.soundcloud.com",
    "open.spotify.com",
    "spotify.link",
    "music.apple.com",
    "api.music.yandex.net",
    "musicbrainz.org",
    "www.youtube.com",
];

#[derive(Deserialize)]
struct NetRequest {
    url: String,
    method: String,
    headers: HashMap<String, String>,
    body: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct NetResponse {
    status: u16,
    url: String,
    content_type: String,
    retry_after: Option<String>,
    body: String,
}

#[tauri::command]
async fn net_fetch(
    client: tauri::State<'_, reqwest::Client>,
    req: NetRequest,
) -> Result<NetResponse, String> {
    let url = reqwest::Url::parse(&req.url).map_err(|_| "invalid URL".to_string())?;
    let host = url.host_str().unwrap_or_default();
    if url.scheme() != "https" || !ALLOWED_HOSTS.contains(&host) {
        return Err(format!("host {host} is not allowed"));
    }
    let method = reqwest::Method::from_bytes(req.method.as_bytes()).map_err(|e| e.to_string())?;
    let mut builder = client.request(method, url);
    for (name, value) in &req.headers {
        builder = builder.header(name, value);
    }
    if !req.body.is_empty() {
        builder = builder.body(req.body);
    }
    let res = builder.send().await.map_err(|e| e.without_url().to_string())?;
    let status = res.status().as_u16();
    let url = res.url().to_string();
    let content_type = res
        .headers()
        .get(CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default()
        .to_string();
    let retry_after = res.headers().get(RETRY_AFTER).and_then(|v| v.to_str().ok()).map(str::to_owned);
    let body = res.text().await.map_err(|e| e.without_url().to_string())?;
    Ok(NetResponse { status, url, content_type, retry_after, body })
}

#[tauri::command]
fn discord_update(discord: tauri::State<'_, discord::Discord>, presence: Option<discord::Presence>) {
    discord.send(presence);
}

#[tauri::command]
fn discord_state(discord: tauri::State<'_, discord::Discord>) -> &'static str {
    discord.state()
}

#[tauri::command]
fn set_close_to_tray(flag: tauri::State<'_, CloseToTray>, on: bool) {
    flag.0.store(on, Ordering::Relaxed);
}

#[tauri::command]
fn set_tray_tooltip(app: AppHandle, text: String) {
    if let Some(tray) = app.tray_by_id("main") {
        let text: String = text.chars().take(120).collect();
        let _ = tray.set_tooltip(Some(text));
    }
}

#[tauri::command]
fn set_tray_language(app: AppHandle, english: bool) -> Result<(), String> {
    let Some(tray) = app.tray_by_id("main") else { return Ok(()) };
    let menu = tray_menu(&app, english).map_err(|e| e.to_string())?;
    tray.set_menu(Some(menu)).map_err(|e| e.to_string())
}

#[cfg(target_os = "linux")]
#[tauri::command]
fn has_tray() -> bool {
    linux::tray_is_shown()
}

#[cfg(not(target_os = "linux"))]
#[tauri::command]
fn has_tray() -> bool {
    true
}

fn soundcloud_frame<R: Runtime>() -> TauriPlugin<R> {
    plugin::Builder::new("soundcloud-frame")
        .js_init_script_on_all_frames(include_str!("../../app/js/soundcloud-frame.js"))
        .build()
}

fn show_main(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
    }
}

fn tray_menu(app: &AppHandle, english: bool) -> tauri::Result<Menu<Wry>> {
    let words = if english {
        ["Open Crystalfy", "Previous track", "Pause or play", "Next track", "Quit"]
    } else {
        ["Открыть Crystalfy", "Предыдущий трек", "Пауза или играть", "Следующий трек", "Выйти"]
    };
    let show = MenuItem::with_id(app, "show", words[0], true, None::<&str>)?;
    let prev = MenuItem::with_id(app, "prev", words[1], true, None::<&str>)?;
    let toggle = MenuItem::with_id(app, "toggle", words[2], true, None::<&str>)?;
    let next = MenuItem::with_id(app, "next", words[3], true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", words[4], true, None::<&str>)?;
    Menu::with_items(
        app,
        &[
            &show,
            &PredefinedMenuItem::separator(app)?,
            &prev,
            &toggle,
            &next,
            &PredefinedMenuItem::separator(app)?,
            &quit,
        ],
    )
}

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let menu = tray_menu(app, false)?;
    let mut tray = TrayIconBuilder::with_id("main")
        .tooltip("Crystalfy")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => show_main(app),
            "quit" => app.exit(0),
            action => {
                let _ = app.emit("tray", action);
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

fn main() {
    #[cfg(target_os = "linux")]
    linux::prepare();

    let client = reqwest::Client::builder()
        .user_agent(concat!("Crystalfy/", env!("CARGO_PKG_VERSION"), " (+https://github.com/crystaldiscordCEO/crystalfy)"))
        .connect_timeout(Duration::from_secs(8))
        .read_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(15))
        .build()
        .expect("http client");

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            show_main(app);
        }))
        .plugin(tauri_plugin_window_state::Builder::default().with_denylist(&[island::LABEL]).build())
        .plugin(tauri_plugin_opener::init())
        .plugin(soundcloud_frame())
        .manage(client)
        .manage(discord::Discord::spawn())
        .manage(update::Pending::default())
        .manage(level::Meter::default())
        .manage(island::Island::default())
        .manage(CloseToTray(AtomicBool::new(true)))
        .setup(|app| {
            #[cfg(target_os = "linux")]
            if !linux::has_tray_library() {
                return Ok(());
            }
            build_tray(app.handle())?;
            Ok(())
        })
        .on_window_event(|win, event| {
            if win.label() != "main" {
                return;
            }
            match event {
                WindowEvent::CloseRequested { api, .. } => {
                    if win.state::<CloseToTray>().0.load(Ordering::Relaxed) && has_tray() {
                        api.prevent_close();
                        let _ = win.hide();
                    }
                }
                WindowEvent::Destroyed => island::leave(win.app_handle()),
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            net_fetch,
            friends::friend_request,
            friends::friend_respond,
            friends::friend_remove,
            friends::friends_list,
            friends::message_send,
            friends::message_history,
            friends::message_read,
            discord_update,
            discord_state,
            set_close_to_tray,
            set_tray_tooltip,
            set_tray_language,
            has_tray,
            icon::set_app_icon,
            island::island_open,
            island::island_fit,
            island::island_drag,
            island::island_close,
            island::island_player,
            files::save_file,
            files::device_name,
            level::level_start,
            level::level_stop,
            update::update_check,
            update::update_install
        ])
        .build(tauri::generate_context!())
        .expect("failed to start Crystalfy")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                app.state::<level::Meter>().stop();
            }
        });
}
