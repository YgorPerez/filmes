import { useLayoutEffect } from 'react'
import { useContainer } from '@videojs/react'
import { PanelFrame } from './finder-player-panel'
import { keyName, type playerKeys } from './player-keys'

/** The list under ? (#3488), in the side panel's frame. A panel that was open
 * stays under it, out of reach, and closing it gives the focus back to `from`,
 * in that panel or not. */
export function KeyList({
  keys,
  from,
  onClose,
}: {
  keys: ReturnType<typeof playerKeys>
  /** What had the focus when it opened. */
  from: HTMLElement
  onClose: () => void
}) {
  const player = useContainer()
  // In layout: the focus is back before the list leaves the page with it.
  useLayoutEffect(() => {
    // The last one is the list.
    const under = [...(player?.querySelectorAll(':scope > dialog') ?? [])].at(
      -2,
    )
    under?.toggleAttribute('inert', true)
    return () => {
      under?.removeAttribute('inert')
      const back = from.isConnected ? from : player
      back?.focus({ preventScroll: true })
    }
  }, [player, from])
  return (
    <PanelFrame title="Atalhos do teclado" onClose={onClose}>
      <dl className="flex flex-col gap-3 text-body-m">
        {keys.map(({ keys, does }) => (
          <div key={does} className="flex justify-between gap-3">
            <dt>{does}</dt>
            <dd className="shrink-0 text-fg-2">
              {keys.map(keyName).join(' ou ')}
            </dd>
          </div>
        ))}
      </dl>
    </PanelFrame>
  )
}
