import { createFileRoute } from '@tanstack/react-router'
import { readAdjustmentPreview } from '#/content/adjustment-preview'
import { readQueue } from '#/content/imports'
import { isProgramAnswer } from '#/content/programs'
import { readMyPrograms } from '#/content/programs-page'
import { readPushSettings } from '#/content/push'
import { readTasteSummary } from '#/content/ratings'
import { personSearch, readProblemParam } from '#/content/person-action'
import { readMyStart, readPersonPage } from '#/content/people'
import { readStremioPanel } from '#/content/stremio-page'
import { readTraktPage } from '#/content/trakt'
import { PersonScreen } from '#/ui/person'
import { ProgramList } from '#/ui/programs'
import { StremioSection } from '#/ui/stremio'

// Meu gosto: the logged-in Dono's own Pessoa page (map #218): her Notas,
// what the setup guide left (the connector, the skipped steps), then her
// taste (#222).
export const Route = createFileRoute('/_owner/meu-gosto/')({
  staticData: { wide: true },
  validateSearch: (search) => ({
    ...personSearch(search),
    // What her "Programas" did (#635).
    programa: isProgramAnswer(search.programa) ? search.programa : undefined,
  }),
  loader: async ({ context }) => {
    const [page, start, trakt, queue, taste, programs, stremio, push] =
      await Promise.all([
        readPersonPage({ data: context.owner.person }),
        readMyStart(),
        readTraktPage(),
        readQueue(),
        readTasteSummary(),
        readMyPrograms(),
        readStremioPanel({ data: context.owner.person }),
        readPushSettings(),
      ])
    // The films of her imports that wait for her in the queue (#274).
    const pending =
      queue?.items.filter((item) => item.people.includes(context.owner.person))
        .length ?? 0
    return {
      page,
      start,
      trakt:
        trakt.status === 'connected' || trakt.status === 'disconnected'
          ? trakt.status
          : null,
      pending,
      taste,
      programs,
      stremio,
      push,
    }
  },
  component: MyTasteRoute,
})

function MyTasteRoute() {
  const { owner } = Route.useRouteContext()
  const {
    feito,
    erro,
    em,
    campo,
    editar,
    item,
    programa,
    stremio: said,
  } = Route.useSearch()
  const { page, start, trakt, pending, taste, programs, stremio, push } =
    Route.useLoaderData()
  return (
    <PersonScreen
      slug={owner.person}
      page={page}
      start={start}
      trakt={trakt}
      pending={pending}
      taste={taste}
      push={push}
      notice={feito}
      refusal={erro}
      spot={em}
      problem={readProblemParam(campo)}
      editing={editar}
      saved={item}
      programs={<ProgramList programs={programs} answer={programa} />}
      stremio={
        <StremioSection slug={owner.person} panel={stremio} answer={said} />
      }
      previewAdjustment={(link, level) =>
        readAdjustmentPreview({ data: { person: owner.person, link, level } })
      }
    />
  )
}
