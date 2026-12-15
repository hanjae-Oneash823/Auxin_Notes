use base64::{engine::general_purpose, Engine as _};
use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};
use serde::Serialize;
use std::io::{Read, Write};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use tauri::ipc::Channel;
use tauri::State;

/// One live process on its own pty. The Terminal layer's shell is the session
/// `shell`; each agent session in the Agents layer is another. Reopening a
/// panel reuses the session rather than spawning a second process, so `cd`'d
/// directories and running REPLs survive the panel being hidden and shown.
struct PtySession {
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    child: Box<dyn Child + Send + Sync>,
    /// Which channel the reader thread streams to — see `SharedChannel`.
    channel: SharedChannel,
}

/// What a session's channel carries: output bytes (base64), then one `exit`
/// when the process has ended and the pty closed.
#[derive(Clone, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum TerminalEvent {
    Data(String),
    Exit,
}

/// The reader thread outlives any single `terminal_spawn` call, but which
/// channel it should stream to can change — a fresh frontend mount (a real
/// panel reopen, or React StrictMode's dev-mode double-mount) hands in a
/// new `Channel` each time. Routing through this shared slot, re-pointed on
/// every call, means output always reaches whichever channel is currently
/// listening instead of the one that happened to be live when the reader
/// thread was spawned.
type SharedChannel = Arc<Mutex<Option<Channel<TerminalEvent>>>>;

#[derive(Default)]
pub struct TerminalState {
    sessions: Mutex<HashMap<String, PtySession>>,
}

/// A GUI-launched process (this app included, in a packaged build opened
/// from Finder rather than a terminal) often inherits a minimal environment
/// with no locale set at all — confirmed true even for this dev session's
/// own shell. A missing/non-UTF-8 `LANG` doesn't corrupt what this app sends
/// to the pty (`terminal_write` writes exactly the UTF-8 bytes it's given),
/// but it does break the *spawned shell's own* line editor for any
/// multi-byte input: Korean (and other CJK) characters redraw wrong,
/// backspace removes partial bytes instead of a whole character, and cursor
/// math goes off — which reads as "typing doesn't work" even though the
/// input itself was composed and transmitted correctly. Only patched when
/// missing/non-UTF-8, so a shell that already sets its own locale (via
/// .zshrc, a real Terminal.app profile, etc.) is left alone.
fn ensure_utf8_locale(cmd: &mut CommandBuilder) {
    let has_utf8_locale = std::env::var("LANG")
        .or_else(|_| std::env::var("LC_ALL"))
        .map(|value| {
            let upper = value.to_uppercase();
            upper.contains("UTF-8") || upper.contains("UTF8")
        })
        .unwrap_or(false);
    if !has_utf8_locale {
        cmd.env("LANG", "en_US.UTF-8");
    }
}

pub(crate) fn default_shell() -> String {
    #[cfg(windows)]
    {
        std::env::var("COMSPEC").unwrap_or_else(|_| "powershell.exe".to_string())
    }
    #[cfg(not(windows))]
    {
        std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".to_string())
    }
}

/// The login shell, or — when `command` is given — the login shell running
/// just that command (`-lic`, so PATH and aliases from the user's rc files
/// apply, the same as typing it). Such a session ends when the command does.
fn shell_command(command: Option<&str>) -> CommandBuilder {
    let mut cmd = CommandBuilder::new(default_shell());
    if let Some(command) = command {
        #[cfg(windows)]
        cmd.args(["/C", command]);
        #[cfg(not(windows))]
        cmd.args(["-lic", command]);
    }
    cmd
}

fn size(cols: u16, rows: u16) -> PtySize {
    PtySize { rows, cols, pixel_width: 0, pixel_height: 0 }
}

/// Starts session `id` on first call; a later call for the same id just
/// re-points its output channel (and resizes) rather than spawning again —
/// the panel being reopened, or remounted, shouldn't spawn a second process.
#[tauri::command]
pub fn terminal_spawn(
    state: State<TerminalState>,
    id: String,
    channel: Channel<TerminalEvent>,
    cwd: Option<String>,
    command: Option<String>,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    let mut sessions = state.sessions.lock().map_err(|e| e.to_string())?;
    if let Some(session) = sessions.get(&id) {
        *session.channel.lock().map_err(|e| e.to_string())? = Some(channel);
        return session.master.resize(size(cols, rows)).map_err(|e| e.to_string());
    }

    let pair = native_pty_system().openpty(size(cols, rows)).map_err(|e| e.to_string())?;
    let mut cmd = shell_command(command.as_deref());
    ensure_utf8_locale(&mut cmd);
    if let Some(dir) = cwd {
        cmd.cwd(dir);
    }

    let child = pair.slave.spawn_command(cmd).map_err(|e| e.to_string())?;
    // The slave end is only needed to spawn the child; dropping it here (by
    // not storing it) closes our copy, same as a real terminal emulator.
    drop(pair.slave);

    let writer = pair.master.take_writer().map_err(|e| e.to_string())?;
    let mut reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;

    let shared_channel: SharedChannel = Arc::new(Mutex::new(Some(channel)));
    let thread_channel = shared_channel.clone();
    std::thread::spawn(move || {
        let send = |event: TerminalEvent| {
            let current = thread_channel.lock().ok().and_then(|guard| guard.clone());
            if let Some(ch) = current {
                let _ = ch.send(event);
            }
        };
        let mut buf = [0u8; 4096];
        loop {
            match reader.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => send(TerminalEvent::Data(general_purpose::STANDARD.encode(&buf[..n]))),
            }
        }
        send(TerminalEvent::Exit);
    });

    sessions.insert(id, PtySession { master: pair.master, writer, child, channel: shared_channel });
    Ok(())
}

#[tauri::command]
pub fn terminal_write(state: State<TerminalState>, id: String, data: String) -> Result<(), String> {
    let mut sessions = state.sessions.lock().map_err(|e| e.to_string())?;
    let session = sessions.get_mut(&id).ok_or("terminal not running")?;
    session.writer.write_all(data.as_bytes()).map_err(|e| e.to_string())
}

/// What the terminal is doing right now, for the preset launchers.
#[derive(Serialize)]
#[serde(rename_all = "lowercase")]
pub enum TerminalStatus {
    /// No shell has been started yet.
    None,
    /// The shell itself owns the terminal — sitting at its prompt.
    Idle,
    /// A program (claude, vim, a build...) is in the foreground.
    Busy,
}

/// Busy means the terminal's foreground process group is not the shell's own
/// — the shell is a session leader, so its process group id is its pid.
/// Where the foreground group can't be read (Windows), reports idle.
#[tauri::command]
pub fn terminal_status(state: State<TerminalState>, id: String) -> Result<TerminalStatus, String> {
    let sessions = state.sessions.lock().map_err(|e| e.to_string())?;
    let Some(session) = sessions.get(&id) else {
        return Ok(TerminalStatus::None);
    };
    let is_busy = match (session.child.process_id(), session.master.process_group_leader()) {
        (Some(shell), Some(foreground)) => foreground as u32 != shell,
        _ => false,
    };
    Ok(if is_busy { TerminalStatus::Busy } else { TerminalStatus::Idle })
}

/// Signals the terminal's foreground program (its whole process group, so a
/// `claude` and its children go together) — SIGTERM, or SIGKILL when `force`.
/// The shell itself is never signalled: nothing happens if it's at its prompt.
#[tauri::command]
pub fn terminal_stop(state: State<TerminalState>, id: String, force: bool) -> Result<(), String> {
    #[cfg(unix)]
    {
        let sessions = state.sessions.lock().map_err(|e| e.to_string())?;
        let session = sessions.get(&id).ok_or("terminal not running")?;
        let (Some(shell), Some(foreground)) = (session.child.process_id(), session.master.process_group_leader())
        else {
            return Ok(());
        };
        if foreground as u32 == shell {
            return Ok(());
        }
        let signal = if force { libc::SIGKILL } else { libc::SIGTERM };
        if unsafe { libc::killpg(foreground as libc::pid_t, signal) } != 0 {
            return Err(std::io::Error::last_os_error().to_string());
        }
        Ok(())
    }
    #[cfg(not(unix))]
    {
        let _ = (state, id, force);
        Err("stopping the terminal process is not supported on this platform".to_string())
    }
}

#[tauri::command]
pub fn terminal_resize(state: State<TerminalState>, id: String, cols: u16, rows: u16) -> Result<(), String> {
    let sessions = state.sessions.lock().map_err(|e| e.to_string())?;
    let session = sessions.get(&id).ok_or("terminal not running")?;
    session.master.resize(size(cols, rows)).map_err(|e| e.to_string())
}

/// Ends session `id` (an agent session closed from the Agents layer) and
/// forgets it. Unknown ids are fine — closing twice is not an error.
#[tauri::command]
pub fn terminal_close(state: State<TerminalState>, id: String) -> Result<(), String> {
    let mut sessions = state.sessions.lock().map_err(|e| e.to_string())?;
    if let Some(mut session) = sessions.remove(&id) {
        let _ = session.child.kill();
    }
    Ok(())
}

/// Best-effort shutdown of every session, called on app exit — a process left
/// running after the window closes would linger as an orphan.
pub fn terminal_kill_all(state: State<TerminalState>) {
    if let Ok(mut sessions) = state.sessions.lock() {
        for (_, mut session) in sessions.drain() {
            let _ = session.child.kill();
        }
    }
}
