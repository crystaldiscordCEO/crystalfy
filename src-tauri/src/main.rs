#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod discord;

use std::collections::HashMap;

use reqwest::header::CONTENT_TYPE;
use serde::{Deserialize, Serialize};
use tauri::Manager;

const ALLOWED_HOSTS: [&str; 4] = [
    "api.soundcloud.com",
    "secure.soundcloud.com",
    "accounts.spotify.com",
    "api.spotify.com",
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
    content_type: String,
    body: String,
}

#[tauri::command]
async fn net_fetch(
    client: tauri::State<'_, reqwest::Client>,
    req: NetRequest,
) -> Result<NetResponse, String> {
    let url = reqwest::Url::parse(&req.url).map_err(|e| e.to_string())?;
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
    let res = builder.send().await.map_err(|e| e.to_string())?;
    let status = res.status().as_u16();
    let content_type = res
        .headers()
        .get(CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default()
        .to_string();
    let body = res.text().await.map_err(|e| e.to_string())?;
    Ok(NetResponse { status, content_type, body })
}

#[tauri::command]
fn discord_update(discord: tauri::State<'_, discord::Discord>, presence: Option<discord::Presence>) {
    discord.send(presence);
}

fn main() {
    let client = reqwest::Client::builder()
        .user_agent(concat!("Crystalfy/", env!("CARGO_PKG_VERSION")))
        .build()
        .expect("http client");

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.unminimize();
                let _ = win.show();
                let _ = win.set_focus();
            }
        }))
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_opener::init())
        .manage(client)
        .manage(discord::Discord::spawn())
        .invoke_handler(tauri::generate_handler![net_fetch, discord_update])
        .run(tauri::generate_context!())
        .expect("failed to start Crystalfy");
}
