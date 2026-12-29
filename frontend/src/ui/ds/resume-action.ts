import { createContext, type ReactNode } from 'react'

export const ResumeAction = createContext<((id: string) => ReactNode) | null>(
  null,
)
