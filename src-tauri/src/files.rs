use std::path::{Path, PathBuf};

use tauri::{
    ipc::{InvokeBody, Request},
    AppHandle, Manager,
};

fn tidy(name: &str) -> Option<&str> {
    let plain = name.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c));
    let known = [".png", ".json"].iter().any(|end| name.len() > end.len() && name.ends_with(end));
    (plain && known && name.len() <= 80 && !name.starts_with('.')).then_some(name)
}

fn free_spot(dir: &Path, name: &str) -> PathBuf {
    let (stem, end) = name.rsplit_once('.').unwrap_or((name, ""));
    let mut spot = dir.join(name);
    let mut n = 2;
    while spot.exists() {
        spot = dir.join(format!("{stem}-{n}.{end}"));
        n += 1;
    }
    spot
}

#[tauri::command]
pub async fn save_file(app: AppHandle, request: Request<'_>) -> Result<String, String> {
    let name = request.headers().get("name").and_then(|v| v.to_str().ok()).and_then(tidy).ok_or("имя файла")?;
    let InvokeBody::Raw(data) = request.body() else {
        return Err("пустой файл".into());
    };
    let dir = app.path().download_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let spot = free_spot(&dir, name);
    std::fs::write(&spot, data).map_err(|e| e.to_string())?;
    Ok(spot.display().to_string())
}

#[tauri::command]
pub fn device_name() -> String {
    ["COMPUTERNAME", "HOSTNAME"]
        .iter()
        .find_map(|key| std::env::var(key).ok())
        .or_else(|| std::fs::read_to_string("/proc/sys/kernel/hostname").ok())
        .map(|name| name.trim().to_string())
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn takes_only_plain_names() {
        assert_eq!(tidy("crystalfy-2026-12-all.png"), Some("crystalfy-2026-12-all.png"));
        assert_eq!(tidy("copy.json"), Some("copy.json"));
        for bad in ["", ".png", "../a.png", "a/b.png", "a\\b.png", "a.exe", "a.png.exe", ".a.png", "C:a.png", "песня.png"] {
            assert_eq!(tidy(bad), None, "{bad}");
        }
        assert_eq!(tidy(&format!("{}.png", "a".repeat(90))), None);
    }

    #[test]
    fn never_overwrites_a_file() {
        let dir = std::env::temp_dir().join(format!("crystalfy-files-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        assert_eq!(free_spot(&dir, "a.png"), dir.join("a.png"));
        std::fs::write(dir.join("a.png"), b"1").unwrap();
        assert_eq!(free_spot(&dir, "a.png"), dir.join("a-2.png"));
        std::fs::write(dir.join("a-2.png"), b"2").unwrap();
        assert_eq!(free_spot(&dir, "a.png"), dir.join("a-3.png"));
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
