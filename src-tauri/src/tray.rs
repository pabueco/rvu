//! The menu bar item: an icon with the inbox count, and a panel listing the inbox.
//! The panel is a second webview that only shows what the main window sends it.
//!
//! It's an NSPanel because activating the app would bring the main window forward
//! every time it opened, and a normal window can't appear over a full-screen app.

// The `panel_event!` macro needs the `-> ()` it's flagged for.
#![allow(clippy::unused_unit)]

use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::utils::config::BackgroundThrottlingPolicy;
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Rect, Size, WebviewUrl};
use tauri_nspanel::{
    tauri_panel, CollectionBehavior, ManagerExt, PanelBuilder, PanelLevel, StyleMask,
    TrackingAreaOptions,
};

const TRAY_ID: &str = "menu-bar";
const PANEL_LABEL: &str = "menu-bar-panel";
const PANEL_WIDTH: f64 = 380.0;
const PANEL_HEIGHT: f64 = 560.0;
const PANEL_CORNER_RADIUS: f64 = 10.0;
const PANEL_GAP: f64 = 4.0;
const SCREEN_MARGIN: f64 = 8.0;
const OPEN_MENU_ID: &str = "menu-bar-open";
const QUIT_MENU_ID: &str = "menu-bar-quit";

/// Clicking the icon with the panel open first hides it, as the panel loses focus. A
/// click this soon after is that same click, so it doesn't open the panel again.
const REOPEN_AFTER: Duration = Duration::from_millis(200);

tauri_panel! {
    panel!(InboxPanel {
        config: {
            can_become_key_window: true,
            can_become_main_window: false,
            is_floating_panel: true
        }
        // Hover styles need this, as the app usually isn't active with the panel up.
        with: {
            tracking_area: {
                options: TrackingAreaOptions::new()
                    .active_always()
                    .mouse_entered_and_exited()
                    .mouse_moved(),
                auto_resize: true
            }
        }
    })

    panel_event!(InboxPanelEvents {
        window_did_resign_key(notification: &NSNotification) -> ()
    })
}

#[derive(Default)]
struct LastHidden(Mutex<Option<Instant>>);

fn hide_panel(app: &AppHandle) {
    let Ok(panel) = app.get_webview_panel(PANEL_LABEL) else {
        return;
    };
    panel.hide();
    if let Ok(mut last) = app.state::<LastHidden>().0.lock() {
        *last = Some(Instant::now());
    }
}

fn build_panel(app: &AppHandle) -> tauri::Result<()> {
    if app.get_webview_panel(PANEL_LABEL).is_ok() {
        return Ok(());
    }
    let panel = PanelBuilder::<_, InboxPanel>::new(app, PANEL_LABEL)
        .url(WebviewUrl::App("index.html".into()))
        .title("CodeComms Inbox")
        .size(Size::Logical(LogicalSize::new(PANEL_WIDTH, PANEL_HEIGHT)))
        .resizable(false)
        .level(PanelLevel::Floating)
        .style_mask(StyleMask::empty().borderless().nonactivating_panel())
        .collection_behavior(
            CollectionBehavior::new()
                .can_join_all_spaces()
                .full_screen_auxiliary()
                .ignores_cycle(),
        )
        .has_shadow(true)
        .transparent(true)
        .corner_radius(PANEL_CORNER_RADIUS)
        .with_window(|window| {
            window
                .decorations(false)
                .transparent(true)
                .visible(false)
                .skip_taskbar(true)
                // Otherwise it would only catch up on the inbox once it's opened.
                .background_throttling(BackgroundThrottlingPolicy::Disabled)
        })
        .build()?;

    let events = InboxPanelEvents::new();
    let handle = app.clone();
    events.window_did_resign_key(move |_| hide_panel(&handle));
    panel.set_event_handler(Some(events.as_ref()));
    Ok(())
}

/// Centred under the icon, and kept on its screen.
fn place_panel(app: &AppHandle, icon: &Rect) -> tauri::Result<()> {
    let Some(window) = app.get_webview_window(PANEL_LABEL) else {
        return Ok(());
    };
    let scale = window.scale_factor()?;
    let at = icon.position.to_physical::<f64>(scale);
    let size = icon.size.to_physical::<f64>(scale);
    let monitor = app.monitor_from_point(at.x, at.y)?;
    let scale = monitor.as_ref().map_or(scale, |m| m.scale_factor());

    let mut x = (at.x + size.width / 2.0) / scale - PANEL_WIDTH / 2.0;
    let y = (at.y + size.height) / scale + PANEL_GAP;
    if let Some(monitor) = monitor {
        let left = f64::from(monitor.position().x) / scale;
        let right = left + f64::from(monitor.size().width) / scale;
        x = x
            .min(right - PANEL_WIDTH - SCREEN_MARGIN)
            .max(left + SCREEN_MARGIN);
    }
    window.set_position(LogicalPosition::new(x, y))
}

pub(crate) fn show_panel(app: &AppHandle) {
    if let Ok(panel) = app.get_webview_panel(PANEL_LABEL) {
        panel.show_and_make_key();
        let _ = app.emit_to(crate::MAIN_WINDOW, "menu-bar-opened", ());
    }
}

fn toggle_panel(app: &AppHandle, icon: &Rect) {
    let Ok(panel) = app.get_webview_panel(PANEL_LABEL) else {
        return;
    };
    if panel.is_visible() {
        hide_panel(app);
        return;
    }
    let just_hidden = app
        .state::<LastHidden>()
        .0
        .lock()
        .ok()
        .and_then(|last| *last)
        .is_some_and(|at| at.elapsed() < REOPEN_AFTER);
    if just_hidden {
        return;
    }
    let _ = place_panel(app, icon);
    show_panel(app);
}

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, OPEN_MENU_ID, "Open CodeComms", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, QUIT_MENU_ID, "Quit CodeComms", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &quit])?;

    TrayIconBuilder::with_id(TRAY_ID)
        .icon(tauri::include_image!("icons/tray.png"))
        .icon_as_template(true)
        .tooltip("CodeComms")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            OPEN_MENU_ID => crate::show_main_window(app),
            QUIT_MENU_ID => crate::request_quit(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                rect,
                ..
            } = event
            {
                toggle_panel(tray.app_handle(), &rect);
            }
        })
        .build(app)?;
    Ok(())
}

/// From the main window once it has the setting and the count, so the setup and
/// sign-in screens show no icon. Not async, because AppKit needs the main thread.
#[tauri::command]
pub fn menu_bar_configure(app: AppHandle, visible: bool, count: u32) -> Result<(), String> {
    if !visible {
        hide_panel(&app);
        app.remove_tray_by_id(TRAY_ID);
        return Ok(());
    }
    if app.try_state::<LastHidden>().is_none() {
        app.manage(LastHidden::default());
    }
    if app.tray_by_id(TRAY_ID).is_none() {
        build_panel(&app).map_err(|e| e.to_string())?;
        build_tray(&app).map_err(|e| e.to_string())?;
    }
    let tray = app.tray_by_id(TRAY_ID).ok_or("no menu bar item")?;
    let title = (count > 0).then(|| count.to_string());
    tray.set_title(title).map_err(|e| e.to_string())
}
