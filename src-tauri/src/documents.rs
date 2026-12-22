//! Markdown files on disk, for the Documents reader: reading them, the images they
//! show, and the ones opened with rvu from Finder or dropped on it. Also the images in
//! the comments on them, which live in rvu's own data folder.

use serde::Serialize;
use std::fs;
use std::io::ErrorKind;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::time::UNIX_EPOCH;
use tauri::ipc::{InvokeBody, Request, Response};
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

/// Where the images in comments are kept, in one folder for each document.
pub struct CommentImages(pub PathBuf);

impl CommentImages {
    fn save(&self, document_id: &str, name: &str, bytes: &[u8]) -> Result<PathBuf, String> {
        let path = self.path_of(document_id, name)?;
        if !has_extension(&path, IMAGES) {
            return Err(format!("{name} isn't an image."));
        }

        fs::create_dir_all(self.folder_of(document_id)?).map_err(io_error)?;
        fs::write(&path, bytes).map_err(io_error)?;
        Ok(path)
    }

    fn delete(&self, document_id: &str, names: &[String]) -> Result<(), String> {
        for name in names {
            ignore_missing(fs::remove_file(self.path_of(document_id, name)?))?;
        }
        Ok(())
    }

    fn delete_all(&self, document_id: &str) -> Result<(), String> {
        ignore_missing(fs::remove_dir_all(self.folder_of(document_id)?))
    }

    fn folder_of(&self, document_id: &str) -> Result<PathBuf, String> {
        Ok(self.0.join(single_segment(document_id)?))
    }

    fn path_of(&self, document_id: &str, name: &str) -> Result<PathBuf, String> {
        Ok(self.folder_of(document_id)?.join(single_segment(name)?))
    }
}

#[tauri::command]
pub async fn document_read(path: String) -> Result<DocumentFile, String> {
    read(Path::new(&path))
}

/// The bytes of an image a document shows, which the page can't load from disk itself.
#[tauri::command]
pub async fn document_image(path: String) -> Result<Response, String> {
    read_image(Path::new(&path)).map(Response::new)
}

/// Keeps an image pasted into a comment, and says where. The bytes come as the raw body, so
/// the rest comes in headers.
#[tauri::command]
pub async fn document_comment_image_save(
    images: State<'_, CommentImages>,
    request: Request<'_>,
) -> Result<String, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("expected the image as raw bytes".into());
    };
    let header = |name: &str| {
        request
            .headers()
            .get(name)
            .and_then(|value| value.to_str().ok())
            .ok_or_else(|| format!("the image has no {name}"))
    };

    let path = images.save(header("x-document-id")?, header("x-file-name")?, bytes)?;
    Ok(path.to_string_lossy().into_owned())
}

#[tauri::command]
pub async fn document_comment_images_delete(
    images: State<'_, CommentImages>,
    document_id: String,
    names: Vec<String>,
) -> Result<(), String> {
    images.delete(&document_id, &names)
}

#[tauri::command]
pub async fn document_comment_images_delete_all(
    images: State<'_, CommentImages>,
    document_id: String,
) -> Result<(), String> {
    images.delete_all(&document_id)
}

#[tauri::command]
pub fn documents_take_opened(opened: State<'_, OpenedDocuments>) -> Vec<String> {
    std::mem::take(&mut *opened.0.lock().unwrap())
}

/// Files opened with rvu from Finder, or dropped on its Dock icon.
#[cfg(target_os = "macos")]
pub fn on_opened(app: &tauri::AppHandle, urls: &[tauri::Url]) {
    // Only `file://` URLs have a file path.
    open(app, urls.iter().filter_map(|url| url.to_file_path().ok()));
}

/// Opens the files just dropped on the page, which only learns their names.
/// Not async, so it runs on the main thread, as AppKit wants.
#[cfg(target_os = "macos")]
#[tauri::command]
pub fn documents_open_dropped(app: tauri::AppHandle) {
    open(&app, dropped_files().into_iter());
}

/// The files of the last drag, which its pasteboard keeps until the next one starts.
#[cfg(target_os = "macos")]
fn dropped_files() -> Vec<PathBuf> {
    use objc2_app_kit::{NSPasteboard, NSPasteboardNameDrag, NSPasteboardTypeFileURL};
    use objc2_foundation::NSURL;

    // SAFETY: AppKit's own constants, there for the app's life.
    let (drag, file_url) = unsafe { (NSPasteboardNameDrag, NSPasteboardTypeFileURL) };
    let items = NSPasteboard::pasteboardWithName(drag).pasteboardItems();

    items
        .iter()
        .flatten()
        .filter_map(|item| NSURL::URLWithString(&*item.stringForType(file_url)?))
        // Finder can give a file's id in place of its path.
        .filter_map(|url| url.filePathURL()?.to_file_path())
        .collect()
}

/// Keeps the markdown files, tells the window, and brings it up.
#[cfg(target_os = "macos")]
fn open(app: &tauri::AppHandle, files: impl Iterator<Item = PathBuf>) {
    use tauri::{Emitter, Manager};

    let paths: Vec<String> = files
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

/// An id or a file name, which can't lead out of its folder.
fn single_segment(name: &str) -> Result<&str, String> {
    let mut components = Path::new(name).components();
    match (components.next(), components.next()) {
        (Some(Component::Normal(only)), None) if only == name => Ok(name),
        _ => Err(format!("{name} isn't a plain file name.")),
    }
}

fn ignore_missing(result: std::io::Result<()>) -> Result<(), String> {
    match result {
        Err(error) if error.kind() != ErrorKind::NotFound => Err(error.to_string()),
        _ => Ok(()),
    }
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
    fn refuses_files_that_are_not_markdown() {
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

    #[test]
    fn saves_an_image_in_the_documents_folder() {
        let root = temp_dir("save");
        let images = CommentImages(root.clone());

        let path = images.save("d1", "shot.png", &[1, 2, 3]).unwrap();

        assert_eq!(path, root.join("d1").join("shot.png"));
        assert_eq!(fs::read(&path).unwrap(), vec![1, 2, 3]);
    }

    #[test]
    fn refuses_names_with_folders() {
        let images = CommentImages(temp_dir("escape"));

        for (id, name) in [("d1", "../a.png"), ("d1", "a/b.png"), ("..", "a.png")] {
            assert!(images.save(id, name, &[1]).is_err(), "{id}/{name}");
            assert!(
                images.delete(id, &[name.to_owned()]).is_err(),
                "{id}/{name}"
            );
        }
        assert!(images.delete_all("..").is_err());
    }

    #[test]
    fn refuses_other_extensions() {
        let images = CommentImages(temp_dir("extension"));

        assert!(images.save("d1", "a.md", &[1]).is_err());
    }

    #[test]
    fn deletes_only_the_named_images() {
        let root = temp_dir("delete");
        let images = CommentImages(root.clone());
        images.save("d1", "a.png", &[1]).unwrap();
        images.save("d1", "b.png", &[2]).unwrap();

        // One that's already gone is fine.
        let names = ["gone.png".to_owned(), "a.png".to_owned()];
        images.delete("d1", &names).unwrap();

        assert!(!root.join("d1/a.png").exists());
        assert!(root.join("d1/b.png").exists());
    }

    #[test]
    fn deletes_a_documents_folder() {
        let root = temp_dir("delete-all");
        let images = CommentImages(root.clone());
        images.save("d1", "a.png", &[1]).unwrap();
        images.save("d2", "a.png", &[2]).unwrap();

        images.delete_all("d1").unwrap();
        images.delete_all("d1").unwrap();

        assert!(!root.join("d1").exists());
        assert!(root.join("d2/a.png").exists());
    }
}
