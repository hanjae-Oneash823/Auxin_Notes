//! RAG index: embeddings of vault chunks (notes, PDFs, canvases, documents).
//!
//! The frontend chunks each file (it already parses every format) and sends
//! the chunks here. This module embeds only chunks whose text changed, using a
//! local multilingual model, and stores them in `<vault>/.auxin/index.sqlite`
//! beside the note index. The schema lives here rather than in the TS
//! migrations because the FTS triggers contain `;`, which the TS runner's
//! split-on-`;` would cut in half.

use fastembed::{AutoDevicePolicy, EmbeddingModel, TextEmbedding, TextInitOptions};
use serde::{Deserialize, Serialize};
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePool, SqlitePoolOptions};
use sqlx::Row;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Manager, State};

use super::rag_search::VectorCache;

/// Stored in `rag_meta`: a different id wipes the index, since vectors from
/// two models can't be compared.
const MODEL_ID: &str = "multilingual-e5-small";
/// E5 models are trained with these prefixes; leaving them off hurts recall.
pub(crate) const PASSAGE_PREFIX: &str = "passage: ";
/// The note index writes to the same file through tauri-plugin-sql.
const BUSY_TIMEOUT: Duration = Duration::from_secs(10);
const SOURCE_KINDS: [&str; 4] = ["note", "pdf", "canvas", "doc"];
/// Texts per model run (fastembed's default is 256). Attention memory grows with
/// batch × tokens²; see docs/rag/plan.md Status for the measured peaks.
const EMBED_BATCH: usize = 16;
/// ONNX intra-op threads (default: every core), so indexing stays in the background.
const EMBED_THREADS: usize = 2;
/// The WAL is truncated after each indexed file; this caps it if a checkpoint is blocked.
const WAL_SIZE_LIMIT_BYTES: i64 = 64 * 1024 * 1024;

pub(crate) const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS rag_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS rag_files (
  path TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  modified_ms INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS chunks (
  id INTEGER PRIMARY KEY,
  source_path TEXT NOT NULL,
  source_kind TEXT NOT NULL,
  locator TEXT NOT NULL,
  ord INTEGER NOT NULL,
  text TEXT NOT NULL,
  hash TEXT NOT NULL,
  embedding BLOB NOT NULL,
  map_x REAL, map_y REAL, map_z REAL
);
CREATE INDEX IF NOT EXISTS chunks_source ON chunks(source_path);
CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts
  USING fts5(text, content='chunks', content_rowid='id', tokenize='trigram');
CREATE TRIGGER IF NOT EXISTS chunks_ai AFTER INSERT ON chunks BEGIN
  INSERT INTO chunks_fts(rowid, text) VALUES (new.id, new.text);
END;
CREATE TRIGGER IF NOT EXISTS chunks_ad AFTER DELETE ON chunks BEGIN
  INSERT INTO chunks_fts(chunks_fts, rowid, text) VALUES ('delete', old.id, old.text);
END;
";

#[derive(Default)]
pub struct RagState {
    /// One pool for the open vault; reopened when the vault changes.
    pool: tokio::sync::Mutex<Option<(String, SqlitePool)>>,
    /// Loaded on first use (the first load downloads the model).
    model: Arc<Mutex<Option<TextEmbedding>>>,
    /// Readable while `model` is locked by a long embedding run.
    model_loaded: Arc<AtomicBool>,
    /// All vectors of the open vault, for search; cleared on every index write.
    pub(crate) vectors: tokio::sync::Mutex<Option<VectorCache>>,
    /// One index write at a time. Calls arrive concurrently when the webview
    /// reloads mid-file (the old call keeps running, the new page's backfill
    /// sends the file again): each read no rows, embedded everything, and
    /// inserted its own copy (one 689-chunk PDF was embedded 5 times).
    index_lock: tokio::sync::Mutex<()>,
}

#[derive(Deserialize)]
pub struct ChunkInput {
    locator: String,
    text: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexResult {
    embedded: usize,
    kept: usize,
    removed: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexedFile {
    path: String,
    modified_ms: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RagStatus {
    files: i64,
    chunks: i64,
    model: &'static str,
    model_loaded: bool,
    /// False until the first load has put model files in the cache folder,
    /// so a not-yet-loaded model means "downloading" rather than "loading".
    model_downloaded: bool,
}

fn model_cache_dir(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("models"))
}

pub(crate) async fn pool_for(state: &RagState, vault_root: &str) -> Result<SqlitePool, String> {
    let mut slot = state.pool.lock().await;
    if let Some((root, pool)) = slot.as_ref() {
        if root == vault_root {
            return Ok(pool.clone());
        }
    }
    let options = SqliteConnectOptions::new()
        .filename(PathBuf::from(vault_root).join(".auxin/index.sqlite"))
        .create_if_missing(true)
        .journal_mode(SqliteJournalMode::Wal)
        .pragma("journal_size_limit", WAL_SIZE_LIMIT_BYTES.to_string())
        .busy_timeout(BUSY_TIMEOUT);
    let pool = SqlitePoolOptions::new()
        .max_connections(2)
        .connect_with(options)
        .await
        .map_err(|e| format!("open RAG index: {e}"))?;
    sqlx::raw_sql(SCHEMA).execute(&pool).await.map_err(|e| format!("RAG schema: {e}"))?;
    reset_if_model_changed(&pool).await?;
    remove_duplicate_chunks(&pool).await?;
    *slot = Some((vault_root.to_string(), pool.clone()));
    Ok(pool)
}

async fn reset_if_model_changed(pool: &SqlitePool) -> Result<(), String> {
    let stored: Option<String> = sqlx::query_scalar("SELECT value FROM rag_meta WHERE key = 'model'")
        .fetch_optional(pool)
        .await
        .map_err(|e| e.to_string())?;
    if stored.as_deref() == Some(MODEL_ID) {
        return Ok(());
    }
    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;
    for sql in ["DELETE FROM chunks", "DELETE FROM rag_files"] {
        sqlx::query(sql).execute(&mut *tx).await.map_err(|e| e.to_string())?;
    }
    sqlx::query("INSERT INTO rag_meta (key, value) VALUES ('model', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
        .bind(MODEL_ID)
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;
    tx.commit().await.map_err(|e| e.to_string())
}

fn load_embedder(cache_dir: PathBuf) -> Result<TextEmbedding, String> {
    let options = TextInitOptions::new(EmbeddingModel::MultilingualE5Small)
        .with_cache_dir(cache_dir)
        .with_show_download_progress(false)
        .with_intra_threads(EMBED_THREADS)
        // ort's default policy hands the model to CoreML on macOS, which compiles
        // and keeps a model per input shape: 3-9 GB for a handful of chunks.
        .with_auto_device(AutoDevicePolicy::PreferCPU);
    TextEmbedding::try_new(options).map_err(|e| format!("load embedding model: {e}"))
}

/// Cleans up copies left by concurrent index calls before `index_lock`
/// existed: a file's chunk is (ord, hash); the oldest row wins.
async fn remove_duplicate_chunks(pool: &SqlitePool) -> Result<(), String> {
    sqlx::query("DELETE FROM chunks WHERE id NOT IN (SELECT MIN(id) FROM chunks GROUP BY source_path, ord, hash)")
        .execute(pool)
        .await
        .map(|_| ())
        .map_err(|e| format!("RAG dedupe: {e}"))
}

/// Embeds on a blocking thread; the model is CPU-bound and its first load
/// downloads it into the app data folder.
pub(crate) async fn embed_texts(
    app: &AppHandle,
    state: &RagState,
    texts: Vec<String>,
    prefix: &'static str,
) -> Result<Vec<Vec<f32>>, String> {
    if texts.is_empty() {
        return Ok(Vec::new());
    }
    embed_in_batches(state, model_cache_dir(app)?, texts, prefix).await
}

/// One `EMBED_BATCH` per model run, taking the model lock per batch so a chat
/// search can slip in between batches of a long file.
async fn embed_in_batches(
    state: &RagState,
    cache_dir: PathBuf,
    texts: Vec<String>,
    prefix: &'static str,
) -> Result<Vec<Vec<f32>>, String> {
    let mut vectors = Vec::with_capacity(texts.len());
    for batch in texts.chunks(EMBED_BATCH) {
        let prefixed: Vec<String> = batch.iter().map(|t| format!("{prefix}{t}")).collect();
        let model = state.model.clone();
        let loaded = state.model_loaded.clone();
        let cache_dir = cache_dir.clone();
        let batch_vectors = tauri::async_runtime::spawn_blocking(move || {
            let mut guard = model.lock().map_err(|e| e.to_string())?;
            if guard.is_none() {
                *guard = Some(load_embedder(cache_dir)?);
                loaded.store(true, Ordering::Relaxed);
            }
            let embedder = guard.as_mut().ok_or("embedding model missing")?;
            embedder.embed(prefixed, None).map_err(|e| format!("embed: {e}"))
        })
        .await
        .map_err(|e| e.to_string())??;
        vectors.extend(batch_vectors);
    }
    Ok(vectors)
}

/// FNV-1a 64: stable across builds, so unchanged chunks are never re-embedded.
fn text_hash(text: &str) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in text.bytes() {
        hash ^= u64::from(byte);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    format!("{hash:016x}")
}

pub(crate) fn to_blob(vector: &[f32]) -> Vec<u8> {
    vector.iter().flat_map(|v| v.to_le_bytes()).collect()
}

/// Replaces `path`'s chunks with `chunks`, embedding only texts not already
/// stored for that file. `path` is vault-relative.
#[tauri::command]
pub async fn rag_index_file(
    app: AppHandle,
    state: State<'_, RagState>,
    vault_root: String,
    path: String,
    kind: String,
    modified_ms: i64,
    chunks: Vec<ChunkInput>,
) -> Result<IndexResult, String> {
    index_file(&state, model_cache_dir(&app)?, &vault_root, path, kind, modified_ms, chunks).await
}

/// Every vector is computed before the write transaction opens, so a failed
/// embedding leaves the file's old rows (and `rag_files`) untouched: the queue
/// logs it and moves on, and only the next startup backfill tries it again.
async fn index_file(
    state: &RagState,
    cache_dir: PathBuf,
    vault_root: &str,
    path: String,
    kind: String,
    modified_ms: i64,
    chunks: Vec<ChunkInput>,
) -> Result<IndexResult, String> {
    if !SOURCE_KINDS.contains(&kind.as_str()) {
        return Err(format!("unknown source kind {kind:?}"));
    }
    let _writing = state.index_lock.lock().await;
    let pool = pool_for(state, vault_root).await?;

    let rows = sqlx::query("SELECT id, hash FROM chunks WHERE source_path = ?")
        .bind(&path)
        .fetch_all(&pool)
        .await
        .map_err(|e| e.to_string())?;
    let mut stored: HashMap<String, Vec<i64>> = HashMap::new();
    for row in rows {
        stored.entry(row.get("hash")).or_default().push(row.get("id"));
    }

    let mut kept: Vec<(i64, usize, &ChunkInput)> = Vec::new();
    let mut fresh: Vec<(usize, &ChunkInput, String)> = Vec::new();
    for (ord, chunk) in chunks.iter().enumerate() {
        let hash = text_hash(&chunk.text);
        match stored.get_mut(&hash).and_then(Vec::pop) {
            Some(id) => kept.push((id, ord, chunk)),
            None => fresh.push((ord, chunk, hash)),
        }
    }
    let stale: Vec<i64> = stored.into_values().flatten().collect();

    let texts = fresh.iter().map(|(_, c, _)| c.text.clone()).collect();
    let vectors = embed_in_batches(state, cache_dir, texts, PASSAGE_PREFIX).await?;
    if vectors.len() != fresh.len() {
        return Err(format!("embedded {} of {} chunks", vectors.len(), fresh.len()));
    }

    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;
    for id in &stale {
        sqlx::query("DELETE FROM chunks WHERE id = ?").bind(id).execute(&mut *tx).await.map_err(|e| e.to_string())?;
    }
    for (id, ord, chunk) in &kept {
        sqlx::query("UPDATE chunks SET locator = ?, ord = ? WHERE id = ?")
            .bind(&chunk.locator)
            .bind(*ord as i64)
            .bind(id)
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;
    }
    for ((ord, chunk, hash), vector) in fresh.iter().zip(&vectors) {
        sqlx::query(
            "INSERT INTO chunks (source_path, source_kind, locator, ord, text, hash, embedding) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&path)
        .bind(&kind)
        .bind(&chunk.locator)
        .bind(*ord as i64)
        .bind(&chunk.text)
        .bind(hash)
        .bind(to_blob(vector))
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;
    }
    sqlx::query(
        "INSERT INTO rag_files (path, kind, modified_ms) VALUES (?, ?, ?)
         ON CONFLICT(path) DO UPDATE SET kind = excluded.kind, modified_ms = excluded.modified_ms",
    )
    .bind(&path)
    .bind(&kind)
    .bind(modified_ms)
    .execute(&mut *tx)
    .await
    .map_err(|e| e.to_string())?;
    tx.commit().await.map_err(|e| e.to_string())?;
    *state.vectors.lock().await = None;
    // A reader (search, the note index) can make this a partial checkpoint;
    // the next file's checkpoint and `journal_size_limit` catch up.
    if let Err(e) = sqlx::query("PRAGMA wal_checkpoint(TRUNCATE)").execute(&pool).await {
        eprintln!("[rag] WAL checkpoint failed: {e}");
    }

    Ok(IndexResult { embedded: fresh.len(), kept: kept.len(), removed: stale.len() })
}

#[tauri::command]
pub async fn rag_remove_file(state: State<'_, RagState>, vault_root: String, path: String) -> Result<(), String> {
    let _writing = state.index_lock.lock().await;
    let pool = pool_for(&state, &vault_root).await?;
    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;
    for sql in ["DELETE FROM chunks WHERE source_path = ?", "DELETE FROM rag_files WHERE path = ?"] {
        sqlx::query(sql).bind(&path).execute(&mut *tx).await.map_err(|e| e.to_string())?;
    }
    tx.commit().await.map_err(|e| e.to_string())?;
    *state.vectors.lock().await = None;
    Ok(())
}

/// What the index holds, so the frontend can index only new or changed files.
#[tauri::command]
pub async fn rag_indexed_files(state: State<'_, RagState>, vault_root: String) -> Result<Vec<IndexedFile>, String> {
    let pool = pool_for(&state, &vault_root).await?;
    let rows = sqlx::query("SELECT path, modified_ms FROM rag_files")
        .fetch_all(&pool)
        .await
        .map_err(|e| e.to_string())?;
    Ok(rows
        .into_iter()
        .map(|row| IndexedFile { path: row.get("path"), modified_ms: row.get("modified_ms") })
        .collect())
}

#[tauri::command]
pub async fn rag_status(app: AppHandle, state: State<'_, RagState>, vault_root: String) -> Result<RagStatus, String> {
    let pool = pool_for(&state, &vault_root).await?;
    let count = |sql: &'static str| {
        let pool = pool.clone();
        async move { sqlx::query_scalar::<_, i64>(sql).fetch_one(&pool).await.map_err(|e| e.to_string()) }
    };
    Ok(RagStatus {
        files: count("SELECT COUNT(*) FROM rag_files").await?,
        chunks: count("SELECT COUNT(*) FROM chunks").await?,
        model: MODEL_ID,
        model_loaded: state.model_loaded.load(Ordering::Relaxed),
        // ponytail: any entry counts, so a download cut off midway reads as downloaded
        // ("loading model"); check the model's own files if that ever confuses anyone.
        model_downloaded: std::fs::read_dir(model_cache_dir(&app)?).is_ok_and(|mut dir| dir.next().is_some()),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn text_hash_is_stable_and_distinguishes_texts() {
        assert_eq!(text_hash("식물 auxin"), text_hash("식물 auxin"));
        assert_ne!(text_hash("a"), text_hash("b"));
        assert_eq!(text_hash(""), "cbf29ce484222325");
    }

    fn cosine(a: &[f32], b: &[f32]) -> f32 {
        let dot: f32 = a.iter().zip(b).map(|(x, y)| x * y).sum();
        let norm = |v: &[f32]| v.iter().map(|x| x * x).sum::<f32>().sqrt();
        dot / (norm(a) * norm(b))
    }

    /// Downloads the real model (~0.5 GB, once): `cargo test --lib rag -- --ignored`.
    #[test]
    #[ignore]
    fn model_matches_meaning_across_languages() {
        let options = TextInitOptions::new(EmbeddingModel::MultilingualE5Small)
            .with_cache_dir(std::env::temp_dir().join("auxin-rag-model-test"));
        let mut model = TextEmbedding::try_new(options).expect("model loads");
        let texts = [
            "query: Which hormone makes plants bend toward light?",
            "passage: 옥신은 식물이 빛 쪽으로 굽어 자라게 하는 호르몬이다.",
            "passage: The quarterly budget meeting moved to Thursday.",
        ];
        let vectors = model.embed(texts.to_vec(), None).expect("embeds");
        assert_eq!(vectors[0].len(), 384);
        let related = cosine(&vectors[0], &vectors[1]);
        let unrelated = cosine(&vectors[0], &vectors[2]);
        assert!(related > unrelated, "related {related} should beat unrelated {unrelated}");
    }

    /// Memory check on one large file through the real index path (into a temp
    /// vault, never yours). Build with `cargo test --lib --no-run`, then run the
    /// test binary under `/usr/bin/time -l` with AUXIN_RAG_BENCH_TEXT=<text file>
    /// and AUXIN_RAG_MODEL_DIR=<model cache> and
    /// `rag::tests::index_large_file -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn index_large_file() {
        let var = |name| std::env::var(name).unwrap_or_else(|_| panic!("set {name}"));
        let chars: Vec<char> = std::fs::read_to_string(var("AUXIN_RAG_BENCH_TEXT")).expect("text").chars().collect();
        // Same window as src/rag/chunker.ts: 800 chars, 100 overlap.
        let chunks: Vec<ChunkInput> = (0..chars.len())
            .step_by(700)
            .enumerate()
            .map(|(i, start)| ChunkInput {
                locator: format!("c{i}"),
                text: chars[start..(start + 800).min(chars.len())].iter().collect(),
            })
            .collect();
        let count = chunks.len();
        let vault = std::env::temp_dir().join(format!("auxin-rag-bench-{}", std::process::id()));
        std::fs::create_dir_all(vault.join(".auxin")).expect("temp vault");
        let root = vault.to_string_lossy().to_string();
        let state = RagState::default();
        let started = std::time::Instant::now();
        let result = tauri::async_runtime::block_on(index_file(
            &state,
            PathBuf::from(var("AUXIN_RAG_MODEL_DIR")),
            &root,
            "big.pdf".into(),
            "pdf".into(),
            0,
            chunks,
        ))
        .expect("indexes");
        let size = |name: &str| std::fs::metadata(vault.join(".auxin").join(name)).map_or(0, |m| m.len());
        println!(
            "chunks {count}, embedded {}, {:.1}s, index.sqlite {} B, wal {} B",
            result.embedded,
            started.elapsed().as_secs_f32(),
            size("index.sqlite"),
            size("index.sqlite-wal"),
        );
        std::fs::remove_dir_all(&vault).expect("cleanup");
        assert_eq!(result.embedded, count);
    }

    #[test]
    fn reopening_the_index_removes_duplicate_chunks() {
        let vault = std::env::temp_dir().join(format!("auxin-rag-dedupe-{}", std::process::id()));
        std::fs::create_dir_all(vault.join(".auxin")).expect("temp vault");
        let root = vault.to_string_lossy().to_string();
        let count = tauri::async_runtime::block_on(async {
            let pool = pool_for(&RagState::default(), &root).await.expect("opens");
            for (ord, hash) in [(0, "a"), (0, "a"), (0, "a"), (1, "b"), (1, "c")] {
                sqlx::query("INSERT INTO chunks (source_path, source_kind, locator, ord, text, hash, embedding) VALUES ('f.md', 'note', '', ?, 't', ?, x'00')")
                    .bind(ord)
                    .bind(hash)
                    .execute(&pool)
                    .await
                    .expect("inserts");
            }
            pool.close().await;
            let pool = pool_for(&RagState::default(), &root).await.expect("reopens");
            sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM chunks").fetch_one(&pool).await.expect("counts")
        });
        std::fs::remove_dir_all(&vault).expect("cleanup");
        assert_eq!(count, 3, "one (0, a), plus (1, b) and (1, c), which differ in text");
    }

    #[test]
    fn blob_is_little_endian_f32() {
        assert_eq!(to_blob(&[1.0]), vec![0, 0, 0x80, 0x3f]);
    }
}
