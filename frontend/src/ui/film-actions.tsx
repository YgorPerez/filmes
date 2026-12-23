import { FilmForm } from './film-form'
import {
  type FilmNotice,
  type FilmRefusal,
  UNSEE_UNDO_MS,
  filmActionPath,
} from '#/content/person-action'
import { type Kind, FILM_ACTIONS, FILM_PAGE } from './film-declared'
import { Icon, type IconName } from './ds/icons'
import { useState, useEffect, useId, type ReactNode } from 'react'
import { useHydrated } from './post-form'
import { Button, AppLink } from './ds/button'
import type { FilmPageViewer, FilmPage } from '@filmes/engine'
import { FILM_RATING_ID, signInPath, titlePath } from '#/content/paths'
import { buttonClass } from './ds/button-class'
import { filmVersion } from '@filmes/finder/edits'
import { ShareButton } from './share-button'
import { Stars } from './ds/stars'
import { ownSourceText } from './account-labels'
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
    <p
      role="status"
      className="flex items-start gap-2 rounded-md bg-sunken px-3.5 py-3 text-body-m text-fg"
    >
      <Icon name="check" size={20} className="mt-0.5 shrink-0 text-ok" />
      <span className="flex-1">{shown}</span>
      {notice === 'nao-vi' && action && (
        <UnseeUndo action={action} until={undoUntil} />
      )}
    </p>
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

/** She saw the film, and every Já visto of it is hers to delete: Vi is a toggle, and a tap is Não vi (#2029). A show's
 * are its episodes', so there Vi only opens and closes the panel. */
const unseeable = (viewer: FilmPageViewer, kind: Kind) =>
  kind === 'film' &&
  !!(viewer.seen || viewer.rating) &&
  viewer.seenElsewhere.length === 0

/** The new Sessão with the film as its Parecido (of shows, for a show). */
const similarPath = (film: string, kind: Kind) =>
  `/sessoes/nova?parecido=${encodeURIComponent(film)}${kind === 'show' ? '&tipo=serie' : ''}`

// The Diário gave way to the Histórico (#1743): logging a watch is the
// Nota with its day, just below: "Registrar que vi" (#1744).
const WATCH_HREF = `#${FILM_RATING_ID}`

/** The page's first button (#970): what fits a film she saw, one she wants, one she has not met; none once she rated it
 * (#1592), where the Nota and what she says of it lead. */
type Lead = 'watch' | 'want' | 'similar' | null

const leadOf = (viewer: FilmPageViewer): Lead =>
  viewer.rating
    ? null
    : viewer.seen
      ? 'watch'
      : viewer.watchlist
        ? 'similar'
        : 'want'

/** Her Lista do Finder, not an import's: the page can take the film off
 * it (the engine's Fonte "filmes", or "filmes, por <slug>"). */
const onOwnList = (viewer: FilmPageViewer) =>
  viewer.watchlist !== null && /^filmes(?:,|$)/.test(viewer.watchlist.source)

/** A one-tap action: a form that is only its button, or a link. */
type Tap = {
  key: string
  label: string
  icon?: IconName
} & (
  | { href: string; kind?: never; fields?: never }
  | { kind: string; fields?: Record<string, string>; href?: never }
)

/** A compact outline button of the row: its own width, never the screen's. */
const TAP_FACE = buttonClass({ variant: 'secondary', size: 'compact' })

function TapAction({ tap, action }: { tap: Tap; action: string }) {
  const face = (
    <>
      {tap.icon && <Icon name={tap.icon} size={20} className="shrink-0" />}
      <span>{tap.label}</span>
    </>
  )
  if (tap.href !== undefined)
    return (
      <AppLink href={tap.href} className={TAP_FACE}>
        {face}
      </AppLink>
    )
  return (
    <FilmForm
      values={{ ...tap.fields, acao: tap.kind }}
      action={action}
      className="flex"
    >
      {(busy) => (
        <>
          <Button
            type="submit"
            disabled={busy}
            variant="secondary"
            size="compact"
          >
            {face}
          </Button>
        </>
      )}
    </FilmForm>
  )
}

/** The first button: the screen's one velvet, at the others' height. */
function LeadAction({
  film,
  kind,
  lead,
  action,
  viewer,
}: {
  film: string
  kind: Kind
  lead: NonNullable<Lead>
  action: string
  viewer: FilmPageViewer
}) {
  const variant = leadLook(viewer)
  const link = leadLink(viewer)
  if (lead === 'want')
    return (
      <FilmForm values={{ acao: 'quero-ver' }} action={action} className="flex">
        {(busy) => (
          <>
            <Button
              type="submit"
              disabled={busy}
              variant={variant}
              className="w-full"
            >
              <Icon name="bookmark" size={20} />
              {FILM_ACTIONS.want}
            </Button>
          </>
        )}
      </FilmForm>
    )
  return lead === 'watch' ? (
    <a href={WATCH_HREF} className={link}>
      <Icon name="plus" size={20} />
      {FILM_ACTIONS.logWatch}
    </a>
  ) : (
    <AppLink href={similarPath(film, kind)} className={link}>
      {FILM_ACTIONS.similar[kind]}
    </AppLink>
  )
}

const SEEN_TAP: Tap = {
  key: 'seen',
  kind: 'registrar',
  label: 'Já vi',
  icon: 'eye',
}

/** "Registrar que vi", the page's form of the watch, as one of the row's buttons. */
const WATCH_TAP: Tap = {
  key: 'watch',
  href: WATCH_HREF,
  label: FILM_ACTIONS.logWatch,
  icon: 'plus',
}

/** How the row says she watched it: on a cover's sheet, an unseen film is Já vi in one tap (#2458); anywhere else, the
 * watch's form. */
const logTap = (kind: Kind, viewer: FilmPageViewer, coverSheet: boolean) =>
  coverSheet && kind === 'film' && !viewer.seen && !viewer.rating
    ? SEEN_TAP
    : WATCH_TAP

/** "Quero ver" as one of the row's buttons, when the vote takes the first place (#1648). */
const WANT_TAP: Tap = {
  key: 'want',
  kind: 'quero-ver',
  label: FILM_ACTIONS.want,
  icon: 'bookmark',
}

/** The one-tap actions under the first one, by what she already did;
 * `lead` is the first button's, null when it is none of hers. */
function tapsOf(
  film: string,
  kind: Kind,
  viewer: FilmPageViewer,
  lead: Lead,
  coverSheet: boolean,
): Tap[] {
  return [
    ...(lead === null && leadOf(viewer) === 'want' ? [WANT_TAP] : []),
    ...(lead === 'watch' ? [] : [logTap(kind, viewer, coverSheet)]),
    ...(onOwnList(viewer)
      ? [
          {
            key: 'unwant',
            kind: 'tirar-da-lista',
            label: FILM_ACTIONS.unwant,
            icon: 'bookmark',
          } as const,
        ]
      : []),
    ...vetoTaps(viewer),
    ...(lead === 'similar'
      ? []
      : [
          {
            key: 'similar',
            href: similarPath(film, kind),
            label: FILM_ACTIONS.similar[kind],
          } as const,
        ]),
  ]
}

/** One "tirar o Veto" for each Veto on the film itself; vetoing comes with a low Nota (#1542). */
function vetoTaps(viewer: FilmPageViewer): Tap[] {
  return viewer.vetoes
    .filter((v) => v.onFilm)
    .map((veto) => ({
      key: veto.id,
      kind: 'remover-veto',
      fields: { id: veto.id },
      label: FILM_ACTIONS.unveto(veto.text),
    }))
}

const ROW_ACTION = buttonClass({ variant: 'action' })

type RowPanel = 'seen' | 'more' | null

/** The panel open under the row; Vi opens itself when the page lands on her Nota (`#sua-nota`) or after a Nota is sent. */
function useRowPanel(notice: FilmNotice | undefined) {
  const [panel, setPanel] = useState<RowPanel>(
    notice === 'nota' || notice === 'vez' ? 'seen' : null,
  )
  useEffect(() => {
    function openRating() {
      if (window.location.hash !== WATCH_HREF) return
      setPanel('seen')
      // The browser looked for the anchor while the panel was still hidden.
      requestAnimationFrame(() =>
        document.getElementById(FILM_RATING_ID)?.scrollIntoView(),
      )
    }
    openRating()
    window.addEventListener('hashchange', openRating)
    return () => window.removeEventListener('hashchange', openRating)
  }, [])
  // Não vi (#2029): the film is not seen any more, and Vi is the panel's button again, closed.
  const [lastNotice, setLastNotice] = useState(notice)
  if (notice !== lastNotice) {
    setLastNotice(notice)
    if (notice === 'nao-vi') setPanel(null)
  }
  const toggle = (open: Exclude<RowPanel, null>) =>
    setPanel(panel === open ? null : open)
  return { panel, toggle }
}

/** The actions of a title's page, a film's (#1975) or a show's (#2829): Quero ver, Vi with her Nota, Compartilhar and Mais in one row. Opening Vi or Mais
 * writes nothing: only a form sent from the panel records a watch. A link to the Nota (`#sua-nota`) opens Vi. */
export function FilmPageActions({
  page,
  address,
  notice,
  refusal,
  undoUntil,
  mediaSlot,
}: {
  page: FilmPage
  notice?: FilmNotice
  refusal?: FilmRefusal
  undoUntil?: number
  address: string
  mediaSlot: MediaSlot
}) {
  const { viewer, id, kind } = page
  const action = filmActionPath(id)
  const { panel, toggle } = useRowPanel(notice)
  const extra = useId()
  const login = signInPath(titlePath(id, kind))
  return (
    <section
      aria-label={FILM_ACTIONS.title[kind]}
      data-edit-title={page.title}
      data-edit-person={viewer?.person}
      data-edit-version={(viewer && filmVersion(viewer)) || undefined}
      className="flex flex-col gap-3"
    >
      <ActionRow {...{ page, address, login, action, panel, toggle, extra }} />
      <FilmActionStatus
        notice={notice}
        refusal={refusal}
        kind={kind}
        action={action}
        undoUntil={undoUntil}
      />
      <MorePanel
        id={extra}
        mediaSlot={mediaSlot}
        kind={kind}
        film={id}
        viewer={viewer}
        action={action}
        login={login}
        hidden={panel !== 'more'}
      />
      {viewer && (
        <SeenPanel
          kind={kind}
          viewer={viewer}
          action={action}
          notice={notice}
          hidden={panel !== 'seen' && !unseeable(viewer, kind)}
        />
      )}
    </section>
  )
}

/** Quero ver, Vi, Compartilhar and Mais. */
function ActionRow({
  page,
  address,
  login,
  action,
  panel,
  toggle,
  extra,
}: {
  page: FilmPage
  address: string
  login: string
  action: string
  extra: string
} & ReturnType<typeof useRowPanel>) {
  const { viewer } = page
  // Vi and Mais open what only React shows: until then they take no tap (#984).
  const waiting = !useHydrated()
  return (
    <div className="grid grid-cols-4 items-start gap-1">
      <WantAction viewer={viewer} action={action} login={login} />
      <SeenToggle
        kind={page.kind}
        viewer={viewer}
        login={login}
        action={action}
        open={panel === 'seen'}
        waiting={waiting}
        onToggle={() => toggle('seen')}
      />
      <ShareButton
        url={address}
        title={page.title}
        text={page.title}
        icon={<Icon name="share" size={20} />}
        variant="action"
      />
      <Button
        type="button"
        aria-expanded={panel === 'more'}
        aria-controls={extra}
        disabled={waiting}
        variant={panel === 'more' ? 'action-open' : 'action'}
        onClick={() => toggle('more')}
      >
        <Icon name="more" size={20} />
        Mais
      </Button>
    </div>
  )
}

/** Where a film's player puts Usar arquivo ou link próprio and Baixar no celular: under Mais, whose element it is. */
export type MediaSlot = (slot: HTMLElement | null) => void

/** Under Mais: Parecidos, the Vetos on the title and, for a film that plays, her own media and the download. */
function MorePanel({
  id,
  mediaSlot,
  kind,
  film,
  viewer,
  action,
  login,
  hidden,
}: {
  id: string
  mediaSlot: MediaSlot
  kind: Kind
  film: string
  viewer: FilmPageViewer | null
  action: string
  login: string
  hidden: boolean
}) {
  return (
    <div id={id} hidden={hidden} className="flex flex-wrap gap-2">
      <AppLink
        href={viewer ? similarPath(film, kind) : login}
        className={TAP_FACE}
      >
        {FILM_ACTIONS.similar[kind]}
      </AppLink>
      {viewer &&
        vetoTaps(viewer).map((tap) => (
          <TapAction key={tap.key} tap={tap} action={action} />
        ))}
      <div
        ref={mediaSlot}
        className="flex w-full flex-col items-start gap-2 empty:hidden"
      />
    </div>
  )
}

/** Quero ver, pressed while the film is on one of her lists; a film only on an imported list cannot leave from here. */
function WantAction({
  viewer,
  action,
  login,
}: {
  viewer: FilmPageViewer | null
  action: string
  login: string
}) {
  if (!viewer)
    return (
      <AppLink href={login} className={ROW_ACTION}>
        <Icon name="bookmark" size={20} />
        {FILM_ACTIONS.want}
      </AppLink>
    )
  const listed = !!viewer.watchlist
  return (
    <FilmForm
      action={action}
      values={{ acao: listed ? 'tirar-da-lista' : 'quero-ver' }}
    >
      {(busy) => (
        <Button
          type="submit"
          aria-pressed={listed}
          disabled={busy || (listed && !onOwnList(viewer))}
          variant="action"
        >
          <Icon name={listed ? 'check' : 'bookmark'} size={20} />
          {FILM_ACTIONS.want}
        </Button>
      )}
    </FilmForm>
  )
}

/** Vi: pressed once she saw the film, with her Nota on it. Before, it opens and closes the panel; after, a tap is Não vi
 * (#2029), and the panel stays open. A Já visto an import or a Sessão gave keeps it the panel's button, which says where it
 * came from. */
function SeenToggle({
  kind,
  viewer,
  login,
  action,
  open,
  waiting,
  onToggle,
}: {
  kind: Kind
  viewer: FilmPageViewer | null
  login: string
  action: string
  open: boolean
  waiting: boolean
  onToggle: () => void
}) {
  if (!viewer)
    return (
      <AppLink href={login} className={ROW_ACTION}>
        <Icon name="eye" size={20} />
        Vi
      </AppLink>
    )
  const watched = !!(viewer.seen || viewer.rating)
  const face = <SeenFace viewer={viewer} watched={watched} />
  if (unseeable(viewer, kind))
    return <UnseeButton action={action} face={face} />
  return (
    <Button
      type="button"
      variant={open ? 'action-open' : 'action'}
      aria-pressed={watched}
      aria-expanded={open}
      aria-controls={FILM_RATING_ID}
      disabled={waiting}
      onClick={onToggle}
    >
      {face}
    </Button>
  )
}

/** Vi's face: her Nota beside it once she gave one. */
function SeenFace({
  viewer,
  watched,
}: {
  viewer: FilmPageViewer
  watched: boolean
}) {
  return (
    <>
      <Icon name={watched ? 'check' : 'eye'} size={20} />
      <span>
        Vi
        {viewer.rating && (
          <>
            {' '}
            · <span className="sr-only">Nota </span>
            <Stars rating={viewer.rating.value} />
          </>
        )}
      </span>
    </>
  )
}

/** Vi on a film she saw, pressed: a tap is Não vi (#2029). */
function UnseeButton({ action, face }: { action: string; face: ReactNode }) {
  return (
    <FilmForm action={action} values={{ acao: 'nao-vi' }} className="flex">
      {(busy) => (
        <Button type="submit" aria-pressed disabled={busy} variant="action">
          {face}
        </Button>
      )}
    </FilmForm>
  )
}

/** Where her Já vistos of the film came from, when an import or a Sessão gave one: Não vi leaves them (#2029). */
function SeenElsewhere({ sources }: { sources: readonly string[] }) {
  if (sources.length === 0) return null
  return (
    <p className="text-body-m text-fg-2">
      {FILM_ACTIONS.seenElsewhere(
        sources.map((source) => ownSourceText(source) ?? source),
      )}
    </p>
  )
}

/** Under Vi: a film's Já vi when the app does not know she saw it, the scale, and the diary of a new watch. */
function SeenPanel({
  kind,
  viewer,
  action,
  notice,
  hidden,
}: {
  kind: Kind
  viewer: FilmPageViewer
  action: string
  notice?: FilmNotice
  hidden: boolean
}) {
  const { rating } = viewer
  return (
    <div
      id={FILM_RATING_ID}
      hidden={hidden}
      className="flex scroll-mt-4 flex-col gap-3"
    >
      <SeenElsewhere sources={viewer.seenElsewhere} />
      {kind === 'film' && !(viewer.seen || rating) && (
        <TapAction action={action} tap={SEEN_TAP} />
      )}
      <RatingForm action={action} rating={rating} />
      <DiaryForm kind={kind} action={action} rating={rating} />
      {rating && (
        <FilmWhy
          action={action}
          kind={kind}
          viewer={viewer}
          rating={rating.value}
          notice={notice}
        />
      )}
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
    <details>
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

type FilmActionsProps = {
  title: string
  film: string
  viewer: FilmPageViewer
  kind?: Kind
  /** What the last form did, under the buttons that did it. */
  status?: ReactNode
  /** What the last form did: after a Nota, "Quer dizer por quê?" opens (#1542). */
  notice?: FilmNotice
  /** Opened from a vote's card (#1648): its address, the first button. */
  vote?: string | null
  /** Opened from a cover of the Galeria or the Lançamentos (#2458). */
  coverSheet?: boolean
}

/** The first action's look: the play action beside it, a film's or a show's,
 * has the screen's one velvet (#2719), so then it is the outline. */
function leadLook({ playbackPosition, episodePlayback }: FilmPageViewer) {
  const plays =
    playbackPosition || Object.keys(episodePlayback?.households ?? {}).length
  return plays ? 'secondary' : 'primary'
}

/** The first button when it is a link. */
const leadLink = (viewer: FilmPageViewer) =>
  buttonClass({ variant: leadLook(viewer), className: 'w-full' })

/** What she does most with film (or show) `film`, for her: the first button, the one-tap actions and her Nota, with what she
 * says of it under the Nota (#1542). Já vi with no Nota, Já vi mas reveria and Nunca mais are not here: seen is said with a
 * Nota, and the Veto comes with a low one; but the sheet of a cover marks an unseen film Já vi in one tap, as its seal
 * does (#2458). */
export function FilmActions({
  title,
  film,
  viewer,
  kind = 'film',
  status,
  notice,
  vote = null,
  coverSheet = false,
}: FilmActionsProps) {
  const action = filmActionPath(film)
  const lead = vote === null ? leadOf(viewer) : null
  const taps = tapsOf(film, kind, viewer, lead, coverSheet)
  return (
    <section
      aria-label={FILM_ACTIONS.title[kind]}
      data-edit-title={title}
      data-edit-person={viewer.person}
      data-edit-version={filmVersion(viewer)}
      className="flex flex-col gap-3"
    >
      {vote !== null && (
        <AppLink href={vote} className={leadLink(viewer)}>
          {FILM_PAGE.backToVote}
        </AppLink>
      )}
      {lead && <LeadAction {...{ film, kind, lead, action, viewer }} />}
      {taps.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {taps.map((tap) => (
            <TapAction key={tap.key} tap={tap} action={action} />
          ))}
        </div>
      )}
      {status}
      <div id={FILM_RATING_ID} className="flex scroll-mt-4 flex-col gap-3 pt-2">
        <RatingForm action={action} rating={viewer.rating} />
        {viewer.rating && (
          <FilmWhy
            action={action}
            kind={kind}
            viewer={viewer}
            rating={viewer.rating.value}
            notice={notice}
          />
        )}
        {viewer.rating?.watch && (
          <FilmWatchForm
            action={action}
            id={viewer.rating.id}
            watch={viewer.rating.watch}
          />
        )}
      </div>
    </section>
  )
}
