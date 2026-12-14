import { useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import {
  guestImportPostPath,
  guestImportSearch,
  guestSagaPostPath,
} from '#/content/guest-link'
import {
  previewGuestCsv,
  readGuestSagaFilms,
  readGuestSagas,
} from '#/content/guest-taste'
import { pairwisePath } from '#/content/pairwise-address'
import type { SagaReaders } from '#/content/sagas'
import { GuestImport } from '#/ui/guest-link'
import { GuestMoreSources } from '#/ui/guest-more-sources'
import { moreRefusal } from '#/ui/guest-import-refusals'
import { SagaPicker } from '#/ui/saga-picker'

// A guest's own taste on the Link da Sessão (#399): her Letterboxd or
// Trakt, every other source of the Importar and the Sagas (#1490). Right
// after "Não estou na lista" it is her first step (`inicio`), with Pular
// to the Escolha de grupo and the par a par (or her films, when she has no
// questions). The parent (`participar.tsx`) checked the link and shows
// this only once a Presente is chosen; only a guest of the Session gets
// the forms.
export const Route = createFileRoute('/participar/importar/')({
  validateSearch: guestImportSearch,
  component: GuestImportRoute,
})

type Link = { sessao: string; chave: string; presente: string }

/** The Sagas' readers, for the guest the link chose. */
const sagaReaders = (link: Link): SagaReaders => ({
  search: (query) => readGuestSagas({ data: { link, query } }),
  films: (saga) => readGuestSagaFilms({ data: { link, saga } }),
})

/** The Sagas picker, with the best known read once the page is in. */
function GuestSagas({ link, action }: { link: Link; action: string }) {
  const best = useQuery({
    queryKey: ['participar', 'sagas', link],
    queryFn: () => readGuestSagas({ data: { link, query: null } }),
  })
  return (
    <SagaPicker
      guest
      sagas={best.data ?? null}
      loading={best.isPending}
      readers={sagaReaders(link)}
      action={action}
    />
  )
}

function GuestImportRoute() {
  const { participation, home } = Route.useRouteContext()
  const { chave, erro, feito, notas, vistos, inicio, de } = Route.useSearch()
  const selected = participation?.selected
  if (!participation || !selected || !chave || !home) return null
  const { session } = participation
  const person = selected.person
  const start = inicio === true
  const post = (from?: 'outro' | 'csv') =>
    guestImportPostPath(session, chave, person, { start, from })
  const link = { sessao: session, chave, presente: person }
  const guest = selected.guest === true
  // A refusal of the fold's forms is told under them.
  const inFold = de !== undefined && moreRefusal(erro)
  return (
    <GuestImport
      guest={guest}
      action={post()}
      back={home}
      refusal={inFold ? undefined : erro}
      done={feito && { notice: feito, ratings: notas ?? 0, seen: vistos ?? 0 }}
      more={
        guest && (
          <GuestMoreSources
            more={{
              file: post('outro'),
              csv: post('csv'),
              person,
              preview: (request) =>
                previewGuestCsv({ data: { ...request, link } }),
              from: de,
            }}
            refusal={inFold ? erro : undefined}
          />
        )
      }
      sagas={
        guest && (
          <GuestSagas
            link={link}
            action={guestSagaPostPath(session, chave, person, { start })}
          />
        )
      }
      skip={
        start
          ? participation.questions > 0
            ? pairwisePath(session, chave, person)
            : home
          : undefined
      }
    />
  )
}
