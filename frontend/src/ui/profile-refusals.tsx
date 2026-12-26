import { useEffect, useState, type ReactNode } from 'react'
import { onProfileRefused } from '@filmes/finder/web-profile'

/** Says over the page what the site refused of what she did there (#3677). In the entry: the words
 * (`profile-refused.tsx`) load with the other pages that do not open. */
export function ProfileRefusals() {
  const [line, setLine] = useState<ReactNode>()
  useEffect(
    () =>
      onProfileRefused((reason, method) =>
        import('./not-found').then(({ refusedLine }) =>
          setLine((shown) => refusedLine(reason, method) ?? shown),
        ),
      ),
    [],
  )
  return line
}
