import { createFileRoute, notFound, redirect } from '@tanstack/react-router'
import { watchPagePath } from '#/content/person-action'
import { moderationSearch } from '#/content/moderation-search'
import { commentParam, isReactionAnswer } from '#/content/reaction-search'
import { HISTORY_PATH, historyWatchPath } from '#/content/history-paths'
import { blockBefore, PROFILE_HEADERS } from '#/content/owner'
import { readHistoryWatchPage } from '#/content/profile-reads'
import { readReactions } from '#/content/household-collection'
import { CommentModeration, ModerationNotice } from '#/ui/profile'
import { WatchesScreen } from '#/ui/watches-page'
import {
  HistoryWatchScreen,
  HistoryWatchSkeleton,
} from '#/ui/history-watch-page'
import { PageSkeleton } from '#/ui/page-skeleton'
import { ProfileDiary } from '#/ui/profile-diary'
import { kindFields, type KindFields } from '@filmes/finder/kind-choices'
import { kindSearch } from '#/content/kinds-address'
import { followerIn, WHOLE } from '#/ui/profile-top'
import { loadProfile } from '#/ui/social-queries'
import { PublicNotFound, PublicShell } from '#/ui/shell'
import { historyPreviewMeta } from '#/ui/history-preview'
import { noindexPreviewHead } from '#/ui/route-head'

// One watch of a Pessoa's Histórico (#1743, map #1740), with its Curtidas and comments (#602, map #459), by its id or by the
// id of the Diário entry it was (#1744; the old `/u/<h>/diario/<id>` comes here), one block of the Feed
// (#2960) or one import day, `<kind>.<day>` (#1747): open to whoever sees her Perfil, outside `_owner` as the Perfil is. A watch he cannot see ("só eu", closed
// Perfil, a Bloqueio either way, Oculto, her Histórico off), of someone else or gone, is the 404. Never indexed; a public
// watch has its link preview (#2000), "Ana viu X" with her Nota, from a visitor's read. Denunciar
// and an admin's Ocultar on a comment post to `/moderacao/acao` (#604), which comes back here with `?moderacao=`.
// The id `tudo` is the Perfil's whole Diário (#2984); her own is `/diario`, where she edits it.
export const Route = createFileRoute('/u/$handle/historico/$id')({
  validateSearch: (search: Record<string, unknown>) => ({
    reacao: isReactionAnswer(search.reacao) ? search.reacao : undefined,
    comentario: commentParam(search.comentario),
    antes: blockBefore(search.antes),
    ...moderationSearch(search),
  }),
  loaderDeps: ({ search }) => ({ before: search.antes }),
  loader: async ({ params, context, deps, location }) => {
    if (params.id === WHOLE) {
      await loadWhole(
        context.queryClient,
        params.handle,
        context.owner,
        location.search,
      )
      return { page: null, reactions: null, meta: [] }
    }
    const page = await readHistoryWatchPage({
      data: { handle: params.handle, id: params.id, before: deps.before },
    })
    if (page === 'unknown') throw notFound()
    // The engine cannot run here: the page that failed to open.
    if (page === null) throw new Error('history watch unavailable')
    // A "só eu" watch takes no Curtida nor comment.
    const item = page.kind === 'watches' ? page.block : page.watch
    const reactions =
      item.visibility === 'public'
        ? await readReactions({ data: { target: item.target } })
        : null
    // Its link preview (#2000): a public watch a visitor sees, never what
    // she wrote about it; anything else keeps the default card.
    const preview = page.kind === 'watch' ? page.preview : null
    const meta = preview ? historyPreviewMeta(context.origin, preview) : []
    return { page, reactions, meta }
  },
  head: noindexPreviewHead,
  headers: () => PROFILE_HEADERS,
  notFoundComponent: EntryNotFound,
  pendingComponent: EntryPending,
  component: EntryRoute,
})

/** The Perfil under its whole Diário; her own, unless read as a follower, is on `/diario`. */
async function loadWhole(
  queryClient: Parameters<typeof loadProfile>[0],
  handle: string,
  owner: { person: string } | null | undefined,
  search: Parameters<typeof followerIn>[0],
) {
  const own = owner?.person === handle
  const asFollower = own && followerIn(search)
  if (own && !asFollower) throw redirect({ href: HISTORY_PATH })
  if (!(await loadProfile(queryClient, handle, asFollower))) throw notFound()
}

/** The pt-BR 404, in the frame of whoever looks. */
function EntryNotFound() {
  return <PublicNotFound owner={Route.useRouteContext().owner} />
}

function EntryPending() {
  const { handle, id } = Route.useParams()
  return (
    <PublicShell owner={Route.useRouteContext().owner} handle={handle}>
      {id === WHOLE ? <PageSkeleton shape="grid" /> : <HistoryWatchSkeleton />}
    </PublicShell>
  )
}

/** The Diário itself, under the kinds of the address (#3189). */
function WholeDiary({ asFollower }: { asFollower: boolean }) {
  const { handle } = Route.useParams()
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const goTo = (next: KindFields) =>
    void navigate({
      // `como`, which no validated search names, stays.
      search: kindSearch(next),
      replace: true,
      resetScroll: false,
    })
  return (
    <ProfileDiary
      handle={handle}
      asFollower={asFollower && followerIn(search)}
      kinds={kindFields(search)}
      onKinds={goTo}
    />
  )
}

function EntryRoute() {
  const { owner } = Route.useRouteContext()
  const { page, reactions } = Route.useLoaderData()
  const { handle } = Route.useParams()
  const search = Route.useSearch()
  if (page === null)
    return (
      <PublicShell owner={owner} handle={handle}>
        <WholeDiary asFollower={owner?.person === handle} />
      </PublicShell>
    )
  const notice = (
    <ModerationNotice
      notice={search.moderacao}
      refusal={search['moderacao-erro']}
    />
  )
  if (page.kind === 'watches') {
    const back = historyWatchPath(page.author.handle, page.block.id)
    return (
      <PublicShell owner={owner} handle={page.author.handle}>
        <WatchesScreen
          author={page.author}
          block={page.block}
          reactions={reactions}
          answer={search.reacao}
          editing={search.comentario}
          notice={notice}
          moderation={(said) => (
            <CommentModeration said={said} owner={owner} back={back} />
          )}
        />
      </PublicShell>
    )
  }
  const back = watchPagePath(page.author.handle, page.watch)
  return (
    <PublicShell owner={owner} handle={page.author.handle}>
      <HistoryWatchScreen
        author={page.author}
        watch={page.watch}
        cover={page.cover}
        linked={Boolean(owner)}
        reactions={reactions}
        answer={search.reacao}
        editing={search.comentario}
        notice={notice}
        moderation={(said) => (
          <CommentModeration said={said} owner={owner} back={back} />
        )}
      />
    </PublicShell>
  )
}
