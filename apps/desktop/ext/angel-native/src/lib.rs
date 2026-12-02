//! The app's Rust (`angel-native`): spawns the sidecar (`packages/server`,
//! compiled with `bun build --compile`), gives it the user's full `PATH`
//! and the app's data directory, and bridges its stdin/stdout to TSX as
//! JSONL lines. The sidecar ends with the app: its stdin closes, it is
//! killed when the `Sidecar` goes, and on Linux the kernel signals it when
//! the app's process dies.

mod shell_path;

use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{Arc, Mutex};

use nsh_core::prelude::*;
use tokio::sync::mpsc::{UnboundedReceiver, unbounded_channel};

/// What the app imports from `angel-native`.
#[native_module("angel-native")]
fn native(registry: &mut Registry) {
    registry.class::<Sidecar>();
}

/// The sidecar process: started with `start`, written to with `send`, read with `read`.
#[class]
pub struct Sidecar {
    child: Mutex<Option<Child>>,
    stdin: Option<Arc<Mutex<ChildStdin>>>,
    lines: Option<Arc<tokio::sync::Mutex<UnboundedReceiver<String>>>>,
    binary: String,
    data_dir: String,
}

/// The sidecar binary: `ANGEL_SERVER_BIN`, else `angel-server` beside the
/// app's executable (the packaged resource), else the workspace build
/// (`packages/server/dist/angel-server`) during development.
fn sidecar_binary() -> Result<PathBuf, String> {
    let name = if cfg!(windows) { "angel-server.exe" } else { "angel-server" };
    if let Some(path) = std::env::var_os("ANGEL_SERVER_BIN") {
        return Ok(PathBuf::from(path));
    }
    if let Some(dir) = std::env::current_exe().ok().and_then(|exe| exe.parent().map(PathBuf::from)) {
        let beside = dir.join(name);
        if beside.is_file() {
            return Ok(beside);
        }
    }
    let dev = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../../packages/server/dist").join(name);
    if dev.is_file() {
        return Ok(dev.canonicalize().unwrap_or(dev));
    }
    Err(format!(
        "no sidecar binary: set ANGEL_SERVER_BIN or run `bun run build` in packages/server (looked for {})",
        dev.display()
    ))
}

/// The app's data directory (`ANGEL_DATA_DIR` overrides it, for tests).
fn app_data_dir() -> Result<PathBuf, String> {
    if let Some(dir) = std::env::var_os("ANGEL_DATA_DIR") {
        return Ok(PathBuf::from(dir));
    }
    data_dir().ok_or_else(|| "this host keeps no data directory".to_owned())
}

#[class]
impl Sidecar {
    /// A sidecar not started yet.
    pub fn new() -> Self {
        Sidecar { child: Mutex::new(None), stdin: None, lines: None, binary: String::new(), data_dir: String::new() }
    }

    /// Starts the sidecar with `--data-dir <the app's data directory>` and
    /// `args` after it, its `PATH` the login shell's. Its stderr is the app's.
    pub fn start(&mut self, args: Vec<String>) -> Result<(), String> {
        if self.child.lock().map_err(|_| "poisoned")?.is_some() {
            return Err("the sidecar is already running".to_owned());
        }
        let binary = sidecar_binary()?;
        let data_dir = app_data_dir()?;
        std::fs::create_dir_all(&data_dir).map_err(|e| format!("{}: {e}", data_dir.display()))?;

        let mut command = Command::new(&binary);
        command
            .arg("--data-dir")
            .arg(&data_dir)
            .args(&args)
            // Extra arguments for development and tests (`--scripted-runtime`).
            .args(std::env::var("ANGEL_SERVER_ARGS").unwrap_or_default().split_whitespace())
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit());
        if let Some(path) = shell_path::login_shell_path() {
            command.env("PATH", path);
        }
        #[cfg(target_os = "linux")]
        unsafe {
            use std::os::unix::process::CommandExt;
            // The kernel ends the sidecar when the app's process dies, however it dies.
            command.pre_exec(|| {
                libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGTERM);
                Ok(())
            });
        }
        let mut child = command.spawn().map_err(|e| format!("{}: {e}", binary.display()))?;
        let stdin = child.stdin.take().ok_or("no stdin")?;
        let stdout = child.stdout.take().ok_or("no stdout")?;
        let (tx, rx) = unbounded_channel::<String>();
        std::thread::Builder::new()
            .name("angel-sidecar-stdout".to_owned())
            .spawn(move || {
                for line in BufReader::new(stdout).lines() {
                    let Ok(line) = line else { break };
                    if line.is_empty() {
                        continue;
                    }
                    if tx.send(line).is_err() {
                        break;
                    }
                }
                // Dropping `tx` ends `read`: the sidecar closed its stdout.
            })
            .map_err(|e| e.to_string())?;

        *self.child.lock().map_err(|_| "poisoned")? = Some(child);
        self.stdin = Some(Arc::new(Mutex::new(stdin)));
        self.lines = Some(Arc::new(tokio::sync::Mutex::new(rx)));
        self.binary = binary.display().to_string();
        self.data_dir = data_dir.display().to_string();
        Ok(())
    }

    /// Writes `line` (one JSON message, without its newline) to the sidecar's stdin.
    pub fn send(&self, line: String) -> Result<(), String> {
        let stdin = self.stdin.as_ref().ok_or("the sidecar is not running")?;
        let mut stdin = stdin.lock().map_err(|_| "stdin lock poisoned")?;
        stdin.write_all(line.as_bytes()).map_err(|e| e.to_string())?;
        stdin.write_all(b"\n").map_err(|e| e.to_string())?;
        stdin.flush().map_err(|e| e.to_string())
    }

    /// The next lines the sidecar wrote: waits for one, then takes every
    /// other line already there. Rejects once the sidecar closed its stdout.
    pub async fn read(this: Instance<Sidecar>) -> Result<Vec<String>, String> {
        let lines = this.with(|s| s.lines.clone()).ok_or("the sidecar is not running")?;
        let mut lines = lines.lock().await;
        let first = lines.recv().await.ok_or("the sidecar exited")?;
        let mut batch = vec![first];
        while let Ok(line) = lines.try_recv() {
            batch.push(line);
        }
        Ok(batch)
    }

    /// Ends the sidecar: closes its stdin (it disposes its sessions and
    /// exits), then kills it if it is still there.
    pub fn stop(&mut self) {
        self.stdin = None;
        let child = self.child.get_mut().ok().and_then(Option::take);
        if let Some(mut child) = child {
            for _ in 0..8 {
                if let Ok(Some(_)) = child.try_wait() {
                    return;
                }
                std::thread::sleep(std::time::Duration::from_millis(20));
            }
            let _ = child.kill();
            let _ = child.wait();
        }
    }

    /// Whether the sidecar was started and has not exited.
    #[getter]
    pub fn running(&self) -> bool {
        match self.child.lock().ok().as_deref_mut() {
            Some(Some(child)) => matches!(child.try_wait(), Ok(None)),
            _ => false,
        }
    }

    /// The binary that was started.
    #[getter]
    pub fn binary(&self) -> String {
        self.binary.clone()
    }

    /// The data directory the sidecar was given.
    #[getter]
    pub fn data_dir(&self) -> String {
        self.data_dir.clone()
    }
}

impl Drop for Sidecar {
    fn drop(&mut self) {
        self.stdin = None;
        if let Some(mut child) = self.child.get_mut().ok().and_then(Option::take) {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}
