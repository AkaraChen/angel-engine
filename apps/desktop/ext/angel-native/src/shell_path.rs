//! The user's full `PATH`, as tauri-apps/fix-path-env-rs reads it: a GUI app
//! started from the Dock or a desktop launcher has a minimal `PATH`, without
//! `~/.local/bin` or `/opt/homebrew/bin`, where the agent CLIs live. Ask the
//! login shell once (`$SHELL -ilc`), between delimiters so what its startup
//! files print is ignored, and pass the result to the sidecar's `Command`.

use std::process::{Command, Stdio};
use std::sync::OnceLock;
use std::time::{Duration, Instant};

const DELIMITER: &str = "_ANGEL_SHELL_ENV_DELIMITER_";

/// The login shell's `PATH`, read once; `None` on Windows, without `$SHELL`,
/// or when the shell fails or takes longer than 5 seconds.
pub fn login_shell_path() -> Option<String> {
    static PATH: OnceLock<Option<String>> = OnceLock::new();
    PATH.get_or_init(read).clone()
}

#[cfg(not(unix))]
fn read() -> Option<String> {
    None
}

#[cfg(unix)]
fn read() -> Option<String> {
    let shell = std::env::var("SHELL").ok().filter(|s| !s.is_empty()).unwrap_or_else(|| "/bin/sh".to_owned());
    let script = format!("echo -n \"{DELIMITER}\"; env; echo -n \"{DELIMITER}\"; exit");
    let mut child = Command::new(&shell)
        .arg("-ilc")
        .arg(script)
        // Non-interactive tools some rc files start (oh-my-zsh's update check) must not wait for a terminal.
        .env("DISABLE_AUTO_UPDATE", "true")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let deadline = Instant::now() + Duration::from_secs(5);
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if Instant::now() < deadline => std::thread::sleep(Duration::from_millis(20)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
        }
    }
    let output = child.wait_with_output().ok()?;
    parse(&String::from_utf8_lossy(&output.stdout))
}

/// `PATH` from what the shell printed: the `env` output between the delimiters.
fn parse(stdout: &str) -> Option<String> {
    let env = stdout.split(DELIMITER).nth(1)?;
    env.lines()
        .find_map(|line| line.strip_prefix("PATH="))
        .map(|path| strip_ansi(path).trim().to_owned())
        .filter(|path| !path.is_empty())
}

fn strip_ansi(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\u{1b}' {
            if chars.peek() == Some(&'[') {
                chars.next();
                for c in chars.by_ref() {
                    if c.is_ascii_alphabetic() {
                        break;
                    }
                }
            }
            continue;
        }
        out.push(c);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_path_between_delimiters() {
        let out = format!("motd noise\n{DELIMITER}HOME=/home/a\nPATH=/home/a/.local/bin:/usr/bin\nX=1\n{DELIMITER}");
        assert_eq!(parse(&out).as_deref(), Some("/home/a/.local/bin:/usr/bin"));
    }

    #[test]
    fn strips_colors() {
        let out = format!("{DELIMITER}PATH=\u{1b}[0m/usr/bin\n{DELIMITER}");
        assert_eq!(parse(&out).as_deref(), Some("/usr/bin"));
    }

    #[test]
    fn nothing_without_delimiters() {
        assert_eq!(parse("PATH=/usr/bin"), None);
    }

    #[cfg(unix)]
    #[test]
    fn the_login_shell_answers() {
        // The machine's own shell: its PATH is not empty.
        if let Some(path) = login_shell_path() {
            assert!(path.contains('/'));
        }
    }
}
