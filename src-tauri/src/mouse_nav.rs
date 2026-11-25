//! The mouse's back and forward buttons, and swipes, caught here and sent on as a
//! `navigate` event. WKWebView doesn't pass swipes to the page, and the side buttons
//! only reach it through wry, which gets them wrong.

use std::ptr::NonNull;

use block2::RcBlock;
use objc2_app_kit::{NSEvent, NSEventMask, NSEventType, NSWindow};
use tauri::{AppHandle, Emitter, Manager};

use crate::MAIN_WINDOW;

/// AppKit counts from 0 for the left button, so these are the fourth and fifth.
const BACK_BUTTON: isize = 3;
const FORWARD_BUTTON: isize = 4;

/// Must run on the main thread, as `setup` does.
pub fn install(app: &AppHandle) {
    let Some(window_number) = main_window_number(app) else {
        return;
    };

    let app = app.clone();
    let handler = RcBlock::new(move |event: NonNull<NSEvent>| -> *mut NSEvent {
        // SAFETY: AppKit hands the monitor a valid event for the length of the call.
        let event_ref = unsafe { event.as_ref() };

        // The menu bar's panel has no history to go through.
        if event_ref.windowNumber() == window_number {
            if let Some(direction) = direction(event_ref) {
                let _ = app.emit_to(MAIN_WINDOW, "navigate", direction);
            }
        }

        // wry answers side buttons with a script of its own that calls `history.back()`
        // and throws when the page is zoomed, as it looks up the element under the
        // pointer in unzoomed coordinates. Swallowed, so `navigate` is the only answer.
        if is_side_button(event_ref) {
            return std::ptr::null_mut();
        }
        event.as_ptr()
    });

    // SAFETY: the handler returns the event it was given, a valid pointer, or null,
    // which AppKit takes as the event being consumed.
    let monitor = unsafe {
        NSEvent::addLocalMonitorForEventsMatchingMask_handler(
            NSEventMask::OtherMouseDown | NSEventMask::OtherMouseUp | NSEventMask::Swipe,
            &handler,
        )
    };
    // It's for as long as the app runs, so it's never removed.
    std::mem::forget(monitor);
}

fn main_window_number(app: &AppHandle) -> Option<isize> {
    let pointer = app.get_webview_window(MAIN_WINDOW)?.ns_window().ok()?;
    // SAFETY: Tauri's `ns_window` is the window's live NSWindow, and the main window
    // only ever hides, so the number stays its own.
    let window = unsafe { &*pointer.cast::<NSWindow>() };
    Some(window.windowNumber())
}

fn is_side_button(event: &NSEvent) -> bool {
    matches!(
        event.r#type(),
        NSEventType::OtherMouseDown | NSEventType::OtherMouseUp
    ) && matches!(event.buttonNumber(), BACK_BUTTON | FORWARD_BUTTON)
}

fn direction(event: &NSEvent) -> Option<&'static str> {
    match event.r#type() {
        NSEventType::OtherMouseUp => match event.buttonNumber() {
            BACK_BUTTON => Some("back"),
            FORWARD_BUTTON => Some("forward"),
            _ => None,
        },
        // Some mice send their side buttons as swipes. Positive is a swipe to the right,
        // which in Safari goes back.
        NSEventType::Swipe if event.deltaX() > 0.0 => Some("back"),
        NSEventType::Swipe if event.deltaX() < 0.0 => Some("forward"),
        _ => None,
    }
}
