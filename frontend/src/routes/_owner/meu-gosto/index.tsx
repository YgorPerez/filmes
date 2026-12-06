import { createFileRoute } from '@tanstack/react-router'
import { readAdjustmentPreview } from '#/content/adjustment-preview'
import { readQueue } from '#/content/imports'
import { readTasteSummary } from '#/content/ratings'
import { personSearch, readProblemParam } from '#/content/person-action'
import { readMyStart, readPersonPage, readShows } from '#/content/people'
import { readTraktPage } from '#/content/trakt'
import { readShowDone, showSearch } from '#/content/show-progress'
import { PersonScreen } from '#/ui/person'

// Meu gosto: the logged-in Dono's own Pessoa page (map #218): her Notas,
// what the setup guide left (the connector, the skipped steps), then her
// taste (#222).
export const Route = createFileRoute('/_owner/meu-gosto/')({
  staticData: { wide: true },
  validateSearch: (search: Record<string, unknown>) => ({
    ...personSearch(search),
    ...showSearch(search),
  }),
  loader: async ({ context }) => {
    const [page, start, trakt, queue, taste, shows] = await Promise.all([
      readPersonPage({ data: context.owner.person }),
      readMyStart(),
      readTraktPage(),
      readQueue(),
      readTasteSummary(),
      readShows({ data: context.owner.person }),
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
      shows,
    }
  },
  component: MyTasteRoute,
})

function MyTasteRoute() {
  const { owner } = Route.useRouteContext()
  const search = Route.useSearch()
  const { feito, erro, em, campo, editar, item } = search
  const { page, start, trakt, pending, taste, shows } = Route.useLoaderData()
  return (
    <PersonScreen
      slug={owner.person}
      page={page}
      start={start}
      trakt={trakt}
      pending={pending}
      taste={taste}
      notice={feito}
      refusal={erro}
      spot={em}
      problem={readProblemParam(campo)}
      editing={editar}
      saved={item}
      shows={shows}
      showDone={readShowDone(search)}
      previewAdjustment={(link, level) =>
        readAdjustmentPreview({ data: { person: owner.person, link, level } })
      }
    />
  )
}
