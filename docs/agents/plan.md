# AI agent support (Orca-style)

Auxin already runs `claude` / `codex` in a built-in PTY terminal and has
"ask agent about this" on right-click menus. This plan adds what Orca has on
top: many sessions, a chat view, status, alerts, change review and usage.

## Decisions

- Sessions live in a new right-panel layer: **Agents**.
- **No git worktrees** — a vault is not a code repo.
- Never edit the user's global agent config (`~/.claude/settings.json`,
  `~/.codex/config.toml`); pass everything as launch flags.

## Phases (build order: 1 → 2 → 6 → 3 → 4 → 5)

### 1. Multiple sessions
- Rust `terminal.rs`: one session → map of sessions keyed by id; every command
  takes `id`; output channel per session; an exit event when the process ends.
- The Terminal layer stays as the `shell` session. Agent sessions run their
  command directly (`$SHELL -lic '<command>'`), so a session *is* the agent.
- Agents layer: session list + "new" menu of agent presets; one xterm per
  session, hidden (never unmounted) when not selected.
- "Ask agent about this" opens a new session — the stop-the-running-program
  dialog (`AgentStopConfirm`) goes away.

### 2. Chat UI
- `claude -p --input-format stream-json --output-format stream-json --verbose
  --include-partial-messages`, plain pipes (no PTY), JSON lines → frontend.
- Same agent in either view: fixed `--session-id <uuid>`; switching view
  ends one process and restarts the other with `--resume <id>`. One view runs
  at a time.
- Tool permission prompts: `--permission-prompt-tool stdio` plus an
  `initialize` control request sent first (verified 2026-12-04;
  `--permission-prompts host` alone auto-denies) → `can_use_tool` requests →
  allow/deny cards answered with `control_response`.
  Risk: this is the SDK's internal control protocol; fallback is
  `--permission-mode acceptEdits` + "open in terminal".
- Done (v1): markdown replies via `ChatMarkdown` (lezer tree → React; no code
  highlighting or math), no `@` note mentions, no
  "always allow" from permission suggestions, no virtualized list.
- Done (v2): edit diffs (`lineDiff.ts`), tool-run groups, follow-only-at-
  bottom scroll, auto-grow composer with ↑/↓ history and a send queue,
  permission previews + y/a/n keys + "always this session" (suggestions
  re-scoped to `session` — never written to vault settings), turn summary
  from the `result` line. No live task list: this Claude Code version has no
  TodoWrite/Task* tool to read from.
- `src/agentChat/`: `ChatView` (virtualized), `ChatComposer` (image paste via
  `terminalImagePaste`, `@` note mentions), `chatStream.ts` parser. Markdown
  via the editor's read-only mode.
- Chat mode gets status for free (streaming / permission request / result).
- Codex later via `codex exec --json` / `codex exec resume <id>`.
- Check: `chatStream.check.ts` over saved real stream lines.

### 3. Terminal status hooks
- Rust: `std::net::TcpListener` on 127.0.0.1 with a random token; sessions get
  `AUXIN_SESSION_ID`, `AUXIN_HOOK_PORT`, `AUXIN_HOOK_TOKEN` in their env.
- Claude: launched with `--settings <auxin-hooks.json>`:
  `UserPromptSubmit` → working, `Notification` → needs input, `Stop` → done.
- Codex: `-c notify=[...]` → done only.
- Hook command no-ops outside Auxin (`[ -n "$AUXIN_SESSION_ID" ] && curl …`).
- Other CLIs: foreground-process check + recent-output heuristic.
- Check: Rust unit test for request parsing / bad token.

### 4. Alerts
- Status dots on session rows; macOS notification (needs input / done) when
  the window is unfocused (`tauri-plugin-notification`); dock badge count of
  sessions needing input; clicking a notification focuses that session.

### 5. Change review
- Vault watcher changes during a session's "working" window are credited to
  it; per-session "changed files" list that opens the note.

### 6. Usage in the footer
- e.g. `[claude 5h 42% · 7d 18%] [codex 5h 30%]`, warning color above 80%,
  click → popover with reset times and today's tokens.
- Claude limits: `rate_limit_event` (`rate_limit_info.unifiedWindows`) in the
  stream-json output — free in chat sessions; terminal-only use shows the last
  known value and its age.
- Claude tokens: `usage` on assistant messages in
  `~/.claude/projects/*/*.jsonl`.
- Codex limits: `rate_limits` on `token_count` events in
  `~/.codex/sessions/**.jsonl` (can be `null`).
- All undocumented formats: parse defensively, show "unavailable", never 0%.
- Check: `usageParse.check.ts` over saved real lines.
- Done (v1): `UsageFooter` in the status bar, hover tooltip with reset times
  and age (no popover, no today's tokens yet); Claude updates only from chat
  sessions; Codex polled every 60s + on window focus.

## Skipped
- Git worktrees, an Auxin CLI/MCP for agents.

## Done since
- Claude sessions survive reloads/restarts: the list is persisted
  (`auxin.agentSessions`), each restored session stops its old run and
  `--resume`s in a new one; non-Claude sessions are dropped.
