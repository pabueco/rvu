//! Runs of shell commands: a PR action's in its own PTY, an agent's with piped stdio.
//!
//! Rust keeps each run's output, so a terminal can attach whenever it's first shown,
//! and a reload of the webview loses nothing. What a run means (its action, its PR,
//! whether it's read) is the webview's business. Here a run is only an id.

use portable_pty::{native_pty_system, CommandBuilder, ExitStatus, MasterPty, PtySize};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet, VecDeque};
use std::fs::File;
use std::io::{Read, Seek, SeekFrom, Write};
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread;
use std::time::{Duration, Instant};
use tauri::ipc::{Channel, InvokeResponseBody};

/// The most output kept for a run. Past it, the beginning goes.
const OUTPUT_CAP: usize = 8 * 1024 * 1024;
const READ_BUFFER: usize = 16 * 1024;
/// How long a cancelled run gets to stop before it's killed.
const CANCEL_GRACE: Duration = Duration::from_secs(3);
/// How long to wait for the last output once the command has exited. A background
/// job it left running can hold the PTY open for much longer than that.
const DRAIN_WAIT: Duration = Duration::from_millis(500);

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunSpec {
    pub run_id: String,
    pub command: String,
    pub cwd: String,
    pub env: HashMap<String, String>,
    pub cols: u16,
    pub rows: u16,
}

/// A run without a terminal: its input is `stdin`, written once, and its output is
/// stdout and stderr together.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PipedSpec {
    pub run_id: String,
    pub command: String,
    pub cwd: String,
    pub env: HashMap<String, String>,
    pub stdin: String,
}

/// How a run ended. Exactly one of the two is set.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RunEnded {
    pub run_id: String,
    pub exit_code: Option<u32>,
    pub signal: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunStatus {
    pub run_id: String,
    pub exit_code: Option<u32>,
    pub signal: Option<String>,
    pub running: bool,
}

struct Output {
    backlog: VecDeque<u8>,
    /// Where live output goes. Attaching again replaces it.
    channel: Option<Channel<InvokeResponseBody>>,
    ended: Option<RunEnded>,
}

/// How the webview reaches a run while it's going: a terminal's keys and size, or not at all.
enum RunIo {
    Pty {
        master: Mutex<Box<dyn MasterPty + Send>>,
        writer: Mutex<Box<dyn Write + Send>>,
    },
    Piped,
}

struct Run {
    pid: Option<u32>,
    output: Mutex<Output>,
    io: RunIo,
}

impl Run {
    fn output(&self) -> MutexGuard<'_, Output> {
        self.output
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn append(&self, bytes: &[u8]) {
        let mut output = self.output();
        output.backlog.extend(bytes);
        let excess = output.backlog.len().saturating_sub(OUTPUT_CAP);
        output.backlog.drain(..excess);
        if let Some(channel) = &output.channel {
            let _ = channel.send(InvokeResponseBody::Raw(bytes.to_vec()));
        }
    }

    fn is_running(&self) -> bool {
        self.output().ended.is_none()
    }

    fn new(pid: Option<u32>, io: RunIo) -> Arc<Self> {
        Arc::new(Self {
            pid,
            output: Mutex::new(Output {
                backlog: VecDeque::new(),
                channel: None,
                ended: None,
            }),
            io,
        })
    }
}

/// The id names a log file and a run folder, so it can't be allowed to name a path.
pub(crate) fn is_run_id(run_id: &str) -> bool {
    !run_id.is_empty()
        && run_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-')
}

/// Every run this process started, and where their logs go once they end.
pub struct Runs {
    runs: Mutex<HashMap<String, Arc<Run>>>,
    log_dir: PathBuf,
}

impl Runs {
    pub fn new(log_dir: PathBuf) -> Self {
        Self {
            runs: Mutex::new(HashMap::new()),
            log_dir,
        }
    }

    fn runs(&self) -> MutexGuard<'_, HashMap<String, Arc<Run>>> {
        self.runs
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn get(&self, run_id: &str) -> Option<Arc<Run>> {
        self.runs().get(run_id).cloned()
    }

    fn log_path(&self, run_id: &str) -> PathBuf {
        self.log_dir.join(format!("{run_id}.log"))
    }

    /// What every start checks before spawning anything.
    fn check_new(&self, run_id: &str, cwd: &str) -> Result<(), String> {
        if !is_run_id(run_id) {
            return Err("invalid run id".into());
        }
        if !Path::new(cwd).is_dir() {
            return Err(format!("The checkout {cwd} isn't a folder."));
        }
        if self.runs().contains_key(run_id) {
            return Err("a run with this id exists".into());
        }
        Ok(())
    }

    /// Waits on its own thread for the run to end and its output to drain, then keeps
    /// how it ended, writes its log and tells `on_end`.
    fn finish_when_ended(
        &self,
        run_id: String,
        run: Arc<Run>,
        wait: impl FnOnce() -> std::io::Result<ExitStatus> + Send + 'static,
        drained: Vec<mpsc::Receiver<()>>,
        on_end: impl FnOnce(RunEnded) + Send + 'static,
    ) {
        let log_path = self.log_path(&run_id);
        thread::spawn(move || {
            let ended = to_ended(run_id, wait());
            let deadline = Instant::now() + DRAIN_WAIT;
            for drain in drained {
                let _ = drain.recv_timeout(deadline.saturating_duration_since(Instant::now()));
            }
            let backlog: Vec<u8> = {
                let mut output = run.output();
                output.ended = Some(ended.clone());
                output.backlog.iter().copied().collect()
            };
            if let Some(dir) = log_path.parent() {
                let _ = std::fs::create_dir_all(dir);
            }
            let _ = std::fs::write(&log_path, backlog);
            on_end(ended);
        });
    }

    /// Spawns `shell -c command` in a PTY, with `base_env` and the spec's variables over it.
    /// `on_end` hears how it ended, once its last output is in and its log is written.
    pub fn start(
        &self,
        spec: RunSpec,
        shell: &str,
        base_env: &HashMap<String, String>,
        on_end: impl FnOnce(RunEnded) + Send + 'static,
    ) -> Result<(), String> {
        self.check_new(&spec.run_id, &spec.cwd)?;

        let pair = native_pty_system()
            .openpty(PtySize {
                rows: spec.rows.max(1),
                cols: spec.cols.max(1),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| e.to_string())?;

        let mut cmd = CommandBuilder::new(shell);
        cmd.arg("-c");
        cmd.arg(&spec.command);
        cmd.cwd(&spec.cwd);
        cmd.env_clear();
        for (key, value) in base_env.iter().chain(spec.env.iter()) {
            cmd.env(key, value);
        }

        let mut child = pair.slave.spawn_command(cmd).map_err(|e| e.to_string())?;
        // The reader only sees the end once no one holds the other side.
        drop(pair.slave);
        let reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;
        let writer = pair.master.take_writer().map_err(|e| e.to_string())?;

        let run = Run::new(
            child.process_id(),
            RunIo::Pty {
                master: Mutex::new(pair.master),
                writer: Mutex::new(writer),
            },
        );
        self.runs().insert(spec.run_id.clone(), run.clone());

        let drained = read_output(run.clone(), reader);
        self.finish_when_ended(
            spec.run_id,
            run,
            move || child.wait(),
            vec![drained],
            on_end,
        );
        Ok(())
    }

    /// Spawns `shell -c command` with piped stdio, `base_env` and the spec's variables over
    /// it, and the spec's `stdin` as its input. In a process group of its own, so `cancel`
    /// reaches what it starts, as it does for a PTY's session.
    pub fn start_piped(
        &self,
        spec: PipedSpec,
        shell: &str,
        base_env: &HashMap<String, String>,
        on_end: impl FnOnce(RunEnded) + Send + 'static,
    ) -> Result<(), String> {
        self.check_new(&spec.run_id, &spec.cwd)?;

        let mut child = Command::new(shell)
            .arg("-c")
            .arg(&spec.command)
            .current_dir(&spec.cwd)
            .env_clear()
            .envs(base_env)
            .envs(&spec.env)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .process_group(0)
            .spawn()
            .map_err(|e| e.to_string())?;
        let (Some(mut stdin), Some(stdout), Some(stderr)) =
            (child.stdin.take(), child.stdout.take(), child.stderr.take())
        else {
            return Err("the run's pipes weren't set up".into());
        };

        let run = Run::new(Some(child.id()), RunIo::Piped);
        self.runs().insert(spec.run_id.clone(), run.clone());

        // Closing stdin once it's written is how the command knows the input is complete.
        // A command that exits without reading it all makes the write fail, which is fine.
        let input = spec.stdin;
        thread::spawn(move || {
            let _ = stdin.write_all(input.as_bytes());
        });
        let drained = vec![
            read_output(run.clone(), stdout),
            read_output(run.clone(), stderr),
        ];
        self.finish_when_ended(
            spec.run_id,
            run,
            move || child.wait().map(ExitStatus::from),
            drained,
            on_end,
        );
        Ok(())
    }

    /// The last `max_bytes` of the run's output, lossily decoded.
    pub fn output(&self, run_id: &str, max_bytes: usize) -> Result<String, String> {
        let tail = match self.get(run_id) {
            Some(run) => {
                let output = run.output();
                let start = output.backlog.len().saturating_sub(max_bytes);
                output.backlog.range(start..).copied().collect()
            }
            None => read_tail(&self.log_path(run_id), max_bytes)
                .map_err(|_| format!("No output for run {run_id}."))?,
        };
        Ok(String::from_utf8_lossy(&tail).into_owned())
    }

    /// Sends what the run has printed, then what it prints from now on. Both under the
    /// output's lock, so nothing between them is lost or sent twice. A run from before
    /// this process started is read from its log.
    pub fn attach(&self, run_id: &str, channel: Channel<InvokeResponseBody>) -> Result<(), String> {
        let Some(run) = self.get(run_id) else {
            return match std::fs::read(self.log_path(run_id)) {
                Ok(log) => channel
                    .send(InvokeResponseBody::Raw(log))
                    .map_err(|e| e.to_string()),
                Err(_) => Ok(()),
            };
        };
        let mut output = run.output();
        let backlog: Vec<u8> = output.backlog.iter().copied().collect();
        channel
            .send(InvokeResponseBody::Raw(backlog))
            .map_err(|e| e.to_string())?;
        output.channel = Some(channel);
        Ok(())
    }

    pub fn input(&self, run_id: &str, data: &str) -> Result<(), String> {
        let run = self.get(run_id).ok_or("no such run")?;
        let RunIo::Pty { writer, .. } = &run.io else {
            return Err("Not a terminal run".into());
        };
        let mut writer = writer.lock().map_err(|e| e.to_string())?;
        writer
            .write_all(data.as_bytes())
            .map_err(|e| e.to_string())?;
        writer.flush().map_err(|e| e.to_string())
    }

    pub fn resize(&self, run_id: &str, cols: u16, rows: u16) -> Result<(), String> {
        let run = self.get(run_id).ok_or("no such run")?;
        let RunIo::Pty { master, .. } = &run.io else {
            return Err("Not a terminal run".into());
        };
        let master = master.lock().map_err(|e| e.to_string())?;
        master
            .resize(PtySize {
                rows: rows.max(1),
                cols: cols.max(1),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| e.to_string())
    }

    /// Asks the whole process group to stop, then kills it if it hasn't. `Child::kill`
    /// would only reach the shell, and leave e.g. test workers running. Blocks for up
    /// to the grace period.
    pub fn cancel(&self, run_id: &str) {
        let Some(run) = self.get(run_id) else { return };
        let Some(pid) = run.pid else { return };
        if !run.is_running() {
            return;
        }

        // The PTY's child is a session leader, and a piped one leads its own group, so
        // either way its pid is also its group's.
        // SAFETY: signals the process group of a child this started.
        unsafe { libc::killpg(pid as libc::pid_t, libc::SIGTERM) };

        let started = Instant::now();
        while run.is_running() && started.elapsed() < CANCEL_GRACE {
            thread::sleep(Duration::from_millis(50));
        }

        if run.is_running() {
            // SAFETY: as above.
            unsafe { libc::killpg(pid as libc::pid_t, libc::SIGKILL) };
        }
    }

    pub fn running_count(&self) -> usize {
        self.runs().values().filter(|run| run.is_running()).count()
    }

    /// Stops every run, for quitting: all asked at once, then killed together after the grace period.
    pub fn cancel_all(&self) {
        let running: Vec<Arc<Run>> = self
            .runs()
            .values()
            .filter(|run| run.is_running())
            .cloned()
            .collect();

        let signal_all = |signal| {
            for pid in running
                .iter()
                .filter(|run| run.is_running())
                .filter_map(|run| run.pid)
            {
                // SAFETY: signals the process group of a child this started.
                unsafe { libc::killpg(pid as libc::pid_t, signal) };
            }
        };

        signal_all(libc::SIGTERM);
        let started = Instant::now();
        while running.iter().any(|run| run.is_running()) && started.elapsed() < CANCEL_GRACE {
            thread::sleep(Duration::from_millis(50));
        }

        signal_all(libc::SIGKILL);
    }

    pub fn list(&self) -> Vec<RunStatus> {
        self.runs()
            .iter()
            .map(|(run_id, run)| {
                let ended = run.output().ended.clone();
                RunStatus {
                    run_id: run_id.clone(),
                    running: ended.is_none(),
                    exit_code: ended.as_ref().and_then(|e| e.exit_code),
                    signal: ended.and_then(|e| e.signal),
                }
            })
            .collect()
    }

    /// Forgets finished runs, and deletes logs, that aren't in `keep`.
    pub fn prune(&self, keep: &[String]) {
        let keep: HashSet<&str> = keep.iter().map(String::as_str).collect();
        self.runs()
            .retain(|run_id, run| keep.contains(run_id.as_str()) || run.is_running());
        let Ok(entries) = std::fs::read_dir(&self.log_dir) else {
            return;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let stem = path
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or_default();
            if path.extension().is_some_and(|ext| ext == "log") && !keep.contains(stem) {
                let _ = std::fs::remove_file(path);
            }
        }
    }
}

/// Reads output on its own thread, until the PTY or pipe closes. On macOS a PTY's close
/// shows up as EIO once the last process holding it has gone. The receiver hears when it's done.
fn read_output(run: Arc<Run>, mut reader: impl Read + Send + 'static) -> mpsc::Receiver<()> {
    let (done, drained) = mpsc::channel();
    thread::spawn(move || {
        let mut buffer = vec![0u8; READ_BUFFER];
        loop {
            match reader.read(&mut buffer) {
                Ok(0) | Err(_) => break,
                Ok(n) => run.append(&buffer[..n]),
            }
        }
        let _ = done.send(());
    });
    drained
}

/// The last `max_bytes` of a file.
fn read_tail(path: &Path, max_bytes: usize) -> std::io::Result<Vec<u8>> {
    let mut file = File::open(path)?;
    let start = file.metadata()?.len().saturating_sub(max_bytes as u64);
    file.seek(SeekFrom::Start(start))?;
    let mut tail = Vec::new();
    file.read_to_end(&mut tail)?;
    Ok(tail)
}

fn to_ended(run_id: String, status: std::io::Result<ExitStatus>) -> RunEnded {
    match status {
        Ok(status) => match status.signal() {
            Some(signal) => RunEnded {
                run_id,
                exit_code: None,
                signal: Some(signal.to_owned()),
            },
            None => RunEnded {
                run_id,
                exit_code: Some(status.exit_code()),
                signal: None,
            },
        },
        Err(e) => RunEnded {
            run_id,
            exit_code: None,
            signal: Some(e.to_string()),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc::Receiver;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("rvu-runs-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn spec(run_id: &str, command: &str, cwd: &Path, env: &[(&str, &str)]) -> RunSpec {
        RunSpec {
            run_id: run_id.into(),
            command: command.into(),
            cwd: cwd.display().to_string(),
            env: env
                .iter()
                .map(|(k, v)| (k.to_string(), v.to_string()))
                .collect(),
            cols: 80,
            rows: 24,
        }
    }

    fn base_env() -> HashMap<String, String> {
        HashMap::from([("PATH".into(), "/usr/bin:/bin".into())])
    }

    fn start(runs: &Runs, spec: RunSpec) -> Receiver<RunEnded> {
        let (tx, rx) = mpsc::channel();
        runs.start(spec, "/bin/sh", &base_env(), move |ended| {
            let _ = tx.send(ended);
        })
        .unwrap();
        rx
    }

    fn piped(
        run_id: &str,
        command: &str,
        cwd: &Path,
        env: &[(&str, &str)],
        stdin: &str,
    ) -> PipedSpec {
        PipedSpec {
            run_id: run_id.into(),
            command: command.into(),
            cwd: cwd.display().to_string(),
            env: env
                .iter()
                .map(|(k, v)| (k.to_string(), v.to_string()))
                .collect(),
            stdin: stdin.into(),
        }
    }

    fn start_piped(runs: &Runs, spec: PipedSpec) -> Receiver<RunEnded> {
        let (tx, rx) = mpsc::channel();
        runs.start_piped(spec, "/bin/sh", &base_env(), move |ended| {
            let _ = tx.send(ended);
        })
        .unwrap();
        rx
    }

    fn collecting_channel() -> (Channel<InvokeResponseBody>, Arc<Mutex<Vec<u8>>>) {
        let seen = Arc::new(Mutex::new(Vec::new()));
        let sink = seen.clone();
        let channel = Channel::new(move |body| {
            if let InvokeResponseBody::Raw(bytes) = body {
                sink.lock().unwrap().extend(bytes);
            }
            Ok(())
        });
        (channel, seen)
    }

    #[test]
    fn variables_stay_data() {
        let dir = temp_dir("data");
        let runs = Runs::new(dir.join("logs"));
        let ended = start(
            &runs,
            spec(
                "data",
                r#"echo "$RVU_BRANCH""#,
                &dir,
                &[("RVU_BRANCH", "$(touch pwned)")],
            ),
        );
        let ended = ended.recv_timeout(Duration::from_secs(10)).unwrap();
        assert_eq!(ended.exit_code, Some(0));
        let log = std::fs::read_to_string(dir.join("logs/data.log")).unwrap();
        assert!(log.contains("$(touch pwned)"), "{log:?}");
        assert!(!dir.join("pwned").exists());
    }

    #[test]
    fn reports_the_exit_code() {
        let dir = temp_dir("exit");
        let runs = Runs::new(dir.join("logs"));
        let ended = start(&runs, spec("exit", "exit 3", &dir, &[]));
        assert_eq!(
            ended
                .recv_timeout(Duration::from_secs(10))
                .unwrap()
                .exit_code,
            Some(3)
        );
        assert!(!runs.list()[0].running);
    }

    #[test]
    fn refuses_a_checkout_that_isnt_there() {
        let dir = temp_dir("cwd");
        let runs = Runs::new(dir.join("logs"));
        let result = runs.start(
            spec("cwd", "true", &dir.join("missing"), &[]),
            "/bin/sh",
            &base_env(),
            |_| {},
        );
        assert!(result.is_err());
    }

    #[test]
    fn cancel_stops_grandchildren() {
        let dir = temp_dir("cancel");
        let runs = Runs::new(dir.join("logs"));
        let pid_file = dir.join("sleep.pid");
        let command = format!("sleep 100 & echo $! > '{}'; wait", pid_file.display());
        let ended = start(&runs, spec("cancel", &command, &dir, &[]));

        let started = Instant::now();
        while !pid_file.exists() && started.elapsed() < Duration::from_secs(5) {
            thread::sleep(Duration::from_millis(20));
        }
        thread::sleep(Duration::from_millis(100));
        let sleep_pid: i32 = std::fs::read_to_string(&pid_file)
            .unwrap()
            .trim()
            .parse()
            .unwrap();

        runs.cancel("cancel");
        let ended = ended.recv_timeout(Duration::from_secs(10)).unwrap();
        assert!(
            ended.signal.is_some() || ended.exit_code != Some(0),
            "{ended:?}"
        );
        thread::sleep(Duration::from_millis(200));
        // SAFETY: signal 0 only asks whether the process exists.
        let alive = unsafe { libc::kill(sleep_pid, 0) } == 0;
        assert!(!alive, "sleep {sleep_pid} survived");
    }

    #[test]
    fn piped_run_gets_stdin_and_variables() {
        let dir = temp_dir("piped").join("with space");
        std::fs::create_dir_all(&dir).unwrap();
        let runs = Runs::new(dir.join("logs"));
        let ended = start_piped(
            &runs,
            piped(
                "piped",
                r#"cat; printf '%s' "$X""#,
                &dir,
                &[("X", "it's $HOME")],
                "hello ",
            ),
        );

        let ended = ended.recv_timeout(Duration::from_secs(10)).unwrap();
        assert_eq!(ended.exit_code, Some(0), "{ended:?}");
        assert_eq!(runs.output("piped", 1024).unwrap(), "hello it's $HOME");
    }

    #[test]
    fn piped_run_records_stderr_and_exit_code() {
        let dir = temp_dir("piped-stderr");
        let runs = Runs::new(dir.join("logs"));
        let ended = start_piped(
            &runs,
            piped("stderr", "echo oops >&2; exit 3", &dir, &[], ""),
        );

        let ended = ended.recv_timeout(Duration::from_secs(10)).unwrap();
        assert_eq!(ended.exit_code, Some(3));
        assert!(runs.output("stderr", 1024).unwrap().contains("oops"));
    }

    #[test]
    fn piped_cancel_stops_grandchildren() {
        let dir = temp_dir("piped-cancel");
        let runs = Runs::new(dir.join("logs"));
        let pid_file = dir.join("sleep.pid");
        let command = format!("sleep 100 & echo $! > '{}'; wait", pid_file.display());
        let ended = start_piped(&runs, piped("cancel", &command, &dir, &[], ""));

        let started = Instant::now();
        while !pid_file.exists() && started.elapsed() < Duration::from_secs(5) {
            thread::sleep(Duration::from_millis(20));
        }
        thread::sleep(Duration::from_millis(100));
        let sleep_pid: i32 = std::fs::read_to_string(&pid_file)
            .unwrap()
            .trim()
            .parse()
            .unwrap();

        runs.cancel("cancel");
        let ended = ended.recv_timeout(Duration::from_secs(10)).unwrap();
        assert!(
            ended.signal.is_some() || ended.exit_code != Some(0),
            "{ended:?}"
        );
        thread::sleep(Duration::from_millis(200));
        // SAFETY: signal 0 only asks whether the process exists.
        let alive = unsafe { libc::kill(sleep_pid, 0) } == 0;
        assert!(!alive, "sleep {sleep_pid} survived");
    }

    #[test]
    fn output_is_the_lossy_tail_of_the_log() {
        let dir = temp_dir("output");
        let runs = Runs::new(dir.join("logs"));
        let ended = start_piped(&runs, piped("bytes", r"printf 'abc\377def'", &dir, &[], ""));
        ended.recv_timeout(Duration::from_secs(10)).unwrap();

        assert_eq!(runs.output("bytes", 4).unwrap(), "\u{FFFD}def");
        // After a restart, from the log.
        let restarted = Runs::new(dir.join("logs"));
        assert_eq!(restarted.output("bytes", 4).unwrap(), "\u{FFFD}def");
        assert!(runs.output("unknown", 4).is_err());
    }

    #[test]
    fn cancel_all_stops_every_run() {
        let dir = temp_dir("cancel-all");
        let runs = Runs::new(dir.join("logs"));
        let first = start(&runs, spec("one", "sleep 100", &dir, &[]));
        let second = start(&runs, spec("two", "trap '' TERM; sleep 100", &dir, &[]));
        thread::sleep(Duration::from_millis(200));
        assert_eq!(runs.running_count(), 2);

        runs.cancel_all();
        first.recv_timeout(Duration::from_secs(10)).unwrap();
        second.recv_timeout(Duration::from_secs(10)).unwrap();
        assert_eq!(runs.running_count(), 0);
    }

    #[test]
    fn attaching_mid_run_gets_backlog_and_live_output() {
        let dir = temp_dir("attach");
        let runs = Runs::new(dir.join("logs"));
        let ended = start(
            &runs,
            spec(
                "attach",
                "for i in 1 2 3 4 5 6 7 8 9 10; do echo line$i; sleep 0.05; done",
                &dir,
                &[],
            ),
        );
        thread::sleep(Duration::from_millis(200));
        let (channel, seen) = collecting_channel();
        runs.attach("attach", channel).unwrap();
        ended.recv_timeout(Duration::from_secs(10)).unwrap();

        let text = String::from_utf8(seen.lock().unwrap().clone()).unwrap();
        let lines: Vec<&str> = text
            .lines()
            .map(str::trim)
            .filter(|l| !l.is_empty())
            .collect();
        let expected: Vec<String> = (1..=10).map(|i| format!("line{i}")).collect();
        assert_eq!(lines, expected);
    }

    #[test]
    fn attaching_after_a_restart_reads_the_log() {
        let dir = temp_dir("log");
        std::fs::create_dir_all(dir.join("logs")).unwrap();
        std::fs::write(dir.join("logs/old.log"), b"from before").unwrap();
        let runs = Runs::new(dir.join("logs"));
        let (channel, seen) = collecting_channel();
        runs.attach("old", channel).unwrap();
        assert_eq!(seen.lock().unwrap().as_slice(), b"from before");
    }

    #[test]
    fn prune_deletes_other_logs() {
        let dir = temp_dir("prune");
        let logs = dir.join("logs");
        std::fs::create_dir_all(&logs).unwrap();
        std::fs::write(logs.join("keep.log"), b"").unwrap();
        std::fs::write(logs.join("drop.log"), b"").unwrap();
        Runs::new(logs.clone()).prune(&["keep".into()]);
        assert!(logs.join("keep.log").exists());
        assert!(!logs.join("drop.log").exists());
    }
}
