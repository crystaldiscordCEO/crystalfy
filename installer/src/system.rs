use std::path::{Path, PathBuf};

#[cfg(windows)]
mod imp {
    use std::{
        os::windows::process::CommandExt,
        path::{Path, PathBuf},
        process::Command,
        thread,
        time::Duration,
    };

    use winreg::{enums::HKEY_CURRENT_USER, RegKey};

    const UNINSTALL_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\Crystalfy";
    const NO_WINDOW: u32 = 0x0800_0000;
    const DETACHED: u32 = 0x0000_0008;

    fn key() -> Option<RegKey> {
        RegKey::predef(HKEY_CURRENT_USER).open_subkey(UNINSTALL_KEY).ok()
    }

    fn start_menu() -> Option<PathBuf> {
        Some(dirs::data_dir()?.join(r"Microsoft\Windows\Start Menu\Programs"))
    }

    fn link_paths() -> Vec<PathBuf> {
        [dirs::desktop_dir(), start_menu()]
            .into_iter()
            .flatten()
            .map(|d| d.join("Crystalfy.lnk"))
            .collect()
    }

    pub fn installed_location() -> Option<PathBuf> {
        let dir: String = key()?.get_value("InstallLocation").ok()?;
        Some(PathBuf::from(dir))
    }

    pub fn installed_version() -> Option<String> {
        key()?.get_value("DisplayVersion").ok()
    }

    pub fn close_running(exe: &str) {
        let closed = Command::new("taskkill")
            .args(["/IM", exe, "/F"])
            .creation_flags(NO_WINDOW)
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false);
        if closed {
            thread::sleep(Duration::from_millis(400));
        }
    }

    fn make_link(target: &Path, at: &Path) -> Result<(), String> {
        let mut link = mslnk::ShellLink::new(target).map_err(|e| e.to_string())?;
        link.set_working_dir(target.parent().map(|p| p.display().to_string()));
        link.set_icon_location(Some(target.display().to_string()));
        link.set_name(Some("Crystalfy".into()));
        link.create_lnk(at).map_err(|e| e.to_string())
    }

    pub fn shortcuts(exe: &Path, desktop: bool, start: bool) -> Result<(), String> {
        let wanted = [(dirs::desktop_dir(), desktop), (start_menu(), start)];
        for (dir, on) in wanted {
            let Some(dir) = dir else { continue };
            let link = dir.join("Crystalfy.lnk");
            let _ = std::fs::remove_file(&link);
            if on {
                make_link(exe, &link)?;
            }
        }
        Ok(())
    }

    pub fn remove_shortcuts() {
        for link in link_paths() {
            let _ = std::fs::remove_file(link);
        }
    }

    pub fn register(dir: &Path, exe: &Path, uninstaller: &Path, version: &str) -> Result<(), String> {
        let (k, _) = RegKey::predef(HKEY_CURRENT_USER)
            .create_subkey(UNINSTALL_KEY)
            .map_err(|e| e.to_string())?;
        let size_kb = std::fs::metadata(exe).map(|m| m.len() / 1024).unwrap_or(0) as u32;
        let set = |name: &str, value: String| k.set_value(name, &value).map_err(|e| e.to_string());
        set("DisplayName", "Crystalfy".into())?;
        set("DisplayVersion", version.into())?;
        set("Publisher", "Crystal".into())?;
        set("DisplayIcon", exe.display().to_string())?;
        set("InstallLocation", dir.display().to_string())?;
        set("UninstallString", format!("\"{}\" --uninstall", uninstaller.display()))?;
        k.set_value("EstimatedSize", &size_kb).map_err(|e| e.to_string())?;
        k.set_value("NoModify", &1u32).map_err(|e| e.to_string())?;
        k.set_value("NoRepair", &1u32).map_err(|e| e.to_string())
    }

    pub fn unregister() {
        let _ = RegKey::predef(HKEY_CURRENT_USER).delete_subkey_all(UNINSTALL_KEY);
    }

    pub fn spawn_detached(exe: &Path) -> Result<(), String> {
        Command::new(exe)
            .current_dir(exe.parent().unwrap_or(Path::new(".")))
            .creation_flags(DETACHED)
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }

    pub fn delete_after_exit(dir: &Path) {
        let me = std::env::current_exe().unwrap_or_default();
        let mut script = format!(
            "ping 127.0.0.1 -n 3 >nul & del /f /q \"{}\" & del /f /q \"{}\" & rmdir \"{}\"",
            me.display(),
            dir.join("WebView2Loader.dll").display(),
            dir.display()
        );
        if let Some(data) = dirs::data_local_dir() {
            script.push_str(&format!(" & rmdir /s /q \"{}\"", data.join("app.crystalfy.setup").display()));
        }
        let _ = Command::new("cmd")
            .raw_arg(format!("/C \"{script}\""))
            .creation_flags(NO_WINDOW | DETACHED)
            .spawn();
    }
}

#[cfg(not(windows))]
mod imp {
    use std::path::{Path, PathBuf};

    pub fn installed_location() -> Option<PathBuf> {
        None
    }
    pub fn installed_version() -> Option<String> {
        None
    }
    pub fn close_running(_: &str) {}
    pub fn shortcuts(_: &Path, _: bool, _: bool) -> Result<(), String> {
        Ok(())
    }
    pub fn remove_shortcuts() {}
    pub fn register(_: &Path, _: &Path, _: &Path, _: &str) -> Result<(), String> {
        Ok(())
    }
    pub fn unregister() {}
    pub fn spawn_detached(exe: &Path) -> Result<(), String> {
        std::process::Command::new(exe).spawn().map(|_| ()).map_err(|e| e.to_string())
    }
    pub fn delete_after_exit(_: &Path) {}
}

pub fn installed_location() -> Option<PathBuf> {
    imp::installed_location()
}
pub fn installed_version() -> Option<String> {
    imp::installed_version()
}
pub fn close_running(exe: &str) {
    imp::close_running(exe)
}
pub fn shortcuts(exe: &Path, desktop: bool, start: bool) -> Result<(), String> {
    imp::shortcuts(exe, desktop, start)
}
pub fn remove_shortcuts() {
    imp::remove_shortcuts()
}
pub fn register(dir: &Path, exe: &Path, uninstaller: &Path, version: &str) -> Result<(), String> {
    imp::register(dir, exe, uninstaller, version)
}
pub fn unregister() {
    imp::unregister()
}
pub fn spawn_detached(exe: &Path) -> Result<(), String> {
    imp::spawn_detached(exe)
}
pub fn delete_after_exit(dir: &Path) {
    imp::delete_after_exit(dir)
}
