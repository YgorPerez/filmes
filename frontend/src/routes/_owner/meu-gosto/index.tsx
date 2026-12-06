import { createFileRoute } from '@tanstack/react-router'
import { readAdjustmentPreview } from '#/content/adjustment-preview'
import { readQueue } from '#/content/imports'
import { readPushSettings } from '#/content/push'
import { readTasteSummary } from '#/content/ratings'
import { personSearch, readProblemParam } from '#/content/person-action'
import { readMyStart, readPersonPage } from '#/content/people'
import { readTraktPage } from '#/content/trakt'
import { PersonScreen } from '#/ui/person'

// Meu gosto: the logged-in Dono's own Pessoa page (map #218): her Notas,
// what the setup guide left (the connector, the skipped steps), then her
// taste (#222).
export const Route = createFileRoute('/_owner/meu-gosto/')({
  staticData: { wide: true },
  validateSearch: personSearch,
  loader: async ({ context }) => {
    const [page, start, trakt, queue, taste, push] = await Promise.all([
      readPersonPage({ data: context.owner.person }),
      readMyStart(),
      readTraktPage(),
      readQueue(),
      readTasteSummary(),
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
      push,
    }
  },
  component: MyTasteRoute,
})

function MyTasteRoute() {
  const { owner } = Route.useRouteContext()
  const { feito, erro, em, campo, editar, item } = Route.useSearch()
  const { page, start, trakt, pending, taste, push } = Route.useLoaderData()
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
      previewAdjustment={(link, level) =>
        readAdjustmentPreview({ data: { person: owner.person, link, level } })
      }
    />
  )
}
