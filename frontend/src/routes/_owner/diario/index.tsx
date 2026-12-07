import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { filmParam, searchFor, searchParam } from '#/content/catalog-search'
import { isDiaryId, isDiaryNotice, isDiaryRefusal } from '#/content/diary-form'
import { readFilmCard, readMyRating } from '#/content/ratings'
import { DiaryScreen } from '#/ui/diary'
import { useListPages } from '#/ui/kit/infinite-list'
import { PostAnswers } from '#/ui/kit/post-form'
import { myDiaryQuery } from '#/ui/social-queries'
import { pendingShape } from '#/ui/page-skeleton'

// Her Diário (#593): the Catálogo search and the form that registers the
// film she picked, then her entries, newest first, each with Editar. The
// entries come a page at a time in an infinite query (#895, map #887); an
// old link with `?pagina=` opens the first page. Editar opens the form in
// place without leaving the page, so the pages read stay, and a post reads
// them again.
export const Route = createFileRoute('/_owner/diario/')({
  validateSearch: (search) => ({
    feito: isDiaryNotice(search.feito) ? search.feito : undefined,
    erro: isDiaryRefusal(search.erro) ? search.erro : undefined,
    buscar: searchParam(search.buscar),
    filme: filmParam(search.filme),
    editar: isDiaryId(search.editar) ? search.editar : undefined,
  }),
  loaderDeps: ({ search }) => ({
    buscar: search.buscar,
    filme: search.filme,
  }),
  loader: async ({ deps, context }) => {
    const [, search, picked, current] = await Promise.all([
      context.queryClient.ensureInfiniteQueryData(myDiaryQuery()),
      searchFor(deps.buscar, 'films'),
      deps.filme ? readFilmCard({ data: { id: deps.filme } }) : null,
      // Her Nota of the film, which the form shows and starts from (#923).
      deps.filme ? readMyRating({ data: { id: deps.filme } }) : null,
    ])
    return { search, picked, current }
  },
  staticData: { ownSearch: true },
  component: DiaryRoute,
  pendingComponent: pendingShape('list'),
})

function DiaryRoute() {
  const { feito, erro, editar } = Route.useSearch()
  const { search, picked, current } = Route.useLoaderData()
  const navigate = useNavigate({ from: Route.fullPath })
  const { queryClient } = Route.useRouteContext()
  const query = myDiaryQuery()
  const list = useListPages(query)
  const first = list.pages[0] ?? null
  const read = list.pages.filter((page) => page !== null)
  const diary =
    first === null
      ? null
      : {
          handle: first.handle,
          total: first.total,
          entries: read.flatMap((page) => page.entries),
        }
  // A post changed an entry: the pages read are read again as the page
  // goes to the answer.
  const posted = () => {
    void queryClient.invalidateQueries({ queryKey: query.queryKey })
    return false
  }
  return (
    <PostAnswers onAnswer={posted}>
      <DiaryScreen
        diary={diary}
        search={search}
        picked={picked}
        current={current}
        editing={editar}
        notice={feito}
        refusal={erro}
        more={list}
        onEdit={(id) =>
          navigate({
            search: (was) => ({
              ...was,
              editar: id,
              feito: undefined,
              erro: undefined,
            }),
            hash: `entrada-${id}`,
            resetScroll: false,
          })
        }
      />
    </PostAnswers>
  )
}
