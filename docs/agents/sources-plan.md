# Agent sources plan: internet, vault, database

Written 2026-12-12. Supersedes Phase 5 ("auxin-rag-mcp" sidecar) of `docs/rag/plan.md`.

## Goal

The chat agent answers from up to three sources and **chooses which ones per question**:

| Question | Sources |
|---|---|
| "hi" | none |
| complex research question | internet + vault |
| "how much time did I spend on climbing this month?" | vault + database |

Each source has its own card in the chat, so which ones were used is visible without a separate "sources" label.

## Core idea: choosing a source = choosing a tool

No router step that runs before the agent. The agent gets one tool per source and picks, which is what it already does well.
A separate classifier would need an extra model call (no direct API: chat runs on the user's subscription via `claude -p`) and adds latency.

| Source | Tool(s) | Card |
|---|---|---|
| Internet | built-in `WebSearch` / `WebFetch` (Codex: its own web search) | **Web card**: queries + opened pages as domain link chips |
| Vault | `vault_search(query, k?)` | **SearchTrace** (existing), fed by the tool result |
| Database | `db_schema(db?)`, `db_query(db, sql)`, later `db_write(db, sql)` | **Data card**: db name, collapsed SQL, result as a formatted table |

## Architecture: an MCP server inside the app

Not a sidecar process. Auxin serves MCP (streamable HTTP) on `127.0.0.1:<random port>` with a random bearer token per app launch.
Each agent launch gets it via flags — never written to `~/.claude` or `~/.codex`:

- Claude: `--mcp-config '<json: {"mcpServers":{"auxin":{"type":"http","url":…,"headers":{"Authorization":"Bearer …"}}}}>'`
  and `--allowedTools mcp__auxin__vault_search,mcp__auxin__db_schema,mcp__auxin__db_query` (no prompts for reads).
- Codex: `-c mcp_servers.auxin.url=…` (+ header), set when spawning `codex app-server`.

Why in-app:
- The embedding model and vector cache are already loaded (`rag_search.rs`); a sidecar would load a second copy, cold.
- DB access uses the app's own connections: no lock fights with the open WAL connections, and after a write the app can refresh its in-memory stores.
- The app sees each call live, so the vector map can light up the agent's searches too.
- Cost: one Rust HTTP dependency (pick the smallest that does streamable HTTP; check `rmcp` first).

## Card designs (decided 2026-12-12)

Mockups: https://claude.ai/artifact/PwyZfRFhPJ51CWUPeYwPMk — boards "All three sources side by side" (Trio) and
"Database result views by result shape" (Views) are the reference. Colors: web = `--accent-link` (cyan),
vault = existing kind colors, database = `--accent-lab` (violet). All three share the notes box's frame
(`SearchTrace`: 1.5px border, packet background, mono caption, shimmer while working).

- **Web card = Radar + Trail.** Header: a 34px dial with a turning sweep while working; each found page lands as a dot
  (cyan; green once read). Caption beside it rolls through `Searching "query"` → `Reading domain` → receipt
  `2 searches · 4 pages · read 2 · 3.6 s`, with `N found` / `hide steps` under it. Below: a step log — each query
  (shimmer while active), its result pages indented (`domain — title`), each page read with a 2px progress bar,
  then `Done · 3.6 s`. The log folds via the header once settled. Built from `WebSearch` / `WebFetch` tool items.
- **Vault card = existing `SearchTrace`**, unchanged, fed by both pre-search and `vault_search` calls.
- **Database card = query plan + result view.**
  - Log: one row per `EXPLAIN QUERY PLAN` step, in plain words with the raw line beside it, e.g.
    `Scan work sessions · SCAN s`, `Look up each project · SEARCH p USING INTEGER PRIMARY KEY (rowid=?)`.
    `db_query` returns the plan with the rows (run `EXPLAIN QUERY PLAN <sql>` first, same connection).
  - Caption: `Writing query` → `Running on planner.sqlite` → `Reading rows` → `planner.sqlite · 4 rows · 18 ms`, plus a view tag.
  - Result view picked from the result's shape (a pure, checked function); `db_query` takes an optional `view` override:

    | Shape | View |
    |---|---|
    | 1 row × 1 value | big number, counts up |
    | text column + number column, ≤ 12 rows | horizontal bars, grow + count up |
    | date column + numbers, ordered | columns over time (line if many points) |
    | 1 row, many columns | record card (key / value) |
    | otherwise | table (`MarkdownTable` styling) |
    | 0 rows | "No matching rows" line, no buttons |
  - `Table` and `SQL` toggle buttons under every view except empty.

## Pre-search: kept, made light

Pre-search stays as a cheap precaution; the agent's `vault_search` does the deep work when needed.

| | Today | Light |
|---|---|---|
| hits | k = 8 | k = 3 |
| excerpt | full chunk | trimmed (~400 chars) |
| skip when | toggle off | toggle off, or no hit clears the similarity/standout bar |
| framing | "use these" | "possibly relevant; call `vault_search` for more" |

Embedding the query is local and cheap; the cost being cut is prompt tokens per turn.
Pre-search still shows its SearchTrace and lights the map, as today.

## Database tools

- `db_schema(db?)`: tables + columns (from `sqlite_master` / `pragma table_info`). Agents call it before writing SQL.
- `db_query(db, sql)`: `db ∈ {index, planner, health, usage}`; read-only connection (`mode=ro`), single statement,
  must be a `SELECT`/`WITH`, row cap (e.g. 200) with a `truncated` flag. Returns columns + rows.
- `db_write(db, sql)` (later phase, user decided agents will write):
  - **not** in `--allowedTools`, so Claude's existing permission prompt (already rendered in the chat) asks first. The prompt shows the SQL.
  - runs in a transaction on the app's connection; returns rows changed.
  - after commit the app emits `db-changed { db }` and the affected stores reload.
  - open question: a dry-run preview ("will change N rows") inside the approval card.
- Remove the `sqlite3 -readonly` instruction in `src/agents/chatInstructions.ts` once `db_query` ships.

## Agent instructions

Appended per launch (`chatInstructions.ts`), short:
- greetings / chit-chat / general knowledge → no tools;
- the user's own notes, ideas, projects → `vault_search`;
- tracked numbers (time, habits, sleep, tasks, sessions) → `db_schema` then `db_query`;
- current events, docs, anything outside the vault → web;
- combine when the question spans them.

## Vector map

Every `vault_search` hit list (pre-search or agent call) goes to `useRagMapStore.showTrace`, so the map shows what the agent looked at.

## Phases

1. **In-app MCP server + `vault_search`.** Server, token, launch flags for Claude and Codex, SearchTrace rendered from tool calls,
   map highlight. Lighten pre-search. Proves the pattern.
2. **`db_schema` / `db_query` + Data card.** Read-only. Drop the `sqlite3` instruction.
3. **Web card** for `WebSearch` / `WebFetch` (and Codex web search items).
4. **Instruction tuning** against a small set of sample questions (greeting, research, hobby-time, mixed).
5. **`db_write`** with approval, transaction, `db-changed` reload.

## Risks

- Agent skips `vault_search` when it should → light pre-search covers the obvious cases; instructions name when to search.
- One extra model round trip (~1–3 s) when the agent does search.
- Port/token: localhost only, token per launch; a stale session after an app restart gets a new token on its next run.
- Writes: bad SQL can corrupt planner data → approval prompt + transaction; consider a file copy of the db before the first write in a session.

## Status

- **Phase 1 built (2026-12-12):**
  - `src-tauri/src/commands/agent_mcp.rs`: `rmcp` 3.13 (streamable HTTP server) on `hyper-util`, `127.0.0.1:0`, bearer token per launch (checked in constant time). `agent_mcp_endpoint(vaultRoot)` returns `{url, token}` and sets the vault the tools read (`null` = vault search off; ChatView updates it when the toggle changes).
    Tool `vault_search(query, k?)` → `rag_search::run_search` (shared with the command); result is the `RetrievalTrace` JSON plus `elapsedMs`; each call emits `agent-vault-search` → vector map.
  - `src/agents/agentMcp.ts` (+ check): flags added at spawn only (the token is never saved in `runCommand`). Claude: `--mcp-config` + `--allowedTools mcp__auxin__vault_search`. Codex: `-c mcp_servers.auxin.url` + `-c mcp_servers.auxin.http_headers`.
  - Tested against a stub server (`cargo test --lib agent_mcp::tests::serve_stub -- --ignored`): Claude 2.1.346 called the tool with no prompt and cited `[[stub.md]]`; Codex 0.175 called it with no approval (the tool is marked `readOnlyHint`).
  - Chat: `vault_search` rows render as `SearchTrace` (`ToolSearchTrace`; an error result falls back to the plain tool row) and never join a tool group. Codex `mcpToolCall` items are named `mcp__<server>__<tool>` and carry their text result.
  - Pre-search lighter (`ragContext.lightTrace`): top 3, excerpts trimmed to 400 chars, nothing sent unless a meaning match cleared Rust's bar; the block now says "call vault_search for more".
- **Phase 2 built (2026-12-12):** Added read-only `db_schema` and `db_query` MCP tools with a single-statement guard, 200-row cap and SQLite query plan. Database query cards show the plan, shape-selected result, table and SQL; the vault search toggle no longer disables database access. Added view-selection and Rust guard/cap checks. App testing remains to be done.
- **Phase 3 built (2026-12-12):** Consecutive Claude web calls and Codex web-search actions group into a Radar + Trail card. Search results supply page links when present; opened pages, errors and live progress are shown from tool events. Added pure parsing/grouping checks. App testing remains to be done.
  - Follow-up: confirmed live Codex emits `webSearch` events and added its structured result links. The chat channel now uses the latest Codex handler after development reloads; retry in a new or reopened chat to verify the card.
- **Phase 4 built (2026-12-12):** Added short source-selection instructions for both agents. A live Codex test without pre-search used: greeting — no tools; current exercise/sleep research — web search; climbing time — `db_schema` and `db_query`; notes about climbing injuries plus current prevention guidance — `vault_search` and web search. These are sample runs, not guarantees; Claude was not exercised in this test.
  - Design follow-up: compared the recovered Trio and Views board HTML and timings with the cards. Added the radar sweep, staged query plan/result reveal and staggered motion; chart selection now handles column order and avoids treating negative values as positive. Database plan animation replays the returned plan after SQLite finishes; web read progress is indeterminate because the agent protocol does not provide byte progress. Visual testing in the app is still needed.
- **Rework (2026-12-12, Claude), after the Codex build of phases 2–4:**
  - Kept: Rust `db_schema` / `db_query` (read-only connection, single-statement guard, cap, plan), `databaseView.ts`, `webTrace.ts` parsing, instructions.
  - Rewritten: `WebCard.tsx`, `DatabaseCard.tsx`, new `DatabaseViews.tsx` (one component per result view) and `SourceCardParts.tsx` (shared frame, step dot, `useReveal` stagger, `CountUp`).
    The plan replay and page reveal use `useReveal` (a timeout per step) instead of a 50 ms polling interval. The web trail lists 4 pages per query, then "+N more", in place of the domain grouping.
    `db_schema` now shows as a one-line card (`Read schema · planner.sqlite · 12 tables`) instead of a bare tool row.
    Captions, receipts, result parsing and view overrides are pure and checked (`webCaption`/`webReceipt`, `parseDatabaseResult`/`resolveView`/`databaseReceipt`/`schemaSummary`).
  - Full agent view (Agent tab): source cards are back inline under the question they answered (the separate "search activity" column showed them newest-first, detached from their turn).
    Sessions moved to a left rail; the chat and composer share the editor's reading column. The `.main-agent-pane` grid CSS is gone.
