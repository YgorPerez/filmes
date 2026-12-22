import { useId, useState } from 'react'
import { onDemand } from './on-demand'
import { Skeleton } from './skeleton'

// The segmented control (#986): two to four choices of one kind, side by side, one always on (Filmes · Séries, Lista
// · Grade). It is a group of radios, so the arrows move between them and the screen reader says "1 de 2". The chosen
// one is lifted onto the raised surface with its name in the heavier weight, the rest sit in the sunken track. It is
// shadcn's RadioGroup (`segmented-group.tsx`); with a `name`, it goes in the form as a radio of that name would.
//
// Base UI's RadioGroup under it loads with the first control a page draws (#2747), most of them in a sheet or a
// filter's screen: the page that has none never pays for it. The server sends the control drawn; in the browser, while
// the module arrives, the track's place holds its skeleton, the same size.

const track = onDemand(
  async () => (await import('./segmented-group')).SegmentedGroup,
)

/** Loads the track's module: a control drawn after it draws at once. */
export const preloadSegmented = track.preload

export type SegmentedProps<V extends string> = {
  /** What the choice is about, for the screen reader. */
  label: string
  /** Shows `label` above the track, as a field shows its label. */
  showLabel?: boolean
  onReselect?: () => void
  options: readonly { value: V; label: string }[]
  value: V
  onChange: (value: V) => void
  /** The form field, when the choice goes in a form. */
  name?: string
}

export function Segmented<V extends string>(props: SegmentedProps<V>) {
  const labelId = useId()
  const [now] = useState(track.isLoaded)
  const { label, showLabel = false } = props
  const group = track.draw(
    now,
    {
      ...(props as unknown as SegmentedProps<string>),
      labelledBy: showLabel ? labelId : undefined,
    },
    <Skeleton className="h-12 w-full rounded-md" />,
  )
  if (!showLabel) return group
  return (
    <div className="font-ui text-fg">
      <p id={labelId} className="mb-1.5 text-control-s">
        {label}
      </p>
      {group}
    </div>
  )
}
