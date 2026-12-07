import type { ReactNode } from 'react'

// A frame for the design system's stories (#986): the canvas, in the light
// or the dark theme whatever the browser prefers, so each story shows both.

export function ThemeFrame({
  theme,
  children,
}: {
  theme: 'light' | 'dark'
  children: ReactNode
}) {
  return (
    <div
      data-theme={theme}
      className="min-h-full bg-canvas p-4 font-ui text-fg"
    >
      {children}
    </div>
  )
}
