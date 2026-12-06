import { createFileRoute } from '@tanstack/react-router'
import { readAdjustmentPreview } from '#/content/adjustment-preview'
import { readQueue } from '#/content/imports'
import { readMyModeration } from '#/content/moderation'
import { moderationSearch } from '#/content/moderation-form'
import { isProgramAnswer } from '#/content/programs'
import { readMyPrograms } from '#/content/programs-page'
import { readTasteSummary } from '#/content/ratings'
import { personSearch, readProblemParam } from '#/content/person-action'
import { readMyStart, readPersonPage } from '#/content/people'
import { profileNotice, readProfileSwitch } from '#/content/profile'
import { readStremioPanel } from '#/content/stremio-page'
import { readTraktPage } from '#/content/trakt'
import { BlockedPeople } from '#/ui/blocked-people'
import { HiddenNotice } from '#/ui/hidden-notice'
import { ModerationStatus } from '#/ui/moderation-status'
import { PersonScreen } from '#/ui/person'
import { ProfileSwitch } from '#/ui/profile-switch'
import { ProgramList } from '#/ui/programs'
import { StremioSection } from '#/ui/stremio'

// Meu gosto: the logged-in Dono's own Pessoa page (map #218): her Notas,
// what the setup guide left (the connector, the skipped steps), then her
// taste (#222), the switch of her Perfil (#594) and, at the foot, whom she
// blocks and, when an admin hid her Perfil, the notice (#604).
export const Route = createFileRoute('/_owner/meu-gosto/')({
  staticData: { wide: true },
  validateSearch: (search: Record<string, unknown>) => ({
    ...personSearch(search),
    ...moderationSearch(search),
    perfil: profileNotice(search.perfil),
    // What her "Programas" did (#635).
    programa: isProgramAnswer(search.programa) ? search.programa : undefined,
  }),
  loader: async ({ context }) => {
    const [
      page,
      start,
      trakt,
      queue,
      taste,
      profile,
      moderation,
      programs,
      stremio,
    ] = await Promise.all([
      readPersonPage({ data: context.owner.person }),
      readMyStart(),
      readTraktPage(),
      readQueue(),
      readTasteSummary(),
      readProfileSwitch(),
      readMyModeration(),
      readMyPrograms(),
      readStremioPanel({ data: context.owner.person }),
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
      moderation,
      programs,
      stremio,
    }
  },
  component: MyTasteRoute,
})

function MyTasteRoute() {
  const { owner } = Route.useRouteContext()
  const search = Route.useSearch()
  const { feito, erro, em, campo, editar, item, perfil, programa } = search
  const {
    page,
    start,
    trakt,
    pending,
    taste,
    profile,
    moderation,
    programs,
    stremio,
  } = Route.useLoaderData()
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
      programs={<ProgramList programs={programs} answer={programa} />}
      stremio={
        <StremioSection
          slug={owner.person}
          panel={stremio}
          answer={search.stremio}
        />
      }
      previewAdjustment={(link, level) =>
        readAdjustmentPreview({ data: { person: owner.person, link, level } })
      }
      banner={moderation.hidden && <HiddenNotice hidden={moderation.hidden} />}
    >
      <BlockedPeople people={moderation.blocked}>
        <ModerationStatus
          notice={search.moderacao}
          refusal={search['moderacao-erro']}
        />
      </BlockedPeople>
    </PersonScreen>
  )
}
