//! Finds and runs the external CLIs.
//!
//! Apps launched from Finder inherit launchd's minimal PATH, not the user's
//! shell PATH, so `gh` usually can't be found by name. We look in the usual
//! install locations first, then ask the user's login shell.

use serde::Serialize;
use std::env;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};
use std::thread;
use std::time::{Duration, Instant};

const SHELL_LOOKUP_TIMEOUT: Duration = Duration::from_secs(5);

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GhStatus {
    pub installed: bool,
    pub version: Option<String>,
    pub path: Option<String>,
    pub logged_in: bool,
    pub message: Option<String>,
}

fn known_dirs() -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"]
        .iter()
        .map(PathBuf::from)
        .collect();
    if let Some(home) = env::var_os("HOME").map(PathBuf::from) {
        for sub in [
            ".local/bin",
            ".local/share/mise/shims",
            ".nix-profile/bin",
            "bin",
        ] {
            dirs.push(home.join(sub));
        }
    }
    dirs
}

/// PATH for child processes, so tools that shell out (`gt` needs `git`) work
/// under a Finder launch too.
pub(crate) fn child_path() -> String {
    let inherited = env::var_os("PATH").unwrap_or_default();
    let dirs = known_dirs().into_iter().chain(env::split_paths(&inherited));
    env::join_paths(dirs)
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_default()
}

fn is_executable(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    path.metadata()
        .map(|m| m.is_file() && m.permissions().mode() & 0o111 != 0)
        .unwrap_or(false)
}

/// Asks the login shell where a tool is. Shell startup files can hang or print
/// noise, so this has a timeout and only trusts the last line of output.
fn ask_login_shell(name: &str) -> Option<PathBuf> {
    let shell = env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
    let mut child = Command::new(shell)
        .args(["-l", "-c", &format!("command -v {name}")])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;

    let started = Instant::now();
    loop {
        match child.try_wait().ok()? {
            Some(_) => break,
            None if started.elapsed() > SHELL_LOOKUP_TIMEOUT => {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
            None => thread::sleep(Duration::from_millis(25)),
        }
    }

    let output = child.wait_with_output().ok()?;
    let stdout = String::from_utf8_lossy(&output.stdout);
    let path = PathBuf::from(stdout.lines().last()?.trim());
    is_executable(&path).then_some(path)
}

pub fn resolve(name: &str) -> Option<PathBuf> {
    known_dirs()
        .into_iter()
        .map(|dir| dir.join(name))
        .find(|path| is_executable(path))
        .or_else(|| ask_login_shell(name))
}

pub fn command(path: &Path) -> Command {
    let mut cmd = Command::new(path);
    cmd.env("PATH", child_path()).stdin(Stdio::null());
    cmd
}

fn read_token(gh: &Path) -> Result<String, String> {
    let out = command(gh)
        .args(["auth", "token", "--hostname", "github.com"])
        .output()
        .map_err(|e| e.to_string())?;
    let token = String::from_utf8_lossy(&out.stdout).trim().to_owned();
    if out.status.success() && !token.is_empty() {
        Ok(token)
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().to_owned())
    }
}

pub fn gh_token() -> Result<String, String> {
    let gh = resolve("gh").ok_or_else(|| "gh was not found".to_owned())?;
    read_token(&gh)
}

/// Runs a command, giving up after a timeout, so a stuck CLI can't hang a poll.
pub(crate) fn output_within(cmd: Command, timeout: Duration) -> Option<Output> {
    output_fed(cmd, None, timeout)
}

/// `output_within`, with `input` on stdin when there is some. Writing happens on its
/// own thread, so a child that stops reading can't block the timeout.
fn output_fed(mut cmd: Command, input: Option<Vec<u8>>, timeout: Duration) -> Option<Output> {
    if input.is_some() {
        cmd.stdin(Stdio::piped());
    }
    let mut child = cmd
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .ok()?;

    if let (Some(input), Some(mut stdin)) = (input, child.stdin.take()) {
        thread::spawn(move || {
            // A child that exits early closes the pipe, which isn't an error here.
            let _ = stdin.write_all(&input);
        });
    }

    // Read as the command writes: a full pipe would stall it until the timeout.
    let stdout = drain(child.stdout.take());
    let stderr = drain(child.stderr.take());

    let started = Instant::now();
    let status = loop {
        match child.try_wait().ok()? {
            Some(status) => break status,
            None if started.elapsed() > timeout => {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
            None => thread::sleep(Duration::from_millis(25)),
        }
    };

    Some(Output {
        status,
        stdout: stdout.join().unwrap_or_default(),
        stderr: stderr.join().unwrap_or_default(),
    })
}

fn drain(pipe: Option<impl Read + Send + 'static>) -> thread::JoinHandle<Vec<u8>> {
    thread::spawn(move || {
        let mut bytes = Vec::new();
        if let Some(mut pipe) = pipe {
            let _ = pipe.read_to_end(&mut bytes);
        }
        bytes
    })
}

/// True if the user has set Graphite up in this checkout. `gt` initializes a repo
/// on first use, even with `--no-interactive`, writing into its `.git`. The app
/// must never cause that, so `gt` only runs where this is already true.
fn graphite_initialized(checkout: &Path) -> bool {
    let mut cmd = Command::new("git");
    cmd.env("PATH", child_path())
        .stdin(Stdio::null())
        .arg("-C")
        .arg(checkout)
        .args(["rev-parse", "--path-format=absolute", "--git-common-dir"]);
    let Some(out) = output_within(cmd, Duration::from_secs(5)) else {
        return false;
    };
    if !out.status.success() {
        return false;
    }
    let common_dir = String::from_utf8_lossy(&out.stdout).trim().to_owned();
    Path::new(&common_dir)
        .join(".graphite_repo_config")
        .is_file()
}

/// The raw JSON from `gt state`, or None if `gt` is missing, the checkout hasn't
/// been set up for Graphite, or anything goes wrong. `gt` is always optional.
pub fn gt_state(checkout: &str) -> Option<String> {
    let checkout = Path::new(checkout);
    if !checkout.is_dir() || !graphite_initialized(checkout) {
        return None;
    }
    let gt = resolve("gt")?;
    let mut cmd = command(&gt);
    cmd.arg("state")
        .arg("--cwd")
        .arg(checkout)
        .arg("--no-interactive");
    let out = output_within(cmd, Duration::from_secs(10))?;
    out.status
        .success()
        .then(|| String::from_utf8_lossy(&out.stdout).into_owned())
}

/// What `git` says about a local branch's own commits, for the TypeScript side to
/// interpret. `log` is a line of `<author date>\t<committer date>` per commit, newest
/// first.
#[derive(Debug, Serialize)]
pub struct BranchSummary {
    pub log: String,
    pub shortstat: String,
}

const GIT_TIMEOUT: Duration = Duration::from_secs(5);
const GIT_DIFF_TIMEOUT: Duration = Duration::from_secs(20);
const GIT_FETCH_TIMEOUT: Duration = Duration::from_secs(30);

/// `git` with the checkout set, and with English output, because it's parsed.
pub(crate) fn git_command(checkout: &str) -> Command {
    let mut cmd = Command::new("git");
    cmd.env("PATH", child_path())
        .env("LC_ALL", "C")
        .stdin(Stdio::null())
        .arg("-C")
        .arg(checkout);
    cmd
}

/// Git's stdout, or its stderr's last line as the error.
pub(crate) fn git_checked(
    checkout: &str,
    args: &[&str],
    timeout: Duration,
) -> Result<String, String> {
    let mut cmd = git_command(checkout);
    cmd.args(args);
    run_git(cmd, timeout)
}

/// Runs a `git_command` that's ready, as `git_checked` does.
pub(crate) fn run_git(cmd: Command, timeout: Duration) -> Result<String, String> {
    let out = output_within(cmd, timeout).ok_or("git didn't start, or took too long.")?;
    if out.status.success() {
        return Ok(String::from_utf8_lossy(&out.stdout).into_owned());
    }

    let stderr = String::from_utf8_lossy(&out.stderr);
    let last_line = stderr
        .lines()
        .rev()
        .map(str::trim)
        .find(|line| !line.is_empty());
    Err(last_line.unwrap_or("git failed.").to_owned())
}

/// What `git` printed, or None if it failed or took too long.
fn git_in(checkout: &str, args: &[&str], timeout: Duration) -> Option<String> {
    git_checked(checkout, args, timeout).ok()
}

/// A full commit id, so it can't be taken for an option or a range.
pub(crate) fn is_commit_id(text: &str) -> bool {
    matches!(text.len(), 40 | 64) && text.chars().all(|c| c.is_ascii_hexdigit())
}

/// Reads a branch's commits since `base`, the commit `gt` says it's based on, or
/// None if `git` can't, such as when `base` is no longer there.
pub fn git_branch_summary(checkout: &str, branch: &str, base: &str) -> Option<BranchSummary> {
    // Each range starts with `base`, so checking it alone keeps the range from being
    // taken for an option. `branch` can't be, as it comes after `refs/heads/`.
    if base.is_empty() || !base.chars().all(|c| c.is_ascii_hexdigit()) {
        return None;
    }

    let log = git_in(
        checkout,
        &[
            "log",
            "--first-parent",
            "--no-show-signature",
            "--format=%aI%x09%cI",
            &format!("{base}..refs/heads/{branch}"),
        ],
        GIT_TIMEOUT,
    )?;

    let shortstat = git_in(
        checkout,
        &[
            "diff",
            "--shortstat",
            "--no-ext-diff",
            "--no-textconv",
            &format!("{base}...refs/heads/{branch}"),
        ],
        GIT_TIMEOUT,
    )?;
    Some(BranchSummary { log, shortstat })
}

/// What `git` says about a PR's local branch, for the TypeScript side to interpret.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalPr {
    pub tip: String,
    pub merge_base: Option<String>,
    /// `rev-list --left-right --count <remote head>...<tip>`, if the remote head is here.
    pub counts: Option<String>,
    /// `git remote -v`.
    pub remotes: String,
}

/// Reads where the local `branch` stands, or None if there's no such branch.
pub fn git_local_pr(
    checkout: &str,
    branch: &str,
    base: &str,
    remote_head: &str,
) -> Option<LocalPr> {
    if branch.is_empty() || base.is_empty() || !is_commit_id(remote_head) {
        return None;
    }

    let tip = git_in(
        checkout,
        &[
            "rev-parse",
            "--verify",
            "--quiet",
            &format!("refs/heads/{branch}^{{commit}}"),
        ],
        GIT_TIMEOUT,
    )?
    .trim()
    .to_owned();

    let merge_base = merge_base(checkout, &tip, base);
    let counts = counts_against(checkout, remote_head, &tip);
    let remotes = git_in(checkout, &["remote", "-v"], GIT_TIMEOUT).unwrap_or_default();
    Some(LocalPr {
        tip,
        merge_base,
        counts,
        remotes,
    })
}

/// `rev-list --left-right --count <remote_head>...<tip>`: how many commits `tip` is
/// behind and ahead. None when the remote head isn't here, so they can't be counted.
fn counts_against(checkout: &str, remote_head: &str, tip: &str) -> Option<String> {
    git_in(
        checkout,
        &["cat-file", "-e", &format!("{remote_head}^{{commit}}")],
        GIT_TIMEOUT,
    )?;
    git_in(
        checkout,
        &[
            "rev-list",
            "--left-right",
            "--count",
            &format!("{remote_head}...{tip}"),
        ],
        GIT_TIMEOUT,
    )
}

/// What `git` says about a worktree, for the TypeScript side to interpret.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorktreeStatus {
    /// `git status --porcelain=v2 -z`.
    pub status: String,
    /// When its newest commit was made, or empty without one.
    pub last_commit: String,
    /// How its HEAD stands against `remote_head`, as in `LocalPr`.
    pub counts: Option<String>,
}

/// What's uncommitted in a worktree, and where its HEAD is. Only reads, and without
/// `status` refreshing the index, which takes the lock a commit made meanwhile needs.
pub fn git_worktree_status(folder: &str, remote_head: Option<&str>) -> Option<WorktreeStatus> {
    let status = git_in(
        folder,
        &["--no-optional-locks", "status", "--porcelain=v2", "-z"],
        GIT_TIMEOUT,
    )?;
    let last_commit =
        git_in(folder, &["log", "-1", "--format=%cI"], GIT_TIMEOUT).unwrap_or_default();
    let counts = remote_head
        .filter(|head| is_commit_id(head))
        .and_then(|head| counts_against(folder, head, "HEAD"));
    Some(WorktreeStatus {
        status,
        last_commit: last_commit.trim().to_owned(),
        counts,
    })
}

/// Where `tip` left its base. The base is the local branch and every remote's copy
/// of it, and `merge-base` picks the newest of those on its own. That's right both
/// for a local `main` that's behind and for a parent restacked here but not pushed.
fn merge_base(checkout: &str, tip: &str, base: &str) -> Option<String> {
    let refs = git_in(
        checkout,
        &[
            "for-each-ref",
            "--format=%(objectname) %(refname)",
            "refs/heads/",
            "refs/remotes/",
        ],
        GIT_TIMEOUT,
    )?;

    let local = format!("refs/heads/{base}");
    let candidates: Vec<&str> = refs
        .lines()
        .filter_map(|line| line.split_once(' '))
        .filter(|(_, name)| {
            *name == local
                || name
                    .strip_prefix("refs/remotes/")
                    .and_then(|rest| rest.split_once('/'))
                    .is_some_and(|(_, branch)| branch == base)
        })
        .map(|(id, _)| id)
        .collect();
    if candidates.is_empty() {
        return None;
    }

    let mut args = vec!["merge-base", tip];
    args.extend(candidates);
    Some(git_in(checkout, &args, GIT_TIMEOUT)?.trim().to_owned())
}

/// `git diff --raw -p` between two commits, limited to `paths` when there are any.
/// Read as written: no pager, no external diff, no textconv, literal paths.
pub fn git_diff(checkout: &str, from: &str, to: &str, paths: &[String]) -> Option<String> {
    if !is_commit_id(from) || !is_commit_id(to) {
        return None;
    }
    let mut args = vec![
        "--literal-pathspecs",
        "-c",
        "core.quotePath=false",
        "diff",
        "--no-color",
        "--no-ext-diff",
        "--no-textconv",
        "--no-relative",
        "--raw",
        "--no-abbrev",
        "-p",
        "-M",
        "--src-prefix=a/",
        "--dst-prefix=b/",
        from,
        to,
        "--",
    ];
    args.extend(paths.iter().map(String::as_str));
    git_in(checkout, &args, GIT_DIFF_TIMEOUT)
}

/// `git worktree list --porcelain -z`: every folder the repo is checked out in,
/// with the branch each has. Only reads. None if `git` can't say.
pub fn git_worktrees(checkout: &str) -> Option<String> {
    git_in(
        checkout,
        &["worktree", "list", "--porcelain", "-z"],
        GIT_TIMEOUT,
    )
}

/// A file's content at a commit, as stored: `cat-file` applies no textconv or filters.
/// None when the file isn't there, or `git` can't read it.
pub fn git_show_file(checkout: &str, commit: &str, path: &str) -> Option<String> {
    if !is_commit_id(commit) {
        return None;
    }
    git_in(
        checkout,
        &["cat-file", "blob", &format!("{commit}:{path}")],
        GIT_DIFF_TIMEOUT,
    )
}

/// Many files' contents at a commit, read by one `git cat-file --batch`. One entry per
/// path, in order: None when the file isn't there or is binary (a NUL in its first
/// 8,000 bytes, git's own rule). None for the whole call if `git` fails.
pub fn git_show_files(
    checkout: &str,
    commit: &str,
    paths: &[String],
) -> Option<Vec<Option<String>>> {
    if !is_commit_id(commit) {
        return None;
    }
    if paths.is_empty() {
        return Some(Vec::new());
    }

    let input: String = paths
        .iter()
        .map(|path| format!("{commit}:{path}\n"))
        .collect();
    let mut cmd = git_command(checkout);
    cmd.args(["cat-file", "--batch", "--buffer"]);
    let out = output_fed(cmd, Some(input.into_bytes()), GIT_DIFF_TIMEOUT)?;
    if !out.status.success() {
        return None;
    }
    read_batch(&out.stdout, paths.len())
}

/// Splits `cat-file --batch` output into one text per object asked for. Each answer is
/// `<oid> <type> <size>`, a newline, the object and a newline, or one line saying
/// why there's none (`<name> missing`).
fn read_batch(mut out: &[u8], count: usize) -> Option<Vec<Option<String>>> {
    let mut texts = Vec::with_capacity(count);
    for _ in 0..count {
        let header_end = out.iter().position(|&byte| byte == b'\n')?;
        let header = String::from_utf8_lossy(&out[..header_end]);
        out = &out[header_end + 1..];

        let fields: Vec<&str> = header.split(' ').collect();
        let [oid, kind, size] = fields[..] else {
            texts.push(None);
            continue;
        };
        if !is_commit_id(oid) {
            texts.push(None);
            continue;
        }

        let size: usize = size.parse().ok()?;
        let content = out.get(..size)?;
        out = out.get(size + 1..)?;
        let binary = content.iter().take(8000).any(|&byte| byte == 0);
        texts.push(
            (kind == "blob" && !binary).then(|| String::from_utf8_lossy(content).into_owned()),
        );
    }
    Some(texts)
}

/// Which of `commits` the checkout doesn't have. None if `git` can't say, or an id isn't one.
pub fn git_missing_commits(checkout: &str, commits: &[String]) -> Option<Vec<String>> {
    if !commits.iter().all(|id| is_commit_id(id)) {
        return None;
    }
    // Without this, a folder that isn't a repo would report every commit missing.
    git_in(checkout, &["rev-parse", "--git-dir"], GIT_TIMEOUT)?;

    let mut missing = Vec::new();
    for id in commits {
        let mut cmd = git_command(checkout);
        cmd.args(["cat-file", "-e", &format!("{id}^{{commit}}")]);
        if !output_within(cmd, GIT_TIMEOUT)?.status.success() {
            missing.push(id.clone());
        }
    }
    Some(missing)
}

/// Whether `git fetch` said the remote doesn't serve a commit, as opposed to failing.
fn is_unserved_message(stderr: &str) -> bool {
    [
        "not our ref",
        "unadvertised object",
        "couldn't find remote ref",
    ]
    .iter()
    .any(|message| stderr.contains(message))
}

/// Fetches these commits by id from `remote`, in one `git fetch`. It only adds objects:
/// no branch, tag or `FETCH_HEAD` changes, no `gc` or maintenance, and nothing in the
/// working tree. It runs with the login shell's environment, which has the SSH agent and
/// credential helpers a terminal would. Err is what `git` said.
fn fetch_commits(checkout: &str, remote: &str, commits: &[&str]) -> Result<(), String> {
    let mut cmd = git_command(checkout);
    cmd.envs(crate::shell_env::login_env())
        .env("LC_ALL", "C")
        .env("GIT_TERMINAL_PROMPT", "0")
        .args([
            "fetch",
            "--no-tags",
            "--no-write-fetch-head",
            "--no-recurse-submodules",
            "--no-auto-maintenance",
            "--quiet",
            remote,
        ])
        .args(commits);
    let out = output_within(cmd, GIT_FETCH_TIMEOUT).ok_or("Fetching took too long.")?;
    if out.status.success() {
        return Ok(());
    }

    let error = String::from_utf8_lossy(&out.stderr).trim().to_owned();
    Err(if error.is_empty() {
        "Fetching failed.".into()
    } else {
        error
    })
}

/// Fetches commits by id and returns the ones the remote doesn't serve, such as after
/// a force push that GitHub has since dropped. One refused id fails the whole fetch,
/// so the rest are then fetched one by one. Any other failure is an Err with what
/// `git` said, because that's not the remote's answer about the commit.
pub fn git_fetch_commits(
    checkout: &str,
    remote: &str,
    commits: &[String],
) -> Result<Vec<String>, String> {
    if !commits.iter().all(|id| is_commit_id(id)) {
        return Err("Not a commit id.".into());
    }

    // `git fetch <remote>` with no ids would fetch its branches and move our remote refs.
    if commits.is_empty() {
        return Ok(Vec::new());
    }

    let remotes = git_in(checkout, &["remote"], GIT_TIMEOUT).unwrap_or_default();
    if remote.starts_with('-') || !remotes.lines().any(|name| name == remote) {
        return Err(format!("No remote called {remote}."));
    }

    let wanted: Vec<&str> = commits.iter().map(String::as_str).collect();
    let Err(first_error) = fetch_commits(checkout, remote, &wanted) else {
        return Ok(Vec::new());
    };
    if !is_unserved_message(&first_error) {
        return Err(first_error);
    }

    let mut unserved = Vec::new();
    for id in git_missing_commits(checkout, commits).ok_or(first_error)? {
        match fetch_commits(checkout, remote, &[&id]) {
            Ok(()) => {}
            Err(error) if is_unserved_message(&error) => unserved.push(id),
            Err(error) => return Err(error),
        }
    }
    Ok(unserved)
}

/// `git remote -v`, or None if `git` can't say.
pub fn git_remotes(checkout: &str) -> Option<String> {
    git_in(checkout, &["remote", "-v"], GIT_TIMEOUT)
}

/// Where two commits part, or None when they share nothing or one isn't here.
pub fn git_merge_base(checkout: &str, a: &str, b: &str) -> Option<String> {
    if !is_commit_id(a) || !is_commit_id(b) {
        return None;
    }
    let base = git_in(checkout, &["merge-base", a, b], GIT_TIMEOUT)?;
    Some(base.trim().to_owned())
}

/// The commits `head` has that `base` doesn't, descendants first.
pub fn git_rev_list(checkout: &str, base: &str, head: &str) -> Option<Vec<String>> {
    if !is_commit_id(base) || !is_commit_id(head) {
        return None;
    }
    let range_base = format!("^{base}");
    let list = git_in(
        checkout,
        &["rev-list", "--topo-order", head, &range_base],
        GIT_DIFF_TIMEOUT,
    )?;
    Some(list.lines().map(str::to_owned).collect())
}

/// Git's id for an empty file, which stands in for a version without the file.
const EMPTY_BLOB: &str = "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391";

/// A side of a merge: a file at a commit, or the empty file.
fn is_merge_side(side: &str) -> bool {
    side == EMPTY_BLOB
        || side
            .split_once(':')
            .is_some_and(|(commit, path)| is_commit_id(commit) && !path.is_empty())
}

#[derive(Debug, Serialize)]
pub struct MergeFile {
    pub text: String,
    pub conflicts: u32,
}

/// `git merge-file -p --object-id`: `theirs`' changes since `base`, laid onto `ours`.
/// Each side is `<commit>:<path>` or the empty blob. The text has conflict markers where
/// they overlap. None if `git` can't merge them.
pub fn git_merge_file(checkout: &str, ours: &str, base: &str, theirs: &str) -> Option<MergeFile> {
    if ![ours, base, theirs].into_iter().all(is_merge_side) {
        return None;
    }
    let mut cmd = git_command(checkout);
    cmd.args(["merge-file", "-p", "--object-id", ours, base, theirs]);
    let out = output_within(cmd, GIT_DIFF_TIMEOUT)?;

    // The exit code is the number of conflicts, up to 127. Anything above is an error.
    let conflicts = u32::try_from(out.status.code().filter(|code| *code <= 127)?).ok()?;
    Some(MergeFile {
        text: String::from_utf8_lossy(&out.stdout).into_owned(),
        conflicts,
    })
}

/// One finished run of `apfel`, for the TypeScript side to interpret.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApfelRun {
    pub code: Option<i32>,
    pub stdout: String,
    pub stderr: String,
    pub timed_out: bool,
}

const APFEL_TIMEOUT: Duration = Duration::from_secs(60);
const APFEL_MAX_INPUT_BYTES: usize = 64 * 1024;
const APFEL_MAX_TOKENS: u32 = 2048;

/// `apfel` configured from the environment could attach tools or a different
/// prompt. The model reads text other people wrote, so it runs with neither.
fn apfel_command(path: &Path) -> Command {
    let mut cmd = command(path);
    for name in [
        "APFEL_MCP",
        "APFEL_MCP_TOKEN",
        "APFEL_SYSTEM_PROMPT",
        "APFEL_TEMPERATURE",
        "APFEL_MAX_TOKENS",
        "APFEL_CONTEXT_STRATEGY",
    ] {
        cmd.env_remove(name);
    }
    cmd
}

/// Runs a command with `input` on stdin. Writing happens on its own thread, so a
/// child that stops reading can't block the timeout.
fn run_with_input(mut cmd: Command, input: Vec<u8>, timeout: Duration) -> Result<ApfelRun, String> {
    let mut child = cmd
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())?;

    if let Some(mut stdin) = child.stdin.take() {
        thread::spawn(move || {
            // A child that exits early closes the pipe, which isn't an error here.
            let _ = stdin.write_all(&input);
        });
    }

    let started = Instant::now();
    let mut timed_out = false;
    while child.try_wait().map_err(|e| e.to_string())?.is_none() {
        if started.elapsed() > timeout {
            timed_out = true;
            let _ = child.kill();
            break;
        }
        thread::sleep(Duration::from_millis(25));
    }

    let output = child.wait_with_output().map_err(|e| e.to_string())?;
    Ok(ApfelRun {
        code: output.status.code(),
        stdout: String::from_utf8_lossy(&output.stdout).into_owned(),
        stderr: String::from_utf8_lossy(&output.stderr).into_owned(),
        timed_out,
    })
}

/// `apfel --model-info`, or None when `apfel` isn't installed.
pub fn apfel_info() -> Result<Option<ApfelRun>, String> {
    let Some(path) = resolve("apfel") else {
        return Ok(None);
    };
    let mut cmd = apfel_command(&path);
    cmd.arg("--model-info");
    run_with_input(cmd, Vec::new(), Duration::from_secs(10)).map(Some)
}

/// Asks the on-device model. The prompt goes over stdin, so text that looks like
/// a flag stays text, and nothing here passes through a shell. Callers choose the
/// text but not the binary or its options.
pub fn apfel_generate(
    system: &str,
    prompt: &str,
    max_tokens: u32,
) -> Result<Option<ApfelRun>, String> {
    if system.len() + prompt.len() > APFEL_MAX_INPUT_BYTES {
        return Err("That prompt is too long.".to_owned());
    }
    let Some(path) = resolve("apfel") else {
        return Ok(None);
    };
    let mut cmd = apfel_command(&path);
    // Permissive, because the default guardrails block ordinary engineering words
    // such as "kill". Temperature 0, so the same titles give the same name.
    cmd.args(["-q", "--no-color", "--permissive", "--temperature", "0"])
        .arg("--max-tokens")
        .arg(max_tokens.clamp(1, APFEL_MAX_TOKENS).to_string())
        .arg("--system")
        .arg(system);
    run_with_input(cmd, prompt.as_bytes().to_vec(), APFEL_TIMEOUT).map(Some)
}

pub fn gh_status() -> GhStatus {
    let Some(path) = resolve("gh") else {
        return GhStatus {
            installed: false,
            version: None,
            path: None,
            logged_in: false,
            message: None,
        };
    };
    let path_text = Some(path.display().to_string());

    let version = match command(&path).arg("--version").output() {
        Ok(out) if out.status.success() => String::from_utf8_lossy(&out.stdout)
            .lines()
            .next()
            .map(str::to_owned),
        Ok(out) => {
            return GhStatus {
                installed: false,
                version: None,
                path: path_text,
                logged_in: false,
                message: Some(String::from_utf8_lossy(&out.stderr).trim().to_owned()),
            }
        }
        Err(e) => {
            return GhStatus {
                installed: false,
                version: None,
                path: path_text,
                logged_in: false,
                message: Some(e.to_string()),
            }
        }
    };

    // `gh auth token` is local, so a logged-in user can still open the app
    // offline. `gh auth status` calls GitHub, so it only supplies the message.
    // An expired token shows up later as a 401, which brings this screen back.
    let logged_in = read_token(&path).is_ok();
    let message = if logged_in {
        None
    } else {
        command(&path)
            .args(["auth", "status", "--hostname", "github.com"])
            .output()
            .ok()
            .map(|out| {
                let stderr = String::from_utf8_lossy(&out.stderr).trim().to_owned();
                if stderr.is_empty() {
                    String::from_utf8_lossy(&out.stdout).trim().to_owned()
                } else {
                    stderr
                }
            })
    };

    GhStatus {
        installed: true,
        version,
        path: path_text,
        logged_in,
        message,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    /// A throwaway repo: `main` with one commit, and `feature` one commit ahead.
    fn repo(name: &str) -> String {
        let dir = env::temp_dir().join(format!("rvu-git-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let path = dir.to_string_lossy().into_owned();
        let git = |args: &[&str]| {
            let ok = Command::new("git")
                .arg("-C")
                .arg(&path)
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
                .status
                .success();
            assert!(ok, "git {args:?}");
        };
        git(&["init", "-q", "-b", "main"]);
        fs::write(dir.join("a.txt"), "one\n").unwrap();
        git(&["add", "-A"]);
        git(&["commit", "-qm", "base"]);
        git(&["checkout", "-qb", "feature"]);
        fs::write(dir.join("a.txt"), "two\n").unwrap();
        fs::write(dir.join("*.txt"), "star\n").unwrap();
        git(&["add", "-A"]);
        git(&["commit", "-qm", "change"]);
        path
    }

    fn rev(checkout: &str, name: &str) -> String {
        git_in(checkout, &["rev-parse", name], GIT_TIMEOUT)
            .unwrap()
            .trim()
            .to_owned()
    }

    #[test]
    fn reads_a_local_branch_against_its_base() {
        let checkout = repo("local");
        let main = rev(&checkout, "main");
        let tip = rev(&checkout, "feature");
        let local = git_local_pr(&checkout, "feature", "main", &main).unwrap();
        assert_eq!(local.tip, tip);
        assert_eq!(local.merge_base.as_deref(), Some(main.as_str()));
        // The "remote head" here is main: nothing behind, one ahead.
        assert_eq!(local.counts.as_deref().map(str::trim), Some("0\t1"));
        assert!(git_local_pr(&checkout, "missing", "main", &main).is_none());
        let unknown = "0".repeat(40);
        assert!(git_local_pr(&checkout, "feature", "main", &unknown)
            .unwrap()
            .counts
            .is_none());
    }

    #[test]
    fn reads_what_a_worktree_has_uncommitted() {
        let checkout = repo("status");
        let main = rev(&checkout, "main");
        let clean = git_worktree_status(&checkout, Some(&main)).unwrap();
        assert_eq!(clean.status, "");
        assert!(!clean.last_commit.is_empty());
        assert_eq!(clean.counts.as_deref().map(str::trim), Some("0\t1"));

        fs::write(Path::new(&checkout).join("new.txt"), "new\n").unwrap();
        let dirty = git_worktree_status(&checkout, None).unwrap();
        assert!(dirty.status.starts_with("? new.txt\0"));
        assert!(dirty.counts.is_none());
    }

    #[test]
    fn diffs_literal_paths_only() {
        let checkout = repo("diff");
        let (main, tip) = (rev(&checkout, "main"), rev(&checkout, "feature"));
        let all = git_diff(&checkout, &main, &tip, &[]).unwrap();
        assert!(all.contains("\ta.txt\n") && all.contains("\t*.txt\n"));
        // A glob in a path is a file name, not a pattern matching every .txt.
        let star = git_diff(&checkout, &main, &tip, &["*.txt".to_owned()]).unwrap();
        assert!(star.contains("\t*.txt\n") && !star.contains("\ta.txt\n"));
        assert!(git_diff(&checkout, "--output=x", &tip, &[]).is_none());
    }

    #[test]
    fn shows_a_file_at_a_commit() {
        let checkout = repo("show");
        let (main, tip) = (rev(&checkout, "main"), rev(&checkout, "feature"));
        assert_eq!(
            git_show_file(&checkout, &main, "a.txt").as_deref(),
            Some("one\n")
        );
        assert_eq!(
            git_show_file(&checkout, &tip, "*.txt").as_deref(),
            Some("star\n")
        );
        assert!(git_show_file(&checkout, &main, "*.txt").is_none());
        assert!(git_show_file(&checkout, "main", "a.txt").is_none());
    }

    #[test]
    fn shows_many_files_at_a_commit() {
        let checkout = repo("show-many");
        fs::write(Path::new(&checkout).join("bin.dat"), [0u8, 1, 2]).unwrap();
        let git = |args: &[&str]| {
            let ok = Command::new("git")
                .args(["-C", &checkout, "-c", "user.name=t", "-c", "user.email=t@t"])
                .args(["-c", "commit.gpgsign=false"])
                .args(args)
                .status()
                .unwrap()
                .success();
            assert!(ok, "git {args:?}");
        };
        git(&["add", "bin.dat"]);
        git(&["commit", "-q", "--amend", "--no-edit"]);
        let (main, tip) = (rev(&checkout, "main"), rev(&checkout, "feature"));

        let paths = ["a.txt", "*.txt", "missing.txt", "bin.dat"].map(String::from);
        assert_eq!(
            git_show_files(&checkout, &tip, &paths),
            Some(vec![
                Some("two\n".into()),
                Some("star\n".into()),
                None,
                None
            ])
        );
        assert_eq!(
            git_show_files(&checkout, &main, &["a.txt".into()]),
            Some(vec![Some("one\n".into())])
        );
        assert!(git_show_files(&checkout, "main", &["a.txt".into()]).is_none());
        assert_eq!(git_show_files(&checkout, &tip, &[]), Some(vec![]));
    }

    #[test]
    fn fetches_only_from_a_configured_remote() {
        let checkout = repo("fetch");
        let tip = rev(&checkout, "feature");
        assert!(
            git_fetch_commits(&checkout, "--upload-pack=x", std::slice::from_ref(&tip)).is_err()
        );
        assert!(git_fetch_commits(&checkout, "origin", &["not-a-commit".to_owned()]).is_err());
    }

    #[test]
    fn merge_base_and_rev_list_follow_history() {
        let checkout = repo("graph");
        let (main, tip) = (rev(&checkout, "main"), rev(&checkout, "feature"));
        assert_eq!(git_merge_base(&checkout, &main, &tip), Some(main.clone()));
        assert_eq!(
            git_rev_list(&checkout, &main, &tip),
            Some(vec![tip.clone()])
        );
        assert_eq!(git_rev_list(&checkout, &tip, &main), Some(vec![]));
        assert!(git_merge_base(&checkout, "--all", &tip).is_none());
        assert!(git_merge_base(&checkout, &main, &"0".repeat(40)).is_none());
    }

    #[test]
    fn missing_commits_lists_only_absent_ones() {
        let checkout = repo("missing");
        let tip = rev(&checkout, "feature");
        let absent = "1".repeat(40);
        assert_eq!(
            git_missing_commits(&checkout, &[tip, absent.clone()]),
            Some(vec![absent])
        );
        assert!(git_missing_commits(&checkout, &["main".to_owned()]).is_none());
    }

    /// A clone of `source` named `origin`, whose remote serves any commit by id.
    fn checkout_with_remote(name: &str) -> (String, String) {
        let remote = repo(&format!("{name}-remote"));
        let git = |dir: &str, args: &[&str]| {
            let ok = Command::new("git")
                .arg("-C")
                .arg(dir)
                .args(args)
                .output()
                .unwrap()
                .status
                .success();
            assert!(ok, "git {args:?}");
        };
        git(
            &remote,
            &["config", "uploadpack.allowAnySHA1InWant", "true"],
        );

        let checkout = repo(name);
        git(&checkout, &["remote", "add", "origin", &remote]);
        (checkout, remote)
    }

    /// Commits in `remote` that `checkout` doesn't have, on a branch the remote doesn't advertise.
    fn commit_only_in(remote: &str) -> String {
        let git = |args: &[&str]| {
            let ok = Command::new("git")
                .arg("-C")
                .arg(remote)
                .args(["-c", "user.name=t", "-c", "user.email=t@t"])
                .args(args)
                .output()
                .unwrap()
                .status
                .success();
            assert!(ok, "git {args:?}");
        };
        fs::write(Path::new(remote).join("b.txt"), "remote only\n").unwrap();
        git(&["add", "-A"]);
        git(&["commit", "-qm", "remote only"]);
        let id = rev(remote, "HEAD");
        git(&["reset", "-q", "--hard", "HEAD~1"]);
        id
    }

    #[test]
    fn fetch_commits_adds_objects_and_nothing_else() {
        let (checkout, remote) = checkout_with_remote("fetch-adds");
        let id = commit_only_in(&remote);
        let refs = || git_in(&checkout, &["for-each-ref"], GIT_TIMEOUT).unwrap();
        let before = refs();

        assert_eq!(
            git_missing_commits(&checkout, std::slice::from_ref(&id)),
            Some(vec![id.clone()])
        );
        assert_eq!(
            git_fetch_commits(&checkout, "origin", std::slice::from_ref(&id)),
            Ok(vec![])
        );

        assert_eq!(git_missing_commits(&checkout, &[id]), Some(vec![]));
        assert_eq!(refs(), before);
        assert!(!Path::new(&checkout).join(".git/FETCH_HEAD").exists());
    }

    #[test]
    fn fetch_commits_with_no_commits_fetches_nothing() {
        let (checkout, _remote) = checkout_with_remote("fetch-empty");
        let refs = || git_in(&checkout, &["for-each-ref"], GIT_TIMEOUT).unwrap();
        let before = refs();

        assert_eq!(git_fetch_commits(&checkout, "origin", &[]), Ok(vec![]));

        assert_eq!(refs(), before);
    }

    #[test]
    fn fetch_commits_reports_unserved_commits_and_fetches_the_rest() {
        let (checkout, remote) = checkout_with_remote("fetch-unserved");
        let real = commit_only_in(&remote);
        let made_up = "2".repeat(40);

        let unserved =
            git_fetch_commits(&checkout, "origin", &[made_up.clone(), real.clone()]).unwrap();

        assert_eq!(unserved, vec![made_up]);
        assert_eq!(git_missing_commits(&checkout, &[real]), Some(vec![]));
    }

    #[test]
    fn fetch_commits_fails_whole_on_other_errors() {
        let checkout = repo("fetch-unreachable");
        let missing_dir =
            env::temp_dir().join(format!("rvu-no-such-remote-{}", std::process::id()));
        let git = Command::new("git")
            .arg("-C")
            .arg(&checkout)
            .args(["remote", "add", "origin", &missing_dir.to_string_lossy()])
            .output()
            .unwrap();
        assert!(git.status.success());

        let error = git_fetch_commits(&checkout, "origin", &["3".repeat(40)]).unwrap_err();

        assert!(!error.is_empty());
        assert!(!is_unserved_message(&error), "{error}");
    }

    #[test]
    fn tells_unserved_messages_from_other_failures() {
        assert!(is_unserved_message(
            "fatal: remote error: upload-pack: not our ref abc"
        ));
        assert!(is_unserved_message(
            "fatal: remote error: unadvertised object abc"
        ));
        assert!(is_unserved_message("fatal: couldn't find remote ref abc"));
        assert!(!is_unserved_message(
            "fatal: unable to access 'x': Could not resolve host"
        ));
    }

    #[test]
    fn merge_file_lays_changes_onto_another_base() {
        let dir = repo("merge-file");
        let git = |args: &[&str]| {
            let ok = Command::new("git")
                .arg("-C")
                .arg(&dir)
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
                .status
                .success();
            assert!(ok, "git {args:?}");
        };
        let commit_file = |text: &str, message: &str| {
            fs::write(Path::new(&dir).join("m.txt"), text).unwrap();
            git(&["add", "m.txt"]);
            git(&["commit", "-qm", message]);
            rev(&dir, "HEAD")
        };
        let base = commit_file("1\n2\n3\n4\n5\n6\n7\n8\n", "base");
        let top = commit_file("one\n2\n3\n4\n5\n6\n7\n8\n", "top edit");
        let bottom = commit_file("1\n2\n3\n4\n5\n6\n7\neight\n", "bottom edit");
        let clash = commit_file("1\n2\n3\n4\n5\n6\n7\nXX\n", "clash");
        let at = |commit: &str| format!("{commit}:m.txt");

        // Ours has the bottom edit, theirs has the top one: both land.
        let merged = git_merge_file(&dir, &at(&bottom), &at(&base), &at(&top)).unwrap();
        assert_eq!(merged.conflicts, 0);
        assert_eq!(merged.text, "one\n2\n3\n4\n5\n6\n7\neight\n");

        // Both changed the last line.
        let clashing = git_merge_file(&dir, &at(&clash), &at(&base), &at(&bottom)).unwrap();
        assert!(clashing.conflicts > 0);
        assert!(clashing.text.contains("<<<<<<<"));

        // A file that's new on one side has the empty blob as its base.
        let added = git_merge_file(&dir, &at(&base), EMPTY_BLOB, &at(&base)).unwrap();
        assert_eq!(added.conflicts, 0);

        assert!(git_merge_file(&dir, "--help", EMPTY_BLOB, EMPTY_BLOB).is_none());
        assert!(git_merge_file(
            &dir,
            &at(&base),
            EMPTY_BLOB,
            &format!("{}:nope", "0".repeat(40))
        )
        .is_none());
    }
}
