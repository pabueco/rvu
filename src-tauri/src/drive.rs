//! Test driver for debug builds only. Tauri has no WebDriver on macOS, so this
//! runs JavaScript from `<dir>/in.js` in the webview, or from `<dir>/in.panel.js`
//! in the menu bar's panel, and writes the JSON result to `<dir>/out.json`. Enabled
//! by setting CODECOMMS_DRIVE_DIR. It isn't compiled into release builds at all.

use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Manager};

use crate::MAIN_WINDOW;

pub struct DriveDir(pub Mutex<Option<PathBuf>>);

#[tauri::command]
pub fn drive_result(dir: tauri::State<'_, DriveDir>, text: String) -> Result<(), String> {
    let guard = dir.0.lock().map_err(|e| e.to_string())?;
    let Some(dir) = guard.as_ref() else {
        return Err("driver is not enabled".into());
    };
    let tmp = dir.join("out.json.tmp");
    std::fs::write(&tmp, text).map_err(|e| e.to_string())?;
    std::fs::rename(tmp, dir.join("out.json")).map_err(|e| e.to_string())
}

/// Closes the window the way the title bar's button does.
#[tauri::command]
pub fn drive_close(app: AppHandle) -> Result<(), String> {
    let window = app.get_webview_window(MAIN_WINDOW).ok_or("no window")?;
    window.close().map_err(|e| e.to_string())
}

/// Brings a hidden window back, as clicking the dock icon does.
#[tauri::command]
pub fn drive_reopen(app: AppHandle) -> Result<(), String> {
    let window = app.get_webview_window(MAIN_WINDOW).ok_or("no window")?;
    window.show().map_err(|e| e.to_string())
}

/// Sets the window's logical size, to check how the layout holds up in a smaller window.
#[tauri::command]
pub fn drive_resize(app: AppHandle, width: f64, height: f64) -> Result<(), String> {
    let window = app.get_webview_window(MAIN_WINDOW).ok_or("no window")?;
    window
        .set_size(tauri::LogicalSize::new(width, height))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn drive_file_menu(app: AppHandle) -> Result<Vec<String>, String> {
    let menu = app.menu().ok_or("no menu")?;
    for item in menu.items().map_err(|e| e.to_string())? {
        let Some(submenu) = item.as_submenu() else {
            continue;
        };
        if submenu.text().map_err(|e| e.to_string())? != "File" {
            continue;
        }
        let items = submenu.items().map_err(|e| e.to_string())?;
        return Ok(items
            .iter()
            .map(|i| match i {
                tauri::menu::MenuItemKind::MenuItem(m) => m.text().unwrap_or_default(),
                tauri::menu::MenuItemKind::Predefined(p) => p.text().unwrap_or_default(),
                _ => "?".into(),
            })
            .collect());
    }
    Err("no File menu".into())
}

/// Runs the same handler a real click on a menu item does.
#[tauri::command]
pub fn drive_menu_click(app: AppHandle, id: String) {
    crate::on_menu(&app, &id);
}

/// Opens the menu bar's panel, as far as it can be without a real click on the icon.
#[tauri::command]
pub fn drive_panel_show(app: AppHandle) {
    crate::tray::show_panel(&app);
}

#[tauri::command]
pub fn drive_panel_hide(app: AppHandle) -> Result<(), String> {
    let window = app.get_webview_window("menu-bar-panel").ok_or("no panel")?;
    window.hide().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn drive_tray_exists(app: AppHandle) -> bool {
    app.tray_by_id("menu-bar").is_some()
}

pub fn start(app: &AppHandle) {
    let Some(dir) = std::env::var_os("CODECOMMS_DRIVE_DIR").map(PathBuf::from) else {
        app.manage(DriveDir(Mutex::new(None)));
        return;
    };
    app.manage(DriveDir(Mutex::new(Some(dir.clone()))));

    let app = app.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_millis(100));
        let Some((js, label)) = [("in.js", MAIN_WINDOW), ("in.panel.js", "menu-bar-panel")]
            .into_iter()
            .find_map(|(file, label)| {
                let path = dir.join(file);
                let js = std::fs::read_to_string(&path).ok()?;
                let _ = std::fs::remove_file(&path);
                Some((js, label))
            })
        else {
            continue;
        };

        let Some(window) = app.get_webview_window(label) else {
            continue;
        };
        let wrapped = format!(
            r#"(async () => {{
                const send = text => window.__TAURI_INTERNALS__.invoke('drive_result', {{ text }});
                try {{
                    const value = await (async () => {{ {js}
                    }})();
                    await send(JSON.stringify({{ ok: true, value: value === undefined ? null : value }}));
                }} catch (e) {{
                    await send(JSON.stringify({{ ok: false, error: String(e) }}));
                }}
            }})()"#
        );
        let _ = window.eval(wrapped);
    });
}
