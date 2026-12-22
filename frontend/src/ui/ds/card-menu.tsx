import type { ReactNode } from 'react'
import { cardActions } from '@filmes/finder/home'
import { buttonClass } from './button-class'
import type { HomeFilm } from './finder-home'
import { Icon, PlayIcon } from './icons'
import { cx } from './cx'
import { Popover } from './popover'

// The ⋯ over a card's corner (DESIGN.md, Card do Finder e menu de opções): a panel under it (`Popover`, shadcn's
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
    <Popover
      label={label ?? 'Opções: ' + film.title}
      title={film.title}
      align="end"
      triggerClassName="group absolute top-0 right-0 grid size-12 cursor-pointer place-items-center rounded-round text-fg focus-visible:outline-2 focus-visible:outline-fg"
      trigger={
        <span className="grid size-8 place-items-center rounded-round bg-canvas group-hover:bg-sunken">
          <Icon name="more" size={20} />
        </span>
      }
      popupClassName="w-72 gap-2 p-md"
    >
      {(close) => (
        <>
          <p className="line-clamp-2 text-title-s text-balance">{film.title}</p>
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
  )
}
