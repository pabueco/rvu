//! Opens the user's editor on a folder, or on a file in it.
//!
//! Through the editor's own command rather than a `vscode://` link, because the
//! command opens the folder's window: a link opens the file in whichever window
//! was used last, which with worktrees is usually another checkout's.

use serde::Deserialize;
use std::collections::HashMap;
use std::io::{ErrorKind, Read};
use std::os::unix::process::CommandExt;
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::thread;
use std::time::Duration;

/// What `open` says when the program isn't installed, so the caller can fall back.
pub const NOT_FOUND: &str = "not_found";

/// Editor commands hand the folder to the app and exit at once. One that fails
/// does so within this; one still running after it is left to run.
const FAILURE_WINDOW: Duration = Duration::from_secs(2);
/// How long a failed command's error output is waited for. Something it started in
/// the background can keep that open, and then only the exit status is said.
const STDERR_WAIT: Duration = Duration::from_millis(500);

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Launch {
    /// A preset's program and arguments, run without a shell.
    Program { program: String, args: Vec<String> },
    /// The user's own command, run with their shell.
    Shell { command: String },
}

/// Runs with the user's terminal environment, where the editor's command is on the PATH.
pub fn open(launch: &Launch, folder: &str, env: &HashMap<String, String>) -> Result<(), String> {
    let mut base = crate::shell_env::login_env().clone();
    // That's for runs. The editor's own terminals aren't one.
    base.remove("CODECOMMS");
    start(launch, folder, &base, env)
}

fn start(
    launch: &Launch,
    folder: &str,
    base_env: &HashMap<String, String>,
    env: &HashMap<String, String>,
) -> Result<(), String> {
    if !Path::new(folder).is_dir() {
        return Err(format!("{folder} isn't a folder."));
    }

    let mut cmd = match launch {
        Launch::Program { program, args } => {
            let mut cmd = Command::new(program);
            cmd.args(args);
            cmd
        }
        Launch::Shell { command } => {
            let mut cmd = Command::new(crate::shell_env::shell());
            cmd.arg("-c").arg(command);
            cmd
        }
    };

    // The program is looked up on this PATH, not the app's. Its own process group,
    // so it outlives the app.
    cmd.current_dir(folder)
        .env_clear()
        .envs(base_env)
        .envs(env)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .process_group(0);

    let mut child = cmd.spawn().map_err(|e| match e.kind() {
        ErrorKind::NotFound => NOT_FOUND.to_owned(),
        _ => e.to_string(),
    })?;

    let stderr = child.stderr.take();
    let (said_sender, said) = mpsc::channel();
    thread::spawn(move || {
        let mut bytes = Vec::new();
        if let Some(mut pipe) = stderr {
            let _ = pipe.read_to_end(&mut bytes);
        }
        let _ = said_sender.send(bytes);
    });
    let (sender, exited) = mpsc::channel();
    thread::spawn(move || {
        let _ = sender.send(child.wait());
    });
    match exited.recv_timeout(FAILURE_WINDOW) {
        Ok(Ok(status)) if !status.success() => {
            let said = said.recv_timeout(STDERR_WAIT).unwrap_or_default();
            let said = String::from_utf8_lossy(&said).trim().to_owned();
            Err(if said.is_empty() {
                status.to_string()
            } else {
                said
            })
        }
        Ok(Err(e)) => Err(e.to_string()),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn base_env() -> HashMap<String, String> {
        HashMap::from([("PATH".to_owned(), "/usr/bin:/bin".to_owned())])
    }

    fn folder() -> String {
        std::env::temp_dir().to_string_lossy().into_owned()
    }

    #[test]
    fn says_when_the_program_is_missing() {
        let launch = Launch::Program {
            program: "codecomms-no-such-editor".into(),
            args: vec![],
        };
        assert_eq!(
            start(&launch, &folder(), &base_env(), &HashMap::new()),
            Err(NOT_FOUND.to_owned())
        );
    }

    #[test]
    fn starts_a_program_in_the_folder() {
        let launch = Launch::Program {
            program: "true".into(),
            args: vec![],
        };
        assert_eq!(
            start(&launch, &folder(), &base_env(), &HashMap::new()),
            Ok(())
        );
    }

    #[test]
    fn reports_what_a_failing_command_said() {
        let launch = Launch::Shell {
            command: "echo oops >&2; exit 3".into(),
        };
        assert_eq!(
            start(&launch, &folder(), &base_env(), &HashMap::new()),
            Err("oops".to_owned())
        );
    }

    #[test]
    fn doesnt_wait_on_what_a_failed_command_left_running() {
        // The background `sleep` keeps stderr open after the shell has failed.
        let launch = Launch::Program {
            program: "sh".into(),
            args: vec!["-c".into(), "sleep 5 & exit 1".into()],
        };
        let started = std::time::Instant::now();
        let result = start(&launch, &folder(), &base_env(), &HashMap::new());
        assert!(started.elapsed() < Duration::from_secs(4));
        assert!(result.unwrap_err().contains('1'));
    }

    #[test]
    fn passes_the_variables() {
        let launch = Launch::Shell {
            command: r#"test "$CODECOMMS_LINE" = 12"#.into(),
        };
        let env = HashMap::from([("CODECOMMS_LINE".to_owned(), "12".to_owned())]);
        assert_eq!(start(&launch, &folder(), &base_env(), &env), Ok(()));
    }

    #[test]
    fn needs_a_folder() {
        let launch = Launch::Program {
            program: "true".into(),
            args: vec![],
        };
        assert!(start(&launch, "/no/such/folder", &base_env(), &HashMap::new()).is_err());
    }
}
