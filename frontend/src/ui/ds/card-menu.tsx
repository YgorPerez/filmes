import { lazy, Suspense, useState, type ReactNode } from 'react'
import { cardActions } from '@filmes/finder/home'
import { buttonClass } from './button-class'
import type { HomeFilm } from './finder-home'
import { Icon } from './icons'
import { cx } from './cx'

const Sheet = lazy(async () => ({ default: (await import('./sheet')).Sheet }))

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
  const [open, setOpen] = useState(false)
  const actions = cardActions(film, row)
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        className="absolute top-0 right-0 grid size-12 cursor-pointer place-items-center rounded-round text-fg focus-visible:outline-2 focus-visible:outline-fg"
        onClick={(event) => {
          event.currentTarget.focus({ preventScroll: true })
          setOpen(true)
        }}
        aria-label={label ?? 'Opções: ' + film.title}
      >
        <span className="grid size-8 place-items-center rounded-round bg-canvas hover:bg-sunken">
          <Icon name="more" size={20} />
        </span>
      </button>
      {open && (
        <Suspense fallback={null}>
          <Sheet open dark title={film.title} onClose={() => setOpen(false)}>
            <div className="flex flex-col gap-2">
              <a
                data-reload
                className={cx(
                  buttonClass({ variant: 'secondary' }),
                  'min-h-12',
                )}
                href={href}
              >
                {actions.details}
              </a>
              {actions.play && playHref && (
                <a
                  data-reload
                  className={cx(
                    buttonClass({ variant: 'primary' }),
                    'min-h-12',
                  )}
                  href={playHref}
                >
                  {actions.play}
                </a>
              )}
              {children?.(() => setOpen(false))}
            </div>
          </Sheet>
        </Suspense>
      )}
    </>
  )
}
