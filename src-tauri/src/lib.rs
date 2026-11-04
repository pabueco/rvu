mod db;
#[cfg(debug_assertions)]
mod drive;
mod github;
mod tools;

use db::{Db, Statement};
use github::{GitHub, GithubRequest, GithubResponse};
use serde_json::{Map, Value};
use tauri::menu::{Menu, MenuItem, Submenu};
use tauri::{AppHandle, Emitter, Manager, State};
use tools::{ApfelRun, BranchSummary, GhStatus};

#[tauri::command]
async fn gh_status() -> Result<GhStatus, String> {
    tauri::async_runtime::spawn_blocking(tools::gh_status)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn gt_state(checkout: String) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || tools::gt_state(&checkout))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn git_branch_summary(
    checkout: String,
    branch: String,
    base: String,
) -> Result<Option<BranchSummary>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        tools::git_branch_summary(&checkout, &branch, &base)
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn apfel_info() -> Result<Option<ApfelRun>, String> {
    tauri::async_runtime::spawn_blocking(tools::apfel_info)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn apfel_generate(
    system: String,
    prompt: String,
    max_tokens: u32,
) -> Result<Option<ApfelRun>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        tools::apfel_generate(&system, &prompt, max_tokens)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn github_request(
    github: State<'_, GitHub>,
    request: GithubRequest,
) -> Result<GithubResponse, String> {
    github.request(request).await
}

/// The file arrives as the raw request body, because a JSON array of bytes would
/// be slow and many times the size.
#[tauri::command]
async fn github_upload(
    github: State<'_, GitHub>,
    request: tauri::ipc::Request<'_>,
) -> Result<GithubResponse, String> {
    let tauri::ipc::InvokeBody::Raw(body) = request.body() else {
        return Err("expected the file as raw bytes".into());
    };
    let query = request
        .headers()
        .get("x-upload-query")
        .and_then(|value| value.to_str().ok())
        .ok_or("the upload has no query")?;
    github.upload(query, bytes::Bytes::copy_from_slice(body)).await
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

const ADD_REPO_MENU_ID: &str = "add-repo";
const RELOAD_MENU_ID: &str = "reload";

/// The platform's standard menu, plus our own items in File.
fn build_menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let menu = Menu::default(app)?;
    let add_repo = MenuItem::with_id(
        app,
        ADD_REPO_MENU_ID,
        "Add Repo…",
        true,
        Some("CmdOrCtrl+N"),
    )?;
    let reload = MenuItem::with_id(app, RELOAD_MENU_ID, "Reload", true, Some("CmdOrCtrl+R"))?;

    let file = menu.items()?.into_iter().find_map(|item| {
        let submenu = item.as_submenu()?.clone();
        (submenu.text().ok()? == "File").then_some(submenu)
    });
    match file {
        Some(file) => file.prepend_items(&[&add_repo, &reload])?,
        None => menu.insert(&Submenu::with_items(app, "File", true, &[&add_repo, &reload])?, 1)?,
    }
    Ok(menu)
}

/// Menu items still work while the window is hidden, so they bring it back.
fn on_menu(app: &AppHandle, id: &str) {
    let event = match id {
        ADD_REPO_MENU_ID => "menu-add-repo",
        RELOAD_MENU_ID => "menu-reload",
        _ => return,
    };
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.set_focus();
    }
    let _ = app.emit(event, ());
}

#[cfg(debug_assertions)]
fn handlers() -> impl Fn(tauri::ipc::Invoke) -> bool + Send + Sync + 'static {
    tauri::generate_handler![
        gh_status,
        gt_state,
        git_branch_summary,
        apfel_info,
        apfel_generate,
        github_request,
        github_upload,
        db_select,
        db_batch,
        drive::drive_result,
        drive::drive_close,
        drive::drive_reopen,
        drive::drive_file_menu,
        drive::drive_menu_click
    ]
}

#[cfg(not(debug_assertions))]
fn handlers() -> impl Fn(tauri::ipc::Invoke) -> bool + Send + Sync + 'static {
    tauri::generate_handler![
        gh_status,
        gt_state,
        git_branch_summary,
        apfel_info,
        apfel_generate,
        github_request,
        github_upload,
        db_select,
        db_batch
    ]
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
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
        .menu(build_menu)
        .on_menu_event(|app, event| on_menu(app, event.id().as_ref()))
        // Closing hides the window, so polling and notifications keep going.
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .invoke_handler(handlers())
        .build(tauri::generate_context!())
        .expect("error while building CodeComms")
        .run(|_app, _event| {
            // Clicking the dock icon brings the hidden window back.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = _event {
                if let Some(window) = _app.get_webview_window("main") {
                    let _ = window.show();
                    let _ = window.set_focus();
                }
            }
        });
}
