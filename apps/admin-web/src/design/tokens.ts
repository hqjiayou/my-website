/* GENERATED from design/kernel/tokens.json — DO NOT EDIT. Run: pnpm design:gen */
export const v5ColorTokens = {
  "bg": {
    "light": "rgb(255 255 255)",
    "dark": "rgb(15 16 17)"
  },
  "bg-sidebar": {
    "light": "rgb(249 249 250)",
    "dark": "rgb(20 21 22)"
  },
  "bg-elevated": {
    "light": "rgb(255 255 255)",
    "dark": "rgb(26 27 30)"
  },
  "bg-hover": {
    "light": "rgb(0 0 0 / 0.04)",
    "dark": "rgb(255 255 255 / 0.05)"
  },
  "bg-selected": {
    "light": "rgb(0 0 0 / 0.06)",
    "dark": "rgb(255 255 255 / 0.08)"
  },
  "text": {
    "light": "rgb(28 29 31)",
    "dark": "rgb(230 230 231)"
  },
  "text-secondary": {
    "light": "rgb(28 29 31 / 0.7)",
    "dark": "rgb(230 230 231 / 0.70)"
  },
  "text-tertiary": {
    "light": "rgb(28 29 31 / 0.62)",
    "dark": "rgb(230 230 231 / 0.58)"
  },
  "text-disabled": {
    "light": "rgb(28 29 31 / 0.3)",
    "dark": "rgb(230 230 231 / 0.3)"
  },
  "border": {
    "light": "rgb(0 0 0 / 0.08)",
    "dark": "rgb(255 255 255 / 0.08)"
  },
  "border-strong": {
    "light": "rgb(0 0 0 / 0.12)",
    "dark": "rgb(255 255 255 / 0.12)"
  },
  "border-input": {
    "light": "rgb(0 0 0 / 0.14)",
    "dark": "rgb(255 255 255 / 0.14)"
  },
  "primary": {
    "light": "rgb(28 29 31)",
    "dark": "rgb(230 230 231)"
  },
  "primary-fg": {
    "light": "rgb(255 255 255)",
    "dark": "rgb(15 16 17)"
  },
  "accent": {
    "light": "rgb(47 111 223)",
    "dark": "rgb(107 155 255)"
  },
  "ring": {
    "light": "rgb(47 111 223)",
    "dark": "rgb(107 155 255)"
  },
  "danger": {
    "light": "rgb(194 54 47)",
    "dark": "rgb(240 113 106)"
  },
  "success": {
    "light": "rgb(40 116 78)",
    "dark": "rgb(76 195 138)"
  },
  "warning": {
    "light": "rgb(180 97 14)",
    "dark": "rgb(232 162 59)"
  },
  "info": {
    "light": "rgb(3 105 161)",
    "dark": "rgb(90 176 230)"
  }
} as const

export type V5ColorToken = keyof typeof v5ColorTokens
