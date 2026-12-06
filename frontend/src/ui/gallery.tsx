import { useEffect, useState, type ReactNode } from 'react'
import {
  filtersOn,
  galleryHref,
  gallerySearch,
  type GallerySearch,
} from '#/content/gallery-search'
import type { NominationSession } from '#/content/gallery-nominate'
import type { GalleryView } from '#/platform/gallery'
import { GalleryFilters } from './gallery-filters'
import { GalleryShelves } from './gallery-shelves'
import { GALLERY } from './gallery.copy'
import {
  useNominations,
  type Nominations,
  type SendNominate,
} from './gallery-nominate'
import { GalleryPoster, SeenSheet } from './gallery-poster'
import { useSeenMarks, type SeenMarks, type SendSeen } from './gallery-seen'
import {
  useWatchlistMarks,
  type SendWatchlist,
  type WatchlistMarks,
} from './gallery-watchlist'
import { buttonVariants } from './kit/button-variants'
import { useHydrated } from './kit/fetch-form'
import { PageHead } from './kit/page-head'

// The Galeria (#556, map #452): the whole Catálogo as a grid of tapes,
// each opening the film's page (`/filme/<id>`, #472), and the filters. All
// of it lives in the address, so a filtered Galeria is a link: the filters
// are a GET form and "Mais filmes" a link to one more page, which work
// without the JavaScript and by keyboard. With it (`onSearch`), a change of
// filter applies at once. The count stays in sight: on the phone it sits
// in a strip that sticks to the top with the button that opens the
// filters in a sheet; from 900px the filters are a column at the left.
// Above them, "Filmes" and "Séries" (#531): two links, since a page is of
// one kind, which keep the other filters; the filters form carries the
// kind along.

/** The words of the page's kind: films or Séries de TV (#531). */
const wordsOf = (search: GallerySearch) =>
  search.tipo === 'serie'
    ? {
        list: GALLERY.shows,
        count: GALLERY.showCount,
        more: GALLERY.moreShows,
        empty: GALLERY.showsEmpty,
      }
    : {
        list: GALLERY.films,
        count: GALLERY.count,
        more: GALLERY.more,
        empty: GALLERY.empty,
      }

/** The query with only its kind: the plain Galeria of that kind. */
const kindOnly = (search: GallerySearch): { tipo?: 'serie' } =>
  search.tipo === undefined ? {} : { tipo: search.tipo }

/** The anchor of the `n`th poster, from 1: "Mais filmes" lands there. */
const posterAnchor = (n: number) => `filme-${n}`

function Grid({
  films,
  label,
  focusOn,
  seen,
  lists,
  live,
  sessions,
  nominations,
}: {
  films: GalleryView['films']
  /** "Filmes" or "Séries". */
  label: string
  seen: SeenMarks
  lists: WatchlistMarks
  /** The script is on and can post a Já vi, a "Quero ver" and an
   * Indicação. */
  live: {
    readonly seen: boolean
    readonly list: boolean
    readonly nominate: boolean
  }
  /** Her open Sessions (#567); none, no Indicação rows. */
  sessions: ReadonlyArray<NominationSession> | undefined
  nominations: Nominations
  /** The poster whose link takes the focus once it is on the page: the
   * first one "Mais filmes" added. */
  focusOn: number | null
}) {
  useEffect(() => {
    if (focusOn === null || focusOn > films.length) return
    document.querySelector<HTMLElement>(`#${posterAnchor(focusOn)} a`)?.focus()
  }, [films, focusOn])
  return (
    <ul
      aria-label={label}
      className="grid grid-cols-3 gap-x-lg gap-y-xl min-[560px]:grid-cols-4 min-[1040px]:grid-cols-5"
    >
      {films.map((film, i) => (
        <GalleryPoster
          key={film.id}
          film={film}
          n={i + 1}
          anchor={posterAnchor(i + 1)}
          mark={seen.markOf(film)}
          open={seen.open?.id === film.id}
          list={lists.listOf(film)}
          onSeen={live.seen ? () => seen.setOpen(film) : undefined}
          onList={live.list ? () => void lists.toggle(film) : undefined}
          nominate={
            sessions && {
              sessions,
              onNominate: live.nominate
                ? (session) => void nominations.nominate(film, session)
                : undefined,
            }
          }
          onUndo={
            seen.undoOf(film).length > 0
              ? () => void seen.undo(film)
              : undefined
          }
        />
      ))}
    </ul>
  )
}

/** A link that, with the JavaScript (`go`), goes there without loading
 * the page again. */
function GoLink({
  href,
  go,
  current = false,
  className,
  children,
}: {
  href: string
  go?: () => void
  /** The page it links to is this one. */
  current?: boolean
  className: string
  children: ReactNode
}) {
  return (
    <a
      href={href}
      aria-current={current ? 'page' : undefined}
      onClick={
        go &&
        ((event) => {
          event.preventDefault()
          go()
        })
      }
      className={className}
    >
      {children}
    </a>
  )
}

/** The count, always in sight: on the phone a strip that sticks to the
 * top, with the button that opens the filters' sheet. Under a streaming
 * service (#559) the count is unknown, and it says how far it looked. */
function CountBar({
  gallery,
  search,
}: {
  gallery: GalleryView
  search: GallerySearch
}) {
  return (
    <div className="sticky top-0 z-[5] -mx-2xl flex min-h-[56px] items-center justify-between gap-md border-b border-rule bg-ground px-2xl min-[900px]:static min-[900px]:mx-0 min-[900px]:min-h-0 min-[900px]:border-0 min-[900px]:bg-transparent min-[900px]:px-0">
      <p
        aria-live="polite"
        className="font-display text-row-title tabular-nums"
      >
        {gallery.streaming === undefined
          ? wordsOf(search).count(gallery.total)
          : GALLERY.looked(gallery.streaming.looked, search.ordem ?? 'votos')}
      </p>
      <button
        type="button"
        popoverTarget="filtros"
        className={buttonVariants({
          variant: 'option',
          className: 'min-[900px]:hidden',
        })}
      >
        {GALLERY.filtersOn(filtersOn(search))}
      </button>
    </div>
  )
}

/** What the engine said about the filters: the streaming one off. */
function Warnings({ warnings }: { warnings: ReadonlyArray<string> }) {
  if (warnings.length === 0) return null
  return (
    <p role="status" className="text-meta text-ink-2">
      {warnings.join(' ')}
    </p>
  )
}

/** No film on the page, and the way back to the whole Galeria of its
 * kind; under a streaming service that stopped at the reach, none found
 * yet. */
function Empty({
  search,
  stopped,
  go,
}: {
  search: GallerySearch
  stopped: boolean
  go?: () => void
}) {
  return (
    <div className="flex flex-col items-start gap-md">
      <p className="font-display text-row-title">
        {stopped ? GALLERY.emptySoFar : wordsOf(search).empty}
      </p>
      <GoLink
        href={galleryHref(kindOnly(search))}
        go={go}
        className={buttonVariants({ variant: 'option' })}
      >
        {GALLERY.clear}
      </GoLink>
    </div>
  )
}

/** "Mais filmes", or "Procurar mais" when the streaming filter stopped at
 * the reach before the page was full (#559). */
function MoreLink({
  href,
  go,
  stopped,
  more,
}: {
  href: string
  go?: () => void
  stopped: boolean
  /** "Mais filmes" or "Mais séries". */
  more: string
}) {
  return (
    <GoLink
      href={href}
      go={go}
      className={buttonVariants({
        variant: 'option',
        className: 'self-center',
      })}
    >
      {stopped ? GALLERY.lookMore : more}
    </GoLink>
  )
}

function Unavailable() {
  return (
    <main className="mx-auto flex w-full max-w-[720px] flex-col gap-xl px-2xl py-3xl">
      <PageHead title={GALLERY.title} />
      <p className="font-display text-row-title">{GALLERY.unavailable}</p>
      <p className="text-ink-2">{GALLERY.unavailableHint}</p>
    </main>
  )
}

/** What the posters post, and whether the script is on to post it. */
function usePosterActions(
  sendSeen: SendSeen | undefined,
  sendWatchlist: SendWatchlist | undefined,
  sendNominate: SendNominate | undefined,
) {
  const hydrated = useHydrated()
  return {
    live: {
      seen: hydrated && sendSeen !== undefined,
      list: hydrated && sendWatchlist !== undefined,
      nominate: hydrated && sendNominate !== undefined,
    },
    seen: useSeenMarks(sendSeen),
    lists: useWatchlistMarks(sendWatchlist),
    nominations: useNominations(sendNominate),
  }
}

/** The foot of the screen: the open poster's strip, and the last post's
 * refusal or the Indicação's reply. */
function Sheet({
  seen,
  lists,
  nominations,
}: {
  seen: SeenMarks
  lists: WatchlistMarks
  nominations: Nominations
}) {
  const status =
    (seen.refused && GALLERY.seenRefusals[seen.refused]) ??
    (lists.refused && GALLERY.listRefusals[lists.refused]) ??
    nominations.reply
  return (
    <SeenSheet
      film={seen.open}
      mark={seen.open && seen.markOf(seen.open)}
      refused={status}
      onSay={(said) => seen.open && void seen.say(seen.open, said)}
      onClose={() => seen.setOpen(null)}
    />
  )
}

function Results({
  gallery,
  search,
  go,
  focusOn,
  seen,
  lists,
  live,
  sessions,
  nominations,
}: {
  gallery: GalleryView
  search: GallerySearch
  go?: (next: GallerySearch, focus?: number | null) => void
  focusOn: number | null
  seen: SeenMarks
  lists: WatchlistMarks
  live: {
    readonly seen: boolean
    readonly list: boolean
    readonly nominate: boolean
  }
  sessions: ReadonlyArray<NominationSession> | undefined
  nominations: Nominations
}) {
  const stopped = gallery.streaming?.stopped === true
  const words = wordsOf(search)
  return (
    <section aria-label={words.list} className="flex min-w-0 flex-col gap-xl">
      <CountBar gallery={gallery} search={search} />
      <Warnings warnings={gallery.warnings ?? []} />
      {gallery.films.length === 0 ? (
        <Empty
          search={search}
          stopped={stopped}
          go={go && (() => go(kindOnly(search)))}
        />
      ) : (
        <Grid
          films={gallery.films}
          label={words.list}
          focusOn={focusOn}
          seen={seen}
          lists={lists}
          live={live}
          sessions={sessions}
          nominations={nominations}
        />
      )}
      {gallery.more && (
        <NextPage
          search={search}
          firstNew={gallery.films.length + 1}
          go={go}
          stopped={stopped}
          more={words.more}
        />
      )}
    </section>
  )
}

/** "Mais filmes": one more page, the focus on its first poster. */
function NextPage({
  search,
  firstNew,
  go,
  stopped,
  more,
}: {
  search: GallerySearch
  firstNew: number
  go: ((next: GallerySearch, focus?: number | null) => void) | undefined
  stopped: boolean
  more: string
}) {
  const nextPage = { ...search, paginas: (search.paginas ?? 1) + 1 }
  return (
    <MoreLink
      href={`${galleryHref(nextPage)}#${posterAnchor(firstNew)}`}
      go={go && (() => go(nextPage, firstNew))}
      stopped={stopped}
      more={more}
    />
  )
}

/** "Filmes" and "Séries" (#531): links to the same filters of the other
 * kind, from the first page; the page's own is the current one. */
function KindSwitch({
  search,
  go,
}: {
  search: GallerySearch
  go?: (next: GallerySearch) => void
}) {
  const kinds = [
    [GALLERY.films, undefined],
    [GALLERY.shows, 'serie'],
  ] as const
  return (
    <nav aria-label={GALLERY.kinds} className="flex gap-xs">
      {kinds.map(([label, tipo]) => {
        const next = { ...search, tipo, paginas: undefined }
        const current = search.tipo === tipo
        return (
          <GoLink
            key={label}
            href={galleryHref(next)}
            go={go && (() => go(gallerySearch(next)))}
            current={current}
            className={buttonVariants({
              variant: 'option',
              className: current ? 'border-ink bg-ink text-surface' : '',
            })}
          >
            {label}
          </GoLink>
        )
      })}
    </nav>
  )
}

export function GalleryScreen({
  gallery,
  search,
  onSearch,
  sendSeen,
  sendWatchlist,
  sessions,
  sendNominate,
}: {
  /** Null when the engine cannot run here. */
  gallery: GalleryView | null
  search: GallerySearch
  /** With the JavaScript: goes to the Galeria of `next` (and to the
   * poster `hash`) without loading the page again. */
  onSearch?: (next: GallerySearch, hash?: string) => void
  /** Posts a poster's Já vi (#562); none, no "Já vi". */
  sendSeen?: SendSeen
  /** Posts a poster's "Quero ver" (#566); none, no toggle. */
  sendWatchlist?: SendWatchlist
  /** The open Sessions where she is a Presente (#567). */
  sessions?: ReadonlyArray<NominationSession>
  /** Posts a poster's Indicação (#567); none, no Session rows. */
  sendNominate?: SendNominate
}) {
  const [focusOn, setFocusOn] = useState<number | null>(null)
  const { live, seen, lists, nominations } = usePosterActions(
    sendSeen,
    sendWatchlist,
    sendNominate,
  )
  if (gallery === null) return <Unavailable />
  const go =
    onSearch &&
    ((next: GallerySearch, focus: number | null = null) => {
      setFocusOn(focus)
      if (focus === null) onSearch(next)
      else onSearch(next, posterAnchor(focus))
    })
  return (
    <main className="mx-auto flex w-full max-w-[720px] flex-col gap-xl px-2xl pt-xl pb-3xl min-[900px]:max-w-[1040px]">
      <PageHead title={GALLERY.title} lead={GALLERY.lead} />
      <KindSwitch search={search} go={go && ((next) => go(next))} />
      <GalleryShelves
        search={search}
        topRated={gallery.options.topRated.size}
        go={go && ((next) => go(next))}
      />
      <div className="flex flex-col gap-xl min-[900px]:grid min-[900px]:grid-cols-[240px_1fr] min-[900px]:items-start min-[900px]:gap-3xl">
        <GalleryFilters
          options={gallery.options}
          search={search}
          keep={kindOnly(search)}
          onSearch={go && ((next) => go(next))}
        />
        <Results
          gallery={gallery}
          search={search}
          go={go}
          focusOn={focusOn}
          seen={seen}
          lists={lists}
          live={live}
          sessions={sessions}
          nominations={nominations}
        />
      </div>
      <Sheet seen={seen} lists={lists} nominations={nominations} />
    </main>
  )
}
