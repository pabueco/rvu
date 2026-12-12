//! Snapshots of the user's own folder, where agents on their own PR run.
//!
//! Everything goes through a temporary index, so the folder's files, index, stash and refs
//! stay as they were. The commit is only in the object store, where nothing points at it.

use crate::tools::{git_checked, git_command, run_git};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

/// `git add -A` hashes every changed file, which takes a while in a big repo.
const SNAPSHOT_TIMEOUT: Duration = Duration::from_secs(60);

const HOOKS_OFF: &str = "core.hooksPath=/dev/null";

/// An identity of rvu's own, so a folder without one set can still be snapshotted.
const IDENTITY: [(&str, &str); 4] = [
    ("GIT_AUTHOR_NAME", "rvu"),
    ("GIT_AUTHOR_EMAIL", "rvu@localhost"),
    ("GIT_COMMITTER_NAME", "rvu"),
    ("GIT_COMMITTER_EMAIL", "rvu@localhost"),
];

/// A file in the temp folder, removed when dropped, whatever happened meanwhile. Its lock goes too:
/// a `git add` killed at the timeout leaves one beside it.
struct TempFile(PathBuf);

impl TempFile {
    fn new() -> Self {
        static COUNT: AtomicU64 = AtomicU64::new(0);
        let n = COUNT.fetch_add(1, Ordering::Relaxed);
        let name = format!("rvu-snapshot-index-{}-{n}", std::process::id());
        Self(std::env::temp_dir().join(name))
    }
}

impl Drop for TempFile {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
        let _ = fs::remove_file(lock_of(&self.0));
    }
}

/// The lock git takes beside an index while it writes it.
fn lock_of(index: &Path) -> PathBuf {
    let mut lock = index.as_os_str().to_owned();
    lock.push(".lock");
    PathBuf::from(lock)
}

/// The copy keeps the index's modified time: git rehashes the entries changed as late as the index
/// itself (racy git), and a newer copy would trust their stat data instead.
fn copy_index(own: &Path, copy: &Path) -> Result<(), String> {
    let modified = fs::metadata(own)
        .and_then(|meta| meta.modified())
        .map_err(|e| e.to_string())?;
    fs::copy(own, copy).map_err(|e| e.to_string())?;
    fs::File::options()
        .write(true)
        .open(copy)
        .and_then(|file| file.set_modified(modified))
        .map_err(|e| e.to_string())
}

/// Git in the folder, with hooks off and the temporary index.
fn git(folder: &str, index: &Path, args: &[&str]) -> Result<String, String> {
    let mut cmd = git_command(folder);
    cmd.env("GIT_INDEX_FILE", index)
        .envs(IDENTITY)
        .args(["-c", HOOKS_OFF])
        .args(args);
    run_git(cmd, SNAPSHOT_TIMEOUT).map(|out| out.trim().to_owned())
}

/// A commit of the folder's files as they are, tracked, changed and untracked (not ignored), with HEAD as
/// its parent. Made through a temporary index, so the folder, its index, stash and refs stay as they were.
pub fn snapshot(folder: &str) -> Result<String, String> {
    let index = TempFile::new();

    // Starting from a copy of the folder's index, its stat cache saves rehashing unchanged files.
    // Asked without the temporary index, as `--git-path index` gives `GIT_INDEX_FILE` when it's set.
    let own_index = git_checked(
        folder,
        &["-c", HOOKS_OFF, "rev-parse", "--git-path", "index"],
        SNAPSHOT_TIMEOUT,
    )?;
    let own_index = Path::new(folder).join(own_index.trim());
    if own_index.exists() {
        copy_index(&own_index, &index.0)?;
    }

    git(folder, &index.0, &["add", "-A"])?;
    let tree = git(folder, &index.0, &["write-tree"])?;
    git(
        folder,
        &index.0,
        &[
            "commit-tree",
            "--no-gpg-sign",
            &tree,
            "-p",
            "HEAD",
            "-m",
            "rvu snapshot",
        ],
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    fn git(dir: &Path, args: &[&str]) -> String {
        let out = git_output(dir, args);
        assert!(
            out.status.success(),
            "git {args:?}: {}",
            String::from_utf8_lossy(&out.stderr)
        );
        String::from_utf8_lossy(&out.stdout).trim().to_owned()
    }

    fn git_output(dir: &Path, args: &[&str]) -> std::process::Output {
        Command::new("git")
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
            .unwrap()
    }

    /// A test's folder in the temp folder, removed when the test ends, whether it passed or not.
    struct TestDir(PathBuf);

    impl TestDir {
        fn new(name: &str) -> Self {
            let dir =
                std::env::temp_dir().join(format!("rvu-snapshot-{name}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&dir);
            fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }
    }

    impl Drop for TestDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    /// A repo with every kind of change: an edit not staged, a staged one, an untracked file,
    /// an ignored one and a stash entry.
    fn folder_with_changes(dir: &TestDir) -> PathBuf {
        let folder = dir.0.join("repo");
        fs::create_dir_all(&folder).unwrap();
        git(&folder, &["init", "-q", "-b", "main"]);
        fs::write(folder.join("a.txt"), "one\n").unwrap();
        fs::write(folder.join(".gitignore"), "ignored.txt\n").unwrap();
        git(&folder, &["add", "-A"]);
        git(&folder, &["commit", "-qm", "one"]);
        add_changes(&folder);
        folder
    }

    fn add_changes(folder: &Path) {
        fs::write(folder.join("stashed.txt"), "stashed\n").unwrap();
        git(folder, &["stash", "push", "-q", "-u"]);

        fs::write(folder.join("b.txt"), "committed\n").unwrap();
        git(folder, &["add", "b.txt"]);
        git(folder, &["commit", "-qm", "b"]);
        fs::write(folder.join("b.txt"), "staged\n").unwrap();
        git(folder, &["add", "b.txt"]);

        fs::write(folder.join("a.txt"), "edited\n").unwrap();
        fs::write(folder.join("new.txt"), "new\n").unwrap();
        fs::write(folder.join("ignored.txt"), "ignored\n").unwrap();
    }

    fn assert_holds_the_folder(folder: &Path, id: &str) {
        assert_eq!(git(folder, &["show", &format!("{id}:a.txt")]), "edited");
        assert_eq!(git(folder, &["show", &format!("{id}:b.txt")]), "staged");
        assert_eq!(git(folder, &["show", &format!("{id}:new.txt")]), "new");
        assert!(!git_output(folder, &["show", &format!("{id}:ignored.txt")])
            .status
            .success());
        assert_eq!(
            git(folder, &["rev-parse", &format!("{id}^")]),
            git(folder, &["rev-parse", "HEAD"])
        );
    }

    /// What the folder's git state reads as, including the index's bytes.
    fn state_of(folder: &Path) -> (Vec<String>, Vec<u8>) {
        let reads = [
            // Without optional locks, so reading doesn't refresh the index it compares.
            vec!["--no-optional-locks", "status", "--porcelain=v2"],
            vec!["rev-parse", "HEAD"],
            vec!["stash", "list"],
            vec!["for-each-ref"],
        ]
        .iter()
        .map(|args| git(folder, args))
        .collect();
        let index = folder.join(git(folder, &["rev-parse", "--git-path", "index"]));
        (reads, fs::read(index).unwrap())
    }

    #[test]
    fn snapshot_holds_the_folder_as_it_is() {
        let dir = TestDir::new("holds");
        let folder = folder_with_changes(&dir);

        let id = snapshot(&folder.display().to_string()).unwrap();

        assert_holds_the_folder(&folder, &id);
    }

    #[test]
    fn snapshot_changes_nothing() {
        let dir = TestDir::new("nothing");
        let folder = folder_with_changes(&dir);
        let before = state_of(&folder);

        snapshot(&folder.display().to_string()).unwrap();

        assert_eq!(state_of(&folder), before);
        assert_eq!(git(&folder, &["stash", "list"]).lines().count(), 1);
    }

    #[test]
    fn snapshot_works_in_a_linked_worktree() {
        let dir = TestDir::new("linked");
        let main = folder_with_changes(&dir);
        let linked = dir.0.join("linked");
        git(
            &main,
            &[
                "worktree",
                "add",
                "-q",
                "-b",
                "feature",
                &linked.display().to_string(),
                "HEAD~1",
            ],
        );
        add_changes(&linked);

        let id = snapshot(&linked.display().to_string()).unwrap();

        assert_holds_the_folder(&linked, &id);
    }

    #[test]
    fn the_temporary_index_takes_a_left_lock_along() {
        let index = TempFile::new();
        let lock = lock_of(&index.0);
        fs::write(&index.0, "").unwrap();
        fs::write(&lock, "").unwrap();

        drop(index);

        assert!(!lock.exists());
    }

    #[test]
    fn the_index_copy_keeps_its_modified_time() {
        let dir = TestDir::new("mtime");
        let own = dir.0.join("index");
        fs::write(&own, "index").unwrap();
        let past = std::time::SystemTime::UNIX_EPOCH + Duration::from_secs(1_000_000_000);
        fs::File::options()
            .write(true)
            .open(&own)
            .unwrap()
            .set_modified(past)
            .unwrap();
        let copy = dir.0.join("copy");

        copy_index(&own, &copy).unwrap();

        assert_eq!(fs::metadata(&copy).unwrap().modified().unwrap(), past);
    }

    #[test]
    fn snapshot_refuses_a_folder_that_isnt_a_repo() {
        let dir = TestDir::new("not-a-repo");

        assert!(snapshot(&dir.0.display().to_string()).is_err());
    }
}
