//! The environment actions run with: the user's terminal environment, not the
//! minimal one launchd gives an app opened from Finder.
//!
//! The login shell is asked once, the way VS Code does it, and the answer is
//! kept for the app's lifetime. Commands then run in a plain `$SHELL -c`, which
//! skips the rc files' time and noise on every run.

use std::collections::HashMap;
use std::io::Read;
use std::os::unix::process::CommandExt;
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::OnceLock;
use std::thread;
use std::time::{Duration, Instant};

const RESOLVE_TIMEOUT: Duration = Duration::from_secs(10);
const MARKER: &[u8] = b"\n__CODECOMMS_ENV__\n";
/// Shells known to take `-c` and read `"$NAME"` the same way.
const KNOWN_SHELLS: [&str; 6] = ["sh", "bash", "zsh", "fish", "dash", "ksh"];
/// Belong to the shell that printed them, or to the terminal it ran in.
const DROPPED: [&str; 6] = ["PWD", "OLDPWD", "SHLVL", "_", "COLUMNS", "LINES"];

static LOGIN_ENV: OnceLock<HashMap<String, String>> = OnceLock::new();

/// The user's shell, if it's one this knows how to call. Otherwise zsh, macOS's default.
pub fn shell() -> String {
    std::env::var("SHELL")
        .ok()
        .filter(|shell| {
            Path::new(shell)
                .file_name()
                .and_then(|name| name.to_str())
                .is_some_and(|name| KNOWN_SHELLS.contains(&name))
        })
        .unwrap_or_else(|| "/bin/zsh".into())
}

/// Resolved on first use, which blocks for as long as the shell's startup takes.
pub fn login_env() -> &'static HashMap<String, String> {
    LOGIN_ENV.get_or_init(|| {
        let env = ask_login_shell().unwrap_or_else(|| {
            let mut own: HashMap<String, String> = std::env::vars().collect();
            own.insert("PATH".into(), crate::tools::child_path());
            own
        });
        clean(env)
    })
}

/// Runs the login shell interactively, as a terminal would, and reads its `env -0`.
/// In its own process group, so a hung rc file can be stopped along with anything it started.
fn ask_login_shell() -> Option<HashMap<String, String>> {
    let script = r#"printf "\n__CODECOMMS_ENV__\n"; env -0"#;
    let mut child = Command::new(shell())
        .args(["-l", "-i", "-c", script])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .process_group(0)
        .spawn()
        .ok()?;

    // Read on the side, so a lot of output can't fill the pipe and stall the shell.
    let mut stdout = child.stdout.take()?;
    let reader = thread::spawn(move || {
        let mut output = Vec::new();
        let _ = stdout.read_to_end(&mut output);
        output
    });

    let started = Instant::now();
    loop {
        match child.try_wait().ok()? {
            Some(status) if status.success() => break,
            Some(_) => return None,
            None if started.elapsed() > RESOLVE_TIMEOUT => {
                // SAFETY: signals the process group this spawned, by its id.
                unsafe { libc::killpg(child.id() as libc::pid_t, libc::SIGKILL) };
                let _ = child.wait();
                return None;
            }
            None => thread::sleep(Duration::from_millis(25)),
        }
    }
    parse_env(&reader.join().ok()?)
}

/// The variables after the marker, which skips whatever the rc files printed. NUL
/// separators keep values with newlines in them whole.
pub fn parse_env(output: &[u8]) -> Option<HashMap<String, String>> {
    let start = output
        .windows(MARKER.len())
        .rposition(|window| window == MARKER)?
        + MARKER.len();
    let env: HashMap<String, String> = output[start..]
        .split(|byte| *byte == 0)
        .filter_map(|entry| {
            let entry = std::str::from_utf8(entry).ok()?;
            let (key, value) = entry.split_once('=')?;
            (!key.is_empty()).then(|| (key.to_owned(), value.to_owned()))
        })
        .collect();
    (!env.is_empty()).then_some(env)
}

/// Drops what describes the shell that was asked, and sets what a terminal would.
fn clean(mut env: HashMap<String, String>) -> HashMap<String, String> {
    env.retain(|key, _| !DROPPED.contains(&key.as_str()) && !key.starts_with("TERM_PROGRAM"));
    env.insert("TERM".into(), "xterm-256color".into());
    env.insert("COLORTERM".into(), "truecolor".into());
    env.insert("CODECOMMS".into(), "1".into());
    env.entry("LANG".into())
        .or_insert_with(|| "en_US.UTF-8".into());
    env
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_what_follows_the_marker() {
        let output = b"welcome!\nFOO=noise\n__CODECOMMS_ENV__\nPATH=/bin:/usr/bin\0MULTI=one\ntwo\0EQ=a=b\0\0";
        let env = parse_env(output).unwrap();
        assert_eq!(env.get("PATH").unwrap(), "/bin:/usr/bin");
        assert_eq!(env.get("MULTI").unwrap(), "one\ntwo");
        assert_eq!(env.get("EQ").unwrap(), "a=b");
        assert!(!env.contains_key("FOO"));
    }

    #[test]
    fn has_nothing_without_the_marker() {
        assert!(parse_env(b"PATH=/bin\0").is_none());
    }

    #[test]
    fn cleans_up_the_shell_that_was_asked() {
        let env = clean(HashMap::from([
            ("PWD".into(), "/tmp".into()),
            ("TERM_PROGRAM_VERSION".into(), "1".into()),
            ("TERM".into(), "dumb".into()),
            ("LANG".into(), "de_DE.UTF-8".into()),
            ("HOME".into(), "/Users/me".into()),
        ]));
        assert!(!env.contains_key("PWD"));
        assert!(!env.contains_key("TERM_PROGRAM_VERSION"));
        assert_eq!(env.get("TERM").unwrap(), "xterm-256color");
        assert_eq!(env.get("LANG").unwrap(), "de_DE.UTF-8");
        assert_eq!(env.get("CODECOMMS").unwrap(), "1");
        assert_eq!(env.get("HOME").unwrap(), "/Users/me");
    }
}
