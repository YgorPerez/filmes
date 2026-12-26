import { useEffect, useState } from 'react'
import type { TvAccepts } from './live'
import {
  PANEL_MS,
  HOLD_MS,
  openPanel,
  panelHold,
  type OpenedPanel,
  type PanelAsk,
  type PanelFrame,
  type PanelName,
} from './remote-panels'

/** The panel of the TV's player open here (#3765), read of it as it opens
 * and let go as it closes, or with the face it is on. */
export function useRemotePanel(
  /** The same function on every draw. */
  ask: (ask: PanelAsk) => void,
  /** The last one the TV said. */
  frame?: PanelFrame,
  /** What the TV takes, its panels among it. */
  accepts?: readonly TvAccepts[],
) {
  const [opened, setOpened] = useState<OpenedPanel>()
  useEffect(() => {
    if (!opened) return
    const { name } = opened
    ask({ type: 'panel', name, do: 'open' })
    return () => ask({ type: 'panel', name, do: 'close' })
  }, [opened, ask])
  const shown = openPanel(opened, frame)
  const waiting = shown?.waiting
  const [late, setLate] = useState<OpenedPanel>()
  useEffect(() => {
    if (!waiting) return
    const timer = setTimeout(() => setLate(opened), PANEL_MS)
    return () => clearTimeout(timer)
  }, [opened, waiting])
  const name = opened?.name
  const panel = shown?.panel
  return {
    accepts,
    /** The one she opened, until the TV or she closes it. */
    name: shown && name,
    /** None while the TV has not answered. */
    panel,
    /** The TV had its time to answer. */
    late: waiting && late === opened,
    open: (next: PanelName) => setOpened({ name: next, before: frame }),
    close: () => setOpened(undefined),
    back: () => {
      if (name && panel)
        ask({ type: 'panel', name, do: 'back', sample: panel.sample })
    },
    take: (row: number, move?: { by?: number; value?: number }) => {
      if (name && panel)
        ask({
          type: 'panel',
          name,
          do: 'take',
          sample: panel.sample,
          row,
          ...move,
        })
    },
  }
}
export type RemotePanelLink = ReturnType<typeof useRemotePanel>

/** The hold of a stepper's buttons, let go when they leave the screen. */
export function usePanelHold() {
  const [hold] = useState(() =>
    panelHold((run) => {
      const timer = setInterval(run, HOLD_MS)
      return () => clearInterval(timer)
    }),
  )
  useEffect(() => hold.up, [hold])
  return hold
}
