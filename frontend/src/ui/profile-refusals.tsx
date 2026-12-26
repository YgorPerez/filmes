import { lazy, Suspense, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { onProfileRefused } from '@filmes/finder/web-profile'

// Where what the profile in use refuses comes in (#3677): in the entry, with the error of every page. What she reads is
// in `profile-refused.tsx`.

const Refused = lazy(() =>
  import('./profile-refused').then((m) => ({ default: m.RefusedRoute })),
)
const Line = lazy(() =>
  import('./profile-refused').then((m) => ({ default: m.RefusedLine })),
)

/** The page the server refused, `reason` why. */
export const RefusedRoute = ({ reason }: { reason: string }) => (
  <Suspense>
    <Refused reason={reason} />
  </Suspense>
)

const NONE = { reason: '', times: 0 }

/** Says over the page each refusal of what it asked. */
export function ProfileRefusals() {
  const [{ reason, times }, setRefused] = useState(NONE)
  useEffect(
    () =>
      onProfileRefused((said) =>
        setRefused((last) => ({ reason: said, times: last.times + 1 })),
      ),
    [],
  )
  if (!reason) return null
  // Over the top layer when a dialog is open.
  const dialog = [...document.querySelectorAll('dialog[open]')].at(-1)
  const line = (
    <Suspense>
      <Line key={times} reason={reason} gone={() => setRefused(NONE)} />
    </Suspense>
  )
  return dialog ? createPortal(line, dialog) : line
}
