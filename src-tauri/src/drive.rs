//! Test driver for debug builds only. Tauri has no WebDriver on macOS, so this
//! runs JavaScript from `<dir>/in.js` in the webview and writes the JSON result
//! to `<dir>/out.json`. Enabled by setting CODECOMMS_DRIVE_DIR. It isn't compiled
//! into release builds at all.

use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Manager};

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
    let window = app.get_webview_window("main").ok_or("no window")?;
    window.close().map_err(|e| e.to_string())
}

/// Brings a hidden window back, as clicking the dock icon does.
#[tauri::command]
pub fn drive_reopen(app: AppHandle) -> Result<(), String> {
    let window = app.get_webview_window("main").ok_or("no window")?;
    window.show().map_err(|e| e.to_string())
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
        let path = dir.join("in.js");
        let Ok(js) = std::fs::read_to_string(&path) else {
            continue;
        };
        let _ = std::fs::remove_file(&path);
        let Some(window) = app.get_webview_window("main") else {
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
