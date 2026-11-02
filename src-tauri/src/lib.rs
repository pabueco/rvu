mod db;
#[cfg(debug_assertions)]
mod drive;
mod github;
mod tools;

use db::{Db, Statement};
use github::{GitHub, GithubRequest, GithubResponse};
use serde_json::{Map, Value};
use tauri::{Manager, State};
use tools::GhStatus;

#[tauri::command]
async fn gh_status() -> Result<GhStatus, String> {
    tauri::async_runtime::spawn_blocking(tools::gh_status)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn github_request(
    github: State<'_, GitHub>,
    request: GithubRequest,
) -> Result<GithubResponse, String> {
    github.request(request).await
}

#[tauri::command]
async fn db_select(
    db: State<'_, Db>,
    sql: String,
    params: Vec<Value>,
) -> Result<Vec<Map<String, Value>>, String> {
    let db = db.inner().clone();
    tauri::async_runtime::spawn_blocking(move || db.select(&sql, &params))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn db_batch(db: State<'_, Db>, statements: Vec<Statement>) -> Result<(), String> {
    let db = db.inner().clone();
    tauri::async_runtime::spawn_blocking(move || db.batch(&statements))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(debug_assertions)]
fn handlers() -> impl Fn(tauri::ipc::Invoke) -> bool + Send + Sync + 'static {
    tauri::generate_handler![
        gh_status,
        github_request,
        db_select,
        db_batch,
        drive::drive_result
    ]
}

#[cfg(not(debug_assertions))]
fn handlers() -> impl Fn(tauri::ipc::Invoke) -> bool + Send + Sync + 'static {
    tauri::generate_handler![gh_status, github_request, db_select, db_batch]
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            let db = Db::open(&dir.join("codecomms.db"))?;
            app.manage(db);
            app.manage(GitHub::new());
            #[cfg(debug_assertions)]
            drive::start(app.handle());
            Ok(())
        })
        .invoke_handler(handlers())
        .run(tauri::generate_context!())
        .expect("error while running CodeComms");
}
