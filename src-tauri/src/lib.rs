mod tools;

use tools::GhStatus;

#[tauri::command]
async fn gh_status() -> Result<GhStatus, String> {
    tauri::async_runtime::spawn_blocking(tools::gh_status)
        .await
        .map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![gh_status])
        .run(tauri::generate_context!())
        .expect("error while running CodeComms");
}
