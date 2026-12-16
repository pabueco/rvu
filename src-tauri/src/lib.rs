mod agent_runs;
mod agent_worktrees;
mod db;
mod documents;
#[cfg(debug_assertions)]
mod drive;
mod editor;
mod github;
mod mcp;
#[cfg(target_os = "macos")]
mod mouse_nav;
mod runs;
mod shell_env;
mod snapshot;
mod state_codes;
mod tools;
#[cfg(target_os = "macos")]
mod tray;

/// The menu bar item is macOS's, and nothing calling this needs to know that.
#[cfg(not(target_os = "macos"))]
mod tray {
    #[tauri::command]
    pub fn menu_bar_configure() {}

    #[cfg(debug_assertions)]
    pub(crate) fn show_panel(_app: &tauri::AppHandle) {}
}

use agent_runs::AgentRuns;
use agent_worktrees::{AgentPaths, AgentWorktree, AgentWorktreeEntry};
use db::{Db, Statement};
use github::{GitHub, GithubRequest, GithubResponse};
use mcp::{Mcp, ToolReply};
use runs::{PipedSpec, RunSpec, RunStatus, Runs};
use serde_json::{Map, Value};
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::menu::{Menu, MenuItem, MenuItemKind, Submenu};
use tauri::{AppHandle, Emitter, Manager, State};
use tools::{ApfelRun, BranchSummary, GhStatus, LocalPr, WorktreeStatus};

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
async fn git_local_pr(
    checkout: String,
    branch: String,
    base: String,
    remote_head: String,
) -> Result<Option<LocalPr>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        tools::git_local_pr(&checkout, &branch, &base, &remote_head)
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn git_diff(
    checkout: String,
    from: String,
    to: String,
    paths: Vec<String>,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || tools::git_diff(&checkout, &from, &to, &paths))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn git_show_file(
    checkout: String,
    commit: String,
    path: String,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || tools::git_show_file(&checkout, &commit, &path))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn git_worktrees(checkout: String) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || tools::git_worktrees(&checkout))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn git_missing_commits(
    checkout: String,
    commits: Vec<String>,
) -> Result<Option<Vec<String>>, String> {
    tauri::async_runtime::spawn_blocking(move || tools::git_missing_commits(&checkout, &commits))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn git_fetch_commits(
    checkout: String,
    remote: String,
    commits: Vec<String>,
) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        tools::git_fetch_commits(&checkout, &remote, &commits)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn git_remotes(checkout: String) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || tools::git_remotes(&checkout))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn git_merge_base(checkout: String, a: String, b: String) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || tools::git_merge_base(&checkout, &a, &b))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn git_rev_list(
    checkout: String,
    base: String,
    head: String,
) -> Result<Option<Vec<String>>, String> {
    tauri::async_runtime::spawn_blocking(move || tools::git_rev_list(&checkout, &base, &head))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn git_merge_file(
    checkout: String,
    ours: String,
    base: String,
    theirs: String,
) -> Result<Option<tools::MergeFile>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        tools::git_merge_file(&checkout, &ours, &base, &theirs)
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn git_worktree_status(
    folder: String,
    remote_head: Option<String>,
) -> Result<Option<WorktreeStatus>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        tools::git_worktree_status(&folder, remote_head.as_deref())
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn agent_worktree_prepare(
    paths: State<'_, AgentPaths>,
    checkout: String,
    repo: String,
    number: u64,
    head: String,
    move_to_head: bool,
) -> Result<AgentWorktree, String> {
    let root = paths.worktrees.clone();
    tauri::async_runtime::spawn_blocking(move || {
        agent_worktrees::prepare(&root, &checkout, &repo, number, &head, move_to_head)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn agent_worktree_remove(
    paths: State<'_, AgentPaths>,
    checkout: String,
    repo: String,
    number: u64,
) -> Result<(), String> {
    let root = paths.worktrees.clone();
    tauri::async_runtime::spawn_blocking(move || {
        agent_worktrees::remove(&root, &checkout, &repo, number)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn agent_worktrees_list(
    paths: State<'_, AgentPaths>,
) -> Result<Vec<AgentWorktreeEntry>, String> {
    let root = paths.worktrees.clone();
    tauri::async_runtime::spawn_blocking(move || agent_worktrees::list(&root))
        .await
        .map_err(|e| e.to_string())
}

/// A commit of the user's own folder as it is, which changes nothing in it.
#[tauri::command]
async fn agent_snapshot(folder: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || snapshot::snapshot(&folder))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn agent_worktrees_root(paths: State<'_, AgentPaths>) -> Result<String, String> {
    Ok(paths.worktrees.display().to_string())
}

/// Blocking, because the first open waits for the login environment to resolve.
#[tauri::command]
async fn editor_open(
    launch: editor::Launch,
    folder: String,
    env: std::collections::HashMap<String, String>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || editor::open(&launch, &folder, &env))
        .await
        .map_err(|e| e.to_string())?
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
    github
        .upload(query, bytes::Bytes::copy_from_slice(body))
        .await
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

/// Blocking, because the first run waits for the login environment to resolve.
#[tauri::command]
async fn run_start(app: AppHandle, spec: RunSpec) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let handle = app.clone();
        let state_handle = app.clone();
        app.state::<Runs>().start(
            spec,
            &shell_env::shell(),
            shell_env::login_env(),
            move |state| {
                let _ = state_handle.emit("run-state", state);
            },
            move |ended| {
                let _ = handle.emit("run-ended", ended);
            },
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Emits `ended_event` once it ends. Blocking, because the first run waits for the login
/// environment to resolve.
fn start_piped(
    app: &AppHandle,
    runs: &Runs,
    spec: PipedSpec,
    ended_event: &'static str,
) -> Result<(), String> {
    let handle = app.clone();
    runs.start_piped(
        spec,
        &shell_env::shell(),
        shell_env::login_env(),
        move |ended| {
            let _ = handle.emit(ended_event, ended);
        },
    )
}

#[tauri::command]
async fn run_start_piped(app: AppHandle, spec: PipedSpec) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        start_piped(&app, &app.state::<Runs>(), spec, "run-ended")
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn run_attach(
    runs: State<'_, Runs>,
    run_id: String,
    channel: Channel<InvokeResponseBody>,
) -> Result<(), String> {
    runs.attach(&run_id, channel)
}

#[tauri::command]
async fn run_input(runs: State<'_, Runs>, run_id: String, data: String) -> Result<(), String> {
    runs.input(&run_id, &data)
}

#[tauri::command]
async fn run_resize(
    runs: State<'_, Runs>,
    run_id: String,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    runs.resize(&run_id, cols, rows)
}

/// Blocking, for up to the grace period a run gets to stop.
#[tauri::command]
async fn run_cancel(app: AppHandle, run_id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<Runs>().cancel(&run_id))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn runs_list(runs: State<'_, Runs>) -> Result<Vec<RunStatus>, String> {
    Ok(runs.list())
}

#[tauri::command]
async fn agent_run_start(app: AppHandle, spec: PipedSpec) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        start_piped(&app, &app.state::<AgentRuns>().0, spec, "agent-run-ended")
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Blocking, for up to the grace period a run gets to stop.
#[tauri::command]
async fn agent_run_cancel(app: AppHandle, run_id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<AgentRuns>().0.cancel(&run_id))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn agent_run_output(runs: State<'_, AgentRuns>, run_id: String) -> Result<String, String> {
    runs.0.output(&run_id, agent_runs::OUTPUT_TAIL)
}

/// Deletes the agents' logs and every run's folder, except of the runs in `keep`.
#[tauri::command]
async fn agent_runs_prune(
    runs: State<'_, AgentRuns>,
    paths: State<'_, AgentPaths>,
    keep: Vec<String>,
) -> Result<(), String> {
    runs.0.prune(&keep);
    agent_runs::prune_run_dirs(&paths.runs, &keep);
    Ok(())
}

#[tauri::command]
async fn agent_run_dir_write(
    paths: State<'_, AgentPaths>,
    run_id: String,
    files: std::collections::HashMap<String, String>,
) -> Result<String, String> {
    agent_runs::write_run_dir(&paths.runs, &run_id, &files).map(|dir| dir.display().to_string())
}

/// rvu's MCP server, which agents report through.
struct McpServer(Mcp);

#[tauri::command]
async fn mcp_port(mcp: State<'_, McpServer>) -> Result<u16, String> {
    Ok(mcp.0.port())
}

#[tauri::command]
async fn mcp_open(
    mcp: State<'_, McpServer>,
    token: String,
    run_id: String,
    tools: Vec<Value>,
) -> Result<(), String> {
    mcp.0.open(token, run_id, tools)
}

#[tauri::command]
async fn mcp_close(mcp: State<'_, McpServer>, run_id: String) -> Result<(), String> {
    mcp.0.close(&run_id);
    Ok(())
}

#[tauri::command]
async fn mcp_reply(
    mcp: State<'_, McpServer>,
    call_id: String,
    reply: ToolReply,
) -> Result<(), String> {
    mcp.0.reply(&call_id, reply);
    Ok(())
}

/// Stops action runs and agent runs together, so quitting waits one grace period, not two.
fn cancel_every_run(app: &AppHandle) {
    std::thread::scope(|scope| {
        scope.spawn(|| app.state::<AgentRuns>().0.cancel_all());
        app.state::<Runs>().cancel_all();
    });
}

/// After the person confirmed quitting with runs going. Waits for them to stop, then exits.
#[tauri::command]
async fn app_quit(app: AppHandle) -> Result<(), String> {
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || cancel_every_run(&handle))
        .await
        .map_err(|e| e.to_string())?;
    app.exit(0);
    Ok(())
}

/// After an update is installed. Stops every run, as quitting does, then starts the new version.
#[tauri::command]
async fn app_restart(app: AppHandle) -> Result<(), String> {
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || cancel_every_run(&handle))
        .await
        .map_err(|e| e.to_string())?;
    // The new version gets these arguments too, and after launch at login
    // `--background` would start it hidden while the person is using it.
    let mut env = app.env();
    env.args_os.retain(|arg| arg != BACKGROUND_ARG);
    let handle = app.clone();
    app.run_on_main_thread(move || {
        handle.cleanup_before_exit();
        tauri::process::restart(&env);
    })
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn runs_prune(runs: State<'_, Runs>, keep: Vec<String>) -> Result<(), String> {
    runs.prune(&keep);
    Ok(())
}

pub(crate) const MAIN_WINDOW: &str = "main";
/// Launch at login passes this, and the window then waits to be asked for.
const BACKGROUND_ARG: &str = "--background";

/// The configured size suits the smallest screens. On a bigger one the window opens
/// larger, so the sidebar, list and thread fit side by side without crowding.
fn fit_to_screen(window: &tauri::WebviewWindow) {
    let Ok(Some(monitor)) = window.current_monitor() else {
        return;
    };
    let area = monitor
        .work_area()
        .size
        .to_logical::<f64>(monitor.scale_factor());
    let size = tauri::LogicalSize::new(
        (area.width * 0.9).min(1600.0),
        (area.height * 0.9).min(1000.0),
    );
    let _ = window.set_size(size);
    let _ = window.center();
}

const ADD_REPO_MENU_ID: &str = "add-repo";
const RELOAD_MENU_ID: &str = "reload";
const CHECK_UPDATES_MENU_ID: &str = "check-updates";
const QUIT_MENU_ID: &str = "quit";

/// Where every way to quit leads. With runs going, the window asks first, and its
/// Quit calls `app_quit`. Closing the window only hides it, so runs keep going then.
pub(crate) fn request_quit(app: &AppHandle) {
    // Quitting stops agents' runs too, so they count as much as actions'.
    let running = app.state::<Runs>().running_count() + app.state::<AgentRuns>().0.running_count();
    if running == 0 {
        app.exit(0);
        return;
    }
    show_main_window(app);
    let _ = app.emit_to(MAIN_WINDOW, "quit-requested", running);
}

/// The standard Quit terminates the app directly, which can't be stopped to ask
/// first, so it's swapped for one that goes through `request_quit`.
fn replace_quit(app: &AppHandle, menu: &Menu<tauri::Wry>) -> tauri::Result<()> {
    let quit = MenuItem::with_id(
        app,
        QUIT_MENU_ID,
        format!("Quit {}", app.package_info().name),
        true,
        Some("CmdOrCtrl+Q"),
    )?;
    for item in menu.items()? {
        let Some(submenu) = item.as_submenu() else {
            continue;
        };
        for (index, entry) in submenu.items()?.iter().enumerate() {
            if let MenuItemKind::Predefined(predefined) = entry {
                if predefined.text()?.starts_with("Quit") {
                    submenu.remove(predefined)?;
                    return submenu.insert(&quit, index);
                }
            }
        }
    }
    Ok(())
}

/// Right after About in the app menu, where macOS apps keep it. Only macOS has that
/// menu, and only macOS release builds update themselves.
#[cfg(not(debug_assertions))]
fn add_check_for_updates(app: &AppHandle, menu: &Menu<tauri::Wry>) -> tauri::Result<()> {
    let app_menu = menu.items()?.into_iter().find_map(|item| {
        let submenu = item.as_submenu()?.clone();
        (submenu.text().ok()? == app.package_info().name).then_some(submenu)
    });
    let Some(app_menu) = app_menu else {
        return Ok(());
    };
    let check = MenuItem::with_id(
        app,
        CHECK_UPDATES_MENU_ID,
        "Check for Updates…",
        true,
        None::<&str>,
    )?;
    app_menu.insert(&check, 1)
}

/// The platform's standard menu, plus our own items in File and the app menu.
fn build_menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let menu = Menu::default(app)?;
    let add_repo = MenuItem::with_id(
        app,
        ADD_REPO_MENU_ID,
        "Add Repo…",
        true,
        Some("CmdOrCtrl+N"),
    )?;
    // Cmd+R stays with the webview, where it refreshes just the open PR, as in a browser.
    let reload = MenuItem::with_id(
        app,
        RELOAD_MENU_ID,
        "Reload Everything",
        true,
        Some("CmdOrCtrl+Shift+R"),
    )?;

    let file = menu.items()?.into_iter().find_map(|item| {
        let submenu = item.as_submenu()?.clone();
        (submenu.text().ok()? == "File").then_some(submenu)
    });
    match file {
        Some(file) => file.prepend_items(&[&add_repo, &reload])?,
        None => menu.insert(
            &Submenu::with_items(app, "File", true, &[&add_repo, &reload])?,
            1,
        )?,
    }
    replace_quit(app, &menu)?;
    #[cfg(not(debug_assertions))]
    add_check_for_updates(app, &menu)?;
    Ok(menu)
}

pub(crate) fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Menu items still work while the window is hidden, so they bring it back.
fn on_menu(app: &AppHandle, id: &str) {
    let event = match id {
        QUIT_MENU_ID => return request_quit(app),
        ADD_REPO_MENU_ID => "menu-add-repo",
        RELOAD_MENU_ID => "menu-reload",
        CHECK_UPDATES_MENU_ID => "menu-check-updates",
        _ => return,
    };
    show_main_window(app);
    let _ = app.emit(event, ());
}

#[cfg(debug_assertions)]
fn handlers() -> impl Fn(tauri::ipc::Invoke) -> bool + Send + Sync + 'static {
    tauri::generate_handler![
        gh_status,
        gt_state,
        git_branch_summary,
        git_local_pr,
        git_diff,
        git_missing_commits,
        git_fetch_commits,
        git_remotes,
        git_merge_base,
        git_rev_list,
        git_merge_file,
        git_show_file,
        git_worktrees,
        git_worktree_status,
        agent_worktree_prepare,
        agent_worktree_remove,
        agent_worktrees_list,
        agent_worktrees_root,
        agent_snapshot,
        editor_open,
        apfel_info,
        apfel_generate,
        github_request,
        github_upload,
        db_select,
        db_batch,
        run_start,
        run_start_piped,
        run_attach,
        run_input,
        run_resize,
        run_cancel,
        runs_list,
        runs_prune,
        agent_run_start,
        agent_run_cancel,
        agent_run_output,
        agent_runs_prune,
        agent_run_dir_write,
        mcp_port,
        mcp_open,
        mcp_close,
        mcp_reply,
        documents::document_read,
        documents::document_image,
        documents::document_comment_image_save,
        documents::document_comment_images_delete,
        documents::document_comment_images_delete_all,
        documents::documents_take_opened,
        app_quit,
        app_restart,
        tray::menu_bar_configure,
        drive::drive_result,
        drive::drive_close,
        drive::drive_reopen,
        drive::drive_resize,
        drive::drive_file_menu,
        drive::drive_menu_click,
        drive::drive_panel_show,
        drive::drive_panel_hide,
        drive::drive_tray_exists
    ]
}

#[cfg(not(debug_assertions))]
fn handlers() -> impl Fn(tauri::ipc::Invoke) -> bool + Send + Sync + 'static {
    tauri::generate_handler![
        gh_status,
        gt_state,
        git_branch_summary,
        git_local_pr,
        git_diff,
        git_missing_commits,
        git_fetch_commits,
        git_remotes,
        git_merge_base,
        git_rev_list,
        git_merge_file,
        git_show_file,
        git_worktrees,
        git_worktree_status,
        agent_worktree_prepare,
        agent_worktree_remove,
        agent_worktrees_list,
        agent_worktrees_root,
        agent_snapshot,
        editor_open,
        apfel_info,
        apfel_generate,
        github_request,
        github_upload,
        db_select,
        db_batch,
        run_start,
        run_start_piped,
        run_attach,
        run_input,
        run_resize,
        run_cancel,
        runs_list,
        runs_prune,
        agent_run_start,
        agent_run_cancel,
        agent_run_output,
        agent_runs_prune,
        agent_run_dir_write,
        mcp_port,
        mcp_open,
        mcp_close,
        mcp_reply,
        documents::document_read,
        documents::document_image,
        documents::document_comment_image_save,
        documents::document_comment_images_delete,
        documents::document_comment_images_delete_all,
        documents::documents_take_opened,
        app_quit,
        app_restart,
        tray::menu_bar_configure
    ]
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(target_os = "macos")]
    let builder = builder
        .plugin(tauri_nspanel::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![BACKGROUND_ARG]),
        ));

    // Only release builds, because installing replaces the app's bundle, and a dev
    // build has none: its binary's folder, `target/debug`, would be replaced instead.
    #[cfg(all(target_os = "macos", not(debug_assertions)))]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());

    builder
        // On the builder, not in `setup`: a launch by opening a file brings the files
        // before `setup` runs.
        .manage(documents::OpenedDocuments::default())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            // A driven debug build runs on a copy of the data, which leaves the real data alone.
            #[cfg(debug_assertions)]
            let dir = std::env::var_os("RVU_DATA_DIR")
                .map(std::path::PathBuf::from)
                .unwrap_or(dir);
            let db = Db::open(&dir.join("rvu.db"))?;
            app.manage(db);
            app.manage(documents::CommentImages(dir.join("documents")));
            app.manage(GitHub::new());
            app.manage(Runs::new(dir.join("runs")));
            let agent_paths = AgentPaths::new(&dir)?;
            app.manage(AgentRuns(Runs::new(agent_paths.runs.clone())));
            app.manage(agent_paths);
            let handle = app.handle().clone();
            let mcp = Mcp::start(&dir.join("mcp-port"), mcp::CALL_TIMEOUT, move |call| {
                let _ = handle.emit_to(MAIN_WINDOW, "mcp-call", call);
            })
            .map_err(|error| format!("rvu's server for agents couldn't start: {error}"))?;
            app.manage(McpServer(mcp));

            if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
                fit_to_screen(&window);
                if std::env::args().any(|arg| arg == BACKGROUND_ARG) {
                    let _ = window.hide();
                }
            }

            #[cfg(target_os = "macos")]
            mouse_nav::install(app.handle());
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
        .expect("error while building rvu")
        .run(|_app, _event| {
            #[cfg(target_os = "macos")]
            match _event {
                // Clicking the dock icon brings the hidden window back.
                tauri::RunEvent::Reopen { .. } => show_main_window(_app),
                tauri::RunEvent::Opened { urls } => documents::on_opened(_app, &urls),
                _ => {}
            }
        });
}
