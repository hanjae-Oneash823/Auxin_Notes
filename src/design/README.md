# Auxin design rules

One place decides how things look. Components consume; they never invent values.

| What | Source of truth | Use it as |
|---|---|---|
| Colors, surfaces, borders, spacing, radius, motion | `tokens.css` | Tailwind (`bg-bg-panel`, `text-fg-muted`, `border-border-subtle`) or `var(--…)` |
| Font size (UI) | `tokens.css` `--font-size-{2xs,xs,sm,md,lg,xl,2xl}` | `text-sm` … or `fontSize: 'var(--font-size-sm)'` |
| Font size (editor body) | `--font-size-base` (user setting) | `text-base` |
| Font families | `tokens.css` `--font-family*`, choices in `fontOptions.ts` | `font-sans` / `font-mono` |
| Icon size | `icons.ts` `ICON_SIZE` | `<Gear size={ICON_SIZE.md} />` |
| Shared UI pieces | `src/ui/` | import from there; don't re-build a dialog/menu/tooltip/badge in a feature folder |

## Rules

1. **No literal sizes.** Between two steps? Pick one. Don't add a step without a reason that covers the whole app.
2. **No raw hex/rgba in components.** Add a token, then use it.
3. **A piece used in 2+ features lives in `src/ui/`.** Feature-only pieces stay in the feature folder.
4. `npm run check:design` fails on literal font/icon sizes. Run it before committing.

Type scale roles: `2xs` badges · `xs` meta/captions/status bar · `sm` rows/menus/buttons · `md` primary UI text · `lg` card titles · `xl` page titles · `2xl` display numbers.
