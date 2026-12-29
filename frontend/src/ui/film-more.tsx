import type { FilmPage } from '@filmes/engine'
import { TITLE_PAGE } from '@filmes/finder/title-page'
import { showStateChoices } from '@filmes/finder/show-state'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { filmActionPath } from '#/content/person-action'
import { Button } from './ds/button'
import { MENU_DOTS, MENU_PANEL } from './ds/button-class'
import { cx } from './ds/cx'
import { Icon, type IconName } from './ds/icons'
import { FILM_ACTIONS } from './film-declared'
import { FilmForm } from './film-form'
import { editScope, ownVetoes } from './film-marks'
import { useHydrated } from './post-form'
import { ShareButton } from './share-button'

// The rare actions of a title's page (#2948, map #2937, D37), in the small ⋯ over its first screen, and written out when
// they are too few for a menu.

/** Where a film's player puts Usar arquivo ou link próprio and Baixar no celular: in the ⋯, whose element it is. */
export type MediaSlot = (slot: HTMLElement | null) => void

type Look = 'menu' | 'secondary'

/** A form that is only its button. */
function RareForm({
  page,
  values,
  icon,
  variant,
  pressed,
  children,
}: {
  page: FilmPage
  values: Record<string, string>
  icon: IconName
  variant: Look | 'choice'
  /** Only on a toggle. */
  pressed?: boolean
  children: string
}) {
  return (
    <FilmForm
      action={filmActionPath(page.id)}
      values={values}
      className="flex max-w-full flex-col"
    >
      {(busy) => (
        <Button
          type="submit"
          aria-pressed={pressed}
          disabled={busy}
          variant={variant}
          icon={icon}
        >
          {children}
        </Button>
      )}
    </FilmForm>
  )
}

const STATE_ICON = { paused: 'pause', left: 'close' } as const

/** Pausado and Larguei of a série (#4190), pressed while it is so. */
function ShowStates({ page, variant }: { page: FilmPage; variant: Look }) {
  if (page.kind !== 'show' || !page.viewer) return null
  const now = page.viewer.showState?.state ?? null
  return showStateChoices(now).map(({ state, label, on, action }) => (
    <RareForm
      key={state}
      page={page}
      values={{ acao: action }}
      icon={on ? 'check' : STATE_ICON[state]}
      variant={variant === 'menu' ? variant : 'choice'}
      pressed={on}
    >
      {label}
    </RareForm>
  ))
}

/** Compartilhar, Pausado and Larguei on a série, and Nunca mais or Tirar o Veto. A sheet has no address to share, and there the Veto comes with a low Nota. */
export function RareActions({
  page,
  address,
  variant,
}: {
  page: FilmPage
  address?: string
  variant: Look
}) {
  const { viewer } = page
  const vetoes = ownVetoes(viewer)
  return (
    <>
      {address !== undefined && (
        <ShareButton
          url={address}
          title={page.title}
          text={page.title}
          icon={<Icon name="share" size={20} />}
          variant={variant}
        />
      )}
      <ShowStates page={page} variant={variant} />
      {viewer?.progress?.skipFiller !== undefined && (
        <RareForm
          page={page}
          values={{
            acao: viewer.progress.skipFiller
              ? 'incluir-fillers'
              : 'pular-fillers',
          }}
          icon={viewer.progress.skipFiller ? 'check' : 'chevronRight'}
          pressed={viewer.progress.skipFiller}
          variant={variant === 'menu' ? variant : 'choice'}
        >
          Pular fillers
        </RareForm>
      )}
      {vetoes.map((veto) => (
        <RareForm
          key={veto.id}
          page={page}
          values={{ acao: 'remover-veto', id: veto.id }}
          icon="undo"
          variant={variant}
        >
          {FILM_ACTIONS.unveto(veto.text)}
        </RareForm>
      ))}
      {address !== undefined && viewer && vetoes.length === 0 && (
        <RareForm
          page={page}
          values={{ acao: 'vetar' }}
          icon="exclude"
          variant={variant}
        >
          {FILM_ACTIONS.veto}
        </RareForm>
      )}
    </>
  )
}

/** Closes on Esc, which gives the focus back to the ⋯, and on a press
 * outside. */
function useDismiss(open: boolean, close: () => void) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const press = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) close()
    }
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      close()
      box.current?.querySelector('button')?.focus()
    }
    document.addEventListener('pointerdown', press)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', press)
      document.removeEventListener('keydown', key)
    }
  }, [open, close])
  return box
}

// The trigger can fit at the bottom of a sheet while its menu falls below it.
// Attach only on opening so later renders do not undo the reader's scroll.
function revealMenu(panel: HTMLDivElement | null) {
  panel?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

/** A ⋯ and what it opens. Its panel stays in the page while closed, unlike the
 * other popovers: the player's own media live in it, and a file that plays
 * would go with them. */
export function MoreMenu({
  mediaSlot,
  className,
  children,
  ...scope
}: {
  mediaSlot: MediaSlot
  className?: string
  /** The rows over the player's own. */
  children?: ReactNode
} & Partial<ReturnType<typeof editScope>>) {
  const [open, setOpen] = useState(false)
  const [close] = useState(() => () => setOpen(false))
  const box = useDismiss(open, close)
  const panel = useId()
  // It opens what only React shows: until then it takes no tap (#984).
  const waiting = !useHydrated()
  return (
    <div ref={box} className={cx('relative z-20', className)} {...scope}>
      <button
        type="button"
        aria-label={TITLE_PAGE.more}
        aria-expanded={open}
        aria-controls={panel}
        disabled={waiting}
        className={cx(MENU_DOTS, '-mr-2.5')}
        onClick={() => setOpen(!open)}
      >
        <Icon name="more" size={22} />
      </button>
      <div
        ref={open ? revealMenu : undefined}
        id={panel}
        hidden={!open}
        className={cx(
          MENU_PANEL,
          'absolute top-full right-0 mt-1 w-[min(22rem,calc(100vw-2rem))]',
        )}
      >
        {children}
        <div
          ref={mediaSlot}
          className="flex flex-col items-stretch empty:hidden"
        />
      </div>
    </div>
  )
}

/** The ⋯ of a title, on its page or in a sheet, which has no address. */
export function FilmMore({
  page,
  address,
  mediaSlot,
}: {
  page: FilmPage
  address?: string
  mediaSlot: MediaSlot
}) {
  return (
    <MoreMenu mediaSlot={mediaSlot} className="ml-auto" {...editScope(page)}>
      <RareActions page={page} address={address} variant="menu" />
    </MoreMenu>
  )
}

/** The page's top row: the way back, and the ⋯ at its end. */
export function TitleTop({
  back,
  children,
}: {
  back?: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="flex min-h-13 items-center pt-2 min-[900px]:pt-6">
      {back}
      {children}
    </div>
  )
}
