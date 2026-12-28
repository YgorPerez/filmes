import { guestIntent } from '@filmes/finder/handoff'
import { useHydrated } from '#/ui/post-form'
import {
  createFileRoute,
  Outlet,
  useLocation,
  Link,
} from '@tanstack/react-router'
import {
  guestJoinSearch,
  joinCodeSearch,
  askedLinkPage,
  pickedLinkPath,
  sessionLinkHeaders,
  sessionLinkHome,
  sessionLinkPath,
} from '#/content/paths'
import type { readSessionLink } from '#/content/session-link'
import { sessionPath } from '#/content/paths'
import { GuestJoin } from '#/ui/guest-link'
import { JOIN_CODE } from '#/ui/import-status'
import {
  JoinCodeForm,
  LinkHeader,
  LinkPicker,
  LinkUnavailable,
} from '#/ui/session-link'
import { BrandBar } from '#/ui/brand-bar'
import { SiteFooter } from '#/ui/feed'
import { PARTICIPATION } from '#/ui/billboard-lines'
import { linkPreview } from '#/ui/link-preview'
import { previewHead } from '#/ui/route-head'

/** How long a read of the link serves the next preload or tap. */
const SHARED_MS = 5_000

export const Route = createFileRoute('/participar')({
  // `entrada`: why "Não estou na lista" refused her name (#399), with
  // `quem`, the Presente whose name it is (#1099);
  // `codigo`: why "Tenho um código" sent the code back (#646).
  validateSearch: (search: Record<string, unknown>) => ({
    ...guestJoinSearch(search),
    ...joinCodeSearch(search),
  }),
  // `home`: the link's film list for the chosen Presente, where the child
  // pages go back to. `closed`: the link was issued, but its Session has
  // closed since, with the film it ended with.
  // Her Quem já viu? (#543) is read apart, by her films page (#1059).
  // `beforeLoad` runs on each preload and again on the tap: the read is
  // shared for a few seconds, so tapping her name asks the server once
  // (#1041). A post through `useMutationSubmit` marks it stale.
  beforeLoad: async ({ search, location, context: { queryClient } }) => {
    const asked = askedLinkPage(location.pathname)
    const { link, closed, card } = await queryClient.fetchQuery({
      queryKey: ['participar', search],
      // Not imported above: the entry of every page would carry it.
      queryFn: async () =>
        (await import('#/content/session-link')).readSessionLink({
          data: search,
        }),
      staleTime: SHARED_MS,
    })
    return {
      participation: link,
      closed,
      card,
      home: sessionLinkHome(search),
      asked,
      // No link at all: the page is "Tenho um código" (#646).
      typing: !search.sessao,
    }
  },
  // `covers`: no child page shows (no Presente chosen, or the link is
  // closed or broken), so this page's title is the tab's (pass 4 F7).
  loader: ({ context }) => ({
    covers: !context.participation?.selected,
    title: linkTitle(context),
    meta: linkMeta(context),
  }),
  // The link's preview in a chat, built in the loader (#1995).
  head: previewHead,
  headers: () => sessionLinkHeaders,
  component: SessionLinkRoute,
})

type LinkContext = {
  participation: Awaited<ReturnType<typeof readSessionLink>>['link']
  closed: Awaited<ReturnType<typeof readSessionLink>>['closed']
  card: Awaited<ReturnType<typeof readSessionLink>>['card']
  typing: boolean
  origin: string
}

/** The page's title: what the link opened, or why it no longer opens. */
function linkTitle({ participation, closed, typing }: LinkContext) {
  if (participation?.selected) return PARTICIPATION.films
  if (typing) return JOIN_CODE.title
  if (participation) return PARTICIPATION.pick
  if (closed === 'deleted') return PARTICIPATION.unavailable.deleted
  return closed
    ? PARTICIPATION.unavailable.closed
    : PARTICIPATION.unavailable.broken
}

/** The link's preview in a chat: who calls and with whom, with tonight's
 * posters (#1997); without a Sessão, "Tem um código de Sessão?" on the
 * default card (#1998). Never the link's key in the tags: `og:url` is the
 * page without it, and the card's address carries a key that opens only
 * the card. */
function linkMeta({ participation, typing, card, origin }: LinkContext) {
  const preview = participation
    ? PARTICIPATION.preview(
        participation.owner,
        participation.attendees.map((p) => p.name),
      )
    : typing
      ? JOIN_CODE.preview
      : null
  return preview
    ? linkPreview({
        origin,
        path: '/participar',
        title: preview.title,
        description: preview.description,
        ...(card && { card }),
      })
    : []
}

/** Only the browser knows it is an Android, so the link comes after the page:
 * in the bar it moves nothing under a finger already on its way (#2741). */
function AppLink() {
  const { participation, origin } = Route.useRouteContext()
  const here = useLocation({ select: (l) => l.href })
  const android =
    useHydrated() &&
    typeof navigator !== 'undefined' &&
    /Android/i.test(navigator.userAgent)
  if (!android || !participation || participation.selected?.owner) return null
  return (
    <a
      className="min-h-control inline-flex items-center text-control-s underline"
      href={guestIntent(new URL(here, origin).href)}
    >
      Abrir no app
    </a>
  )
}
function SessionLinkRoute() {
  const { participation, closed, asked, typing } = Route.useRouteContext()
  const { chave, presente, entrada, quem, codigo, segundos } = Route.useSearch()
  return (
    // `overflow-x-clip`: the card dragged at 390px turns past the edge,
    // and the page must not grow sideways mid-swipe (pass 4 F6).
    <div className="flex min-h-dvh flex-col overflow-x-clip bg-canvas font-ui text-fg">
      <BrandBar column="max-w-page" aside={<AppLink />} />
      <main className="mx-auto flex w-full max-w-page flex-col gap-6 px-4 pt-6 pb-10">
        {typing ? (
          <JoinCodeForm refusal={codigo} wait={segundos} page />
        ) : !participation || !chave ? (
          <>
            <LinkUnavailable closed={closed} />
            <Link
              className="min-h-control inline-flex items-center text-control-s underline"
              to="/"
              replace
            >
              Sair do convite
            </Link>
            <JoinCodeForm />
          </>
        ) : participation.selected ? (
          <>
            <LinkHeader
              person={participation.selected}
              notYou={sessionLinkPath(participation.session, chave)}
              cartaz={sessionPath(participation.session)}
            />
            <Outlet />
          </>
        ) : (
          <>
            <LinkPicker
              view={participation}
              hrefFor={(person) =>
                pickedLinkPath(participation.session, chave, person, asked)
              }
              unknown={presente !== undefined}
            />
            <GuestJoin
              session={participation.session}
              token={chave}
              owner={participation.owner}
              refusal={entrada}
              present={
                participation.attendees.find((p) => p.person === quem)?.name
              }
            />
          </>
        )}
      </main>
      <SiteFooter child={participation?.selected?.child} />
    </div>
  )
}
