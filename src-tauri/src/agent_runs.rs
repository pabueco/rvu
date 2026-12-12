//! Agents' runs, kept apart from action runs: the webview prunes action logs by its
//! own list, which would otherwise take agents' output with it. Each run has a folder
//! next to its log, `<root>/<run id>/`, with what rvu tells the agent about the PR.

use crate::runs::{is_run_id, Runs};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

/// The agents' own registry, logging to `<app data>/agent-runs`.
pub struct AgentRuns(pub Runs);

/// How much of a run's output Show output gets: its end, where an error would be.
pub const OUTPUT_TAIL: usize = 16 * 1024;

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

/// Deletes the run folders not in `keep`. Logs are `Runs::prune`'s.
pub fn prune_run_dirs(root: &Path, keep: &[String]) {
    let keep: HashSet<&str> = keep.iter().map(String::as_str).collect();
    let Ok(entries) = std::fs::read_dir(root) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name();
        if path.is_dir() && !name.to_str().is_some_and(|name| keep.contains(name)) {
            let _ = std::fs::remove_dir_all(path);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("rvu-agent-runs-{name}-{}", std::process::id()));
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
    fn prune_removes_run_dirs_not_kept() {
        let root = temp_dir("prune");
        std::fs::create_dir_all(root.join("a")).unwrap();
        std::fs::create_dir_all(root.join("b")).unwrap();

        prune_run_dirs(&root, &["a".to_owned()]);

        assert!(root.join("a").exists());
        assert!(!root.join("b").exists());
    }
}
