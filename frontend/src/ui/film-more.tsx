import type { FilmPage } from '@filmes/engine'
import { TITLE_PAGE } from '@filmes/finder/title-page'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { filmActionPath } from '#/content/person-action'
import { Button, AppLink } from './ds/button'
import { buttonClass, MENU_PANEL } from './ds/button-class'
import { cx } from './ds/cx'
import { Icon, type IconName } from './ds/icons'
import { FILM_ACTIONS } from './film-declared'
import { FilmForm } from './film-form'
import { editScope, ownVetoes, similarPath } from './film-marks'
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
  children,
}: {
  page: FilmPage
  values: Record<string, string>
  icon: IconName
  variant: Look
  children: string
}) {
  return (
    <FilmForm
      action={filmActionPath(page.id)}
      values={values}
      className="flex max-w-full"
    >
      {(busy) => (
        <Button type="submit" disabled={busy} variant={variant} icon={icon}>
          {children}
        </Button>
      )}
    </FilmForm>
  )
}

/** Compartilhar, Nova Sessão parecida, and Nunca mais or Tirar o Veto. A
 * sheet has no address to share, and there the Veto comes with a low Nota. */
export function RareActions({
  page,
  address,
  variant,
}: {
  page: FilmPage
  address?: string
  variant: Look
}) {
  const { kind, viewer } = page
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
      <AppLink href={similarPath(page)} className={buttonClass({ variant })}>
        <Icon name="film" size={20} />
        {FILM_ACTIONS.similar[kind]}
      </AppLink>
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

/** The ⋯ of the page. Its panel stays in the page while closed, unlike the
 * other popovers: the player's own media live in it, and a file that plays
 * would go with them. */
export function FilmMore({
  page,
  address,
  mediaSlot,
}: {
  page: FilmPage
  address: string
  mediaSlot: MediaSlot
}) {
  const [open, setOpen] = useState(false)
  const [close] = useState(() => () => setOpen(false))
  const box = useDismiss(open, close)
  const panel = useId()
  // It opens what only React shows: until then it takes no tap (#984).
  const waiting = !useHydrated()
  return (
    <div ref={box} className="relative z-20 ml-auto" {...editScope(page)}>
      <Button
        aria-label={TITLE_PAGE.more}
        aria-expanded={open}
        aria-controls={panel}
        disabled={waiting}
        variant="secondary"
        size="square"
        icon="more"
        onClick={() => setOpen(!open)}
      />
      <div
        id={panel}
        hidden={!open}
        className={cx(
          MENU_PANEL,
          'absolute top-full right-0 mt-1 w-[min(22rem,calc(100vw-2rem))]',
        )}
      >
        <RareActions page={page} address={address} variant="menu" />
        <div
          ref={mediaSlot}
          className="flex flex-col items-stretch empty:hidden"
        />
      </div>
    </div>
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
