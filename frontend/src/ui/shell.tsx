import { useEffect, type ReactNode } from 'react'
import type { PushStatus } from '@filmes/engine'
import { MY_TASTE, statsPath } from '#/content/paths'
import { RELEASES_PATH } from '#/content/releases-address'
import { GlobalSearch } from './global-search'
import { Icon, type IconName } from './kit/icon'
import { MENU_ROW } from './kit/menu-row'
import { Avatar } from './kit/person'
import { CREDITS_PATH, SiteFooter } from './kit/site-footer'
import { Alert } from './kit/status'
import { NotFound } from './lost'
import { BAR, Brand, OutsideShell } from './outside-shell'
import { SHELL } from './shell.copy'

// The app shell (DESIGN.md, Barra do topo e abas): the case-black top bar
// with "filmes", the Catálogo search (#476) and the Dono's avatar, which
// opens her menu (Feed, Diário, Listas, Estatísticas, Casas, Lançamentos,
// Operações for an admin, and Sair); on the phone the five tabs sit fixed
// at the bottom, and from 900px they move up into a second row of the top
// bar, each with its name (#921). A screen with its own action bar (the
// Cartaz's Enviar, Contar, Dar notas, the Galeria's, Nova Sessão), marked
// `data-action-bar`, hides the bottom tabs while the bar is on the page:
// one fixed bar at the bottom, never two. An admin also sees, under the
// bar, the strip of a push that keeps failing. Under the page, the footer
// with the sources' credits (#292). Every Dono page sits in it; `/entrar`
// does not. The bar and the footer share the page's column (`max-w-page`,
// or `max-w-wide` from 900px for a `wide` page), so at the desktop
// "filmes", the page and the footer start on one left edge.
// `OutsideShell` (`outside-shell.tsx`) is the frame of a page with no
// Dono: the bar with "filmes" alone, the page and the footer.

type Tab = {
  key: keyof typeof SHELL.items
  href: string
  icon: IconName
  /** The paths it is the current tab for, besides its own. */
  also?: readonly string[]
}

const TABS: readonly Tab[] = [
  // The Feed (#599) is in the account menu, and Início is its section:
  // five tabs fit a phone's 390px (#921).
  { key: 'home', href: '/', icon: 'home', also: ['/feed'] },
  { key: 'sessions', href: '/sessoes', icon: 'film' },
  { key: 'gallery', href: '/galeria', icon: 'gallery' },
  // The Casas are groups of Pessoas (#487), under their tab.
  { key: 'people', href: '/pessoas', icon: 'people', also: ['/casas'] },
  // `/trakt` is reached from Meu gosto's imports (#274), `/listas` from
  // its Perfil card (#596), `/diario` beside Dar notas (#593).
  {
    key: 'taste',
    href: MY_TASTE,
    icon: 'taste',
    also: ['/trakt', '/listas', '/diario'],
  },
]

const under = (path: string, root: string) =>
  path === root || path.startsWith(`${root}/`)

/** The section `path` sits in: the Dono's own Pessoa pages (her
 * Estatísticas, her Retrospectiva) are Meu gosto's, though their address is
 * under `/pessoas` (#921). */
const sectionOf = (path: string, self: string) =>
  under(path, `/pessoas/${encodeURIComponent(self)}`) ? MY_TASTE : path

/** The tab `path` belongs to: Início only for `/` itself, and the Feed. */
const isCurrent = (tab: Tab, path: string) =>
  (tab.href === '/' && path === '/') ||
  [...(tab.href === '/' ? [] : [tab.href]), ...(tab.also ?? [])].some((root) =>
    under(path, root),
  )

/** The page's column: the 720px of most pages, or the wide variant. */
export const columnOf = (wide: boolean) =>
  wide ? 'max-w-page min-[900px]:max-w-wide' : 'max-w-page'

/** The icon on the orange disc of the current tab (85%), in `on-sticker`
 * in both themes (The Sticker Ink Rule). */
function TabIcon({ icon, current }: { icon: IconName; current: boolean }) {
  return (
    <span
      className={`grid size-[30px] shrink-0 place-items-center rounded-round ${
        current ? 'bg-sticker-orange/85 text-on-sticker' : ''
      }`}
    >
      <Icon name={icon} />
    </span>
  )
}

function Tabs({
  path,
  place,
  wide,
}: {
  path: string
  place: 'top' | 'bottom'
  wide: boolean
}) {
  const bottom = place === 'bottom'
  return (
    <nav
      aria-label={SHELL.tabs}
      data-tab-bar={bottom ? '' : undefined}
      className={
        bottom
          ? 'fixed inset-x-0 bottom-0 z-10 border-t border-rule bg-surface pb-tab-safe min-[900px]:hidden group-has-[[data-action-bar]]/shell:hidden'
          : 'hidden min-[900px]:block'
      }
    >
      <ul
        className={
          bottom
            ? 'mx-auto flex max-w-page'
            : `mx-auto flex items-center gap-2xs px-2xl pb-2xs ${columnOf(wide)}`
        }
      >
        {TABS.map((tab) => {
          const current = isCurrent(tab, path)
          return (
            <li key={tab.key} className={bottom ? 'min-w-0 flex-1' : undefined}>
              <a
                href={tab.href}
                aria-current={current ? 'page' : undefined}
                className={`flex items-center font-display no-underline ${
                  bottom
                    ? 'min-h-[54px] flex-col justify-center gap-0.75 pt-1.25 text-tab'
                    : 'min-h-touch gap-xs rounded-nav-row pr-md pl-2xs text-control whitespace-nowrap'
                } ${
                  current
                    ? `font-bold ${bottom ? 'text-ink' : 'text-case-ink'}`
                    : bottom
                      ? 'text-ink-2'
                      : 'text-case-ink-2 hover:text-case-ink'
                }`}
              >
                <TabIcon icon={tab.icon} current={current} />
                <span className={bottom ? 'truncate' : undefined}>
                  {SHELL.items[tab.key]}
                </span>
              </a>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

/** The room a screen's action bar takes at the bottom of the window, in
 * `--action-bar-room` on the page, so what is scrolled into view or
 * focused stops above it (`scroll-padding-bottom`, `base.css`). The bar
 * comes and goes with the screen (the Galeria's only while a film is
 * open), so the page is watched for it. */
function useActionBarRoom() {
  useEffect(() => {
    const root = document.documentElement
    let bar: Element | null = null
    let room = ''
    const sizes = new ResizeObserver(() => measure())
    const measure = () => {
      const found = document.querySelector('[data-action-bar]')
      if (found !== bar) {
        if (bar) sizes.unobserve(bar)
        bar = found
        if (bar) sizes.observe(bar)
      }
      const next = bar
        ? `${Math.ceil(bar.getBoundingClientRect().height)}px`
        : ''
      if (next === room) return
      room = next
      if (next) root.style.setProperty('--action-bar-room', next)
      else root.style.removeProperty('--action-bar-room')
    }
    const changes = new MutationObserver(measure)
    changes.observe(document.body, { childList: true, subtree: true })
    measure()
    return () => {
      changes.disconnect()
      sizes.disconnect()
      root.style.removeProperty('--action-bar-room')
    }
  }, [])
}

/** The strip under the top bar while pushes keep failing (`alert`, after
 * three in a row), for an admin: `surface-2`, ink and the alert icon. */
function PushStrip({ status, wide }: { status: PushStatus; wide: boolean }) {
  return (
    <div className="border-b border-rule bg-surface-2 text-ink">
      <Alert
        strip
        className={`mx-auto px-2xl py-md text-meta ${columnOf(wide)}`}
      >
        {SHELL.pushBanner(status.pending, status.failures)}{' '}
        <a
          href="/operacoes#envio"
          className="font-semibold text-ink underline underline-offset-3"
        >
          {SHELL.pushBannerLink}
        </a>
      </Alert>
    </div>
  )
}

/** `person`: her slug, for her Estatísticas in the menu. */
export type ShellOwner = {
  name: string
  person: string
  admin: boolean
  email: string
}

/** One row of the account menu: a page, marked when it is the one open. */
function MenuLink({
  href,
  icon,
  path,
  children,
}: {
  href: string
  icon: IconName
  path: string
  children: ReactNode
}) {
  return (
    <li>
      <a
        href={href}
        aria-current={under(path, href) ? 'page' : undefined}
        className={MENU_ROW}
      >
        <Icon name={icon} />
        {children}
      </a>
    </li>
  )
}

/** The Dono's avatar, a button that opens her menu: her name and the
 * Google e-mail she entered with, the pages no tab leads to (the Feed, her
 * Diário, Listas and Estatísticas, the Casas, the Lançamentos, #921),
 * Operações for an admin (saying so while the push keeps failing), and Sair
 * by POST. A native popover: it opens without the JavaScript, and a tap
 * outside or Esc closes it. The row of the page open is marked; the avatar
 * is not a place (#921: on Lançamentos it read as a stray ring). */
function AccountMenu({
  owner,
  alert,
  path,
  wide,
}: {
  owner: ShellOwner
  alert: PushStatus | null
  path: string
  wide: boolean
}) {
  const { pages } = SHELL
  return (
    <>
      <button
        type="button"
        popoverTarget="conta"
        aria-label={SHELL.account(owner.name)}
        className="grid size-touch shrink-0 cursor-pointer place-items-center rounded-round"
      >
        <span className="grid place-items-center rounded-round ring-2 ring-case">
          <Avatar
            person={{
              color: 1,
              initial: owner.name.slice(0, 1).toUpperCase(),
              name: owner.name,
            }}
          />
        </span>
      </button>
      <nav
        id="conta"
        popover="auto"
        aria-label={SHELL.menu}
        className={`fixed inset-auto top-[60px] m-0 max-h-[calc(100dvh-76px)] w-[240px] overflow-y-auto rounded-card border border-rule bg-surface p-xs text-ink ${
          wide
            ? 'right-[max(16px,calc((100vw-var(--container-page))/2+16px))] min-[900px]:right-[max(16px,calc((100vw-var(--container-wide))/2+16px))]'
            : 'right-[max(16px,calc((100vw-var(--container-page))/2+16px))]'
        }`}
      >
        <div className="px-md pt-sm pb-xs">
          <p className="truncate font-display text-row-title">{owner.name}</p>
          <p className="truncate text-meta text-ink-2">
            <span className="sr-only">{SHELL.signedInAs} </span>
            {owner.email}
          </p>
        </div>
        <ul className="flex flex-col">
          <MenuLink href="/feed" icon="feed" path={path}>
            {pages.feed}
          </MenuLink>
          <MenuLink href="/diario" icon="diary" path={path}>
            {pages.diary}
          </MenuLink>
          <MenuLink href="/listas" icon="list" path={path}>
            {pages.lists}
          </MenuLink>
          <MenuLink href={statsPath(owner.person)} icon="chart" path={path}>
            {pages.stats}
          </MenuLink>
          <MenuLink href="/casas" icon="household" path={path}>
            {pages.households}
          </MenuLink>
          <MenuLink href={RELEASES_PATH} icon="film" path={path}>
            {pages.releases}
          </MenuLink>
          {owner.admin && (
            <li>
              <a
                href="/operacoes"
                aria-current={under(path, '/operacoes') ? 'page' : undefined}
                className={MENU_ROW}
              >
                <Icon name="tools" />
                {SHELL.operations}
                {alert && (
                  <span className="ml-auto inline-flex items-center gap-2xs font-body text-meta whitespace-nowrap text-ink-2">
                    <Icon name="alert" className="size-4" />
                    <span className="sr-only">{SHELL.pushFailing.hidden}</span>
                    {SHELL.pushFailing.shown}
                  </span>
                )}
              </a>
            </li>
          )}
          <li className="mt-2xs border-t border-rule pt-2xs">
            <form method="post" action="/auth/logout">
              <button type="submit" className={MENU_ROW}>
                <Icon name="logout" />
                {SHELL.logout}
              </button>
            </form>
          </li>
        </ul>
      </nav>
    </>
  )
}

/** Every Dono page: the top bar (with the tabs from 900px), the push strip
 * for an admin, the page, the footer, and the tabs at the bottom on the
 * phone. `path` is the page's, to mark its tab (`""` marks none). `wide`:
 * the page's column is the wide one from 900px (Meu gosto, a Pessoa, the
 * Galeria, a film, a name, Operações). */
export function AppShell({
  owner,
  path,
  alert,
  wide = false,
  search = true,
  children,
}: {
  owner: ShellOwner
  path: string
  alert: PushStatus | null
  wide?: boolean
  /** The bar's search box; a page with a Catálogo search of its own leaves
   * it out, so the screen has one field to search in (#923). */
  search?: boolean
  children: ReactNode
}) {
  useActionBarRoom()
  const section = sectionOf(path, owner.person)
  return (
    <div className="group/shell flex min-h-dvh flex-col">
      <header className="bg-case text-case-ink">
        <div className={`${BAR} gap-lg min-[900px]:gap-xl ${columnOf(wide)}`}>
          <Brand />
          {search ? <GlobalSearch /> : <div className="min-w-0 flex-1" />}
          <div className="flex shrink-0 items-center">
            <AccountMenu owner={owner} alert={alert} path={path} wide={wide} />
          </div>
        </div>
        <Tabs path={section} place="top" wide={wide} />
      </header>
      {/* On Operações the push's own section says it, first. */}
      {alert && !under(path, '/operacoes') && (
        <PushStrip status={alert} wide={wide} />
      )}
      <div className="flex flex-1 flex-col pb-tab-clearance min-[900px]:pb-0 group-has-[[data-action-bar]]/shell:pb-0">
        <div>{children}</div>
        <SiteFooter
          width={wide ? 'wide' : 'page'}
          current={path === CREDITS_PATH}
        />
      </div>
      <Tabs path={section} place="bottom" wide={wide} />
    </div>
  )
}

/** The frame of a public page (the Perfil and its lists, #594, #599) for
 * whoever looks: a visitor's bar with "Entrar", or a Dono's app shell with
 * no tab marked. */
export function PublicShell({
  owner,
  children,
}: {
  owner: ShellOwner | null
  children: ReactNode
}) {
  if (!owner) return <OutsideShell signIn>{children}</OutsideShell>
  return (
    <AppShell owner={owner} path="" alert={null}>
      {children}
    </AppShell>
  )
}

/** A public page's pt-BR 404, in the frame of whoever looks. */
export function PublicNotFound({ owner }: { owner: ShellOwner | null }) {
  if (!owner)
    return (
      <OutsideShell>
        <NotFound owner={false} />
      </OutsideShell>
    )
  return (
    <AppShell owner={owner} path="" alert={null}>
      <NotFound />
    </AppShell>
  )
}
