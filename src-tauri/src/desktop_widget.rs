// The desktop widget uses the main WebView and player, never a second login.
use std::sync::{atomic::{AtomicBool, Ordering}, Mutex};
use tauri::{AppHandle, Emitter, Manager, LogicalSize, PhysicalPosition, PhysicalSize, State, WebviewWindow};

#[derive(Clone, Copy)]
struct Restore {
    size: PhysicalSize<u32>,
    position: PhysicalPosition<i32>,
    maximized: bool,
}
pub struct DesktopWidget {
    pending: AtomicBool,
    restore: Mutex<Option<Restore>>,
}
impl DesktopWidget {
    pub fn new() -> Self {
        Self {
            pending: AtomicBool::new(cfg!(windows) && std::env::args_os().skip(1).any(|arg| arg == "--desktop-widget")),
            restore: Mutex::new(None),
        }
    }
    // Commands from the desktop skin target the existing player even if
    // Windows exposes the WebView's limited media-session controls.
    // Return true for a media-only invocation so the main window stays hidden.
    pub fn request_media(app: &AppHandle, args: &[String]) -> bool {
        if !cfg!(windows) { return false; }
        let action = args.iter().skip(1).find_map(|arg| match arg.as_str() {
            "--desktop-next" => Some("next"),
            "--desktop-prev" => Some("prev"),
            _ => None,
        });
        if let Some(action) = action {
            let _ = app.emit_to("main", "desktop-widget-media", action);
            true
        } else {
            false
        }
    }
    pub fn request(app: &AppHandle, args: &[String]) {
        if cfg!(windows) && args.iter().skip(1).any(|arg| arg == "--desktop-widget") {
            if let Some(state) = app.try_state::<Self>() {
                state.pending.store(true, Ordering::Release);
                let _ = app.emit("desktop-widget-open", ());
            }
        }
    }
}
#[tauri::command]
pub fn desktop_widget_request(state: State<'_, DesktopWidget>) -> bool {
    state.pending.swap(false, Ordering::AcqRel)
}
#[tauri::command]
pub async fn desktop_widget_set(
    window: WebviewWindow,
    state: State<'_, DesktopWidget>,
    enabled: bool,
) -> Result<(), String> {
    if !cfg!(windows) || window.label() != "main" {
        return Err("Режим рабочего стола доступен только на Windows".into());
    }
    let mut slot = state.restore.lock().map_err(|_| "Режим недоступен")?;
    let err = |e: tauri::Error| e.to_string();
    if enabled {
        if slot.is_some() { return Ok(()); }
        let maximized = window.is_maximized().map_err(err)?;
        if maximized { window.unmaximize().map_err(err)?; }
        let restore = Restore {
            size: window.inner_size().map_err(err)?,
            position: window.outer_position().map_err(err)?,
            maximized,
        };
        window.set_min_size(Some(LogicalSize::new(420.0, 540.0))).map_err(err)?;
        if let Err(e) = window.set_size(LogicalSize::new(480.0, 718.0)) {
            let _ = window.set_min_size(Some(LogicalSize::new(1040.0, 640.0)));
            if maximized { let _ = window.maximize(); }
            return Err(e.to_string());
        }
        *slot = Some(restore);
        if let Ok(Some(monitor)) = window.current_monitor() {
            let scale = monitor.scale_factor();
            let origin = monitor.position();
            let size = monitor.size();
            let width = (480.0 * scale).round() as i32;
            let height = (718.0 * scale).round() as i32;
            let inset = (28.0 * scale).round() as i32;
            let x = origin.x + (size.width as i32 - width - inset).max(0);
            let y = origin.y + (size.height as i32 - height - inset).max(0).min(inset);
            let _ = window.set_position(PhysicalPosition::new(x, y));
        }
    } else if let Some(restore) = *slot {
        window.set_min_size(Some(LogicalSize::new(1040.0, 640.0))).map_err(err)?;
        window.set_size(restore.size).map_err(err)?;
        let _ = window.set_position(restore.position);
        if restore.maximized { window.maximize().map_err(err)?; }
        *slot = None;
    }
    Ok(())
}
