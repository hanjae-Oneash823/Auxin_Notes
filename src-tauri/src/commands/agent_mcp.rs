//! Auxin's own MCP server for chat agents (docs/agents/sources-plan.md).
//! Streamable HTTP on 127.0.0.1 at a random port, guarded by a bearer token
//! made fresh per app launch. Agents get the URL and token as launch flags
//! (src/agents/agentMcp.ts); nothing is written to ~/.claude or ~/.codex.
//! In-app rather than a sidecar so the tools reuse the loaded embedding model
//! and vector cache, and the app sees each call live (the vector map lights up).

use super::rag_search::run_search;
use http_body_util::{combinators::BoxBody, BodyExt, Full};
use hyper::body::{Bytes, Incoming};
use hyper::{Request, Response, StatusCode};
use hyper_util::rt::TokioIo;
use rmcp::model::{
    CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock, JsonObject, ListToolsResult,
    PaginatedRequestParams, ServerCapabilities, ServerConfig, Tool, ToolAnnotations,
};
use rmcp::service::RequestContext;
use rmcp::transport::streamable_http_server::{session::local::LocalSessionManager, StreamableHttpServerConfig, StreamableHttpService};
use rmcp::{ErrorData, RoleServer, ServerHandler};
use serde::Serialize;
use sqlx::{Column, Connection, Executor, Row, TypeInfo, sqlite::{SqliteConnectOptions, SqliteConnection}};
use std::path::Path;
use std::time::Instant;
use std::convert::Infallible;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, State};

const VAULT_SEARCH: &str = "vault_search";
const DEFAULT_VAULT_HITS: u64 = 8;
const MAX_VAULT_HITS: u64 = 20;
/// Each vault_search result goes to the vector map (src/rag/ragMapStore.ts).
const VAULT_SEARCH_EVENT: &str = "agent-vault-search";

pub struct AgentMcpState {
    url: String,
    token: String,
    /// The vault `vault_search` reads; `None` while no vault is open or vault search is off.
    vault_root: Arc<Mutex<Option<String>>>,
    search_enabled: Arc<Mutex<bool>>,
}

#[derive(Serialize)]
pub struct McpEndpoint {
    url: String,
    token: String,
}

/// The server's URL and token, and records which vault its tools read
/// (`None` = vault search off). Called before each agent launch and on every toggle.
#[tauri::command]
pub fn agent_mcp_endpoint(state: State<AgentMcpState>, vault_root: Option<String>, search_enabled: bool) -> Result<McpEndpoint, String> {
    *state.vault_root.lock().map_err(|e| e.to_string())? = vault_root;
    *state.search_enabled.lock().map_err(|e| e.to_string())? = search_enabled;
    Ok(McpEndpoint { url: state.url.clone(), token: state.token.clone() })
}

/// Binds the port now (so the endpoint is known before any agent starts) and
/// serves in the background.
pub fn start(app: &AppHandle) -> Result<(), String> {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    // Two v4 UUIDs: 244 random bits.
    let token = format!("{}{}", uuid::Uuid::new_v4().simple(), uuid::Uuid::new_v4().simple());
    let vault_root = Arc::new(Mutex::new(None));
    let search_enabled = Arc::new(Mutex::new(false));
    app.manage(AgentMcpState { search_enabled: search_enabled.clone(), url: format!("http://127.0.0.1:{port}/mcp"), token: token.clone(), vault_root: vault_root.clone() });

    let tools = AuxinTools { app: app.clone(), vault_root, search_enabled };
    tauri::async_runtime::spawn(async move {
        if let Err(error) = serve(listener, token, tools).await {
            eprintln!("[agent_mcp] server stopped: {error}");
        }
    });
    Ok(())
}

async fn serve<H: ServerHandler + Clone + Send + Sync + 'static>(
    listener: std::net::TcpListener,
    token: String,
    handler: H,
) -> Result<(), String> {
    let listener = tokio::net::TcpListener::from_std(listener).map_err(|e| e.to_string())?;
    let service: StreamableHttpService<H, LocalSessionManager> =
        StreamableHttpService::new(move || Ok(handler.clone()), Default::default(), StreamableHttpServerConfig::default());
    let expected = Arc::new(format!("Bearer {token}"));
    loop {
        let (stream, _) = listener.accept().await.map_err(|e| e.to_string())?;
        let service = service.clone();
        let expected = expected.clone();
        tokio::spawn(async move {
            let handler = hyper::service::service_fn(move |request: Request<Incoming>| {
                let service = service.clone();
                let expected = expected.clone();
                async move {
                    let header = request.headers().get(hyper::header::AUTHORIZATION).and_then(|value| value.to_str().ok());
                    if !header.is_some_and(|value| same_secret(value, &expected)) {
                        return Ok::<_, Infallible>(unauthorized());
                    }
                    Ok(service.handle(request).await)
                }
            });
            if let Err(error) = hyper::server::conn::http1::Builder::new().serve_connection(TokioIo::new(stream), handler).await {
                eprintln!("[agent_mcp] connection error: {error}");
            }
        });
    }
}

fn unauthorized() -> Response<BoxBody<Bytes, Infallible>> {
    let mut response = Response::new(Full::new(Bytes::from_static(b"unauthorized")).boxed());
    *response.status_mut() = StatusCode::UNAUTHORIZED;
    response
}

/// Constant-time comparison, so the token can't be guessed byte by byte from timing.
fn same_secret(given: &str, expected: &str) -> bool {
    given.len() == expected.len() && given.bytes().zip(expected.bytes()).fold(0u8, |acc, (a, b)| acc | (a ^ b)) == 0
}

#[derive(Clone)]
struct AuxinTools {
    app: AppHandle,
    vault_root: Arc<Mutex<Option<String>>>,
    search_enabled: Arc<Mutex<bool>>,
}

fn schema(value: serde_json::Value) -> Arc<JsonObject> {
    Arc::new(value.as_object().cloned().unwrap_or_default())
}

fn tools() -> Vec<Tool> {
    let vault_search = Tool::new(
        VAULT_SEARCH,
        "Search the user's notes vault (markdown notes, PDFs, canvases) by meaning and exact words. \
         Returns JSON {query, hits[{sourcePath, locator, text, ...}]}, best first. \
         Cite a hit you use as [[sourcePath#locator]] ([[sourcePath]] when the locator is empty).",
        schema(serde_json::json!({
            "type": "object",
            "properties": {
                "query": { "type": "string", "description": "What to look for; a short phrase or question." },
                "k": { "type": "integer", "minimum": 1, "maximum": MAX_VAULT_HITS, "description": "How many hits (default 8)." }
            },
            "required": ["query"]
        })),
    )
    .with_annotations(ToolAnnotations::new().read_only(true));
    let db_schema = Tool::new("db_schema", "List tables and columns in an Auxin database, plus notes on time zones and how rows link: read them before querying. Omit db to list all databases.", schema(serde_json::json!({"type":"object","properties":{"db":{"type":"string","enum":["index","planner","health","usage"]}}}))).with_annotations(ToolAnnotations::new().read_only(true));
    let db_query = Tool::new("db_query", "Run one read-only SELECT or WITH query against an Auxin database. Optional view: number, bars, time or record. Leave view out for lists of rows: the card summarizes them.", schema(serde_json::json!({"type":"object","properties":{"db":{"type":"string","enum":["index","planner","health","usage"]},"sql":{"type":"string"},"view":{"type":"string","enum":["number","bars","time","record","list","table"]}},"required":["db","sql"]}))).with_annotations(ToolAnnotations::new().read_only(true));
    let analyze = Tool::new(
        "analyze",
        "Run statistics on one read-only SELECT or WITH query (same rules as db_query). Name columns by method: \
         distribution: value. trend, outliers, streaks: label (dates or order), value, ORDER BY label. \
         compare: \"group\", value (one row per observation). correlate: x, y (use LAG() for next-day effects). \
         forecast: label, value = amount done per day, plus options.remaining. \
         Daily YYYY-MM-DD labels: missing days count as 0 (options.fill false keeps the gaps). \
         Options: window (trend, default 7), remaining and runs (forecast), fill. Returns the numbers, n, a warning \
         when n is small, and `chart`: a ready chat chart spec (add a title).",
        schema(serde_json::json!({
            "type": "object",
            "properties": {
                "db": {"type": "string", "enum": DATABASES},
                "sql": {"type": "string"},
                "method": {"type": "string", "enum": crate::stats::METHODS},
                "options": {"type": "object"}
            },
            "required": ["db", "sql", "method"]
        })),
    )
    .with_annotations(ToolAnnotations::new().read_only(true));
    vec![vault_search, db_schema, db_query, analyze]
}

impl AuxinTools {
    async fn vault_search(&self, arguments: &JsonObject) -> Result<String, String> {
        if !*self.search_enabled.lock().map_err(|e| e.to_string())? { return Err("Vault search is off in Auxin.".into()); }
        let query = arguments.get("query").and_then(|value| value.as_str()).ok_or("`query` is required")?;
        let k = arguments.get("k").and_then(|value| value.as_u64()).unwrap_or(DEFAULT_VAULT_HITS).clamp(1, MAX_VAULT_HITS);
        let vault_root = self.vault_root.lock().map_err(|e| e.to_string())?.clone();
        let vault_root = vault_root.ok_or("Vault search is off in Auxin (or no vault is open).")?;
        let trace = run_search(&self.app, &vault_root, query, Some(k as usize)).await?;
        let _ = self.app.emit(VAULT_SEARCH_EVENT, &trace);
        serde_json::to_string(&trace).map_err(|e| e.to_string())
    }
}

const DATABASES: [&str; 4] = ["index", "planner", "health", "usage"];

/// How to read a database's rows, returned with its schema so every agent counts the same way.
/// Without it agents grouped UTC instants by UTC date and guessed how tasks link to projects.
fn schema_notes(db: &str) -> Option<&'static str> {
    (db == "planner").then_some(
        "Instants (created_at, actual_completed_at, session and pause times) are UTC ISO strings ending in Z. \
         For the user's days, group and filter on date(col, 'localtime') (or datetime(col, 'localtime')), never on the raw \
         string or substr: a raw '2026-12-01' bound is a UTC bound. planned_start_at is already local; due_at is a local date. \
         Tracked time: session_nodes.total_minutes per task in a session, dated by date(time_started, 'localtime'); \
         it is null while a task is running. Completions: nodes.actual_completed_at. \
         A task's project is nodes.project_id and its arc is nodes.arc_id (set directly, not inherited); \
         null means none. A project's arc is projects.arc_id.",
    )
}
const ROW_CAP: usize = 200;
/// analyze reads more rows than db_query shows: statistics want the whole sample.
const ANALYZE_ROW_CAP: usize = 5000;

type Rows = Vec<Vec<serde_json::Value>>;

// Strip comments and recognize quoted strings/identifiers before checking statement boundaries.
fn guarded_sql(sql: &str) -> Result<String, String> {
    let bytes = sql.as_bytes();
    let mut clean = String::new();
    let mut i = 0;
    let mut ended = false;
    while i < bytes.len() {
        let b = bytes[i];
        if b.is_ascii_whitespace() { clean.push(b as char); i += 1; continue; }
        if b == b'-' && bytes.get(i + 1) == Some(&b'-') {
            i += 2; while i < bytes.len() && bytes[i] != b'\n' { i += 1; } clean.push(' '); continue;
        }
        if b == b'/' && bytes.get(i + 1) == Some(&b'*') {
            i += 2; while i + 1 < bytes.len() && !(bytes[i] == b'*' && bytes[i + 1] == b'/') { i += 1; }
            if i + 1 >= bytes.len() { return Err("Unterminated SQL comment".into()); }
            i += 2; clean.push(' '); continue;
        }
        if ended { return Err("Only one SQL statement is allowed".into()); }
        if b == b';' { ended = true; i += 1; continue; }
        if matches!(b, b'\'' | b'"' | b'`' | b'[') {
            let start = i; let end = if b == b'[' { b']' } else { b }; i += 1;
            let mut closed = false;
            while i < bytes.len() {
                if bytes[i] == end { i += 1; if end != b']' && bytes.get(i) == Some(&end) { i += 1; continue; } closed = true; break; }
                i += 1;
            }
            if !closed { return Err("Unterminated SQL quote".into()); }
            clean.push_str(&sql[start..i]); continue;
        }
        let ch = sql[i..].chars().next().ok_or("Invalid SQL")?; clean.push(ch); i += ch.len_utf8();
    }
    let first = clean.trim_start().split(|c: char| !c.is_ascii_alphanumeric() && c != '_').next().unwrap_or("");
    if !first.eq_ignore_ascii_case("select") && !first.eq_ignore_ascii_case("with") { return Err("Only SELECT or WITH queries are allowed".into()); }
    Ok(clean.trim().to_string())
}

fn capped_query(sql: &str, cap: usize) -> String {
    format!("SELECT * FROM ({sql}\n) LIMIT {}", cap + 1)
}

impl AuxinTools {
    async fn database(&self, db: &str) -> Result<SqliteConnection, String> {
        if !DATABASES.contains(&db) { return Err("Unknown database".into()); }
        let root = self.vault_root.lock().map_err(|e| e.to_string())?.clone().ok_or("No vault is open")?;
        let options = SqliteConnectOptions::new().filename(Path::new(&root).join(".auxin").join(format!("{db}.sqlite"))).read_only(true).create_if_missing(false);
        SqliteConnection::connect_with(&options).await.map_err(|e| e.to_string())
    }

    async fn db_schema(&self, args: &JsonObject) -> Result<String, String> {
        let names: Vec<&str> = match args.get("db") { Some(value) => vec![value.as_str().ok_or("Invalid database")?], None => DATABASES.to_vec() };
        let mut result = serde_json::Map::new();
        let mut notes_by_db = serde_json::Map::new();
        for name in names {
            let mut conn = self.database(name).await?;
            let tables = sqlx::query("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").fetch_all(&mut conn).await.map_err(|e| e.to_string())?;
            let mut schema = serde_json::Map::new();
            for table in tables {
                let table: String = table.try_get(0).map_err(|e: sqlx::Error| e.to_string())?;
                let columns = sqlx::query(r#"SELECT name, type, "notnull", pk FROM pragma_table_info(?) ORDER BY cid"#).bind(&table).fetch_all(&mut conn).await.map_err(|e| e.to_string())?;
                let columns: Vec<_> = columns.iter().map(|row| serde_json::json!({"name": row.get::<String,_>(0), "type": row.get::<String,_>(1), "notnull": row.get::<i64,_>(2) != 0, "primaryKey": row.get::<i64,_>(3) != 0})).collect();
                schema.insert(table, columns.into());
            }
            result.insert(name.to_string(), schema.into());
            if let Some(notes) = schema_notes(name) { notes_by_db.insert(name.to_string(), notes.into()); }
        }
        if !notes_by_db.is_empty() { result.insert("notes".into(), notes_by_db.into()); }
        Ok(serde_json::Value::Object(result).to_string())
    }

    async fn db_query(&self, args: &JsonObject) -> Result<String, String> {
        let db = args.get("db").and_then(|v| v.as_str()).ok_or("`db` is required")?;
        let sql = args.get("sql").and_then(|v| v.as_str()).ok_or("`sql` is required")?;
        let sql = guarded_sql(sql)?;
        let view = args.get("view").and_then(|v| v.as_str());
        if view.is_some_and(|v| !["number", "bars", "time", "record", "list", "table"].contains(&v)) { return Err("Unknown view".into()); }
        let started = Instant::now();
        let mut conn = self.database(db).await?;
        let plan = sqlx::query(&format!("EXPLAIN QUERY PLAN {sql}")).fetch_all(&mut conn).await.map_err(|e| e.to_string())?;
        let plan: Vec<_> = plan.iter().map(|r| serde_json::json!({"id": r.get::<i64,_>(0), "parent": r.get::<i64,_>(1), "detail": r.get::<String,_>(3)})).collect();
        let (columns, rows, truncated) = Self::fetch(&mut conn, &sql, ROW_CAP).await?;
        Ok(serde_json::json!({"db":db,"sql":sql,"columns":columns,"rows":rows,"truncated":truncated,"plan":plan,"elapsedMs":started.elapsed().as_millis(),"view":view}).to_string())
    }

    /// Up to `cap` rows of one guarded query as JSON values, and whether more were cut off.
    async fn fetch(conn: &mut SqliteConnection, sql: &str, cap: usize) -> Result<(Vec<String>, Rows, bool), String> {
        let query = capped_query(sql, cap);
        let statement = conn.prepare(&query).await.map_err(|e| e.to_string())?;
        use sqlx::Statement;
        let columns: Vec<String> = statement.columns().iter().map(|c| c.name().to_string()).collect();
        let rows = sqlx::query(&query).fetch_all(&mut *conn).await.map_err(|e| e.to_string())?;
        let truncated = rows.len() > cap;
        let rows: Rows = rows.iter().take(cap).map(|row| (0..columns.len()).map(|i| {
            use sqlx::ValueRef;
            let raw = row.try_get_raw(i).ok();
            if raw.as_ref().is_none_or(|v| v.is_null()) { return serde_json::Value::Null; }
            match raw.unwrap().type_info().name() {
                "INTEGER" | "BOOLEAN" => row.try_get::<i64,_>(i).map(serde_json::Value::from).unwrap_or_default(),
                "REAL" => row.try_get::<f64,_>(i).map(serde_json::Value::from).unwrap_or_default(),
                "BLOB" => serde_json::Value::String("[blob]".into()),
                _ => row.try_get::<String,_>(i).map(serde_json::Value::from).unwrap_or_default(),
            }
        }).collect()).collect();
        Ok((columns, rows, truncated))
    }

    async fn analyze(&self, args: &JsonObject) -> Result<String, String> {
        let db = args.get("db").and_then(|v| v.as_str()).ok_or("`db` is required")?;
        let sql = guarded_sql(args.get("sql").and_then(|v| v.as_str()).ok_or("`sql` is required")?)?;
        let method = args.get("method").and_then(|v| v.as_str()).ok_or("`method` is required")?;
        let empty = serde_json::Map::new();
        let options = args.get("options").and_then(|v| v.as_object()).unwrap_or(&empty);
        let mut conn = self.database(db).await?;
        let (columns, rows, truncated) = Self::fetch(&mut conn, &sql, ANALYZE_ROW_CAP).await?;
        let mut result = crate::stats::analyze(method, &crate::stats::Table { columns: &columns, rows: &rows }, options)?;
        if truncated { result["truncated"] = serde_json::json!(format!("Only the first {ANALYZE_ROW_CAP} rows were used")); }
        result["db"] = serde_json::json!(db);
        result["sql"] = serde_json::json!(sql);
        Ok(result.to_string())
    }
}

impl ServerHandler for AuxinTools {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
    }

    async fn list_tools(
        &self,
        _request: Option<PaginatedRequestParams>,
        _context: RequestContext<RoleServer>,
    ) -> Result<ListToolsResult, ErrorData> {
        Ok(ListToolsResult::with_all_items(tools()))
    }

    async fn call_tool(
        &self,
        request: CallToolRequestParams,
        _context: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, ErrorData> {
        let arguments = request.arguments.unwrap_or_default();
        let outcome = match request.name.as_ref() {
            VAULT_SEARCH => self.vault_search(&arguments).await,
            "db_schema" => self.db_schema(&arguments).await,
            "db_query" => self.db_query(&arguments).await,
            "analyze" => self.analyze(&arguments).await,
            other => Err(format!("unknown tool {other}")),
        };
        let result = match outcome {
            Ok(text) => CallToolResult::success(vec![ContentBlock::text(text)]),
            Err(message) => CallToolResult::error(vec![ContentBlock::text(message)]),
        };
        Ok(result.into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};

    /// Lists the real tools; answers every call with a fixed hit.
    #[derive(Clone)]
    struct StubTools;

    impl ServerHandler for StubTools {
        fn get_info(&self) -> ServerConfig {
            ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
        }
        async fn list_tools(&self, _: Option<PaginatedRequestParams>, _: RequestContext<RoleServer>) -> Result<ListToolsResult, ErrorData> {
            Ok(ListToolsResult::with_all_items(tools()))
        }
        async fn call_tool(&self, _: CallToolRequestParams, _: RequestContext<RoleServer>) -> Result<CallToolResponse, ErrorData> {
            let hit = r#"{"query":"stub","hits":[{"id":1,"sourcePath":"stub.md","sourceKind":"note","locator":"","text":"The stub note says the secret word is MARIGOLD.","score":0.03,"similarity":0.9,"vectorRank":1,"keywordRank":null}],"elapsedMs":12}"#;
            Ok(CallToolResult::success(vec![ContentBlock::text(hit)]).into())
        }
    }

    fn spawn_stub(token: &str) -> u16 {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let port = listener.local_addr().unwrap().port();
        let token = token.to_string();
        std::thread::spawn(move || {
            tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap().block_on(serve(listener, token, StubTools)).unwrap();
        });
        port
    }

    fn post(port: u16, auth: Option<&str>, body: &str) -> String {
        let mut stream = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();
        let auth = auth.map(|value| format!("Authorization: {value}\r\n")).unwrap_or_default();
        write!(
            stream,
            "POST /mcp HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nContent-Type: application/json\r\nAccept: application/json, text/event-stream\r\n{auth}Content-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        )
        .unwrap();
        let mut response = String::new();
        stream.read_to_string(&mut response).unwrap();
        response
    }

    #[test]
    fn rejects_requests_without_the_token_and_answers_initialize_with_it() {
        let port = spawn_stub("secret");
        let init = r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"t","version":"1"}}}"#;
        assert!(post(port, None, init).starts_with("HTTP/1.1 401"));
        assert!(post(port, Some("Bearer wrong!"), init).starts_with("HTTP/1.1 401"));
        let ok = post(port, Some("Bearer secret"), init);
        assert!(ok.starts_with("HTTP/1.1 200"), "{ok}");
        assert!(ok.contains("\"tools\""), "advertises tools: {ok}");
    }

    /// Serves the stub until killed, for trying real CLIs against it:
    /// `cargo test --lib agent_mcp::tests::serve_stub -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn serve_stub() {
        let port = spawn_stub("stub-token");
        println!("http://127.0.0.1:{port}/mcp");
        std::thread::sleep(std::time::Duration::from_secs(600));
    }

    #[test]
    fn guards_statements_and_quoted_semicolons() {
        for sql in ["SELECT 1; DROP TABLE x", "/*oops", "SELECT 1;;", "PRAGMA table_info(x)"] {
            assert!(guarded_sql(sql).is_err(), "{sql}");
        }
        assert!(guarded_sql("-- hello\nSELECT ';' /* done */;").is_ok());
        assert!(guarded_sql("WITH x AS (SELECT 1) SELECT * FROM x").is_ok());
    }

    #[tokio::test]
    async fn query_cap_detects_extra_rows() {
        let mut conn = SqliteConnection::connect("sqlite::memory:").await.unwrap();
        let sql = "WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x < 250) SELECT x FROM n";
        let rows = sqlx::query(&capped_query(sql, ROW_CAP)).fetch_all(&mut conn).await.unwrap();
        assert_eq!(rows.len(), ROW_CAP + 1);
        assert_eq!(rows.iter().take(ROW_CAP).count(), 200);
    }

    #[test]
    fn same_secret_needs_exact_match() {
        assert!(same_secret("Bearer abc", "Bearer abc"));
        assert!(!same_secret("Bearer abd", "Bearer abc"));
        assert!(!same_secret("Bearer ab", "Bearer abc"));
        assert!(!same_secret("", "Bearer abc"));
    }
}
