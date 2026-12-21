use std::{env, fs, process::Command, sync::Mutex};

use crystalfy_updater::{check, download, Release, RELEASES, SETUP};
use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

#[derive(Default)]
pub struct Pending(Mutex<Option<Release>>);

#[derive(Serialize)]
pub struct Offer {
    version: String,
    notes: String,
}

#[tauri::command]
pub async fn update_check(
    client: State<'_, reqwest::Client>,
    pending: State<'_, Pending>,
) -> Result<Option<Offer>, String> {
    let found = check(&client, RELEASES, env!("CARGO_PKG_VERSION")).await?;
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
    let dir = env::temp_dir().join("crystalfy-update");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let setup = dir.join(SETUP);
    download(&client, RELEASES, &release, &setup, |part| {
        let _ = app.emit("update-progress", part);
    })
    .await?;
    Command::new(&setup)
        .args(["--silent", "--relaunch"])
        .current_dir(&dir)
        .spawn()
        .map_err(|e| e.to_string())?;
    app.exit(0);
    Ok(())
}
