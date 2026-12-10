import { createFileRoute } from '@tanstack/react-router'
import { readAdjustmentPreview } from '#/content/adjustment-preview'
import { readQueue } from '#/content/imports'
import { moderationSearch } from '#/content/moderation-form'
import {
  MY_TASTE_TABS,
  myTasteTab,
  type MyTasteTab,
} from '#/content/my-taste-tabs'
import { readRestorePreview, restoreSearch } from '#/content/my-data-restore'
import { isProgramAnswer } from '#/content/programs'
import { readMyPrograms } from '#/content/programs-page'
import { readPushSettings } from '#/content/push'
import { readTasteSummary } from '#/content/ratings'
import { personSearch, readProblemParam } from '#/content/person-action'
import { readMyStart, readShows } from '#/content/people'
import { profileNotice, readProfileSwitch } from '#/content/profile'
import { readStremioPanel } from '#/content/stremio-page'
import { readTraktPage } from '#/content/trakt'
import { readShowDone, showSearch } from '#/content/show-progress'
import { BlockedPeople } from '#/ui/blocked-people'
import { ChoiceSettingsLink } from '#/ui/choice-settings'
import { claimedSearch } from '#/content/claim-link-address'
import { GuestTasteInvite } from '#/ui/guest-link'
import { GUEST_IMPORT } from '#/ui/guest-link.copy'
import { HiddenNotice } from '#/ui/hidden-notice'
import { ModerationStatus } from '#/ui/moderation-status'
import { MyDataDownload } from '#/ui/my-data'
import { RestorePackage } from '#/ui/my-data-restore'
import { PersonScreen } from '#/ui/person'
import { ProfileSwitch } from '#/ui/profile-switch'
import { ProgramList } from '#/ui/programs'
import { StremioSection } from '#/ui/stremio'
import { myModerationQuery, myPageQuery } from '#/ui/my-taste-queries'
import { importsPath, MY_TASTE } from '#/content/paths'
import { pendingShape } from '#/ui/page-pending'

// Meu gosto: the logged-in Dono's own Pessoa page (map #218), in five tabs
// (#926): Gosto (her glance, Favoritos, Notas, taste and Programas),
// Ajustes (her Ajustes, Declarados and Relatos, #1044), Dados e apps (the connector and the setup guide's leftovers,
// Stremio, "Seus dados" with its download, #605, and restore, #642),
// Avisos (#582) and Conta (her name, her Perfil's switch, #594, who keeps
// her, whom she blocks, #604, and Excluir minha conta). Each tab loads only
// what it shows; the notice of her hidden Perfil is on every tab.

/** What a tab loads besides her page and her Moderação. */
async function loadTab(tab: MyTasteTab, person: string, restaurar?: string) {
  const none = {
    start: undefined,
    trakt: null,
    pending: 0,
    taste: null,
    shows: null,
    profile: null,
    programs: null,
    stremio: null,
    restore: null,
    push: undefined,
  }
  switch (tab) {
    case 'gosto': {
      const [start, trakt, queue, taste, programs, shows] = await Promise.all([
        readMyStart(),
        readTraktPage(),
        readQueue(),
        readTasteSummary(),
        readMyPrograms(),
        readShows({ data: person }),
      ])
      return {
        ...none,
        start,
        trakt:
          trakt.status === 'connected' || trakt.status === 'disconnected'
            ? trakt.status
            : null,
        // The films of her imports that wait for her in the queue (#274).
        pending:
          queue?.items.filter((item) => item.people.includes(person)).length ??
          0,
        taste,
        programs,
        shows,
      }
    }
    case 'dados': {
      const [start, stremio, restore] = await Promise.all([
        readMyStart(),
        readStremioPanel({ data: person }),
        restaurar === undefined
          ? null
          : readRestorePreview({ data: restaurar }),
      ])
      return { ...none, start, stremio, restore }
    }
    // Her Ajustes, Declarados and Relatos are in her page (#1044).
    case 'afinar':
      return none
    case 'avisos':
      return { ...none, push: await readPushSettings() }
    case 'conta':
      return { ...none, profile: await readProfileSwitch() }
  }
}

export const Route = createFileRoute('/_owner/meu-gosto/')({
  validateSearch: (search: Record<string, unknown>) => ({
    ...personSearch(search),
    ...showSearch(search),
    ...moderationSearch(search),
    // The tab, when a link names it (#926).
    aba: MY_TASTE_TABS.find((tab) => tab === search.aba),
    perfil: profileNotice(search.perfil),
    // What her "Programas" did (#635).
    programa: isProgramAnswer(search.programa) ? search.programa : undefined,
    ...restoreSearch(search),
    ...claimedSearch(search),
  }),
  loaderDeps: ({ search }) => ({
    tab: myTasteTab(search),
    restaurar: search.restaurar,
  }),
  // A switch of tab (`stay`, or its preload from Meu gosto itself) keeps
  // her page and Moderação from the query cache, which a post marks
  // stale; coming from another page reads them again (#1041).
  loader: async ({ context, deps, cause }) => {
    const person = context.owner.person
    const { queryClient } = context
    const switching =
      cause === 'stay' ||
      (cause === 'preload' &&
        typeof window !== 'undefined' &&
        window.location.pathname === MY_TASTE)
    const fresh = switching ? {} : { staleTime: 0 }
    const [page, moderation, tab] = await Promise.all([
      queryClient.fetchQuery({ ...myPageQuery(person), ...fresh }),
      queryClient.fetchQuery({ ...myModerationQuery(), ...fresh }),
      loadTab(deps.tab, person, deps.restaurar),
    ])
    return { page, moderation, ...tab }
  },
  component: MyTasteRoute,
  pendingComponent: pendingShape('person'),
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
    restore,
    push,
    shows,
  } = Route.useLoaderData()
  return (
    <PersonScreen
      slug={owner.person}
      page={page}
      tab={myTasteTab(search)}
      start={start}
      trakt={trakt}
      pending={pending}
      taste={taste}
      push={push}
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
      shows={shows}
      showDone={readShowDone(search)}
      programs={
        <>
          <ChoiceSettingsLink />
          <ProgramList programs={programs} answer={programa} />
        </>
      }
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
      myData={
        <MyDataDownload>
          <RestorePackage
            token={search.restaurar}
            preview={restore}
            done={search.restauro === 'feito'}
            refusal={search['restauro-erro']}
          />
        </MyDataDownload>
      }
      banner={
        <>
          {moderation.hidden && <HiddenNotice hidden={moderation.hidden} />}
          {search.reivindicada === 1 && (
            <GuestTasteInvite
              href={importsPath(owner.person, true)}
              lead={GUEST_IMPORT.claimedLead}
            />
          )}
        </>
      }
    >
      <ModerationStatus
        notice={search.moderacao}
        refusal={search['moderacao-erro']}
      />
      <BlockedPeople count={moderation.blocked?.length ?? null} />
    </PersonScreen>
  )
}
