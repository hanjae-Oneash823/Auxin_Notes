import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Check } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { workspaceTint } from './workspaces';

/** Same easing as the app's other floating chrome (ContextMenu.tsx). */
const MENU_EASE = [0.22, 1, 0.36, 1] as const;
const MENU_OPEN_S = 0.16;
const MENU_CLOSE_S = 0.09;
/** How strongly the current row is washed in its workspace color. */
const CURRENT_ROW_TINT_PERCENT = 22;

export interface WorkspaceMenuProps {
  /** Top-left corner of the panel (viewport px); null = closed. */
  anchor: { x: number; y: number } | null;
  names: string[];
  current: string;
  colors: Record<string, string | null>;
  onSelect: (name: string) => void;
  onClose: () => void;
}

/** Arc-style space tile: a small rounded square in the workspace's color
 *  carrying its initial. No color = a neutral tile. */
function WorkspaceTile({ name, color }: { name: string; color: string | null }) {
  return (
    <span
      aria-hidden="true"
      className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] font-semibold uppercase ${
        color ? 'text-white' : 'bg-border-subtle text-fg-muted'
      }`}
      style={{
        fontSize: 'var(--font-size-2xs)',
        background: color ? `linear-gradient(135deg, oklch(from ${color} calc(l + 0.08) c h), ${color})` : undefined,
      }}
    >
      {name.slice(0, 1)}
    </span>
  );
}

/** Floating list of workspaces under the brand mark: a frosted rounded panel
 *  with one pill row per workspace, the current one washed in its color.
 *  Arrow keys move, Enter picks, Escape or a click outside closes. */
export function WorkspaceMenu({ anchor, names, current, colors, onSelect, onClose }: WorkspaceMenuProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [focusIndex, setFocusIndex] = useState(0);
  const isOpen = anchor !== null;

  // Start keyboard focus on the current workspace each time it opens.
  useEffect(() => {
    if (!isOpen) return;
    setFocusIndex(Math.max(0, names.indexOf(current)));
    panelRef.current?.focus();
  }, [isOpen, names, current]);

  useEffect(() => {
    if (!isOpen) return;
    const closeOnOutside = (event: PointerEvent) => {
      if (!panelRef.current?.contains(event.target as Node)) onClose();
    };
    document.addEventListener('pointerdown', closeOnOutside);
    return () => document.removeEventListener('pointerdown', closeOnOutside);
  }, [isOpen, onClose]);

  function pick(name: string) {
    onClose();
    if (name !== current) onSelect(name);
  }

  function handleKeyDown(event: ReactKeyboardEvent) {
    const last = names.length - 1;
    if (event.key === 'Escape') onClose();
    else if (event.key === 'ArrowDown') setFocusIndex((index) => (index >= last ? 0 : index + 1));
    else if (event.key === 'ArrowUp') setFocusIndex((index) => (index <= 0 ? last : index - 1));
    else if (event.key === 'Enter' && names[focusIndex]) pick(names[focusIndex]);
    else return;
    event.preventDefault();
  }

  // Portaled: the window chrome strip is pointer-events-none, which the panel would inherit.
  return createPortal(
    <AnimatePresence>
      {anchor && (
        <motion.div
          ref={panelRef}
          role="menu"
          aria-label="workspaces"
          tabIndex={-1}
          onKeyDown={handleKeyDown}
          initial={{ opacity: 0, scale: 0.96, y: -4 }}
          animate={{ opacity: 1, scale: 1, y: 0, transition: { duration: MENU_OPEN_S, ease: MENU_EASE } }}
          exit={{ opacity: 0, scale: 0.97, y: -2, transition: { duration: MENU_CLOSE_S, ease: 'easeIn' } }}
          className="fixed z-50 flex w-56 origin-top-left flex-col gap-0.5 rounded-[10px] border border-border-subtle p-1 outline-none backdrop-blur-xl"
          style={{
            left: anchor.x,
            top: anchor.y,
            background: 'color-mix(in srgb, var(--color-packet-card-bg) 88%, transparent)',
            boxShadow: 'var(--shadow-float)',
          }}
        >
          <span className="px-2 pb-0.5 pt-1 text-fg-faint" style={{ fontSize: 'var(--font-size-2xs)', fontWeight: 600 }}>
            Workspaces
          </span>
          {names.map((name, index) => {
            const isCurrent = name === current;
            const color = colors[name] ?? null;
            const isFocused = index === focusIndex;
            return (
              <button
                key={name}
                type="button"
                role="menuitem"
                onClick={() => pick(name)}
                onMouseEnter={() => setFocusIndex(index)}
                className={`flex h-8 w-full items-center gap-2.5 rounded-[7px] px-2 text-left transition-colors duration-panel ease-panel ${
                  isCurrent ? 'text-fg-prominent' : 'text-fg-muted'
                } ${isFocused && !isCurrent ? 'bg-bg-packet-active text-fg-prominent' : ''}`}
                style={
                  isCurrent
                    ? { backgroundColor: workspaceTint(color, CURRENT_ROW_TINT_PERCENT) ?? 'var(--color-packet-active-bg)' }
                    : undefined
                }
              >
                <WorkspaceTile name={name} color={color} />
                <span className="min-w-0 flex-1 truncate font-medium" style={{ fontSize: 'var(--font-size-sm)' }}>
                  {name}
                </span>
                {isCurrent && <Check size={ICON_SIZE.sm} weight="bold" className="shrink-0 text-fg-muted" />}
              </button>
            );
          })}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
