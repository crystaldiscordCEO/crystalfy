use tauri::{
    image::Image,
    ipc::{InvokeBody, Request},
    AppHandle, Manager,
};

const LARGEST: usize = 256;

fn side(bytes: usize) -> Option<u32> {
    let side = (bytes / 4).isqrt();
    (side > 0 && side <= LARGEST && side * side * 4 == bytes).then_some(side as u32)
}

#[tauri::command]
pub fn set_app_icon(app: AppHandle, request: Request<'_>) -> Result<(), String> {
    let rgba: &[u8] = match request.body() {
        InvokeBody::Raw(bytes) => bytes,
        InvokeBody::Json(_) => &[],
    };
    let icon = if rgba.is_empty() {
        app.default_window_icon().cloned().ok_or("нет значка")?
    } else {
        let side = side(rgba.len()).ok_or("картинка не квадратная")?;
        Image::new_owned(rgba.to_vec(), side, side)
    };
    let win = app.get_webview_window("main").ok_or("нет окна")?;
    win.set_icon(icon.clone()).map_err(|e| e.to_string())?;
    #[cfg(windows)]
    taskbar::show(&win, (!rgba.is_empty()).then_some(&icon))?;
    if let Some(tray) = app.tray_by_id("main") {
        tray.set_icon(Some(icon)).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(windows)]
mod taskbar {
    use std::sync::Mutex;

    use tauri::{image::Image, WebviewWindow};
    use windows::Win32::{
        Foundation::{LPARAM, WPARAM},
        UI::WindowsAndMessaging::{CreateIcon, DestroyIcon, SendMessageW, HICON, ICON_BIG, WM_SETICON},
    };

    static SHOWN: Mutex<isize> = Mutex::new(0);

    pub fn show(win: &WebviewWindow, icon: Option<&Image<'_>>) -> Result<(), String> {
        let hwnd = win.hwnd().map_err(|e| e.to_string())?;
        let fresh = match icon {
            Some(icon) => make(icon)?.0 as isize,
            None => 0,
        };
        unsafe { SendMessageW(hwnd, WM_SETICON, Some(WPARAM(ICON_BIG as usize)), Some(LPARAM(fresh))) };
        let old = std::mem::replace(&mut *SHOWN.lock().unwrap(), fresh);
        if old != 0 {
            let _ = unsafe { DestroyIcon(HICON(old as *mut _)) };
        }
        Ok(())
    }

    fn make(icon: &Image<'_>) -> Result<HICON, String> {
        let bgra: Vec<u8> = icon.rgba().chunks_exact(4).flat_map(|p| [p[2], p[1], p[0], p[3]]).collect();
        let mask: Vec<u8> = icon.rgba().chunks_exact(4).map(|p| p[3].wrapping_sub(u8::MAX)).collect();
        let (width, height) = (icon.width() as i32, icon.height() as i32);
        unsafe { CreateIcon(None, width, height, 1, 32, mask.as_ptr(), bgra.as_ptr()) }.map_err(|e| e.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_small_square_picture_becomes_an_icon() {
        assert_eq!(side(64 * 64 * 4), Some(64));
        assert_eq!(side(256 * 256 * 4), Some(256));
        for bytes in [0, 1, 4 * 63 * 64, 64 * 64 * 4 + 1, 257 * 257 * 4] {
            assert_eq!(side(bytes), None, "{bytes}");
        }
    }
}
