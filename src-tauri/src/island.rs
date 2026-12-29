use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

pub const LABEL: &str = "island";
const GAP: f64 = 10.0;

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
pub struct Seat {
    x: i32,
    y: i32,
    low: bool,
}

#[derive(Clone, Copy)]
struct Area {
    x: i32,
    y: i32,
    width: i32,
    height: i32,
}

#[derive(Clone, Copy, Deserialize)]
pub struct Size {
    width: f64,
    height: f64,
}

#[derive(Clone, Copy, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Drag {
    Start,
    Move,
    End,
}

#[derive(Default)]
struct Hold {
    seat: Option<Seat>,
    grip: Option<(i32, i32)>,
}

#[derive(Default)]
pub struct Island(Mutex<Hold>);

impl Area {
    fn has(&self, x: i32, y: i32) -> bool {
        (self.x..self.x + self.width).contains(&x) && (self.y..=self.y + self.height).contains(&y)
    }
}

fn corner(seat: Seat, (width, height): (i32, i32), area: Area) -> (i32, i32) {
    let top = if seat.low { seat.y - height } else { seat.y };
    let fit = |at: i32, from: i32, room: i32, size: i32| at.min(from + room - size).max(from);
    (fit(seat.x - width / 2, area.x, area.width, width), fit(top, area.y, area.height, height))
}

fn seat_of((x, y): (i32, i32), (width, height): (i32, i32), area: Area) -> Seat {
    let low = y + height / 2 > area.y + area.height / 2;
    Seat { x: x + width / 2, y: if low { y + height } else { y }, low }
}

fn first(area: Area, scale: f64) -> Seat {
    Seat { x: area.x + area.width / 2, y: area.y + (GAP * scale) as i32, low: false }
}

fn areas(window: &WebviewWindow) -> Vec<(Area, f64)> {
    let main = window.primary_monitor().ok().flatten();
    let rest = window.available_monitors().unwrap_or_default();
    main.into_iter()
        .chain(rest)
        .map(|monitor| {
            let room = monitor.work_area();
            let area = Area {
                x: room.position.x,
                y: room.position.y,
                width: room.size.width as i32,
                height: room.size.height as i32,
            };
            (area, monitor.scale_factor())
        })
        .collect()
}

fn settle(seat: Option<Seat>, areas: &[(Area, f64)]) -> Option<(Seat, Area, f64)> {
    seat.and_then(|seat| areas.iter().find(|(area, _)| area.has(seat.x, seat.y)).map(|(area, scale)| (seat, *area, *scale)))
        .or_else(|| areas.first().map(|(area, scale)| (first(*area, *scale), *area, *scale)))
}

#[cfg(windows)]
fn arrange(window: &WebviewWindow, (x, y): (i32, i32), (width, height): (i32, i32)) -> Result<(), String> {
    use windows::Win32::UI::WindowsAndMessaging::{SetWindowPos, HWND_TOPMOST, SWP_NOACTIVATE};
    let handle = window.hwnd().map_err(|e| e.to_string())?;
    unsafe { SetWindowPos(handle, Some(HWND_TOPMOST), x, y, width, height, SWP_NOACTIVATE) }.map_err(|e| e.to_string())
}

#[cfg(not(windows))]
fn arrange(window: &WebviewWindow, (x, y): (i32, i32), (width, height): (i32, i32)) -> Result<(), String> {
    window
        .set_size(tauri::PhysicalSize::new(width as u32, height as u32))
        .and_then(|()| window.set_position(PhysicalPosition::new(x, y)))
        .map_err(|e| e.to_string())
}

#[cfg(windows)]
fn leave_switcher(window: &WebviewWindow) {
    use windows::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, SetWindowLongPtrW, GWL_EXSTYLE, WS_EX_APPWINDOW, WS_EX_TOOLWINDOW,
    };
    let Ok(handle) = window.hwnd() else { return };
    unsafe {
        let style = GetWindowLongPtrW(handle, GWL_EXSTYLE);
        SetWindowLongPtrW(handle, GWL_EXSTYLE, style & !(WS_EX_APPWINDOW.0 as isize) | WS_EX_TOOLWINDOW.0 as isize);
    }
}

#[cfg(not(windows))]
fn leave_switcher(_: &WebviewWindow) {}

#[tauri::command]
pub async fn island_open(app: AppHandle, island: State<'_, Island>, seat: Option<Seat>) -> Result<(), String> {
    if app.get_webview_window(LABEL).is_some() {
        return Ok(());
    }
    *island.0.lock().unwrap() = Hold { seat, grip: None };
    let window = WebviewWindowBuilder::new(&app, LABEL, WebviewUrl::App("island.html".into()))
        .title("Crystalfy")
        .inner_size(1.0, 1.0)
        .visible(false)
        .transparent(true)
        .decorations(false)
        .shadow(false)
        .resizable(cfg!(target_os = "linux"))
        .maximizable(false)
        .minimizable(false)
        .always_on_top(true)
        .visible_on_all_workspaces(true)
        .skip_taskbar(true)
        .focused(false)
        .focusable(false)
        .build()
        .map_err(|e| e.to_string())?;
    leave_switcher(&window);
    Ok(())
}

#[tauri::command]
pub async fn island_fit(window: WebviewWindow, island: State<'_, Island>, size: Size) -> Result<bool, String> {
    let seat = island.0.lock().unwrap().seat;
    let (seat, area, scale) = settle(seat, &areas(&window)).ok_or("no screen")?;
    let size = ((size.width * scale).ceil() as i32, (size.height * scale).ceil() as i32);
    arrange(&window, corner(seat, size, area), size)?;
    if !window.is_visible().unwrap_or(true) {
        window.show().map_err(|e| e.to_string())?;
        leave_switcher(&window);
        arrange(&window, corner(seat, size, area), size)?;
    }
    Ok(seat.low)
}

#[tauri::command]
pub async fn island_drag(window: WebviewWindow, island: State<'_, Island>, step: Drag) -> Result<(), String> {
    let fail = |e: tauri::Error| e.to_string();
    let hand = window.cursor_position().map_err(fail)?;
    let hand = (hand.x as i32, hand.y as i32);
    let at = window.outer_position().map_err(fail)?;
    if step == Drag::Start {
        island.0.lock().unwrap().grip = Some((hand.0 - at.x, hand.1 - at.y));
        return Ok(());
    }
    let grip = island.0.lock().unwrap().grip;
    let Some(grip) = grip else { return Ok(()) };
    let spot = (hand.0 - grip.0, hand.1 - grip.1);
    window.set_position(PhysicalPosition::new(spot.0, spot.1)).map_err(fail)?;
    if step == Drag::Move {
        return Ok(());
    }
    let size = window.outer_size().map_err(fail)?;
    let size = (size.width as i32, size.height as i32);
    let screens = areas(&window);
    let middle = (spot.0 + size.0 / 2, spot.1 + size.1 / 2);
    let area = screens.iter().find(|(area, _)| area.has(middle.0, middle.1)).or(screens.first()).ok_or("no screen")?.0;
    let seat = seat_of(corner(Seat { x: middle.0, y: spot.1, low: false }, size, area), size, area);
    *island.0.lock().unwrap() = Hold { seat: Some(seat), grip: None };
    window.emit_to("main", "island-seat", seat).map_err(fail)
}

#[tauri::command]
pub async fn island_close(app: AppHandle) -> Result<bool, String> {
    let Some(window) = app.get_webview_window(LABEL) else { return Ok(false) };
    window.destroy().map_err(|e| e.to_string())?;
    Ok(true)
}

#[tauri::command]
pub async fn island_player(app: AppHandle) {
    crate::show_main(&app);
}

pub fn leave(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(LABEL) {
        let _ = window.destroy();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SCREEN: Area = Area { x: 0, y: 0, width: 1920, height: 1040 };
    const SECOND: Area = Area { x: 1920, y: -200, width: 2560, height: 1400 };

    #[test]
    fn the_first_seat_is_the_middle_of_the_top() {
        let (seat, area, _) = settle(None, &[(SCREEN, 1.0), (SECOND, 1.5)]).unwrap();
        assert_eq!(seat, Seat { x: 960, y: 10, low: false });
        assert_eq!(corner(seat, (250, 42), area), (835, 10));
    }

    #[test]
    fn it_grows_and_shrinks_around_the_same_middle() {
        let seat = Seat { x: 960, y: 10, low: false };
        for size in [(250, 42), (340, 118), (340, 380)] {
            let (x, y) = corner(seat, size, SCREEN);
            assert_eq!((x + size.0 / 2, y), (960, 10));
            assert_eq!(seat_of((x, y), size, SCREEN), seat);
        }
    }

    #[test]
    fn at_the_bottom_it_grows_up() {
        let seat = seat_of((835, 980), (250, 42), SCREEN);
        assert_eq!(seat, Seat { x: 960, y: 1022, low: true });
        assert_eq!(corner(seat, (340, 380), SCREEN), (790, 642));
    }

    #[test]
    fn it_never_leaves_the_screen() {
        assert_eq!(corner(Seat { x: 10, y: 10, low: false }, (340, 380), SCREEN), (0, 10));
        assert_eq!(corner(Seat { x: 1915, y: 700, low: false }, (340, 380), SCREEN), (1580, 660));
        assert_eq!(corner(Seat { x: 1930, y: -190, low: false }, (340, 380), SECOND), (1920, -190));
    }

    #[test]
    fn a_seat_on_an_unplugged_screen_is_forgotten() {
        let far = Some(Seat { x: 3000, y: 100, low: false });
        assert_eq!(settle(far, &[(SCREEN, 1.0), (SECOND, 1.5)]).unwrap().0, far.unwrap());
        assert_eq!(settle(far, &[(SCREEN, 1.0)]).unwrap().0, Seat { x: 960, y: 10, low: false });
        assert!(settle(far, &[]).is_none());
    }
}
