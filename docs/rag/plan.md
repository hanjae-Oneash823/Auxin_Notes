# RAG for the Auxin chat — plan

RAG (retrieval-augmented generation) = **retrieve** the vault chunks relevant to a
question, then **generate** the answer with those chunks in the prompt. The vector
index is only the retrieval half; it finds by *meaning*. FTS5 (already in
`notes_fts`) finds by *keywords*. We use both (hybrid) and fuse the rankings.

## What exists today

- Chat = `claude -p` stream-json child process, cwd = vault root
  (`src-tauri/src/commands/agent_chat.rs`, `src/agents/agentSessions.ts`,
  `src/agents/ChatView.tsx`). Runs on the user's Claude subscription.
- Keyword search: `notes_fts` (fts5, bm25) in `src/db/queries/search.ts`. Notes only.
- PDF text: `pdfjs-dist` in the webview. `syncEngine` skips `.pdf` files.
- Canvases: `src/vault/parseCanvas.ts`.
- Graph view: `src/graph/` (d3-force 2D + three.js 3D). Reused for the vector map.

## Architecture

```
vault change ──▶ chunker (TS) ──▶ embed_chunks (Rust, fastembed) ──▶ chunks table (SQLite)
                                                                        │
user message ──▶ rag_search(query) ── vector top-k ⊕ FTS5 top-k (RRF) ─┘
                     │
                     ├─▶ context block prepended to the stdin message → claude -p
                     └─▶ RetrievalTrace (query vec, hits, scores) → Sources panel + Vector map
```

### Decisions

| Topic | Choice | Why / ceiling |
|---|---|---|
| Embedding model | `fastembed` crate (ONNX), `MultilingualE5Small`, 384-dim, local | Vault is English + Korean, future users other languages; E5 handles ~100 languages and cross-language matching (a Korean question finds English notes). Free, offline, never leaves the machine. Larger one-time download than BGE-small. Anthropic has no embeddings API. E5 requires prefixes: `passage: ` on chunks, `query: ` on questions. Store the model id in `meta`; a model change triggers a re-embed. |
| Vector store | `chunks.embedding` BLOB (f32 LE) + brute-force cosine in Rust | 50k chunks × 384 dims ≈ 75 MB and a few ms per query. `ponytail:` switch to `sqlite-vec` if > ~200k chunks. |
| Hybrid ranking | Reciprocal rank fusion (k = 60) of vector top-30 and FTS5 top-30 | Keyword hits for exact names, vector hits for paraphrases. No weights to tune. |
| Getting the context into chat | **Pre-retrieval** when the RAG toggle is on (**on by default**, setting persisted): inject the top 8 chunks into the user turn | Deterministic, so the UI can show exactly what Claude saw. Toggle off = plain chat. |
| Agent follow-up search | Phase 5: MCP tool `notes.search`, so Claude can search again mid-answer | `toolFamilies.check.ts` already expects `mcp__notes__search`. |
| Vector map projection | `umap-js` (`nComponents: 3`) in a web worker, 3D coordinates cached in the DB, rendered with three.js like the 3D graph | A projection, not ground truth: distances on the map are approximate. |

## Data model (created by `src-tauri/src/commands/rag.rs`, not a TS migration: the FTS triggers contain `;`, which the TS runner splits on)

```sql
CREATE TABLE chunks (
  id          INTEGER PRIMARY KEY,
  source_path TEXT NOT NULL,          -- vault-relative
  source_kind TEXT NOT NULL,          -- 'note' | 'pdf' | 'canvas'
  locator     TEXT NOT NULL,          -- heading path / 'p.12' / card id
  text        TEXT NOT NULL,
  hash        TEXT NOT NULL,          -- sha of text: skip re-embedding unchanged chunks
  ord         INTEGER NOT NULL,       -- order within the file
  embedding   BLOB NOT NULL,          -- 384 × f32 little-endian
  map_x REAL, map_y REAL, map_z REAL  -- cached 3D UMAP coordinates
);
CREATE INDEX chunks_source ON chunks(source_path);
CREATE VIRTUAL TABLE chunks_fts USING fts5(text, content='chunks', content_rowid='id', tokenize='trigram');
```

`chunks_fts` replaces note-level FTS for retrieval, so PDFs and canvases become
keyword-searchable as well. `notes_fts` keeps serving the search UI.

**Why trigram:** the default `unicode61` tokenizer splits on spaces only, so
Korean words with particles never match (`식물이` ≠ `식물`). Trigram matches
substrings in any script. Its limit: queries shorter than 3 characters (many
2-syllable Korean words) get no keyword hits, so the vector side covers those.
Its other limit: substrings also match inside English words ("hey" in "they"), so
`rag_search.rs` post-filters keyword hits (`mentions`): ASCII terms must match
whole words, other terms may match inside a word (particles). See Status, 2026-12-12.

## Chunking rules

- **Notes**: split on headings (reuse `markdownHeadingUtils`), then by size:
  ~800 characters with ~100 of overlap. Characters rather than tokens, because
  Korean and English tokenize very differently and E5's limit is 512 tokens. Prefix each chunk with `title › heading path`.
- **PDFs**: one chunk per page via pdfjs `getTextContent()`, splitting long pages.
  Locator `p.N`. Scanned PDFs (no text layer) are skipped; OCR is out of scope.
- **Canvases**: one chunk per card (title + text), plus one chunk per group
  listing its card titles.

## Status

- **Phase 1 built (2026-12-11):** `src-tauri/src/commands/rag.rs` (schema, `rag_index_file`,
  `rag_remove_file`, `rag_indexed_files`, `rag_status`), `src/rag/chunker.ts` (+ check),
  `src/rag/ragIndex.ts` (queue + startup backfill), hooks in `vault/vaultStore.ts`.
  Also tables `rag_meta` (model id; a change wipes the index) and `rag_files`
  (path, kind, modified_ms) so the backfill only touches new or changed files.
  Not yet: progress UI and the toggle (Phase 3); indexing currently always runs.
- **Phase 2 built (2026-12-11):** `src-tauri/src/commands/rag_search.rs` — `rag_search(vaultRoot, query, k?)`
  returns `{ query, hits[{ id, sourcePath, sourceKind, locator, text, score, similarity, vectorRank, keywordRank }] }`.
  Vectors cached in memory per vault, cleared on every index write.
  Known: the model gives same-language text a small boost (~0.015 cosine), so a
  Korean question can rank a loosely related Korean note above a closely related
  English one. Topic still beats language for unrelated notes (tested).
- **Phase 3 built (2026-12-11):**
  - Setting `rag_enabled` (AppConfig, `null` = on) → `settingsStore.isRagEnabled` / `setRagEnabled`.
  - `[vault]` toggle in `ChatComposer` (struck through when off). Switching it on runs a backfill to catch up.
  - Off = plain chat, and `ragIndex.ts` runs no index tasks (queued ones are skipped; the backfill reads the config file because it can start before settings load).
  - `src/rag/ragContext.ts` (+ `ragContext.check.ts`): `withVaultContext` prepends `<vault_context>` (`<source path locator>` per hit, k = 8, plus the
    "cite as [[path#locator]]" instruction) to each message, including a session's initial prompt.
    The instruction rides in the block every turn, so no launch flag is needed and the toggle can change mid-session.
    `stripVaultContext` removes it from resumed transcripts (`chatStream.applyUser`).
  - The `RetrievalTrace` is stored on the user chat item (`retrieval`) for Phase 4.
  - A failed search adds a notice in the chat ("Vault search failed, sent without notes: …") and the message goes out without context.
  - `src/rag/RagStatusLine.tsx` next to the toggle: "downloading embedding model (first run)…" /
    "loading embedding model…" / "indexing · N left" / "N files · M chunks"; errors show in red.
    Rust `rag_status` now also returns `modelDownloaded` (true when the model cache folder has any entry).
  - Known: a message sent during the first model download waits for the download (the search needs the model).
    k is fixed at 8 (no UI yet). The `retrieval` trace isn't stored, so it is lost when a session is resumed.
- **Phase 4A built (2026-12-11), Sources panel:**
  - `src/rag/SourcesPanel.tsx`: a collapsed "N sources from your vault" line under the last row of each finished turn (`chatStream.sourcesByRow`, checked).
    Opened, it lists rank, kind icon, `path › locator`, and a fused-score bar split into meaning (vector) and words (keyword) parts (`ragContext.scoreParts`).
    Hovering shows how the hit was found and a text preview.
  - Clicking a source opens the file (`App.openRelativePath` via `AgentsPane` → `ChatView.onOpenPath`).
  - Citations: `MarkdownContent` got a Lezer `Wikilink` inline syntax (without it, `[[x]]` parses as `[` + reference link + `]`).
    With `onOpenWikilink` set, `[[path#locator]]` in replies becomes a clickable chip. `ragContext.parseCitation` refuses absolute and `..` paths.
  - Not yet: jumping to the PDF page, heading or canvas card. The app has no "open at location" path anywhere (wikilinks also open the file only).
    The pieces exist (`PdfView`'s `scrollTarget`, the heading utilities), so this needs one `openRelativePath(path, locator)` threaded to those views.
  - Not yet: a citation to a file that doesn't exist still goes to `openRelativePath`.
- **Phase 4B built (2026-12-11), 3D vector map:**
  - **Placement changed:** it is a **main-panel** view (like `GraphPanel`), not a right-panel layer: the chat is the right panel,
    and live query mode needs both on screen. It opens with `[map]` next to `[vault]` in the composer and closes with `[close]`
    or by opening any file. State lives in `src/rag/ragMapStore.ts` (open flag + the latest trace).
  - Rust `src-tauri/src/commands/rag_map.rs`:
    - `rag_map_points`: chunks ordered by file and order, with a preview and cached `position`.
    - `rag_map_vectors`: unit vectors as raw bytes `[n u32][dims u32][ids i64…][f32…]`, tested.
    - `rag_map_save`: writes `map_x/y/z`.
  - `src/rag/vectorMap.worker.ts`: `umap-js` (new dependency), 3 components, 15 neighbors, seeded so an unchanged index gives the same map, with progress.
    Under 6 points it uses a circle layout. The output is scaled to radius 100.
    A node run on 3 synthetic clusters kept them well apart.
  - `src/rag/vectorMap.ts` (+ `vectorMap.check.ts`): unpacking the buffer, `fitToRadius`, `queryPosition` (the score-weighted average of the hits; no UMAP transform), seeded random.
  - Scene (`VectorMapScene.tsx`):
    - Chunks are one `THREE.Points`, colored by kind; chunks of the same file are joined by faint segments.
    - Hovering shows a preview; clicking opens the file. OrbitControls, orthographic camera fit to the map.
    - Live query: a star, beams to the hits, hits pulsing in rank order. Keyword-only hits are rings with dashed beams.
    - Every chat search and the map's own search box (which sends nothing to Claude) update it.
  - The map builds itself on the first open. After that, `[refresh map · N new]` re-projects on demand; newly indexed chunks have no position until then.
  - Footer: legend, point count, query hits not yet on the map, projection progress, `RagStatusLine`, errors.
  - Not yet: sampling for very large vaults (`ponytail:` in the worker; the whole index goes through UMAP in one pass).
    Vectors pass through JS arrays, about 1.5 KB per chunk.
- **Fixed alongside (2026-12-11):**
  - The TS `VaultFile` declared `modifiedMs`, but `list_vault_files` sends `modified_ms`. RAG indexing failed with "missing required key modifiedMs".
    `reconcile.ts` (committed code) also never re-synced notes edited while the app was closed. The type now matches the wire, and `pdfEngine.ts` reuses it.
  - pdf.js `getTextContent` uses `for await` over a ReadableStream, which WKWebView lacks: PDF indexing and PDF in-document search threw.
    `pdf/loadPdfDocument.ts` now adds `ReadableStream.prototype[Symbol.asyncIterator]` when it's missing.
- **Fixed (2026-12-11), indexing froze the Mac:** indexing the vault (82 PDFs) filled swap until under 1 GB of disk was free and the Mac needed a hard reset.
  - **Cause (measured):** ort's default `AutoDevicePolicy::MaxEfficiency` hands the model to **CoreML** on macOS. CoreML (Espresso) compiles and keeps a model for every input shape,
    and every batch has a different padded length. One 300-char chunk took 3.4 GB; 16 chunks took 9.4 GB.
    fastembed's default batch of 256 and all 8 cores made it worse. The WAL was not the cause (0 B before and after).
  - **Fix (`rag.rs`):** `load_embedder` sets `AutoDevicePolicy::PreferCPU` and `with_intra_threads(EMBED_THREADS = 2)`. `embed_in_batches` runs 16 texts per call and takes the model lock per batch, so a chat search can run between batches.
    `pool_for` sets `journal_size_limit` (64 MB), and `index_file` runs `PRAGMA wal_checkpoint(TRUNCATE)` after each file.
    Failure: every vector is computed before the write transaction opens, so a failed file keeps its old rows and `rag_files` entry. The queue logs it and moves on; the next startup backfill retries it once.
  - **Measured** with `rag::tests::index_large_file` (ignored test, real `index_file` path into a temp vault, debug build, `/usr/bin/time -l`), on the text of the vault's largest PDF by text
    (`LORIS report 261128.pdf`, 377 KB of text, 537 chunks):

    | | max RSS | peak footprint | time | result |
    |---|---|---|---|---|
    | before (batch 256, 8 threads, CoreML) | 6.7 GB | **60.6 GB** | 265 s | killed by macOS before finishing; swap grew from 2 GB to 14 GB, free disk 52 GB → 40 GB |
    | batch 16 + 2 threads only (CoreML still on) | 8.8 GB | — | 7 s | died before finishing |
    | after (batch 16, 2 threads, CPU) | 2.29 GB | 1.77 GB | 58 s (~1.9 cores) | 537 embedded; temp index 3.5 MB, WAL 0 B |
    | after, 2 largest texts (1024 chunks) | 2.32 GB | 1.74 GB | 118 s | flat: memory doesn't grow with file size |

    The `.auxin/` folder was 9.3 MB (9,564 KB) before and after: every run wrote to a temp vault, not yours.
    Throughput ≈ 9 chunks/s: a large PDF takes about a minute, and the first full backfill of the vault will take a while.
  - **Second bug, found on the first real run:** "stuck at 346 left" was `rag_index_file` running 5 times at once on one PDF (`LORIS report 261128.pdf`, 689 chunks).
    Each call read no rows, embedded everything and inserted its own copy: 3445 embeddings and 5× the rows. 7 files had copies.
    The JS queue is serial, so the overlapping calls came from outside it: most likely webview reloads, where the old Rust call keeps running and the new page's backfill sends the file again.
    Fix: `RagState.index_lock` serializes `index_file` and `rag_remove_file`, so a repeat call finds the rows and embeds nothing.
    `pool_for` runs `remove_duplicate_chunks` (keeps the oldest row per path, ord and hash; tested).
    After restarting: 0 duplicates, ~10 chunks/s, RSS flat at ~1.9 GB, WAL 0 B.
  - Not tried: turning off ort's CPU arena (no effect while CoreML was on, and not needed after the fix).
- **2026-12-12, keyword filter + reranker evaluation:**
  - **Keyword fix (`rag_search.rs`):** query words are lowercased and trimmed of edge punctuation (`query_terms`).
    `keyword_ranking` fetches 3× the candidates (`KEYWORD_OVERFETCH`) and keeps only chunks where an ASCII term
    is a whole word or a non-ASCII term appears anywhere (`mentions`, tested). Greetings no longer match "they"/"the".
    No index change. `ponytail:` Korean is still substring-matched (신 inside 옥신); the real fix is a ko-dic
    tokenizer (`lindera` crate in Rust, store morpheme text in FTS5 with `unicode61`, rebuild only the FTS table).
    Rejected for now: `lindera-sqlite` needs extension loading in sqlx's bundled SQLite and a shipped dylib.
  - **Reranker: evaluated, not adopted.** Hybrid shortlist → cross-encoder, measured on this vault (9,572 chunks)
    on the M3 (4 P-cores), CPU, 4 threads, with an ignored probe test (since removed):

    | model (size) | 30 chunks × 512 tok | 15 × 256 | greetings top score | real queries top score |
    |---|---|---|---|---|
    | jina-reranker-v2-base-multilingual (1.1 GB) | 5–10 s | 2.3 s | −2.3 … +0.18 | +0.26 … 2.3 |
    | bge-reranker-v2-m3 fp32 (2.3 GB) | 17–35 s | 8–9 s | −6.0 … −0.19 | +0.95 … 7.2 |
    | bge-reranker-v2-m3 int8 (`onnx-community`, 571 MB) | 6–13 s | 3 s | −5.6 … −0.25 (+0.12 for "hi" at 256) | +0.76 … 6.8 |

    Greetings: hello, hey, hi, thanks!, 안녕, "what should I do today?". Real: cryo-EM, ferroptosis, metacell,
    Toll-like receptor, 서울대 대학원 모집 일정, DAKOR 예선, photo showlist. bge separates cleanly at a cutoff of **0.0**
    (jina would need ~0.4 and is borderline). Trimming to 15 chunks lost the TLR query's best match.
    Every option adds ≥ 2 s before each message is sent, so the `relevant()` heuristic stays.
    Revisit if: a smaller multilingual reranker appears, inference moves off the critical path (e.g. rerank
    only when the user opens sources), or a GPU path that doesn't hit the CoreML per-shape blowup.
- **Next:** Phase 5 (MCP `notes.search` tool) only if pre-retrieval proves not to be enough; open-at-locator for sources and citations.

## Phases

1. **Index** — migration, `chunker.ts` (+ `chunker.check.ts`), Rust `embed_chunks`
   / `rag_status` commands, incremental hook in `syncEngine` reconcile (changed
   files → rechunk → compare hashes → embed only new hashes), PDF branch in
   syncEngine, first-run backfill with a progress footer.
2. **Retrieve** — Rust `rag_search(query, k)`: embed the query, cosine over the
   BLOBs, RRF with `chunks_fts`. Returns `RetrievalTrace`. One `rag.check.ts`
   using a tiny fixed corpus: the paraphrase query must rank the right chunk first.
3. **Inject** — in `ChatView` before `chat_send`: call `rag_search` and prepend
   `<vault_context>` (chunks with path + locator) to the user message, plus a
   one-time system note: "cite sources as [[path#locator]]". A toggle in
   `ChatComposer` (RAG on/off, default on, persisted in `settingsStore`; k).
4. **Visualize** — see below.
5. **Agent tool** — a small stdio MCP sidecar (`auxin-rag-mcp`) that reads the
   same DB, passed with `--mcp-config` at launch (never written into
   `~/.claude`). Add it only if pre-retrieval proves not to be enough.

## Visualization

### A. Sources panel (under each assistant message) — cheap, do first
- The retrieved chunks with rank, source icon, `path › locator`, and a bar for
  the fused score, split into a vector part and a keyword part.
- Click → open the note/PDF page/canvas card at that spot.
- Shows *why* Claude answered as it did. This is the most useful view day to day.

### B. Vector map (new right-panel layer, reuses `src/graph` 3D rendering)
- Every chunk is a point in 3D (UMAP → three.js, orbit/zoom like the 3D graph), colored by
  `source_kind`, with points from the same file lightly linked.
- Clusters form by topic on their own. Hover shows a text preview; click opens it.
- **Live query mode**: when a chat question is sent, a query star appears
  (placed at the score-weighted average of its top-k neighbors' coordinates,
  which avoids a UMAP transform), beams go out to the retrieved points, and
  points pulse by rank. Points that matched by keyword only get a different
  stroke, so "found by meaning" vs "found by word" is visible.
- Search box: type any text → same highlight, without sending to Claude.
- Footer: chunk count, pending embeddings, model name.

### C. Later / optional
- "Similar notes" strip in the editor (nearest neighbors of the current note's
  chunks), which comes almost free once the index exists.

## Risks

- First index of a large vault with many PDFs takes minutes. Run it in the
  background with progress, resumable via `embedding IS NULL`.
- Token cost: 8 chunks ≈ 3–4k tokens per turn against the subscription's usage
  limits. k is user-adjustable.
- UMAP on more than ~20k points in JS is slow. Recompute only on demand ("Refresh
  map") and sample if needed.

## Decisions (2026-12-11)

1. Languages: English + Korean now, others later → `MultilingualE5Small`, trigram FTS
   (+ whole-word filter for ASCII terms, 2026-12-12; no reranker: too slow on CPU, see Status).
2. RAG toggle in the composer, **on by default**.
3. Vector map is **3D** from the start.
