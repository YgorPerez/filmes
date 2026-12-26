import type { QueryClient } from '@tanstack/react-query'
import {
  createRootRouteWithContext,
  Asset,
  ClientOnly,
  HeadContent,
  useTags,
  Outlet,
  Scripts,
  useLocation,
} from '@tanstack/react-router'
import { lazy, Suspense, useEffect, useState } from 'react'
import css from '../ui/app.css?url'
// Inlined as a data URL so the tab's icon costs no request (perf budget).
import icon from '../../public/favicon.svg?inline'
import { POSTER_SIZE_SCRIPT } from '#/ui/poster-size-script'
import { viewingPath, viewerTheme } from '@filmes/finder/viewer-theme'
import { ownerQuery } from '#/content/owner'
import { ProfileRefusals } from '#/ui/profile-refusals'
import NavigationRecovery from '#/ui/navigation-recovery'
import { Intro } from '#/ui/intro'
import { OutsideShell, VisitorNotFound } from '#/ui/outside-shell'
import { reportSheet } from '#/ui/report-sheet'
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

/** The page on the screen is a profile's that is no longer the one open. */
function drawnForAnother(person: string | undefined) {
  const { profile } = document.documentElement.dataset
  return profile !== undefined && profile !== person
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
    const [owner, origin] = await Promise.all([
      queryClient.ensureQueryData(ownerQuery),
      siteOrigin(),
    ])
    // Another tab opened another profile (#3677): nothing on this page is of
    // it, so the next one starts from nothing.
    if (!import.meta.env.SSR && !preload && drawnForAnother(owner?.person)) {
      window.location.assign(location.href)
      await new Promise(() => {})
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
        match.context.origin,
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

function Root() {
  const { owner } = Route.useRouteContext()
  const { pathname } = useLocation()
  const staticLogin = import.meta.env.SSR && pathname === '/entrar'
  const contentFirst =
    staticLogin ||
    (!owner && pathname === '/') ||
    /^\/(explorar$|filme\/|serie\/)/.test(pathname)
  useServiceWorker()
  useTrackCameFrom()
  useEffect(sendWaitingFailures, [])
  useEffect(pageReady, [])
  return (
    // `data-build` is the version this tab is on (`ui/next-version.ts`).
    // Two scripts mark <html> before hydration: the size of the posters and
    // the intro (`ui/intro.tsx`). A third hides Android's install prompt.
    <html
      lang="pt-BR"
      data-build={import.meta.env.FINDER_BUILD}
      // Whose page this is (`@filmes/finder/web-profile`).
      data-profile={owner?.person}
      data-theme={viewerTheme(viewingPath(pathname), owner?.theme)}
      suppressHydrationWarning
    >
      <head>{contentFirst ? <ContentFirstHead /> : <HeadContent />}</head>
      <body>
        <script>{POSTER_SIZE_SCRIPT}</script>
        <script>{HIDE_ANDROID_PROMPT}</script>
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
        {staticLogin ? (
          <script>{`try {localStorage.removeItem('finder.pages.v1');localStorage.removeItem('finder.failures')} catch {} if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js', {scope:'/'}).catch(() => {}))`}</script>
        ) : (
          <Scripts />
        )}
      </body>
    </html>
  )
}
