#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod system;

use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    thread,
    time::{Duration, Instant},
};

use serde::Serialize;
use tauri::{AppHandle, Emitter};
use tauri_plugin_dialog::DialogExt;

const PAYLOAD: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/payload.bin"));
const LOADER: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/loader.bin"));
const PAYLOAD_SIZE: &str = env!("CRYSTALFY_PAYLOAD_SIZE");
const APP_EXE: &str = "Crystalfy.exe";
const LOADER_DLL: &str = "WebView2Loader.dll";
const UNINSTALL_EXE: &str = "Uninstall Crystalfy.exe";
const MIN_INSTALL_TIME: Duration = Duration::from_millis(2600);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SetupInfo {
    mode: &'static str,
    version: &'static str,
    install_dir: String,
    installed_version: Option<String>,
    size_mb: f64,
}

#[derive(Serialize, Clone)]
struct Progress {
    pct: f64,
    label: &'static str,
}

fn flag(name: &str) -> bool {
    std::env::args().any(|a| a == name)
}

fn uninstall_mode() -> bool {
    flag("--uninstall")
}

fn default_dir() -> PathBuf {
    system::installed_location().unwrap_or_else(|| {
        dirs::data_local_dir()
            .unwrap_or_else(std::env::temp_dir)
            .join("Programs")
            .join("Crystalfy")
    })
}

fn report(app: Option<&AppHandle>, pct: f64, label: &'static str) {
    if let Some(app) = app {
        let _ = app.emit("progress", Progress { pct, label });
    }
}

#[tauri::command]
fn info() -> SetupInfo {
    SetupInfo {
        mode: if uninstall_mode() { "uninstall" } else { "install" },
        version: env!("CARGO_PKG_VERSION"),
        install_dir: default_dir().display().to_string(),
        installed_version: system::installed_version(),
        size_mb: PAYLOAD_SIZE.parse::<f64>().unwrap_or(0.0) / 1_048_576.0,
    }
}

#[tauri::command]
async fn pick_dir(app: AppHandle, current: String) -> Option<String> {
    let start = PathBuf::from(&current);
    let picked = app
        .dialog()
        .file()
        .set_directory(start.parent().unwrap_or(&start))
        .blocking_pick_folder()?;
    let path = picked.into_path().ok()?;
    let path = if path.ends_with("Crystalfy") { path } else { path.join("Crystalfy") };
    Some(path.display().to_string())
}

fn write_payload(app: Option<&AppHandle>, target: &Path, started: Instant) -> Result<(), String> {
    let bytes = miniz_oxide::inflate::decompress_to_vec(PAYLOAD).map_err(|e| format!("{e:?}"))?;
    if bytes.is_empty() {
        return Err("Установщик собран без приложения".into());
    }
    let tmp = target.with_extension("new");
    let mut file = fs::File::create(&tmp).map_err(|e| e.to_string())?;
    let chunks = 120;
    let chunk = bytes.len().div_ceil(chunks);
    let budget = if app.is_some() { MIN_INSTALL_TIME.mul_f64(0.7) } else { Duration::ZERO };
    for (i, part) in bytes.chunks(chunk).enumerate() {
        file.write_all(part).map_err(|e| e.to_string())?;
        let done = (i + 1) as f64 / chunks as f64;
        report(app, 12.0 + done * 68.0, "Распаковываем Crystalfy");
        let target_time = budget.mul_f64(done);
        let elapsed = started.elapsed();
        if elapsed < target_time {
            thread::sleep(target_time - elapsed);
        }
    }
    file.sync_all().map_err(|e| e.to_string())?;
    drop(file);
    let mut attempt = 0;
    loop {
        match fs::rename(&tmp, target) {
            Ok(()) => return Ok(()),
            Err(_) if attempt < 15 => {
                attempt += 1;
                thread::sleep(Duration::from_millis(200));
            }
            Err(e) => {
                let _ = fs::remove_file(&tmp);
                return Err(format!("Не получилось заменить Crystalfy.exe, закрой плеер и попробуй ещё раз ({e})"));
            }
        }
    }
}

fn run_install(app: Option<&AppHandle>, dir: &Path, shortcuts: Option<(bool, bool)>) -> Result<(), String> {
    let started = Instant::now();
    let min_time = if app.is_some() { MIN_INSTALL_TIME } else { Duration::ZERO };
    report(app, 2.0, "Готовим место");
    system::close_running(APP_EXE);
    fs::create_dir_all(dir).map_err(|e| format!("Нет доступа к папке: {e}"))?;
    thread::sleep(Duration::from_millis(350));
    report(app, 10.0, "Распаковываем Crystalfy");

    let exe = dir.join(APP_EXE);
    write_payload(app, &exe, started)?;
    let loader = miniz_oxide::inflate::decompress_to_vec(LOADER).map_err(|e| format!("{e:?}"))?;
    let me = std::env::current_exe().map_err(|e| e.to_string())?;
    if !loader.is_empty() && me.parent() != Some(dir) {
        fs::write(dir.join(LOADER_DLL), &loader).map_err(|e| e.to_string())?;
    }

    report(app, 84.0, "Создаём ярлыки");
    let uninstaller = dir.join(UNINSTALL_EXE);
    if me != uninstaller {
        fs::copy(&me, &uninstaller).map_err(|e| e.to_string())?;
    }
    if let Some((desktop, start_menu)) = shortcuts {
        system::shortcuts(&exe, desktop, start_menu)?;
    }
    thread::sleep(Duration::from_millis(300));

    report(app, 94.0, "Регистрируем в Windows");
    system::register(dir, &exe, &uninstaller, env!("CARGO_PKG_VERSION"))?;
    let left = min_time.saturating_sub(started.elapsed());
    thread::sleep(left);
    report(app, 100.0, "Готово");
    Ok(())
}

#[tauri::command]
async fn install(app: AppHandle, dir: String, desktop: bool, start_menu: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || run_install(Some(&app), Path::new(&dir), Some((desktop, start_menu))))
        .await
        .map_err(|e| e.to_string())?
}

fn run_uninstall(app: Option<&AppHandle>, wipe_data: bool) -> Result<(), String> {
    let started = Instant::now();
    let dir = system::installed_location()
        .or_else(|| std::env::current_exe().ok()?.parent().map(Path::to_path_buf))
        .ok_or("Crystalfy не найден")?;
    report(app, 8.0, "Закрываем Crystalfy");
    system::close_running(APP_EXE);
    thread::sleep(Duration::from_millis(500));
    report(app, 30.0, "Убираем ярлыки");
    system::remove_shortcuts();
    thread::sleep(Duration::from_millis(500));
    report(app, 55.0, "Удаляем файлы");
    let _ = fs::remove_file(dir.join(APP_EXE));
    if wipe_data {
        if let Some(data) = dirs::data_local_dir() {
            let _ = fs::remove_dir_all(data.join("app.crystalfy.player"));
        }
    }
    thread::sleep(Duration::from_millis(600));
    report(app, 85.0, "Чистим реестр");
    system::unregister();
    thread::sleep(MIN_INSTALL_TIME.saturating_sub(started.elapsed()));
    report(app, 100.0, "Готово");
    Ok(())
}

#[tauri::command]
async fn uninstall(app: AppHandle, wipe_data: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || run_uninstall(Some(&app), wipe_data))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn launch(dir: String) -> Result<(), String> {
    system::spawn_detached(&Path::new(&dir).join(APP_EXE))
}

#[tauri::command]
fn finish(app: AppHandle) {
    if uninstall_mode() {
        if let Ok(me) = std::env::current_exe() {
            if let Some(dir) = me.parent() {
                system::delete_after_exit(dir);
            }
        }
    }
    app.exit(0);
}

fn run_silent() -> Result<(), String> {
    if uninstall_mode() {
        run_uninstall(None, flag("--wipe"))?;
        if let Some(dir) = std::env::current_exe().ok().as_deref().and_then(Path::parent) {
            system::delete_after_exit(dir);
        }
        return Ok(());
    }
    let dir = default_dir();
    if !flag("--relaunch") {
        return run_install(None, &dir, Some((true, true)));
    }
    let result = run_install(None, &dir, None);
    let started = system::spawn_detached(&dir.join(APP_EXE));
    result.and(started)
}

fn main() {
    if flag("--silent") {
        std::process::exit(if run_silent().is_ok() { 0 } else { 1 });
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![info, pick_dir, install, uninstall, launch, finish])
        .run(tauri::generate_context!())
        .expect("failed to start Crystalfy Setup");
}
