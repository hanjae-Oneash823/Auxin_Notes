import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { flushSync } from "react-dom";
import { Plus, X } from "@phosphor-icons/react";
import { ICON_SIZE } from "../design/icons";
import { ACTIVE_TAB_FILL, useTabDrag } from "./useTabDrag";

/** Add/delete tab animation length — close to the panel easing duration, short enough not to slow typing. */
const TAB_ENTER_EXIT_MS = 200;
/** Length of the highlight's squish when switching tabs. */
const TAB_SQUISH_MS = 240;

function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Where the sliding active-tab highlight sits, in the tablist's own coordinates. */
interface HighlightBox {
  top: number;
  height: number;
}

interface NoteTabStripProps {
  names: readonly string[];
  activeIndex: number;
  readOnly: boolean;
  onSelect: (index: number) => void;
  onRename: (index: number, name: string) => void;
  onDelete: (index: number) => void;
  onAdd: () => void;
  /** Moves the tab at `from` to position `to`. */
  onReorder: (from: number, to: number) => void;
}

/** The note's tabs as a narrow column beside the text. Double-click renames; × asks twice before deleting a tab and its text. */
export function NoteTabStrip({
  names,
  activeIndex,
  readOnly,
  onSelect,
  onRename,
  onDelete,
  onAdd,
  onReorder,
}: NoteTabStripProps) {
  const [renamingIndex, setRenamingIndex] = useState<number | null>(null);
  const [pendingDeleteIndex, setPendingDeleteIndex] = useState<number | null>(
    null,
  );
  const tabRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [highlight, setHighlight] = useState<HighlightBox | null>(null);
  // The first placement snaps; only later moves slide (otherwise it sweeps in from the left edge on open).
  const hasPlacedRef = useRef(false);

  // Re-measured on rename/add/delete too, since any of those shifts or resizes the active tab.
  useLayoutEffect(() => {
    const tab = tabRefs.current[activeIndex];
    if (!tab) return;
    const measure = () => setHighlight({ top: tab.offsetTop, height: tab.offsetHeight });
    measure();
    // Also follow later size changes (a tab above re-wrapping, the delete collapse settling), which no prop
    // change reports — a stale measure left the highlight taller than its tab after deleting one.
    const observer = new ResizeObserver(measure);
    observer.observe(tab);
    if (listRef.current) observer.observe(listRef.current);
    return () => observer.disconnect();
  }, [activeIndex, names, renamingIndex]);

  useLayoutEffect(() => {
    if (highlight) hasPlacedRef.current = true;
  }, [highlight]);

  // New tabs are always appended, so growth means the last tab just arrived. Starts at the mount-time count
  // so tabs that already exist when the strip appears don't animate.
  const prevCountRef = useRef(names.length);
  useLayoutEffect(() => {
    const isAdded = names.length > prevCountRef.current;
    prevCountRef.current = names.length;
    const tab = tabRefs.current[names.length - 1];
    if (!isAdded || !tab || prefersReducedMotion()) return;
    tab.animate(
      [
        { opacity: 0, transform: "translateX(-6px)" },
        { opacity: 1, transform: "none" },
      ],
      { duration: TAB_ENTER_EXIT_MS, easing: "ease-out" },
    );
  }, [names.length]);

  // Collapses the tab, then deletes it. The highlight fades out meanwhile rather than sitting at the old
  // size, and fades back in on whichever tab becomes active.
  const [deletingIndex, setDeletingIndex] = useState<number | null>(null);
  // A collapse that finishes after the strip unmounted (note switched mid-animation) must not delete anything.
  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const listRef = useRef<HTMLDivElement | null>(null);
  const highlightRef = useRef<HTMLDivElement | null>(null);

  // Switching tabs: the highlight jumps straight to the new tab and lands with a small horizontal stretch
  // (instead of sliding). Animates left/right (resting at inset-x-1.5 = 6px) rather than scale: a scale animation
  // makes WebKit composite the highlight, and the tab label blinked out while that layer was created.
  const prevActiveRef = useRef(activeIndex);
  useLayoutEffect(() => {
    const isSwitch = prevActiveRef.current !== activeIndex;
    prevActiveRef.current = activeIndex;
    const highlight = highlightRef.current;
    if (!isSwitch || !highlight || prefersReducedMotion()) return;
    highlight.animate(
      [
        { left: "12px", right: "12px" },
        { left: "4px", right: "4px", offset: 0.55 },
        { left: "6px", right: "6px" },
      ],
      { duration: TAB_SQUISH_MS, easing: "ease-out" },
    );
  }, [activeIndex]);
  const { startDrag, shouldSuppressClick } = useTabDrag({
    listRef,
    tabRefs,
    highlightRef,
    names,
    activeIndex,
    isEnabled: !readOnly && renamingIndex === null && deletingIndex === null,
    durationMs: TAB_ENTER_EXIT_MS,
    onReorder,
  });

  function deleteWithAnimation(index: number) {
    if (deletingIndex !== null) return;
    const tab = tabRefs.current[index];
    if (!tab || prefersReducedMotion()) {
      onDelete(index);
      return;
    }
    setDeletingIndex(index);
    const collapse = tab.animate(
      [
        {
          opacity: 1,
          height: `${tab.offsetHeight}px`,
          paddingTop: getComputedStyle(tab).paddingTop,
          paddingBottom: getComputedStyle(tab).paddingBottom,
        },
        { opacity: 0, height: "0px", paddingTop: "0px", paddingBottom: "0px" },
      ],
      { duration: TAB_ENTER_EXIT_MS, easing: "ease-in", fill: "forwards" },
    );
    collapse.finished
      .catch(() => undefined)
      .then(() => {
        if (!isMountedRef.current) return;
        // Render the removal synchronously before dropping the collapsed style, or the deleted tab
        // could flash back at full width for a frame.
        flushSync(() => {
          setDeletingIndex(null);
          onDelete(index);
        });
        collapse.cancel();
      });
  }

  function commitRename(index: number, value: string) {
    setRenamingIndex(null);
    if (value.trim()) onRename(index, value);
  }

  function handleRenameKey(
    event: KeyboardEvent<HTMLInputElement>,
    index: number,
  ) {
    if (event.key === "Enter") commitRename(index, event.currentTarget.value);
    else if (event.key === "Escape") setRenamingIndex(null);
  }

  return (
    // A narrow boxed column beside the editor text. The active fill is one shared element that slides between tabs.
    <div
      className="group/tabs ml-4 mr-2 flex max-h-full min-h-0 flex-col gap-1 pb-3"
      style={{ paddingTop: "var(--space-content-md)" }}
    >
      <div
        ref={listRef}
        role="tablist"
        aria-orientation="vertical"
        // A box like the planner's: hugs its tabs, scrolls once taller than the pane. A shade darker than a card.
        // While a tab collapses, the (hidden) highlight still sits at the old spot past the shrinking content,
        // which flashed a scrollbar — so no scrolling until the delete settles.
        className={`relative flex min-h-0 flex-col gap-1 rounded-tab border border-border-subtle p-1.5 ${
          deletingIndex !== null ? "overflow-hidden" : "overflow-y-auto"
        }`}
        style={{
          background:
            "color-mix(in srgb, var(--color-packet-card-bg) 55%, var(--color-bg))",
        }}
      >
        {/* Same mono, tracked label + count as the app's section headings. */}
        <div
          aria-hidden
          className="mb-1 flex items-center justify-between px-2 text-fg-faint"
          style={{
            fontFamily: "var(--font-family-mono)",
            fontSize: "var(--font-size-2xs)",
            letterSpacing: "var(--letter-spacing-label)",
            textTransform: "uppercase",
          }}
        >
          <span>Tabs</span>
          <span>{names.length}</span>
        </div>
        {highlight && (
          <div
            ref={highlightRef}
            aria-hidden
            className={`pointer-events-none absolute inset-x-1.5 top-0 z-0 rounded-[6px] motion-reduce:transition-none ${
              deletingIndex !== null ? "opacity-0" : ""
            } ${
              hasPlacedRef.current
                ? "transition-opacity duration-panel ease-panel"
                : ""
            }`}
            style={{
              background: ACTIVE_TAB_FILL,
              transform: `translateY(${highlight.top}px)`,
              height: highlight.height,
            }}
          />
        )}
        {names.map((name, index) => {
          const isActive = index === activeIndex;
          return (
            <div
              key={index}
              ref={(element) => {
                tabRefs.current[index] = element;
              }}
              role="tab"
              aria-selected={isActive}
              onPointerDown={(event) => startDrag(index, event)}
              className={`group relative z-[1] flex shrink-0 cursor-default select-none items-center gap-1.5 rounded-[6px] px-2 py-1 font-medium transition-colors duration-panel ease-panel ${
                isActive
                  ? "text-fg"
                  : "text-fg-muted hover:bg-border-subtle hover:text-fg-prominent"
              }`}
              style={{ fontSize: "var(--font-size-md)" }}
              onClick={() => {
                if (shouldSuppressClick()) return;
                setPendingDeleteIndex(null);
                onSelect(index);
              }}
              onDoubleClick={() => {
                if (!readOnly) setRenamingIndex(index);
              }}
            >
              {renamingIndex === index ? (
                <input
                  autoFocus
                  defaultValue={name}
                  onBlur={(event) =>
                    commitRename(index, event.currentTarget.value)
                  }
                  onKeyDown={(event) => handleRenameKey(event, index)}
                  className="w-full min-w-0 bg-transparent outline-none"
                />
              ) : (
                // The clamp lives on an inner block, not the flex item itself: WebKit sized a flex-item
                // -webkit-box at its min-content width (one word per line), leaving the tab two lines tall.
                <span className="min-w-0 flex-1" title={name}>
                  <span className="line-clamp-2 break-words">{name}</span>
                </span>
              )}
              {!readOnly && isActive && renamingIndex !== index && (
                <button
                  type="button"
                  title={
                    pendingDeleteIndex === index
                      ? "Click again to delete this tab and its text"
                      : "Delete tab"
                  }
                  onClick={(event) => {
                    event.stopPropagation();
                    if (pendingDeleteIndex === index) {
                      setPendingDeleteIndex(null);
                      deleteWithAnimation(index);
                    } else {
                      setPendingDeleteIndex(index);
                    }
                  }}
                  onBlur={() => setPendingDeleteIndex(null)}
                  className={
                    pendingDeleteIndex === index
                      ? "shrink-0 text-accent-link-broken"
                      : "shrink-0 opacity-40 hover:opacity-100"
                  }
                >
                  <X
                    size={ICON_SIZE.xs}
                    weight={pendingDeleteIndex === index ? "bold" : "regular"}
                  />
                </button>
              )}
            </div>
          );
        })}
      </div>
      {!readOnly && (
        <button
          type="button"
          title="Add tab"
          aria-label="Add tab"
          onClick={onAdd}
          // Hidden until the pointer is over the column (or it has keyboard focus).
          className="flex w-fit shrink-0 items-center rounded-[6px] p-1.5 text-fg-faint opacity-0 transition-[opacity,color,background-color] duration-panel ease-panel hover:bg-border-subtle hover:text-fg-prominent focus-visible:opacity-100 group-hover/tabs:opacity-100"
        >
          <Plus size={ICON_SIZE.sm} />
        </button>
      )}
    </div>
  );
}
