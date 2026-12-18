/* GENERATED from design/kernel/tokens.json — DO NOT EDIT. Run: pnpm design:gen */
export const v5ColorTokens = {
  "bg": {
    "light": "oklch(0.985 0.004 85)",
    "dark": "oklch(0.145 0.008 260)"
  },
  "bg-sidebar": {
    "light": "oklch(0.965 0.005 85)",
    "dark": "oklch(0.175 0.009 260)"
  },
  "bg-elevated": {
    "light": "oklch(1 0 0)",
    "dark": "oklch(0.205 0.010 260)"
  },
  "bg-hover": {
    "light": "oklch(0.22 0.006 260 / 0.04)",
    "dark": "oklch(0.92 0.004 260 / 0.05)"
  },
  "bg-selected": {
    "light": "oklch(0.22 0.006 260 / 0.06)",
    "dark": "oklch(0.92 0.004 260 / 0.08)"
  },
  "text": {
    "light": "oklch(0.22 0.006 260)",
    "dark": "oklch(0.92 0.004 260)"
  },
  "text-secondary": {
    "light": "oklch(0.22 0.006 260 / 0.7)",
    "dark": "oklch(0.92 0.004 260 / 0.7)"
  },
  "text-tertiary": {
    "light": "oklch(0.22 0.006 260 / 0.62)",
    "dark": "oklch(0.92 0.004 260 / 0.58)"
  },
  "text-disabled": {
    "light": "oklch(0.22 0.006 260 / 0.3)",
    "dark": "oklch(0.92 0.004 260 / 0.3)"
  },
  "border": {
    "light": "oklch(0.22 0.006 260 / 0.08)",
    "dark": "oklch(0.92 0.004 260 / 0.08)"
  },
  "border-strong": {
    "light": "oklch(0.22 0.006 260 / 0.12)",
    "dark": "oklch(0.92 0.004 260 / 0.12)"
  },
  "border-input": {
    "light": "oklch(0.22 0.006 260 / 0.14)",
    "dark": "oklch(0.92 0.004 260 / 0.14)"
  },
  "primary": {
    "light": "oklch(0.22 0.006 260)",
    "dark": "oklch(0.92 0.004 260)"
  },
  "primary-fg": {
    "light": "oklch(1 0 0)",
    "dark": "oklch(0.145 0.008 260)"
  },
  "accent": {
    "light": "oklch(0.55 0.16 255)",
    "dark": "oklch(0.72 0.13 255)"
  },
  "ring": {
    "light": "oklch(0.55 0.16 255)",
    "dark": "oklch(0.72 0.13 255)"
  },
  "danger": {
    "light": "oklch(0.55 0.16 25)",
    "dark": "oklch(0.70 0.14 25)"
  },
  "success": {
    "light": "oklch(0.52 0.11 155)",
    "dark": "oklch(0.72 0.11 155)"
  },
  "warning": {
    "light": "oklch(0.62 0.14 75)",
    "dark": "oklch(0.76 0.12 75)"
  },
  "info": {
    "light": "oklch(0.55 0.13 235)",
    "dark": "oklch(0.72 0.11 235)"
  }
} as const

export type V5ColorToken = keyof typeof v5ColorTokens
