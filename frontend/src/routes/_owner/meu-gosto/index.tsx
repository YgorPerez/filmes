import { createFileRoute } from '@tanstack/react-router'
import { readQueue } from '#/content/imports'
import { readTasteSummary } from '#/content/ratings'
import { personSearch, readProblemParam } from '#/content/person-action'
import { readMyStart, readPersonPage } from '#/content/people'
import { profileNotice, readProfileSwitch } from '#/content/profile'
import { readTraktPage } from '#/content/trakt'
import { PersonScreen } from '#/ui/person'
import { ProfileSwitch } from '#/ui/profile-switch'

// Meu gosto: the logged-in Dono's own Pessoa page (map #218): her Notas,
// what the setup guide left (the connector, the skipped steps), then her
// taste (#222), and the switch of her Perfil (#594).
export const Route = createFileRoute('/_owner/meu-gosto/')({
  staticData: { wide: true },
  validateSearch: (search: Record<string, unknown>) => ({
    ...personSearch(search),
    perfil: profileNotice(search.perfil),
  }),
  loader: async ({ context }) => {
    const [page, start, trakt, queue, taste, profile] = await Promise.all([
      readPersonPage({ data: context.owner.person }),
      readMyStart(),
      readTraktPage(),
      readQueue(),
      readTasteSummary(),
      readProfileSwitch(),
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
      profile,
    }
  },
  component: MyTasteRoute,
})

function MyTasteRoute() {
  const { owner } = Route.useRouteContext()
  const { feito, erro, em, campo, editar, item, perfil } = Route.useSearch()
  const { page, start, trakt, pending, taste, profile } = Route.useLoaderData()
  return (
    <PersonScreen
      slug={owner.person}
      page={page}
      start={start}
      trakt={trakt}
      pending={pending}
      taste={taste}
      profile={
        profile && (
          <ProfileSwitch
            handle={profile.handle}
            open={profile.public}
            notice={perfil}
          />
        )
      }
      notice={feito}
      refusal={erro}
      spot={em}
      problem={readProblemParam(campo)}
      editing={editar}
      saved={item}
    />
  )
}
