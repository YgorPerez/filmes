import type { ReactNode } from 'react'
import { BLOCKED_PATH } from '#/content/moderation-form'
import { ARRIVALS_PATH } from '#/content/arrivals'
import { ACCOUNT_PAGE, MY_DATA_PAGE } from '#/content/my-taste-tabs'
import { RELEASES_PATH } from '#/content/releases-address'
import { galleryHref } from '#/content/gallery-search'
import { buttonClass } from './ds/button-class'
import { LinkList } from './ds/link-list'
import { InstallRow } from './install-row'
import { shelvesOf } from './editorial-shelves'
import { TAB_LANDINGS } from './tab-landings.copy'

// The tab landings (#987, map #985): Explorar, Amigos and Você open on the
// list of what lives under them, one row per screen (`ds/link-list.tsx`),
// so every screen is one tap from its tab's landing and there is no other
// menu. Hoje is the home, which keeps its own screen and ends with the
// same list (`TodayMore`). Built from the design system's pieces; the
// screens they lead to move in their own tickets (#991–#994).

const { today, explore, friends, you } = TAB_LANDINGS

/** A landing's column and room: the design system's canvas under it.
 * From 900px the wide column, with the lists two by two beside each other
 * and `top` (a search) across both, so the right half is not empty
 * (#1427). */
function Landing({
  title,
  lead,
  top,
  single = false,
  children,
}: {
  title: string
  /** Under the title: the e-mail she entered with, on Você. */
  lead?: ReactNode
  /** Over the lists, the width of both columns. */
  top?: ReactNode
  /** One column at every width: Amigos' Feed, which reads down (#1456). */
  single?: boolean
  children: ReactNode
}) {
  // The page's `main`, so a screen reader jumps to it (#1060).
  return (
    <main className="bg-canvas font-ui text-fg">
      <div className="mx-auto flex max-w-page flex-col gap-6 px-4 pt-6 pb-10 min-[900px]:max-w-wide min-[900px]:pt-10">
        <header>
          <h1 className="text-display font-stretch-condensed min-[900px]:text-display-wide">
            {title}
          </h1>
          {lead && <p className="mt-1 text-body-m text-fg-2">{lead}</p>}
        </header>
        {top}
        <div
          className={
            single
              ? 'flex max-w-page flex-col gap-6'
              : 'flex flex-col gap-6 min-[900px]:grid min-[900px]:grid-cols-2 min-[900px]:items-start min-[900px]:gap-x-8'
          }
        >
          {children}
        </div>
      </div>
    </main>
  )
}

/** The end of Hoje (the home): the Sessões no card there leads to. */
export function TodayMore({
  toTell,
}: {
  /** The Sessões waiting for their Como foi; null leaves "Para contar"
   * out, for a Dono with no Nota yet (#1109). */
  toTell: string | null
}) {
  return (
    <div className="bg-canvas font-ui">
      <div className="mx-auto max-w-page px-4 py-6">
        <LinkList
          title={today.title}
          items={[
            { href: '/sessoes', ...today.sessions },
            ...(toTell === null ? [] : [{ href: toTell, ...today.toTell }]),
          ]}
        />
      </div>
    </div>
  )
}

/** Explorar: the Catálogo search, the places to browse, and the
 * Galeria's editorial shelves, each one tap from here (#992). The search
 * box is the way to Buscar, not a row too; Chegou only for a Dono with a
 * Casa that has Serviços (#1419). */
export function ExploreLanding({
  search,
  arrivals,
}: {
  /** The Catálogo search box (`global-search.tsx`). */
  search: ReactNode
  /** Whether one of her Casas has Serviços: Chegou has something to say. */
  arrivals: boolean
}) {
  return (
    <Landing title={explore.title} top={search}>
      <LinkList
        title={explore.places}
        items={[
          { href: '/galeria', ...explore.gallery, preload: true },
          { href: RELEASES_PATH, ...explore.releases },
          ...(arrivals ? [{ href: ARRIVALS_PATH, ...explore.arrivals }] : []),
          { href: '/galeria/avaliar', ...explore.rate },
        ]}
      />
      <LinkList
        title={explore.shelves}
        items={shelvesOf(explore.topRated).map((shelf) => ({
          href: galleryHref(shelf.search),
          label: shelf.label,
        }))}
      />
    </Landing>
  )
}

/** Amigos: the Feed on the screen (#1456), with her other places in a
 * row over it (her follows, the Pessoas she watches with, whom she
 * blocked) and the search for someone to follow. The route reads the
 * Feed and the search and passes them in, so the home, which shows
 * `TodayMore`, does not carry the Feed's code. `handle` is her Perfil's. */
export function FriendsLanding({
  handle,
  people,
  children,
}: {
  handle: string
  /** The search for Perfis to follow (`profile-search.tsx`). */
  people: ReactNode
  /** The Feed (`feed.tsx`'s `FeedList`). */
  children: ReactNode
}) {
  const perfil = `/u/${encodeURIComponent(handle)}`
  return (
    <Landing
      title={friends.title}
      single
      top={
        <div className="flex max-w-page flex-col gap-4">
          <PlacesRow
            label={friends.places}
            items={[
              { href: `${perfil}/seguindo`, label: friends.following },
              { href: `${perfil}/seguidores`, label: friends.followers },
              { href: '/pessoas', label: friends.people },
              { href: BLOCKED_PATH, label: friends.blocked },
            ]}
          />
          {people}
        </div>
      }
    >
      <section aria-labelledby="amigos-feed" className="flex flex-col gap-2">
        <h2 id="amigos-feed" className="text-title-m">
          {friends.feed}
        </h2>
        {children}
      </section>
    </Landing>
  )
}

/** A compact row of places: short text links that wrap, each 44px tall. */
function PlacesRow({
  label,
  items,
}: {
  label: string
  items: readonly { href: string; label: string }[]
}) {
  return (
    <nav aria-label={label}>
      <ul className="-ml-2 flex flex-wrap gap-x-2">
        {items.map((item) => (
          <li key={item.href}>
            <a href={item.href} className={buttonClass({ variant: 'quiet' })}>
              {item.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}

/** Você, the one menu of her own places (#1419): her name and e-mail,
 * her taste (one door, Meu gosto, which holds Notas and Importar, #1456),
 * her record, her account and devices (with "Instalar o app"
 * on a phone's browser, #1302), Operações for an admin, and Sair. Each
 * place once (#1230): what lives in Meu gosto (Programas, Como o app
 * escolhe, Importar, the queue, the Trakt) is reached from there, and
 * Meu gosto has no row of Você's (its Diário, Estatísticas, Dados and
 * Conta are here only). */
export function YouLanding({
  name,
  email,
  handle,
  stats,
  admin,
  pushFailing,
}: {
  name: string
  email: string
  /** Her Perfil's handle (her slug). */
  handle: string
  /** Her Estatísticas' address. */
  stats: string
  admin: boolean
  /** The push keeps failing: Operações says so, for an admin. */
  pushFailing: boolean
}) {
  return (
    <Landing
      title={name}
      lead={
        <>
          <span className="sr-only">{you.signedInAs} </span>
          {email}
        </>
      }
    >
      <LinkList
        title={you.taste}
        items={[{ href: '/meu-gosto', ...you.myTaste }]}
      />
      {/* The longest list owns the right column on a desktop, so her
          settings sit under her taste with no hole between (#1427). */}
      <div className="min-[900px]:col-start-2 min-[900px]:row-span-2 min-[900px]:row-start-1">
        <LinkList
          title={you.record}
          items={[
            { href: '/diario', ...you.diary },
            { href: '/listas', ...you.lists },
            { href: stats, ...you.stats },
            { href: `/u/${encodeURIComponent(handle)}`, ...you.profile },
            { href: '/casas', ...you.households },
          ]}
        />
      </div>
      <div className="flex flex-col gap-6">
        <LinkList
          title={you.settings}
          items={settingsLinks(admin, pushFailing)}
        >
          <InstallRow />
        </LinkList>
        <Logout />
      </div>
    </Landing>
  )
}

/** Her account and devices, and Operações for an admin. */
const settingsLinks = (admin: boolean, pushFailing: boolean) => [
  { href: MY_DATA_PAGE, ...you.data },
  { href: `${ACCOUNT_PAGE}#avisos`, ...you.notifications },
  { href: ACCOUNT_PAGE, ...you.account },
  ...(admin
    ? [
        {
          href: '/operacoes',
          ...you.operations,
          aside: pushFailing ? you.pushFailing : undefined,
        },
      ]
    : []),
]

function Logout() {
  return (
    <form method="post" action="/auth/logout">
      <button
        type="submit"
        className={buttonClass({ variant: 'secondary', className: 'w-full' })}
      >
        {you.logout}
      </button>
    </form>
  )
}
