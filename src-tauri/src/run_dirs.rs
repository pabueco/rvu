//! Each run's folder, `<root>/<run id>/`, with what its agent needs to reach rvu. Logs are
//! elsewhere, in `runs.rs`. The root's name stays, as session commands the user copied name a
//! file in it.

use crate::runs::is_run_id;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

/// A file name with no folder in it, so it stays in the run folder.
fn is_file_name(name: &str) -> bool {
    !name.is_empty() && name != "." && name != ".." && !name.contains('/')
}

/// Writes the run's folder with these files, by name, and returns where it is.
pub fn write_run_dir(
    root: &Path,
    run_id: &str,
    files: &HashMap<String, String>,
) -> Result<PathBuf, String> {
    if !is_run_id(run_id) {
        return Err("invalid run id".into());
    }
    if let Some(name) = files.keys().find(|name| !is_file_name(name)) {
        return Err(format!("{name} isn't a file name."));
    }

    let dir = root.join(run_id);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    for (name, content) in files {
        std::fs::write(dir.join(name), content).map_err(|e| e.to_string())?;
    }
    Ok(dir)
}

/// Deletes everything in `root` but the folders in `keep`, also logs from when they were kept here.
pub fn prune_run_dirs(root: &Path, keep: &[String]) {
    let keep: HashSet<&str> = keep.iter().map(String::as_str).collect();
    let Ok(entries) = std::fs::read_dir(root) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name();
        if !path.is_dir() {
            let _ = std::fs::remove_file(path);
        } else if !name.to_str().is_some_and(|name| keep.contains(name)) {
            let _ = std::fs::remove_dir_all(path);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("rvu-run-dirs-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn run_dir_write_writes_its_files() {
        let root = temp_dir("write");
        let files = HashMap::from([("pr.json".to_owned(), "{}".to_owned())]);

        let dir = write_run_dir(&root, "run-1", &files).unwrap();

        assert_eq!(dir, root.join("run-1"));
        assert_eq!(std::fs::read_to_string(dir.join("pr.json")).unwrap(), "{}");
    }

    #[test]
    fn run_dir_write_refuses_names_with_slashes() {
        let root = temp_dir("refuse");
        for name in ["../x", "a/b"] {
            let files = HashMap::from([(name.to_owned(), String::new())]);
            assert!(write_run_dir(&root, "run-1", &files).is_err(), "{name}");
        }
        let files = HashMap::from([("pr.json".to_owned(), String::new())]);
        for run_id in ["../x", "a/b", "a.b", ""] {
            assert!(write_run_dir(&root, run_id, &files).is_err(), "{run_id}");
        }
        assert_eq!(std::fs::read_dir(&root).unwrap().count(), 0);
    }

    #[test]
    fn prune_keeps_only_the_folders_asked_for() {
        let root = temp_dir("prune");
        std::fs::create_dir_all(root.join("a")).unwrap();
        std::fs::create_dir_all(root.join("b")).unwrap();
        std::fs::write(root.join("a.log"), "").unwrap();

        prune_run_dirs(&root, &["a".to_owned()]);

        assert!(root.join("a").exists());
        assert!(!root.join("b").exists());
        assert!(!root.join("a.log").exists());
    }
}
