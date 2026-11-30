/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        background: 'hsl(var(--background) / <alpha-value>)',
        foreground: 'hsl(var(--foreground) / <alpha-value>)',
        card: 'hsl(var(--card) / <alpha-value>)',
        'card-foreground': 'hsl(var(--card-foreground) / <alpha-value>)',
        popover: 'hsl(var(--popover) / <alpha-value>)',
        'popover-foreground': 'hsl(var(--popover-foreground) / <alpha-value>)',
        primary: 'hsl(var(--primary) / <alpha-value>)',
        'primary-foreground': 'hsl(var(--primary-foreground) / <alpha-value>)',
        secondary: 'hsl(var(--secondary) / <alpha-value>)',
        'secondary-foreground': 'hsl(var(--secondary-foreground) / <alpha-value>)',
        muted: 'hsl(var(--muted) / <alpha-value>)',
        'muted-foreground': 'hsl(var(--muted-foreground) / <alpha-value>)',
        accent: 'hsl(var(--accent) / <alpha-value>)',
        'accent-foreground': 'hsl(var(--accent-foreground) / <alpha-value>)',
        destructive: 'hsl(var(--destructive) / <alpha-value>)',
        'destructive-foreground': 'hsl(var(--destructive-foreground) / <alpha-value>)',
        border: 'hsl(var(--border) / <alpha-value>)',
        input: 'hsl(var(--input) / <alpha-value>)',
        ring: 'hsl(var(--ring) / <alpha-value>)',
        // Connection family tokens (theme-aware, no per-item overrides)
        'connection-text': 'hsl(var(--connection-text) / <alpha-value>)',
        'connection-numeric': 'hsl(var(--connection-numeric) / <alpha-value>)',
        'connection-structured': 'hsl(var(--connection-structured) / <alpha-value>)',
        'connection-collection': 'hsl(var(--connection-collection) / <alpha-value>)',
        'connection-unknown': 'hsl(var(--connection-unknown) / <alpha-value>)',
        // Condition badge tokens
        'condition-badge-background': 'hsl(var(--condition-badge-background) / <alpha-value>)',
        'condition-badge-foreground': 'hsl(var(--condition-badge-foreground) / <alpha-value>)',
        // Status tokens
        'status-idle': 'hsl(var(--status-idle) / <alpha-value>)',
        'status-queued': 'hsl(var(--status-queued) / <alpha-value>)',
        'status-running': 'hsl(var(--status-running) / <alpha-value>)',
        'status-completed': 'hsl(var(--status-completed) / <alpha-value>)',
        'status-failed': 'hsl(var(--status-failed) / <alpha-value>)',
        'status-waiting': 'hsl(var(--status-waiting) / <alpha-value>)',
        'status-retrying': 'hsl(var(--status-retrying) / <alpha-value>)',
        'status-skipped': 'hsl(var(--status-skipped) / <alpha-value>)',
        // Canvas tokens
        'canvas-grid': 'hsl(var(--canvas-grid) / <alpha-value>)',
        'canvas-selection': 'hsl(var(--canvas-selection) / <alpha-value>)',
        'canvas-minimap': 'hsl(var(--canvas-minimap) / <alpha-value>)',
      },
      borderRadius: {
        radius: 'var(--radius)',
      },
    },
  },
  plugins: [],
}
