import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import {
  createRootRouteWithContext,
  Asset,
  ClientOnly,
  HeadContent,
  useTags,
  Outlet,
  Scripts,
  redirect,
  useLocation,
} from '@tanstack/react-router'
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import css from '../ui/app.css?url'
// Inlined as a data URL so the tab's icon costs no request (perf budget).
import icon from '../../public/favicon.svg?inline'
import { EARLY_PRESS_SCRIPT } from '#/ui/early-press-script'
import { POSTER_SIZE_SCRIPT } from '#/ui/poster-size-script'
import {
  type ThemePreference,
  viewingPath,
  viewerTheme,
} from '@filmes/finder/viewer-theme'
import { ownerQuery } from '#/content/owner'
import { notePageAccess, pageAccess } from '#/content/page-access'
import { followPlayTaps } from '#/ui/play-now'
import { ProfileRefusals } from '#/ui/profile-refusals'
import NavigationRecovery from '#/ui/navigation-recovery'
import { Intro } from '#/ui/intro'
import { OutsideShell, VisitorNotFound } from '#/ui/outside-shell'
import { LoadFailed } from '#/ui/lost-page'
import { reportSheet } from '#/ui/report-sheet'
import { openStorage } from '#/ui/open-storage'
import { expireStarts, FORGET_SITE_STARTS } from '@filmes/finder/pending-starts'
import { expireCodes } from '@filmes/finder/playback-code'
import { useTrackCameFrom } from '#/ui/came-from'
import {
  HIDE_ANDROID_PROMPT,
  useAppInvite,
  useServiceWorker,
  titleOf,
} from '#/ui/page-pending'
import { sendWaitingFailures } from '#/ui/page-failures'
import { pageReady } from '#/ui/page-openings'
import { rootPreview } from '#/ui/link-preview'
import { siteOrigin } from '#/content/site-origin'

// The root route is never split: what it imports loads on every hydrated
// page. The app shell (its search, menu and tabs) loads only when a
// Dono meets the 404 here; every other Dono page gets it from `_owner`'s
// chunk (#898).
const AppShell = lazy(async () => ({
  default: (await import('#/ui/shell')).AppShell,
}))
const NotFound = lazy(async () => ({
  default: (await import('#/ui/not-found')).NotFound,
}))

// TanStack Devtools (#3493), for `pnpm dev` alone: the build drops it.
const Devtools = import.meta.env.DEV
  ? lazy(() => import('#/ui/devtools'))
  : () => null

reportSheet.load = () => import('#/ui/report-problem')

const loadInvite = () => import('#/ui/app-invite')

/** The app invite, loaded with no Suspense: a boundary that shows its
 * fallback while the page hydrates makes React hold the page's own boundary
 * back 300 ms, and the first taps are lost. */
function AppInvite() {
  const path = useAppInvite()
  const [Invite, setInvite] =
    useState<typeof import('#/ui/app-invite').default>()
  useEffect(() => {
    if (!path) return
    loadInvite().then(
      (loaded) => setInvite(() => loaded.default),
      // Without network, no invite on this visit.
      () => {},
    )
  }, [path])
  return path && Invite ? <Invite path={path} /> : null
}

/** What every route reads from the router's context. */
interface RouterContext {
  /** TanStack Query's client of this router (#894). */
  readonly queryClient: QueryClient
}

export const Route = createRootRouteWithContext<RouterContext>()({
  // Who is logged in: the Dono gate (`_owner.tsx`), `/entrar` and the 404
  // read it from the context. It comes from the Query client, so a
  // navigation does not wait for the server to say it again (#995). The
  // site's address is every page's, for its link preview (#1994): a page's
  // `head` reads it as `match.context.origin`.
  beforeLoad: async ({ context: { queryClient }, location, preload }) => {
    await notePageAccess(queryClient)
    const [owner, origin] = await Promise.all([
      queryClient.ensureQueryData(ownerQuery),
      siteOrigin(),
    ])
    // Another tab opened another profile (#3677): nothing on this page is of
    // it, so the next one starts from nothing.
    if (!import.meta.env.SSR && !preload) {
      const { profile } = document.documentElement.dataset
      if (profile && profile !== owner?.person)
        throw redirect({ href: location.href, reloadDocument: true })
    }
    return { owner, origin }
  },
  // Each page's title, from the deepest match (`ui/page-title.ts`); an
  // address that leads nowhere is "Página não encontrada". The site's link
  // preview with the default card (`ui/link-preview.ts`), which a page with
  // a card of its own writes over.
  head: ({ match, matches }) => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: titleOf(matches) },
      ...rootPreview(
        // Unknown when the root did not open: the page still needs its CSS.
        match.context.origin || '',
        matches.at(-1)?.pathname ?? match.pathname,
      ),
    ],
    // The self-hosted fonts (`platform/pwa.ts`), the same file the MCP
    // Apps view links from the app's origin.
    links: [
      { rel: 'stylesheet', href: '/fonts/fonts.css' },
      { rel: 'stylesheet', href: css },
      { rel: 'icon', type: 'image/svg+xml', href: icon },
      { rel: 'manifest', href: '/manifest.webmanifest' },
      { rel: 'apple-touch-icon', href: '/apple-touch-icon.png?finder' },
    ],
  }),
  component: Root,
  errorComponent: RootFailed,
  notFoundComponent: RootNotFound,
})

/** An address no route has: inside the app shell for a Dono, and with the
 * bar and Entrar for anyone else. */
function RootNotFound() {
  const { owner } = Route.useRouteContext()
  const { pathname } = useLocation()
  if (!owner)
    return (
      <OutsideShell>
        <VisitorNotFound />
      </OutsideShell>
    )
  return (
    <Suspense fallback={null}>
      <AppShell owner={owner} path={pathname} alert={null}>
        <NotFound />
      </AppShell>
    </Suspense>
  )
}

// A direct visit to Entrar only needs ordinary links. Keep the head (including
// the manifest and CSS) and register the worker without booting the SPA.
// On Explore, title pages and a visitor's Início, start scripts from the end of the document.
// Module preloads compete with the stylesheet and the first usable links.
function ContentFirstHead() {
  return useTags().map((tag) =>
    tag.tag === 'link' && tag.attrs?.rel === 'modulepreload' ? null : (
      <Asset {...tag} key={JSON.stringify(tag)} />
    ),
  )
}

/** On Explore, title pages and a visitor's Início. */
const readsFirst = (pathname: string, visitor: boolean) =>
  (visitor && pathname === '/') ||
  /^\/(explorar$|filme\/|serie\/)/.test(pathname)

/** What a play left here past its seven days. */
function expirePlays() {
  const storage = openStorage()
  if (!storage) return
  expireStarts(storage)
  expireCodes(storage)
}

function Root() {
  const { owner } = Route.useRouteContext()
  const { pathname } = useLocation()
  useServiceWorker()
  useTrackCameFrom()
  useEffect(sendWaitingFailures, [])
  useEffect(pageReady, [])
  useEffect(expirePlays, [])
  useEffect(followPlayTaps, [])
  return (
    // The Casa's page names whom it shows, which may not be who was open.
    <Document owner={pathname === '/perfis' ? null : owner}>
      <Intro />
      <Outlet />
      <NavigationRecovery />
      <ProfileRefusals />
      <AppInvite />
      {import.meta.env.DEV && (
        <ClientOnly>
          <Suspense>
            <Devtools />
          </Suspense>
        </ClientOnly>
      )}
    </Document>
  )
}

/** The page where the root itself did not open: with nobody's profile, only
 * the picker (#3678). In a document of its own, as nothing else draws one. */
function RootFailed({ error }: { error: unknown }) {
  return (
    <Document owner={null} failed>
      <LoadFailed error={error} />
    </Document>
  )
}

function Document({
  owner,
  failed = false,
  children,
}: {
  owner: { person: string; theme?: ThemePreference; cast?: string } | null
  /** Not the page of this address: it always comes alive. */
  failed?: boolean
  children: ReactNode
}) {
  const { pathname } = useLocation()
  const access = pageAccess(useQueryClient())
  const { person, cast, theme } = owner ?? {}
  const staticLogin = import.meta.env.SSR && !failed && pathname === '/entrar'
  const contentFirst = !failed && (staticLogin || readsFirst(pathname, !owner))
  return (
    // `data-build` is the version this tab is on (`ui/next-version.ts`).
    // Two scripts mark <html> before hydration: the size of the posters and
    // the intro (`ui/intro.tsx`). A third hides Android's install prompt, and
    // a fourth answers a tab or a menu at the press.
    <html
      lang="pt-BR"
      data-build={import.meta.env.FINDER_BUILD}
      // Whose page this is (`@filmes/finder/web-profile`).
      data-profile={person}
      data-access={access}
      data-cast={cast}
      data-theme={viewerTheme(viewingPath(pathname), theme)}
      suppressHydrationWarning
    >
      <head>{contentFirst ? <ContentFirstHead /> : <HeadContent />}</head>
      <body>
        <script>{POSTER_SIZE_SCRIPT}</script>
        <script>{HIDE_ANDROID_PROMPT}</script>
        {/* Empty in the browser's own code, which keeps the server's. */}
        <script suppressHydrationWarning>{EARLY_PRESS_SCRIPT}</script>
        {children}
        {staticLogin ? (
          <script>{`try {for (const k of ['pages.v1','failures','profile']) localStorage.removeItem('finder.'+k)} catch {} ${FORGET_SITE_STARTS} if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js', {scope:'/'}).catch(() => {}))`}</script>
        ) : (
          <Scripts />
        )}
      </body>
    </html>
  )
}
