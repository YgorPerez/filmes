import { ASKING, AskFirstNotice, type Asked } from './ask-first-notice'
import { frameClass } from './player-frame'

/** What the player shows on its frame while it asks: the notice, in place of
 * the loading screen and the controls. A preview never asks. */
export function askingOver(
  asked: Asked | undefined,
  {
    preview,
    frame,
    backdrop,
  }: {
    preview: boolean
    frame: HTMLElement | null
    backdrop?: string | null
  },
) {
  if (preview || !asked) return { frameClass, controls: !preview }
  return {
    frameClass: frameClass + ASKING,
    controls: false,
    notice: (
      <AskFirstNotice
        backdrop={backdrop}
        asked={{
          ...asked,
          choose(choice) {
            asked.choose(choice)
            // The notice goes, with the focus it had.
            frame?.focus({ preventScroll: true })
          },
        }}
      />
    ),
  }
}
