use std::{env, sync::Mutex};

use crystalfy_updater::{check, download, Kind, Release, FEED};
use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

#[derive(Default)]
pub struct Pending(Mutex<Option<Release>>);

#[derive(Serialize)]
pub struct Offer {
    version: String,
    notes: String,
}

#[cfg(windows)]
fn kind() -> Result<Kind, String> {
    Ok(Kind::Setup)
}

#[cfg(target_os = "linux")]
fn kind() -> Result<Kind, String> {
    crate::linux::kind(&env::current_exe().map_err(|e| e.to_string())?)
}

#[tauri::command]
pub async fn update_check(
    client: State<'_, reqwest::Client>,
    pending: State<'_, Pending>,
) -> Result<Option<Offer>, String> {
    let found = check(&client, FEED, kind()?, env!("CARGO_PKG_VERSION")).await?;
    let offer = found.as_ref().map(|r| Offer { version: r.version.clone(), notes: r.notes.clone() });
    *pending.0.lock().unwrap() = found;
    Ok(offer)
}

#[tauri::command]
pub async fn update_install(
    app: AppHandle,
    client: State<'_, reqwest::Client>,
    pending: State<'_, Pending>,
) -> Result<(), String> {
    let release = pending.0.lock().unwrap().clone().ok_or("обновлений нет")?;
    let progress = |part: f64| {
        let _ = app.emit("update-progress", part);
    };
    install(&app, &client, &release, progress).await?;
    app.exit(0);
    Ok(())
}

#[cfg(windows)]
async fn install(
    _: &AppHandle,
    client: &reqwest::Client,
    release: &Release,
    progress: impl FnMut(f64),
) -> Result<(), String> {
    let dir = env::temp_dir().join("crystalfy-update");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let setup = dir.join(Kind::Setup.file());
    download(client, FEED, release, &setup, progress).await?;
    std::process::Command::new(&setup)
        .args(["--silent", "--relaunch"])
        .current_dir(&dir)
        .spawn()
        .map(drop)
        .map_err(|e| e.to_string())
}

#[cfg(target_os = "linux")]
async fn install(
    app: &AppHandle,
    client: &reqwest::Client,
    release: &Release,
    progress: impl FnMut(f64),
) -> Result<(), String> {
    use crate::linux;
    use tauri::Manager;

    let exe = env::current_exe().map_err(|e| e.to_string())?;
    let kind = linux::kind(&exe)?;
    let cache = app.path().app_cache_dir().map_err(|e| e.to_string())?;
    let file = linux::shelf(kind, &exe, &cache)?;
    download(client, FEED, release, &file, progress).await?;
    tauri::async_runtime::spawn_blocking(move || {
        linux::install(kind, &file, &exe)?;
        linux::relaunch(&exe)
    })
    .await
    .map_err(|e| e.to_string())?
}
