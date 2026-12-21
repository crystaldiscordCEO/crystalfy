use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindowBuilder};

pub const LABEL: &str = "soundcloud";
const HOSTS: [&str; 5] = [
    "soundcloud.com",
    "accounts.google.com",
    "appleid.apple.com",
    "www.facebook.com",
    "consent.cookiebot.com",
];

fn is_allowed(url: &Url) -> bool {
    let host = url.host_str().unwrap_or_default();
    url.scheme() == "about"
        || url.scheme() == "https"
            && (HOSTS.contains(&host) || host.ends_with(".soundcloud.com"))
}

#[tauri::command]
pub async fn site_open(app: AppHandle, url: String, title: String) -> Result<(), String> {
    let url = Url::parse(&url).map_err(|e| e.to_string())?;
    if url.scheme() != "https" || url.host_str() != Some("soundcloud.com") {
        return Err("можно открыть только soundcloud.com".into());
    }
    if let Some(win) = app.get_webview_window(LABEL) {
        win.navigate(url).map_err(|e| e.to_string())?;
        let _ = win.unminimize();
        return win.set_focus().map_err(|e| e.to_string());
    }
    let main = app.get_webview_window("main").ok_or("нет главного окна")?;
    let mut builder = WebviewWindowBuilder::new(&app, LABEL, WebviewUrl::External(url))
        .title(title)
        .inner_size(1100.0, 760.0)
        .min_inner_size(720.0, 520.0)
        .center()
        .on_navigation(is_allowed)
        .parent(&main)
        .map_err(|e| e.to_string())?;
    let args = app.config().app.windows.first().and_then(|w| w.additional_browser_args.as_deref());
    if let Some(args) = args {
        builder = builder.additional_browser_args(args);
    }
    builder.build().map(|_| ()).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn site_url(app: AppHandle) -> Option<String> {
    app.get_webview_window(LABEL)?.url().ok().map(String::from)
}

#[tauri::command]
pub async fn site_close(app: AppHandle) {
    if let Some(win) = app.get_webview_window(LABEL) {
        let _ = win.destroy();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_navigation_on_soundcloud() {
        let ok = |s: &str| is_allowed(&Url::parse(s).unwrap());
        assert!(ok("https://soundcloud.com/search?q=1"));
        assert!(ok("https://secure.soundcloud.com/signin"));
        assert!(!ok("http://soundcloud.com/"));
        assert!(!ok("https://evilsoundcloud.com/"));
        assert!(!ok("https://soundcloud.com.evil.com/"));
        assert!(!ok("file:///C:/Windows"));
    }
}
