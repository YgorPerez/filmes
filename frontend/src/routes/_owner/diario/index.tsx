import { createFileRoute } from '@tanstack/react-router'
import { filmParam, searchFor, searchParam } from '#/content/catalog-search'
import { readMyDiary } from '#/content/diary'
import {
  diaryPage,
  isDiaryId,
  isDiaryNotice,
  isDiaryRefusal,
} from '#/content/diary-form'
import { readFilmCard } from '#/content/ratings'
import { DiaryScreen } from '#/ui/diary'

// Her Diário (#593): the Catálogo search and the form that registers the
// film she picked, then her entries, newest first, each with Editar.
export const Route = createFileRoute('/_owner/diario/')({
  validateSearch: (search) => ({
    feito: isDiaryNotice(search.feito) ? search.feito : undefined,
    erro: isDiaryRefusal(search.erro) ? search.erro : undefined,
    buscar: searchParam(search.buscar),
    filme: filmParam(search.filme),
    editar: isDiaryId(search.editar) ? search.editar : undefined,
    pagina: diaryPage(search.pagina),
  }),
  loaderDeps: ({ search }) => ({
    buscar: search.buscar,
    filme: search.filme,
    pagina: search.pagina,
  }),
  loader: async ({ deps }) => {
    const [diary, search, picked] = await Promise.all([
      readMyDiary({ data: { page: deps.pagina } }),
      searchFor(deps.buscar, 'films'),
      deps.filme ? readFilmCard({ data: { id: deps.filme } }) : null,
    ])
    return { diary, search, picked }
  },
  component: DiaryRoute,
})

function DiaryRoute() {
  const { feito, erro, editar } = Route.useSearch()
  const { diary, search, picked } = Route.useLoaderData()
  return (
    <DiaryScreen
      diary={diary}
      search={search}
      picked={picked}
      editing={editar}
      notice={feito}
      refusal={erro}
    />
  )
}
