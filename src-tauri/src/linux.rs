use std::{
    env, fs,
    os::unix::fs::PermissionsExt,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::LazyLock,
};

use crystalfy_updater::Kind;
use gio::prelude::*;

const PACKAGED: &str = "/usr/bin/crystalfy";
const DPKG_LIST: &str = "/var/lib/dpkg/info/crystalfy.list";
const NVIDIA: &str = "/proc/driver/nvidia/version";
const RENDERING: [&str; 3] = [
    "WEBKIT_DISABLE_DMABUF_RENDERER",
    "WEBKIT_DISABLE_COMPOSITING_MODE",
    "__NV_DISABLE_EXPLICIT_SYNC",
];
const TRAY_LIBRARIES: [&str; 2] = ["libayatana-appindicator3.so.1", "libappindicator3.so.1"];

static TRAY_LIBRARY: LazyLock<bool> = LazyLock::new(|| {
    TRAY_LIBRARIES.iter().any(|name| match unsafe { libloading::Library::new(*name) } {
        Ok(library) => {
            std::mem::forget(library);
            true
        }
        Err(_) => false,
    })
});

fn calmer(nvidia: bool, told: impl Fn(&str) -> bool) -> bool {
    nvidia && !RENDERING.iter().any(|key| told(key))
}

pub fn prepare() {
    if calmer(Path::new(NVIDIA).exists(), |key| env::var_os(key).is_some()) {
        env::set_var(RENDERING[0], "1");
    }
}

pub fn has_tray_library() -> bool {
    *TRAY_LIBRARY
}

pub fn tray_is_shown() -> bool {
    has_tray_library() && has_tray_host().unwrap_or(false)
}

fn has_tray_host() -> Option<bool> {
    let bus = gio::bus_get_sync(gio::BusType::Session, gio::Cancellable::NONE).ok()?;
    bus.call_sync(
        Some("org.freedesktop.DBus"),
        "/org/freedesktop/DBus",
        "org.freedesktop.DBus",
        "NameHasOwner",
        Some(&("org.kde.StatusNotifierWatcher",).to_variant()),
        None,
        gio::DBusCallFlags::NONE,
        1000,
        gio::Cancellable::NONE,
    )
    .ok()?
    .child_value(0)
    .get()
}

fn kind_of(exe: &Path, dpkg: impl Fn() -> bool, rpm: impl Fn() -> bool) -> Option<Kind> {
    if exe != Path::new(PACKAGED) {
        return Some(Kind::Binary);
    }
    if dpkg() {
        return Some(Kind::Deb);
    }
    rpm().then_some(Kind::Rpm)
}

fn has_rpm() -> bool {
    Command::new("rpm")
        .args(["-q", "crystalfy"])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .is_ok_and(|status| status.success())
}

pub fn kind(exe: &Path) -> Result<Kind, String> {
    kind_of(exe, || Path::new(DPKG_LIST).exists(), has_rpm)
        .ok_or_else(|| "эту копию обновляет твоя система".into())
}

pub fn shelf(kind: Kind, exe: &Path, cache: &Path) -> Result<PathBuf, String> {
    let dir = match kind {
        Kind::Binary => exe.parent().ok_or("папка плеера")?.to_path_buf(),
        _ => cache.join("update"),
    };
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join(match kind {
        Kind::Binary => ".crystalfy-new",
        kind => kind.file(),
    }))
}

fn installer(kind: Kind, file: &Path) -> Option<Vec<String>> {
    let command: &[&str] = match kind {
        Kind::Deb => &["apt-get", "install", "-y", "-o", "DPkg::Lock::Timeout=60"],
        Kind::Rpm => &["rpm", "-U", "--replacepkgs"],
        _ => return None,
    };
    Some(command.iter().map(|part| part.to_string()).chain([file.display().to_string()]).collect())
}

fn outcome(code: Option<i32>, said: &str) -> Result<(), String> {
    match code {
        Some(0) => Ok(()),
        Some(126 | 127) => Err("без пароля администратора обновление не поставить".into()),
        _ => Err(said.lines().rfind(|line| !line.trim().is_empty()).unwrap_or("пакет не установился").trim().into()),
    }
}

fn replace(fresh: &Path, exe: &Path) -> Result<(), String> {
    fs::set_permissions(fresh, fs::Permissions::from_mode(0o755)).map_err(|e| e.to_string())?;
    fs::rename(fresh, exe).map_err(|e| e.to_string())
}

pub fn install(kind: Kind, file: &Path, exe: &Path) -> Result<(), String> {
    let Some(command) = installer(kind, file) else {
        return replace(file, exe);
    };
    let done = Command::new("pkexec")
        .args(command)
        .stdin(Stdio::null())
        .output()
        .map_err(|_| "для установки нужен pkexec".to_string())?;
    let _ = fs::remove_file(file);
    outcome(done.status.code(), &String::from_utf8_lossy(&done.stderr))
}

pub fn relaunch(exe: &Path) -> Result<(), String> {
    Command::new("sh")
        .args(["-c", "sleep 1; exec \"$0\""])
        .arg(exe)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map(drop)
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_package_that_brought_the_player_updates_it() {
        let system = Path::new("/usr/bin/crystalfy");
        assert_eq!(kind_of(system, || true, || true), Some(Kind::Deb));
        assert_eq!(kind_of(system, || false, || true), Some(Kind::Rpm));
        assert_eq!(kind_of(system, || false, || false), None);
        assert_eq!(kind_of(Path::new("/home/a/.local/bin/crystalfy"), || true, || true), Some(Kind::Binary));
    }

    #[test]
    fn only_a_package_asks_for_the_password() {
        let file = Path::new("/home/a/.cache/x/Crystalfy.deb");
        assert_eq!(installer(Kind::Deb, file).unwrap()[..3], ["apt-get", "install", "-y"]);
        assert_eq!(installer(Kind::Deb, file).unwrap().last().unwrap(), "/home/a/.cache/x/Crystalfy.deb");
        assert_eq!(installer(Kind::Rpm, file).unwrap()[..2], ["rpm", "-U"]);
        assert_eq!(installer(Kind::Binary, file), None);
        assert_eq!(installer(Kind::Setup, file), None);
    }

    #[test]
    fn an_own_copy_is_replaced_in_place_and_can_run() {
        let dir: PathBuf = env::temp_dir().join(format!("crystalfy-linux-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let (exe, fresh) = (dir.join("crystalfy"), dir.join(".crystalfy-new"));
        fs::write(&exe, "old").unwrap();
        fs::write(&fresh, "new").unwrap();
        replace(&fresh, &exe).unwrap();
        assert_eq!(fs::read_to_string(&exe).unwrap(), "new");
        assert_eq!(fs::metadata(&exe).unwrap().permissions().mode() & 0o777, 0o755);
        assert!(!fresh.exists());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_refused_password_is_explained() {
        assert!(outcome(Some(0), "").is_ok());
        assert!(outcome(Some(126), "").unwrap_err().contains("пароля"));
        assert!(outcome(Some(127), "").unwrap_err().contains("пароля"));
        assert_eq!(outcome(Some(100), "a\nE: Unable to lock\n").unwrap_err(), "E: Unable to lock");
    }

    #[test]
    fn nvidia_gets_the_calmer_renderer_unless_told_otherwise() {
        assert!(calmer(true, |_| false));
        assert!(!calmer(false, |_| false));
        assert!(!calmer(true, |key| key == "__NV_DISABLE_EXPLICIT_SYNC"));
    }
}
