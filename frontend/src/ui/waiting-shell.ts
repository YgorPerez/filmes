import { type ComponentType, createContext, type ReactNode } from 'react'

/** Whether what asks is in the app shell already. */
export const InShell = createContext(false)

/** The app shell around a page that waits outside of one: `shell.tsx` puts it
 * here as it loads, so the first chunk of every page goes without it. */
export const waitingShell: {
  Frame?: ComponentType<{ children: ReactNode }>
} = {}
