//! One-time "connect agy" (Settings). agy reads MCP servers only from its global
//! ~/.gemini/config/mcp_config.json and expands no env vars there, but its stdio
//! servers inherit agy's environment. So a stdio bridge (agy_mcp_bridge.sh) is
//! registered once, with the user's consent, and each agy chat is started with
//! AUXIN_MCP_URL/AUXIN_MCP_TOKEN (src/agents/agentMcp.ts): the per-launch token
//! is never written anywhere. The one exception to "nothing goes in the CLIs' config".

use super::terminal::default_shell;
use std::process::Command;
use tauri::{AppHandle, Manager};

const SERVER: &str = "auxin";
const BRIDGE: &str = include_str!("agy_mcp_bridge.sh");

/// Whether agy's config has an enabled `auxin` server.
#[tauri::command]
pub fn agy_mcp_connected(app: AppHandle) -> bool {
    let Ok(home) = app.path().home_dir() else { return false };
    let Ok(text) = std::fs::read_to_string(home.join(".gemini/config/mcp_config.json")) else { return false };
    serde_json::from_str::<serde_json::Value>(&text)
        .ok()
        .and_then(|config| config.get("mcpServers")?.get(SERVER).cloned())
        .is_some_and(|server| server.get("disabled") != Some(&serde_json::Value::Bool(true)))
}

/// A tool result agy left out of its stream for length (src/agents/agyChat.ts `agySpilledStep`).
#[tauri::command]
pub fn agy_step_output(app: AppHandle, conversation_id: String, step: u32) -> Result<String, String> {
    // A UUID only, so the path can't leave agy's brain folder.
    if conversation_id.is_empty() || !conversation_id.chars().all(|c| c.is_ascii_hexdigit() || c == '-') {
        return Err("invalid conversation id".into());
    }
    let home = app.path().home_dir().map_err(|e| e.to_string())?;
    let path = home.join(format!(".gemini/antigravity-cli/brain/{conversation_id}/.system_generated/steps/{step}/output.txt"));
    std::fs::read_to_string(&path).map_err(|e| format!("{}: {e}", path.display()))
}

/// Registers the bridge with `agy mcp add` (which replaces an existing `auxin`).
#[tauri::command]
pub async fn agy_mcp_connect() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(|| {
        // Login shell for the user's PATH; the script goes in as $0, so it needs no quoting.
        let output = Command::new(default_shell())
            .args(["-lic", &format!("exec agy mcp add {SERVER} -- sh -c \"$0\""), BRIDGE])
            .output()
            .map_err(|e| format!("couldn't run agy: {e}"))?;
        if output.status.success() {
            return Ok(());
        }
        let stderr = String::from_utf8_lossy(&output.stderr);
        let message = stderr.lines().rev().find(|line| !line.trim().is_empty()).unwrap_or("agy mcp add failed");
        Err(message.trim().to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
