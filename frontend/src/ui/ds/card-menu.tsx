import type { ReactNode } from 'react'
import { cardActions } from '@filmes/finder/home'
import { buttonClass } from './button-class'
import type { HomeFilm } from './finder-home'
import { Icon, PlayIcon } from './icons'
import { cx } from './cx'
import { Popover } from './popover'

// The ⋯ beside a card's title (#2940; DESIGN.md, Card do Finder e menu de opções): a panel under it (`Popover`, shadcn's
// Popover, #2745) with the film's name, the play when there is one, Ver detalhes, and the row's own actions.

type CardMenuProps = {
  label?: string
  playHref?: string
  children?: (close: () => void) => ReactNode
  href: string
  film: HomeFilm
  row: string
}

export function CardMenu({
  href,
  film,
  row,
  playHref,
  children,
  label,
}: CardMenuProps) {
  const actions = cardActions(film, row)
  return (
    // Over the card, which is a link: a poster's room, then the ⋯ as tall as the caption, clear of the picture. Its dots
    // end where the poster does, and the target runs on into the gap before the next card.
    <div className="pointer-events-none absolute inset-0 flex flex-col items-end">
      <span className="aspect-[2/3] w-full shrink-0" />
      <Popover
        label={label ?? 'Opções: ' + film.title}
        title={film.title}
        align="end"
        triggerClassName="group pointer-events-auto -mr-3 flex min-h-11 w-11 flex-1 cursor-pointer justify-center rounded-sm pt-1.5 pl-1.5 text-fg-2 hover:text-fg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink"
        trigger={<Icon name="more" size={20} />}
        popupClassName="w-72 gap-2 p-md"
      >
        {(close) => (
          <>
            <p className="line-clamp-2 text-title-s text-balance">
              {film.title}
            </p>
            {actions.play && playHref && (
              <a
                data-reload
                className={cx(buttonClass({ variant: 'primary' }), 'min-h-12')}
                href={playHref}
              >
                <PlayIcon />
                {actions.play}
              </a>
            )}
            <a
              data-reload
              className={cx(buttonClass({ variant: 'secondary' }), 'min-h-12')}
              href={href}
            >
              {actions.details}
            </a>
            {children?.(close)}
          </>
        )}
      </Popover>
    </div>
  )
}
