//! rvu's own worktrees, where agents run: one per PR, at `<root>/<owner>/<name>/<number>`.
//!
//! The folder is the record, so nothing else keeps a list of them. Every command that
//! checks out files runs with hooks off, so a repo's `post-checkout` (husky's, say)
//! never runs for them. The worktrees stay detached, holding no branch of the user's.

use crate::tools::{git_checked, is_commit_id};
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

/// Adding a worktree checks out every file, which takes a while in a big repo.
const WORKTREE_TIMEOUT: Duration = Duration::from_secs(120);

/// Where agents' worktrees and run folders go, in the app's data folder.
pub struct AgentPaths {
    pub worktrees: PathBuf,
    pub runs: PathBuf,
}

impl AgentPaths {
    /// The worktrees folder is made and resolved up front, because `git worktree list`
    /// prints real paths, and they're told apart by starting with it. A data folder
    /// reached through a symlink, such as one under `/tmp`, would otherwise never match.
    pub fn new(data: &Path) -> std::io::Result<Self> {
        let worktrees = data.join("worktrees");
        fs::create_dir_all(&worktrees)?;
        Ok(Self {
            worktrees: fs::canonicalize(worktrees)?,
            runs: data.join("agent-runs"),
        })
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentWorktree {
    pub path: String,
    pub head: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentWorktreeEntry {
    pub repo: String,
    pub number: u64,
}

/// An owner or repo name GitHub allows, which can't name a path of its own.
fn is_name(part: &str) -> bool {
    !part.is_empty()
        && part != "."
        && part != ".."
        && part
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
}

/// The PR's worktree folder, or Err for a repo name that could lead out of `root`.
fn folder(root: &Path, repo: &str, number: u64) -> Result<PathBuf, String> {
    let (owner, name) = repo
        .split_once('/')
        .filter(|(owner, name)| is_name(owner) && is_name(name))
        .ok_or_else(|| format!("{repo} isn't a repo's name."))?;
    Ok(root.join(owner).join(name).join(number.to_string()))
}

/// Adds the PR's worktree at `head` from the checkout, or moves the one there to `head`
/// when told to. A move discards changes to tracked files and keeps untracked ones, so
/// dependencies an agent installed survive. Returns where the worktree ended up.
pub fn prepare(
    root: &Path,
    checkout: &str,
    repo: &str,
    number: u64,
    head: &str,
    move_to_head: bool,
) -> Result<AgentWorktree, String> {
    let folder = folder(root, repo, number)?;
    if !is_commit_id(head) {
        return Err(format!("{head} isn't a commit id."));
    }
    let path = folder.display().to_string();

    if !folder.join(".git").exists() {
        // `--force` also adds over a registration left after the folder was deleted with app data.
        git_checked(
            checkout,
            &[
                "-c",
                "core.hooksPath=/dev/null",
                "worktree",
                "add",
                "--force",
                "--detach",
                &path,
                head,
            ],
            WORKTREE_TIMEOUT,
        )?;
    } else if move_to_head {
        git_checked(
            &path,
            &[
                "-c",
                "core.hooksPath=/dev/null",
                "checkout",
                "-q",
                "--detach",
                "--force",
                head,
            ],
            WORKTREE_TIMEOUT,
        )?;
    }

    let head = git_checked(&path, &["rev-parse", "HEAD"], WORKTREE_TIMEOUT)?;
    Ok(AgentWorktree {
        path,
        head: head.trim().to_owned(),
    })
}

/// Removes the PR's worktree, with whatever is in it. Nothing to do when it's already gone.
pub fn remove(root: &Path, checkout: &str, repo: &str, number: u64) -> Result<(), String> {
    let folder = folder(root, repo, number)?;
    if !folder.exists() {
        return Ok(());
    }
    let path = folder.display().to_string();
    git_checked(
        checkout,
        &["worktree", "remove", "--force", &path],
        WORKTREE_TIMEOUT,
    )
    .map(drop)
}

/// Every PR that has a worktree, sorted by repo, then number.
pub fn list(root: &Path) -> Vec<AgentWorktreeEntry> {
    let mut entries = Vec::new();
    for (owner, owner_dir) in subfolders(root) {
        for (name, name_dir) in subfolders(&owner_dir) {
            for (number, _) in subfolders(&name_dir) {
                if let Ok(number) = number.parse() {
                    let repo = format!("{owner}/{name}");
                    entries.push(AgentWorktreeEntry { repo, number });
                }
            }
        }
    }
    entries.sort_by(|a, b| a.repo.cmp(&b.repo).then(a.number.cmp(&b.number)));
    entries
}

/// The folders in `dir` with their names, or none when it can't be read.
fn subfolders(dir: &Path) -> Vec<(String, PathBuf)> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    entries
        .flatten()
        .filter(|entry| entry.path().is_dir())
        .filter_map(|entry| Some((entry.file_name().into_string().ok()?, entry.path())))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::os::unix::fs::PermissionsExt;
    use std::process::Command;

    struct Repo {
        dir: PathBuf,
        checkout: String,
        first: String,
        second: String,
        /// Touched by the repo's `post-checkout` hook, so it shows whether hooks ran.
        marker: PathBuf,
    }

    fn git(dir: &Path, args: &[&str]) -> String {
        let out = Command::new("git")
            .arg("-C")
            .arg(dir)
            .args([
                "-c",
                "user.name=t",
                "-c",
                "user.email=t@t",
                "-c",
                "commit.gpgsign=false",
            ])
            .args(args)
            .output()
            .unwrap();
        assert!(
            out.status.success(),
            "git {args:?}: {}",
            String::from_utf8_lossy(&out.stderr)
        );
        String::from_utf8_lossy(&out.stdout).trim().to_owned()
    }

    /// A repo with two commits, and a `post-checkout` hook that touches the marker.
    fn repo(name: &str) -> Repo {
        let dir = std::env::temp_dir().join(format!("rvu-agent-wt-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let checkout = dir.join("repo");
        fs::create_dir_all(&checkout).unwrap();
        git(&checkout, &["init", "-q", "-b", "main"]);
        fs::write(checkout.join("a.txt"), "one\n").unwrap();
        git(&checkout, &["add", "-A"]);
        git(&checkout, &["commit", "-qm", "one"]);
        let first = git(&checkout, &["rev-parse", "HEAD"]);
        fs::write(checkout.join("a.txt"), "two\n").unwrap();
        git(&checkout, &["commit", "-qam", "two"]);
        let second = git(&checkout, &["rev-parse", "HEAD"]);

        let marker = dir.join("hook-ran");
        let hook = checkout.join(".git/hooks/post-checkout");
        fs::write(&hook, format!("#!/bin/sh\ntouch '{}'\n", marker.display())).unwrap();
        fs::set_permissions(&hook, fs::Permissions::from_mode(0o755)).unwrap();

        Repo {
            checkout: checkout.display().to_string(),
            dir,
            first,
            second,
            marker,
        }
    }

    fn is_detached(path: &str) -> bool {
        !Command::new("git")
            .args(["-C", path, "symbolic-ref", "-q", "HEAD"])
            .status()
            .unwrap()
            .success()
    }

    #[test]
    fn paths_resolve_a_data_folder_reached_through_a_symlink() {
        let dir = std::env::temp_dir().join(format!("rvu-agent-paths-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("real")).unwrap();
        std::os::unix::fs::symlink(dir.join("real"), dir.join("link")).unwrap();

        let paths = AgentPaths::new(&dir.join("link")).unwrap();

        let real = fs::canonicalize(dir.join("real")).unwrap();
        assert_eq!(paths.worktrees, real.join("worktrees"));
        assert!(paths.worktrees.is_dir());
    }

    #[test]
    fn prepare_adds_a_detached_worktree_without_hooks() {
        let repo = repo("add");
        let root = repo.dir.join("worktrees");

        let worktree = prepare(&root, &repo.checkout, "o/r", 7, &repo.first, true).unwrap();

        assert_eq!(worktree.path, root.join("o/r/7").display().to_string());
        assert_eq!(worktree.head, repo.first);
        assert!(is_detached(&worktree.path));
        assert!(!repo.marker.exists());
    }

    #[test]
    fn prepare_moves_to_the_head_without_hooks_and_keeps_untracked_files() {
        let repo = repo("move");
        let root = repo.dir.join("worktrees");
        let worktree = prepare(&root, &repo.checkout, "o/r", 7, &repo.first, true).unwrap();
        let path = PathBuf::from(&worktree.path);
        fs::write(path.join("a.txt"), "edited\n").unwrap();
        fs::create_dir_all(path.join("node_modules")).unwrap();
        fs::write(path.join("node_modules/x"), "installed\n").unwrap();

        let moved = prepare(&root, &repo.checkout, "o/r", 7, &repo.second, true).unwrap();

        assert_eq!(moved.head, repo.second);
        assert_eq!(fs::read_to_string(path.join("a.txt")).unwrap(), "two\n");
        assert!(path.join("node_modules/x").exists());
        assert!(!repo.marker.exists());

        // The same move with hooks on runs the hook, so it was live all along.
        git(&path, &["checkout", "-q", "--detach", &repo.first]);
        assert!(repo.marker.exists());
    }

    #[test]
    fn prepare_stays_where_it_is_when_told_not_to_move() {
        let repo = repo("stay");
        let root = repo.dir.join("worktrees");
        prepare(&root, &repo.checkout, "o/r", 7, &repo.first, true).unwrap();

        let worktree = prepare(&root, &repo.checkout, "o/r", 7, &repo.second, false).unwrap();

        assert_eq!(worktree.head, repo.first);
    }

    #[test]
    fn remove_deletes_the_worktree() {
        let repo = repo("remove");
        let root = repo.dir.join("worktrees");
        let worktree = prepare(&root, &repo.checkout, "o/r", 7, &repo.first, true).unwrap();

        remove(&root, &repo.checkout, "o/r", 7).unwrap();

        assert!(!Path::new(&worktree.path).exists());
        let listed = git(Path::new(&repo.checkout), &["worktree", "list"]);
        assert!(!listed.contains("o/r/7"), "{listed}");
        // Already gone is fine.
        remove(&root, &repo.checkout, "o/r", 7).unwrap();
    }

    #[test]
    fn list_names_repo_and_number() {
        let repo = repo("list");
        let root = repo.dir.join("worktrees");
        prepare(&root, &repo.checkout, "o/s", 9, &repo.first, true).unwrap();
        prepare(&root, &repo.checkout, "o/r", 7, &repo.first, true).unwrap();

        let entries: Vec<(String, u64)> = list(&root)
            .into_iter()
            .map(|entry| (entry.repo, entry.number))
            .collect();

        assert_eq!(entries, [("o/r".to_owned(), 7), ("o/s".to_owned(), 9)]);
    }

    #[test]
    fn refuses_names_that_leave_the_folder() {
        let repo = repo("names");
        let root = repo.dir.join("worktrees");

        for name in ["../x", "o/..", "o"] {
            assert!(prepare(&root, &repo.checkout, name, 7, &repo.first, true).is_err());
            assert!(remove(&root, &repo.checkout, name, 7).is_err());
        }

        assert!(!root.exists());
        assert!(!repo.dir.join("x").exists());
    }
}
