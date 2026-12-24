import { askFirstText } from '@filmes/finder/ask-first'
import {
  languageElsewhereLabels,
  OTHER_LANGUAGE,
  POSITION_FAILURE,
} from '@filmes/finder/playback-recovery'
import type { usePlayer } from '@filmes/finder/web-player'
import { useCallback, useId } from 'react'
import { FinderLink } from './continue-in-app'
import { AppLink, Button } from './ds/button'
import { buttonClass } from './ds/button-class'
import { frameClass } from './player-frame'

// Before the film plays in another language than hers (#3319): in the picture's place, what happened and what she can do.
// The frame grows with it on a phone (`ASKING`), so nothing is cut or scrolls inside: the picture's shape is on a box
// behind the text, in the same cell, and the taller of the two gives the height.

type Asked = NonNullable<ReturnType<typeof usePlayer>['askedFirst']>

/** What the player's frame needs while it asks. */
export const ASKING =
  ' grid grid-cols-1 items-center aspect-auto! [&>video]:absolute'

/** The frame's own picture, dimmed as on the loading screen. */
function Backdrop({ src }: { src?: string | null }) {
  if (!src) return null
  return (
    <img
      src={src}
      alt=""
      className="absolute inset-0 size-full object-cover opacity-30"
    />
  )
}

export function AskFirstNotice({
  asked,
  backdrop,
}: {
  asked: Asked
  backdrop?: string | null
}) {
  const id = useId()
  const { title, why } = askFirstText(asked)
  const { app, motor, choose, language } = asked
  // Out of the loading screen, whose game may have had the focus: a screen
  // reader says the notice, and Tab goes to its first way out.
  const focus = useCallback((notice: HTMLElement | null) => {
    notice?.focus()
  }, [])
  return (
    <>
      <div className="absolute inset-0 z-40 bg-canvas">
        <Backdrop src={backdrop} />
      </div>
      <div className="col-start-1 row-start-1 aspect-video w-full" />
      <dialog
        open
        ref={focus}
        role="alertdialog"
        aria-labelledby={id + 'title'}
        aria-describedby={id + 'why'}
        tabIndex={-1}
        className="relative z-40 col-start-1 row-start-1 flex justify-self-center max-w-page flex-col items-center gap-group bg-transparent p-gutter text-center text-fg outline-none"
      >
        <div className="flex flex-col gap-1">
          <h2 id={id + 'title'} className="text-title-m text-balance">
            {title}
          </h2>
          <p id={id + 'why'} className="text-body-m text-fg-2 text-pretty">
            {why}
          </p>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <Button onClick={() => choose('another')}>{OTHER_LANGUAGE}</Button>
          <Button variant="secondary" onClick={() => choose('again')}>
            {POSITION_FAILURE.retry}
          </Button>
          {app && (
            <FinderLink
              {...app}
              label="Abrir no app"
              className={buttonClass({ variant: 'secondary' })}
            />
          )}
          {!app && motor && (
            <AppLink
              href={motor}
              rel="noreferrer"
              className={buttonClass({ variant: 'secondary' })}
            >
              {languageElsewhereLabels(language, 'motor').action}
            </AppLink>
          )}
        </div>
      </dialog>
    </>
  )
}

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
