/** Shared text/select input styling for the planner's forms. */
export const FIELD_CLASS =
  'w-full rounded-tab border border-border-subtle bg-bg-packet px-2.5 py-1.5 text-fg-prominent outline-none transition-colors duration-panel ease-panel placeholder:text-fg-faint focus:border-border-strong';

/** The flat background every dashboard panel sits on. */
export const PANEL_BACKGROUND = 'var(--color-dashboard-card-bg)';
/** A card's selected / hovered fill: opaque (page background nudged toward the text color), as on the dashboard's task cards. */
export const CARD_FILL_CLASS = 'bg-[color-mix(in_srgb,var(--color-bg)_92%,var(--color-fg)_8%)]';
export const CARD_HOVER_FILL_CLASS = 'hover:bg-[color-mix(in_srgb,var(--color-bg)_92%,var(--color-fg)_8%)]';

/** The dashboard's card surface (sprint cards, task rows): a filled dark grey, no border. */
export const CARD_SURFACE_CLASS = 'rounded-[7px] bg-[#212125] [[data-theme=light]_&]:bg-bg-packet-card';
/** A card lifted by a drag: one step lighter. */
export const CARD_DRAG_BACKGROUND = 'var(--color-packet-active-bg)';

/** Small pill button; pair with CHIP_ON / CHIP_OFF for toggles. */
export const CHIP_BASE = 'rounded-tab border px-2 py-0.5 transition-colors duration-panel ease-panel';
export const CHIP_ON = 'border-border-strong bg-border-subtle text-fg-prominent';
export const CHIP_OFF = 'border-border-subtle text-fg-muted hover:text-fg-prominent';

/** Below twice this width (plus the gap) a two-up card grid stacks one per row. */
const CARD_MIN_PX = 200;
/** Card grid for sprints and tasks (with `grid gap-1.5`): at most two per row, since each column is at least
 *  half the width, dropping to one column below CARD_MIN_PX. */
export const TWO_UP_GRID_STYLE = { gridTemplateColumns: `repeat(auto-fit, minmax(max(${CARD_MIN_PX}px, calc(50% - 0.375rem)), 1fr))` } as const;
