# Vault search animation: plan

Status: built as the **grid + ticker** variant, not the hairline below (the line read poorly). `src/rag/SearchTrace.tsx` + `searchGrid.ts`: a 3 × 8 index grid that a diagonal wave sweeps while searching; each hit's filename rolls through the caption as its cell (hashed from the chunk id, coloured by file kind) lights; the receipt sits under the user's message (D1) and opening it flies each lit cell to its row's marker. Failed searches show only the existing notice. Sections 3–5 below describe the earlier line concept; the timing rules in 4.2–4.4 still apply.

## 1. Goal

When a message goes out with vault search on, show that the search is happening and what it found,
in a way that is **minimal, smooth, fluid and intuitive**:

- **Minimal**: one element, one accent colour, no particles, glow, sparkles or decoration. If a frame
  could be a screenshot of a quiet instrument, it's right.
- **Smooth**: 60 fps on the main thread's budget; transforms and opacity only; no layout thrash.
- **Fluid**: nothing pops. Every element enters from, and leaves into, something already on screen.
  Motion is interruptible: new data mid-animation redirects it, never restarts it.
- **Intuitive**: the animation *becomes* the sources UI. There is no metaphor to decode; the marks that
  move are the actual results, in the place you will later click them.

## 2. What the code allows today (constraints)

| Fact | Where | Consequence |
| --- | --- | --- |
| Search is one call, `invoke('rag_search')`, returning every hit at once | `ChatView.tsx` `withRetrieval` | Before the result there is **no data**: the waiting state must be content-free. Every result-driven motion happens after the call returns. |
| The message is sent only after the search returns | `withRetrieval` → `send` | The animation sits in the gap between the user row and the reply. It never competes with streaming text. |
| First search of a session loads the model lazily (~470 MB), so it can take seconds | `rag.rs` `embed_in_batches` | A real "slow" path exists. It needs its own honest caption, not a longer spinner. |
| A failed search adds a notice and the message goes out without context | `withRetrieval` catch | The animation needs a fail exit that hands off to that notice. |
| `SearchHit` has `similarity`, `vectorRank`, `keywordRank`, `score`, `sourceKind`, `sourcePath`, `locator` | `ragContext.ts` | Enough to place each hit on a similarity axis and to say how it was found (meaning, words, or both). |
| The sources panel renders **under the answer**, after the turn ends | `sourcesByRow` in `chatStream.ts` | The hand-off target is far away in time and space. See decision D1. |
| `framer-motion` is installed and used (`NodeRow`, `ProjectRow`); motion tokens `--ease-panel`, `--duration-panel` exist | `package.json`, `tokens.css` | Use framer-motion `layoutId` for the morph, `useReducedMotion` for the fallback. No new dependency. |

## 3. The concept: one line that becomes the sources list

A single 1px hairline, the width of the reply column, is the whole animation. It has four lives:

1. **Wait**: the line draws in and a short gold segment glides along it: "reading your vault".
2. **Reveal**: results arrive and the line becomes a similarity axis (0.70 → 1.0; E5 scores even unrelated text near 0.7, so a 0 → 1 axis would bunch every hit at the right). Each hit rises from the
   line as a short tick at its similarity. Ticks for hits found only by words enter from the right end.
3. **Settle**: the ticks glide, in rank order, onto a row of eight evenly spaced marks: the "receipt".
   The caption reads `8 sources · 0.4 s`.
4. **Hand-off**: the receipt *is* the sources panel's collapsed header. Clicking it opens the list; each
   mark grows into its row's score bar (shared `layoutId`), so the list visibly unfolds from the marks.

Nothing else moves. There's no star, cloud or map. The vector map panel stays the place for spatial
exploration; this is its one-dimensional, glanceable cousin.

### Why this reads at a glance

- The x position *is* the similarity number already shown in the panel's tooltip, so the picture and
  the data agree.
- Where the ticks sit shows match strength: high and spread out is a strong match, low and huddled is
  weak. The user currently can't see this. (Only the returned hits are drawn: the search doesn't return
  the rest of the vault's scores.)
- Words-only hits arriving from outside the axis explains "hybrid search" without a word of jargon.

## 4. Choreography

### 4.1 Timeline (typical search, 0.3–1.0 s)

| t (ms) | Element | Motion | Easing / spring |
| --- | --- | --- | --- |
| 0 | Line | `scaleX` 0 → 1 from the left, opacity 0 → 0.35 | `--ease-panel`, 240 ms |
| 0 | Caption | "Searching your vault" fades in, 4 px rise | 200 ms, ease-out |
| 120 → result | Gold segment | 18% of the width, glides left → right, loops; leaves no trail | 1400 ms per pass, ease-in-out |
| result | Gold segment | finishes its current pass at 2× speed; never cut mid-way | — |
| result + 0 | Axis labels `0.70 · 0.85 · 1.0 · words` | fade in under the line, 50% opacity | 160 ms |
| result + 40·i | Hit tick *i* (by similarity, best first) | rises from the line: `scaleY` 0 → 1, 10 px tall, at x = similarity | spring stiffness 420, damping 32, no overshoot past 4% |
| result + 200 | Words-only ticks | slide in from the right edge to their fused rank's slot, white | spring 300 / 30 |
| result + 450 | All ticks | FLIP to the receipt: eight marks, 14 px apart, left-aligned under the caption | spring 260 / 30, staggered 25 ms by rank |
| result + 450 | Axis ticks, line | line shortens to the receipt's width; axis labels fade | 300 ms |
| result + 700 | Caption | crossfades to `8 sources · 0.4 s` | 180 ms |
| — | Hand-off | receipt stays as the turn's sources header | — |

Total added time after the result: about 700 ms. **The message is sent the moment the result
arrives**, so the animation never delays Claude. It plays while the request is in flight.

### 4.2 Speed variants (driven by real time, not fixed)

| Case | Behaviour |
| --- | --- |
| Result in < 150 ms | Skip the gold segment entirely. Line draws in, ticks rise straight away. Total ≈ 600 ms. |
| 150 ms – 1.5 s | Timeline as above. |
| > 1.5 s | Caption becomes "Loading the search model, first search only" if the model wasn't loaded (needs the `rag_status` flag, see 6.2), else "Still searching". The segment slows to 2000 ms/pass: slower reads as "working hard", not "stuck". |
| > 10 s | Caption adds a muted "Send without notes" text button (calls the same path as a failure). |

### 4.3 Exits

| Case | Exit |
| --- | --- |
| 0 hits | Segment stops at its current x, line fades to 0.15, caption "No matching notes". Collapses after 1.2 s. Now common: greetings stop returning keyword hits (whole-word filter, 2026-12-12), so test this path in the app. |
| 1–7 hits | Same choreography; the receipt has as many marks as hits. |
| Failure | Segment halts, line retracts right → left (200 ms), caption crossfades into the existing notice text. No red flash. |
| User cancels / switches chat | Everything fades over 120 ms; no settle. |
| Two messages sent quickly | Each turn owns its own instance; the earlier one completes normally. |

### 4.4 Motion rules (apply everywhere)

- Animate only `transform` and `opacity`. Positions are computed once per state in a layout pass, never
  per frame from the DOM.
- Springs, not durations, for anything driven by data (ticks, FLIP). Durations only for fades and for
  the line draw.
- No element ever appears at full opacity in one frame, and nothing teleports. Interrupted springs carry
  their current velocity.
- Stagger ≤ 40 ms per item and ≤ 320 ms in total: the eye reads it as one gesture.
- One accent: `--accent-warning` gold (the vector map's query colour) for the segment and meaning
  ticks; `--fg-full` at 85% for words-only ticks. File-kind colours appear only in the expanded list.

## 5. Visual spec

| Element | Size | Colour (dark / light) |
| --- | --- | --- |
| Line | 1 px, reply column width, 28 px block height | `--fg-faint` |
| Gold segment | 1 px tall, 18% width, 2 px soft ends (gradient alpha, not blur) | `--accent-warning` |
| Hit tick | 1 px × 10 px; best hit 14 px | gold / `--fg-prominent` for words-only |
| Axis labels | `--font-size-2xs`, IBM Plex Mono, tabular | `--fg-faint` |
| Receipt mark | 2 × 8 px, radius 1 | gold if found by meaning, white if words only, split if both |
| Caption | `--font-size-xs`, same style as `WorkingLine` | `--fg-faint` |

Light theme: the same tokens resolve automatically. Check gold against the light background for 3:1
(non-text) contrast; if it fails, use a darker gold token for light only.

## 6. Architecture

### 6.1 Frontend

```
src/rag/searchMotion.ts        pure state machine + layout maths (no React)
src/rag/searchMotion.check.ts  runnable checks, like the other *.check.ts files
src/rag/SearchTrace.tsx        the line, ticks, caption (framer-motion)
src/rag/SourcesPanel.tsx       header becomes the receipt; rows share layoutId with marks
src/agents/ChatView.tsx        withRetrieval reports phases; renders <SearchTrace> for the pending turn
```

**State machine** (`searchMotion.ts`), the only place timing logic lives:

```
idle → waiting(startedAt) → revealing(trace, receivedAt) → settled(trace)
                         ↘ failed(message)      ↘ empty
```

- Pure function `layout(state, width) → { line, segment, ticks[], marks[], caption }`, giving target
  positions only. framer-motion springs move between targets, so interruption is free.
- `tickX(similarity, width)` maps 0–1 onto the axis. Words-only hits (similarity `null`) get
  `x = width + 8` as their *entry* position.
- Caption text derived from state + elapsed time (the slow and model-loading variants).

**Store**: per-turn search state in the existing chat state (`attachRetrieval` already keys traces by
row id). Add `searching: { rowId, startedAt }` and set it before `invoke`, then clear it after.

**Rendering**: DOM, not canvas. At most ~30 elements, which makes `layoutId` hand-off possible, keeps
text crisp, and gets theme tokens for free. One `motion.div` per tick, `will-change: transform` only
during movement.

### 6.2 Backend (optional, phase 2)

To make the wait honest rather than generic, `rag_search` can take a Tauri `Channel<SearchProgress>`
and emit:

```
ModelLoading → Embedded{ms} → VectorDone{candidates} → KeywordDone{candidates} → Fused
```

The wait state then shows real progress: the segment stops gliding and jumps to 1/3, 2/3, 1 at each
event. That's still no fake progress. Without this, phase 1 uses elapsed time plus `rag_status`'s
model-loaded flag (add the flag if it's missing).

## 7. Accessibility

- `prefers-reduced-motion` (`useReducedMotion`): no movement. The caption reads "Searching your vault…",
  then "8 sources · 0.4 s"; receipt marks fade in at once.
- Caption in a polite `aria-live` region; the animation itself is `aria-hidden`.
- The receipt is a real `<button>` with `aria-expanded`, as the panel header is today.
- No information only in colour: words-only vs meaning is also tick height and mark shape.

## 8. Performance budget

- ≤ 1 ms of main-thread work per frame during the reveal (measured with the Performance panel).
- No React re-render per frame: springs run in framer-motion's own loop; React renders once per state.
- Off-screen turns (scrolled away) don't animate; they jump to `settled`.
- Must not break chat stick-to-bottom: the block has a fixed 28 px height, so the list never jumps
  when ticks rise.

## 9. Testing

- `searchMotion.check.ts`: state transitions for each case in 4.2/4.3; `tickX` bounds; caption text
  at 0.1 s / 1 s / 2 s / 11 s; words-only entry positions; zero/one/eight hits layouts.
- Manual pass, recorded as a GIF: fast, typical, cold model (restart app), failure (rename vault folder
  mid-session), 0 hits (nonsense query), reduced motion on, light theme, narrow sidebar width.
- Check that the send is not delayed: log `send` time vs result time; difference < 5 ms.

## 10. Build order

1. Prototype in the artifact with real `SearchHit` shapes and the timeline above, and agree on the feel.
2. `searchMotion.ts` + checks.
3. `SearchTrace.tsx` wait + reveal + settle, behind the existing RAG toggle.
4. Receipt ↔ `SourcesPanel` `layoutId` hand-off (needs D1).
5. Reduced motion, light theme, edge cases.
6. Optional: Rust progress channel (6.2).

Search timing stays 0.3–1.0 s: a reranker stage was measured (2–35 s on CPU, see `plan.md` Status 2026-12-12)
and not adopted, so there's no extra "reranking" phase to choreograph.

## 11. Decisions needed

- **D1, where the sources live.** Today the panel sits under the answer. For the morph to be direct the
  receipt should stay **above** the answer as the turn's sources header (recommended). Alternative: keep
  the panel below, and have the receipt fold away once streaming starts (loses the continuity).
- **D2, show the axis labels (0.70 · 0.85 · 1.0)?** They make it legible but add text. Recommended: show for the
  first few searches, then hide (a "learned" flag in settings).
- **D3, the backend progress channel.** It makes the wait honest; costs a small Rust change. Recommended,
  but after the frontend ships.
