import { FilmForm } from './film-form'
import { UNSEE_UNDO_MS, filmActionPath } from '#/content/person-action'
import { type FilmNotice, type FilmRefusal } from '#/content/film-search'
import { type Kind, FILM_ACTIONS } from './film-declared'
import { Icon } from './ds/icons'
import { useState, useEffect, type ReactNode } from 'react'
import { Button, AppLink } from './ds/button'
import type { FilmPageViewer, FilmPage } from '@filmes/engine'
import { FILM_RATING_ID, signInPath, titlePath } from '#/content/paths'
import { buttonClass, HEAD_COLUMN } from './ds/button-class'
import { cx } from './ds/cx'
import { ownSourceText } from './account-labels'
import { editScope, hasMenu, onOwnList, seenBy } from './film-marks'
import { FilmMore, type MediaSlot, RareActions } from './film-more'
import { RatingForm, FilmWhy } from './film-rating'
import { FilmWatchForm } from './film-watch'

/** What the last form did, or why not, under the actions. */
export function FilmActionStatus({
  notice,
  refusal,
  kind = 'film',
  action,
  undoUntil,
}: {
  notice?: FilmNotice
  refusal?: FilmRefusal
  kind?: Kind
  /** Where Não vi's "Desfazer" posts (#2029); without it, no Desfazer. */
  action?: string
  /** When the server's hold of the Não vi runs out (epoch ms). */
  undoUntil?: number
}) {
  if (refusal)
    return (
      <p
        role="alert"
        className="flex items-start gap-2 rounded-md border border-error bg-raised px-3.5 py-3 text-body-m text-error"
      >
        <Icon name="alert" size={20} className="mt-0.5 shrink-0" />
        <span>{FILM_ACTIONS.refusals[refusal]}</span>
      </p>
    )
  if (!notice) return null
  const shown =
    (kind === 'show' &&
      (FILM_ACTIONS.showNotices as Partial<Record<FilmNotice, string>>)[
        notice
      ]) ||
    FILM_ACTIONS.notices[notice]
  return (
    <div
      role="status"
      className="flex items-start gap-2 rounded-md bg-sunken px-3.5 py-3 text-body-m text-fg"
    >
      <Icon name="check" size={20} className="mt-0.5 shrink-0 text-ok" />
      <span className="flex-1">{shown}</span>
      {notice === 'nao-vi' && action && (
        <UnseeUndo action={action} until={undoUntil} />
      )}
    </div>
  )
}

/** "Desfazer" after a Não vi (#2029): it goes away when the server's hold does (`until`, which the redirect carries), never
 * later than `UNSEE_UNDO_MS` from now (a clock ahead of the server's). */
function UnseeUndo({ action, until }: { action: string; until?: number }) {
  const [open, setOpen] = useState(true)
  useEffect(() => {
    const left =
      until === undefined
        ? UNSEE_UNDO_MS
        : Math.min(UNSEE_UNDO_MS, Math.max(0, until - Date.now()))
    const timer = setTimeout(() => setOpen(false), left)
    return () => clearTimeout(timer)
  }, [until])
  if (!open) return null
  return (
    <FilmForm
      action={action}
      values={{ acao: 'desfazer-nao-vi' }}
      className="flex shrink-0"
    >
      {(busy) => (
        <Button type="submit" disabled={busy} variant="secondary">
          {FILM_ACTIONS.undo}
        </Button>
      )}
    </FilmForm>
  )
}

const PAIR = cx('grid grid-cols-2 gap-2', HEAD_COLUMN)
const MARK = buttonClass({ variant: 'choice', className: 'w-full' })

type Mark = { viewer: FilmPageViewer; action: string }

/** Minha lista: pressed while the title is on a list of hers. One an import
 * brought cannot leave from here, so it is only shown. */
function ListMark({ viewer, action }: Mark) {
  const listed = !!viewer.watchlist
  const kept = listed && !onOwnList(viewer)
  return (
    <FilmForm
      action={action}
      values={{ acao: listed ? 'tirar-da-lista' : 'quero-ver' }}
    >
      {(busy) => (
        <Button
          type={kept ? 'button' : 'submit'}
          aria-pressed={listed}
          aria-disabled={kept || undefined}
          disabled={busy}
          variant="choice"
          icon={listed ? 'check' : 'plus'}
          className="w-full"
        >
          {FILM_ACTIONS.list}
        </Button>
      )}
    </FilmForm>
  )
}

/** Já vi: pressed once she saw it; a tap then is Não vi (#2029). A Já visto
 * an import or a Sessão gave stays, and `SeenElsewhere` says so. */
function SeenMark({ viewer, action, kind }: Mark & { kind: Kind }) {
  const seen = seenBy(viewer)
  const kept = seen && viewer.seenElsewhere.length > 0
  return (
    <FilmForm
      action={action}
      values={
        seen
          ? { acao: 'nao-vi' }
          : // No one saw a whole series today.
            {
              acao: 'registrar',
              'nao-lembro': kind === 'show' ? 'on' : undefined,
            }
      }
    >
      {(busy) => (
        <Button
          type={kept ? 'button' : 'submit'}
          aria-pressed={seen}
          aria-disabled={kept || undefined}
          disabled={busy}
          variant="choice"
          icon={seen ? 'check' : 'eye'}
          className="w-full"
        >
          {FILM_ACTIONS.seen}
        </Button>
      )}
    </FilmForm>
  )
}

/** Where her Já vistos of the film came from, when an import or a Sessão gave one: Não vi leaves them (#2029). */
function SeenElsewhere({ sources }: { sources: readonly string[] }) {
  if (sources.length === 0) return null
  return (
    <p className={cx('text-body-m text-fg-2', HEAD_COLUMN)}>
      {FILM_ACTIONS.seenElsewhere(
        sources.map((source) => ownSourceText(source) ?? source),
      )}
    </p>
  )
}

/** Minha lista and Já vi; a visitor's lead to Entrar and back. */
function Marks({ page, action }: { page: FilmPage; action: string }) {
  const { viewer, id, kind } = page
  if (viewer)
    return (
      <div className={PAIR}>
        <ListMark viewer={viewer} action={action} />
        <SeenMark viewer={viewer} action={action} kind={kind} />
      </div>
    )
  const login = signInPath(titlePath(id, kind))
  return (
    <div className={PAIR}>
      <AppLink href={login} className={MARK}>
        <Icon name="plus" size={20} />
        {FILM_ACTIONS.list}
      </AppLink>
      <AppLink href={login} className={MARK}>
        <Icon name="eye" size={20} />
        {FILM_ACTIONS.seen}
      </AppLink>
    </div>
  )
}

/** What she does most with the title, in its first screen (#2948), on the page and in a poster's sheet: Minha lista,
 * Já vi, her stars, which a link opens on (`#sua-nota`), and the diary of a watch. The rare actions are in the ⋯ over it (`film-more.tsx`), or
 * here when they are too few for a menu; a sheet's ⋯ is beside the diary. For a visitor, each one leads to Entrar and back. */
export function FilmActions({
  page,
  address,
  mediaSlot,
  status,
}: {
  page: FilmPage
  /** The page's own address; none in a sheet. */
  address?: string
  /** Where the player puts her own media, in a sheet's ⋯. */
  mediaSlot?: MediaSlot
  /** What the last form did, under the buttons that did it. */
  status?: ReactNode
}) {
  const { viewer, id, kind } = page
  const action = filmActionPath(id)
  const menu = hasMenu(page, address)
  return (
    <section
      aria-label={FILM_ACTIONS.title[kind]}
      {...editScope(page)}
      className="flex flex-col gap-group"
    >
      <Marks page={page} action={action} />
      {status}
      {viewer && (
        <div id={FILM_RATING_ID} className="flex scroll-mt-4 flex-col gap-2">
          <RatingForm action={action} rating={viewer.rating} />
          <SeenElsewhere sources={viewer.seenElsewhere} />
        </div>
      )}
      {viewer && (
        <div className={cx('flex items-start gap-2 empty:hidden', HEAD_COLUMN)}>
          <DiaryForm kind={kind} action={action} rating={viewer.rating} />
          {/* A sheet has no top row for it. */}
          {menu && address === undefined && mediaSlot && (
            <FilmMore page={page} mediaSlot={mediaSlot} />
          )}
        </div>
      )}
      {!menu && (
        // A visitor's Compartilhar, alone, is as wide as the two marks.
        <div
          className={cx(
            viewer ? PAIR : cx('flex flex-col', HEAD_COLUMN),
            'empty:hidden',
          )}
        >
          <RareActions page={page} address={address} variant="secondary" />
        </div>
      )}
    </section>
  )
}

/** What she says of the title once she rated it. */
export function RatedWhy({
  page,
  notice,
}: {
  page: FilmPage & { viewer: FilmPageViewer }
  /** After a Nota, "Quer dizer por quê?" opens (#1542). */
  notice?: FilmNotice
}) {
  const { viewer, kind } = page
  const { rating } = viewer
  if (!rating) return null
  return (
    // A line of writing, never the whole of a wide page.
    <div {...editScope(page)} className="flex max-w-120 flex-col gap-group">
      <FilmWhy
        action={filmActionPath(page.id)}
        kind={kind}
        viewer={viewer}
        rating={rating.value}
        notice={notice}
      />
    </div>
  )
}

/** Registrar no diário. A show's watches are its episodes', beside the seasons,
 * so there it only opens on one she already has. */
function DiaryForm({
  kind,
  action,
  rating,
}: {
  kind: Kind
  action: string
  rating: FilmPageViewer['rating']
}) {
  const watch = rating?.watch
  if (kind === 'show' && !watch) return null
  return (
    <details className="min-w-0 flex-1">
      <summary
        className={buttonClass({ variant: 'secondary', className: 'w-full' })}
      >
        <Icon name="plus" size={20} />
        Registrar no diário
      </summary>
      <div className="pt-3">
        <FilmWatchForm
          action={action}
          id={watch ? rating.id : undefined}
          watch={watch ?? undefined}
        />
      </div>
    </details>
  )
}
