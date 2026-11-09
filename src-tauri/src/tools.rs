//! Finds and runs the external CLIs.
//!
//! Apps launched from Finder inherit launchd's minimal PATH, not the user's
//! shell PATH, so `gh` usually can't be found by name. We look in the usual
//! install locations first, then ask the user's login shell.

use serde::Serialize;
use std::env;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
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
    let dirs = known_dirs()
        .into_iter()
        .chain(env::split_paths(&inherited));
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
fn output_within(mut cmd: Command, timeout: Duration) -> Option<std::process::Output> {
    let mut child = cmd
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let started = Instant::now();
    loop {
        match child.try_wait().ok()? {
            Some(_) => return child.wait_with_output().ok(),
            None if started.elapsed() > timeout => {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
            None => thread::sleep(Duration::from_millis(25)),
        }
    }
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
    Path::new(&common_dir).join(".graphite_repo_config").is_file()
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
    cmd.arg("state").arg("--cwd").arg(checkout).arg("--no-interactive");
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

/// `git` with the checkout set, and with English output, because the summary is parsed.
fn git_in(checkout: &str, args: &[&str]) -> Option<String> {
    let mut cmd = Command::new("git");
    cmd.env("PATH", child_path())
        .env("LC_ALL", "C")
        .stdin(Stdio::null())
        .arg("-C")
        .arg(checkout)
        .args(args);
    let out = output_within(cmd, Duration::from_secs(5))?;
    out.status
        .success()
        .then(|| String::from_utf8_lossy(&out.stdout).into_owned())
}

/// Reads a branch's commits since `base`, the commit `gt` says it's based on. Both
/// are read only. Or None if `git` can't, such as when `base` is no longer there.
pub fn git_branch_summary(checkout: &str, branch: &str, base: &str) -> Option<BranchSummary> {
    // Both end up in a range, so neither can be taken for an option.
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
    )?;
    Some(BranchSummary { log, shortstat })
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
