import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { invoke } from '@tauri-apps/api/core';
import { FormatToolbar } from './FormatToolbar';
import { markdownSetup } from './extensions/markdownSetup';
import { LINE_TEXT_INSET_PX } from './extensions/theme';
import { pickAndInsertImage } from './extensions/imageInsert';
import { refreshLinkChipsEffect } from './extensions/linkChipWidget';
import { registerEditorView, unregisterEditorView } from './editorRegistry';
import { getScrollPosition, saveScrollPosition } from './editorScrollMemory';
import { NoteTabStrip } from './NoteTabStrip';
import { parseTabs, sanitizeTabName, serializeTabs, type NoteTab } from './noteTabs';
import { TocDots } from './TocDots';
import { extractHeadings } from './tocExtract';
import { useTocStore } from './tocStore';
import { useElementWidth } from '../layout/useElementWidth';
import { titleFromPath } from '../vault/noteTitle';
import { TITLE_SPACER_HEIGHT_VAR, titleSpacer } from './extensions/titleSpacer';
import { useVaultStore } from '../vault/vaultStore';
import { toRelativePath } from '../vault/syncEngine';
import { logUsageEvent } from '../db/usageEvents';
import { formatCount, formatRelativeTime, readingMinutes } from '../notes/noteStats';

const AUTOSAVE_DELAY_MS = 500;
/** Width of the centered text column — must match .cm-content's maxWidth in theme.ts. */
const CONTENT_WIDTH =
  'min(var(--width-content-max), 100% - 2 * var(--space-toc-gutter) - 2 * var(--tab-column-shift, 0px))';
const TAB_COLUMN_WIDTH_PX = 192;
/** Narrowest the text may get to make room for the tab column beside it; below this the column becomes a drawer. */
const MIN_TEXT_WIDTH_BESIDE_TABS_PX = 560;

/** Whether the tab column fits beside the text. Column + text are centered together as one group (the text shifted
 *  right by half the column via --tab-column-shift), so the text is centered in the width left after the column;
 *  the text narrows rather than the column squeezing, down to MIN_TEXT_WIDTH_BESIDE_TABS_PX. */
function hasRoomBesideText(element: HTMLElement, paneWidth: number): boolean {
  const gutter = parseFloat(getComputedStyle(element).getPropertyValue('--space-toc-gutter'));
  return paneWidth - TAB_COLUMN_WIDTH_PX - 2 * gutter >= MIN_TEXT_WIDTH_BESIDE_TABS_PX;
}
/** Fade-in of a tab's text when switching to it. */
const TAB_FADE_MS = 220;

function fadeInTabContent(view: EditorView) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  // Opacity only, and only on the text: the container also holds the toolbar and timeline, and any
  // transform would move them too (or, on contentDOM alone, skew CodeMirror's scroll measurements).
  view.contentDOM.animate([{ opacity: 0 }, { opacity: 1 }], {
    duration: TAB_FADE_MS,
    easing: 'cubic-bezier(0.2, 0, 0, 1)',
  });
}

/** Typing this in the title field self-replaces with today's date. */
const DATE_SHORTCUT = '/d';

/** Grows the title textarea to fit its wrapped text: resets height to 'auto' (so it can shrink back
 *  too) before reading scrollHeight, the standard auto-grow-textarea trick.
 *
 *  `box-sizing: border-box` (global.css) makes `height` include the border, but `scrollHeight` only
 *  ever measures content + padding — so setting height straight to scrollHeight comes up short by
 *  the border's own width, clipping a sliver off the last wrapped line on a multi-line title.
 *  Adding the border back in gets the true total. */
function fitTitleHeight(el: HTMLTextAreaElement) {
  el.style.height = 'auto';
  const { borderTopWidth, borderBottomWidth } = window.getComputedStyle(el);
  const borderHeight = parseFloat(borderTopWidth) + parseFloat(borderBottomWidth);
  el.style.height = `${el.scrollHeight + borderHeight}px`;
}

function formatDateShortcut(): string {
  const now = new Date();
  const yy = String(now.getFullYear() % 100).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yy}${mm}${dd}`;
}

interface EditorProps {
  path: string;
  vaultRoot: string;
  /** Called with a vault-relative path when a resolved/stale link chip is clicked. */
  onNavigate: (path: string) => void;
  /** Renames the note (actually moves the .md file) — backs the title field. */
  onRenameTitle: (newTitle: string) => Promise<void>;
  /** Reading mode: fully rendered, no cursor-based syntax reveal, no edits. */
  readOnly: boolean;
  /** Fired on every selection/cursor change (PdfView follows PDF anchors with it). */
  onCursorMove?: (state: EditorState) => void;
  /** Quiet line under the title; omitted where there's nothing to say (e.g. PDF notes). */
  meta?: NoteMeta;
}

export interface NoteMeta {
  /** Display folder ("A / B"), null to omit. */
  folder: string | null;
  /** ISO timestamp of the last modification. */
  modified: string | null;
  words: number | null;
}

/** "research / assays · edited 3h ago · 1,204 words · 6 min read" */
function metaParts({ folder, modified, words }: NoteMeta): string[] {
  return [
    folder,
    modified ? `edited ${formatRelativeTime(modified)}` : null,
    words !== null ? `${formatCount(words)} ${words === 1 ? 'word' : 'words'}` : null,
    words ? `${readingMinutes(words)} min read` : null,
  ].filter((part): part is string => Boolean(part));
}

export function Editor({ path, vaultRoot, onNavigate, onRenameTitle, readOnly, onCursorMove, meta }: EditorProps) {
  // A ref, so the once-created CodeMirror listener always calls the latest callback.
  const cursorMoveRef = useRef(onCursorMove);
  cursorMoveRef.current = onCursorMove;
  const containerRef = useRef<HTMLDivElement>(null);
  const { ref: paneRef, width: paneWidth } = useElementWidth<HTMLDivElement>(0);
  const isTabColumnBeside = !paneRef.current || hasRoomBesideText(paneRef.current, paneWidth);
  const viewRef = useRef<EditorView | null>(null);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  // The title block's mount point: a layer inside CodeMirror's scroller (see
  // the mount effect), so it scrolls 1:1 with the text, but outside the
  // editable .cm-content, so CodeMirror never handles its focus or keys.
  // z-10: .cm-content is position:relative (theme.ts) and later in the DOM, so
  // without it the content's title spacer paints over the title and eats clicks.
  const [titleHost] = useState(() => {
    const host = document.createElement('div');
    host.className = 'absolute inset-x-0 top-0 z-10';
    return host;
  });
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Tracks what's actually on disk as far as this editor knows — set on
  // mount and after every successful autosave. Lets the syncVersion effect
  // below tell "the buffer differs from disk because of a pending local
  // edit" apart from "the buffer differs from disk because something else
  // (e.g. `claude` run from the in-app terminal) wrote this file out from
  // under us" — only the latter should ever reload the live buffer.
  const lastSyncedContentRef = useRef<string>('');
  // Set once a real doc change schedules a save this mount — read only in
  // the mount effect's own cleanup, to log at most one usage 'edit' event
  // per editing session rather than one per (debounced) autosave tick.
  const editOccurredRef = useRef(false);
  // The note's tabs (see noteTabs.ts). The one CodeMirror view shows a single
  // tab at a time by swapping in that tab's own EditorState — which keeps each
  // tab's undo history, cursor and selection. The active tab's entry here goes
  // stale while it's being edited; the live text is always `view.state`.
  // scrollPos: document position of the line that was at the top of the viewport when the tab was left.
  const tabsRef = useRef<{ name: string; state: EditorState; scrollPos: number }[]>([]);
  const activeTabRef = useRef(0);
  const makeStateRef = useRef<((text: string) => EditorState) | null>(null);
  const [tabNames, setTabNames] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState(0);
  const currentTitle = titleFromPath(path);
  // Re-initialized fresh on every genuine note switch — App.tsx remounts
  // this whole component (key={activePath}) whenever `path` changes,
  // including right after a successful rename here.
  const [titleValue, setTitleValue] = useState(currentTitle);
  const syncVersion = useVaultStore((state) => state.syncVersion);

  async function commitTitle() {
    const trimmed = titleValue.trim();
    if (!trimmed || trimmed === currentTitle) {
      setTitleValue(currentTitle);
      return;
    }
    try {
      await onRenameTitle(trimmed);
    } catch {
      // Rejected (empty/"/"/collision/etc.) — the rejection's message is
      // already surfaced by App.tsx's rename status line; just revert.
      setTitleValue(currentTitle);
    }
  }

  /** Typing "/date" anywhere in the title self-replaces with today's date
   *  (YYMMDD) the moment the trigger text is complete — checked against the
   *  text immediately before the cursor, not just the string's end, so it
   *  works mid-title too, not only when typed at the very end. */
  function handleTitleChange(event: ChangeEvent<HTMLTextAreaElement>) {
    const raw = event.target.value.replace(/\n/g, ' ');
    const cursor = event.target.selectionStart ?? raw.length;
    const beforeCursor = raw.slice(0, cursor);

    if (!beforeCursor.endsWith(DATE_SHORTCUT)) {
      setTitleValue(raw);
      return;
    }

    const dateStr = formatDateShortcut();
    const insertAt = cursor - DATE_SHORTCUT.length;
    setTitleValue(raw.slice(0, insertAt) + dateStr + raw.slice(cursor));
    // The DOM still holds the pre-replacement value at this point in the
    // event (React hasn't re-rendered yet) — deferring to the next frame
    // lets the cursor land right after the inserted date once it has.
    requestAnimationFrame(() => {
      const pos = insertAt + dateStr.length;
      titleRef.current?.setSelectionRange(pos, pos);
    });
  }

  function handleTitleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter') {
      // The title field wraps long text onto multiple lines (see
      // titleRef below) but is still logically a single-line value —
      // Enter commits it, same as before, rather than inserting a
      // newline the way it would in a plain textarea.
      event.preventDefault();
      event.currentTarget.blur();
    } else if (event.key === 'Escape') {
      setTitleValue(currentTitle);
      event.currentTarget.blur();
    }
  }

  // A textarea (not an input) so a long title wraps onto multiple lines
  // instead of scrolling horizontally — grown to fit its content by
  // resetting height to 'auto' (so it can shrink back down too) before
  // reading scrollHeight, the standard auto-grow-textarea trick. Re-runs on
  // every value change, including the initial mount (a note reopened with
  // an already-long title should start out at its wrapped height, not 1
  // line clipped).
  useEffect(() => {
    if (titleRef.current) fitTitleHeight(titleRef.current);
  }, [titleValue]);

  // The title layer floats over the scroller's top, so the body is pushed down
  // by exactly its height (the titleSpacer block widget, sized by a CSS
  // variable on the scroller). Re-runs whenever the block resizes: a rename re-wraps it,
  // and a width change (pane resize, --transition-content-width) re-wraps it
  // without the text changing, so the textarea is re-fit first.
  useEffect(() => {
    let lastWidth = -1;
    const observer = new ResizeObserver(() => {
      const title = titleRef.current;
      if (title && titleHost.clientWidth !== lastWidth) {
        lastWidth = titleHost.clientWidth;
        fitTitleHeight(title);
      }
      const view = viewRef.current;
      if (!view) return;
      view.scrollDOM.style.setProperty(TITLE_SPACER_HEIGHT_VAR, `${titleHost.offsetHeight}px`);
      view.requestMeasure();
    });
    observer.observe(titleHost);
    return () => observer.disconnect();
  }, [titleHost]);

  /** The whole file as it would be written right now — every tab, the active one from the live view. */
  function serializeNote(): string {
    const view = viewRef.current;
    const tabs: NoteTab[] = tabsRef.current.map((tab, index) => ({
      name: tab.name,
      text: (index === activeTabRef.current && view ? view.state : tab.state).doc.toString(),
    }));
    return serializeTabs(tabs);
  }

  function scheduleSave() {
    editOccurredRef.current = true;
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    saveTimeoutRef.current = setTimeout(() => {
      saveTimeoutRef.current = null;
      const text = serializeNote();
      void invoke('write_note', { path, content: text }).then(() => {
        lastSyncedContentRef.current = text;
      });
    }, AUTOSAVE_DELAY_MS);
  }

  /** Stashes the live view's state into the active tab's slot, so it survives a swap. */
  function commitActiveTab() {
    const view = viewRef.current;
    if (!view) return;
    tabsRef.current = tabsRef.current.map((tab, index) =>
      index === activeTabRef.current
        ? { ...tab, state: view.state, scrollPos: view.lineBlockAtHeight(view.scrollDOM.scrollTop).from }
        : tab,
    );
  }

  function showTab(index: number) {
    const view = viewRef.current;
    if (!view || index === activeTabRef.current || !tabsRef.current[index]) return;
    commitActiveTab();
    activeTabRef.current = index;
    setActiveTab(index);
    view.setState(tabsRef.current[index].state);
    fadeInTabContent(view);
    // setState bypasses the update listener, so what it feeds is refreshed by hand.
    useTocStore.getState().setHeadings(extractHeadings(view.state));
    cursorMoveRef.current?.(view.state);
    // Back to where this tab was last being read (a transaction, not a raw scrollTop write — see the restore on open).
    const scrollPos = Math.min(tabsRef.current[index].scrollPos, view.state.doc.length);
    view.dispatch({ effects: EditorView.scrollIntoView(scrollPos, { y: 'start' }) });
  }

  function addTab() {
    const makeState = makeStateRef.current;
    if (!makeState) return;
    commitActiveTab();
    const name = `Tab ${tabsRef.current.length + 1}`;
    tabsRef.current = [...tabsRef.current, { name, state: makeState(''), scrollPos: 0 }];
    setTabNames(tabsRef.current.map((tab) => tab.name));
    showTab(tabsRef.current.length - 1);
    viewRef.current?.focus();
    scheduleSave();
  }

  function renameTab(index: number, name: string) {
    const clean = sanitizeTabName(name);
    if (!clean || !tabsRef.current[index]) return;
    tabsRef.current = tabsRef.current.map((tab, i) => (i === index ? { ...tab, name: clean } : tab));
    setTabNames(tabsRef.current.map((tab) => tab.name));
    scheduleSave();
  }

  /** Moves a tab to a new position; the active tab stays active wherever it lands. */
  function reorderTab(from: number, to: number) {
    const moved = tabsRef.current[from];
    if (!moved || !tabsRef.current[to] || from === to) return;
    commitActiveTab();
    const activeTab = tabsRef.current[activeTabRef.current];
    const without = tabsRef.current.filter((_, i) => i !== from);
    tabsRef.current = [...without.slice(0, to), moved, ...without.slice(to)];
    activeTabRef.current = tabsRef.current.indexOf(activeTab);
    setTabNames(tabsRef.current.map((tab) => tab.name));
    setActiveTab(activeTabRef.current);
    scheduleSave();
  }

  function deleteTab(index: number) {
    const view = viewRef.current;
    if (!view || tabsRef.current.length < 2 || !tabsRef.current[index]) return;
    commitActiveTab();
    const remaining = tabsRef.current.filter((_, i) => i !== index);
    const nextActive = index < activeTabRef.current ? activeTabRef.current - 1 : Math.min(activeTabRef.current, remaining.length - 1);
    const deletedActive = index === activeTabRef.current;
    tabsRef.current = remaining;
    activeTabRef.current = nextActive;
    setTabNames(remaining.map((tab) => tab.name));
    setActiveTab(nextActive);
    if (deletedActive) {
      view.setState(remaining[nextActive].state);
      fadeInTabContent(view);
      useTocStore.getState().setHeadings(extractHeadings(view.state));
    }
    scheduleSave();
  }

  /** Re-reads tabs from changed-on-disk text. Same tab names → only the active tab's text is replaced through a
   *  transaction (keeping its undo history and cursor, as the pre-tabs reload did); any other shape rebuilds all tabs. */
  function applyExternalContent(raw: string) {
    const view = viewRef.current;
    const makeState = makeStateRef.current;
    if (!view || !makeState) return;
    const incoming = parseTabs(raw);
    const sameShape =
      incoming.length === tabsRef.current.length && incoming.every((tab, i) => tab.name === tabsRef.current[i].name);
    const nextActive = Math.min(activeTabRef.current, incoming.length - 1);
    tabsRef.current = incoming.map((tab) => ({ name: tab.name, state: makeState(tab.text), scrollPos: 0 }));
    activeTabRef.current = nextActive;
    setTabNames(incoming.map((tab) => tab.name));
    setActiveTab(nextActive);
    if (sameShape) {
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: incoming[nextActive].text },
        effects: refreshLinkChipsEffect.of(null),
      });
    } else {
      view.setState(tabsRef.current[nextActive].state);
      view.dispatch({ effects: refreshLinkChipsEffect.of(null) });
    }
    useTocStore.getState().setHeadings(extractHeadings(view.state));
  }

  useEffect(() => {
    let cancelled = false;
    let titleObserver: IntersectionObserver | null = null;

    async function mount() {
      const content = await invoke<string>('read_note', { path });
      if (cancelled || !containerRef.current) return;
      lastSyncedContentRef.current = content;

      // Coalesces a fast scroll gesture's flood of native `scroll` events
      // into at most one update per animation frame, rather than one per
      // event — both the active TOC anchor and the title's scroll-driven
      // prominence ride this same rAF.
      let scrollUpdateScheduled = false;
      function publishActiveAnchor(view: EditorView) {
        if (scrollUpdateScheduled) return;
        scrollUpdateScheduled = true;
        requestAnimationFrame(() => {
          scrollUpdateScheduled = false;
          const scrollTop = view.scrollDOM.scrollTop;
          const viewportMiddle = scrollTop + view.scrollDOM.clientHeight / 2;
          const pos = view.lineBlockAtHeight(viewportMiddle).from;
          useTocStore.getState().setActiveAnchorPos(pos);
        });
      }

      function makeState(text: string): EditorState {
        return EditorState.create({
          doc: text,
          extensions: [
            ...markdownSetup(vaultRoot, onNavigate, readOnly),
            titleSpacer,
            EditorView.updateListener.of((update) => {
              if (update.selectionSet) cursorMoveRef.current?.(update.state);
              if (update.docChanged) {
                scheduleSave();
                useTocStore.getState().setHeadings(extractHeadings(update.state));
              }
            }),
            EditorView.domEventHandlers({
              scroll: (_event, view) => {
                publishActiveAnchor(view);
                // Remembered position is per note, not per tab: only the first tab (where a note opens) feeds it.
                if (activeTabRef.current === 0) {
                  saveScrollPosition(path, view.lineBlockAtHeight(view.scrollDOM.scrollTop).from);
                }
              },
            }),
          ],
        });
      }

      makeStateRef.current = makeState;
      const parsedTabs = parseTabs(content);
      tabsRef.current = parsedTabs.map((tab) => ({ name: tab.name, state: makeState(tab.text), scrollPos: 0 }));
      activeTabRef.current = 0;
      setTabNames(parsedTabs.map((tab) => tab.name));
      setActiveTab(0);
      const state = tabsRef.current[0].state;

      // App.tsx remounts this whole component on every tab switch
      // (key={activePath}), which tears down and recreates the CodeMirror
      // view from scratch — so returning to a tab always starts at the top
      // unless the last position is restored here. This has to be the
      // documented `scrollTo` constructor option, not a post-construction
      // `view.scrollDOM.scrollTop = x`: a raw DOM write like that sits
      // outside CodeMirror's own transaction/update pipeline, so
      // hideSyntaxPlugin.ts's decorations (what hides `#`/`**`/list markers
      // and renders styled markdown) never reliably rebuild for the jumped-
      // to viewport — even a follow-up `requestMeasure()` call didn't force
      // it, which is why the note kept showing raw markdown source until an
      // unrelated click's real transaction resynced everything. `scrollTo`
      // instead seeds the *initial* view state itself, so the very first
      // render already has the right viewport and every plugin (including
      // hideSyntaxPlugin) builds its decorations for it from the start —
      // nothing to "catch up" after the fact.
      const restorePos = Math.min(getScrollPosition(path), state.doc.length);
      viewRef.current = new EditorView({
        state,
        parent: containerRef.current,
        scrollTo: EditorView.scrollIntoView(restorePos, { y: 'start' }),
      });
      viewRef.current.scrollDOM.prepend(titleHost);
      viewRef.current.scrollDOM.style.setProperty(TITLE_SPACER_HEIGHT_VAR, `${titleHost.offsetHeight}px`);
      viewRef.current.requestMeasure();
      // Drives the top-strip breadcrumb: the note name fades in there once this title scrolls away.
      titleObserver = new IntersectionObserver(
        ([entry]) => useTocStore.getState().setIsTitleVisible(entry.isIntersecting),
        { root: viewRef.current.scrollDOM },
      );
      if (titleRef.current) titleObserver.observe(titleRef.current);
      registerEditorView(path, viewRef.current);
      useTocStore.getState().setHeadings(extractHeadings(state));
      publishActiveAnchor(viewRef.current);
    }

    void mount();

    return () => {
      cancelled = true;
      // A pending debounced save must be flushed immediately, not dropped —
      // otherwise switching notes right after typing silently loses the edit.
      // But the file at `path` can have been renamed out from under us (this
      // editor's own title field, or a rename triggered elsewhere, e.g. the
      // sidebar — renameEngine.ts already flushes the live buffer to the old
      // path before renaming) — probe existence first so this can't
      // resurrect a stale duplicate at a filename that's deliberately gone.
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = null;
        if (viewRef.current) {
          const content = serializeNote();
          void invoke('read_note', { path })
            .then(() => invoke('write_note', { path, content }))
            .catch(() => {});
        }
      }
      titleObserver?.disconnect();
      useTocStore.getState().setIsTitleVisible(false);
      unregisterEditorView(path);
      viewRef.current?.destroy();
      viewRef.current = null;
      tabsRef.current = [];
      makeStateRef.current = null;
      useTocStore.getState().setHeadings([]);

      if (editOccurredRef.current) {
        void logUsageEvent(vaultRoot, {
          type: 'edit',
          path: toRelativePath(vaultRoot, path),
          title: titleFromPath(path),
        }).catch((error: unknown) => console.error('[usage] failed to log event', error));
      }
    };
  }, [path, vaultRoot, readOnly]);

  // Separate from the mount effect above on purpose: a vault-wide sync (some
  // other note created/renamed/edited) shouldn't remount this editor and
  // reset cursor/undo history — it just needs link chips to re-check their
  // resolution status, which this cheap effect-only transaction triggers
  // without touching the document itself.
  //
  // But when the sync is *this* note changing on disk without this editor's
  // own doing (e.g. edited via `claude` in the in-app terminal, or any other
  // external tool/process), the live buffer would otherwise sit stale until
  // the tab is closed and reopened — nothing else here ever re-reads the
  // file after the initial mount. So this also reloads from disk, but only
  // when the buffer is still exactly what was last synced (see
  // lastSyncedContentRef) — if the user has typed something that hasn't
  // autosaved yet, an external change is left alone rather than clobbering
  // their in-progress edit; it'll be picked up on the next sync once that
  // pending save flushes and the buffer goes clean again.
  useEffect(() => {
    let cancelled = false;

    void (async () => {
      const view = viewRef.current;
      if (!view) return;

      const onDisk = await invoke<string>('read_note', { path });
      if (cancelled || !viewRef.current) return;

      const current = serializeNote();
      if (onDisk !== current && current === lastSyncedContentRef.current) {
        applyExternalContent(onDisk);
        lastSyncedContentRef.current = onDisk;
      } else {
        view.dispatch({ effects: refreshLinkChipsEffect.of(null) });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [path, syncVersion]);

  return (
    <div className="relative flex h-full flex-col">
      {!readOnly && (
        <FormatToolbar
          notePath={path}
          getView={() => viewRef.current}
          onInsertImage={() => {
            const view = viewRef.current;
            if (view) void pickAndInsertImage(view, vaultRoot);
          }}
          onAddTab={addTab}
        />
      )}
      <TocDots activePath={path} />
      {createPortal(
        <div
          className="mx-auto"
          style={{
            // Same thin-pane gutter as .cm-content (theme.ts), so the title keeps lining up with the body.
            maxWidth: 'min(var(--width-content-max), calc(100% - 2 * var(--space-toc-gutter) - 2 * var(--tab-column-shift, 0px)))',
            transition: 'var(--transition-content-width)',
            // Same shift as .cm-content beside the tab column.
            position: 'relative',
            left: 'var(--tab-column-shift, 0px)',
            padding: 'var(--space-content-md) var(--space-content-lg) var(--space-content-sm)',
            fontFamily: 'var(--font-family)',
          }}
        >
          <textarea
            ref={titleRef}
            rows={1}
            value={titleValue}
            onChange={handleTitleChange}
            onKeyDown={handleTitleKeyDown}
            onBlur={() => void commitTitle()}
            readOnly={readOnly}
            placeholder="untitled"
            aria-label="Note title (renames the file)"
            className={`block w-full resize-none overflow-hidden rounded-row border-0 border-b-2 border-transparent bg-transparent font-bold text-fg-prominent outline-none transition-colors duration-panel ease-panel focus:border-subtle ${
              readOnly ? '' : 'hover:bg-border-subtle'
            }`}
            style={{
              fontSize: 'var(--font-size-note-title)',
              lineHeight: 1.2,
              letterSpacing: '-0.01em',
              padding: 'var(--space-chrome-xs) var(--space-chrome-md)',
              // Pulled left so the text (not the hover box) starts where body/heading text does.
              marginLeft: `calc(${LINE_TEXT_INSET_PX} - var(--space-chrome-md))`,
            }}
          />
          {meta && metaParts(meta).length > 0 && (
            <p
              className="text-xs text-fg-faint"
              // Lines up with body text (and so with the title's text).
              style={{ paddingLeft: LINE_TEXT_INSET_PX }}
            >
              {metaParts(meta).join(' · ')}
            </p>
          )}
        </div>,
        titleHost,
      )}
      <div
        ref={paneRef}
        className="relative flex min-h-0 flex-1"
        // Inherited by the text column and title (their maxWidth formula), so they narrow to fit the tabs.
        style={
          tabNames.length > 1 && isTabColumnBeside
            ? ({ '--tab-column-shift': `${TAB_COLUMN_WIDTH_PX / 2}px` } as React.CSSProperties)
            : undefined
        }
      >
        {tabNames.length > 1 && (
          // Wide pane: floats in the margin hugging the left edge of the centered text, so the text stays
          // lined up with the title. Narrow pane (sidebars open, PDF side-by-side): no room there, so it tucks
          // into the pane's left edge as a drawer with only its right edge peeking out; hover (or keyboard
          // focus, e.g. while renaming) slides it out over the text. Peek = 18px: the strip's 8px right margin + a
          // sliver of the box.
          <div
            className={
              isTabColumnBeside
                ? 'absolute inset-y-0 z-10'
                : 'absolute left-0 top-0 z-20 flex flex-col transition-[translate] duration-panel ease-panel [translate:calc(18px-100%)_0] focus-within:[translate:0_0] hover:[translate:0_0] motion-reduce:transition-none'
            }
            style={
              isTabColumnBeside
                ? { right: `calc(50% + ${CONTENT_WIDTH} / 2 - var(--tab-column-shift, 0px))`, width: TAB_COLUMN_WIDTH_PX }
                : { width: TAB_COLUMN_WIDTH_PX, maxHeight: '100%' }
            }
          >
            <NoteTabStrip
              names={tabNames}
              activeIndex={activeTab}
              readOnly={readOnly}
              onSelect={showTab}
              onRename={renameTab}
              onDelete={deleteTab}
              onAdd={addTab}
              onReorder={reorderTab}
            />
          </div>
        )}
        <div ref={containerRef} className="min-h-0 min-w-0 flex-1 overflow-y-auto" />
      </div>
    </div>
  );
}
