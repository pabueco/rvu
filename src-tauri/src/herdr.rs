//! Opens a tab in the user's Herdr, to continue an agent's session there.

use std::time::Duration;

use serde_json::Value;

const PROGRAM: &str = "herdr-app";
/// Long enough for Herdr to start its app, short enough that a hung one doesn't hold a thread.
const TAB_TIMEOUT: Duration = Duration::from_secs(10);

pub fn available() -> bool {
    crate::tools::resolve(PROGRAM).is_some()
}

/// The command runs in the user's shell, so its quoting and `env` work as they wrote it.
pub fn tab_args(name: &str, folder: &str, command: &str, shell: &str) -> Vec<String> {
    let argv = serde_json::json!([shell, "-c", command]);
    [
        "do",
        "tab.new",
        "--name",
        name,
        "--folder",
        folder,
        "--argv",
        &argv.to_string(),
    ]
    .map(String::from)
    .to_vec()
}

/// Fails with Herdr's own `error`, what it wrote to stderr, or when it doesn't answer in time.
pub fn open_tab(name: &str, folder: &str, command: &str) -> Result<(), String> {
    let herdr = crate::tools::resolve(PROGRAM).ok_or_else(|| "Herdr was not found".to_owned())?;
    let args = tab_args(name, folder, command, &crate::shell_env::shell());
    let mut cmd = crate::tools::command(&herdr);
    cmd.args(args);
    let output = crate::tools::output_within(cmd, TAB_TIMEOUT)
        .ok_or_else(|| "Herdr didn't answer".to_owned())?;
    if output.status.success() {
        return Ok(());
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let error = serde_json::from_str::<Value>(&stdout)
        .ok()
        .and_then(|json| {
            json.get("error")
                .map(|e| e.as_str().map_or(e.to_string(), String::from))
        });
    Err(error.unwrap_or_else(|| String::from_utf8_lossy(&output.stderr).trim().to_owned()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tab_args_put_the_command_in_the_shell() {
        let args = tab_args(
            "Agent · a.ts:3",
            "/x y",
            "claude --resume \"id\"",
            "/opt/homebrew/bin/fish",
        );

        assert_eq!(
            args,
            [
                "do",
                "tab.new",
                "--name",
                "Agent · a.ts:3",
                "--folder",
                "/x y",
                "--argv",
                "[\"/opt/homebrew/bin/fish\",\"-c\",\"claude --resume \\\"id\\\"\"]"
            ]
        );
    }
}
