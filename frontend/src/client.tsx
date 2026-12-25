// Start's own browser entry, but for one option: the server renders with React,
// so Redact has to number `useId` as React does, or no id matches the HTML (#3485).
import { StrictMode, startTransition } from 'react'
import { hydrateRoot } from '@tanstack/redact/dom-client'
import { StartClient } from '@tanstack/react-start/client'

startTransition(() => {
  hydrateRoot(
    document,
    <StrictMode>
      <StartClient />
    </StrictMode>,
    { identifierStrategy: 'react' },
  )
})
