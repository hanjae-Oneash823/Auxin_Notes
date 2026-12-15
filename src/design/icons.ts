// Icon size scale (px) — the only sizes a Phosphor icon may use: `size={ICON_SIZE.md}`.
// Phosphor takes a number prop, so this lives in TS rather than tokens.css.
// Need a size between two steps? Pick one — don't add a step.
export const ICON_SIZE = {
  xs: 10, // disclosure carets, inline glyphs in dense rows
  sm: 12, // row and menu icons
  md: 14, // default: buttons, toolbar, nav
  lg: 16, // card headers, prominent actions
  xl: 20, // empty states, panel heroes
  '2xl': 28, // first-run / splash
} as const;
