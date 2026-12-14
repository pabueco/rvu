//! Markdown files on disk, for the Documents reader: reading them, the images they
//! show, and the ones opened with rvu from Finder.

use serde::Serialize;
use std::fs;
use std::io::ErrorKind;
use std::path::Path;
use std::sync::Mutex;
use std::time::UNIX_EPOCH;
use tauri::ipc::Response;
use tauri::State;

/// What `document_read` says when the file isn't there, so the reader can say it's gone.
pub const NOT_FOUND: &str = "not_found";

const MARKDOWN: &[&str] = &["md", "markdown"];
const IMAGES: &[&str] = &["png", "jpg", "jpeg", "gif", "webp", "svg"];

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentFile {
    pub text: String,
    pub modified_ms: u64,
}

/// Paths opened with rvu, kept until the window takes them: a launch by opening a file
/// brings them before the page can listen.
#[derive(Default)]
pub struct OpenedDocuments(Mutex<Vec<String>>);

#[tauri::command]
pub async fn document_read(path: String) -> Result<DocumentFile, String> {
    read(Path::new(&path))
}

/// The bytes of an image a document shows, which the page can't load from disk itself.
#[tauri::command]
pub async fn document_image(path: String) -> Result<Response, String> {
    read_image(Path::new(&path)).map(Response::new)
}

#[tauri::command]
pub fn documents_take_opened(opened: State<'_, OpenedDocuments>) -> Vec<String> {
    std::mem::take(&mut *opened.0.lock().unwrap())
}

/// Keeps the markdown files among those opened with rvu, tells the window, and brings it up.
#[cfg(target_os = "macos")]
pub fn on_opened(app: &tauri::AppHandle, urls: &[tauri::Url]) {
    use tauri::{Emitter, Manager};

    // Only `file://` URLs have a file path.
    let paths: Vec<String> = urls
        .iter()
        .filter_map(|url| url.to_file_path().ok())
        .filter(|path| has_extension(path, MARKDOWN))
        .map(|path| path.to_string_lossy().into_owned())
        .collect();
    if paths.is_empty() {
        return;
    }

    app.state::<OpenedDocuments>()
        .0
        .lock()
        .unwrap()
        .extend(paths);
    let _ = app.emit_to(crate::MAIN_WINDOW, "documents-opened", ());
    crate::show_main_window(app);
}

fn read(path: &Path) -> Result<DocumentFile, String> {
    if !has_extension(path, MARKDOWN) {
        return Err(format!("{} isn't a markdown file.", path.display()));
    }

    let text = fs::read_to_string(path).map_err(io_error)?;
    let modified = fs::metadata(path)
        .and_then(|metadata| metadata.modified())
        .map_err(io_error)?;
    let modified_ms = modified
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| since.as_millis() as u64);
    Ok(DocumentFile { text, modified_ms })
}

fn read_image(path: &Path) -> Result<Vec<u8>, String> {
    if !has_extension(path, IMAGES) {
        return Err(format!("{} isn't an image.", path.display()));
    }
    fs::read(path).map_err(io_error)
}

fn has_extension(path: &Path, allowed: &[&str]) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| allowed.iter().any(|ok| extension.eq_ignore_ascii_case(ok)))
}

fn io_error(error: std::io::Error) -> String {
    match error.kind() {
        ErrorKind::NotFound => NOT_FOUND.to_owned(),
        _ => error.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("rvu-documents-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn reads_a_markdown_file() {
        let path = temp_dir("read").join("plan.md");
        fs::write(&path, "# Plan\n").unwrap();

        let file = read(&path).unwrap();

        assert_eq!(file.text, "# Plan\n");
        assert!(file.modified_ms > 0);
    }

    #[test]
    fn refuses_other_extensions() {
        let path = temp_dir("refuse").join("notes.txt");
        fs::write(&path, "notes").unwrap();

        assert!(read(&path).is_err());
    }

    #[test]
    fn says_when_missing() {
        let path = temp_dir("missing").join("gone.md");

        assert_eq!(read(&path).unwrap_err(), NOT_FOUND);
    }

    #[test]
    fn serves_images_only() {
        let dir = temp_dir("images");
        fs::write(dir.join("shot.png"), [1, 2, 3]).unwrap();
        fs::write(dir.join("plan.md"), "# Plan\n").unwrap();

        assert_eq!(read_image(&dir.join("shot.png")).unwrap(), vec![1, 2, 3]);
        assert!(read_image(&dir.join("plan.md")).is_err());
    }
}
