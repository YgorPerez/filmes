import { lazyRouteComponent } from '@tanstack/react-router'
import { Suspense, useEffect, useState, type ComponentProps } from 'react'
import { onProfileRefused } from '@filmes/finder/web-profile'

// Where what the profile in use refuses comes in (#3677), in the entry. What she reads loads only then.

const Refused = lazyRouteComponent(() => import('./profile-refused'))

/** Before the page the server drew comes alive (the router's `hydrate`): one
 * that says why it is closed keeps saying so. */
export const refusedStays = async () => {
  if (document.getElementById('refused')) await Refused.preload?.()
}

/** The page the server refused, or the line over the page she is on. */
export const RefusedRoute = (props: ComponentProps<typeof Refused>) => (
  <Suspense>
    <Refused {...props} />
  </Suspense>
)

/** Says over the page each refusal of what she did there. */
export function ProfileRefusals() {
  const [line, setLine] = useState<{ reason: string }>()
  useEffect(() => onProfileRefused(setLine), [])
  return line && <RefusedRoute line={line} />
}
