import { ASK_FILM } from '@filmes/finder/ask-words'
import { heroAction } from '@filmes/finder/title-facts'
import {
  cardActions,
  cardLabel,
  homeFeature,
  type CardProgress,
  type HomeRow,
  type TrailerDevice,
} from '@filmes/finder/home'
import { useEffect, useRef, type ReactNode } from 'react'
import type { CardMarks } from '../card-marks'
import { FinderHero, HeroActions } from './finder-hero'
import { FinderCard } from './finder-card'
import { CardMenu } from './card-menu'
import { Avatar } from './avatar'
import { buttonClass, HERO_FOCUS } from './button-class'
import { cx } from './cx'
import { Popover } from './popover'
import { Icon } from './icons'

// The Finder's home (#1953): a hero with the first of Para você (muted
// trailer where there is one and the device can afford it), then the rows,
// each a track that scrolls sideways. The arrows walk the cards as the
// TV's D-pad does: left and right in a row, up and down between rows, and
// up from the first row to the hero's buttons.

export type HomeFilm = CardProgress & {
  id: string
  title: string
  year?: number | null
  poster?: string | null
  backdrop?: string | null
  synopsis?: string | null
  runtimeMinutes?: number | null
  imdbRating?: number | null
  kind?: 'film' | 'show'
  trailer?: string | null
  /** The list of hers it is on: `filmes`, or the service it came from. */
  watchlist?: string | null
  /** Continuar assistindo: where she stopped. */
  position?: number
  /** The Casa she stopped in, which Remover names (#2030). */
  household?: string
  episode?: { code: string } | null
}

/** The keys that move focus across the home, as a D-pad does. */
function walk(home: HTMLElement, event: KeyboardEvent) {
  const moves: Record<string, [number, number]> = {
    ArrowLeft: [0, -1],
    ArrowRight: [0, 1],
    ArrowUp: [-1, 0],
    ArrowDown: [1, 0],
  }
  const move = moves[event.key]
  const from = (event.target as HTMLElement).closest<HTMLElement>(
    '[data-home-row]',
  )
  if (!move || !from) return
  const cellsOf = (row: number) => [
    ...home.querySelectorAll<HTMLElement>(`[data-home-row="${row}"]`),
  ]
  const row = Number(from.dataset.homeRow)
  const current = cellsOf(row)
  const column = current.indexOf(from) + move[1]
  const cells = move[0] ? cellsOf(row + move[0]) : current
  const target = move[0]
    ? cells[Math.min(column, cells.length - 1)]
    : cells[column]
  if (!target) return
  event.preventDefault()
  target.focus()
  target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

/** A card of a row, under its sheet. */
function RowCard({
  film: given,
  row,
  index,
  priority,
  href,
  marks,
}: {
  film: HomeFilm
  row: string
  index: number
  priority: boolean
  marks?: CardMarks
  href: (id: string) => string
}) {
  const film = marks?.film(given) ?? given
  const play = cardActions(film, row).primary === 'play'
  const details = href(film.id)
  const playback = details + '&continuar=sim'
  return (
    <CardMenu
      href={details}
      playHref={playback}
      film={film}
      row={row}
      marks={marks?.menu(given)}
    >
      <a
        data-reload
        href={play ? playback : details}
        data-home-row={index}
        aria-label={cardLabel(film) + (play ? ', continuar assistindo' : '')}
        className={cx(
          'block rounded-md no-underline motion-safe:transition-transform motion-safe:focus-visible:scale-105',
          HERO_FOCUS,
        )}
      >
        <FinderCard menu film={film} priority={priority} />
      </a>
    </CardMenu>
  )
}

function FinderRow({
  row,
  index,
  href,
  marks,
}: {
  row: HomeRow<HomeFilm>
  index: number
  marks?: CardMarks
  href: (id: string) => string
}) {
  const id = 'finder-row-' + row.key
  return (
    <section aria-labelledby={id} className="flex flex-col gap-group">
      <h2
        id={id}
        className="px-gutter text-title-m text-fg min-[900px]:px-gutter-wide"
      >
        {row.title}
      </h2>
      <ol className="flex snap-x snap-mandatory scroll-px-gutter gap-group overflow-x-auto px-gutter -my-2 py-2 [scrollbar-width:none] min-[900px]:scroll-px-gutter-wide min-[900px]:px-gutter-wide">
        {row.films.map((film, column) => (
          <li
            key={film.id}
            className="shrink-0 snap-start"
            style={{ width: 'clamp(112px, 22.5vw, 160px)' }}
          >
            <RowCard
              film={film}
              row={row.key}
              index={index}
              priority={index < 2 && column < 6}
              href={href}
              marks={marks}
            />
          </li>
        ))}
      </ol>
    </section>
  )
}

type BarViewer = {
  name: string
  avatar?: { initial: string; color?: number; id?: string }
}

/** The avatars that open the menu; a person on the picker, before anyone
 * is chosen. */
function MenuFace({ viewers }: { viewers: readonly BarViewer[] }) {
  if (!viewers.length) return <Icon name="you" />
  return (
    <span className="flex -space-x-1.5">
      {viewers.slice(0, 3).map((viewer) => (
        <Avatar
          key={viewer.name}
          person={{
            name: viewer.name,
            initial: viewer.avatar?.initial ?? viewer.name.slice(0, 1),
            color: viewer.avatar?.color ?? 1,
            ...(viewer.avatar?.id && { id: viewer.avatar.id }),
          }}
        />
      ))}
    </span>
  )
}

/** A row of the avatar menu. */
export const FINDER_MENU_ITEM =
  'flex min-h-11 items-center rounded-md px-3 text-body-m text-fg no-underline hover:bg-sunken aria-[current=page]:text-brand-ink ' +
  HERO_FOCUS

/** The viewers' avatars open profile switching and settings. */
export function FinderBarActions({
  viewers,
  children,
}: {
  viewers: readonly BarViewer[]
  children: ReactNode
}) {
  return (
    <Popover
      label="Menu do perfil"
      align="end"
      triggerClassName={cx(
        'inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-full px-2 text-fg hover:bg-sunken',
        HERO_FOCUS,
      )}
      trigger={
        <>
          <MenuFace viewers={viewers} />
          <Icon name="chevronDown" size={16} className="text-fg-2" />
        </>
      }
      popupClassName="w-64 p-2"
    >
      {children}
    </Popover>
  )
}

type FinderHomeProps = {
  attendees?: readonly string[]
  rows: readonly HomeRow<HomeFilm>[]
  href: (id: string) => string
  /** The page's name for a screen reader: whose home it is. */
  heading: ReactNode
  /** What an empty home says. */
  empty: ReactNode
  trailerDevice?: TrailerDevice
  /** What the one who chooses says of the cards (#2968). */
  marks?: CardMarks
}

/** Where the hero's button goes: it plays at once, or a series she has not
 * started opens its page. */
const playHref = (film: HomeFilm, href: (id: string) => string) =>
  href(film.id) + (heroAction(film).playsAtOnce ? '&continuar=sim' : '')

function HomeLead({
  attendees,
  rows,
  href,
  empty,
  trailerDevice,
}: Omit<FinderHomeProps, 'heading' | 'marks'>) {
  const feature = homeFeature(rows, attendees)
  const first = rows.find((row) => row.key === 'grupo')?.films[0]
  return feature?.kind === 'session' ? (
    <section
      aria-labelledby="active-session"
      className="mx-gutter mt-4 flex flex-col gap-2 rounded-md bg-raised p-4 min-[900px]:mx-gutter-wide"
    >
      <h2 id="active-session" className="text-title-l">
        {feature.title}
      </h2>
      <p className="text-body-m text-fg-2">{feature.attendees}</p>
      {first ? (
        <>
          <p className="text-title-m">{first.title}</p>
          <HeroActions film={first} href={playHref(first, href)} />
        </>
      ) : (
        empty
      )}
    </section>
  ) : feature ? (
    <FinderHero
      title={feature.title}
      film={feature.film}
      href={playHref(feature.film, href)}
      trailerDevice={trailerDevice}
    />
  ) : (
    <div className="px-gutter pt-8 min-[900px]:px-gutter-wide">{empty}</div>
  )
}

export function FinderHome({
  attendees,
  rows,
  href,
  heading,
  empty,
  trailerDevice,
  marks,
}: FinderHomeProps) {
  const home = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const node = home.current
    if (!node) return
    // The arrows only move focus between the links inside, as a D-pad
    // does; each link is reachable by Tab too.
    const keys = (event: KeyboardEvent) => walk(node, event)
    node.addEventListener('keydown', keys)
    return () => node.removeEventListener('keydown', keys)
  }, [])
  return (
    <div ref={home} className="flex flex-col gap-section">
      <h1 className="sr-only">{heading}</h1>
      <HomeLead
        attendees={attendees}
        rows={rows}
        href={href}
        empty={empty}
        trailerDevice={trailerDevice}
      />
      <div className="px-gutter min-[900px]:px-gutter-wide">
        <a
          data-reload
          href="/perfis"
          data-home-row={-1}
          className={buttonClass({
            variant: 'secondary',
            size: 'hero',
          })}
        >
          {ASK_FILM.title}
        </a>
      </div>
      {rows.map((row, index) => (
        <FinderRow
          key={row.key}
          row={row}
          index={index}
          href={href}
          marks={marks}
        />
      ))}
    </div>
  )
}
