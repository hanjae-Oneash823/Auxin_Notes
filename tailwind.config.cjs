/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: ['class'],
  theme: {
    extend: {
      colors: {
        bg: {
          DEFAULT: 'var(--color-bg)',
          chrome: 'var(--color-chrome-bg)',
          panel: 'var(--color-panel-bg)',
          packet: 'var(--color-packet-bg)',
          'dashboard-card': 'var(--color-dashboard-card-bg)',
          'packet-card': 'var(--color-packet-card-bg)',
          'packet-active': 'var(--color-packet-active-bg)',
          footer: 'var(--color-footer-bg)',
          titlebar: 'var(--color-titlebar-bg)',
          toolbar: 'var(--color-toolbar-bg)',
        },
        fg: {
          DEFAULT: 'var(--fg-full)',
          faint: 'var(--fg-faint)',
          muted: 'var(--fg-muted)',
          prominent: 'var(--fg-prominent)',
          footer: 'var(--color-footer-fg)',
          'footer-prominent': 'var(--color-footer-fg-prominent)',
        },
        border: {
          subtle: 'var(--border-subtle)',
          DEFAULT: 'var(--border-default)',
          strong: 'var(--border-strong)',
        },
        accent: {
          link: 'var(--accent-link)',
          lab: 'var(--accent-lab)',
          'link-broken': 'var(--accent-link-broken)',
          tag: 'var(--accent-tag)',
          'status-dot': 'var(--accent-status-dot)',
          caret: 'var(--accent-caret)',
          'neon-green': 'var(--accent-neon-green)',
        },
      },
      fontFamily: {
        sans: ['var(--font-family)'],
        mono: ['var(--font-family-mono)'],
        brand: ['var(--font-family-brand)'],
      },
      // UI type scale — see tokens.css. `base` is the user-adjustable editor size.
      fontSize: {
        base: 'var(--font-size-base)',
        '2xs': 'var(--font-size-2xs)',
        xs: 'var(--font-size-xs)',
        sm: 'var(--font-size-sm)',
        md: 'var(--font-size-md)',
        lg: 'var(--font-size-lg)',
        xl: 'var(--font-size-xl)',
        '2xl': 'var(--font-size-2xl)',
      },
      letterSpacing: {
        label: 'var(--letter-spacing-label)',
        menu: 'var(--letter-spacing-menu)',
      },
      width: {
        rail: 'var(--width-rail)',
      },
      transitionTimingFunction: {
        panel: 'var(--ease-panel)',
      },
      transitionDuration: {
        panel: 'var(--duration-panel)',
      },
    },
    // System law: no border-radius anywhere except circular status dots.
    // Replaced (not extended) so no component can reach for a scale value
    // (rounded-md, rounded-lg, ...) that shouldn't exist in this app.
    borderRadius: {
      none: 'var(--radius-none)',
      full: 'var(--radius-full)',
      // Exception to the system law above — see tokens.css's own comment
      // on `--radius-sticky` for why.
      sticky: 'var(--radius-sticky)',
      panel: 'var(--radius-panel)',
      row: 'var(--radius-row)',
      tab: 'var(--radius-tab)',
      chat: 'var(--radius-chat)',
    },
  },
  plugins: [],
};
