//! Chat-mode agent sessions: `claude -p` speaking JSON lines over plain pipes
//! (no pty). The frontend builds the command and owns the protocol; this
//! module only starts the process, forwards its output line by line, and
//! writes lines to its stdin.

use super::terminal::default_shell;
use serde::Serialize;
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::Mutex;
use tauri::ipc::Channel;
use tauri::State;

struct ChatProcess {
    child: Child,
    stdin: ChildStdin,
}

#[derive(Default)]
pub struct ChatState {
    processes: Mutex<HashMap<String, ChatProcess>>,
}

/// What a chat process's channel carries: each stdout line, each stderr line,
/// then one `exit` once stdout has closed.
#[derive(Clone, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ChatEvent {
    Line(String),
    Stderr(String),
    Exit,
}

/// Starts `command` (a full shell command line, run through the login shell
/// so PATH matches the terminal) as chat process `id`.
#[tauri::command]
pub fn chat_spawn(
    state: State<ChatState>,
    id: String,
    channel: Channel<ChatEvent>,
    cwd: Option<String>,
    command: String,
) -> Result<(), String> {
    let mut processes = state.processes.lock().map_err(|e| e.to_string())?;
    if processes.contains_key(&id) {
        return Err(format!("chat process {id} is already running"));
    }

    let mut cmd = Command::new(default_shell());
    // `exec` replaces the shell, so killing the child kills the agent itself.
    cmd.args(["-lic", &format!("exec {command}")])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if let Some(dir) = cwd {
        cmd.current_dir(dir);
    }
    let mut child = cmd.spawn().map_err(|e| e.to_string())?;
    let stdin = child.stdin.take().ok_or("no stdin")?;
    let stdout = child.stdout.take().ok_or("no stdout")?;
    let stderr = child.stderr.take().ok_or("no stderr")?;

    let err_channel = channel.clone();
    std::thread::spawn(move || {
        for line in BufReader::new(stderr).lines().map_while(Result::ok) {
            let _ = err_channel.send(ChatEvent::Stderr(line));
        }
    });
    std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            let _ = channel.send(ChatEvent::Line(line));
        }
        let _ = channel.send(ChatEvent::Exit);
    });

    processes.insert(id, ChatProcess { child, stdin });
    Ok(())
}

/// Writes one JSON line to chat process `id`.
#[tauri::command]
pub fn chat_send(state: State<ChatState>, id: String, line: String) -> Result<(), String> {
    if line.contains('\n') {
        return Err("a chat line must not contain a newline".to_string());
    }
    let mut processes = state.processes.lock().map_err(|e| e.to_string())?;
    let process = processes.get_mut(&id).ok_or("chat process not running")?;
    writeln!(process.stdin, "{line}").and_then(|_| process.stdin.flush()).map_err(|e| e.to_string())
}

/// Ends chat process `id`. Unknown ids are fine — closing twice is not an error.
#[tauri::command]
pub fn chat_close(state: State<ChatState>, id: String) -> Result<(), String> {
    let mut processes = state.processes.lock().map_err(|e| e.to_string())?;
    if let Some(mut process) = processes.remove(&id) {
        let _ = process.child.kill();
        let _ = process.child.wait();
    }
    Ok(())
}

/// Best-effort shutdown on app exit.
pub fn chat_kill_all(state: State<ChatState>) {
    if let Ok(mut processes) = state.processes.lock() {
        for (_, mut process) in processes.drain() {
            let _ = process.child.kill();
        }
    }
}

fn is_session_uuid(value: &str) -> bool {
    value.len() == 36 && value.chars().all(|c| c.is_ascii_hexdigit() || c == '-')
}

/// Claude Code keeps each conversation at `~/.claude/projects/<cwd slug>/<uuid>.jsonl`.
/// The slug rule isn't documented, so this searches every project folder.
fn find_transcript(session_uuid: &str) -> Option<PathBuf> {
    let projects = PathBuf::from(std::env::var("HOME").ok()?).join(".claude/projects");
    std::fs::read_dir(projects)
        .ok()?
        .filter_map(Result::ok)
        .map(|entry| entry.path().join(format!("{session_uuid}.jsonl")))
        .find(|path| path.is_file())
}

/// The saved conversation for `session_uuid`, or `None` when Claude Code has
/// not written one yet (nothing was sent) — then it can't be `--resume`d.
#[tauri::command]
pub fn claude_transcript_read(session_uuid: String) -> Result<Option<String>, String> {
    if !is_session_uuid(&session_uuid) {
        return Err("not a session id".to_string());
    }
    match find_transcript(&session_uuid) {
        Some(path) => std::fs::read_to_string(path).map(Some).map_err(|e| e.to_string()),
        None => Ok(None),
    }
}

/// How many of the newest Codex session files to search: a fresh session's
/// first `token_count` events often carry `rate_limits: null`.
const CODEX_FILES_TO_SEARCH: usize = 5;

/// Entries of `dir` sorted newest-name-first (Codex names everything by date).
fn sorted_desc(dir: &std::path::Path) -> Vec<PathBuf> {
    let mut paths: Vec<PathBuf> = std::fs::read_dir(dir)
        .map(|entries| entries.filter_map(Result::ok).map(|entry| entry.path()).collect())
        .unwrap_or_default();
    paths.sort_unstable_by(|a, b| b.cmp(a));
    paths
}

/// Newest session files under `~/.codex/sessions/YYYY/MM/DD/*.jsonl`.
fn newest_codex_sessions(limit: usize) -> Vec<PathBuf> {
    let Ok(home) = std::env::var("HOME") else { return Vec::new() };
    let root = PathBuf::from(home).join(".codex/sessions");
    sorted_desc(&root)
        .iter()
        .flat_map(|year| sorted_desc(year))
        .flat_map(|month| sorted_desc(&month))
        .flat_map(|day| sorted_desc(&day))
        .filter(|path| path.extension().is_some_and(|ext| ext == "jsonl"))
        .take(limit)
        .collect()
}

/// Codex's last reported rate limits: the newest session line with a non-null
/// `rate_limits`, unparsed (the frontend owns the format), plus the file's
/// modified time in epoch ms. `None` when Codex never reported any.
// ponytail: rereads up to 5 whole session files per poll; tail-read if they get huge.
#[tauri::command]
pub fn codex_rate_limits_read() -> Option<(String, u64)> {
    newest_codex_sessions(CODEX_FILES_TO_SEARCH).into_iter().find_map(|path| {
        let text = std::fs::read_to_string(&path).ok()?;
        let line = text.lines().rev().find(|line| line.contains("\"rate_limits\":{"))?.to_string();
        let modified = std::fs::metadata(&path).and_then(|meta| meta.modified()).ok()?;
        let millis = modified.duration_since(std::time::UNIX_EPOCH).ok()?.as_millis() as u64;
        Some((line, millis))
    })
}

/// `agy usage` output (tab-separated quota lines), unparsed: the frontend owns
/// the format. Run through the login shell so PATH matches the terminal, like
/// `chat_spawn`. `None` when agy is missing, signed out or fails.
#[tauri::command]
pub async fn agy_usage_read() -> Option<String> {
    tauri::async_runtime::spawn_blocking(|| {
        let output = Command::new(default_shell())
            .args(["-lic", "agy usage"])
            .stdin(Stdio::null())
            .output()
            .ok()?;
        output.status.success().then(|| String::from_utf8_lossy(&output.stdout).into_owned())
    })
    .await
    .ok()
    .flatten()
}

#[cfg(test)]
mod tests {
    use super::is_session_uuid;

    #[test]
    fn accepts_only_uuid_shaped_ids() {
        assert!(is_session_uuid("9c7a3ec0-14d3-46a4-93f1-6dca8e9e144c"));
        assert!(!is_session_uuid("../../../../etc/passwd-aaaaaaaaaaaaaaaaaa"));
        assert!(!is_session_uuid("9c7a3ec0"));
    }
}
