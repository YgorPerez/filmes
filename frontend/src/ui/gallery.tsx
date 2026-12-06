import { useEffect, useState, type ReactNode } from 'react'
import {
  GALLERY_PATH,
  filtersOn,
  galleryHref,
  type GallerySearch,
} from '#/content/gallery-search'
import type { NominationSession } from '#/content/gallery-nominate'
import type { GalleryView } from '#/platform/gallery'
import { GalleryFilters } from './gallery-filters'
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

/** The anchor of the `n`th poster, from 1: "Mais filmes" lands there. */
const posterAnchor = (n: number) => `filme-${n}`

function Grid({
  films,
  focusOn,
  seen,
  lists,
  live,
  sessions,
  nominations,
}: {
  films: GalleryView['films']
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
      aria-label={GALLERY.films}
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
  className,
  children,
}: {
  href: string
  go?: () => void
  className: string
  children: ReactNode
}) {
  return (
    <a
      href={href}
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
 * top, with the button that opens the filters' sheet. */
function CountBar({ total, on }: { total: number; on: number }) {
  return (
    <div className="sticky top-0 z-[5] -mx-2xl flex min-h-[56px] items-center justify-between gap-md border-b border-rule bg-ground px-2xl min-[900px]:static min-[900px]:mx-0 min-[900px]:min-h-0 min-[900px]:border-0 min-[900px]:bg-transparent min-[900px]:px-0">
      <p
        aria-live="polite"
        className="font-display text-row-title tabular-nums"
      >
        {GALLERY.count(total)}
      </p>
      <button
        type="button"
        popoverTarget="filtros"
        className={buttonVariants({
          variant: 'option',
          className: 'min-[900px]:hidden',
        })}
      >
        {GALLERY.filtersOn(on)}
      </button>
    </div>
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
  const nextPage = { ...search, paginas: (search.paginas ?? 1) + 1 }
  const firstNew = gallery.films.length + 1
  return (
    <main className="mx-auto flex w-full max-w-[720px] flex-col gap-xl px-2xl pt-xl pb-3xl min-[900px]:max-w-[1040px]">
      <PageHead title={GALLERY.title} lead={GALLERY.lead} />
      <div className="flex flex-col gap-xl min-[900px]:grid min-[900px]:grid-cols-[240px_1fr] min-[900px]:items-start min-[900px]:gap-3xl">
        <GalleryFilters
          options={gallery.options}
          search={search}
          onSearch={go && ((next) => go(next))}
        />
        <section
          aria-label={GALLERY.films}
          className="flex min-w-0 flex-col gap-xl"
        >
          <CountBar total={gallery.total} on={filtersOn(search)} />
          {gallery.films.length === 0 ? (
            <div className="flex flex-col items-start gap-md">
              <p className="font-display text-row-title">{GALLERY.empty}</p>
              <GoLink
                href={GALLERY_PATH}
                go={go && (() => go({}))}
                className={buttonVariants({ variant: 'option' })}
              >
                {GALLERY.clear}
              </GoLink>
            </div>
          ) : (
            <Grid
              films={gallery.films}
              focusOn={focusOn}
              seen={seen}
              lists={lists}
              live={live}
              sessions={sessions}
              nominations={nominations}
            />
          )}
          {gallery.more && (
            <GoLink
              href={`${galleryHref(nextPage)}#${posterAnchor(firstNew)}`}
              go={go && (() => go(nextPage, firstNew))}
              className={buttonVariants({
                variant: 'option',
                className: 'self-center',
              })}
            >
              {GALLERY.more}
            </GoLink>
          )}
        </section>
      </div>
      <Sheet seen={seen} lists={lists} nominations={nominations} />
    </main>
  )
}
