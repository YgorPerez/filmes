import { createFileRoute, Outlet } from '@tanstack/react-router'
import { guestJoinSearch } from '#/content/guest-link'
import { joinCodeSearch } from '#/content/join-code'
import { readSessionLink } from '#/content/session-link'
import {
  askedLinkPage,
  pickedLinkPath,
  sessionLinkHeaders,
  sessionLinkHome,
  sessionLinkPath,
} from '#/content/session-link-address'
import { sessionPath } from '#/content/session-paths'
import { GuestJoin } from '#/ui/guest-link'
import { JoinCodeForm } from '#/ui/join-code'
import { JOIN_CODE } from '#/ui/join-code.copy'
import { SiteFooter } from '#/ui/kit/site-footer'
import { BrandBar } from '#/ui/outside-shell'
import { LinkHeader, LinkPicker, LinkUnavailable } from '#/ui/session-link'
import { PARTICIPATION } from '#/ui/session-link.copy'

export const Route = createFileRoute('/participar')({
  // `entrada`: why "Não estou na lista" refused her name (#399);
  // `codigo`: why "Tenho um código" sent the code back (#646).
  validateSearch: (search: Record<string, unknown>) => ({
    ...guestJoinSearch(search),
    ...joinCodeSearch(search),
  }),
  // `home`: the link's film list for the chosen Presente, where the child
  // pages go back to. `closed`: the link was issued, but its Session has
  // closed since, with the film it ended with.
  beforeLoad: async ({ search, location }) => {
    const { link, closed } = await readSessionLink({ data: search })
    return {
      participation: link,
      closed,
      home: sessionLinkHome(search),
      asked: askedLinkPage(location.pathname),
      // No link at all: the page is "Tenho um código" (#646).
      typing: !search.sessao,
    }
  },
  // The link's preview in a chat: who calls and with whom. `covers`: no
  // child page shows (no Presente chosen, or the link is closed or
  // broken), so this page's title is the tab's (pass 4 F7).
  loader: ({ context: { participation, closed, typing } }) => ({
    covers: !participation?.selected,
    title: participation?.selected
      ? PARTICIPATION.films
      : typing
        ? JOIN_CODE.title
        : participation
          ? PARTICIPATION.pick
          : closed === 'deleted'
            ? PARTICIPATION.unavailable.deleted
            : closed
              ? PARTICIPATION.unavailable.closed
              : PARTICIPATION.unavailable.broken,
    preview: participation
      ? PARTICIPATION.preview(
          participation.owner,
          participation.attendees.map((p) => p.name),
        )
      : null,
  }),
  head: ({ loaderData }) => ({
    meta: loaderData?.preview
      ? [
          { property: 'og:title', content: loaderData.preview.title },
          {
            property: 'og:description',
            content: loaderData.preview.description,
          },
          { name: 'description', content: loaderData.preview.description },
        ]
      : [],
  }),
  headers: () => sessionLinkHeaders,
  component: SessionLinkRoute,
})

function SessionLinkRoute() {
  const { participation, closed, asked, typing } = Route.useRouteContext()
  const { chave, presente, entrada, codigo } = Route.useSearch()
  return (
    // `overflow-x-clip`: the card dragged at 390px turns past the edge,
    // and the page must not grow sideways mid-swipe (pass 4 F6).
    <div className="flex min-h-dvh flex-col overflow-x-clip bg-ground">
      <BrandBar column="max-w-[640px] max-[480px]:px-lg" />
      <main className="mx-auto flex w-full max-w-[640px] flex-col gap-xl px-2xl py-3xl max-[480px]:px-lg">
        {typing ? (
          <JoinCodeForm refusal={codigo} page />
        ) : !participation || !chave ? (
          <>
            <LinkUnavailable closed={closed} />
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
            />
          </>
        )}
      </main>
      <SiteFooter width="link" />
    </div>
  )
}
